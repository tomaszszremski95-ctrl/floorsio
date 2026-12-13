// JÄ™zyki aplikacji: polski (domyĹ›lny, teksty w kodzie), ukraiĹ„ski, angielski.
// t('Tekst {0}', a)  â€“ tĹ‚umaczenie w chwili wywoĹ‚ania (w bieĹĽÄ…cym jÄ™zyku; withLang() zmienia go np. na jÄ™zyk dokumentĂłw)
// T('Tekst')         â€“ staĹ‚e moduĹ‚u: tĹ‚umaczone raz, przy starcie aplikacji (zmiana jÄ™zyka = przeĹ‚adowanie)
// Teksty spoza sĹ‚ownika (nazwy wĹ‚asne, dane uĹĽytkownika) zostajÄ… bez zmian.
import { uk, en } from './lang/index.js';

export const APP_NAME = 'Floorsio';
export const APP_VERSION = '2.19';
const DICTS = { pl: {}, uk, en };
export const LANGS = [['pl', 'Polski'], ['uk', 'ĐŁĐşŃ€Đ°Ń—Đ˝ŃŃŚĐşĐ°'], ['en', 'English']];
const KEY = 'floorio-lang';
const LOCALES = { pl: 'pl-PL', uk: 'uk-UA', en: 'en-GB' };

function stored() {
  try { const l = localStorage.getItem(KEY); return DICTS[l] ? l : 'pl'; } catch (e) { return 'pl'; }
}
const ui = stored();
let cur = ui;
try {
  document.documentElement.lang = ui;
  const sub = document.getElementById('sp-sub'); // ekran startowy
  if (sub && ui !== 'pl') sub.textContent = { uk: 'ĐżŃ–Đ´Đ»ĐľĐłĐ¸ Â· Đ´Đ˛ĐµŃ€Ń– Â· ĐşĐľŃŃ‚ĐľŃ€Đ¸ŃĐ¸', en: 'floors Â· doors Â· quotes' }[ui];
  window.AndroidBridge?.setLanguage?.(ui); // toasty systemowe i rozpoznawanie mowy w telefonie
} catch (e) { /* poza przeglÄ…darkÄ… */ }

// tekst w dowolnym jÄ™zyku â†’ polski klucz (np. nazwa zapisana w danych po ukraiĹ„sku, a dokument po polsku)
let REV = null;
function rev() {
  if (!REV) {
    REV = new Map();
    for (const d of [uk, en]) for (const [k, v] of Object.entries(d)) if (!REV.has(v)) REV.set(v, k);
  }
  return REV;
}

/** TĹ‚umaczy tekst (polski klucz albo tekst z innego jÄ™zyka) na jÄ™zyk lang. */
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
export function tr(lang, s) {
  if (s == null) return s;
  s = String(s);
  const d = DICTS[lang] || {};
  let key = s;
  if (!has(uk, s) && !has(en, s)) { // nie polski klucz â€“ moĹĽe tekst z innego jÄ™zyka?
    const k = rev().get(s);
    if (k == null) {
      // â€žUkĹ‚adanie paneli â€“ Salonâ€ť: tĹ‚umaczy czÄ™Ĺ›Ä‡ przed dopiskiem (nazwa pomieszczenia zostaje)
      const i = s.lastIndexOf(' â€“ ');
      return i > 0 ? tr(lang, s.slice(0, i)) + s.slice(i) : s;
    }
    key = k;
  }
  return lang === 'pl' ? key : (has(d, key) ? d[key] : key);
}
const fill = (s, a) => (a.length ? String(s).replace(/\{(\d+)\}/g, (m, i) => (a[i] ?? '')) : s);

export const t = (s, ...a) => fill(tr(cur, s), a);
export const T = t;
export const uiLang = () => ui;
export const curLang = () => cur;
/** Locale do dat i liczb w bieĹĽÄ…cym jÄ™zyku. */
export const LOC = () => LOCALES[cur] || 'pl-PL';

/** Wykonuje fn w innym jÄ™zyku (np. dokument dla klienta po polsku, gdy aplikacja jest po ukraiĹ„sku). */
export function withLang(lang, fn) {
  const prev = cur;
  cur = DICTS[lang] ? lang : 'pl';
  try { return fn(); } finally { cur = prev; }
}

// JÄ™zyk dokumentĂłw dla klienta (ustawienie w store) â€“ store rejestruje tu ĹşrĂłdĹ‚o, ĹĽeby uniknÄ…Ä‡ importu cyklicznego.
let docGet = () => 'pl';
export const setDocLangSource = (f) => { docGet = f; };
export const docLang = () => (DICTS[docGet()] ? docGet() : 'pl');
/** Wykonuje fn w jÄ™zyku dokumentĂłw (PDF, SMS, link dla klienta). */
export const withDoc = (fn) => withLang(docLang(), fn);
/** Opakowuje funkcjÄ™ tworzÄ…cÄ… dokument, by zawsze dziaĹ‚aĹ‚a w jÄ™zyku dokumentĂłw. */
export const docFn = (fn) => (...a) => withDoc(() => fn(...a));

/** Zmiana jÄ™zyka aplikacji â€“ zapis w telefonie i przeĹ‚adowanie (wszystkie ekrany i staĹ‚e od nowa). */
export function setUiLang(lang) {
  try { localStorage.setItem(KEY, lang); } catch (e) { /* brak */ }
  location.reload();
}

/** Odmiana liczebnikĂłw: pl/uk (1 / 2â€“4 / 5+), en (1 / reszta). */
export function pluralForm(n) {
  const a = Math.abs(n);
  if (cur === 'en') return a === 1 ? 'one' : 'many';
  if (!Number.isInteger(a)) return 'few';
  const d = a % 10; const dd = a % 100;
  if (cur === 'uk') return d === 1 && dd !== 11 ? 'one' : d >= 2 && d <= 4 && !(dd >= 12 && dd <= 14) ? 'few' : 'many';
  return a === 1 ? 'one' : d >= 2 && d <= 4 && !(dd >= 12 && dd <= 14) ? 'few' : 'many';
}
