// Dawny service worker spod / – aplikacja przeniosła się pod /app/ (pod / jest strona sprzedażowa).
// Przeglądarki, które mają jeszcze stary, pobiorą ten plik: kasuje starą pamięć podręczną i się wyrejestrowuje.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('monter-podlog-')).map((k) => caches.delete(k))))
    .then(() => self.registration.unregister())
    .then(() => self.clients.matchAll({ type: 'window' }))
    .then((list) => list.forEach((c) => { if (new URL(c.url).pathname === '/') c.navigate(c.url); })));
});
