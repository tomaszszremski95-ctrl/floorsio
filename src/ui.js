// Małe narzędzia UI: budowanie DOM, arkusze, okna dialogowe, komunikaty.
import { measureTools, onMeasure } from './measure.js';
import { t, T, pluralForm } from './i18n.js';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const $ = (sel, root = document) => root.querySelector(sel);

let toastTimer;
export function toast(msg, ms = 2400) {
  let tv = $('#toast');
  if (!tv) { tv = h('div', { id: 'toast' }); document.body.append(tv); }
  tv.textContent = msg;
  tv.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => tv.classList.remove('show'), ms);
}

const sheetStack = [];
/** Arkusz dolny (modal). Zwraca obiekt {close, el}. */
export function sheet(title, body, { actions = [], onClose, wide = false, full = false } = {}) {
  const backdrop = h('div', { class: 'sheet-backdrop' });
  const close = (val) => {
    backdrop.classList.remove('open');
    setTimeout(() => backdrop.remove(), 200);
    const i = sheetStack.indexOf(api); if (i >= 0) sheetStack.splice(i, 1);
    onClose && onClose(val);
  };
  const footer = actions.length ? h('div', { class: 'sheet-actions' }, actions.map((a) => h('button', {
    class: `btn ${a.primary ? 'primary' : ''} ${a.danger ? 'danger' : ''}`,
    onclick: async () => { const r = a.onClick ? await a.onClick() : undefined; if (r !== false) close(a.value ?? r); },
  }, a.label))) : null;
  const el = h('div', { class: `sheet ${wide ? 'wide' : ''} ${full ? 'full' : ''}` },
    h('div', { class: 'sheet-head' }, h('div', { class: 'sheet-grip' }), h('h3', {}, title), h('button', { class: 'icon-btn sheet-x', 'aria-label': t("Zamknij"), onclick: () => close() }, '✕')),
    h('div', { class: 'sheet-body' }, body),
    footer);
  backdrop.append(el);
  backdrop.addEventListener('pointerdown', (e) => { if (e.target === backdrop) close(); });
  document.body.append(backdrop);
  requestAnimationFrame(() => backdrop.classList.add('open'));
  const api = { close, el };
  sheetStack.push(api);
  return api;
}
export function closeTopSheet() { const s = sheetStack[sheetStack.length - 1]; if (s) { s.close(); return true; } return false; }

export function confirmDlg(msg, { ok = t("Tak"), cancel = t("Anuluj"), danger = false } = {}) {
  return new Promise((res) => {
    sheet(t("Potwierdź"), h('p', { class: 'muted' }, msg), {
      actions: [{ label: cancel, value: false }, { label: ok, primary: !danger, danger, value: true }],
      onClose: (v) => res(!!v),
    });
  });
}

/** Okno z polem liczbowym (np. długość ściany). */
/**
 * Okno z polem liczbowym (np. długość ściany).
 * measure: true – przyciski „Powiedz” i „Dalmierz”, a wpis poniżej 20 traktowany jako metry (3,25 → 325 cm).
 */
