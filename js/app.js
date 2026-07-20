/* ============================================================
   DealDex — app.js
   UI: login, navigation, section pages, market dashboards,
   Dexter chat (type or talk), document analysis, settings.
   ============================================================ */

(() => {
  'use strict';

  // ------------------------------------------------------------------
  // tiny DOM helpers
  // ------------------------------------------------------------------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, (c) => (
      { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));
  }

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  }

  function toast(msg, kind = '') {
    const root = $('#toastRoot');
    const t = el(`<div class="toast ${kind}">${esc(msg)}</div>`);
    root.appendChild(t);
    setTimeout(() => t.remove(), 3200);
  }

  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    return isNaN(d) ? esc(iso) : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function fmtNum(n) {
    if (n === null || n === undefined || n === '') return '';
    const v = Number(n);
    return isNaN(v) ? esc(String(n)) : v.toLocaleString();
  }

  // ------------------------------------------------------------------
  // modal
  // ------------------------------------------------------------------
  function openModal(innerHTML, { wide = false } = {}) {
    closeModal();
    const root = el(`<div id="modalRoot"><div class="modal ${wide ? 'wide' : ''}">${innerHTML}</div></div>`);
    root.addEventListener('mousedown', (e) => { if (e.target === root) closeModal(); });
    document.body.appendChild(root);
    const first = root.querySelector('input, textarea, select');
    if (first) setTimeout(() => first.focus(), 50);
    return root;
  }
  function closeModal() {
    const m = $('#modalRoot');
    if (m) m.remove();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); hideSearch(); } });

  // ------------------------------------------------------------------
  // section metadata
  // ------------------------------------------------------------------
  const META = {
    terms:     { label: 'Definitions', one: 'definition', ico: '📖' },
    formulas:  { label: 'Formulas',    one: 'formula',    ico: '🧮' },
    companies: { label: 'Companies',   one: 'company',    ico: '🏢' },
    markets:   { label: 'Markets',     one: 'market',     ico: '🌆' },
    roles:     { label: 'Roles',       one: 'role',       ico: '🧑‍💼' }
  };

  const NAV = [
    { view: 'dashboard', label: 'Dashboard', ico: '🏠' },
    { view: 'terms', label: 'Definitions', ico: '📖' },
    { view: 'formulas', label: 'Formulas', ico: '🧮' },
    { view: 'companies', label: 'Companies', ico: '🏢' },
    { view: 'markets', label: 'Markets', ico: '🌆' },
    { view: 'roles', label: 'Roles', ico: '🧑‍💼' },
    { view: 'chat', label: 'Ask Dexter', ico: '🤖' },
    { view: 'docs', label: 'Analyze Docs', ico: '📄' },
    { view: 'settings', label: 'Settings', ico: '⚙️' }
  ];

  // ------------------------------------------------------------------
  // boot / login
  // ------------------------------------------------------------------
  const isCloud = () => typeof Cloud !== 'undefined' && Cloud.enabled();
  const canEdit = () => !isCloud() || Cloud.canEdit();

  async function boot() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
    window.__ddToast = toast;
    if (!isCloud()) {
      Store.currentProfile() ? showApp() : showLogin();
      return;
    }
    // cloud mode
    document.body.innerHTML = `<div id="loginScreen"><div class="login-card">
      <img class="biglogo" src="assets/logo.svg" alt=""><h1>DealDex</h1>
      <div class="tagline">Connecting to your cloud…</div></div></div><div id="toastRoot"></div>`;
    try {
      await Cloud.init();
    } catch (err) {
      // offline / CDN unreachable: fall back to the cached copy if we have one
      const cached = Store.currentProfile();
      if (cached && cached.cloud) {
        toast('Offline — using this device\'s cached copy. Changes sync when back online.', '');
        showApp();
        return;
      }
      document.body.innerHTML = `<div id="loginScreen"><div class="login-card">
        <img class="biglogo" src="assets/logo.svg" alt=""><h1>DealDex</h1>
        <div class="tagline">Couldn't reach the cloud (${esc(err.message)}).</div>
        <button class="btn primary" onclick="location.reload()">Retry</button></div></div><div id="toastRoot"></div>`;
      return;
    }
    Cloud.currentUser() ? startCloudSession() : showCloudAuth();
  }

  function showCloudAuth(mode = 'signin') {
    const signin = mode === 'signin';
    document.body.innerHTML = `
      <div id="loginScreen">
        <div class="login-card">
          <img class="biglogo" src="assets/logo.svg" alt="DealDex logo">
          <h1>DealDex</h1>
          <div class="tagline">Your pocket dex for CRE, deals &amp; markets.</div>
          <div style="text-align:left">
            ${signin ? '' : `<label class="fld"><span>Your name</span><input class="input" id="caName" placeholder="Ezra"></label>`}
            <label class="fld"><span>Email</span><input class="input" id="caEmail" type="email" autocomplete="email"></label>
            <label class="fld"><span>Password</span><input class="input" id="caPw" type="password" autocomplete="${signin ? 'current-password' : 'new-password'}"></label>
          </div>
          <button class="btn primary" id="caGo" style="width:100%">${signin ? 'Sign in' : 'Create account'}</button>
          <button class="btn ghost" id="caSwap" style="width:100%;margin-top:8px">${signin ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
          <div class="small muted" style="margin-top:16px">One account works on all your devices. Invited to someone's workspace? Sign up with the invited email address.</div>
        </div>
      </div>
      <div id="toastRoot"></div>`;
    $('#caSwap').addEventListener('click', () => showCloudAuth(signin ? 'signup' : 'signin'));
    const go = async () => {
      const email = $('#caEmail').value.trim();
      const pw = $('#caPw').value;
      if (!email || !pw) return toast('Email and password are required.', 'err');
      const btn = $('#caGo');
      btn.disabled = true; btn.textContent = 'Working…';
      try {
        if (signin) {
          await Cloud.signIn(email, pw);
        } else {
          const name = $('#caName').value.trim() || email.split('@')[0];
          const { needsConfirmation } = await Cloud.signUp(name, email, pw);
          if (needsConfirmation) {
            toast('Check your email to confirm your account, then sign in.', 'ok');
            showCloudAuth('signin');
            return;
          }
        }
        await startCloudSession();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false; btn.textContent = signin ? 'Sign in' : 'Create account';
      }
    };
    $('#caGo').addEventListener('click', go);
    $('#caPw').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  }

  async function startCloudSession() {
    try {
      const boot = await Cloud.bootstrap();
      if (boot.needsSetup) { showPlanChooser(boot.displayName); return; }
      Store.cloudSession(Cloud.currentUser().id, boot.displayName);
      Store.seedCloud(boot.sections, boot.pins, boot.settings);
      Store.setOnChange((op) => Cloud.mirror(op));
      showApp();
    } catch (err) {
      toast(err.message, 'err');
      await Cloud.signOut();
      showCloudAuth();
    }
  }

  // First-run: pick plan (Solo/Team) + content (Blank/Preloaded), create the workspace.
  async function showPlanChooser(displayName) {
    const packSum = await Content.summary();
    const packLine = packSum
      ? `Comes loaded with ${packSum.total} curated CRE entries (${packSum.counts.terms} definitions, ${packSum.counts.formulas} formulas, ${packSum.counts.companies} companies, ${packSum.counts.markets} markets, ${packSum.counts.roles} roles).`
      : 'Comes loaded with a curated CRE starter library.';
    document.body.innerHTML = `
      <div id="loginScreen">
        <div class="login-card" style="max-width:520px">
          <img class="biglogo" src="assets/logo.svg" alt="">
          <h1>Set up your Dex</h1>
          <div class="tagline">Welcome, ${esc(displayName)}. Choose how your workspace starts.</div>
          <div style="text-align:left">
            <div class="small" style="color:var(--muted);text-transform:uppercase;letter-spacing:.05em;font-weight:700;margin:6px 0">1 · Team size</div>
            <div class="grid cols2" id="planPick" style="gap:8px"></div>
            <div class="small" style="color:var(--muted);text-transform:uppercase;letter-spacing:.05em;font-weight:700;margin:14px 0 6px">2 · Content</div>
            <div class="grid cols2" id="seedPick" style="gap:8px"></div>
          </div>
          <button class="btn primary" id="createWsBtn" style="width:100%;margin-top:18px">Create my workspace</button>
          <button class="btn ghost" id="signOutBtn" style="width:100%;margin-top:6px">Sign out</button>
        </div>
      </div>
      <div id="toastRoot"></div>`;

    let plan = 'solo';
    let seeded = false;
    const planOpts = [
      { v: 'solo', t: '👤 Solo', d: 'Just you. One seat.' },
      { v: 'team', t: '👥 Team', d: 'Invite people to share one library.' }
    ];
    const seedOpts = [
      { v: false, t: '📄 Blank', d: 'Start empty and build it yourself.' },
      { v: true, t: '📚 Preloaded', d: packLine }
    ];
    const paint = () => {
      $$('#planPick .card').forEach((c) => c.classList.toggle('sel', c.dataset.v === plan));
      $$('#seedPick .card').forEach((c) => c.classList.toggle('sel', (c.dataset.v === 'true') === seeded));
    };
    const pp = $('#planPick');
    for (const o of planOpts) {
      const c = el(`<div class="card clickable" data-v="${o.v}" style="text-align:left"><b>${o.t}</b><div class="small muted">${esc(o.d)}</div></div>`);
      c.addEventListener('click', () => { plan = o.v; paint(); });
      pp.appendChild(c);
    }
    const sp = $('#seedPick');
    for (const o of seedOpts) {
      const c = el(`<div class="card clickable" data-v="${o.v}" style="text-align:left"><b>${o.t}</b><div class="small muted">${esc(o.d)}</div></div>`);
      c.addEventListener('click', () => { seeded = o.v; paint(); });
      sp.appendChild(c);
    }
    paint();

    $('#signOutBtn').addEventListener('click', async () => { await Cloud.signOut(); showCloudAuth(); });
    $('#createWsBtn').addEventListener('click', async () => {
      const btn = $('#createWsBtn');
      btn.disabled = true; btn.textContent = 'Creating…';
      try {
        await Cloud.createWorkspace({ name: `${displayName}'s Dex`, plan });
        if (seeded) {
          btn.textContent = 'Loading starter content…';
          await Cloud.seedEntries(await Content.rows(), (d, t) => { btn.textContent = `Loading content… ${d}/${t}`; });
        }
        await startCloudSession();
      } catch (err) {
        toast(err.message, 'err');
        btn.disabled = false; btn.textContent = 'Create my workspace';
      }
    });
  }

  function showLogin() {
    document.body.innerHTML = `
      <div id="loginScreen">
        <div class="login-card">
          <img class="biglogo" src="assets/logo.svg" alt="DealDex logo">
          <h1>DealDex</h1>
          <div class="tagline">Your pocket dex for finance, deals &amp; markets.</div>
          <div id="profileList"></div>
          <button class="btn" id="newProfileBtn" style="width:100%;margin-top:8px">＋ New profile</button>
          <div class="small muted" style="margin-top:18px">
            Data is stored on this device per profile. Use Settings → Export to back up or sync.
          </div>
        </div>
      </div>
      <div id="toastRoot"></div>`;

    const listEl = $('#profileList');
    const profiles = Store.listProfiles().filter((p) => !p.cloud);
    if (!profiles.length) {
      listEl.innerHTML = `<div class="muted small" style="margin-bottom:10px">No profiles yet — create one to get started.</div>`;
    }
    for (const p of profiles) {
      const b = el(`<button class="btn profile-btn">
          <span class="avatar">${esc(p.name[0].toUpperCase())}</span>
          <span>${esc(p.name)} ${p.pinHash ? '<span class="small muted">🔒</span>' : ''}</span>
        </button>`);
      b.addEventListener('click', () => promptLogin(p));
      listEl.appendChild(b);
    }
    $('#newProfileBtn').addEventListener('click', promptNewProfile);
  }

  function promptLogin(p) {
    if (!p.pinHash) {
      Store.login(p.id).then(showApp).catch((e) => toast(e.message, 'err'));
      return;
    }
    const m = openModal(`
      <h2>Hi, ${esc(p.name)} 👋</h2>
      <label class="fld"><span>PIN</span>
        <input class="input" id="pinIn" type="password" inputmode="numeric" autocomplete="off">
      </label>
      <div class="actions">
        <button class="btn" id="cancelBtn">Cancel</button>
        <button class="btn primary" id="okBtn">Unlock</button>
      </div>`);
    const go = () =>
      Store.login(p.id, $('#pinIn', m).value)
        .then(() => { closeModal(); showApp(); })
        .catch((e) => toast(e.message, 'err'));
    $('#okBtn', m).addEventListener('click', go);
    $('#pinIn', m).addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    $('#cancelBtn', m).addEventListener('click', closeModal);
  }

  async function promptNewProfile() {
    const packSum = await Content.summary();
    const m = openModal(`
      <h2>New profile</h2>
      <label class="fld"><span>Name</span><input class="input" id="nameIn" placeholder="Ezra"></label>
      <label class="fld"><span>PIN (optional, for lock)</span>
        <input class="input" id="pinIn" type="password" inputmode="numeric" placeholder="4+ digits">
      </label>
      <span style="display:block;font-size:12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--muted);margin-bottom:5px">Start with</span>
      <div class="grid cols2" id="seedPick" style="gap:8px;margin-bottom:6px">
        <div class="card clickable sel" data-v="false" style="text-align:left"><b>📄 Blank</b><div class="small muted">Empty — build it yourself.</div></div>
        <div class="card clickable" data-v="true" style="text-align:left"><b>📚 Preloaded</b><div class="small muted">${packSum ? esc(packSum.total + ' curated CRE entries') : 'Curated CRE starter library'}</div></div>
      </div>
      <div class="actions">
        <button class="btn" id="cancelBtn">Cancel</button>
        <button class="btn primary" id="okBtn">Create</button>
      </div>`);
    let seeded = false;
    $$('#seedPick .card', m).forEach((c) => c.addEventListener('click', () => {
      seeded = c.dataset.v === 'true';
      $$('#seedPick .card', m).forEach((x) => x.classList.toggle('sel', x === c));
    }));
    $('#okBtn', m).addEventListener('click', async () => {
      const name = $('#nameIn', m).value.trim();
      if (!name) return toast('Give your profile a name.', 'err');
      const btn = $('#okBtn', m);
      btn.disabled = true; btn.textContent = 'Creating…';
      try {
        const p = await Store.createProfile(name, $('#pinIn', m).value.trim());
        await Store.login(p.id, $('#pinIn', m).value.trim());
        if (seeded) {
          btn.textContent = 'Loading content…';
          await Content.seedLocal();
        }
        closeModal();
        showApp();
      } catch (e) { toast(e.message, 'err'); btn.disabled = false; btn.textContent = 'Create'; }
    });
    $('#cancelBtn', m).addEventListener('click', closeModal);
  }

  // ------------------------------------------------------------------
  // app shell
  // ------------------------------------------------------------------
  let currentView = 'dashboard';
  let currentArg = null;

  function showApp() {
    const p = Store.currentProfile();
    document.body.innerHTML = `
      <div id="app">
        <aside id="sidebar">
          <div class="brand">
            <img src="assets/logo.svg" alt="">
            <div><div class="name">DealDex</div><div class="tag">finance knowledge hub</div></div>
          </div>
          <nav class="side" id="sideNav"></nav>
          <div class="side-footer">
            <div class="who">👤 ${esc(p.name)}</div>
            ${isCloud() && Cloud.currentWorkspace()
              ? `<div class="small muted" style="margin-bottom:6px">☁️ ${esc(Cloud.currentWorkspace().name)} · ${esc(Cloud.currentRole() || '')}</div>`
              : ''}
            <button class="btn sm" id="lockBtn">${isCloud() ? 'Sign out' : 'Lock / switch'}</button>
          </div>
        </aside>
        <div id="main">
          <div id="topbar">
            <input class="input" id="globalSearch" placeholder="Search everything… (terms, formulas, companies, markets, roles)" autocomplete="off">
            <button class="btn primary" id="quickAddBtn">＋ Add</button>
          </div>
          <div id="searchResults" class="hidden"></div>
          <div id="content"></div>
        </div>
      </div>
      <div id="tabbar"></div>
      <div id="toastRoot"></div>`;

    const nav = $('#sideNav');
    for (const n of NAV) {
      const b = el(`<button class="navbtn" data-view="${n.view}"><span class="ico">${n.ico}</span>${n.label}</button>`);
      b.addEventListener('click', () => go(n.view));
      nav.appendChild(b);
    }
    const tabs = [NAV[0], NAV[1], NAV[4], NAV[6], NAV[8]];
    const tabbar = $('#tabbar');
    for (const n of tabs) {
      const b = el(`<button class="tb" data-view="${n.view}"><span class="ico">${n.ico}</span>${n.label}</button>`);
      b.addEventListener('click', () => go(n.view));
      tabbar.appendChild(b);
    }

    $('#lockBtn').addEventListener('click', async () => {
      AI.stopSpeaking();
      Store.logout();
      Store.resetCache();
      if (isCloud()) { await Cloud.signOut(); showCloudAuth(); }
      else showLogin();
    });
    if (canEdit()) $('#quickAddBtn').addEventListener('click', quickAddMenu);
    else $('#quickAddBtn').classList.add('hidden');
    wireSearch();
    go('dashboard');
  }

  function go(view, arg = null) {
    currentView = view;
    currentArg = arg;
    $$('#sideNav .navbtn').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    $$('#tabbar .tb').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
    hideSearch();
    const c = $('#content');
    c.scrollTop = 0;
    window.scrollTo(0, 0);
    const render = {
      dashboard: renderDashboard,
      terms: () => renderSection('terms'),
      formulas: () => renderSection('formulas'),
      companies: () => renderSection('companies'),
      markets: () => renderSection('markets'),
      roles: () => renderSection('roles'),
      detail: () => renderDetail(arg.section, arg.id),
      chat: renderChat,
      docs: renderDocs,
      settings: renderSettings
    }[view];
    c.innerHTML = '';
    render(c);
  }

  function openDetail(section, id) { go('detail', { section, id }); }

  // ------------------------------------------------------------------
  // global search
  // ------------------------------------------------------------------
  function wireSearch() {
    const input = $('#globalSearch');
    const box = $('#searchResults');
    let timer = null;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const q = input.value.trim();
        if (!q) return hideSearch();
        const res = Store.search(q);
        const sections = Object.keys(res);
        if (!sections.length) {
          box.innerHTML = `<div class="sr-item muted">No matches in your library. Ask Dexter instead →</div>`;
          const ask = el(`<button class="sr-item">🤖 Ask Dexter: “${esc(q)}”</button>`);
          ask.addEventListener('click', () => { hideSearch(); input.value = ''; go('chat'); setTimeout(() => askDexter(q), 100); });
          box.appendChild(ask);
        } else {
          box.innerHTML = '';
          for (const s of sections) {
            box.appendChild(el(`<div class="sr-group">${META[s].ico} ${META[s].label}</div>`));
            for (const e of res[s].slice(0, 6)) {
              const b = el(`<button class="sr-item"><b>${esc(Store.entryTitle(s, e))}</b>
                <span class="small"> — ${esc((e.definition || e.formula || e.description || e.goals || e.responsibilities || '').slice(0, 80))}</span></button>`);
              b.addEventListener('click', () => { hideSearch(); input.value = ''; openDetail(s, e.id); });
              box.appendChild(b);
            }
          }
          const ask = el(`<button class="sr-item" style="border-top:1px solid var(--line)">🤖 Ask Dexter about “${esc(q)}”</button>`);
          ask.addEventListener('click', () => { hideSearch(); input.value = ''; go('chat'); setTimeout(() => askDexter(q), 100); });
          box.appendChild(ask);
        }
        box.classList.remove('hidden');
      }, 180);
    });
    document.addEventListener('click', (e) => {
      if (!box.contains(e.target) && e.target !== input) hideSearch();
    });
  }
  function hideSearch() {
    const box = $('#searchResults');
    if (box) box.classList.add('hidden');
  }

  // ------------------------------------------------------------------
  // dashboard
  // ------------------------------------------------------------------
  function renderDashboard(c) {
    const counts = Store.SECTIONS.map((s) => ({ s, n: Store.list(s).length }));
    const pins = Store.getData().pins
      .map((p) => ({ ...p, e: Store.get(p.section, p.id) }))
      .filter((p) => p.e);
    const recent = Store.SECTIONS
      .flatMap((s) => Store.list(s).map((e) => ({ s, e })))
      .sort((a, b) => (b.e.updated || '').localeCompare(a.e.updated || ''))
      .slice(0, 6);

    c.innerHTML = `
      <div class="page-head">
        <div><h1>Welcome back 👋</h1><div class="sub">Your knowledge hub at a glance.</div></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" id="dashChat">🤖 Ask Dexter</button>
          <button class="btn" id="dashDocs">📄 Analyze a doc</button>
        </div>
      </div>
      <div class="grid cols4 section-block" id="tiles"></div>
      <div class="section-block"><h2>📌 Pinned</h2><div class="grid cols2" id="pinned"></div></div>
      <div class="section-block"><h2>🕘 Recently updated</h2><div class="grid cols2" id="recent"></div></div>`;

    $('#dashChat').addEventListener('click', () => go('chat'));
    $('#dashDocs').addEventListener('click', () => go('docs'));

    const tiles = $('#tiles');
    for (const { s, n } of counts) {
      const t = el(`<button class="card stat-tile clickable">
          <div class="big">${n}</div><div class="lbl">${META[s].ico} ${META[s].label}</div>
        </button>`);
      t.addEventListener('click', () => go(s));
      tiles.appendChild(t);
    }

    const pinned = $('#pinned');
    if (!pins.length) pinned.innerHTML = `<div class="muted small">Nothing pinned yet — open any entry and hit 📌 to build your custom dashboard.</div>`;
    for (const p of pins) pinned.appendChild(entryCard(p.section, p.e));

    const rec = $('#recent');
    if (!recent.length) rec.innerHTML = `<div class="muted small">Your library is empty. Add an entry with ＋ Add, ask Dexter, or analyze a document.</div>`;
    for (const r of recent) rec.appendChild(entryCard(r.s, r.e));
  }

  function entryCard(section, e) {
    const sub = e.definition || e.formula || e.description || e.goals || e.responsibilities || e.notes || '';
    const chips = [];
    if (section === 'companies' && e.type) chips.push(`<span class="chip indigo">${esc(e.type)}</span>`);
    if (section === 'roles' && e.firm) chips.push(`<span class="chip indigo">${esc(e.firm)}</span>`);
    if (section === 'markets' && e.parentId) {
      const parent = Store.get('markets', e.parentId);
      if (parent) chips.push(`<span class="chip indigo">↳ ${esc(parent.name)}</span>`);
    }
    for (const t of (e.tags || []).slice(0, 3)) chips.push(`<span class="chip">${esc(t)}</span>`);
    const card = el(`<div class="card clickable">
        <div class="entry-title">${META[section].ico} ${esc(Store.entryTitle(section, e))}</div>
        <div class="entry-sub">${esc(sub.slice(0, 220))}</div>
        <div style="margin-top:8px">${chips.join('')}</div>
      </div>`);
    card.addEventListener('click', () => openDetail(section, e.id));
    return card;
  }

  // ------------------------------------------------------------------
  // section list pages
  // ------------------------------------------------------------------
  function renderSection(section, filterTag = null) {
    const c = $('#content');
    const meta = META[section];
    let items = Store.list(section);
    if (filterTag) items = items.filter((e) => (e.tags || []).includes(filterTag));
    items = [...items].sort((a, b) => Store.entryTitle(section, a).localeCompare(Store.entryTitle(section, b)));

    c.innerHTML = `
      <div class="page-head">
        <div><h1>${meta.ico} ${meta.label}</h1>
          <div class="sub">${items.length} ${items.length === 1 ? 'entry' : 'entries'}${filterTag ? ` · tag: ${esc(filterTag)} <button class="btn sm ghost" id="clearTag">✕ clear</button>` : ''}</div>
        </div>
        ${canEdit() ? `<button class="btn primary" id="addBtn">＋ Add ${meta.one}</button>` : ''}
      </div>
      <div class="${section === 'markets' ? '' : 'grid cols2'}" id="list"></div>`;

    if (canEdit()) $('#addBtn').addEventListener('click', () => entryForm(section));
    if (filterTag) $('#clearTag').addEventListener('click', () => renderSection(section));

    const list = $('#list');
    if (!items.length) {
      list.innerHTML = `<div class="card"><div class="muted">No ${meta.label.toLowerCase()} yet.
        Add one manually, ask Dexter about a ${meta.one} and save the answer, or analyze a document.</div></div>`;
      return;
    }

    if (section === 'markets') {
      // hierarchical view: top-level markets with nested submarkets
      const tops = Store.topMarkets().filter((m) => !filterTag || (m.tags || []).includes(filterTag));
      for (const m of tops.sort((a, b) => a.name.localeCompare(b.name))) {
        list.appendChild(marketCard(m, 0));
        for (const sub of Store.marketChildren(m.id).sort((a, b) => a.name.localeCompare(b.name))) {
          list.appendChild(marketCard(sub, 1));
          for (const sub2 of Store.marketChildren(sub.id)) list.appendChild(marketCard(sub2, 2));
        }
      }
    } else {
      for (const e of items) list.appendChild(entryCard(section, e));
    }
  }

  function marketCard(m, depth) {
    const stats = m.stats || [];
    const latest = stats.length ? [...stats].sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0] : null;
    const card = el(`<div class="card clickable" style="margin:0 0 10px ${depth * 26}px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <div class="entry-title">${depth ? '↳ ' : '🌆 '}${esc(m.name)}</div>
          <div class="small muted">${stats.length} datapoints${latest ? ` · latest: ${esc(latest.metric)} ${fmtNum(latest.value)} (${fmtDate(latest.date)})` : ''}</div>
        </div>
        <div class="entry-sub">${esc((m.description || '').slice(0, 180))}</div>
        <div style="margin-top:6px">
          ${(m.assetTypes || []).map((a) => `<span class="chip teal">${esc(a)}</span>`).join('')}
          ${(m.serviceLines || []).map((s) => `<span class="chip indigo">${esc(s)}</span>`).join('')}
        </div>
      </div>`);
    card.addEventListener('click', () => openDetail('markets', m.id));
    return card;
  }

  // ------------------------------------------------------------------
  // add/edit forms
  // ------------------------------------------------------------------
  function quickAddMenu() {
    const m = openModal(`
      <h2>Add to your dex</h2>
      <div class="grid cols2">
        ${Store.SECTIONS.map((s) => `<button class="btn" data-s="${s}" style="padding:14px">${META[s].ico} ${META[s].label.replace(/s$/, '')}</button>`).join('')}
      </div>
      <div class="actions"><button class="btn" id="cancelBtn">Cancel</button></div>`);
    $$('[data-s]', m).forEach((b) => b.addEventListener('click', () => { closeModal(); entryForm(b.dataset.s); }));
    $('#cancelBtn', m).addEventListener('click', closeModal);
  }

  const FORM_FIELDS = {
    terms: [
      { k: 'name', label: 'Term', req: true },
      { k: 'definition', label: 'Definition', type: 'textarea', req: true },
      { k: 'whenToUse', label: 'When to use', type: 'textarea' },
      { k: 'excel', label: 'How to model in Excel', type: 'textarea', ph: 'Functions, cell layout, pitfalls…' },
      { k: 'institutional', label: 'Institutional usage', type: 'textarea' },
      { k: 'boutique', label: 'Boutique usage', type: 'textarea' },
      { k: 'corporate', label: 'Corporate usage', type: 'textarea' },
      { k: 'tags', label: 'Tags (comma-separated)', type: 'tags' }
    ],
    formulas: [
      { k: 'name', label: 'Formula name', req: true },
      { k: 'formula', label: 'Formula', type: 'textarea', req: true, ph: 'e.g. Cap Rate = NOI / Purchase Price' },
      { k: 'variables', label: 'Variables explained', type: 'textarea', ph: 'NOI = net operating income…' },
      { k: 'definition', label: 'What it measures', type: 'textarea' },
      { k: 'excel', label: 'How to model in Excel', type: 'textarea' },
      { k: 'whenToUse', label: 'When to use', type: 'textarea' },
      { k: 'institutional', label: 'Institutional usage', type: 'textarea' },
      { k: 'boutique', label: 'Boutique usage', type: 'textarea' },
      { k: 'corporate', label: 'Corporate usage', type: 'textarea' },
      { k: 'tags', label: 'Tags (comma-separated)', type: 'tags' }
    ],
    companies: [
      { k: 'name', label: 'Company name', req: true },
      { k: 'type', label: 'Type', type: 'select', options: ['', 'institutional', 'boutique', 'corporate', 'other'] },
      { k: 'hq', label: 'HQ / region' },
      { k: 'goals', label: 'Goals & strategy', type: 'textarea' },
      { k: 'notes', label: 'Notes', type: 'textarea' },
      { k: 'tags', label: 'Tags (comma-separated)', type: 'tags' }
    ],
    markets: [
      { k: 'name', label: 'Market name', req: true, ph: 'e.g. Chicago, or a submarket like Fulton Market' },
      { k: 'parentId', label: 'Parent market (for submarkets)', type: 'marketSelect' },
      { k: 'description', label: 'Qualitative description', type: 'textarea' },
      { k: 'assetTypes', label: 'Asset types (comma-separated)', type: 'tags', ph: 'office, industrial, multifamily, retail' },
      { k: 'serviceLines', label: 'Service lines (comma-separated)', type: 'tags', ph: 'leasing, capital markets, lender' },
      { k: 'notes', label: 'Notes', type: 'textarea' },
      { k: 'tags', label: 'Tags (comma-separated)', type: 'tags' }
    ],
    roles: [
      { k: 'title', label: 'Role title', req: true, ph: 'e.g. Analyst — Capital Markets' },
      { k: 'firm', label: 'Firm (blank = general role)' },
      { k: 'category', label: 'Category', ph: 'leasing, capital markets, lender, corporate…' },
      { k: 'responsibilities', label: 'Responsibilities & characteristics', type: 'textarea' },
      { k: 'skills', label: 'Skills & tools', type: 'textarea' },
      { k: 'comp', label: 'Comp notes', type: 'textarea' },
      { k: 'notes', label: 'Notes', type: 'textarea' },
      { k: 'tags', label: 'Tags (comma-separated)', type: 'tags' }
    ]
  };

  function entryForm(section, prefill = null) {
    const meta = META[section];
    const fields = FORM_FIELDS[section];
    const existing = prefill && prefill.id ? prefill : null; // no id = prefilled "add", not an edit
    const html = fields.map((f) => {
      const val = prefill ? prefill[f.k] : '';
      if (f.type === 'textarea') {
        return `<label class="fld"><span>${f.label}${f.req ? ' *' : ''}</span>
          <textarea class="input" data-k="${f.k}" placeholder="${esc(f.ph || '')}">${esc(val || '')}</textarea></label>`;
      }
      if (f.type === 'select') {
        return `<label class="fld"><span>${f.label}</span><select class="input" data-k="${f.k}">
          ${f.options.map((o) => `<option value="${o}" ${val === o ? 'selected' : ''}>${o || '—'}</option>`).join('')}
        </select></label>`;
      }
      if (f.type === 'marketSelect') {
        const opts = Store.list('markets').filter((m) => !existing || m.id !== existing.id);
        return `<label class="fld"><span>${f.label}</span><select class="input" data-k="${f.k}">
          <option value="">— top-level market —</option>
          ${opts.map((m) => `<option value="${m.id}" ${val === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
        </select></label>`;
      }
      const strVal = f.type === 'tags' && Array.isArray(val) ? val.join(', ') : (val || '');
      return `<label class="fld"><span>${f.label}${f.req ? ' *' : ''}</span>
        <input class="input" data-k="${f.k}" value="${esc(strVal)}" placeholder="${esc(f.ph || '')}"></label>`;
    }).join('');

    const m = openModal(`
      <h2>${existing ? 'Edit' : 'Add'} ${meta.one}</h2>
      ${html}
      <div class="actions">
        <button class="btn" id="cancelBtn">Cancel</button>
        <button class="btn primary" id="saveBtn">${existing ? 'Save changes' : 'Add to dex'}</button>
      </div>`, { wide: true });

    $('#cancelBtn', m).addEventListener('click', closeModal);
    $('#saveBtn', m).addEventListener('click', () => {
      const entry = existing ? { ...existing } : {};
      for (const f of fields) {
        let v = $(`[data-k="${f.k}"]`, m).value.trim();
        if (f.type === 'tags') entry[f.k] = v ? v.split(',').map((t) => t.trim()).filter(Boolean) : [];
        else entry[f.k] = v;
        if (f.req && !entry[f.k]) return toast(`${f.label} is required.`, 'err');
      }
      if (existing) {
        Store.update(section, existing.id, entry);
        toast('Saved ✓', 'ok');
        closeModal();
        openDetail(section, existing.id);
      } else {
        const added = Store.add(section, entry);
        toast('Added to your dex ✓', 'ok');
        closeModal();
        openDetail(section, added.id);
      }
    });
  }

  // ------------------------------------------------------------------
  // detail views
  // ------------------------------------------------------------------
  function renderDetail(section, id) {
    const e = Store.get(section, id);
    const c = $('#content');
    if (!e) { c.innerHTML = '<div class="card">Entry not found.</div>'; return; }
    const pinned = Store.isPinned(section, id);

    c.innerHTML = `
      <div class="page-head">
        <div>
          <div class="small muted"><a href="#" id="backLink">← ${META[section].label}</a></div>
          <h1>${META[section].ico} ${esc(Store.entryTitle(section, e))}</h1>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" id="pinBtn">${pinned ? '📌 Unpin' : '📌 Pin'}</button>
          <button class="btn" id="askBtn">🤖 Ask Dexter</button>
          ${canEdit() ? '<button class="btn" id="editBtn">✏️ Edit</button><button class="btn danger" id="delBtn">🗑</button>' : ''}
        </div>
      </div>
      <div id="detailBody"></div>`;

    $('#backLink').addEventListener('click', (ev) => { ev.preventDefault(); go(section); });
    $('#pinBtn').addEventListener('click', () => {
      const on = Store.togglePin(section, id);
      toast(on ? 'Pinned to dashboard 📌' : 'Unpinned');
      renderDetail(section, id);
    });
    $('#askBtn').addEventListener('click', () => {
      const q = `Tell me more about ${Store.entryTitle(section, e)}${section === 'markets' ? ' (the market)' : section === 'companies' ? ' (the company)' : ''}.`;
      go('chat');
      setTimeout(() => askDexter(q), 100);
    });
    if (canEdit()) {
      $('#editBtn').addEventListener('click', () => entryForm(section, e));
      $('#delBtn').addEventListener('click', () => {
        if (!confirm(`Delete "${Store.entryTitle(section, e)}"? This can't be undone.`)) return;
        Store.remove(section, id);
        toast('Deleted', 'ok');
        go(section);
      });
    }

    const body = $('#detailBody');
    if (section === 'markets') return renderMarketDetail(body, e);
    if (section === 'companies') return renderCompanyDetail(body, e);

    // terms / formulas / roles — key-value layout
    const kvs = [];
    const push = (k, v, isFormula) => {
      if (!v) return;
      kvs.push(`<div class="kv"><div class="k">${k}</div>
        <div class="v">${isFormula ? `<div class="formula-box">${esc(v)}</div>` : esc(v)}</div></div>`);
    };
    if (section === 'formulas') {
      push('Formula', e.formula, true);
      push('Variables', e.variables);
      push('What it measures', e.definition);
    } else {
      push('Definition', e.definition);
    }
    push('When to use', e.whenToUse);
    push('How to model in Excel', e.excel);
    push('Institutional usage', e.institutional);
    push('Boutique usage', e.boutique);
    push('Corporate usage', e.corporate);
    if (section === 'roles') {
      push('Firm', e.firm || 'General (any firm)');
      push('Category', e.category);
      push('Responsibilities & characteristics', e.responsibilities);
      push('Skills & tools', e.skills);
      push('Comp notes', e.comp);
    }
    push('Notes', e.notes);

    body.innerHTML = `<div class="card">${kvs.join('') || '<div class="muted">No details yet — hit Edit to fill this in, or Ask Dexter.</div>'}
      <div style="margin-top:10px">${(e.tags || []).map((t) => `<span class="chip clickable" data-tag="${esc(t)}">#${esc(t)}</span>`).join('')}</div>
      <div class="small muted" style="margin-top:10px">Updated ${fmtDate(e.updated)}</div></div>`;
    $$('[data-tag]', body).forEach((ch) => ch.addEventListener('click', () => renderSection(section, ch.dataset.tag)));
  }

  // ---------- company detail ----------
  function renderCompanyDetail(body, e) {
    const perf = [...(e.performance || [])].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const deals = [...(e.deals || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const roles = e.rolesList || [];

    body.innerHTML = `
      <div class="card">
        ${e.type ? `<span class="chip indigo">${esc(e.type)}</span>` : ''}
        ${e.hq ? `<span class="chip">${esc(e.hq)}</span>` : ''}
        ${(e.tags || []).map((t) => `<span class="chip">#${esc(t)}</span>`).join('')}
        ${e.goals ? `<div class="kv" style="margin-top:10px"><div class="k">Goals & strategy</div><div class="v">${esc(e.goals)}</div></div>` : ''}
        ${e.notes ? `<div class="kv"><div class="k">Notes</div><div class="v">${esc(e.notes)}</div></div>` : ''}
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <h3>📈 Performance over time</h3>
          <button class="btn sm" id="addPerf">＋ datapoint</button>
        </div>
        <div class="chart-wrap"><canvas id="perfChart"></canvas></div>
        ${rowsTable(perf, ['date', 'metric', 'value', 'note'], 'perf')}
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <h3>🤝 Deals</h3><button class="btn sm" id="addDeal">＋ deal</button>
        </div>
        ${rowsTable(deals, ['date', 'name', 'market', 'assetType', 'size', 'note'], 'deal')}
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <h3>🧑‍💼 Roles at this firm</h3><button class="btn sm" id="addRoleHere">＋ link role</button>
        </div>
        <div id="firmRoles"></div>
      </div>`;

    // performance chart: one series per metric
    const byMetric = {};
    for (const p of perf) {
      if (p.value === '' || p.value === null || isNaN(Number(p.value))) continue;
      (byMetric[p.metric] = byMetric[p.metric] || []).push({ x: p.date, y: Number(p.value) });
    }
    Charts.line($('#perfChart'), Object.entries(byMetric).map(([label, points]) => ({ label, points })));

    $('#addPerf').addEventListener('click', () =>
      rowForm('Add performance datapoint',
        [{ k: 'date', label: 'Date', type: 'date', req: true }, { k: 'metric', label: 'Metric', req: true, ph: 'revenue, AUM, headcount…' },
         { k: 'value', label: 'Value', type: 'number', req: true }, { k: 'note', label: 'Note' }],
        (row) => { e.performance = e.performance || []; e.performance.push(row); Store.update('companies', e.id, {}); openDetail('companies', e.id); }));

    $('#addDeal').addEventListener('click', () =>
      rowForm('Add deal',
        [{ k: 'date', label: 'Date', type: 'date' }, { k: 'name', label: 'Deal name', req: true },
         { k: 'market', label: 'Market' }, { k: 'assetType', label: 'Asset type' },
         { k: 'size', label: 'Size ($, SF, units…)' }, { k: 'note', label: 'Note' }],
        (row) => { e.deals = e.deals || []; e.deals.push(row); Store.update('companies', e.id, {}); openDetail('companies', e.id); }));

    // roles stored in the roles section with firm === company name
    const firmRoles = Store.list('roles').filter((r) => (r.firm || '').toLowerCase() === e.name.toLowerCase());
    const fr = $('#firmRoles');
    if (!firmRoles.length) fr.innerHTML = '<div class="muted small">No roles linked. Add a role with this firm name and it shows up here.</div>';
    for (const r of firmRoles) fr.appendChild(entryCard('roles', r));
    $('#addRoleHere').addEventListener('click', () => entryForm('roles', { title: '', firm: e.name }));

    wireRowDeletes(body, e, 'companies', { perf: 'performance', deal: 'deals' });
  }

  // ---------- market detail: the custom dashboard ----------
  function renderMarketDetail(body, e) {
    const subs = Store.marketChildren(e.id);
    const parent = e.parentId ? Store.get('markets', e.parentId) : null;
    const stats = [...(e.stats || [])].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const metrics = [...new Set(stats.map((s) => s.metric).filter(Boolean))];
    const assetTypes = [...new Set([...(e.assetTypes || []), ...stats.map((s) => s.assetType).filter(Boolean)])];
    const serviceLines = [...new Set([...(e.serviceLines || []), ...stats.map((s) => s.serviceLine).filter(Boolean)])];

    body.innerHTML = `
      <div class="card">
        ${parent ? `<div class="small muted">Submarket of <a href="#" id="parentLink">${esc(parent.name)}</a></div>` : ''}
        ${e.description ? `<div class="kv" style="margin-top:6px"><div class="k">Qualitative description</div><div class="v">${esc(e.description)}</div></div>` : ''}
        ${e.notes ? `<div class="kv"><div class="k">Notes</div><div class="v">${esc(e.notes)}</div></div>` : ''}
        <div>${assetTypes.map((a) => `<span class="chip teal">${esc(a)}</span>`).join('')}
             ${serviceLines.map((s) => `<span class="chip indigo">${esc(s)}</span>`).join('')}
             ${(e.tags || []).map((t) => `<span class="chip">#${esc(t)}</span>`).join('')}</div>
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          <h3>📊 Market dashboard</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <select class="input" id="fMetric" style="width:auto"><option value="">All metrics</option>
              ${metrics.map((m) => `<option>${esc(m)}</option>`).join('')}</select>
            <select class="input" id="fAsset" style="width:auto"><option value="">All asset types</option>
              ${assetTypes.map((a) => `<option>${esc(a)}</option>`).join('')}</select>
            <select class="input" id="fLine" style="width:auto"><option value="">All service lines</option>
              ${serviceLines.map((s) => `<option>${esc(s)}</option>`).join('')}</select>
            <button class="btn sm primary" id="addStat">＋ datapoint</button>
          </div>
        </div>
        <div class="chart-wrap"><canvas id="trendChart"></canvas></div>
        <h3 style="margin:16px 0 6px">Latest by metric</h3>
        <div class="chart-wrap"><canvas id="latestChart"></canvas></div>
        <div id="statTable" style="margin-top:12px"></div>
      </div>

      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <h3>🏙 Submarkets</h3><button class="btn sm" id="addSub">＋ submarket</button>
        </div>
        <div id="subList"></div>
      </div>`;

    if (parent) $('#parentLink').addEventListener('click', (ev) => { ev.preventDefault(); openDetail('markets', parent.id); });

    const redraw = () => {
      const fm = $('#fMetric').value, fa = $('#fAsset').value, fl = $('#fLine').value;
      const filtered = stats.filter((s) =>
        (!fm || s.metric === fm) && (!fa || (s.assetType || '') === fa) && (!fl || (s.serviceLine || '') === fl));

      const byMetric = {};
      for (const s of filtered) {
        if (s.value === '' || s.value === null || isNaN(Number(s.value))) continue;
        (byMetric[s.metric] = byMetric[s.metric] || []).push({ x: s.date, y: Number(s.value) });
      }
      Charts.line($('#trendChart'), Object.entries(byMetric).map(([label, points]) => ({ label, points })));

      const latest = Object.entries(byMetric).map(([label, pts]) => {
        const last = [...pts].sort((a, b) => +new Date(a.x) - +new Date(b.x)).pop();
        return { label, value: last.y };
      });
      Charts.bar($('#latestChart'), latest);

      $('#statTable').innerHTML = rowsTable(
        [...filtered].sort((a, b) => (b.date || '').localeCompare(a.date || '')),
        ['date', 'metric', 'value', 'assetType', 'serviceLine', 'note'], 'stat');
      wireRowDeletes(body, e, 'markets', { stat: 'stats' });
    };
    ['fMetric', 'fAsset', 'fLine'].forEach((idSel) => $('#' + idSel).addEventListener('change', redraw));
    redraw();

    $('#addStat').addEventListener('click', () =>
      rowForm('Add market datapoint',
        [{ k: 'date', label: 'Date', type: 'date', req: true },
         { k: 'metric', label: 'Metric', req: true, ph: 'vacancy %, avg rent, cap rate, absorption…' },
         { k: 'value', label: 'Value', type: 'number', req: true },
         { k: 'assetType', label: 'Asset type', ph: 'office, industrial…' },
         { k: 'serviceLine', label: 'Service line', ph: 'leasing, capital markets, lender…' },
         { k: 'note', label: 'Note / source' }],
        (row) => { e.stats = e.stats || []; e.stats.push(row); Store.update('markets', e.id, {}); openDetail('markets', e.id); }));

    const subList = $('#subList');
    if (!subs.length) subList.innerHTML = '<div class="muted small">No submarkets yet.</div>';
    for (const s of subs) subList.appendChild(marketCard(s, 0));
    $('#addSub').addEventListener('click', () => entryForm('markets', { name: '', parentId: e.id }));
  }

  // ---------- shared row helpers ----------
  function rowsTable(rows, cols, kind) {
    if (!rows.length) return '<div class="muted small">No entries yet.</div>';
    const head = cols.map((c) => `<th>${esc(c)}</th>`).join('') + '<th></th>';
    const body = rows.map((r) => `<tr>${cols.map((c) =>
      `<td>${c === 'date' ? fmtDate(r[c]) : c === 'value' ? fmtNum(r[c]) : esc(r[c] ?? '')}</td>`).join('')}
      <td><button class="btn sm ghost rowdel" data-kind="${kind}" data-row="${esc(r._rid || '')}" title="delete">✕</button></td></tr>`).join('');
    return `<div style="overflow-x:auto"><table class="data"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function rowForm(title, fields, onSave) {
    const html = fields.map((f) => `<label class="fld"><span>${f.label}${f.req ? ' *' : ''}</span>
      <input class="input" data-k="${f.k}" type="${f.type || 'text'}" placeholder="${esc(f.ph || '')}"
        ${f.type === 'date' ? `value="${new Date().toISOString().slice(0, 10)}"` : ''}></label>`).join('');
    const m = openModal(`<h2>${esc(title)}</h2><div class="field-row">${html}</div>
      <div class="actions"><button class="btn" id="cancelBtn">Cancel</button>
      <button class="btn primary" id="okBtn">Add</button></div>`);
    $('#cancelBtn', m).addEventListener('click', closeModal);
    $('#okBtn', m).addEventListener('click', () => {
      const row = { _rid: Store.uid() };
      for (const f of fields) {
        const v = $(`[data-k="${f.k}"]`, m).value.trim();
        if (f.req && !v) return toast(`${f.label} is required.`, 'err');
        row[f.k] = f.type === 'number' ? (v === '' ? '' : Number(v.replace(/[$,%\s,]/g, ''))) : v;
      }
      closeModal();
      onSave(row);
      toast('Added ✓', 'ok');
    });
  }

  function wireRowDeletes(body, e, section, kindMap) {
    $$('.rowdel', body).forEach((b) => {
      b.onclick = (ev) => {
        ev.stopPropagation();
        const listKey = kindMap[b.dataset.kind];
        if (!listKey || !confirm('Delete this row?')) return;
        e[listKey] = (e[listKey] || []).filter((r) => (r._rid || '') !== b.dataset.row);
        Store.update(section, e.id, {});
        openDetail(section, e.id);
      };
    });
  }

  // ------------------------------------------------------------------
  // Dexter chat
  // ------------------------------------------------------------------
  let listening = false;

  function renderChat() {
    const c = $('#content');
    c.innerHTML = `
      <div id="chatPage">
        <div class="page-head" style="margin-bottom:8px">
          <div><h1>🤖 Ask Dexter</h1>
            <div class="sub">${AI.ready() ? 'Type or talk. Save any answer straight into your dex.' :
              '⚠️ No API key yet — add your Anthropic key in <a href="#" id="setKeyLink">Settings</a> to wake Dexter up.'}</div>
          </div>
          <div style="display:flex;gap:8px">
            <button class="btn sm ${Store.settings().speakReplies ? 'primary' : ''}" id="speakToggle" title="Read replies aloud">🔊 ${Store.settings().speakReplies ? 'On' : 'Off'}</button>
            <button class="btn sm" id="clearChatBtn">Clear</button>
          </div>
        </div>
        <div id="chatScroll"></div>
        <div id="chatComposer">
          <textarea class="input" id="chatInput" rows="1" placeholder="e.g. What's the difference between cap rate and yield on cost?"></textarea>
          ${AI.voiceSupported() ? '<button class="btn" id="micBtn" title="Talk">🎤</button>' : ''}
          <button class="btn primary" id="sendBtn">Send</button>
        </div>
      </div>`;

    const link = $('#setKeyLink');
    if (link) link.addEventListener('click', (ev) => { ev.preventDefault(); go('settings'); });

    renderChatHistory();
    $('#sendBtn').addEventListener('click', sendChat);
    $('#chatInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); }
    });
    $('#clearChatBtn').addEventListener('click', () => { Store.clearChat(); renderChatHistory(); });
    $('#speakToggle').addEventListener('click', () => {
      const on = !Store.settings().speakReplies;
      Store.saveSettings({ speakReplies: on });
      if (!on) AI.stopSpeaking();
      renderChat();
    });

    const mic = $('#micBtn');
    if (mic) mic.addEventListener('click', () => {
      const input = $('#chatInput');
      if (listening) { AI.stopListening(); return; }
      try {
        listening = true;
        mic.classList.add('rec');
        AI.startListening(
          (text) => { input.value = text; },
          (finalText) => {
            listening = false;
            mic.classList.remove('rec');
            input.value = finalText;
            if (finalText) sendChat();
          }
        );
      } catch (err) {
        listening = false;
        mic.classList.remove('rec');
        toast(err.message, 'err');
      }
    });
  }

  function renderChatHistory() {
    const scroll = $('#chatScroll');
    if (!scroll) return;
    scroll.innerHTML = '';
    const hist = Store.chatHistory();
    if (!hist.length) {
      scroll.innerHTML = `<div class="card"><b>Hey, I'm Dexter 👋</b><br>
        Ask me about any term, formula, company, market, or role — definitions, how to model it in Excel,
        when to use it, institutional vs boutique vs corporate context. Anything useful, hit
        <b>💾 Save to dex</b> and I'll turn it into structured entries.</div>`;
    }
    for (const m of hist) scroll.appendChild(chatBubble(m.role, m.content));
    scroll.scrollTop = scroll.scrollHeight;
  }

  function chatBubble(role, content, pending = false) {
    const b = el(`<div class="msg ${role}">${esc(content)}</div>`);
    if (role === 'assistant' && !pending) {
      const actions = el(`<div class="msg-actions">
        <button class="btn sm">💾 Save to dex</button>
        <button class="btn sm ghost">🔊</button>
      </div>`);
      const [saveBtn, sayBtn] = actions.querySelectorAll('button');
      saveBtn.addEventListener('click', async () => {
        saveBtn.disabled = true;
        saveBtn.textContent = 'Extracting…';
        try {
          const proposed = await AI.extractFromAnswer(content);
          reviewImportModal(proposed, 'Dexter answer');
        } catch (err) { toast(err.message, 'err'); }
        saveBtn.disabled = false;
        saveBtn.textContent = '💾 Save to dex';
      });
      sayBtn.addEventListener('click', () => AI.speak(content));
      b.appendChild(actions);
    }
    return b;
  }

  function askDexter(q) {
    const input = $('#chatInput');
    if (!input) return;
    input.value = q;
    sendChat();
  }

  async function sendChat() {
    const input = $('#chatInput');
    const text = input.value.trim();
    if (!text) return;
    if (!AI.ready()) { toast('Add your Anthropic API key in Settings first.', 'err'); go('settings'); return; }
    input.value = '';
    Store.pushChat('user', text);
    const scroll = $('#chatScroll');
    scroll.appendChild(chatBubble('user', text));
    const thinking = chatBubble('assistant', 'Thinking…', true);
    scroll.appendChild(thinking);
    scroll.scrollTop = scroll.scrollHeight;
    try {
      const reply = await AI.chat(Store.chatHistory());
      Store.pushChat('assistant', reply);
      thinking.remove();
      scroll.appendChild(chatBubble('assistant', reply));
      scroll.scrollTop = scroll.scrollHeight;
      if (Store.settings().speakReplies) AI.speak(reply);
    } catch (err) {
      thinking.remove();
      scroll.appendChild(el(`<div class="msg assistant" style="border-color:var(--danger)">⚠️ ${esc(err.message)}</div>`));
    }
  }

  // ------------------------------------------------------------------
  // docs — upload & analyze
  // ------------------------------------------------------------------
  function renderDocs() {
    const c = $('#content');
    const docs = Store.getData().docs;
    c.innerHTML = `
      <div class="page-head">
        <div><h1>📄 Analyze documents</h1>
          <div class="sub">Upload market reports, deal memos, job descriptions… Dexter extracts terms, stats, companies, and roles into your dex.</div></div>
      </div>
      <div class="card">
        <label class="fld"><span>Upload file (.txt, .md, .csv, .pdf)</span>
          <input class="input" type="file" id="fileIn" accept=".txt,.md,.csv,.tsv,.json,.pdf"></label>
        <div class="muted small" style="margin:-4px 0 10px">…or paste text below</div>
        <label class="fld"><span>Paste text</span>
          <textarea class="input" id="pasteIn" style="min-height:120px" placeholder="Paste a report excerpt, article, job posting…"></textarea></label>
        <button class="btn primary" id="analyzeBtn">🔎 Analyze with Dexter</button>
        ${AI.ready() ? '' : '<div class="small" style="color:var(--warn);margin-top:8px">⚠️ Needs your Anthropic API key — set it in Settings.</div>'}
      </div>
      <div class="section-block" style="margin-top:18px"><h2>Analyzed documents</h2><div id="docLog"></div></div>`;

    const log = $('#docLog');
    if (!docs.length) log.innerHTML = '<div class="muted small">Nothing analyzed yet.</div>';
    for (const d of docs) {
      log.appendChild(el(`<div class="card">
        <b>${esc(d.name)}</b> <span class="small muted">· ${fmtDate(d.ts)} · imported ${d.importedCount} entries</span>
        <div class="small muted">${esc(d.summary || '')}</div></div>`));
    }

    $('#analyzeBtn').addEventListener('click', async () => {
      if (!AI.ready()) { toast('Add your Anthropic API key in Settings first.', 'err'); go('settings'); return; }
      const btn = $('#analyzeBtn');
      const file = $('#fileIn').files[0];
      const pasted = $('#pasteIn').value.trim();
      if (!file && !pasted) return toast('Pick a file or paste some text first.', 'err');
      btn.disabled = true;
      btn.textContent = '⏳ Reading…';
      try {
        const name = file ? file.name : 'Pasted text';
        const text = file ? await AI.readFileText(file) : pasted;
        if (!text.trim()) throw new Error('That file appears to be empty or unreadable.');
        btn.textContent = '🤖 Dexter is analyzing…';
        const proposed = await AI.analyzeDocument(name, text);
        reviewImportModal(proposed, name);
      } catch (err) {
        toast(err.message, 'err');
      }
      btn.disabled = false;
      btn.textContent = '🔎 Analyze with Dexter';
    });
  }

  // ------------------------------------------------------------------
  // review & import extracted entries
  // ------------------------------------------------------------------
  const FIELD_LABELS = {
    name: 'Name', title: 'Title', definition: 'Definition', formula: 'Formula',
    variables: 'Variables', whenToUse: 'When to use', excel: 'Excel modeling',
    institutional: 'Institutional', boutique: 'Boutique', corporate: 'Corporate',
    type: 'Type', hq: 'HQ', goals: 'Goals', notes: 'Notes', description: 'Description',
    parent: 'Parent market', firm: 'Firm', category: 'Category',
    responsibilities: 'Responsibilities', skills: 'Skills', comp: 'Comp'
  };

  // Line-by-line readback of every field Dexter interpreted for one entry.
  function readbackLines(section, it) {
    const lines = [];
    for (const [k, label] of Object.entries(FIELD_LABELS)) {
      if (typeof it[k] === 'string' && it[k].trim()) {
        lines.push(`<div class="small"><span style="color:var(--teal);font-weight:700">${label}:</span> ${esc(it[k])}</div>`);
      }
    }
    if ((it.assetTypes || []).length) lines.push(`<div class="small"><span style="color:var(--teal);font-weight:700">Asset types:</span> ${esc(it.assetTypes.join(', '))}</div>`);
    if ((it.serviceLines || []).length) lines.push(`<div class="small"><span style="color:var(--teal);font-weight:700">Service lines:</span> ${esc(it.serviceLines.join(', '))}</div>`);
    if ((it.tags || []).length) lines.push(`<div class="small"><span style="color:var(--teal);font-weight:700">Tags:</span> ${esc(it.tags.join(', '))}</div>`);
    for (const [key, cols] of [['stats', ['date', 'metric', 'value', 'assetType', 'serviceLine', 'note']],
                               ['performance', ['date', 'metric', 'value', 'note']],
                               ['deals', ['date', 'name', 'market', 'assetType', 'size', 'note']]]) {
      for (const row of it[key] || []) {
        const parts = cols.map((cName) => row[cName]).filter((v) => v !== undefined && v !== '' && v !== null);
        lines.push(`<div class="small"><span style="color:var(--indigo);font-weight:700">+ ${key.slice(0, -1)}:</span> ${esc(parts.join(' · '))}</div>`);
      }
    }
    return lines.join('');
  }

  function reviewImportModal(proposed, sourceName) {
    const groups = [];
    for (const section of Store.SECTIONS) {
      const items = (proposed[section] || []).filter((x) => x && (x.name || x.title));
      if (items.length) groups.push({ section, items });
    }
    if (!groups.length) return toast('Dexter found nothing structured to import.', 'err');

    const totals = groups.map((g) => `${g.items.length} ${META[g.section].label.toLowerCase()}`).join(', ');
    const takeaway = (proposed.takeaway || '').trim();

    const html = groups.map((g, gi) => `
      <div class="section-block">
        <h2>${META[g.section].ico} ${META[g.section].label}</h2>
        ${g.items.map((it, ii) => `
          <label class="card" style="display:flex;gap:10px;align-items:flex-start;cursor:pointer;margin-bottom:8px">
            <input type="checkbox" checked data-g="${gi}" data-i="${ii}" style="margin-top:4px">
            <div style="min-width:0;flex:1">
              <b>${esc(it.name || it.title)}</b>
              ${Store.list(g.section).some((x) => Store.entryTitle(g.section, x).toLowerCase() === (it.name || it.title).toLowerCase())
                ? '<span class="chip warn">merges into existing</span>' : ''}
              <div style="margin-top:4px">${readbackLines(g.section, it)}</div>
            </div>
          </label>`).join('')}
      </div>`).join('');

    const m = openModal(`
      <h2>🤖 Dexter's readback — confirm before saving</h2>
      <div class="card" style="border-left:3px solid var(--teal);margin-bottom:14px">
        <div class="small" style="color:var(--teal);font-weight:700;text-transform:uppercase;letter-spacing:.05em">Overall takeaway</div>
        <div style="margin:4px 0 6px">${takeaway ? esc(takeaway) : `From <b>${esc(sourceName)}</b>, I interpreted ${totals}.`}</div>
        <div class="small muted">Source: ${esc(sourceName)}. Below is exactly what I'll save, line by line — nothing is added until you confirm. Uncheck anything I got wrong; entries matching an existing name are merged, not duplicated.</div>
      </div>
      ${html}
      <div class="actions">
        <button class="btn" id="cancelBtn">✕ Reject all</button>
        <button class="btn primary" id="importBtn">✓ Confirm & save selected</button>
      </div>`, { wide: true });

    $('#cancelBtn', m).addEventListener('click', closeModal);
    $('#importBtn', m).addEventListener('click', () => {
      let count = 0;
      const checked = $$('input[type=checkbox]', m).filter((cb) => cb.checked);
      for (const cb of checked) {
        const g = groups[+cb.dataset.g];
        const item = g.items[+cb.dataset.i];
        importEntry(g.section, item);
        count++;
      }
      Store.logDoc(sourceName, groups.map((g) => `${g.items.length} ${META[g.section].label.toLowerCase()}`).join(', '), count);
      closeModal();
      toast(`Imported ${count} entr${count === 1 ? 'y' : 'ies'} ✓`, 'ok');
      go(currentView === 'detail' ? 'dashboard' : currentView, currentArg);
    });
  }

  function stampRows(rows) {
    return (rows || []).map((r) => ({ ...r, _rid: Store.uid() }));
  }

  function importEntry(section, item) {
    const name = item.name || item.title;
    const existing = Store.list(section).find(
      (e) => Store.entryTitle(section, e).toLowerCase() === name.toLowerCase()
    );

    if (section === 'markets') {
      let parentId = '';
      if (item.parent) {
        let parent = Store.list('markets').find((mm) => mm.name.toLowerCase() === item.parent.toLowerCase());
        if (!parent) parent = Store.add('markets', { name: item.parent, assetTypes: [], serviceLines: [], stats: [], tags: [] });
        parentId = parent.id;
      }
      const stats = stampRows(item.stats);
      if (existing) {
        Store.update('markets', existing.id, {
          description: existing.description || item.description || '',
          parentId: existing.parentId || parentId,
          assetTypes: [...new Set([...(existing.assetTypes || []), ...(item.assetTypes || [])])],
          serviceLines: [...new Set([...(existing.serviceLines || []), ...(item.serviceLines || [])])],
          stats: [...(existing.stats || []), ...stats],
          tags: [...new Set([...(existing.tags || []), ...(item.tags || [])])]
        });
      } else {
        Store.add('markets', {
          name, parentId,
          description: item.description || '',
          assetTypes: item.assetTypes || [],
          serviceLines: item.serviceLines || [],
          stats,
          notes: '', tags: item.tags || []
        });
      }
      return;
    }

    if (section === 'companies') {
      const perf = stampRows(item.performance);
      const deals = stampRows(item.deals);
      if (existing) {
        Store.update('companies', existing.id, {
          type: existing.type || item.type || '',
          goals: existing.goals || item.goals || '',
          notes: [existing.notes, item.notes].filter(Boolean).join('\n'),
          performance: [...(existing.performance || []), ...perf],
          deals: [...(existing.deals || []), ...deals],
          tags: [...new Set([...(existing.tags || []), ...(item.tags || [])])]
        });
      } else {
        Store.add('companies', {
          name, type: item.type || '', hq: item.hq || '',
          goals: item.goals || '', notes: item.notes || '',
          performance: perf, deals: deals, tags: item.tags || []
        });
      }
      return;
    }

    // terms / formulas / roles — fill blanks on merge
    const clean = { ...item };
    delete clean.parent; delete clean.stats; delete clean.performance; delete clean.deals;
    if (existing) {
      const patch = {};
      for (const [k, v] of Object.entries(clean)) {
        if (k === 'tags') patch.tags = [...new Set([...(existing.tags || []), ...(v || [])])];
        else if (v && !existing[k]) patch[k] = v;
      }
      Store.update(section, existing.id, patch);
    } else {
      clean.tags = clean.tags || [];
      Store.add(section, clean);
    }
  }

  // ------------------------------------------------------------------
  // settings
  // ------------------------------------------------------------------
  function renderSettings() {
    const c = $('#content');
    const s = Store.settings();
    const p = Store.currentProfile();
    c.innerHTML = `
      <div class="page-head"><div><h1>⚙️ Settings</h1><div class="sub">Profile: ${esc(p.name)}</div></div></div>

      <div class="card">
        <h3 style="margin-bottom:10px">🤖 Dexter (AI agent)</h3>
        ${isCloud() ? `
        <div class="small muted" style="margin-bottom:10px">
          ☁️ Dexter runs through your workspace's secure proxy — members don't need their own API key.
          The Anthropic key lives only in your Supabase project's secrets.
        </div>` : `
        <label class="fld"><span>Anthropic API key</span>
          <input class="input mono" id="apiKeyIn" type="password" value="${esc(s.apiKey || '')}" placeholder="sk-ant-…"></label>`}
        <label class="fld"><span>Model</span>
          <select class="input" id="modelIn">
            ${['claude-sonnet-5', 'claude-opus-4-8', 'claude-haiku-4-5-20251001']
              .map((mo) => `<option ${s.model === mo ? 'selected' : ''}>${mo}</option>`).join('')}
          </select></label>
        ${isCloud() ? '' : `<div class="small muted" style="margin-bottom:10px">
          Your key is stored only in this browser and sent only to Anthropic's API.
          Get one at <a href="https://console.anthropic.com" target="_blank" rel="noopener">console.anthropic.com</a>.
        </div>`}
        <button class="btn primary" id="saveAiBtn">Save AI settings</button>
        <button class="btn" id="testAiBtn">Test connection</button>
      </div>

      ${isCloud() ? `
      <div class="card">
        <h3 style="margin-bottom:10px">☁️ Workspace — ${esc(Cloud.currentWorkspace().name)}</h3>
        <div class="small muted" style="margin-bottom:10px">Your role: <b>${esc(Cloud.currentRole() || '')}</b>. Everyone below shares this library across all their devices.</div>
        <div id="memberList" class="small muted">Loading members…</div>
        ${Cloud.currentRole() === 'owner' && Cloud.currentWorkspace().plan === 'team' ? `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;align-items:flex-end">
          <label class="fld" style="flex:2;min-width:180px;margin:0"><span>Invite by email</span>
            <input class="input" id="invEmail" type="email" placeholder="teammate@firm.com"></label>
          <label class="fld" style="flex:1;min-width:110px;margin:0"><span>Role</span>
            <select class="input" id="invRole"><option value="editor">editor</option><option value="viewer">viewer</option></select></label>
          <button class="btn primary" id="invBtn">Invite</button>
        </div>
        <div class="small muted" style="margin-top:8px">They sign up with that email at this same site URL and land in your workspace automatically.</div>
        <div id="inviteList" style="margin-top:8px"></div>`
        : Cloud.currentRole() === 'owner' ? `<div class="small muted" style="margin-top:10px">👤 Solo plan — upgrade to Team in <b>Plan &amp; billing</b> below to invite people.</div>` : ''}
      </div>

      <div class="card">
        <h3 style="margin-bottom:10px">💳 Plan & billing</h3>
        <div id="planPanel" class="small muted">Loading plan…</div>
      </div>` : ''}

      <div class="card">
        <h3 style="margin-bottom:10px">💾 Backup & sync</h3>
        <div class="small muted" style="margin-bottom:10px">
          ${isCloud()
            ? 'Your library lives in the cloud and syncs automatically — exports here are optional backups (and the way to bring in data from local-mode DealDex).'
            : 'Data lives on this device. To sync phone ↔ computer: export here, then import on the other device (merge keeps both sides\' entries).'}
        </div>
        <button class="btn" id="exportBtn">⬇️ Export data (JSON)</button>
        <button class="btn" id="importMergeBtn">⬆️ Import & merge</button>
        <button class="btn" id="importReplaceBtn">⚠️ Import & replace</button>
        <input type="file" id="importFile" accept=".json" class="hidden">
      </div>

      <div class="card">
        <h3 style="margin-bottom:10px">📱 Install on your phone</h3>
        <div class="small muted">Open this site in your phone browser → Share → “Add to Home Screen.” DealDex installs like an app and works offline.</div>
      </div>

      <div class="card">
        <h3 style="margin-bottom:10px">🧹 Danger zone</h3>
        <button class="btn" id="clearChatBtn2">Clear chat history</button>
        <button class="btn danger" id="deleteProfileBtn">Delete this profile & all its data</button>
      </div>`;

    const aiPatch = () => {
      const patch = { model: $('#modelIn').value };
      const keyIn = $('#apiKeyIn');
      if (keyIn) patch.apiKey = keyIn.value.trim();
      return patch;
    };
    $('#saveAiBtn').addEventListener('click', () => {
      Store.saveSettings(aiPatch());
      toast('AI settings saved ✓', 'ok');
    });
    $('#testAiBtn').addEventListener('click', async () => {
      Store.saveSettings(aiPatch());
      const btn = $('#testAiBtn');
      btn.disabled = true; btn.textContent = 'Testing…';
      try {
        await AI.callClaude([{ role: 'user', content: 'Reply with the single word: ready' }], { system: 'Be terse.', maxTokens: 10 });
        toast('Dexter is online ✓', 'ok');
      } catch (err) { toast(err.message, 'err'); }
      btn.disabled = false; btn.textContent = 'Test connection';
    });

    $('#exportBtn').addEventListener('click', () => {
      const blob = new Blob([Store.exportAll()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `dealdex-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    });

    const importFile = $('#importFile');
    let importMode = 'merge';
    $('#importMergeBtn').addEventListener('click', () => { importMode = 'merge'; importFile.click(); });
    $('#importReplaceBtn').addEventListener('click', () => {
      if (!confirm('Replace ALL data in this profile with the imported file?')) return;
      importMode = 'replace';
      importFile.click();
    });
    importFile.addEventListener('change', async () => {
      const f = importFile.files[0];
      if (!f) return;
      try {
        const res = Store.importAll(await f.text(), importMode);
        if (isCloud()) {
          // push the whole (post-import) library to the cloud so other devices/members see it
          toast('Import done — syncing to cloud…', 'ok');
          for (const section of Store.SECTIONS) {
            for (const entry of Store.list(section)) {
              await Cloud.mirror({ kind: 'upsert', section, entry });
            }
          }
        }
        toast(res.mode === 'replace' ? 'Data replaced ✓' : `Merged ${res.added} new entries ✓`, 'ok');
        go('dashboard');
      } catch (err) { toast('Import failed: ' + err.message, 'err'); }
      importFile.value = '';
    });

    $('#clearChatBtn2').addEventListener('click', () => { Store.clearChat(); toast('Chat cleared', 'ok'); });
    const delBtn = $('#deleteProfileBtn');
    if (isCloud()) {
      // cloud data belongs to the workspace — deleting it is a Supabase dashboard action
      delBtn.classList.add('hidden');
    } else {
      delBtn.addEventListener('click', () => {
        if (!confirm(`Delete profile "${p.name}" and ALL its data? This cannot be undone.`)) return;
        if (!confirm('Really sure? Export a backup first if in doubt.')) return;
        Store.deleteProfile(p.id);
        Store.resetCache();
        showLogin();
      });
    }

    if (isCloud()) { loadWorkspacePanel(); renderPlanPanel(); }
  }

  async function renderPlanPanel() {
    const panel = $('#planPanel');
    if (!panel) return;
    const ws = Cloud.currentWorkspace();
    const isOwner = Cloud.currentRole() === 'owner';
    const planNames = { solo: '👤 Solo', team: '👥 Team' };
    let seatLine = '';
    try {
      const [members, invites] = await Promise.all([Cloud.listMembers(), Cloud.listInvites()]);
      seatLine = `${members.length + invites.length} of ${ws.seat_limit} seats used`;
    } catch { seatLine = `${ws.seat_limit} seat${ws.seat_limit === 1 ? '' : 's'}`; }

    const packSum = await Content.summary();
    panel.innerHTML = `
      <div style="margin-bottom:8px">
        Current plan: <b>${planNames[ws.plan] || ws.plan}</b>
        <span class="chip ${ws.subscription_status === 'active' ? 'teal' : ''}">${esc(ws.subscription_status)}</span>
        ${ws.seeded ? '<span class="chip indigo">📚 preloaded</span>' : ''}
      </div>
      <div style="margin-bottom:10px">${esc(seatLine)}</div>`;
    if (!isOwner) {
      panel.innerHTML += '<div>Only the owner can change the plan or billing.</div>';
      return;
    }

    // load starter content (if not already seeded)
    if (!ws.seeded && packSum) {
      const loadCard = el(`<div style="margin-bottom:12px">
        <button class="btn" id="loadPackBtn">📚 Load ${packSum.total}-entry CRE starter pack into this workspace</button>
        <div class="small muted" style="margin-top:4px">One-time. Adds curated definitions, formulas, companies, markets & roles you can edit or delete.</div></div>`);
      loadCard.querySelector('#loadPackBtn').addEventListener('click', async (e) => {
        if (!confirm(`Add ${packSum.total} starter entries to this workspace?`)) return;
        const b = e.target; b.disabled = true;
        try {
          await Cloud.seedEntries(await Content.rows(), (d, t) => { b.textContent = `Loading… ${d}/${t}`; });
          toast('Starter pack loaded ✓ — refreshing…', 'ok');
          startCloudSession();
        } catch (err) { toast(err.message, 'err'); b.disabled = false; b.textContent = 'Load starter pack'; }
      });
      panel.appendChild(loadCard);
    }

    // plan changes: Stripe if configured, else manual owner/dev control
    if (Cloud.stripeConfigured()) {
      const buy = el(`<div style="display:flex;gap:8px;flex-wrap:wrap">
        ${ws.plan !== 'solo' ? '<button class="btn" data-plan="solo">Switch to Solo</button>' : ''}
        ${ws.plan !== 'team' ? '<button class="btn primary" data-plan="team">Upgrade to Team (checkout)</button>' : ''}
      </div>`);
      buy.querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', async () => {
        try { await Cloud.startCheckout(b.dataset.plan); }
        catch (err) { toast(err.message, 'err'); }
      }));
      panel.appendChild(buy);
    } else {
      const manual = el(`<div>
        <div class="small muted" style="margin-bottom:6px">Stripe isn't configured yet — as owner you can set the plan manually (for testing or comps). Add Stripe price IDs in <span class="mono">js/config.js</span> to sell plans automatically.</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end">
          <label class="fld" style="margin:0"><span>Plan</span>
            <select class="input" id="planSel"><option value="solo" ${ws.plan === 'solo' ? 'selected' : ''}>Solo</option><option value="team" ${ws.plan === 'team' ? 'selected' : ''}>Team</option></select></label>
          <label class="fld" style="margin:0"><span>Seats</span><input class="input" id="seatsIn" type="number" min="1" value="${ws.seat_limit}" style="width:90px"></label>
          <button class="btn primary" id="setPlanBtn">Apply</button>
        </div></div>`);
      manual.querySelector('#setPlanBtn').addEventListener('click', async () => {
        try {
          await Cloud.setPlan($('#planSel', manual).value, Number($('#seatsIn', manual).value) || 1);
          toast('Plan updated ✓', 'ok');
          renderPlanPanel();
        } catch (err) { toast(err.message, 'err'); }
      });
      panel.appendChild(manual);
    }
  }

  async function loadWorkspacePanel() {
    const memberList = $('#memberList');
    if (!memberList) return;
    const isOwner = Cloud.currentRole() === 'owner';
    try {
      const members = await Cloud.listMembers();
      memberList.innerHTML = '';
      for (const m of members) {
        const row = el(`<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--line)">
          <div><b>${esc(m.display_name || m.email)}</b> <span class="small muted">${esc(m.email)}</span></div>
          <div style="display:flex;gap:6px;align-items:center">
            <span class="chip ${m.role === 'owner' ? 'teal' : 'indigo'}">${esc(m.role)}</span>
            ${isOwner && m.role !== 'owner' ? `<button class="btn sm ghost" data-uid="${esc(m.user_id)}" title="remove">✕</button>` : ''}
          </div></div>`);
        const rm = row.querySelector('[data-uid]');
        if (rm) rm.addEventListener('click', async () => {
          if (!confirm(`Remove ${m.email} from the workspace?`)) return;
          try { await Cloud.removeMember(m.user_id); toast('Removed', 'ok'); loadWorkspacePanel(); }
          catch (err) { toast(err.message, 'err'); }
        });
        memberList.appendChild(row);
      }
    } catch (err) {
      memberList.textContent = 'Could not load members: ' + err.message;
    }

    if (!isOwner) return;
    const invBtn = $('#invBtn');
    if (invBtn && !invBtn.dataset.wired) {
      invBtn.dataset.wired = '1';
      invBtn.addEventListener('click', async () => {
        const email = $('#invEmail').value.trim();
        if (!email) return toast('Enter an email to invite.', 'err');
        try {
          await Cloud.invite(email, $('#invRole').value);
          $('#invEmail').value = '';
          toast(`Invited ${email} ✓ — tell them to sign up at this site with that email.`, 'ok');
          loadWorkspacePanel();
        } catch (err) { toast(err.message, 'err'); }
      });
    }
    const invList = $('#inviteList');
    if (invList) {
      try {
        const invites = await Cloud.listInvites();
        invList.innerHTML = invites.length ? '<div class="small muted" style="margin-top:4px">Pending invites:</div>' : '';
        for (const inv of invites) {
          const row = el(`<div class="small" style="display:flex;justify-content:space-between;align-items:center;padding:4px 0">
            <span>${esc(inv.email)} <span class="chip">${esc(inv.role)}</span></span>
            <button class="btn sm ghost">revoke</button></div>`);
          row.querySelector('button').addEventListener('click', async () => {
            await Cloud.revokeInvite(inv.id); loadWorkspacePanel();
          });
          invList.appendChild(row);
        }
      } catch { /* non-fatal */ }
    }
  }

  // ------------------------------------------------------------------
  boot();
})();
