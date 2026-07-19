/* ============================================================
   DealDex — ai.js
   The Dexter AI agent: chat, voice in/out, document analysis,
   and structured extraction into library entries.
   Calls the Anthropic API directly from the browser using the
   key saved in Settings (never sent anywhere else).
   ============================================================ */

const AI = (() => {
  const API_URL = 'https://api.anthropic.com/v1/messages';

  function cloudMode() {
    return typeof Cloud !== 'undefined' && Cloud.enabled() && !!Cloud.currentUser();
  }

  function ready() {
    if (cloudMode()) return true; // AI runs through the workspace's secure proxy
    return !!(Store.settings().apiKey || '').trim();
  }

  // ---------- library context for grounding ----------
  function librarySnapshot(maxChars = 4000) {
    const lines = [];
    for (const section of Store.SECTIONS) {
      const names = Store.list(section).map((e) => Store.entryTitle(section, e));
      if (names.length) lines.push(section.toUpperCase() + ': ' + names.join(', '));
    }
    let out = lines.join('\n');
    if (out.length > maxChars) out = out.slice(0, maxChars) + ' …';
    return out || '(library is empty)';
  }

  function systemPrompt() {
    return [
      'You are Dexter, the AI librarian inside DealDex — a personal finance, real estate, and markets knowledge hub.',
      'The user is building a personal dictionary of terms/definitions, formulas, companies, markets, and roles.',
      'Answer like a sharp analyst-mentor: give definitions, formulas (with variables spelled out), how to model the concept in Excel (functions, cell layout, common pitfalls), when to use it, and how usage differs across institutional vs boutique vs corporate shops when relevant.',
      'Be concise but complete. Use plain text (no markdown tables).',
      'The user\'s current library contains these entries:\n' + librarySnapshot(),
      'If a question relates to something in the library, mention that it exists there.'
    ].join('\n\n');
  }

  // ---------- core API call ----------
  async function callClaude(messages, { system = systemPrompt(), maxTokens = 1500 } = {}) {
    const { apiKey, model } = Store.settings();
    if (cloudMode()) {
      return Cloud.dexter({ messages, system, maxTokens, model });
    }
    if (!apiKey) throw new Error('No API key set. Add your Anthropic API key in Settings to enable Dexter.');
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify({
        model: model || 'claude-sonnet-5',
        max_tokens: maxTokens,
        system,
        messages
      })
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json()).error?.message || ''; } catch { /* ignore */ }
      throw new Error(`API error ${res.status}${detail ? ': ' + detail : ''}`);
    }
    const data = await res.json();
    return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  }

  async function chat(history) {
    // history: [{role, content}] — trim to last 20 turns to control cost
    const messages = history.slice(-20).map((m) => ({ role: m.role, content: m.content }));
    return callClaude(messages);
  }

  // ---------- structured extraction ----------
  const EXTRACT_SCHEMA = `Return ONLY a JSON object (no prose, no code fences) with this shape — include only sections that apply, and only include fields you have real content for:
{
 "takeaway":"2-4 sentences, first person, restating what you understood from the source: what it is about, the key facts/numbers you are pulling, and anything you were unsure about",
 "terms":[{"name":"","definition":"","whenToUse":"","excel":"","institutional":"","boutique":"","corporate":"","tags":[]}],
 "formulas":[{"name":"","formula":"","variables":"","definition":"","excel":"","whenToUse":"","tags":[]}],
 "companies":[{"name":"","type":"institutional|boutique|corporate|other","goals":"","notes":"","deals":[{"date":"YYYY-MM-DD","name":"","market":"","assetType":"","size":"","note":""}],"performance":[{"date":"YYYY-MM-DD","metric":"","value":0,"note":""}],"tags":[]}],
 "markets":[{"name":"","parent":"","description":"","assetTypes":[],"serviceLines":[],"stats":[{"date":"YYYY-MM-DD","metric":"","value":0,"assetType":"","serviceLine":"","note":""}],"tags":[]}],
 "roles":[{"title":"","firm":"","category":"","responsibilities":"","skills":"","comp":"","notes":"","tags":[]}]
}
"excel" = how to model it in Excel. serviceLines examples: leasing, capital markets, lender, investment sales. Dates: use the document's dates; if a stat has no date, use today. Numbers must be plain numbers (strip $ , %).`;

  function parseExtraction(text) {
    // tolerate code fences or stray prose around the JSON
    let t = text.trim();
    const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fence) t = fence[1].trim();
    const start = t.indexOf('{');
    const end = t.lastIndexOf('}');
    if (start === -1 || end === -1) throw new Error('Dexter did not return valid JSON.');
    return JSON.parse(t.slice(start, end + 1));
  }

  /** Analyze raw document text -> proposed entries object. */
  async function analyzeDocument(name, text) {
    const MAX = 60000; // ~15k tokens of doc text per call
    const clipped = text.length > MAX ? text.slice(0, MAX) + '\n…[truncated]' : text;
    const out = await callClaude(
      [{
        role: 'user',
        content: `Analyze this document ("${name}") and extract every finance/real-estate term, formula, company, market datapoint, and role you can find, as structured library entries.\n\n${EXTRACT_SCHEMA}\n\n--- DOCUMENT START ---\n${clipped}\n--- DOCUMENT END ---`
      }],
      {
        system: 'You are a meticulous financial data extraction engine for the DealDex knowledge hub. Extract real content only — never invent numbers or facts not present in the document. Today is ' + new Date().toISOString().slice(0, 10) + '.',
        maxTokens: 4000
      }
    );
    return parseExtraction(out);
  }

  /** Turn a chat answer into proposed entries. */
  async function extractFromAnswer(answerText) {
    const out = await callClaude(
      [{
        role: 'user',
        content: `Convert the following explanation into structured library entries.\n\n${EXTRACT_SCHEMA}\n\n--- TEXT ---\n${answerText}`
      }],
      {
        system: 'You convert explanations into clean structured knowledge-base entries. Today is ' + new Date().toISOString().slice(0, 10) + '.',
        maxTokens: 2500
      }
    );
    return parseExtraction(out);
  }

  // ---------- file reading ----------
  async function readFileText(file) {
    const name = file.name.toLowerCase();
    if (name.endsWith('.pdf')) return readPdf(file);
    // txt, md, csv, tsv, json — plain text read
    return file.text();
  }

  let pdfjsPromise = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfjsPromise) {
      pdfjsPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
        s.onload = () => {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc =
            'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
          resolve(window.pdfjsLib);
        };
        s.onerror = () => reject(new Error('Could not load the PDF reader (offline?). Try a .txt/.csv/.md file, or paste the text.'));
        document.head.appendChild(s);
      });
    }
    return pdfjsPromise;
  }

  async function readPdf(file) {
    const pdfjs = await loadPdfJs();
    const buf = await file.arrayBuffer();
    const pdf = await pdfjs.getDocument({ data: buf }).promise;
    let text = '';
    const pages = Math.min(pdf.numPages, 60);
    for (let i = 1; i <= pages; i++) {
      const page = await pdf.getPage(i);
      const tc = await page.getTextContent();
      text += tc.items.map((it) => it.str).join(' ') + '\n\n';
    }
    if (pdf.numPages > pages) text += `\n[${pdf.numPages - pages} more pages not read]`;
    return text;
  }

  // ---------- voice ----------
  let recognition = null;

  function voiceSupported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  function startListening(onText, onEnd) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) throw new Error('Voice input is not supported in this browser. Try Chrome or Safari.');
    recognition = new SR();
    recognition.lang = 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    let finalText = '';
    recognition.onresult = (e) => {
      let interim = '';
      for (const r of e.results) {
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      onText(finalText + interim, false);
    };
    recognition.onend = () => { onEnd(finalText.trim()); recognition = null; };
    recognition.onerror = () => { onEnd(finalText.trim()); recognition = null; };
    recognition.start();
  }

  function stopListening() {
    if (recognition) recognition.stop();
  }

  function speak(text) {
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    // keep spoken replies digestible
    const u = new SpeechSynthesisUtterance(text.slice(0, 1200));
    u.rate = 1.02;
    speechSynthesis.speak(u);
  }

  function stopSpeaking() {
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  return {
    ready, chat, callClaude,
    analyzeDocument, extractFromAnswer, readFileText,
    voiceSupported, startListening, stopListening, speak, stopSpeaking
  };
})();
