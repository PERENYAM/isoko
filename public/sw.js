// Network-first service worker: always tries the network, falls back to cache when offline.
const C = 'isoko-v2';
const FILES = ['./', 'index.html', 'config.js', 'api-db.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'vendor/qrcode.min.js', 'vendor/jsQR.min.js'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(C).then(c => c.addAll(FILES)).then(() => self.skipWaiting())
));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(C).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(async () => (await caches.match(e.request)) || (e.request.mode === 'navigate' ? caches.match('./') : Response.error())));
});
