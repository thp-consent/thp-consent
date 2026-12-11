// Offline cache for the THP consent app. Bump VERSION when files change.
// v6: always tries the network first (so updates arrive in one go, never half old / half new),
// and falls back to the saved copy when offline or the signal is too weak.
const VERSION = 'thp-consent-v12';
const FILES = ['./', 'index.html', 'styles.css', 'app.js', 'pdf.js', 'manifest.webmanifest',
  'js/config.js', 'js/util.js', 'js/db.js', 'js/sig.js', 'js/qr.js', 'js/voices.js', 'js/drive.js', 'js/sync.js',
  'assets/logo.png', 'assets/examples.jpg', 'assets/icon-192.png', 'assets/icon-512.png'];
const NETWORK_WAIT_MS = 3500; // weak signal: use the saved copy after this long

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's own cache, so every file is the newest on GitHub.
  e.waitUntil(caches.open(VERSION)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const fresh = fetch(e.request, { cache: 'no-cache' }).then((res) => {
      if (res.ok) cache.put(e.request, res.clone());
      return res;
    });
    const cached = async () => (await cache.match(e.request)) || cache.match(e.request, { ignoreSearch: true });
    try {
      return await Promise.race([
        fresh,
        new Promise((_, rej) => setTimeout(() => rej(new Error('slow')), NETWORK_WAIT_MS)),
      ]);
    } catch (_) {
      return (await cached()) || fresh; // offline or slow: saved copy (or keep waiting if none)
    }
  })());
});
