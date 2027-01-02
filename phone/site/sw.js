// Keeps the page itself on the phone, so it opens at once. Prices are never kept here.
// `phone/build.sh` fills in the version, which changes whenever a file does.
const VERSION = 'charts-dev';
const FILES = ['./', 'page.css', 'page.js', 'chart.wasm', 'manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((all) => Promise.all(all.filter((k) => k.startsWith('charts-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// All files come from one version. An open page has them already, and `page.js` starts it again for a new one.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((kept) => kept || fetch(e.request)));
});
