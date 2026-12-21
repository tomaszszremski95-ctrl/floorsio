// Licznik jak na stronie (site/stat.js), tylko dla wersji w przeglądarce, bez cookies:
// – wejście do aplikacji z linku z kampanii (?ref=… albo ?utm_source=…) – żeby było widać, skąd przyszedł,
// – otwarcie przykładowego mieszkania (sama liczba).
// W aplikacji z Androida nic nie wysyła. Serwer nie zapisuje adresu IP – tylko dzienne liczby.
const web = () => {
  try { return !window.AndroidBridge && /^https?:$/.test(location.protocol) && !!navigator.sendBeacon && !navigator.webdriver; } catch { return false; }
};
const send = (d) => { try { if (web()) navigator.sendBeacon('/api/visit', JSON.stringify(d)); } catch { /* licznik nigdy nie psuje aplikacji */ } };

/** Wejście z kampanii: tylko gdy adres ma ?ref= albo ?utm_source=. */
export function countEntry() {
  try {
    const q = new URLSearchParams(location.search);
    const s = q.get('utm_source') || q.get('ref') || '';
    if (!s) return;
    let r = '';
    try { r = document.referrer ? new URL(document.referrer).hostname : ''; } catch { /* brak */ }
    if (r === location.hostname) r = '';
    let tz = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* brak */ }
    send({ p: location.pathname, r, s, tz, w: Math.round(window.screen?.width || 0) });
  } catch { /* nic */ }
}

/** Otwarcie przykładowego mieszkania. */
export const countDemo = () => send({ ev: 'demo' });