export function numberDlg(title, value, { unit = 'cm', min = 0, max = 100000, step = 0.1, hint = '', measure = false } = {}) {
  return new Promise((res) => {
    const inp = h('input', { type: 'number', inputmode: 'decimal', value: String(value), min, max, step, class: 'big-input' });
    const note = h('div', { class: 'measure-note' });
    let result = null;
    let s = null;
    const read = () => {
      let v = parseFloat(String(inp.value).replace(',', '.'));
      if (measure && !isNaN(v) && v > 0 && v < 20) v = Math.round(v * 1000) / 10; // metry → cm
      return v;
    };
    const accept = () => { const v = read(); if (isNaN(v) || v < min || v > max) { toast(t("Podaj wartość {0}–{1}", min, max)); return false; } result = v; return true; };
    // wynik z głosu / dalmierza: wpisz, pokaż i zatwierdź po chwili (można jeszcze poprawić)
    let autoT = 0;
    const apply = (cm, from = t("z dalmierza")) => {
      inp.value = String(cm);
      note.textContent = t("{0} cm {1} – zapisuję…", String(cm).replace('.', ','), from);
      note.classList.add('on');
      clearTimeout(autoT);
      autoT = setTimeout(() => { if (accept()) s.close(); }, 900);
      return true;
    };
    inp.addEventListener('input', () => { clearTimeout(autoT); note.classList.remove('on'); });
    const tools = measure ? measureTools(apply) : null;
    const offMeasure = measure ? onMeasure((cm) => apply(cm)) : null;
    const body = h('div', {}, hint ? h('p', { class: 'muted small' }, hint) : null, h('div', { class: 'input-unit' }, inp, h('span', {}, unit)), note, tools,
      measure ? h('p', { class: 'muted small' }, t("Możesz wpisać w metrach, np. 3,25.")) : null);
    s = sheet(title, body, {
      actions: [{ label: t("Anuluj") }, { label: t("OK"), primary: true, onClick: () => accept() }],
      onClose: () => { clearTimeout(autoT); offMeasure && offMeasure(); res(result); },
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && accept()) s.close(); });
    setTimeout(() => { inp.focus(); inp.select(); }, 250);
  });
}

export function textDlg(title, value = '', placeholder = '') {
  return new Promise((res) => {
    const inp = h('input', { type: 'text', value, placeholder, class: 'big-input' });
    let result = null;
    sheet(title, inp, { actions: [{ label: t("Anuluj") }, { label: t("OK"), primary: true, onClick: () => { result = inp.value.trim(); } }], onClose: () => res(result) });
    setTimeout(() => inp.focus(), 250);
  });
}

// ---- pola formularzy ----
export function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint ? h('span', { class: 'field-hint' }, hint) : null);
}
export function numInput(value, onChange, { step = 1, min, max, unit, width } = {}) {
  const inp = h('input', { type: 'number', inputmode: 'decimal', value: value ?? '', step, min, max, style: width ? { width } : null, 'data-cm': unit === 'cm' ? '1' : null });
  inp.addEventListener('change', () => {
    const v = inp.value === '' ? null : parseFloat(inp.value.replace(',', '.'));
    onChange(v);
  });
  return unit ? h('div', { class: 'input-unit' }, inp, h('span', {}, unit)) : inp;
}
export function textInput(value, onChange, placeholder = '', type = 'text') {
  const inp = h('input', { type, value: value ?? '', placeholder });
  inp.addEventListener('change', () => onChange(inp.value));
  return inp;
}
export function selectInput(options, value, onChange) {
  const sel = h('select', {}, options.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}
export function toggle(label, value, onChange, hint) {
  const inp = h('input', { type: 'checkbox', checked: !!value });
  inp.addEventListener('change', () => onChange(inp.checked));
  return h('label', { class: 'toggle' }, inp, h('span', { class: 'toggle-ui' }), h('span', { class: 'toggle-text' }, label, hint ? h('small', {}, hint) : null));
}
export function segmented(options, value, onChange) {
  const wrap = h('div', { class: 'segmented' });
  for (const [v, l] of options) {
    const b = h('button', { class: String(v) === String(value) ? 'on' : '', onclick: () => { wrap.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); onChange(v); } }, l);
    wrap.append(b);
  }
  return wrap;
}

