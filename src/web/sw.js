// Service worker wersji web: działanie offline i szybki start.
// Wersję i listę plików wstawia build.mjs przy budowaniu (--web).
const VERSION = '__VERSION__';
const CACHE = `floorio-app-${VERSION}`;
const HOME = new URL('./', self.location).pathname; // /app/
const ASSETS = __ASSETS__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('floorio-app-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // konto i dane, plik APK, strona sprzedażowa – zawsze z sieci, nigdy do pamięci aplikacji
  if (/^\/(api|k|apk|strona)\//.test(url.pathname)) return;
  // strona: najpierw sieć (nowa wersja), bez sieci – z pamięci
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      if (res.ok && url.pathname === HOME) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)); }
      return res;
    }).catch(() => caches.match('./').then((r) => r || caches.match('index.html'))));
    return;
  }
  // pliki z wersją w adresie: z pamięci, a jak brak – z sieci
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
    return res;
  })));
});
