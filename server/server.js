// Isoko demo server: serves the web app (public/) and a tiny JSON document API (/api).
// DEMO ONLY: there is no login or access control on the API. See README "Current limitations".
// Storage: Upstash Redis REST when KV_REST_API_URL/KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL/TOKEN)
// are set (serverless hosts such as Vercel); otherwise a local JSON file.
const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = process.env.PORT || 3000;
// ISOKO_DEMO=1 keeps the write-enabled prototype API on hosts that force NODE_ENV=production (e.g. Vercel).
const PRODUCTION = process.env.NODE_ENV === 'production' && process.env.ISOKO_DEMO !== '1';
const ORIGIN = process.env.ALLOWED_ORIGIN || (PRODUCTION ? '' : '*');
if (PRODUCTION && (!ORIGIN || ORIGIN === '*')) throw new Error('Set ALLOWED_ORIGIN to an explicit HTTPS origin before production.');
const COLLECTIONS = ['biz', 'orders', 'flags', 'img'];
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const validId = s => /^[a-z0-9_]{1,80}$/i.test(s) && !RESERVED.has(s);
const isObj = b => b !== null && typeof b === 'object' && !Array.isArray(b);
const clean = o => { const out = {}; for (const k of Object.keys(o)) if (!RESERVED.has(k)) out[k] = o[k]; return out; };
const blank = () => Object.create(null);
const seedBiz = () => JSON.parse(JSON.stringify(require('./seed.json').biz));

const FILE = process.env.DATA_FILE || (process.env.VERCEL ? path.join(os.tmpdir(), 'isoko-data.json') : path.join(__dirname, 'data.json'));
const KV_URL = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/+$/, '');
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const USE_KV = !!(KV_URL && KV_TOKEN);

let store;
if (USE_KV) {
  // Serverless-friendly storage: each collection is one JSON value in Upstash Redis.
  const kvGet = async key => {
    const r = await fetch(KV_URL + '/get/' + encodeURIComponent(key), { headers: { Authorization: 'Bearer ' + KV_TOKEN } });
    if (!r.ok) throw new Error('KV GET ' + key + ' failed: HTTP ' + r.status);
    const j = await r.json();
    return typeof j.result === 'string' ? JSON.parse(j.result) : null;
  };
  const kvSet = async (key, val) => {
    const r = await fetch(KV_URL + '/set/' + encodeURIComponent(key), { method: 'POST', headers: { Authorization: 'Bearer ' + KV_TOKEN }, body: JSON.stringify(val) });
    if (!r.ok) throw new Error('KV SET ' + key + ' failed: HTTP ' + r.status);
  };
  store = {
    async read(c) {
      const v = await kvGet('isoko:' + c);
      if (c === 'biz' && !(isObj(v) && Object.keys(v).length)) {
        const s = Object.assign(blank(), seedBiz());
        await kvSet('isoko:biz', s);
        return s;
      }
      return Object.assign(blank(), isObj(v) ? v : {});
    },
    async write(c, col) { await kvSet('isoko:' + c, col); }
  };
} else {
  // Local JSON file store: in-memory copy with debounced atomic writes.
  let DB = {};
  try { DB = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { /* first run */ }
  if (!isObj(DB)) DB = {};
  if (!isObj(DB.biz) || !Object.keys(DB.biz).length) DB.biz = seedBiz();
  COLLECTIONS.forEach(c => {
    DB[c] = Object.assign(blank(), isObj(DB[c]) ? DB[c] : {});
  });
  const writeNow = () => {
    try {
      fs.mkdirSync(path.dirname(FILE), { recursive: true });
      const tmp = FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(DB));
      fs.renameSync(tmp, FILE);
    } catch (e) { console.error('Database write failed:', e.message); }
  };
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; writeNow(); }, 200);
  };
  ['SIGINT', 'SIGTERM'].forEach(sig => process.on(sig, () => { if (timer) { clearTimeout(timer); writeNow(); } process.exit(0); }));
  store = {
    async read(c) { return DB[c]; },
    async write(c, col) { DB[c] = col; save(); }
  };
}
const h = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Frame-Options', 'DENY');
  if (ORIGIN) res.set('Access-Control-Allow-Origin', ORIGIN);
  res.set('Access-Control-Allow-Methods', 'GET,PUT,PATCH,DELETE,OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '1mb', strict: true }));
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body must be valid JSON.' });
  next(err);
});
const writes = new Map();
const WINDOW = 60000, MAX_WRITES = 60;
app.use('/api', (req, res, next) => {
  if (!['PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
  if (PRODUCTION) return res.status(503).json({ error: 'Writes are disabled until authenticated API access and payment verification are deployed.' });
  const key = req.ip || 'unknown', now = Date.now();
  const recent = (writes.get(key) || []).filter(t => now - t < WINDOW);
  if (recent.length >= MAX_WRITES) return res.status(429).json({ error: 'Too many write requests. Try again shortly.' });
  recent.push(now); writes.set(key, recent);
  if (writes.size > 500) for (const [k, v] of writes) if (!v.some(t => now - t < WINDOW)) writes.delete(k);
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: true, storage: USE_KV ? 'kv' : 'file' }));
app.use('/api/:c', (req, res, next) => COLLECTIONS.includes(req.params.c) ? next() : res.status(404).json({ error: 'Unknown collection.' }));
app.get('/api/:c', h(async (req, res) => {
  const col = await store.read(req.params.c);
  res.json(Object.entries(col).map(([id, data]) => ({ id, data })));
}));
app.use('/api/:c/:id', (req, res, next) => validId(req.params.id) ? next() : res.status(400).json({ error: 'Invalid id.' }));
app.get('/api/:c/:id', h(async (req, res) => {
  const col = await store.read(req.params.c);
  const d = col[req.params.id];
  d === undefined ? res.status(404).json({ error: 'Not found.' }) : res.json(d);
}));
app.put('/api/:c/:id', h(async (req, res) => {
  if (!isObj(req.body)) return res.status(400).json({ error: 'Body must be a JSON object.' });
  const col = await store.read(req.params.c);
  col[req.params.id] = clean(req.body);
  await store.write(req.params.c, col);
  res.json(col[req.params.id]);
}));
app.patch('/api/:c/:id', h(async (req, res) => {
  if (!isObj(req.body)) return res.status(400).json({ error: 'Body must be a JSON object.' });
  const col = await store.read(req.params.c);
  const cur = col[req.params.id];
  if (cur === undefined) return res.status(404).json({ error: 'Not found.' });
  col[req.params.id] = Object.assign(blank(), cur, clean(req.body));
  await store.write(req.params.c, col);
  res.json(col[req.params.id]);
}));
app.delete('/api/:c/:id', h(async (req, res) => {
  const col = await store.read(req.params.c);
  delete col[req.params.id];
  await store.write(req.params.c, col);
  res.sendStatus(204);
}));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use(express.static(path.join(__dirname, '..', 'public')));
app.use((err, req, res, next) => {
  console.error('Request failed:', err && err.message);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Server error.' });
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`Isoko ${PRODUCTION ? 'production-safe read-only mode' : 'development demo'} running on port ${PORT}${USE_KV ? ' (Upstash KV storage)' : ''}`));
}
module.exports = app;