export function esc(s) { return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

export const ICONS = {
  plan: '<svg viewBox="0 0 24 24"><path d="M3 3h18v18H3z M3 12h7 M14 3v6 M14 15v6" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  floor: '<svg viewBox="0 0 24 24"><path d="M3 3h18v18H3z M3 9h10 M3 15h18 M13 3v6 M8 9v6 M17 15v6 M16 9h5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  cube: '<svg viewBox="0 0 24 24"><path d="M12 2l9 5v10l-9 5-9-5V7z M12 12l9-5 M12 12v10 M12 12L3 7" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M8 6h13 M8 12h13 M8 18h13 M3 6h1 M3 12h1 M3 18h1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  money: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  door: '<svg viewBox="0 0 24 24"><path d="M5 21V3h11v18 M3 21h18 M13 12h.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14 M5 12h14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5 M4 9h10a6 6 0 010 12h-3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  redo: '<svg viewBox="0 0 24 24"><path d="M15 14l5-5-5-5 M20 9H10a6 6 0 000 12h3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  fit: '<svg viewBox="0 0 24 24"><path d="M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  window: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3v18 M4 12h16" stroke="currentColor" stroke-width="1.8"/></svg>',
  sofa: '<svg viewBox="0 0 24 24"><path d="M4 11V8a2 2 0 012-2h12a2 2 0 012 2v3 M2 12a2 2 0 014 0v2h12v-2a2 2 0 014 0v6H2z M5 18v2 M19 18v2" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>',
  magic: '<svg viewBox="0 0 24 24"><path d="M4 20L15 9 M14 4v3 M19 9h-3 M18 5l-2 2 M10 4l.5 1.5L12 6l-1.5.5L10 8l-.5-1.5L8 6l1.5-.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  star: '<svg viewBox="0 0 24 24"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  share: '<svg viewBox="0 0 24 24"><circle cx="18" cy="5" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="6" cy="12" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="18" cy="19" r="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8.2 10.8l7.6-4.4 M8.2 13.2l7.6 4.4" stroke="currentColor" stroke-width="1.8"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16 M10 11v6 M14 11v6 M6 7l1 13h10l1-13 M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  rotate: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 11-2.3-5.7 M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  tools: '<svg viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 2v3 M12 19v3 M2 12h3 M19 12h3 M4.9 4.9l2.1 2.1 M17 17l2.1 2.1 M4.9 19.1L7 17 M17 7l2.1-2.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  pencil: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z M14 6l4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  person: '<svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5 21c0-4 3-7 7-7s7 3 7 7" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M3 8h4l2-3h6l2 3h4v12H3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
};
// ikony liniowe w jednym stylu (zamiast emotek, które na każdym telefonie wyglądają inaczej)
const L = (d, extra = '') => `<svg viewBox="0 0 24 24"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>${extra}</svg>`;
const C = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="1.8"/>`;
Object.assign(ICONS, {
  print: L('M7 9V3h10v6 M7 17H4v-7a1 1 0 011-1h14a1 1 0 011 1v7h-3 M7 14h10v7H7z'),
  phone: L('M5 3h4l2 5-2.5 1.5a11 11 0 006 6L16 13l5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z'),
  chat: L('M4 5h16v11H9l-5 4z M8 10h8 M8 13h5'),
  bell: L('M6 16V11a6 6 0 0112 0v5l2 2H4z M10 20a2 2 0 004 0'),
  nav: L('M12 2l7 19-7-4-7 4z'),
  mail: L('M3 5h18v14H3z M3 6l9 7 9-7'),
  calendar: L('M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 14h2 M14 14h2 M8 17h2'),
  checklist: L('M10 6h10 M10 12h10 M10 18h10 M3.5 6l1.5 1.5L7.5 5 M3.5 12l1.5 1.5L7.5 11 M3.5 18l1.5 1.5L7.5 17'),
  ruler: L('M3 15L15 3l6 6L9 21z M7 11l2 2 M10 8l2 2 M13 5l2 2'),
  hammer: L('M14 4l6 6-3 3-6-6z M11 7L3 15l3 3 8-8'),
  link: L('M10 14a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1 M14 10a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1'),
  lock: L('M6 11h12v10H6z M8 11V8a4 4 0 018 0v3 M12 15v2'),
  logout: L('M10 4H5v16h5 M15 8l4 4-4 4 M9 12h10'),
  user: L('M12 12a4 4 0 100-8 4 4 0 000 8z M4 21a8 8 0 0116 0'),
  heart: L('M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z'),
  cloud: L('M7 19h10a4.5 4.5 0 00.7-8.95A6 6 0 006.3 9.1 5 5 0 007 19z M12 16v-5 M9.5 13.5L12 11l2.5 2.5'),
  close: L('M6 6l12 12 M18 6L6 18'),
  send: L('M21 3L3 10l7 3 3 7z M21 3L10 13'),
  refresh: L('M20 11a8 8 0 00-14.9-3 M4 4v4h4 M4 13a8 8 0 0014.9 3 M20 20v-4h-4'),
  scissors: L('M8.5 8.5L20 19 M8.5 15.5L20 5', C(6, 6, 3) + C(6, 18, 3)),
  dice: L('M4 4h16v16H4z', '<circle cx="8.5" cy="8.5" r="1.4"/><circle cx="15.5" cy="15.5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="15.5" cy="8.5" r="1.4"/><circle cx="8.5" cy="15.5" r="1.4"/>'),
  moon: L('M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z'),
  sun: L('M12 2v2 M12 20v2 M2 12h2 M20 12h2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4', C(12, 12, 4)),
  info: L('M12 11v6 M12 7.5v.5', C(12, 12, 9.5)),
  sign: L('M3 21h18 M5 17l3-1 10-10-2-2L6 14z M14 6l2 2'),
  download: L('M12 3v12 M7 10l5 5 5-5 M4 20h16'),
  check: L('M4 12.5l5 5L20 6.5'),
  calc: L('M5 3h14v18H5z M8 7h8 M8 11h2 M12 11h2 M16 11h0 M8 15h2 M12 15h2 M8 18h2 M12 18h2 M16 15v3'),
  cart: L('M3 4h2.5l2.2 11h11l2-8H6.5', C(9, 19.5, 1.5) + C(17, 19.5, 1.5)),
  // materiały (miniatury na liście zakupów)
  layers: L('M12 3l9 5-9 5-9-5z M3 12.5l9 5 9-5 M3 16.5l9 5 9-5'),
  mic: L('M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3z M5 11a7 7 0 0014 0 M12 18v3 M8 21h8'),
  bluetooth: L('M7 7l10 10-5 4V3l5 4L7 17'),
  foil: L('M4 6c3-2 5 2 8 0s5-2 8 0 M4 12c3-2 5 2 8 0s5-2 8 0 M4 18c3-2 5 2 8 0s5-2 8 0'),
  skirting: L('M4 4v16h16 M7 4v13h13'),
  corner: L('M5 19V8h4v7h10v4z M9 15l-4-7'),
  clip: L('M8 5h8v4l-3 2v8h-2v-8L8 9z'),
  threshold: L('M2 17h20 M5 17l2-4h10l2 4'),
  wedge: L('M3 18h18L3 8z'),
  bucket: L('M5 7h14l-1.5 13h-11z M4 7h16 M9 4h6v3'),
  glue: L('M9 9h6v12H9z M10.5 9V5h3v4 M12 2v3'),
  door2: L('M5 21V3h11v18 M3 21h18 M13 12h.5'),
});
export const icon = (name, cls = '') => h('span', { class: `ic ${cls}`, html: ICONS[name] || '' });
/** Przycisk/etykieta: ikona + tekst. */
export const icLabel = (name, text) => [icon(name), h('span', {}, text)];

/** Odmiana liczebnika: plural(3, 'pomieszczenie', 'pomieszczenia', 'pomieszczeń') → „3 pomieszczenia”. */
export function plural(n, one, few, many, withNum = true) {
  const f = pluralForm(n);
  const w = t(f === 'one' ? one : f === 'few' ? few : many);
  return withNum ? `${n} ${w}` : w;
}
