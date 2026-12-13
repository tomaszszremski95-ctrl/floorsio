// Motyw jasny / ciemny (ustawienie: system | light | dark) i kolory rysunków.
import { store } from './store.js';

const LIGHT = {
  bg: '#f6f4f0', grid: 'rgba(0,0,0,.05)', gridMajor: 'rgba(0,0,0,.11)', wall: '#3b3a38', wallSel: '#e0742b',
  dim: '#1d4f91', vertex: '#e0742b', sel: '#e0742b', door: '#6b4a2b', window: '#5aa9e6', text: '#222',
  roomFill: '#ffffff', vertexFill: '#ffffff', label: 'rgba(255,255,255,.88)', labelText: '#222',
  openDoor: '#efe9df', openWin: '#d8ecfa', wallNum: 'rgba(0,0,0,.35)', furnText: 'rgba(0,0,0,.7)', bg3d: '#e9e6e1',
};
const DARK = {
  bg: '#141413', grid: 'rgba(255,255,255,.045)', gridMajor: 'rgba(255,255,255,.10)', wall: '#cfcac0', wallSel: '#ff8a3d',
  dim: '#3f7fd0', vertex: '#ff8a3d', sel: '#ff8a3d', door: '#d4ad84', window: '#6bb8f0', text: '#eee',
  roomFill: '#2a2927', vertexFill: '#1d1c1a', label: 'rgba(32,31,29,.92)', labelText: '#f1eee8',
  openDoor: '#3a3631', openWin: '#1f3446', wallNum: 'rgba(255,255,255,.4)', furnText: 'rgba(0,0,0,.75)', bg3d: '#1c1b1a',
};

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
let sysDark = null; // z Androida (WebView nie zawsze zgłasza prefers-color-scheme)
try { if (window.AndroidBridge && window.AndroidBridge.isSystemDark) sysDark = !!window.AndroidBridge.isSystemDark(); } catch (e) { /* brak */ }
window.__systemTheme = (d) => { sysDark = !!d; applyTheme(); };
/** Tryb „na budowę”: zawsze jasny, mocny kontrast, większe przyciski i tekst. */
export const siteMode = () => !!store.settings.siteMode;
const TEXT_SCALE = { normal: 1, large: 1.12, xlarge: 1.25 };
/** Mnożnik tekstu (ustawienie „Rozmiar tekstu”, w trybie na budowę trochę większy). */
export function textScale() {
  return (TEXT_SCALE[store.settings.textSize] || 1) * (siteMode() ? 1.08 : 1);
}
export function isDark() {
  if (siteMode()) return false;
  const t = store.settings.theme || 'system';
  return t === 'dark' || (t === 'system' && (sysDark != null ? sysDark : !!(mq && mq.matches)));
}
let forceLight = 0;
export function planColors() { return !forceLight && isDark() ? DARK : LIGHT; }
/** Rysowanie do dokumentów/zdjęć – zawsze w jasnych kolorach. */
export function withLight(fn) { forceLight++; try { return fn(); } finally { forceLight--; } }

const listeners = new Set();
export function onTheme(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function applyTheme() {
  const dark = isDark();
  const root = document.documentElement;
  const fs = String(Math.round(textScale() * 100) / 100);
  const site = siteMode() ? '1' : '';
  const changed = root.dataset.theme !== (dark ? 'dark' : 'light') || root.style.getPropertyValue('--fs') !== fs || (root.dataset.site || '') !== site;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.setProperty('--fs', fs);
  if (site) root.dataset.site = site; else delete root.dataset.site;
  root.dataset.text = store.settings.textSize || 'normal';
  let meta = document.querySelector('meta[name=theme-color]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.append(meta); }
  meta.content = dark ? '#1d1c1a' : '#ffffff';
  try { window.AndroidBridge && window.AndroidBridge.setDarkTheme && window.AndroidBridge.setDarkTheme(dark); } catch (e) { /* starsza wersja */ }
  if (changed) for (const fn of listeners) fn(dark);
}
if (mq) mq.addEventListener ? mq.addEventListener('change', applyTheme) : mq.addListener(applyTheme);
