/* ============================================================
   DealDex — cloud.js
   Cloud accounts layer (Supabase). Active only when
   js/config.js has supabaseUrl + supabaseAnonKey filled in;
   otherwise the app stays in local mode and this file is inert.

   Design: the Store keeps working as the fast in-memory/local
   cache; every entry change is mirrored (write-through) to the
   cloud. On login the cloud is the source of truth. Changes made
   while offline are queued and flushed on the next sync.
   ============================================================ */

const Cloud = (() => {
  const cfg = window.DEALDEX_CONFIG || {};
  const PENDING_KEY = 'dd_cloud_pending';
  const CDN = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

  let client = null;
  let user = null;
  let workspace = null; // {id, name, owner}
  let role = null;      // 'owner' | 'editor' | 'viewer'

  const enabled = () => !!(cfg.supabaseUrl && cfg.supabaseAnonKey);

  async function init() {
    if (!enabled() || client) return;
    const mod = await import(CDN);
    client = mod.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    const { data } = await client.auth.getSession();
    user = data.session ? data.session.user : null;
  }

  // ---------- auth ----------
  async function signUp(displayName, email, password) {
    const { data, error } = await client.auth.signUp({
      email, password,
      options: { data: { display_name: displayName } }
    });
    if (error) throw new Error(error.message);
    user = data.session ? data.user : null;
    // If email confirmation is on, there's no session yet.
    return { needsConfirmation: !data.session };
  }

  async function signIn(email, password) {
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    user = data.user;
  }

  async function signOut() {
    try { await client.auth.signOut(); } catch { /* ignore */ }
    user = null; workspace = null; role = null;
  }

  const currentUser = () => user;
  const currentWorkspace = () => workspace;
  const currentRole = () => role;
  const canEdit = () => role === 'owner' || role === 'editor';

  // ---------- bootstrap after login ----------
  async function bootstrap() {
    if (!user) throw new Error('Not signed in.');
    const displayName = (user.user_metadata && user.user_metadata.display_name) || user.email.split('@')[0];

    // profile row (display name for member lists)
    await client.from('profiles').upsert({ id: user.id, display_name: displayName });

    // convert any pending invites for this email into memberships
    try { await client.rpc('accept_pending_invites'); } catch { /* non-fatal */ }

    // find my workspaces (RLS limits to memberships); create one if none
    let { data: wss, error } = await client.from('workspaces').select('*').order('created_at');
    if (error) throw new Error('Could not load workspaces: ' + error.message);
    if (!wss || !wss.length) {
      const { data: created, error: cErr } = await client
        .from('workspaces')
        .insert({ name: `${displayName}'s Dex`, owner: user.id })
        .select()
        .single();
      if (cErr) throw new Error('Could not create workspace: ' + cErr.message);
      wss = [created];
    }
    workspace = wss[0]; // v2 scaffold: first workspace; multi-workspace switcher can come later

    const { data: r } = await client.rpc('member_role', { ws: workspace.id });
    role = r || (workspace.owner === user.id ? 'owner' : 'viewer');

    await flushPending();

    // pull the library
    const { data: rows, error: eErr } = await client
      .from('entries')
      .select('id, section, name, data, updated_at')
      .eq('workspace_id', workspace.id);
    if (eErr) throw new Error('Could not load entries: ' + eErr.message);

    const sections = { terms: [], formulas: [], companies: [], markets: [], roles: [] };
    for (const row of rows || []) {
      const e = Object.assign({}, row.data, { id: row.id, updated: row.updated_at });
      if (row.section === 'roles') e.title = e.title || row.name; else e.name = e.name || row.name;
      if (sections[row.section]) sections[row.section].push(e);
    }

    // personal prefs (pins + settings)
    const { data: prefRows } = await client
      .from('user_prefs')
      .select('pins, settings')
      .eq('user_id', user.id)
      .eq('workspace_id', workspace.id);
    const prefs = (prefRows && prefRows[0]) || { pins: [], settings: {} };

    return { workspace, role, sections, pins: prefs.pins || [], settings: prefs.settings || {}, displayName };
  }

  // ---------- write-through mirroring ----------
  function pendingOps() {
    try { return JSON.parse(localStorage.getItem(PENDING_KEY)) || []; } catch { return []; }
  }
  function setPending(ops) {
    localStorage.setItem(PENDING_KEY, JSON.stringify(ops.slice(-500)));
  }

  async function applyOp(op) {
    if (op.kind === 'upsert') {
      const { id, created, updated, ...data } = op.entry;
      const { error } = await client.from('entries').upsert({
        id,
        workspace_id: workspace.id,
        section: op.section,
        name: op.entry.name || op.entry.title || '(untitled)',
        data
      });
      if (error) throw new Error(error.message);
    } else if (op.kind === 'delete') {
      const { error } = await client.from('entries').delete().eq('id', op.id);
      if (error) throw new Error(error.message);
    } else if (op.kind === 'prefs') {
      const { error } = await client.from('user_prefs').upsert({
        user_id: user.id,
        workspace_id: workspace.id,
        pins: op.pins,
        settings: op.settings
      });
      if (error) throw new Error(error.message);
    }
  }

  async function mirror(op) {
    if (!enabled() || !user || !workspace) return;
    try {
      await applyOp(op);
    } catch (err) {
      // offline or transient failure — queue for next sync
      const ops = pendingOps();
      ops.push(op);
      setPending(ops);
      if (window.__ddToast) window.__ddToast('Saved locally — will sync when back online.', '');
      console.warn('Cloud sync queued:', err.message);
    }
  }

  async function flushPending() {
    const ops = pendingOps();
    if (!ops.length) return;
    const failed = [];
    for (const op of ops) {
      try { await applyOp(op); } catch { failed.push(op); }
    }
    setPending(failed);
  }

  // ---------- members & invites ----------
  async function listMembers() {
    const { data, error } = await client.rpc('list_members', { ws: workspace.id });
    if (error) throw new Error(error.message);
    return data || [];
  }
  async function listInvites() {
    const { data } = await client.from('invites').select('*').eq('workspace_id', workspace.id);
    return data || [];
  }
  async function invite(email, inviteRole) {
    const { error } = await client.from('invites').insert({
      workspace_id: workspace.id, email: email.trim(), role: inviteRole, invited_by: user.id
    });
    if (error) throw new Error(error.message);
  }
  async function revokeInvite(id) {
    await client.from('invites').delete().eq('id', id);
  }
  async function removeMember(userId) {
    const { error } = await client.from('workspace_members')
      .delete().eq('workspace_id', workspace.id).eq('user_id', userId);
    if (error) throw new Error(error.message);
  }

  // ---------- Dexter proxy ----------
  async function dexter({ messages, system, maxTokens, model }) {
    const { data: sess } = await client.auth.getSession();
    if (!sess.session) throw new Error('Session expired — sign in again.');
    const res = await fetch(cfg.supabaseUrl + '/functions/v1/dexter', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        apikey: cfg.supabaseAnonKey,
        Authorization: 'Bearer ' + sess.session.access_token
      },
      body: JSON.stringify({
        workspaceId: workspace.id,
        messages, system,
        max_tokens: maxTokens, model
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error?.message || data.error || `AI proxy error ${res.status}`);
    return (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
  }

  return {
    enabled, init,
    signUp, signIn, signOut,
    currentUser, currentWorkspace, currentRole, canEdit,
    bootstrap, mirror, flushPending,
    listMembers, listInvites, invite, revokeInvite, removeMember,
    dexter
  };
})();
