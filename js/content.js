/* ============================================================
   DealDex — content.js
   Loads the curated CRE starter content pack and seeds it into
   a workspace (cloud) or profile (local). Powers the "preloaded"
   product tier. Idempotent: a workspace/profile is only seeded
   once (tracked by a `seeded` flag).
   ============================================================ */

const Content = (() => {
  const PACK_URL = 'content/cre-starter-pack.json';
  let packCache = null;

  async function load() {
    if (packCache) return packCache;
    const res = await fetch(PACK_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error('Could not load the starter content pack.');
    packCache = await res.json();
    return packCache;
  }

  async function summary() {
    try {
      const pack = await load();
      const counts = {};
      let total = 0;
      for (const s of Store.SECTIONS) {
        const n = (pack.sections[s] || []).length;
        counts[s] = n;
        total += n;
      }
      return { name: pack.name, version: pack.version, counts, total };
    } catch {
      return null;
    }
  }

  // Flatten the pack into [{section, entry}] with fresh ids so the same
  // pack can seed many workspaces without id collisions.
  async function rows() {
    const pack = await load();
    const out = [];
    for (const section of Store.SECTIONS) {
      for (const raw of pack.sections[section] || []) {
        const entry = Object.assign({}, raw, { id: Store.uid() });
        out.push({ section, entry });
      }
    }
    return out;
  }

  // ---- local mode: add straight into the Store ----
  async function seedLocal(onProgress) {
    const rs = await rows();
    let i = 0;
    for (const { section, entry } of rs) {
      Store.addQuiet(section, entry); // no per-entry cloud emit needed in local mode
      if (onProgress && (++i % 10 === 0)) onProgress(i, rs.length);
    }
    Store.save();
    return rs.length;
  }

  // ---- cloud mode: bulk insert into Supabase ----
  async function seedCloud(onProgress) {
    const rs = await rows();
    const count = await Cloud.seedEntries(rs, onProgress);
    // reflect immediately in the local cache/UI without a full reload
    for (const { section, entry } of rs) Store.addQuiet(section, entry);
    Store.save();
    return count;
  }

  return { load, summary, rows, seedLocal, seedCloud };
})();
