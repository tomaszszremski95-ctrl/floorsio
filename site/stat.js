// Licznik odwiedzin floorsio.pl – bez cookies i bez zapisywania czegokolwiek w przeglądarce.
// Wysyła na nasz serwer: podstronę, domenę, z której ktoś przyszedł, strefę czasową (z niej kraj) i szerokość ekranu.
// Serwer nie zapisuje adresu IP – trzyma tylko dzienne liczby (szczegóły: polityka prywatności, punkt 2).
(() => {
  try {
    if (navigator.webdriver || !navigator.sendBeacon) return;
    const send = (d) => navigator.sendBeacon('/api/visit', JSON.stringify(d));
    let ref = '';
    try { ref = document.referrer ? new URL(document.referrer).hostname : ''; } catch { /* brak */ }
    if (ref === location.hostname) ref = '';
    const q = new URLSearchParams(location.search);
    let tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* brak */ }
    send({ p: location.pathname, r: ref, s: q.get('utm_source') || q.get('ref') || '', tz, w: Math.round(window.screen?.width || 0) });
    // kliknięcia, które nas interesują: pobranie APK, Google Play, otwarcie aplikacji
    document.addEventListener('click', (e) => {
      const a = e.target?.closest?.('a[href]');
      if (!a) return;
      const href = a.href || '';
      const ev = /\/apk\/|\.apk(\?|$)/.test(href) ? 'apk' : /play\.google\.com/.test(href) ? 'play' : /\/app\/?(\?|#|$)/.test(href) ? 'app' : '';
      if (ev) send({ ev });
    }, { capture: true, passive: true });
  } catch { /* licznik nigdy nie psuje strony */ }
})();
