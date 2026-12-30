// Isoko demo server: serves the web app (public/) and a tiny JSON document API (/api).
// DEMO ONLY: there is no login or access control on the API. See README "Current limitations".
const express = require('express');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const PRODUCTION = process.env.NODE_ENV === 'production';
const ORIGIN = process.env.ALLOWED_ORIGIN || (PRODUCTION ? '' : '*');
if (PRODUCTION && (!ORIGIN || ORIGIN === '*')) throw new Error('Set ALLOWED_ORIGIN to an explicit HTTPS origin before production.');
const COLLECTIONS = ['biz', 'orders', 'flags', 'img'];
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);

let DB = {};
try { DB = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { /* first run */ }
if (!DB || typeof DB !== 'object' || Array.isArray(DB)) DB = {};
if (!DB.biz || typeof DB.biz !== 'object' || !Object.keys(DB.biz).length) DB.biz = JSON.parse(JSON.stringify(require('./seed.json').biz));
COLLECTIONS.forEach(c => {
  const src = DB[c] && typeof DB[c] === 'object' && !Array.isArray(DB[c]) ? DB[c] : {};
  DB[c] = Object.assign(Object.create(null), src); // null prototype: ids like "constructor" cannot hit inherited props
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

const validId = s => /^[a-z0-9_]{1,80}$/i.test(s) && !RESERVED.has(s);
const isObj = b => b !== null && typeof b === 'object' && !Array.isArray(b);
const clean = o => { const out = {}; for (const k of Object.keys(o)) if (!RESERVED.has(k)) out[k] = o[k]; return out; };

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

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/:c', (req, res, next) => COLLECTIONS.includes(req.params.c) ? next() : res.status(404).json({ error: 'Unknown collection.' }));
app.get('/api/:c', (req, res) =>
  res.json(Object.entries(DB[req.params.c]).map(([id, data]) => ({ id, data }))));
app.use('/api/:c/:id', (req, res, next) => validId(req.params.id) ? next() : res.status(400).json({ error: 'Invalid id.' }));
app.get('/api/:c/:id', (req, res) => {
  const d = DB[req.params.c][req.params.id];
  d === undefined ? res.status(404).json({ error: 'Not found.' }) : res.json(d);
});
app.put('/api/:c/:id', (req, res) => {
  if (!isObj(req.body)) return res.status(400).json({ error: 'Body must be a JSON object.' });
  DB[req.params.c][req.params.id] = clean(req.body); save();
  res.json(DB[req.params.c][req.params.id]);
});
app.patch('/api/:c/:id', (req, res) => {
  if (!isObj(req.body)) return res.status(400).json({ error: 'Body must be a JSON object.' });
  const cur = DB[req.params.c][req.params.id];
  if (cur === undefined) return res.status(404).json({ error: 'Not found.' });
  DB[req.params.c][req.params.id] = Object.assign(Object.create(null), cur, clean(req.body)); save();
  res.json(DB[req.params.c][req.params.id]);
});
app.delete('/api/:c/:id', (req, res) => { delete DB[req.params.c][req.params.id]; save(); res.sendStatus(204); });
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

app.use(express.static(path.join(__dirname, '..', 'public')));
app.use((err, req, res, next) => {
  console.error('Request failed:', err && err.message);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Server error.' });
});
app.listen(PORT, () => console.log(`Isoko ${PRODUCTION ? 'production-safe read-only mode' : 'development demo'} running on port ${PORT}`));
