/* ============================================================
   DealDex — store.js
   Profiles, PIN login, and all data persistence (localStorage).
   Data lives entirely on this device; use Export/Import in
   Settings to move it between phone and computer.
   ============================================================ */

const Store = (() => {
  const PROFILES_KEY = 'dd_profiles';
  const SESSION_KEY = 'dd_session';

  // ---------- helpers ----------
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const now = () => new Date().toISOString();

  async function hashPin(pin, salt) {
    const data = new TextEncoder().encode(salt + '::' + pin);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  function readJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function writeJSON(key, val) {
    localStorage.setItem(key, JSON.stringify(val));
  }

  // ---------- profiles / auth ----------
  function listProfiles() {
    return readJSON(PROFILES_KEY, []);
  }

  async function createProfile(name, pin) {
    const profiles = listProfiles();
    if (profiles.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      throw new Error('A profile with that name already exists.');
    }
    const salt = uid();
    const profile = {
      id: uid(),
      name,
      salt,
      pinHash: pin ? await hashPin(pin, salt) : null,
      created: now()
    };
    profiles.push(profile);
    writeJSON(PROFILES_KEY, profiles);
    return profile;
  }

  async function login(profileId, pin) {
    const p = listProfiles().find((x) => x.id === profileId);
    if (!p) throw new Error('Profile not found.');
    if (p.pinHash) {
      const h = await hashPin(pin || '', p.salt);
      if (h !== p.pinHash) throw new Error('Wrong PIN.');
    }
    localStorage.setItem(SESSION_KEY, profileId);
    return p;
  }

  function logout() {
    localStorage.removeItem(SESSION_KEY);
  }

  function currentProfile() {
    const id = localStorage.getItem(SESSION_KEY);
    if (!id) return null;
    return listProfiles().find((p) => p.id === id) || null;
  }

  // Cloud mode: log in as a device-cached profile tied to the cloud user,
  // so all existing pages work unchanged on top of cloud-synced data.
  function cloudSession(userId, name) {
    const profiles = listProfiles();
    let p = profiles.find((x) => x.id === 'cloud_' + userId);
    if (!p) {
      p = { id: 'cloud_' + userId, name, salt: '', pinHash: null, cloud: true, created: now() };
      profiles.push(p);
      writeJSON(PROFILES_KEY, profiles);
    } else if (p.name !== name) {
      p.name = name;
      writeJSON(PROFILES_KEY, profiles);
    }
    localStorage.setItem(SESSION_KEY, p.id);
    resetCache();
    return p;
  }

  // Replace library sections/pins with the cloud copy (cloud is source of
  // truth on login); chat history and device-only settings stay local.
  function seedCloud(sections, pins, settings) {
    const d = getData();
    for (const s of SECTIONS) d[s] = sections[s] || [];
    d.pins = pins || [];
    d.settings = Object.assign({}, d.settings, settings || {});
    save();
  }

  function deleteProfile(profileId) {
    writeJSON(PROFILES_KEY, listProfiles().filter((p) => p.id !== profileId));
    localStorage.removeItem('dd_data_' + profileId);
    if (localStorage.getItem(SESSION_KEY) === profileId) logout();
  }

  // ---------- per-profile data ----------
  const SECTIONS = ['terms', 'formulas', 'companies', 'markets', 'roles'];

  function blankData() {
    return {
      terms: [],      // definitions
      formulas: [],
      companies: [],
      markets: [],
      roles: [],
      docs: [],       // analyzed document log
      pins: [],       // [{section, id}] pinned to dashboard
      chat: [],       // chat history [{role, content, ts}]
      settings: { apiKey: '', model: 'claude-sonnet-5', speakReplies: false }
    };
  }

  let cache = null;
  let cacheFor = null;

  function dataKey() {
    const p = currentProfile();
    if (!p) throw new Error('Not logged in.');
    return 'dd_data_' + p.id;
  }

  function getData() {
    const key = dataKey();
    if (cache && cacheFor === key) return cache;
    cache = Object.assign(blankData(), readJSON(key, {}));
    cacheFor = key;
    return cache;
  }

  function save() {
    if (cache && cacheFor) writeJSON(cacheFor, cache);
  }

  function resetCache() {
    cache = null;
    cacheFor = null;
  }

  // ---------- change hook (cloud write-through) ----------
  let onChange = null; // set by cloud.js: receives {kind:'upsert'|'delete'|'prefs', ...}
  function setOnChange(fn) { onChange = fn; }
  function emit(op) { if (onChange) { try { onChange(op); } catch { /* never block UI */ } } }
  function prefsOp() {
    const d = getData();
    const { apiKey, ...safeSettings } = d.settings; // API key never leaves the device
    return { kind: 'prefs', pins: d.pins, settings: safeSettings };
  }

  // ---------- CRUD ----------
  function list(section) {
    return getData()[section] || [];
  }

  function get(section, id) {
    return list(section).find((e) => e.id === id) || null;
  }

  function add(section, entry) {
    const d = getData();
    entry.id = entry.id || uid();
    entry.created = entry.created || now();
    entry.updated = now();
    d[section].push(entry);
    save();
    emit({ kind: 'upsert', section, entry });
    return entry;
  }

  // Add without saving/emitting per entry — for bulk seeding. Caller calls save().
  function addQuiet(section, entry) {
    const d = getData();
    entry.id = entry.id || uid();
    entry.created = entry.created || now();
    entry.updated = now();
    d[section].push(entry);
    return entry;
  }

  function update(section, id, patch) {
    const e = get(section, id);
    if (!e) return null;
    Object.assign(e, patch, { updated: now() });
    save();
    emit({ kind: 'upsert', section, entry: e });
    return e;
  }

  function remove(section, id) {
    const d = getData();
    d[section] = d[section].filter((e) => e.id !== id);
    d.pins = d.pins.filter((p) => !(p.section === section && p.id === id));
    save();
    emit({ kind: 'delete', section, id });
    emit(prefsOp());
  }

  // ---------- pins ----------
  function togglePin(section, id) {
    const d = getData();
    const i = d.pins.findIndex((p) => p.section === section && p.id === id);
    if (i >= 0) d.pins.splice(i, 1);
    else d.pins.push({ section, id });
    save();
    emit(prefsOp());
    return i < 0;
  }
  function isPinned(section, id) {
    return getData().pins.some((p) => p.section === section && p.id === id);
  }

  // ---------- chat history ----------
  function chatHistory() {
    return getData().chat;
  }
  function pushChat(role, content) {
    const d = getData();
    d.chat.push({ role, content, ts: now() });
    if (d.chat.length > 200) d.chat = d.chat.slice(-200);
    save();
  }
  function clearChat() {
    getData().chat = [];
    save();
  }

  // ---------- settings ----------
  function settings() {
    return getData().settings;
  }
  function saveSettings(patch) {
    Object.assign(getData().settings, patch);
    save();
    emit(prefsOp());
  }

  // ---------- docs log ----------
  function logDoc(name, summary, importedCount) {
    const d = getData();
    d.docs.unshift({ id: uid(), name, summary, importedCount, ts: now() });
    if (d.docs.length > 100) d.docs = d.docs.slice(0, 100);
    save();
  }

  // ---------- search ----------
  function entryTitle(section, e) {
    return e.name || e.title || '(untitled)';
  }

  function searchable(section, e) {
    const parts = [entryTitle(section, e)];
    for (const k of ['definition', 'formula', 'whenToUse', 'excel', 'description', 'notes',
                     'goals', 'responsibilities', 'skills', 'firm', 'category', 'type',
                     'institutional', 'boutique', 'corporate', 'comp', 'variables']) {
      if (typeof e[k] === 'string') parts.push(e[k]);
    }
    if (Array.isArray(e.tags)) parts.push(e.tags.join(' '));
    return parts.join(' \n ').toLowerCase();
  }

  function search(query) {
    const q = query.trim().toLowerCase();
    if (!q) return {};
    const words = q.split(/\s+/);
    const out = {};
    for (const section of SECTIONS) {
      const hits = list(section).filter((e) => {
        const hay = searchable(section, e);
        return words.every((w) => hay.includes(w));
      });
      if (hits.length) out[section] = hits;
    }
    return out;
  }

  // ---------- export / import ----------
  function exportAll() {
    const p = currentProfile();
    return JSON.stringify(
      { app: 'DealDex', version: 1, profile: p ? p.name : null, exported: now(), data: getData() },
      null, 2
    );
  }

  function importAll(json, mode) {
    const parsed = JSON.parse(json);
    const incoming = parsed.data || parsed; // accept raw data objects too
    const d = getData();
    if (mode === 'replace') {
      const fresh = Object.assign(blankData(), incoming);
      // keep current API key unless the import brings one
      if (!fresh.settings.apiKey && d.settings.apiKey) fresh.settings.apiKey = d.settings.apiKey;
      cache = fresh;
      save();
      return { mode: 'replace' };
    }
    // merge: add entries whose id OR name doesn't already exist
    let added = 0;
    for (const section of SECTIONS) {
      const existing = d[section];
      const names = new Set(existing.map((e) => (entryTitle(section, e) || '').toLowerCase()));
      const ids = new Set(existing.map((e) => e.id));
      for (const e of incoming[section] || []) {
        if (ids.has(e.id) || names.has((entryTitle(section, e) || '').toLowerCase())) continue;
        existing.push(e);
        added++;
      }
    }
    save();
    return { mode: 'merge', added };
  }

  // ---------- market helpers ----------
  function marketChildren(marketId) {
    return list('markets').filter((m) => m.parentId === marketId);
  }
  function topMarkets() {
    const all = list('markets');
    const ids = new Set(all.map((m) => m.id));
    return all.filter((m) => !m.parentId || !ids.has(m.parentId));
  }

  return {
    SECTIONS, uid, now,
    listProfiles, createProfile, login, logout, currentProfile, deleteProfile, resetCache,
    cloudSession, seedCloud, setOnChange,
    list, get, add, addQuiet, update, remove,
    togglePin, isPinned,
    chatHistory, pushChat, clearChat,
    settings, saveSettings,
    logDoc,
    search, entryTitle,
    exportAll, importAll,
    marketChildren, topMarkets,
    getData, save
  };
})();
