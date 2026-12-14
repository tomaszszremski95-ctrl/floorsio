// Automatyczne zgłaszanie błędów aplikacji do panelu administratora.
// Wysyłamy tylko opis błędu i miejsce w kodzie – bez danych zleceń, klientów ani konta.
import { APP_VERSION } from './i18n.js';

const IN_APK = location.host === 'appassets.androidplatform.net';
const API = IN_APK ? 'https://floorsio.pl' : '';
const MAX_PER_RUN = 5;
const seen = new Set();
let sent = 0;

/** Usuwa z tekstu rzeczy, które mogłyby coś o kimś powiedzieć (e-maile, numery telefonów, tokeny w adresach). */
const scrub = (s, n) => String(s || '')
  .replace(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}/gi, '<e-mail>')
  .replace(/\+?\d[\d \-]{7,}\d/g, '<numer>')
  .replace(/([?#&](?:t|token|zaproszenie)=)[\w-]+/gi, '$1…')
  .slice(0, n);

const apkCode = () => { try { return +(window.AndroidBridge?.getVersionCode?.() || 0); } catch { return 0; } };
const where = () => (IN_APK ? 'apk' : window.matchMedia?.('(display-mode: standalone)').matches ? 'pwa' : 'web');

/** Wysyła jeden błąd (te same błędy tylko raz na uruchomienie, najwyżej kilka). */
export function reportError(err, kind = 'error') {
  try {
    const msg = scrub(err?.message ?? err, 300).trim();
    if (!msg || msg === 'Script error.' || /ResizeObserver loop/.test(msg)) return;
    const stack = scrub(err?.stack, 2000);
    if (/(chrome|moz|safari)-extension:/.test(stack)) return; // wtyczki przeglądarki, nie nasz kod
    const key = `${msg}|${stack.split('\n')[1] || ''}`;
    if (seen.has(key) || sent >= MAX_PER_RUN) return;
    seen.add(key); sent++;
    const body = JSON.stringify({ msg, stack, kind, where: where(), ver: APP_VERSION, apk: apkCode(), lang: document.documentElement.lang || '', view: scrub(location.hash.split(/[?=]/)[0], 60) });
    fetch(`${API}/api/client-error`, { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch { /* zgłaszanie błędów nie może samo psuć aplikacji */ }
}

installErrorReporting();
// błędy z kodu Androida (np. Sklep Play nie odpowiada) – MainActivity.reportNative
window.__reportNative = (m) => reportError({ message: String(m), stack: '\n    at android' }, 'error');

export function installErrorReporting() {
  window.addEventListener('error', (e) => {
    if (!e.error && !e.message) return; // np. nieudane wczytanie obrazka
    reportError(e.error || { message: e.message, stack: `\n    at ${e.filename || '?'}:${e.lineno}:${e.colno}` });
  });
  window.addEventListener('unhandledrejection', (e) => {
    const r = e.reason;
    if (r && (r.offline || r.status)) return; // odpowiedź serwera albo brak internetu – to nie błąd w kodzie
    reportError(r instanceof Error ? r : { message: String(r) }, 'promise');
  });
}
