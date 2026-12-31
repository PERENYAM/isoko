// Small client for the Isoko server (server/server.js).
// Gives the app the same "documents and collections" interface it uses inside Claude,
// by talking to /api over HTTP and polling every 3 seconds for changes.
// If the server can't be reached, use() returns null and the app falls back to
// storing data in this browser only (localStorage).
(function () {
  if (window.claude) return;
  const base = (window.ISOKO_API || '').replace(/\/+$/, '') + '/api';
  const subs = {};
  const seen = {};
  let timer = null;
  const setNet = ok => { const el = document.getElementById('nw'); if (el) el.hidden = ok; };
  const call = async (method, url, body) => {
    let r;
    try {
      r = await fetch(base + url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (e) { setNet(false); throw e; }
    setNet(true);
    if (!r.ok) {
      let msg = 'HTTP ' + r.status;
      try { const j = await r.json(); if (j && j.error) msg = j.error; } catch (e) { /* not JSON */ }
      throw new Error(msg);
    }
    return r.status === 204 ? null : r.json();
  };
  const snap = rows => ({ empty: !rows.length, docs: rows.map(r => ({ id: r.id, data: () => r.data })) });
  async function poll(c, force) {
    const list = subs[c];
    if (!list || !list.length) return;
    try {
      const rows = await call('GET', '/' + c);
      const sig = JSON.stringify(rows);
      if (!force && seen[c] === sig) return; // unchanged: skip redundant redraws
      seen[c] = sig;
      list.forEach(s => s.ok(snap(rows)));
    } catch (e) { seen[c] = null; list.forEach(s => s.err && s.err(e)); }
  }
  const tick = () => { if (!document.hidden) Object.keys(subs).forEach(c => poll(c)); };
  const db = {
    collection: c => ({
      onSnapshot(ok, err) {
        (subs[c] = subs[c] || []).push({ ok, err });
        poll(c, true);
        if (!timer) timer = setInterval(tick, 3000);
        return () => { subs[c] = subs[c].filter(s => s.ok !== ok); };
      }
    }),
    doc: path => {
      const [c, id] = path.split('/');
      return {
        set: d => call('PUT', `/${c}/${id}`, d).then(() => poll(c, true)),
        update: d => call('PATCH', `/${c}/${id}`, d).then(() => poll(c, true)),
        delete: () => call('DELETE', `/${c}/${id}`).then(() => poll(c, true)),
        get: async () => {
          try { const r = await call('GET', `/${c}/${id}`); return { exists: true, data: () => r }; }
          catch (e) { return { exists: false, data: () => null }; }
        }
      };
    }
  };
  window.claude = { use: async () => { try { await call('GET', '/health'); return db; } catch (e) { return null; } } };
})();
