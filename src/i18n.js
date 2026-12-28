// Języki aplikacji: polski (domyślny, teksty w kodzie), ukraiński, angielski, niemiecki.
// t('Tekst {0}', a)  – tłumaczenie w chwili wywołania (w bieżącym języku; withLang() zmienia go np. na język dokumentów)
// T('Tekst')         – stałe modułu: tłumaczone raz, przy starcie aplikacji (zmiana języka = przeładowanie)
// Teksty spoza słownika (nazwy własne, dane użytkownika) zostają bez zmian.
import { uk, en, de } from './lang/index.js';

export const APP_NAME = 'Floorsio';
export const APP_VERSION = '3.3';
const DICTS = { pl: {}, uk, en, de };
export const LANGS = [['pl', 'Polski'], ['uk', 'Українська'], ['en', 'English'], ['de', 'Deutsch']];
const KEY = 'floorio-lang';
const LOCALES = { pl: 'pl-PL', uk: 'uk-UA', en: 'en-GB', de: 'de-DE' };

function stored() {
  try { const l = localStorage.getItem(KEY); return DICTS[l] ? l : 'pl'; } catch (e) { return 'pl'; }
}
const ui = stored();
let cur = ui;
try {
  document.documentElement.lang = ui;
  const sub = document.getElementById('sp-sub'); // ekran startowy
  if (sub && ui !== 'pl') sub.textContent = { uk: 'підлоги · двері · кошториси', en: 'floors · doors · quotes', de: 'Böden · Türen · Angebote' }[ui];
  window.AndroidBridge?.setLanguage?.(ui); // toasty systemowe i rozpoznawanie mowy w telefonie
} catch (e) { /* poza przeglądarką */ }

// tekst w dowolnym języku → polski klucz (np. nazwa zapisana w danych po ukraińsku, a dokument po polsku)
let REV = null;
function rev() {
  if (!REV) {
    REV = new Map();
    for (const d of [uk, en, de]) for (const [k, v] of Object.entries(d)) if (!REV.has(v)) REV.set(v, k);
  }
  return REV;
}

/** Tłumaczy tekst (polski klucz albo tekst z innego języka) na język lang. */
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
export function tr(lang, s) {
  if (s == null) return s;
  s = String(s);
  const d = DICTS[lang] || {};
  let key = s;
  if (!has(uk, s) && !has(en, s)) { // nie polski klucz – może tekst z innego języka?
    const k = rev().get(s);
    if (k == null) {
      // „Układanie paneli – Salon”: tłumaczy część przed dopiskiem (nazwa pomieszczenia zostaje)
      const i = s.lastIndexOf(' – ');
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
/** Locale do dat i liczb w bieżącym języku. */
export const LOC = () => LOCALES[cur] || 'pl-PL';

/** Wykonuje fn w innym języku (np. dokument dla klienta po polsku, gdy aplikacja jest po ukraińsku). */
export function withLang(lang, fn) {
  const prev = cur;
  cur = DICTS[lang] ? lang : 'pl';
  try { return fn(); } finally { cur = prev; }
}

// Język dokumentów dla klienta (ustawienie w store) – store rejestruje tu źródło, żeby uniknąć importu cyklicznego.
let docGet = () => 'pl';
export const setDocLangSource = (f) => { docGet = f; };
export const docLang = () => (DICTS[docGet()] ? docGet() : 'pl');
/** Wykonuje fn w języku dokumentów (PDF, SMS, link dla klienta). */
export const withDoc = (fn) => withLang(docLang(), fn);
/** Opakowuje funkcję tworzącą dokument, by zawsze działała w języku dokumentów. */
export const docFn = (fn) => (...a) => withDoc(() => fn(...a));

/** Zmiana języka aplikacji – zapis w telefonie i przeładowanie (wszystkie ekrany i stałe od nowa). */
export function setUiLang(lang) {
  try { localStorage.setItem(KEY, lang); } catch (e) { /* brak */ }
  location.reload();
}

/** Odmiana liczebników: pl/uk (1 / 2–4 / 5+), en/de (1 / reszta). */
export function pluralForm(n) {
  const a = Math.abs(n);
  if (cur === 'en' || cur === 'de') return a === 1 ? 'one' : 'many';
  if (!Number.isInteger(a)) return 'few';
  const d = a % 10; const dd = a % 100;
  if (cur === 'uk') return d === 1 && dd !== 11 ? 'one' : d >= 2 && d <= 4 && !(dd >= 12 && dd <= 14) ? 'few' : 'many';
  return a === 1 ? 'one' : d >= 2 && d <= 4 && !(dd >= 12 && dd <= 14) ? 'few' : 'many';
}
