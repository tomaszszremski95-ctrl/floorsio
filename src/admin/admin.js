// Floorsio – panel administratora (floorsio.pl/admin/). Osobna strona na komputer i telefon.
// Logowanie tak samo jak w aplikacji: z hasła powstaje klucz logowania (hasło nie trafia na serwer).
// Panel widzi konta, liczby i zdarzenia – nigdy zleceń ani danych klientów (są zaszyfrowane w telefonach).
import { deriveKeys } from '../vault.js';

// ===================== POMOCNICZE =====================
import '../dom-safe.js'; // „warunek ? element : null” nie wypisze „null” na ekranie
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => { if (c == null || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.append(c instanceof Node ? c : String(c)); };
  kids.forEach(add);
  return el;
}
const LOGO = '<svg viewBox="0 0 108 108" aria-hidden="true"><rect width="108" height="108" rx="26" fill="#e0742b"/><path fill="#fff" d="M33,44 L53.2,30.53 L53.2,38.53 L33,52 Z M54.8,30.53 L75,44 L75,52 L54.8,38.53 Z M33,56 L53.2,42.53 L53.2,50.53 L33,64 Z M54.8,42.53 L75,56 L75,64 L54.8,50.53 Z M33,68 L53.2,54.53 L53.2,62.53 L33,76 Z M54.8,54.53 L75,68 L75,76 L54.8,62.53 Z"/></svg>';
const nf = (n, d = 0) => (+n || 0).toLocaleString('pl-PL', { maximumFractionDigits: d });
const plural = (n, one, few, many) => { const a = Math.abs(n), t = a % 10, tt = a % 100; return `${nf(n)} ${a === 1 ? one : t >= 2 && t <= 4 && (tt < 12 || tt > 14) ? few : many}`; };
const bytes = (b) => (b >= 1073741824 ? `${nf(b / 1073741824, 1)} GB` : b >= 1048576 ? `${nf(b / 1048576, 1)} MB` : `${nf(Math.ceil((b || 0) / 1024))} KB`);
const MON = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const pad = (n) => String(n).padStart(2, '0');
function when(iso, { time = true } = {}) {
  if (!iso) return '–';
  const d = new Date(iso), now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 864e5);
  const hm = `${d.getHours()}:${pad(d.getMinutes())}`;
  if (diff === 0) return time ? `dziś ${hm}` : 'dziś';
  if (diff === 1) return time ? `wczoraj ${hm}` : 'wczoraj';
  const date = `${d.getDate()} ${MON[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ''}`;
  return time ? `${date}, ${hm}` : date;
}
const ago = (iso) => { if (!iso) return 'nigdy'; const s = (Date.now() - Date.parse(iso)) / 1000; if (s < 90) return 'przed chwilą'; if (s < 3600) return `${Math.round(s / 60)} min temu`; if (s < 86400) return `${Math.round(s / 3600)} godz. temu`; const d = Math.round(s / 86400); return d < 45 ? plural(d, 'dzień', 'dni', 'dni') + ' temu' : when(iso, { time: false }); };
const dur = (sec) => { const d = Math.floor(sec / 86400), hh = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60); return d ? `${plural(d, 'dzień', 'dni', 'dni')} ${hh} godz.` : hh ? `${hh} godz. ${m} min` : `${m} min`; };
function device(ua) {
  if (!ua) return 'nieznane urządzenie';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone / iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : '';
  if (/; wv\)/.test(ua)) return `Aplikacja na Androida${os && os !== 'Android' ? ` (${os})` : ''}`;
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /node/i.test(ua) ? 'program' : 'przeglądarka';
  return `${br}${os ? ` · ${os}` : ''}`;
}

// komunikaty i okna
const toastBox = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
function toast(msg, bad = false, ms = 3500) {
  if (!toastBox.isConnected) document.body.append(toastBox);
  const t = h('div', { class: `toast${bad ? ' bad' : ''}` }, msg);
  toastBox.append(t); setTimeout(() => t.remove(), bad ? Math.max(ms, 6000) : ms);
}
function dialog(title, body, actions) {
  return new Promise((done) => {
    const dlg = h('dialog', {}, h('h2', {}, title), body);
    const close = (v) => { dlg.close(); dlg.remove(); done(v); };
    const row = h('div', { class: 'row end' }, actions.map((a) => h('button', { class: `btn ${a.cls || ''}`, type: 'button', onclick: async (e) => {
      if (!a.run) return close(a.value ?? null);
      const btn = e.currentTarget; btn.disabled = true;
      try { const v = await a.run(); if (v !== false) close(v ?? true); } catch (err) { toast(err.message, true); } finally { btn.disabled = false; }
    } }, a.label)));
    dlg.append(row);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    document.body.append(dlg); dlg.showModal();
  });
}
const confirmDlg = (title, text, ok = 'Tak', cls = 'primary') => dialog(title, h('p', {}, text), [{ label: 'Anuluj', cls: 'quiet', value: false }, { label: ok, cls, value: true }]);
async function copy(text, what = 'Skopiowano') {
  try { await navigator.clipboard.writeText(text); toast(what); } catch { prompt('Skopiuj:', text); }
}
const field = (label, input, hint) => h('label', { class: 'f' }, label, input, hint ? h('span', { class: 'hint' }, hint) : null);
const input = (attrs) => h('input', { class: 'input', ...attrs });

// ===================== SESJA I API =====================
const SKEY = 'floorsio-admin';
const readJ = (st, k) => { try { return JSON.parse(st.getItem(k) || 'null'); } catch { return null; } };
// bez „zapamiętaj mnie” sesja żyje do zamknięcia karty (sessionStorage, na serwerze 1 dzień); z nim – 30 dni (localStorage)
const REMEMBER_DAYS = 30;
const trustKey = (login) => `floorio-trust:${String(login || '').trim().toLowerCase()}`; // ten sam co w aplikacji na tej stronie
let sess = readJ(sessionStorage, SKEY) || readJ(localStorage, SKEY);
if (sess?.exp && sess.exp < Date.now()) { localStorage.removeItem(SKEY); sess = null; }
if (!sess) { const app = readJ(localStorage, 'monter-auth'); if (app?.token && app.user?.role === 'admin') sess = { token: app.token, user: app.user, fromApp: true }; }

async function api(path, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch(`/api${path}`, { method, cache: 'no-store', headers: { 'x-floorio': '2', ...(body ? { 'content-type': 'application/json' } : {}), ...(sess?.token ? { authorization: `Bearer ${sess.token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { throw new Error('Brak połączenia z serwerem.'); }
  let j = null; try { j = await r.json(); } catch { /* pusta odpowiedź */ }
  if (r.status === 401 && sess && !path.startsWith('/login')) { forget(); toast('Sesja wygasła – zaloguj się ponownie.', true); render(); }
  if (!r.ok) throw Object.assign(new Error(j?.error || `Błąd serwera (${r.status})`), { status: r.status, data: j });
  return j;
}
function forget() { sess = null; sessionStorage.removeItem(SKEY); localStorage.removeItem(SKEY); }
async function signOut() {
  if (sess && !sess.fromApp) await api('/logout', { method: 'POST' }).catch(() => {});
  forget(); location.hash = ''; render();
}

// ===================== LOGOWANIE =====================
function loginView(root, msg = '') {
  const login = input({ type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
  const pw = input({ type: 'password', autocomplete: 'current-password', required: true });
  const err = h('div', { class: 'err', role: 'alert' }, msg);
  const btn = h('button', { class: 'btn primary', type: 'submit' }, 'Zaloguj się');
  // weryfikacja dwuetapowa: po dobrym haśle pojawia się pole na kod z aplikacji (albo kod zapasowy)
  const otp = input({ type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', spellcheck: 'false', maxlength: 9 });
  const otpField = field('Kod z aplikacji uwierzytelniającej albo kod zapasowy', otp); otpField.hidden = true;
  let auth2 = null;
  const rem = h('input', { type: 'checkbox' });
  const remField = h('label', { class: 'check' }, rem, h('span', {}, 'Zapamiętaj mnie na 30 dni', h('small', {}, 'Panel pozostanie zalogowany po zamknięciu przeglądarki, a przy weryfikacji dwuetapowej ta przeglądarka nie będzie pytać o kod. Nie zaznaczaj na cudzym komputerze.')));
  const form = h('form', { class: 'form', onsubmit: async (e) => {
    e.preventDefault(); err.textContent = ''; btn.disabled = true; btn.textContent = 'Sprawdzam…';
    try {
      const auth = auth2?.login === login.value && auth2?.pw === pw.value ? auth2.auth : (await deriveKeys(login.value, pw.value)).auth;
      const withOtp = !otpField.hidden;
      const trust = withOtp ? null : localStorage.getItem(trustKey(login.value));
      let r;
      try { r = await api('/login', { method: 'POST', body: { login: login.value, auth, otp: withOtp ? otp.value.trim() : undefined, trust: trust || undefined, remember: withOtp && rem.checked, days: rem.checked ? REMEMBER_DAYS : 1 } }); }
      catch (ex) {
        if (ex.data?.need2fa && otpField.hidden) { if (trust) localStorage.removeItem(trustKey(login.value)); auth2 = { login: login.value, pw: pw.value, auth }; otpField.hidden = false; otp.focus(); btn.disabled = false; btn.textContent = 'Zaloguj się'; return; }
        throw ex;
      }
      if (r.trust) localStorage.setItem(trustKey(login.value), r.trust);
      if (r.user.role !== 'admin') {
        sess = { token: r.token }; await api('/logout', { method: 'POST' }).catch(() => {}); forget();
        throw new Error('To konto nie ma uprawnień administratora.');
      }
      sess = { token: r.token, user: r.user };
      if (rem.checked) localStorage.setItem(SKEY, JSON.stringify({ ...sess, exp: Date.now() + REMEMBER_DAYS * 864e5 }));
      else sessionStorage.setItem(SKEY, JSON.stringify(sess));
      render();
    } catch (ex) { err.textContent = ex.message; btn.disabled = false; btn.textContent = 'Zaloguj się'; }
  } }, field('Login', login), field('Hasło', pw), otpField, remField, err, btn);
  root.replaceChildren(h('div', { class: 'login' }, h('div', { class: 'card' },
    h('a', { class: 'brand', href: '/' }, h('span', { html: LOGO }), h('div', {}, h('b', {}, 'Floorsio'))),
    h('h1', {}, 'Panel administratora'),
    h('p', { class: 'muted small' }, 'Zaloguj się kontem administratora – tym samym loginem i hasłem co w aplikacji.'),
    form,
    h('p', { class: 'small muted', style: 'margin:18px 0 0' }, h('a', { href: '/app/' }, 'Otwórz aplikację'), ' · ', h('a', { href: '/' }, 'Strona główna')))));
  login.focus();
}

// ===================== SZKIELET =====================
const PAGES = [
  ['pulpit', 'Pulpit'], ['strona', 'Strona www'], ['serwer', 'Serwer'], ['skrzynka', 'Skrzynka'], ['zgloszenia', 'Zgłoszenia'], ['bledy', 'Błędy aplikacji'], ['konta', 'Konta'], ['wizytowki', 'Wizytówki'], ['zaproszenia', 'Zaproszenia'], ['poczta', 'Wysyłka e-maili'], ['ustawienia', 'Ustawienia'], ['dziennik', 'Dziennik'],
];
const counts = {};
let mainEl = null, navEl = null;
function route() { const p = location.hash.replace(/^#\/?/, '').split('/'); return { page: PAGES.some(([k]) => k === p[0]) ? p[0] : 'pulpit', arg: p[1] || null }; }
function drawNav() {
  const { page } = route();
  navEl.replaceChildren(...PAGES.map(([k, label]) => h('a', { href: `#/${k}`, class: k === page ? 'on' : '', 'aria-current': k === page ? 'page' : null }, label,
    counts[k] ? h('span', { class: `cnt ${counts[k].bad ? 'bad' : ''}` }, counts[k].n) : null)));
}
function shell(root) {
  navEl = h('nav', { class: 'nav', 'aria-label': 'Sekcje panelu' });
  mainEl = h('main', { id: 'main' });
  const who = sess.user ? (sess.user.name || sess.user.login) : '';
  const foot = (cls) => h('div', { class: cls },
    h('div', {}, 'Zalogowano jako ', h('b', {}, who), sess.fromApp ? h('span', { class: 'hint' }, ' (przez aplikację)') : null),
    h('div', { class: 'rail-links' }, h('a', { href: '/app/' }, 'Aplikacja'), h('a', { href: '/' }, 'Strona główna'), h('button', { type: 'button', onclick: signOut }, sess.fromApp ? 'Zamknij panel' : 'Wyloguj')));
  root.replaceChildren(h('div', { class: 'shell' },
    h('aside', { class: 'rail' }, h('a', { class: 'brand', href: '#/pulpit' }, h('span', { html: LOGO }), h('div', {}, h('b', {}, 'Floorsio'), h('small', {}, 'panel administratora'))), navEl, foot('rail-foot')),
    h('div', {}, mainEl, h('div', { style: 'padding:0 14px 30px' }, foot('mobile-foot')))));
}
let renderGen = 0;
async function render() {
  const root = document.getElementById('root');
  if (!sess) return loginView(root);
  if (!mainEl || !mainEl.isConnected) shell(root);
  drawNav();
  refreshNotify();
  const gen = ++renderGen;
  const { page, arg } = route();
  mainEl.replaceChildren(h('p', { class: 'muted' }, 'Wczytywanie…'));
  try {
    const view = await VIEWS[page](arg);
    if (gen !== renderGen) return;
    mainEl.replaceChildren(...[].concat(view).filter((x) => x != null && x !== false));
    document.title = `${PAGES.find(([k]) => k === page)[1]} – Floorsio admin`;
  } catch (e) {
    if (gen !== renderGen || !sess) return;
    if (e.status === 403) { forget(); return loginView(document.getElementById('root'), 'To konto nie ma (już) uprawnień administratora.'); }
    mainEl.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Nie udało się wczytać'), h('p', { class: 'muted' }, e.message), h('button', { class: 'btn', onclick: render }, 'Spróbuj ponownie')));
  }
}
window.addEventListener('hashchange', render);
const head = (title, sub, ...right) => h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, title), sub ? h('p', {}, sub) : null), right.length ? h('div', { class: 'row' }, right) : null);
const reload = () => render();

// ===================== WYKRES =====================
/** Wykres słupkowy jednej wielkości: cienkie słupki, siatka w tle, podpowiedź po najechaniu / dotknięciu. */
function barChart(data, { height = 150, every = 1, fmt = (v) => nf(v) } = {}) {
  const W = 640, H = height, top = 16, bottom = 22, left = 4;
  const max = Math.max(1, ...data.map((d) => d.value));
  const nice = (() => { const p = 10 ** Math.floor(Math.log10(max)); return Math.ceil(max / p) * p; })();
  const band = (W - left) / data.length, bw = Math.max(3, Math.min(28, band - 4));
  const y = (v) => top + (H - top - bottom) * (1 - v / nice);
  const ns = 'http://www.w3.org/2000/svg';
  const s = (tag, a) => { const el = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(a)) el.setAttribute(k, v); return el; };
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': data.map((d) => `${d.tip}`).join('; ') });
  for (const f of [0, 0.5, 1]) { const yy = y(nice * f); svg.append(s('line', { x1: 0, x2: W, y1: yy, y2: yy, class: 'grid' })); }
  const tl = s('text', { x: W, y: y(nice) - 4, 'text-anchor': 'end' }); tl.textContent = fmt(nice); svg.append(tl);
  const box = h('div', { class: 'chart' });
  const tip = h('div', { class: 'tip', hidden: true });
  data.forEach((d, i) => {
    const cx = left + band * i + band / 2, x = cx - bw / 2, yy = y(d.value), hgt = Math.max(0, H - bottom - yy);
    const r = Math.min(3, bw / 2, hgt);
    const bar = s('path', { class: 'bar', d: hgt > 0 ? `M${x},${H - bottom} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + bw - r} Q${x + bw},${yy} ${x + bw},${yy + r} V${H - bottom} Z` : `M${x},${H - bottom} h${bw}` });
    const hit = s('rect', { x: left + band * i, y: 0, width: band, height: H, fill: 'transparent', class: 'bar-hit' });
    const show = () => { bar.classList.add('hl'); tip.hidden = false; tip.textContent = d.tip; tip.style.left = `${(cx / W) * 100}%`; tip.style.top = `${(Math.min(yy, H - bottom - 2) / H) * 100}%`; };
    const hide = () => { bar.classList.remove('hl'); tip.hidden = true; };
    hit.addEventListener('pointerenter', show); hit.addEventListener('pointerleave', hide); hit.addEventListener('click', show);
    svg.append(hit, bar);
    if ((data.length - 1 - i) % every === 0) { const tx = s('text', { x: cx, y: H - 6, 'text-anchor': 'middle' }); tx.textContent = d.label; svg.append(tx); }
  });
  box.append(svg, tip);
  return box;
}

/**
 * Wykres liniowy w czasie: linie 2px (jedna seria – z delikatnym wypełnieniem), siatka w tle, krzyżyk z podpowiedzią
 * dla wszystkich serii w danym punkcie (myszka, dotyk, strzałki na klawiaturze). Przerwa w danych = przerwa w linii.
 * series: [{ i: indeks w punkcie, name, color, fmt }]; max: stała skala (np. 100 dla %) albo null = z danych.
 */
function lineChart(points, series, { from, to, step, max = null, fmtAxis = (v) => nf(v), xLabel, xEvery, extra = null, label = '' }) {
  const W = 640, H = 190, top = 18, bottom = 24, right = 6;
  const ns = 'http://www.w3.org/2000/svg';
  const s = (tag, a) => { const el = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(a)) if (v != null) el.setAttribute(k, v); return el; };
  const vals = points.flatMap((p) => series.map((se) => p[se.i])).filter((v) => v != null);
  const dataMax = Math.max(0, ...vals);
  const top1 = max ?? (() => { const m = Math.max(dataMax, 1); const p = 10 ** Math.floor(Math.log10(m)); const n = [1, 2, 2.5, 5, 10].find((f) => f * p >= m); return n * p; })();
  const x = (t) => ((t - from) / (to - from)) * (W - right);
  const y = (v) => top + (H - top - bottom) * (1 - Math.min(v, top1) / top1);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label, tabindex: 0 });
  for (const f of [0, 0.5, 1]) {
    const yy = y(top1 * f); svg.append(s('line', { x1: 0, x2: W, y1: yy, y2: yy, class: 'grid' }));
    if (f > 0) { const tl = s('text', { x: 0, y: yy - 5 }); tl.textContent = fmtAxis(top1 * f); svg.append(tl); }
  }
  // podpisy osi czasu: równe odstępy wyrównane do pełnych godzin / dni
  const off = -new Date(to).getTimezoneOffset() * 60e3; // czas lokalny = UTC + off
  for (let t = Math.ceil((from + off) / xEvery) * xEvery - off; t <= to; t += xEvery) {
    const xx = x(t); if (xx < 24 || xx > W - 24) continue;
    const tx = s('text', { x: xx, y: H - 6, 'text-anchor': 'middle' }); tx.textContent = xLabel(new Date(t)); svg.append(tx);
  }
  // odcinki bez przerw (przerwa > 2,5 kroku = serwer nie działał)
  const segs = []; let cur = [];
  for (const p of points) { if (cur.length && p[0] - cur.at(-1)[0] > step * 2.5) { segs.push(cur); cur = []; } cur.push(p); }
  if (cur.length) segs.push(cur);
  for (const se of series) {
    for (const seg of segs) {
      const pts = seg.filter((p) => p[se.i] != null);
      if (!pts.length) continue;
      const d = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p[0]).toFixed(1)},${y(p[se.i]).toFixed(1)}`).join('');
      if (series.length === 1 && pts.length > 1) svg.append(s('path', { d: `${d}L${x(pts.at(-1)[0]).toFixed(1)},${y(0)}L${x(pts[0][0]).toFixed(1)},${y(0)}Z`, class: 'area', fill: se.color }));
      svg.append(s('path', { d, class: 'line', stroke: se.color }));
    }
  }
  // ostatnia wartość: kropka z obwódką w kolorze tła + liczba przy końcu linii (tylko przy jednej serii)
  const last = points.at(-1);
  if (last && series.length === 1 && last[series[0].i] != null) {
    const se = series[0], lx = x(last[0]), ly = y(last[se.i]);
    svg.append(s('circle', { cx: lx, cy: ly, r: 4, fill: se.color, class: 'end' }));
    const tl = s('text', { x: lx - 8, y: ly - 9, 'text-anchor': 'end', class: 'endv' }); tl.textContent = se.fmt(last[se.i]); svg.append(tl);
  }
  const xh = s('line', { y1: top - 6, y2: H - bottom, class: 'xh', visibility: 'hidden' });
  const dots = series.map((se) => s('circle', { r: 4, fill: se.color, class: 'end', visibility: 'hidden' }));
  svg.append(xh, ...dots);
  const box = h('div', { class: 'chart lc' });
  const tip = h('div', { class: 'tip lc-tip', hidden: true });
  let idx = -1;
  const show = (k) => {
    if (!points.length) return;
    idx = Math.max(0, Math.min(points.length - 1, k));
    const p = points[idx], xx = x(p[0]);
    xh.setAttribute('x1', xx); xh.setAttribute('x2', xx); xh.setAttribute('visibility', 'visible');
    series.forEach((se, j) => { if (p[se.i] == null) { dots[j].setAttribute('visibility', 'hidden'); return; } dots[j].setAttribute('cx', xx); dots[j].setAttribute('cy', y(p[se.i])); dots[j].setAttribute('visibility', 'visible'); });
    // wartość z przodu (wyraźna), nazwa serii za nią; kreska w kolorze serii jako klucz
    tip.replaceChildren(h('div', { class: 'tt' }, whenAt(p[0], step)),
      ...series.map((se) => h('div', { class: 'tr' }, h('span', { class: 'key', style: `background:${se.color}` }), h('b', {}, p[se.i] == null ? '–' : se.fmt(p[se.i])), ' ', h('span', {}, se.name))),
      ...(extra ? [h('div', { class: 'tx' }, extra(p))] : []));
    tip.hidden = false;
    const pct = (xx / W) * 100;
    tip.style.left = `${pct}%`; tip.style.top = '0';
    tip.style.transform = pct > 55 ? 'translate(calc(-100% - 12px), 0)' : 'translate(12px, 0)'; // obok krzyżyka, nie na nim
  };
  const hide = () => { idx = -1; tip.hidden = true; xh.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('visibility', 'hidden')); };
  const near = (ev) => {
    const r = svg.getBoundingClientRect(); const t = from + ((ev.clientX - r.left) / r.width) * W / (W - right) * (to - from);
    let best = 0, bd = Infinity; points.forEach((p, k) => { const d = Math.abs(p[0] - t); if (d < bd) { bd = d; best = k; } });
    return best;
  };
  svg.addEventListener('pointermove', (ev) => show(near(ev)));
  svg.addEventListener('pointerdown', (ev) => show(near(ev)));
  svg.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') hide(); });
  svg.addEventListener('focus', () => show(points.length - 1));
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (ev) => {
    const mv = { ArrowLeft: -1, ArrowRight: 1, Home: -1e9, End: 1e9 }[ev.key];
    if (mv != null) { ev.preventDefault(); show((idx < 0 ? points.length - 1 : idx) + mv); }
    if (ev.key === 'Escape') hide();
  });
  box.append(svg, tip);
  if (!points.length) box.append(h('div', { class: 'lc-empty muted small' }, 'Brak pomiarów w tym okresie – zbieramy je co minutę od uruchomienia serwera.'));
  return box;
}
const pad2 = (n) => String(n).padStart(2, '0');
const DOW = ['nd', 'pn', 'wt', 'śr', 'cz', 'pt', 'sb'];
/** Czas punktu w podpowiedzi: przy punktach zbiorczych – przedział (np. 14:00–16:00). */
function whenAt(t, step) {
  const d = new Date(t), hm = (x) => `${pad2(x.getHours())}:${pad2(x.getMinutes())}`;
  const day = `${d.getDate()} ${MON[d.getMonth()]}`;
  if (step <= 60e3) return `${day}, ${hm(d)}`;
  return `${day}, ${hm(d)}–${hm(new Date(t + step))}`;
}
const pct1 = (v) => `${nf(v, v < 10 ? 1 : 0)}%`;
const rate = (v) => `${bytes(v).replace(' KB', ' kB')}/s`;
const rateAxis = (v) => (v >= 1048576 ? `${nf(v / 1048576, 1)} MB/s` : v >= 1024 ? `${nf(v / 1024)} kB/s` : `${nf(v)} B/s`);

// ===================== STRONA WWW (odwiedziny floorsio.pl) =====================
const VIS_RANGES = [[7, '7 dni'], [30, '30 dni'], [90, '90 dni'], [365, 'Rok']];
let visRange = 30;
const regionNames = (() => { try { return new Intl.DisplayNames(['pl'], { type: 'region' }); } catch { return null; } })();
const ccLabel = (c) => (c === '?' ? 'Nie wiadomo' : c === 'inne' ? 'Inne' : `${String.fromCodePoint(...[...c].map((ch) => 0x1f1a5 + ch.charCodeAt(0)))} ${regionNames?.of(c) || c}`);
const PAGE_LABEL = { '/': 'Strona główna', '/uk/': 'Strona główna – ukraińska', '/en/': 'Strona główna – angielska', '/poradnik': 'Poradnik', '/regulamin': 'Regulamin', '/prywatnosc': 'Polityka prywatności', '/usun-konto': 'Usuwanie konta' };
const DEV_LABEL = { telefon: 'Telefon', tablet: 'Tablet', komputer: 'Komputer' };
async function strona() {
  const wrap = h('div', {});
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Zakres czasu' });
  const body = h('div', {});
  const load = async () => {
    body.style.opacity = '.5';
    try { body.replaceChildren(...visView(await api(`/admin/visits?days=${visRange}`))); } catch (e) { toast(e.message, true); }
    body.style.opacity = '';
  };
  const drawChips = () => chips.replaceChildren(...VIS_RANGES.map(([k, l]) => h('button', { type: 'button', class: `chip ${k === visRange ? 'on' : ''}`, 'aria-pressed': String(k === visRange), onclick: () => { if (visRange === k) return; visRange = k; drawChips(); load(); } }, l)));
  drawChips();
  await load();
  wrap.append(head('Strona www', 'Odwiedziny floorsio.pl: ilu ludzi, skąd przychodzą i co klikają. Bez cookies i bez zapisu adresów IP.'), h('div', { class: 'toolbar' }, chips), body);
  return wrap;
}
function visView(v) {
  const kpi = (val, l, s) => h('div', { class: 'kpi' }, h('div', { class: 'v' }, val), h('div', { class: 'l' }, l), h('div', { class: 's' }, s));
  const ev = v.ev || {};
  const per = v.days === 365 ? 'w roku' : `w ${v.days} dni`;
  // lista z paskiem udziału: nazwa, liczba, procent (tekst zawsze obok paska, nie sam kolor)
  const ranked = (title, sub, rows, label) => {
    const tot = rows.reduce((a, [, n]) => a + n, 0);
    return h('div', { class: 'card' }, h('h2', {}, title), sub ? h('div', { class: 'chart-sum' }, sub) : null,
      rows.length ? h('div', { class: 'rank' }, rows.map(([k, n]) => {
        const pct = tot ? (100 * n) / tot : 0;
        return h('div', { class: 'rank-row' }, h('div', { class: 'rank-top' }, h('span', {}, label(k)), h('b', {}, nf(n)), h('span', { class: 'muted' }, `${nf(pct, pct < 10 ? 1 : 0)}%`)),
          h('div', { class: 'meter' }, h('span', { style: `width:${Math.max(1, pct)}%` })));
      })) : h('p', { class: 'muted' }, 'Jeszcze brak danych w tym okresie.'));
  };
  const every = v.days <= 7 ? 1 : v.days <= 30 ? 7 : v.days <= 90 ? 14 : 60;
  const data = v.series.map((d) => { const dt = new Date(`${d.d}T12:00`); return { label: `${dt.getDate()}.${dt.getMonth() + 1}`, value: d.uv, tip: `${dt.getDate()} ${MON[dt.getMonth()]}: ${plural(d.uv, 'odwiedzający', 'odwiedzających', 'odwiedzających')}, ${plural(d.pv, 'wyświetlenie', 'wyświetlenia', 'wyświetleń')}` }; });
  return [
    h('div', { class: 'kpis' },
      kpi(nf(v.uv), 'Odwiedzający', `dziś ${nf(v.today.uv)} · ${per}`),
      kpi(nf(v.pv), 'Wyświetlenia stron', `dziś ${nf(v.today.pv)} · ${v.uv ? nf(v.pv / v.uv, 1) : 0} na osobę`),
      kpi(nf(ev.apk || 0), 'Pobrania APK', `kliknięcia „Pobierz” ${per}`),
      kpi(nf((ev.app || 0) + (ev.play || 0)), 'Otwarcia aplikacji', `w przeglądarce ${nf(ev.app || 0)} · Google Play ${nf(ev.play || 0)} · przykład ${nf(ev.demo || 0)}`)),
    h('div', { class: 'card' }, h('h2', {}, 'Odwiedzający dzień po dniu'),
      h('div', { class: 'chart-sum' }, 'Każda osoba liczy się raz dziennie. Ta sama osoba w dwa różne dni to dwie wizyty.'),
      barChart(data, { every })),
    h('div', { class: 'grid2', style: 'margin-top:16px' },
      ranked('Skąd przychodzą', 'Strona, z której ktoś kliknął link do floorsio.pl. „Bezpośrednio” to wpisany adres, zakładka albo aplikacja bez informacji o źródle.', v.src, (k) => k),
      ranked('Z jakiego kraju', 'Według strefy czasowej telefonu lub komputera – w przybliżeniu, bez miast.', v.cc, ccLabel),
      ranked('Najczęściej oglądane', null, v.pages, (k) => PAGE_LABEL[k] || k),
      ranked('Urządzenia', null, v.dev, (k) => DEV_LABEL[k] || k)),
    h('p', { class: 'hint', style: 'margin-top:14px' }, v.since ? `Liczymy od ${new Date(`${v.since}T12:00`).toLocaleDateString('pl-PL')}. ` : '', 'Roboty wyszukiwarek nie są liczone. Linki z TikToka i innych serwisów możesz oznaczyć, dopisując ?ref=nazwa (np. floorsio.pl/?ref=tiktok).'),
  ];
}

// ===================== SERWER (zasoby VPS) =====================
const MET_RANGES = [['1h', '1 godzina'], ['24h', '24 godziny'], ['7d', '7 dni'], ['30d', '30 dni']];
let metRange = '24h';
async function serwer() {
  const wrap = h('div', { class: 'met' });
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Zakres czasu' });
  const body = h('div', { class: 'met-body' });
  let timer = null;
  const load = async (quiet = false) => {
    if (!quiet) body.style.opacity = '.5'; // przy zmianie zakresu stary obraz zostaje, przygaszony
    try {
      const m = await api(`/admin/metrics?range=${metRange}`);
      if (!wrap.isConnected && quiet) return;
      body.replaceChildren(...metView(m));
    } catch (e) { if (!quiet) toast(e.message, true); }
    body.style.opacity = '';
  };
  const drawChips = () => chips.replaceChildren(...MET_RANGES.map(([k, l]) => h('button', { type: 'button', class: `chip ${k === metRange ? 'on' : ''}`, 'aria-pressed': String(k === metRange), onclick: () => { if (metRange === k) return; metRange = k; drawChips(); load(); } }, l)));
  drawChips();
  await load();
  // odświeżanie co minutę, dopóki ta strona jest otwarta
  timer = setInterval(() => { if (!wrap.isConnected) { clearInterval(timer); return; } if (!document.hidden) load(true); }, 60e3);
  wrap.append(head('Serwer', 'Zużycie zasobów VPS – pomiar co minutę. Dotyczy całego serwera (strona, poczta i aplikacja).'), h('div', { class: 'toolbar' }, chips), body);
  return wrap;
}
function metView(m) {
  const n = m.now || {}, mem = n.mem || {}, disk = n.disk;
  const pts = m.points;
  const tone = (p) => (p >= 90 ? 'bad' : p >= 80 ? 'warn' : '');
  const toneTxt = (p) => (p >= 90 ? ' – prawie pełny' : p >= 80 ? ' – dużo zajęte' : '');
  const meter = (p) => h('div', { class: `meter ${tone(p)}`, role: 'meter', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(p) }, h('span', { style: `width:${Math.min(100, p)}%` }));
  const memPct = mem.total ? (100 * mem.used) / mem.total : 0;
  const kpi = (v, l, sub, extra = null) => h('div', { class: 'kpi' }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l), extra, h('div', { class: 's' }, sub));
  const xFmt = {
    '1h': { e: 15 * 60e3, f: (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}` },
    '7d': { e: 864e5, f: (d) => `${DOW[d.getDay()]} ${d.getDate()}` },
    '30d': { e: 7 * 864e5, f: (d) => `${d.getDate()} ${MON[d.getMonth()]}` },
  }[m.range] || { e: 4 * 3600e3, f: (d) => `${pad2(d.getHours())}:00` };
  const opts = { from: m.from, to: m.to, step: m.step, xEvery: xFmt.e, xLabel: xFmt.f };
  const ORANGE = '#e0742b', BLUE = '#4a9be0';
  const avgOf = (i) => { const v = pts.map((p) => p[i]).filter((x) => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const maxOf = (i) => Math.max(0, ...pts.map((p) => p[i] ?? 0));
  const coarse = m.step > 60e3;
  const card = (title, sum, ...rest) => h('div', { class: 'card' }, h('h2', {}, title), h('div', { class: 'chart-sum' }, sum), ...rest);
  const rows = () => pts.slice().reverse().map((p) => h('tr', {}, h('td', {}, whenAt(p[0], m.step)), h('td', { class: 'n' }, p[1] == null ? '–' : pct1(p[1])), coarse ? h('td', { class: 'n' }, pct1(p[7] ?? 0)) : null,
    h('td', { class: 'n' }, p[2] == null ? '–' : pct1(p[2])), h('td', { class: 'n' }, p[3] == null ? '–' : pct1(p[3])), h('td', { class: 'n' }, p[4] == null ? '–' : rate(p[4])), h('td', { class: 'n' }, p[5] == null ? '–' : rate(p[5])), h('td', { class: 'n' }, p[6] == null ? '–' : nf(p[6], 2))));
  const table = h('details', { class: 'card met-table' }, h('summary', {}, `Tabela z pomiarami (${plural(pts.length, 'wiersz', 'wiersze', 'wierszy')})`));
  table.addEventListener('toggle', () => {
    if (!table.open || table.querySelector('table')) return;
    table.append(h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Czas'), h('th', { class: 'n' }, coarse ? 'Procesor (średnio)' : 'Procesor'), coarse ? h('th', { class: 'n' }, 'Procesor (maks.)') : null,
      h('th', { class: 'n' }, 'RAM'), h('th', { class: 'n' }, 'Dysk'), h('th', { class: 'n' }, 'Pobieranie'), h('th', { class: 'n' }, 'Wysyłanie'), h('th', { class: 'n' }, 'Obciążenie'))), h('tbody', {}, rows()))));
  });
  return [
    h('div', { class: 'kpis' },
      kpi(n.cpu == null ? '–' : pct1(n.cpu), 'Procesor teraz', `obciążenie ${(n.load || []).map((l) => nf(l, 2)).join(' · ')} · ${plural(n.cpus || 0, 'rdzeń', 'rdzenie', 'rdzeni')}`),
      kpi(pct1(memPct), 'Pamięć RAM', `${bytes(mem.used)} z ${bytes(mem.total)}${toneTxt(memPct)}${mem.swapTotal ? ` · swap ${bytes(mem.swapUsed)}` : ''}`, meter(memPct)),
      kpi(disk ? pct1(disk.pct) : '–', 'Dysk', disk ? `${bytes(disk.free)} wolne z ${bytes(disk.total)}${toneTxt(disk.pct)}` : 'brak danych', disk ? meter(disk.pct) : null),
      kpi(n.uptime ? dur(n.uptime).replace(/ \d+ (godz\.|min)$/, '') : '–', 'Serwer działa', n.uptime ? `od ${when(new Date(Date.now() - n.uptime * 1000).toISOString())}` : '')),
    h('div', { class: 'grid2' },
      card('Procesor', pts.length ? `Średnio ${pct1(avgOf(1) || 0)}, najwięcej ${pct1(maxOf(7))}${coarse ? ' (szczyt z pomiarów minutowych)' : ''}.` : '',
        lineChart(pts, [{ i: 1, name: coarse ? 'procesor, średnio' : 'procesor', color: ORANGE, fmt: pct1 }], { ...opts, max: 100, fmtAxis: (v) => `${nf(v)}%`, label: 'Zużycie procesora w czasie', extra: coarse ? (p) => `maks. ${pct1(p[7] ?? 0)}` : (p) => `obciążenie ${nf(p[6] ?? 0, 2)}` })),
      card('Pamięć RAM', pts.length ? `Średnio ${pct1(avgOf(2) || 0)} z ${bytes(mem.total)}.` : '',
        lineChart(pts, [{ i: 2, name: 'zajęte', color: ORANGE, fmt: pct1 }], { ...opts, max: 100, fmtAxis: (v) => `${nf(v)}%`, label: 'Zajęta pamięć RAM w czasie' })),
      card('Dysk', disk ? `Zajęte ${bytes(disk.used)} z ${bytes(disk.total)}.` : '',
        lineChart(pts, [{ i: 3, name: 'zajęte', color: ORANGE, fmt: pct1 }], { ...opts, max: 100, fmtAxis: (v) => `${nf(v)}%`, label: 'Zajęte miejsce na dysku w czasie' })),
      card('Sieć', pts.length ? `Średnio: pobieranie ${rate(avgOf(4) || 0)}, wysyłanie ${rate(avgOf(5) || 0)}.` : '',
        h('div', { class: 'legend' }, h('span', {}, h('i', { style: `background:${ORANGE}` }), 'Pobieranie'), h('span', {}, h('i', { style: `background:${BLUE}` }), 'Wysyłanie')),
        lineChart(pts, [{ i: 4, name: 'pobieranie', color: ORANGE, fmt: rate }, { i: 5, name: 'wysyłanie', color: BLUE, fmt: rate }], { ...opts, fmtAxis: rateAxis, label: 'Ruch sieciowy w czasie' }))),
    table,
  ];
}

// ===================== ZDARZENIA =====================
const EV = {
  login: ['Logowanie', 'ok'], login_fail: ['Nieudane logowanie', 'bad'], register: ['Nowe konto', 'ok'], logout_all: ['Wylogowanie ze wszystkich urządzeń', ''],
  password: ['Zmiana hasła', ''], password_reset: ['Nowe hasło od administratora', 'warn'], recovery_key: ['Zapisany klucz odzyskiwania', ''], recover: ['Odzyskanie konta kluczem', 'warn'],
  '2fa_on': ['Włączenie weryfikacji dwuetapowej', 'ok'], '2fa_off': ['Wyłączenie weryfikacji dwuetapowej', 'warn'], '2fa_backup': ['Nowe kody zapasowe 2FA', ''], '2fa_forget': ['Zapomniane zapamiętane urządzenia 2FA', ''], reg_cap: ['Limit nowych kont na dobę osiągnięty', 'bad'],
  recover_fail: ['Nieudane odzyskiwanie', 'bad'], self_delete: ['Usunięcie własnego konta', 'warn'], email: ['Zmiana e-maila', ''], settings: ['Ustawienia', ''],
  mail_relay: ['Skrzynka do wysyłki', ''], mail_fail: ['E-mail niewysłany', 'bad'], invite: ['Zaproszenie', ''], invite_revoke: ['Anulowane zaproszenie', ''],
  user_create: ['Konto dodane przez administratora', 'ok'], user_delete: ['Usunięcie konta', 'warn'], block: ['Blokada konta', 'bad'], unblock: ['Odblokowanie konta', 'ok'],
  user_edit: ['Zmiana konta', ''], verify_resend: ['Ponowny link potwierdzający', ''], sessions_kill: ['Wylogowanie urządzeń', 'warn'],
  feedback: ['Zgłoszenie uwagi', 'ok'], mailbox: ['Skrzynka kontaktowa', ''], mail_send: ['Wysłany e-mail', ''], email_verified: ['Potwierdzony e-mail', 'ok'],
  profile_new: ['Nowa wizytówka', 'ok'], profile_edit: ['Zmiana wizytówki', ''], profile_delete: ['Wizytówka usunięta przez właściciela', ''],
  profile_hide: ['Wizytówka ukryta', 'warn'], profile_show: ['Wizytówka znów widoczna', 'ok'], profile_remove: ['Wizytówka usunięta przez administratora', 'warn'],
};
function evRow(e, { showUser = true } = {}) {
  const [label, tone] = EV[e.type] || [e.type, ''];
  const who = [showUser && e.login ? (e.uid ? h('a', { href: `#/konta/${e.uid}` }, e.login) : e.login) : null, e.by ? h('span', { class: 'muted' }, ` · przez ${e.by}`) : null, e.ip ? h('span', { class: 'muted' }, ` · IP ${e.ip}`) : null];
  return h('div', { class: 'ev' }, h('time', { datetime: e.t, title: new Date(e.t).toLocaleString('pl-PL') }, when(e.t)),
    h('div', {}, h('span', { class: `dot ${tone}` }), h('b', {}, label), ' ', ...who, e.info ? h('div', { class: 'muted small' }, e.info) : null));
}

// ===================== PULPIT =====================
async function pulpit() {
  const [o, st, nt] = await Promise.all([api('/admin/overview'), api('/admin/stats'), api('/admin/notify').catch(() => ({}))]);
  counts.konta = { n: o.users.total }; counts.zaproszenia = o.invites ? { n: o.invites } : null;
  counts.poczta = o.mail.last && !o.mail.last.ok ? { n: '!', bad: true } : null; drawNav();
  const alerts = [];
  if (nt.errors) alerts.push(['bad', `${plural(nt.errors, 'nowy błąd', 'nowe błędy', 'nowych błędów')} w aplikacji`, 'Zgłoszone automatycznie przez aplikację u użytkowników.', '#/bledy']);
  if (nt.feedback) alerts.push(['warn', `${plural(nt.feedback, 'nowe zgłoszenie', 'nowe zgłoszenia', 'nowych zgłoszeń')} od użytkowników`, 'Uwagi i błędy z dymka w aplikacji i na stronie.', '#/zgloszenia']);
  if (nt.mail) alerts.push(['warn', `${plural(nt.mail, 'nieprzeczytana wiadomość', 'nieprzeczytane wiadomości', 'nieprzeczytanych wiadomości')} w skrzynce`, null, '#/skrzynka']);
  if (nt.mailbox === false) alerts.push(['', 'Skrzynka kontaktowa nie jest połączona', 'Połącz contact@floorsio.pl, żeby czytać i wysyłać pocztę w panelu.', '#/skrzynka']);
  if (!o.mail.enabled) alerts.push(['warn', 'Wysyłanie e-maili jest wyłączone', 'Nowe konta nie dostają linku potwierdzającego.', '#/ustawienia']);
  if (o.mail.last && !o.mail.last.ok) alerts.push(['bad', `Ostatni e-mail nie doszedł (${when(o.mail.last.t)}, do *@${o.mail.last.dom})`, /not authorized|5\.7\.1|spamhaus/i.test(o.mail.last.resp) ? 'Serwer odbiorcy odrzuca pocztę z adresu IP serwera – zobacz zakładkę Wysyłka e-maili.' : o.mail.last.resp, '#/poczta']);
  if (o.last24.loginFail >= 10) alerts.push(['warn', `${plural(o.last24.loginFail, 'nieudane logowanie', 'nieudane logowania', 'nieudanych logowań')} w ciągu doby`, 'Ktoś może zgadywać hasła – zobacz dziennik.', '#/dziennik']);
  if (o.users.blocked) alerts.push(['', plural(o.users.blocked, 'zablokowane konto', 'zablokowane konta', 'zablokowanych kont'), null, '#/konta']);
  alerts.push(['ok', o.settings.registrationOpen ? 'Rejestracja otwarta – każdy może założyć konto' : 'Rejestracja zamknięta – nowe konta tylko przez zaproszenie', null, '#/ustawienia']);

  const mLab = (m) => `${MON[+m.slice(5, 7) - 1]}`;
  const kpi = (href, v, l, s) => h('a', { class: 'kpi', href }, h('div', { class: 'v' }, v), h('div', { class: 'l' }, l), h('div', { class: 's' }, s));
  const srv = o.server;
  return [
    head('Pulpit', `Stan na ${when(new Date().toISOString())}`),
    h('div', { class: 'kpis' },
      kpi('#/konta', nf(o.users.total), 'Konta', `+${o.users.new7} w 7 dni · +${o.users.new30} w 30 dni`),
      kpi('#/konta', nf(o.active.d7), 'Aktywni w 7 dni', `dziś ${o.active.d1} · w 30 dni ${o.active.d30}`),
      kpi('#/dziennik', nf(o.sessions), 'Zalogowane urządzenia', `logowań w 24 h: ${o.last24.logins}`),
      kpi('#/konta', nf(o.totals.projects), 'Zlecenia', `${nf(o.totals.area)} m² podłóg`)),
    h('div', { class: 'alerts' }, alerts.map(([tone, t, s, href]) => h('div', { class: `alert ${tone}` }, h('span', { class: 'ico', 'aria-hidden': 'true' }, tone === 'bad' ? '!' : tone === 'warn' ? '!' : tone === 'ok' ? '✓' : 'i'),
      h('div', {}, h('b', {}, t), s ? h('small', {}, s) : null), href ? h('a', { class: 'btn small quiet', href }, 'Pokaż') : null))),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', {}, 'Aktywne konta – ostatnie 30 dni'), h('div', { class: 'chart-sum' }, 'Ile osób danego dnia korzystało z aplikacji.'),
        barChart(st.activity.map((a) => { const d = new Date(`${a.d}T12:00`); return { label: `${d.getDate()}.${d.getMonth() + 1}`, value: a.n, tip: `${d.getDate()} ${MON[d.getMonth()]}: ${plural(a.n, 'osoba', 'osoby', 'osób')}` }; }), { every: 7 })),
      h('div', { class: 'card' }, h('h2', {}, 'm² podłóg w miesiącach'), h('div', { class: 'chart-sum' }, 'Wszystkie konta, wg daty montażu.'),
        barChart(st.months.map((m) => ({ label: mLab(m.m), value: m.area, tip: `${mLab(m.m)} ${m.m.slice(0, 4)}: ${nf(m.area, 1)} m², zleceń ${m.projects}` })), { every: 2, fmt: (v) => `${nf(v)} m²` })),
      h('div', { class: 'card' }, h('h2', {}, 'Zlecenia w miesiącach'),
        barChart(st.months.map((m) => ({ label: mLab(m.m), value: m.projects, tip: `${mLab(m.m)} ${m.m.slice(0, 4)}: ${plural(m.projects, 'zlecenie', 'zlecenia', 'zleceń')}` })), { every: 2 })),
      h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', {}, 'Serwer'), h('span', { class: 'spacer' }), h('a', { class: 'btn small', href: '#/serwer' }, 'Wykresy zasobów')),
        h('dl', { class: 'kv' },
          h('dt', {}, 'Aplikacja'), h('dd', {}, o.app ? `${o.app.versionName} (kod ${o.app.versionCode}), APK ${bytes(o.app.size)}` : '–'),
          h('dt', {}, 'Działa od'), h('dd', {}, `${when(srv.started)} (${dur(srv.uptime)})`),
          h('dt', {}, 'Dane kont'), h('dd', {}, `${bytes(srv.dataSize)} zaszyfrowanych danych`),
          h('dt', {}, 'Dysk'), h('dd', {}, srv.disk ? `${bytes(srv.disk.free)} wolne z ${bytes(srv.disk.total)}` : '–'),
          h('dt', {}, 'Pamięć'), h('dd', {}, bytes(srv.rss)),
          h('dt', {}, 'Obciążenie'), h('dd', {}, srv.load.map((l) => nf(l, 2)).join(' · ')),
          h('dt', {}, 'Node'), h('dd', {}, srv.node),
          h('dt', {}, 'E-mail'), h('dd', {}, h('span', { class: `dot ${o.mail.enabled ? (o.mail.last && !o.mail.last.ok ? 'bad' : 'ok') : ''}` }), o.mail.enabled ? `włączony, nadawca ${o.mail.from}` : 'wyłączony'),
          h('dt', {}, 'Klucz odzyskiwania'), h('dd', {}, `${o.users.recovery} z ${o.users.total} kont`),
          h('dt', {}, 'Weryfikacja dwuetapowa'), h('dd', {}, `${o.users.twofa || 0} z ${o.users.total} kont`),
          h('dt', {}, 'E-mail potwierdzony'), h('dd', {}, `${o.users.verified} z ${o.users.email} podanych`)))),
    h('div', { class: 'card', style: 'margin-top:16px' }, h('div', { class: 'row' }, h('h2', {}, 'Ostatnie zdarzenia'), h('span', { class: 'spacer' }), h('a', { class: 'btn small', href: '#/dziennik' }, 'Cały dziennik')),
      o.recent.length ? o.recent.map((e) => evRow(e)) : h('p', { class: 'muted' }, 'Na razie pusto.')),
  ];
}

// ===================== KONTA =====================
const userFilter = { q: '', f: 'all', sort: 'seen', dir: -1 };
async function konta(id) {
  if (id) return konto(id);
  const { users } = await api('/admin/users');
  counts.konta = { n: users.length }; drawNav();
  const now = Date.now();
  const FILTERS = [
    ['all', 'Wszystkie', () => true],
    ['admin', 'Administratorzy', (u) => u.role === 'admin'],
    ['blocked', 'Zablokowane', (u) => u.blocked],
    ['unverified', 'E-mail niepotwierdzony', (u) => u.email && !u.emailVerified],
    ['pending', 'Czeka na potwierdzenie', (u) => u.pending],
    ['norec', 'Bez klucza odzyskiwania', (u) => !u.recovery],
    ['twofa', 'Z weryfikacją dwuetapową', (u) => u.twofa],
    ['idle', 'Nieaktywne 30 dni', (u) => !u.lastSeen || now - Date.parse(u.lastSeen) > 30 * 864e5],
  ];
  const SORTS = { name: (u) => (u.name || u.login).toLowerCase(), seen: (u) => u.lastSeen || '', created: (u) => u.created || '', projects: (u) => u.projects, area: (u) => u.area, size: (u) => u.size, sessions: (u) => u.sessions };
  const search = input({ type: 'search', placeholder: 'Szukaj: login, nazwa, e-mail', value: userFilter.q, 'aria-label': 'Szukaj kont' });
  const chips = h('div', { class: 'chips' });
  const tbody = h('tbody');
  const thead = h('thead');
  const count = h('span', { class: 'muted small' });
  const draw = () => {
    const fn = FILTERS.find(([k]) => k === userFilter.f)[2];
    const q = userFilter.q.trim().toLowerCase();
    const list = users.filter(fn).filter((u) => !q || `${u.login} ${u.name} ${u.email}`.toLowerCase().includes(q))
      .sort((a, b) => { const x = SORTS[userFilter.sort](a), y = SORTS[userFilter.sort](b); return (x < y ? -1 : x > y ? 1 : 0) * userFilter.dir; });
    chips.replaceChildren(...FILTERS.map(([k, l, f]) => h('button', { class: `chip ${userFilter.f === k ? 'on' : ''}`, type: 'button', 'aria-pressed': String(userFilter.f === k), onclick: () => { userFilter.f = k; draw(); } }, l, h('span', { class: 'c' }, users.filter(f).length))));
    const th = (key, label, cls = '') => h('th', { class: cls, 'aria-sort': userFilter.sort === key ? (userFilter.dir > 0 ? 'ascending' : 'descending') : null },
      h('button', { type: 'button', class: userFilter.sort === key ? 'on' : '', onclick: () => { if (userFilter.sort === key) userFilter.dir *= -1; else { userFilter.sort = key; userFilter.dir = key === 'name' ? 1 : -1; } draw(); } }, label, userFilter.sort === key ? (userFilter.dir > 0 ? ' ↑' : ' ↓') : ''));
    thead.replaceChildren(h('tr', {}, th('name', 'Konto'), h('th', { class: 'hide-sm' }, 'E-mail'), th('seen', 'Ostatnio'), th('created', 'Założone', 'hide-sm'), th('projects', 'Zlecenia', 'n'), th('area', 'm²', 'n hide-sm'), th('size', 'Dane', 'n hide-sm'), th('sessions', 'Urządzenia', 'n hide-sm')));
    tbody.replaceChildren(...(list.length ? list.map((u) => h('tr', { class: `click ${u.blocked ? 'blocked' : ''}`, tabindex: 0, onclick: () => { location.hash = `#/konta/${u.id}`; }, onkeydown: (e) => { if (e.key === 'Enter') location.hash = `#/konta/${u.id}`; } },
      h('td', {}, h('b', {}, u.name || u.login), ' ', u.role === 'admin' ? h('span', { class: 'badge admin' }, 'admin') : null, ' ', u.blocked ? h('span', { class: 'badge bad' }, 'zablokowane') : null, ' ', u.self ? h('span', { class: 'badge' }, 'to Ty') : null, ' ', u.twofa ? h('span', { class: 'badge', title: 'Weryfikacja dwuetapowa włączona' }, '2FA') : null, h('span', { class: 'sub' }, u.login)),
      h('td', { class: 'hide-sm' }, u.email ? [u.email, h('span', { class: 'sub' }, u.emailVerified ? 'potwierdzony' : u.pending ? 'czeka – zlecenia tylko w telefonie' : 'niepotwierdzony')] : h('span', { class: 'muted' }, '–')),
      h('td', {}, ago(u.lastSeen)),
      h('td', { class: 'hide-sm' }, when(u.created, { time: false })),
      h('td', { class: 'n' }, nf(u.projects)), h('td', { class: 'n hide-sm' }, nf(u.area, 1)), h('td', { class: 'n hide-sm' }, bytes(u.size)), h('td', { class: 'n hide-sm' }, nf(u.sessions))))
      : [h('tr', {}, h('td', { colspan: 8, class: 'empty' }, 'Brak kont pasujących do filtra.'))]));
    count.textContent = `${plural(list.length, 'konto', 'konta', 'kont')}`;
  };
  search.addEventListener('input', () => { userFilter.q = search.value; draw(); });
  draw();
  const csv = () => {
    const rows = [['login', 'nazwa', 'rola', 'zablokowane', 'e-mail', 'e-mail potwierdzony', 'klucz odzyskiwania', '2FA', 'założone', 'ostatnio', 'zlecenia', 'pomieszczenia', 'm2', 'dane (B)', 'urządzenia'],
      ...users.map((u) => [u.login, u.name, u.role, u.blocked ? 'tak' : 'nie', u.email, u.emailVerified ? 'tak' : 'nie', u.recovery ? 'tak' : 'nie', u.twofa ? 'tak' : 'nie', u.created, u.lastSeen || '', u.projects, u.rooms, u.area, u.size, u.sessions])];
    // tekst zaczynający się od = + - @ (albo tab/CR) Excel/Calc wzięłyby za formułę – apostrof robi z niego zwykły tekst
    const cell = (c) => { const s = String(c ?? ''); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
    const text = '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
    const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })), download: `floorsio-konta-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a); a.click(); a.remove();
  };
  return [
    head('Konta', 'Kliknij konto, żeby zobaczyć urządzenia, historię i działania.', h('button', { class: 'btn', onclick: csv }, 'Pobierz CSV'), h('button', { class: 'btn primary', onclick: addUserDlg }, 'Dodaj konto')),
    h('div', { class: 'toolbar' }, search, count), h('div', { class: 'toolbar' }, chips),
    h('div', { class: 'table-wrap' }, h('table', {}, thead, tbody)),
  ];
}

function genPassword() {
  const a = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(14)), (b) => a[b % a.length]).join('');
}
function pwField() {
  const pw = input({ type: 'text', autocomplete: 'new-password', minlength: 8, spellcheck: 'false' });
  return { pw, el: h('div', { class: 'row' }, h('div', { style: 'flex:1' }, pw), h('button', { class: 'btn small', type: 'button', onclick: () => { pw.value = genPassword(); } }, 'Wygeneruj')) };
}
async function addUserDlg() {
  const login = input({ type: 'text', autocapitalize: 'none', spellcheck: 'false', placeholder: 'np. jan.kowalski' });
  const name = input({ type: 'text', placeholder: 'Imię i nazwisko lub firma' });
  const email = input({ type: 'email', placeholder: 'opcjonalnie' });
  const role = h('select', { class: 'input' }, h('option', { value: 'user' }, 'Użytkownik'), h('option', { value: 'admin' }, 'Administrator'));
  const { pw, el } = pwField(); pw.value = genPassword();
  const r = await dialog('Dodaj konto', h('div', { class: 'form' }, field('Login', login), field('Nazwa', name), field('E-mail', email), field('Rola', role), field('Hasło startowe', el, 'Przekaż je tej osobie – po zalogowaniu zmieni je w Ustawieniach. Wygodniej: wyślij zaproszenie.')), [
    { label: 'Anuluj', cls: 'quiet', value: false },
    { label: 'Dodaj konto', cls: 'primary', run: async () => {
      if (pw.value.length < 8) throw new Error('Hasło musi mieć co najmniej 8 znaków.');
      const { auth } = await deriveKeys(login.value, pw.value);
      const x = await api('/admin/users', { method: 'POST', body: { login: login.value, name: name.value, email: email.value || undefined, role: role.value, auth } });
      return { user: x.user, pw: pw.value };
    } }]);
  if (!r) return;
  await dialog('Konto założone', h('div', { class: 'form' }, h('p', {}, 'Przekaż tej osobie login i hasło:'),
    h('div', { class: 'callout info' }, h('div', {}, 'Login: ', h('b', { class: 'mono' }, r.user.login)), h('div', {}, 'Hasło: ', h('b', { class: 'mono' }, r.pw))),
    h('p', { class: 'small muted' }, 'Hasło nie jest nigdzie zapisane – zanotuj je teraz.')), [
    { label: 'Kopiuj', run: () => { copy(`Floorsio: ${location.origin}/app/\nLogin: ${r.user.login}\nHasło: ${r.pw}`); return false; } }, { label: 'Gotowe', cls: 'primary', value: true }]);
  location.hash = `#/konta/${r.user.id}`;
}

async function konto(id) {
  const { user: u, sessions, days, events } = await api(`/admin/users/${id}`);
  const patch = async (body, msg) => { await api(`/admin/users/${u.id}`, { method: 'PATCH', body }); toast(msg); reload(); };
  const name = input({ type: 'text', value: u.name });
  const email = input({ type: 'email', value: u.email, placeholder: 'brak' });
  const role = h('select', { class: 'input', disabled: u.self }, h('option', { value: 'user' }, 'Użytkownik'), h('option', { value: 'admin' }, 'Administrator'));
  role.value = u.role;
  const save = async () => {
    const body = {};
    if (name.value.trim() !== (u.name || '')) body.name = name.value;
    if (email.value.trim().toLowerCase() !== (u.email || '')) body.email = email.value;
    if (role.value !== u.role) {
      if (!(await confirmDlg(role.value === 'admin' ? 'Nadać uprawnienia administratora?' : 'Odebrać uprawnienia administratora?', role.value === 'admin' ? `${u.login} zobaczy ten panel: wszystkie konta, dziennik i ustawienia (bez danych klientów).` : `${u.login} straci dostęp do panelu.`))) return;
      body.role = role.value;
    }
    if (!Object.keys(body).length) return toast('Bez zmian');
    try { await patch(body, 'Zapisano'); } catch (e) { toast(e.message, true); }
  };
  const resetPw = async () => {
    const { pw, el } = pwField(); pw.value = genPassword();
    const ok = await dialog(`Nowe hasło dla ${u.login}`, h('div', { class: 'form' },
      h('div', { class: 'callout' }, 'Zaszyfrowanych danych na serwerze nie da się przenieść na nowe hasło (nikt nie zna starego). Zlecenia zostają w telefonie tej osoby i wyślą się ponownie po zalogowaniu nowym hasłem. Klucz odzyskiwania przestanie działać, a wszystkie urządzenia zostaną wylogowane.'),
      u.recovery ? h('div', { class: 'callout info' }, 'To konto ma klucz odzyskiwania – jeśli ta osoba go ma, niech użyje „Nie pamiętam hasła” w aplikacji. Wtedy nic nie przepada.') : null,
      field('Nowe hasło', el)), [
      { label: 'Anuluj', cls: 'quiet', value: false },
      { label: 'Ustaw hasło', cls: 'primary', run: async () => {
        if (pw.value.length < 8) throw new Error('Hasło musi mieć co najmniej 8 znaków.');
        const { auth } = await deriveKeys(u.login, pw.value);
        await api(`/admin/users/${u.id}/password`, { method: 'POST', body: { auth } });
        return pw.value;
      } }]);
    if (!ok) return;
    await dialog('Hasło ustawione', h('div', {}, h('p', {}, 'Przekaż nowe hasło:'), h('div', { class: 'callout info' }, h('b', { class: 'mono' }, ok))), [{ label: 'Kopiuj', run: () => { copy(ok); return false; } }, { label: 'Gotowe', cls: 'primary', value: true }]);
    reload();
  };
  const block = async () => {
    if (u.blocked) { try { await patch({ blocked: false }, 'Konto odblokowane'); } catch (e) { toast(e.message, true); } return; }
    if (!(await confirmDlg(`Zablokować ${u.login}?`, 'Ta osoba zostanie wylogowana ze wszystkich urządzeń i nie zaloguje się, dopóki nie odblokujesz konta. Dane zostają.', 'Zablokuj', 'danger'))) return;
    try { await patch({ blocked: true }, 'Konto zablokowane'); } catch (e) { toast(e.message, true); }
  };
  const del = async () => {
    const conf = input({ type: 'text', autocapitalize: 'none', spellcheck: 'false', placeholder: u.login });
    const ok = await dialog(`Usunąć konto ${u.login}?`, h('div', { class: 'form' },
      h('div', { class: 'callout bad' }, 'Konto i jego zaszyfrowane dane znikną z serwera od razu i bez możliwości przywrócenia. Kopia w telefonie tej osoby zostanie, dopóki się nie wyloguje.'),
      field(`Wpisz login „${u.login}”, żeby potwierdzić`, conf)), [
      { label: 'Anuluj', cls: 'quiet', value: false },
      { label: 'Usuń konto', cls: 'danger', run: async () => { if (conf.value.trim().toLowerCase() !== u.login) throw new Error('Login się nie zgadza.'); await api(`/admin/users/${u.id}`, { method: 'DELETE' }); return true; } }]);
    if (ok) { toast('Konto usunięte'); location.hash = '#/konta'; }
  };
  const kill = async (sid) => {
    try { const r = await api(`/admin/users/${u.id}/sessions${sid ? `/${sid}` : ''}`, { method: 'DELETE' }); toast(sid ? 'Urządzenie wylogowane' : `Wylogowano: ${plural(r.n, 'urządzenie', 'urządzenia', 'urządzeń')}`); reload(); } catch (e) { toast(e.message, true); }
  };
  const verify = async () => { try { await api(`/admin/users/${u.id}/verify`, { method: 'POST' }); toast('Wysłano link potwierdzający'); } catch (e) { toast(e.message, true); } };
  const activeDays = days.filter((d) => d.on).length;
  return [
    h('a', { class: 'back', href: '#/konta' }, '← Konta'),
    head(u.name || u.login, null),
    h('div', { class: 'row', style: 'margin:-14px 0 20px' }, h('span', { class: 'mono muted' }, u.login),
      u.role === 'admin' ? h('span', { class: 'badge admin' }, 'administrator') : h('span', { class: 'badge' }, 'użytkownik'),
      u.blocked ? h('span', { class: 'badge bad' }, 'zablokowane') : null, u.self ? h('span', { class: 'badge' }, 'to Ty') : null,
      u.plain ? h('span', { class: 'badge bad' }, 'dane niezaszyfrowane (stara wersja aplikacji)') : null),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', {}, 'Dane konta'),
        h('div', { class: 'form', style: 'margin-top:12px' },
          field('Nazwa', name),
          field('E-mail', email, u.email ? (u.emailVerified ? 'Potwierdzony.' : 'Niepotwierdzony.') : 'Opcjonalny – do potwierdzenia konta.'),
          u.email && !u.emailVerified ? h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: verify }, 'Wyślij link ponownie'), h('button', { class: 'btn small quiet', onclick: () => patch({ emailVerified: true }, 'Oznaczono jako potwierdzony').catch((e) => toast(e.message, true)) }, 'Oznacz jako potwierdzony')) : null,
          field('Rola', role, u.self ? 'Swojej roli nie zmienisz – poproś innego administratora.' : null),
          h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: save }, 'Zapisz zmiany')))),
      h('div', { class: 'card' }, h('h2', {}, 'Korzystanie'),
        h('dl', { class: 'kv' },
          h('dt', {}, 'Założone'), h('dd', {}, when(u.created)),
          h('dt', {}, 'Ostatnio'), h('dd', {}, `${ago(u.lastSeen)}${u.lastSeen ? ` (${when(u.lastSeen)})` : ''}`),
          h('dt', {}, 'Synchronizacja'), h('dd', {}, u.updated ? `${when(u.updated)}, wersja ${u.rev}` : 'jeszcze nie'),
          h('dt', {}, 'Zlecenia'), h('dd', {}, `${nf(u.projects)} · pomieszczeń ${nf(u.rooms)} · ${nf(u.area, 1)} m²`),
          h('dt', {}, 'Dane na serwerze'), h('dd', {}, `${bytes(u.size)} (zaszyfrowane)`),
          h('dt', {}, 'Klucz odzyskiwania'), h('dd', {}, u.recovery ? `jest${u.recoveryCreated ? ` (od ${when(u.recoveryCreated, { time: false })})` : ''}` : h('span', { class: 'badge warn' }, 'brak – po utracie hasła danych nie da się odzyskać')),
          h('dt', {}, 'Weryfikacja dwuetapowa'), h('dd', {}, u.twofa ? [`włączona · kody zapasowe: ${u.backupLeft ?? '?'}`, h('div', { class: 'small muted' }, 'Wyłączyć może tylko właściciel konta (hasło + kod albo klucz odzyskiwania) – administrator nie.')] : h('span', { class: 'muted' }, 'wyłączona'))),
        h('div', { style: 'margin-top:14px' }, h('b', {}, `Aktywność – ostatnie 30 dni: ${plural(activeDays, 'dzień', 'dni', 'dni')}`),
          h('div', { class: 'days', role: 'img', 'aria-label': `Aktywny przez ${activeDays} z 30 dni` }, days.map((d) => h('i', { class: d.on ? 'on' : '', title: `${when(`${d.d}T12:00`, { time: false })}${d.on ? ': aktywny' : ''}` })))))),
    h('div', { class: 'grid2', style: 'margin-top:16px' },
      h('div', { class: 'card' }, h('div', { class: 'row' }, h('h2', {}, `Zalogowane urządzenia (${sessions.length})`), h('span', { class: 'spacer' }),
        sessions.some((s) => !s.current) ? h('button', { class: 'btn small', onclick: () => kill() }, 'Wyloguj wszystkie') : null),
        sessions.length ? h('div', { style: 'margin-top:6px' }, sessions.map((s) => h('div', { class: 'sess' }, h('div', {}, h('b', {}, device(s.ua)), s.current ? h('span', { class: 'badge ok', style: 'margin-left:6px' }, 'ten panel') : null,
          h('div', { class: 'muted small' }, `ostatnio ${ago(s.seen)} · zalogowano ${when(s.created, { time: false })}`)),
          s.current ? null : h('button', { class: 'btn small quiet', onclick: () => kill(s.id) }, 'Wyloguj'))))
          : h('p', { class: 'muted' }, 'Nigdzie nie jest zalogowane.')),
      h('div', { class: 'card' }, h('h2', {}, 'Bezpieczeństwo'),
        h('div', { class: 'stack', style: 'margin-top:12px' },
          h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:200px' }, h('b', {}, 'Nowe hasło'), h('div', { class: 'muted small' }, 'Gdy ktoś zapomni hasła i nie ma klucza odzyskiwania.')), h('button', { class: 'btn', onclick: resetPw }, 'Ustaw nowe hasło')),
          u.self ? null : h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:200px' }, h('b', {}, u.blocked ? 'Konto zablokowane' : 'Blokada'), h('div', { class: 'muted small' }, u.blocked ? 'Ta osoba nie może się zalogować.' : 'Wylogowuje wszędzie i nie pozwala się zalogować. Dane zostają.')),
            h('button', { class: `btn ${u.blocked ? 'primary' : 'danger'}`, onclick: block }, u.blocked ? 'Odblokuj' : 'Zablokuj')),
          u.self ? null : h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:200px' }, h('b', {}, 'Usunięcie konta'), h('div', { class: 'muted small' }, 'Konto i zaszyfrowane dane znikają z serwera od razu.')), h('button', { class: 'btn danger', onclick: del }, 'Usuń konto'))))),
    h('div', { class: 'card', style: 'margin-top:16px' }, h('h2', {}, 'Historia konta'),
      events.length ? events.map((e) => evRow(e, { showUser: false })) : h('p', { class: 'muted' }, 'Brak zdarzeń (dziennik działa od wersji 2.16).')),
  ];
}

// ===================== ZAPROSZENIA =====================
async function zaproszenia() {
  const { invites } = await api('/admin/invites');
  counts.zaproszenia = invites.length ? { n: invites.length } : null; drawNav();
  const name = input({ type: 'text', placeholder: 'np. Marek Nowak' });
  const role = h('select', { class: 'input' }, h('option', { value: 'user' }, 'Użytkownik'), h('option', { value: 'admin' }, 'Administrator'));
  const days = h('select', { class: 'input' }, [1, 3, 7, 14, 30].map((d) => h('option', { value: d, selected: d === 7 }, plural(d, 'dzień', 'dni', 'dni'))));
  const out = h('div');
  const create = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/admin/invites', { method: 'POST', body: { name: name.value, role: role.value, days: +days.value } });
      const url = `${location.origin}/app/#zaproszenie=${r.token}`;
      const msg = `Zaproszenie do Floorsio${name.value ? ` dla ${name.value}` : ''}: ${url}\n(ważne do ${when(r.exp)})`;
      out.replaceChildren(h('div', { class: 'callout info', style: 'margin-top:14px' }, h('b', {}, 'Link gotowy – wyślij go tej osobie (SMS, WhatsApp, e-mail):'),
        h('div', { class: 'mono', style: 'margin:8px 0' }, url),
        h('div', { class: 'row' }, h('button', { class: 'btn small primary', type: 'button', onclick: () => copy(msg, 'Skopiowano link') }, 'Kopiuj link'),
          navigator.share ? h('button', { class: 'btn small', type: 'button', onclick: () => navigator.share({ text: msg }).catch(() => {}) }, 'Udostępnij') : null),
        h('div', { class: 'hint', style: 'margin-top:6px' }, 'Link działa raz. Nie zapisujemy go – po zamknięciu tej strony nie da się go pokazać ponownie.')));
      name.value = '';
      const { invites: fresh } = await api('/admin/invites'); list.replaceChildren(...rows(fresh));
      counts.zaproszenia = fresh.length ? { n: fresh.length } : null; drawNav();
    } catch (ex) { toast(ex.message, true); }
  };
  const rows = (arr) => (arr.length ? arr.sort((a, b) => (a.exp < b.exp ? -1 : 1)).map((i) => h('tr', {},
    h('td', {}, h('b', {}, i.name || 'bez nazwy'), i.role === 'admin' ? [' ', h('span', { class: 'badge admin' }, 'admin')] : null),
    h('td', { class: 'hide-sm' }, when(i.created), i.by ? h('span', { class: 'sub' }, `przez ${i.by}`) : null),
    h('td', {}, when(i.exp)),
    h('td', { class: 'n' }, h('button', { class: 'btn small danger', onclick: async () => { if (!(await confirmDlg('Anulować zaproszenie?', 'Link przestanie działać.', 'Anuluj zaproszenie', 'danger'))) return; try { await api(`/admin/invites/${i.id}`, { method: 'DELETE' }); toast('Zaproszenie anulowane'); reload(); } catch (e) { toast(e.message, true); } } }, 'Anuluj'))))
    : [h('tr', {}, h('td', { colspan: 4, class: 'empty' }, 'Brak oczekujących zaproszeń.'))]);
  const list = h('tbody', {}, rows(invites));
  return [
    head('Zaproszenia', 'Link, przez który nowa osoba sama zakłada konto – działa też, gdy rejestracja jest zamknięta.'),
    h('div', { class: 'card' }, h('h2', {}, 'Nowe zaproszenie'),
      h('form', { class: 'form', style: 'margin-top:12px', onsubmit: create }, h('div', { class: 'form-2' }, field('Dla kogo', name, 'Podpowie nazwę przy rejestracji.'), field('Ważne przez', days)), field('Rola', role),
        h('div', { class: 'row end' }, h('button', { class: 'btn primary', type: 'submit' }, 'Utwórz link'))), out),
    h('h2', { style: 'margin:26px 0 10px' }, 'Czekają na rejestrację'),
    h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Dla kogo'), h('th', { class: 'hide-sm' }, 'Utworzone'), h('th', {}, 'Ważne do'), h('th', { class: 'n' }, ''))), list)),
  ];
}

// ===================== POCZTA =====================
async function poczta() {
  const m = await api('/admin/mail');
  const to = input({ type: 'email', placeholder: 'np. Twój adres albo z mail-tester.com', autocapitalize: 'none' });
  const testRes = h('div');
  const test = async (e) => {
    e.preventDefault();
    const b = e.submitter || e.target.querySelector('button'); b.disabled = true; b.textContent = 'Wysyłam…'; testRes.replaceChildren();
    try { const x = await api('/admin/mail/test', { method: 'POST', body: { to: to.value || undefined } }); testRes.replaceChildren(h('div', { class: 'callout info', style: 'margin-top:12px' }, h('b', {}, `Serwer ${x.via} przyjął wiadomość.`), h('div', { class: 'small muted mono' }, x.resp), h('div', { class: 'small' }, 'Sprawdź skrzynkę – także folder Spam.'))); }
    catch (ex) { testRes.replaceChildren(h('div', { class: 'callout bad', style: 'margin-top:12px' }, h('b', {}, 'Nie wysłano.'), h('div', { class: 'small mono' }, ex.message))); }
    finally { b.disabled = false; b.textContent = 'Wyślij test'; }
  };
  // pośrednik wysyłki (Brevo) – Gmail nie przyjmuje poczty wysyłanej wprost z adresu serwera VPS
  const r = m.relay || {};
  const rHost = input({ value: r.host || 'smtp-relay.brevo.com', autocapitalize: 'none', spellcheck: 'false' });
  const rPort = h('select', { class: 'input' }, [587, 465, 2525].map((p) => h('option', { value: String(p), selected: (r.port || 587) === p }, String(p))));
  const rUser = input({ value: r.user || '', autocapitalize: 'none', spellcheck: 'false', placeholder: 'np. 9a1b2c001@smtp-brevo.com', autocomplete: 'off' });
  const rPass = input({ type: 'password', autocomplete: 'new-password', placeholder: r.hasPass ? 'zapisany – zostaw puste, żeby nie zmieniać' : 'klucz SMTP z Brevo' });
  const relayOn = !!(r.on && r.hasPass);
  const saveRelay = async (on) => {
    try {
      await api('/admin/mail/relay', { method: 'PUT', body: { host: rHost.value, port: +rPort.value, user: rUser.value, pass: rPass.value || undefined, on } });
      toast(on ? 'Pośrednik włączony – wyślij test na Gmaila' : 'Zapisano (pośrednik wyłączony)'); reload();
    } catch (e) { toast(e.message, true); }
  };
  return [
    head('Wysyłka e-maili', `Linki potwierdzające konto wysyłamy z adresu ${m.from}. Skrzynkę do czytania i odpowiadania znajdziesz w zakładce Skrzynka.`),
    h('div', { class: 'alerts' },
      h('div', { class: `alert ${m.enabled ? 'ok' : 'warn'}` }, h('span', { class: 'ico' }, m.enabled ? '✓' : '!'), h('div', {}, h('b', {}, m.enabled ? 'Wysyłanie e-maili włączone' : 'Wysyłanie e-maili wyłączone'), h('small', {}, 'Włączasz je w Ustawieniach.')), h('a', { class: 'btn small quiet', href: '#/ustawienia' }, 'Ustawienia')),
      relayOn
        ? h('div', { class: 'alert ok' }, h('span', { class: 'ico' }, '✓'), h('div', {}, h('b', {}, `Wysyłka przez pośrednika ${r.host}`),
          h('small', {}, 'Gdy pośrednik zawiedzie (np. dzienny limit), serwer spróbuje wysłać wprost.')))
        : h('div', { class: 'alert warn' }, h('span', { class: 'ico' }, '!'), h('div', {}, h('b', {}, `Wysyłka wprost z serwera (${m.domain})`),
          h('small', {}, 'Gmail odrzuca taką pocztę (550-5.7.1). Ustaw pośrednika poniżej.')))),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', {}, 'Pośrednik wysyłki (Brevo)'),
        h('p', { class: 'muted small' }, 'Gmail nie przyjmuje poczty wysyłanej wprost z adresu serwera VPS, mimo poprawnego rDNS i czystych list Spamhaus. Brevo (firma z UE) dostarcza ją za nas – za darmo do 300 e-maili dziennie.'),
        h('ol', { class: 'steps small' },
          h('li', {}, 'Załóż konto na ', h('a', { href: 'https://www.brevo.com/', target: '_blank', rel: 'noopener' }, 'brevo.com'), '.'),
          h('li', {}, `Senders, Domains & Dedicated IPs → Domains → dodaj ${m.domain} i wpisz w DNS (OVH) rekordy, które pokaże Brevo. Kliknij „Authenticate”.`),
          h('li', {}, 'SMTP & API → SMTP → „Generate a new SMTP key”. Login i klucz wpisz tutaj.'),
          h('li', {}, 'Zapisz z włączonym pośrednikiem, potem wyślij test na adres w Gmailu.')),
        h('form', { class: 'form', onsubmit: (e) => { e.preventDefault(); saveRelay(true); } },
          field('Serwer SMTP', rHost), field('Port', rPort), field('Login SMTP', rUser), field('Klucz SMTP', rPass),
          h('div', { class: 'row end' },
            relayOn ? h('button', { class: 'btn', type: 'button', onclick: () => saveRelay(false) }, 'Wyłącz pośrednika') : null,
            h('button', { class: 'btn primary', type: 'submit' }, relayOn ? 'Zapisz zmiany' : 'Zapisz i włącz')))),
      h('div', { class: 'card' }, h('h2', {}, 'Wyślij test'),
        h('p', { class: 'muted small' }, 'Puste pole = Twój adres z konta. Dla oceny SPF/DKIM wpisz adres z mail-tester.com.'),
        h('form', { class: 'form', onsubmit: test }, field('Do', to), h('div', { class: 'row end' }, h('button', { class: 'btn primary', type: 'submit' }, 'Wyślij test'))), testRes)),
    h('div', { class: 'card', style: 'margin-top:16px' }, h('h2', {}, 'Ostatnie wysyłki'), h('p', { class: 'muted small' }, 'Od ostatniego uruchomienia serwera. Bez adresów – tylko domena odbiorcy.'),
      m.log.length ? h('div', { class: 'table-wrap', style: 'margin-top:8px' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Kiedy'), h('th', {}, 'Rodzaj'), h('th', {}, 'Do'), h('th', {}, 'Wynik'))),
        h('tbody', {}, m.log.map((x) => h('tr', {}, h('td', {}, when(x.t)), h('td', {}, x.kind), h('td', {}, `*@${x.dom}`),
          h('td', {}, h('span', { class: `dot ${x.ok ? 'ok' : 'bad'}` }), x.ok ? 'wysłano' : 'nie wysłano', h('span', { class: 'sub mono' }, `${x.via}: ${x.resp}`)))))))
        : h('p', { class: 'muted' }, 'Jeszcze nic nie wysłano.')),
    h('div', { class: 'card', style: 'margin-top:16px' }, h('h2', {}, 'Rekordy DNS domeny'), h('p', { class: 'muted small' }, `Wpisz je w strefie DNS ${m.domain} (OVH → Domeny → Strefa DNS). SPF może być tylko jeden.`),
      m.dns.map((d) => h('div', { class: 'dns' }, h('div', {}, h('b', {}, d.type), ' ', h('span', { class: 'mono' }, d.name)), d.note ? h('div', { class: 'hint' }, d.note) : null,
        h('div', { class: 'val' }, h('code', { class: 'mono' }, d.value), h('button', { class: 'btn small', onclick: () => copy(d.value) }, 'Kopiuj'))))),
  ];
}

// ===================== USTAWIENIA =====================
async function ustawienia() {
  const s = await api('/admin/settings');
  // ostatnia wysyłka do Gmaila odrzucona (adres VPS bez pośrednika) – potwierdzanie e-mailem zablokowałoby rejestrację osobom z Gmailem
  const gmail = (await api('/admin/mail').catch(() => null))?.log?.find((x) => x.dom === 'gmail.com');
  const gmailFail = !!gmail && !gmail.ok;
  const put = async (body, msg) => { try { await api('/admin/settings', { method: 'PUT', body }); toast(msg); } catch (e) { toast(e.message, true); reload(); } };
  const sw = (title, desc, val, onChange) => { const cb = h('input', { type: 'checkbox', role: 'switch', checked: !!val, 'aria-label': title, onchange: () => onChange(cb.checked) }); return h('label', { class: 'switch' }, h('div', {}, h('b', {}, title), h('div', { class: 'muted small' }, desc)), cb); };
  const donate = input({ type: 'url', value: s.donateUrl || '', placeholder: 'https://suppi.pl/…' });
  const regMax = input({ type: 'number', min: '0', max: '10000', step: '1', inputmode: 'numeric', value: String(s.regDayMax ?? 50) });
  return [
    head('Ustawienia'),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', {}, 'Konta'),
        sw('Rejestracja otwarta', 'Każdy może sam założyć konto. Wyłączona: konta tylko z zaproszenia albo dodane przez Ciebie.', s.registrationOpen, (v) => put({ registrationOpen: v }, v ? 'Rejestracja otwarta' : 'Rejestracja zamknięta')),
        sw('Wysyłanie e-maili', 'E-mail powitalny z linkiem potwierdzającym po rejestracji i zmianie adresu. Wysyła je nasz serwer – wyniki w zakładce Wysyłka e-maili.', s.mailEnabled, (v) => put({ mailEnabled: v }, v ? 'E-maile włączone' : 'E-maile wyłączone')),
        sw('Potwierdzenie rejestracji e-mailem', 'Chroni przed kontami zakładanymi przez boty. Nowe konto wymaga adresu e-mail. Dopóki ktoś nie kliknie linku, jego zlecenia zostają tylko w telefonie. Niepotwierdzone konto znika po 3 dniach. Nie dotyczy kont z zaproszenia. Działa tylko przy włączonym wysyłaniu e-maili.', s.requireEmail, (v) => put({ requireEmail: v }, v ? 'Rejestracja wymaga potwierdzenia e-mailem' : 'Rejestracja bez potwierdzenia')),
        h('form', { class: 'form', onsubmit: (e) => { e.preventDefault(); const n = Number(regMax.value); put({ regDayMax: n }, n ? `Limit: ${n} nowych kont na dobę` : 'Limit nowych kont wyłączony'); } },
          field('Najwięcej nowych kont na dobę', regMax),
          h('div', { class: 'muted small' }, 'Ochrona przed botami zakładającymi konta z wielu adresów. Po przekroczeniu kolejne osoby zobaczą prośbę, by spróbować jutro. Nie dotyczy kont z zaproszenia ani dodanych przez Ciebie. 0 = bez limitu.'),
          h('div', { class: 'row end' }, h('button', { class: 'btn', type: 'submit' }, 'Zapisz limit'))),
        gmailFail ? h('div', { class: 'alert warn' }, h('span', { class: 'ico' }, '!'), h('div', {}, h('b', {}, 'Gmail odrzuca teraz nasze e-maile'), h('small', {}, 'Przy włączonym potwierdzaniu osoby z adresem Gmail nie dostaną linku i nie założą konta. Najpierw ustaw pośrednika wysyłki (Brevo) w zakładce Wysyłka e-maili i wyślij test na Gmaila.'))) : null),
      h('div', { class: 'card' }, h('h2', {}, 'Wsparcie projektu'),
        h('p', { class: 'muted small' }, 'Link pokazuje się na stronie głównej („♥ Wspomóż”) i w aplikacji. Puste pole – przycisk znika. W wersji ze Sklepu Play przycisku nie ma (zasady Google).'),
        h('form', { class: 'form', onsubmit: (e) => { e.preventDefault(); put({ donateUrl: donate.value.trim() }, donate.value.trim() ? 'Link zapisany' : 'Link usunięty'); } },
          field('Link', donate), h('div', { class: 'row end' }, s.donateUrl ? h('a', { class: 'btn quiet', href: s.donateUrl, target: '_blank', rel: 'noopener' }, 'Otwórz') : null, h('button', { class: 'btn primary', type: 'submit' }, 'Zapisz'))))),
  ];
}

// ===================== DZIENNIK =====================
const evFilter = { type: '', q: '' };
async function dziennik() {
  const TYPES = [['', 'Wszystko'], ['security', 'Bezpieczeństwo'], ['admin', 'Działania administratorów'], ['login', 'Logowania'], ['login_fail', 'Nieudane logowania'], ['register', 'Nowe konta'], ['mail_fail', 'Błędy poczty']];
  const sel = h('select', { class: 'input', style: 'width:auto', 'aria-label': 'Rodzaj zdarzeń' }, TYPES.map(([v, l]) => h('option', { value: v }, l)));
  sel.value = evFilter.type;
  const q = input({ type: 'search', placeholder: 'Szukaj: login, IP, opis', value: evFilter.q, 'aria-label': 'Szukaj w dzienniku' });
  const box = h('div');
  const more = h('button', { class: 'btn', hidden: true }, 'Wczytaj starsze');
  const info = h('span', { class: 'muted small' });
  let last = null;
  const load = async (append = false) => {
    const p = new URLSearchParams({ limit: 100 });
    if (evFilter.type) p.set('type', evFilter.type); if (evFilter.q) p.set('q', evFilter.q); if (append && last) p.set('before', last);
    const r = await api(`/admin/events?${p}`);
    if (!append) box.replaceChildren();
    box.append(...r.events.map((e) => evRow(e)));
    if (!append && !r.events.length) box.append(h('p', { class: 'muted' }, 'Brak zdarzeń.'));
    last = r.events.at(-1)?.t || last;
    more.hidden = r.events.length < 100;
    info.textContent = `W dzienniku: ${plural(r.total, 'zdarzenie', 'zdarzenia', 'zdarzeń')} (najstarsze są usuwane po 3000).`;
  };
  let t = null;
  sel.addEventListener('change', () => { evFilter.type = sel.value; load().catch((e) => toast(e.message, true)); });
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { evFilter.q = q.value.trim(); load().catch((e) => toast(e.message, true)); }, 300); });
  more.addEventListener('click', () => load(true).catch((e) => toast(e.message, true)));
  await load();
  return [
    head('Dziennik', 'Logowania, zmiany kont i działania administratorów. Bez haseł i danych klientów; adres IP bez ostatniej części.'),
    h('div', { class: 'toolbar' }, sel, q, info),
    h('div', { class: 'card' }, box, h('div', { class: 'row', style: 'margin-top:10px' }, more)),
  ];
}

// ===================== SKRZYNKA (mini-klient poczty) =====================
const mbx = { folder: 'INBOX', page: 1, q: '', open: null, folders: [], cfg: null };
const ROLE_LABEL = { inbox: 'Odebrane', sent: 'Wysłane', drafts: 'Szkice', archive: 'Archiwum', junk: 'Spam', trash: 'Kosz' };
const fname = (f) => ROLE_LABEL[f.role] || f.name;
const addrTxt = (a) => (a ? (a.name ? `${a.name} <${a.email}>` : a.email) : '');
const addrShort = (a) => (a ? a.name || a.email : '(brak nadawcy)');
let lastNotify = 0;
async function refreshNotify(force = false) {
  if (!sess || (!force && Date.now() - lastNotify < 30e3)) return;
  lastNotify = Date.now();
  try {
    const n = await api(`/admin/notify${force ? '?fresh=1' : ''}`);
    counts.skrzynka = n.mail ? { n: n.mail } : null;
    counts.zgloszenia = n.feedback ? { n: n.feedback } : null;
    counts.bledy = n.errors ? { n: n.errors, bad: true } : null;
    drawNav();
  } catch { /* licznik nie jest ważny */ }
}
const fileToB64 = (f) => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = () => bad(new Error('Nie udało się wczytać pliku.')); r.readAsDataURL(f); });

/** Okno pisania: nowa wiadomość, odpowiedź, przekazanie. */
function compose({ to = '', cc = '', subject = '', text = '', reply = null, forward = null, fwdAtts = [] } = {}) {
  const sig = mbx.cfg?.signature ? `\n\n-- \n${mbx.cfg.signature}` : '';
  const toI = input({ type: 'text', value: to, autocapitalize: 'none', spellcheck: 'false', placeholder: 'adres@przyklad.pl, kolejny@…' });
  const ccI = input({ type: 'text', value: cc, autocapitalize: 'none', spellcheck: 'false' });
  const bccI = input({ type: 'text', autocapitalize: 'none', spellcheck: 'false' });
  const ccRow = h('div', { class: 'form-2', hidden: !cc }, field('DW (kopia)', ccI), field('UDW (ukryta kopia)', bccI));
  const subjI = input({ type: 'text', value: subject });
  const body = h('textarea', { class: 'input', rows: 13, value: text ? `${sig}${text}` : sig });
  const files = [];
  const fwdSel = new Set(fwdAtts.map((a) => a.id));
  const attList = h('div', { class: 'att-list' });
  const drawAtts = () => attList.replaceChildren(
    ...fwdAtts.map((a) => h('label', { class: 'att' }, h('input', { type: 'checkbox', checked: fwdSel.has(a.id), onchange: (e) => { if (e.target.checked) fwdSel.add(a.id); else fwdSel.delete(a.id); } }), `📎 ${a.name}`, h('span', { class: 'muted' }, bytes(a.size)))),
    ...files.map((f, i) => h('span', { class: 'att' }, `📎 ${f.name}`, h('span', { class: 'muted' }, bytes(f.size)), h('button', { type: 'button', class: 'x', 'aria-label': `Usuń ${f.name}`, onclick: () => { files.splice(i, 1); drawAtts(); } }, '×'))));
  const pick = h('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => { files.push(...e.target.files); e.target.value = ''; drawAtts(); } });
  drawAtts();
  const form = h('div', { class: 'form' },
    h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:220px' }, field('Do', toI)), h('button', { type: 'button', class: 'btn small quiet', style: 'align-self:flex-end', onclick: (e) => { ccRow.hidden = false; e.currentTarget.remove(); } }, 'DW / UDW')),
    ccRow, field('Temat', subjI), body,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn small', onclick: () => pick.click() }, '📎 Dodaj załącznik'), h('span', { class: 'hint' }, 'Razem do 20 MB'), pick), attList,
    h('p', { class: 'hint', style: 'margin:0' }, `Nadawca: ${addrTxt({ name: mbx.cfg?.name, email: mbx.cfg?.email })}`));
  const p = dialog(reply ? 'Odpowiedź' : forward ? 'Przekaż dalej' : 'Nowa wiadomość', form, [
    { label: 'Anuluj', cls: 'quiet', value: false },
    { label: 'Wyślij', cls: 'primary', run: async () => {
      if (!toI.value.trim() && !ccI.value.trim() && !bccI.value.trim()) { toast('Podaj adresata.', true); return false; }
      const total = files.reduce((a, f) => a + f.size, 0);
      if (total > 20 * 1048576) { toast('Załączniki razem mogą mieć najwyżej 20 MB.', true); return false; }
      const attachments = [];
      for (const f of files) attachments.push({ name: f.name, type: f.type || 'application/octet-stream', data: await fileToB64(f) });
      const r = await api('/admin/inbox/send', { method: 'POST', body: { to: toI.value, cc: ccI.value, bcc: bccI.value, subject: subjI.value, text: body.value, attachments, reply, forward: forward ? { ...forward, atts: [...fwdSel] } : null } });
      if (r.failed?.length) toast(`Wysłano, ale nie do: ${r.failed.join('; ')}`, true);
      else toast(r.saved ? 'Wysłano' : 'Wysłano (nie udało się zapisać kopii w Wysłanych)');
      return true;
    } },
  ]);
  document.querySelector('dialog:last-of-type')?.classList.add('wide');
  setTimeout(() => (to ? body : toI).focus(), 50);
  if (to) setTimeout(() => body.setSelectionRange(0, 0), 60);
  return p;
}
const reSubj = (s, pre) => (new RegExp(`^${pre}:`, 'i').test(s || '') ? s : `${pre}: ${s || ''}`);
/** Zgłoszenie z dymka „Zgłoś uwagę” przekazane do skrzynki – w odpowiedzi cytujemy tylko to, co napisał klient. */
const isFeedbackMsg = (m) => /^Floorsio – zgłoszenie:/.test(m.subject || '') && /\n—\nOd: /.test(m.text || '');
const longDate = (d) => new Date(d).toLocaleString('pl-PL', { dateStyle: 'long', timeStyle: 'short' });
/** Cytat pod odpowiedzią – jeden wzór dla zgłoszeń i dla zwykłych pytań. */
function quoteBlock(m) {
  let t = String(m.text || '').replace(/\r/g, '');
  if (isFeedbackMsg(m)) t = t.slice(0, t.lastIndexOf('\n—\nOd: '));
  const q = t.trim().split('\n').map((l) => `> ${l}`).join('\n');
  return `\n\n${m.date ? `Twoja wiadomość z ${longDate(m.date)}:` : 'Twoja wiadomość:'}\n${q}`;
}
const replySubj = (m) => (isFeedbackMsg(m) ? 'Re: Twoje zgłoszenie w Floorsio' : reSubj(m.subject, 'Re'));

/** Stan rekordu MX: czy poczta domeny trafia na ten serwer, a jeśli nie – co zmienić w strefie DNS. */
function mxCard(L) {
  return h('div', { class: 'card' }, h('h2', {}, 'Rekord MX domeny'),
    L.ok
      ? h('div', { class: 'alert ok', style: 'margin-top:8px' }, h('span', { class: 'ico' }, '✓'), h('div', {}, h('b', {}, `Poczta dla ${L.email.split('@')[1]} trafia na ten serwer`), h('small', {}, `MX: ${L.mx.join(', ')}`)))
      : h('div', { class: 'stack' },
        h('div', { class: 'alert warn', style: 'margin-top:8px' }, h('span', { class: 'ico' }, '!'), h('div', {}, h('b', {}, 'Poczta jeszcze nie przychodzi na ten serwer'), h('small', {}, L.mx.length ? `Teraz MX wskazuje: ${L.mx.join(', ')}` : 'Domena nie ma rekordu MX.'))),
        h('p', { class: 'small', style: 'margin:0' }, 'W strefie DNS domeny (OVH → Domeny → ', h('b', {}, L.email.split('@')[1]), ' → Strefa DNS) zrób jedną zmianę: usuń rekordy MX ', h('b', {}, 'mx1/mx2/mx3.mail.ovh.net'), ' i dodaj te poniżej. Zmiana działa po kilku minutach do kilku godzin.'),
        L.dns.map((d) => h('div', { class: 'dns' }, h('div', {}, h('b', {}, d.type), ' ', h('span', { class: 'mono' }, d.name)), d.note ? h('div', { class: 'hint' }, d.note) : null,
          h('div', { class: 'val' }, h('code', { class: 'mono' }, d.value), h('button', { class: 'btn small', type: 'button', onclick: () => copy(d.value) }, 'Kopiuj'))))));
}
function phoneCard(L) {
  const row = (k, v) => [h('dt', {}, k), h('dd', {}, v)];
  return h('div', { class: 'card' }, h('h2', {}, 'Poczta w telefonie'),
    h('p', { class: 'muted small' }, 'W Gmailu, Outlooku albo w aplikacji Poczta dodaj konto „Inne (IMAP)”:'),
    h('dl', { class: 'kv' }, ...row('Adres i login', L.email), ...row('Odbieranie (IMAP)', `${L.host}, port ${L.imapPort}, SSL/TLS`), ...row('Wysyłanie (SMTP)', `${L.host}, port ${L.smtpPort}, SSL/TLS, z logowaniem`), ...row('Hasło', 'to samo, co ustawione tutaj')));
}
const genPass = () => { const A = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; const r = crypto.getRandomValues(new Uint8Array(20)); return Array.from(r, (b) => A[b % A.length]).join('').replace(/(.{5})(?!$)/g, '$1-'); };
/** Skrzynka contact@ na tym serwerze (Postfix + Dovecot): hasło ustawiane z panelu. */
function localSetup(info, inDialog = false) {
  const L = info.local, c = info.config || {};
  const isSet = !!c.local;
  const pass = input({ type: 'password', autocomplete: 'new-password', spellcheck: 'false', placeholder: isSet ? 'bez zmian' : 'co najmniej 12 znaków' });
  const show = h('button', { class: 'btn small quiet', type: 'button', onclick: () => { pass.type = pass.type === 'password' ? 'text' : 'password'; show.textContent = pass.type === 'password' ? 'Pokaż' : 'Ukryj'; } }, 'Pokaż');
  const gen = h('button', { class: 'btn small', type: 'button', onclick: () => { pass.value = genPass(); pass.type = 'text'; show.textContent = 'Ukryj'; } }, 'Wygeneruj');
  const cp = h('button', { class: 'btn small quiet', type: 'button', onclick: () => pass.value && copy(pass.value) }, 'Kopiuj');
  const name = input({ type: 'text', value: c.name ?? 'Floorsio' });
  const sig = h('textarea', { class: 'input', rows: 3, value: c.signature ?? 'Floorsio – aplikacja dla montażystów podłóg i drzwi\nhttps://floorsio.pl' });
  const err = h('div', { class: 'err', role: 'alert' });
  const save = async () => {
    err.textContent = '';
    if (!isSet && pass.value.length < 12) { err.textContent = 'Hasło: co najmniej 12 znaków.'; pass.focus(); return false; }
    try {
      const r = await api('/admin/inbox/local', { method: 'PUT', body: { pass: pass.value || undefined, name: name.value, signature: sig.value } });
      mbx.cfg = r.config; toast(isSet ? 'Zapisano' : 'Skrzynka utworzona'); lastNotify = 0; return true;
    } catch (e) { err.textContent = e.message; return false; }
  };
  const fields = h('div', { class: 'form' },
    field('Adres', h('div', { class: 'input', style: 'opacity:.8' }, L.email)),
    h('label', { class: 'f' }, isSet ? 'Nowe hasło (puste = bez zmian)' : 'Hasło skrzynki', pass, h('div', { class: 'row', style: 'gap:6px' }, gen, show, cp),
      h('span', { class: 'hint' }, 'Zapisz je w menedżerze haseł – przyda się w telefonie. Zostaje tylko na Twoim serwerze.')),
    h('div', { class: 'form-2' }, field('Nazwa nadawcy', name), h('span')),
    field('Podpis pod wiadomościami', sig), err);
  if (inDialog) {
    const p = dialog('Ustawienia skrzynki', h('div', { class: 'stack' }, fields, mxCard(L), phoneCard(L)), [
      { label: 'Anuluj', cls: 'quiet', value: false }, { label: 'Zapisz', cls: 'primary', run: save }]).then((v) => { if (v) reload(); });
    document.querySelector('dialog:last-of-type')?.classList.add('wide');
    return p;
  }
  const btn = h('button', { class: 'btn primary', type: 'button', onclick: async () => { btn.disabled = true; btn.textContent = 'Tworzę…'; if (await save()) reload(); else { btn.disabled = false; btn.textContent = 'Utwórz skrzynkę'; } } }, 'Utwórz skrzynkę');
  return [
    head('Skrzynka', 'Poczta kontaktowa na Twoim serwerze: czytanie, odpowiadanie, wysyłanie – w panelu i w telefonie.'),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', {}, `Skrzynka ${L.email}`), fields, h('div', { class: 'row end', style: 'margin-top:14px' }, btn)),
      h('div', { class: 'stack' }, mxCard(L), phoneCard(L))),
  ];
}

/** Ustawienie skrzynki: adres, hasło, serwer IMAP (domyślnie OVH). OVH tylko odbiera – wysyła zawsze nasz serwer. */
function mboxSetup(info, inDialog = false) {
  if (info.local) return localSetup(info, inDialog);
  const c = info.config || {};
  const email = input({ type: 'email', value: c.email || info.contact || 'contact@floorsio.pl', autocapitalize: 'none' });
  const pass = input({ type: 'password', autocomplete: 'new-password', placeholder: c.hasPass ? 'bez zmian (zapisane)' : 'hasło skrzynki' });
  const name = input({ type: 'text', value: c.name ?? 'Floorsio' });
  const sig = h('textarea', { class: 'input', rows: 3, value: c.signature || 'Floorsio – aplikacja dla montażystów podłóg i drzwi\nhttps://floorsio.pl' });
  const imapHost = input({ type: 'text', value: c.imapHost || 'ssl0.ovh.net' }), imapPort = input({ type: 'number', value: c.imapPort || 993 });
  const err = h('div', { class: 'err', role: 'alert' });
  const save = async () => {
    err.textContent = '';
    try {
      const r = await api('/admin/inbox/config', { method: 'PUT', body: { email: email.value, pass: pass.value || undefined, name: name.value, signature: sig.value,
        imapHost: imapHost.value, imapPort: +imapPort.value } });
      mbx.cfg = r.config; toast('Połączono ze skrzynką'); lastNotify = 0; return true;
    } catch (e) { err.textContent = e.message; return false; }
  };
  const fields = h('div', { class: 'form' },
    h('div', { class: 'form-2' }, field('Adres skrzynki', email), field('Hasło skrzynki', pass, 'Zostaje tylko na serwerze.')),
    h('div', { class: 'form-2' }, field('Nazwa nadawcy', name), h('span')),
    field('Podpis pod wiadomościami', sig),
    h('p', { class: 'hint', style: 'margin:0' }, 'OVH służy tylko do odbierania poczty. Odpowiedzi i nowe wiadomości wysyła nasz serwer (z podpisem DKIM), a kopia trafia do folderu Wysłane w skrzynce.'),
    h('details', { class: 'more' }, h('summary', {}, 'Serwer odbierania (OVH: ssl0.ovh.net, port 993)'),
      h('div', { class: 'form', style: 'margin-top:10px' }, h('div', { class: 'form-2' }, field('IMAP – odbieranie', imapHost), field('Port IMAP (SSL)', imapPort)))),
    err);
  if (inDialog) return dialog('Ustawienia skrzynki', fields, [
    ...(c.email ? [{ label: 'Odłącz', cls: 'danger', run: async () => { if (!(await confirmDlg('Odłączyć skrzynkę?', 'Hasło zostanie usunięte z serwera. Poczta w OVH zostaje bez zmian.', 'Odłącz', 'danger'))) return false; await api('/admin/inbox/config', { method: 'DELETE' }); mbx.cfg = null; toast('Skrzynka odłączona'); return true; } }] : []),
    { label: 'Anuluj', cls: 'quiet', value: false }, { label: 'Zapisz', cls: 'primary', run: save }]).then((v) => { if (v) reload(); });
  const btn = h('button', { class: 'btn primary', type: 'button', onclick: async () => { btn.disabled = true; btn.textContent = 'Łączę…'; if (await save()) reload(); else { btn.disabled = false; btn.textContent = 'Połącz skrzynkę'; } } }, 'Połącz skrzynkę');
  return [
    head('Skrzynka', 'Poczta kontaktowa w panelu: czytanie, odpowiadanie, wysyłanie.'),
    h('div', { class: 'grid2' },
      h('div', { class: 'card' }, h('h2', {}, '1. Załóż skrzynkę w OVH'),
        h('ol', { class: 'steps' },
          h('li', {}, 'Zaloguj się na ', h('a', { href: 'https://www.ovh.com/manager/', target: '_blank', rel: 'noopener' }, 'ovh.com/manager'), '.'),
          h('li', {}, 'Web Cloud → E-maile → ', h('b', {}, 'floorsio.pl'), ' → Konta e-mail → ', h('b', {}, 'Utwórz konto e-mail'), '.'),
          h('li', {}, 'Nazwa konta: ', h('b', {}, 'contact'), ', ustaw hasło i zapisz.'),
          h('li', {}, 'Po kilku minutach wpisz tu ten adres i hasło.')),
        h('p', { class: 'hint' }, 'Rekordy MX domeny już wskazują na OVH, więc poczta na contact@floorsio.pl zacznie przychodzić od razu.')),
      h('div', { class: 'card' }, h('h2', {}, '2. Połącz z panelem'), fields, h('div', { class: 'row end', style: 'margin-top:14px' }, btn))),
  ];
}

async function skrzynka() {
  const info = await api('/admin/inbox');
  mbx.cfg = info.config;
  if (!info.config) return mboxSetup(info);
  const wrap = h('div', { class: 'mail' });
  const foldersEl = h('nav', { class: 'm-folders', 'aria-label': 'Foldery' });
  const listEl = h('div', { class: 'm-list' });
  const readEl = h('div', { class: 'm-read' }, h('div', { class: 'm-empty' }, 'Wybierz wiadomość z listy.'));
  const q = input({ type: 'search', placeholder: 'Szukaj w folderze', value: mbx.q, 'aria-label': 'Szukaj w poczcie' });
  const pager = h('div', { class: 'm-pager' });
  wrap.append(foldersEl, h('div', { class: 'm-col' }, h('div', { class: 'm-search' }, q), listEl, pager), readEl);
  const cur = () => mbx.folders.find((f) => f.path === mbx.folder) || { role: 'inbox', path: 'INBOX', name: 'INBOX' };

  const drawFolders = () => foldersEl.replaceChildren(...mbx.folders.map((f) => h('button', { type: 'button', class: f.path === mbx.folder ? 'on' : '', onclick: () => { mbx.folder = f.path; mbx.page = 1; mbx.q = ''; q.value = ''; mbx.open = null; wrap.classList.remove('reading'); drawFolders(); loadList(); } },
    h('span', {}, fname(f)), f.unseen ? h('span', { class: 'cnt' }, f.unseen) : null)));
  const loadFolders = async () => { mbx.folders = (await api('/admin/inbox/folders')).folders; if (!mbx.folders.some((f) => f.path === mbx.folder)) mbx.folder = 'INBOX'; drawFolders(); };

  const loadList = async () => {
    listEl.replaceChildren(h('p', { class: 'muted m-pad' }, 'Wczytywanie…'));
    try {
      const p = new URLSearchParams({ folder: mbx.folder, page: mbx.page }); if (mbx.q) p.set('q', mbx.q);
      const r = await api(`/admin/inbox/list?${p}`);
      const sentLike = ['sent', 'drafts'].includes(cur().role);
      listEl.replaceChildren(...(r.messages.length ? r.messages.map((m) => h('button', { type: 'button', class: `m-row${m.seen ? '' : ' unseen'}${mbx.open === m.uid ? ' on' : ''}`, 'data-uid': m.uid, onclick: () => openMsg(m.uid) },
        h('span', { class: 'who' }, sentLike ? `Do: ${m.to.map(addrShort).join(', ') || '–'}` : addrShort(m.from)), h('time', {}, when(m.date)),
        h('span', { class: 'subj' }, m.flagged ? h('span', { class: 'star', 'aria-label': 'oznaczona' }, '★ ') : null, m.answered ? h('span', { class: 'muted', title: 'odpowiedziano' }, '↩ ') : null, m.subject || '(bez tematu)', m.attach ? h('span', { class: 'clip', 'aria-label': 'załącznik' }, ' 📎') : null)))
        : [h('p', { class: 'muted m-pad' }, mbx.q ? 'Nic nie znaleziono.' : 'Pusto.')]));
      pager.replaceChildren(...[h('span', { class: 'muted small' }, `${plural(r.total, 'wiadomość', 'wiadomości', 'wiadomości')}`), h('span', { class: 'spacer' }),
        r.pages > 1 ? h('button', { class: 'btn small', disabled: mbx.page <= 1, onclick: () => { mbx.page--; loadList(); } }, '‹ Nowsze') : null,
        r.pages > 1 ? h('span', { class: 'small' }, `${r.page} / ${r.pages}`) : null,
        r.pages > 1 ? h('button', { class: 'btn small', disabled: mbx.page >= r.pages, onclick: () => { mbx.page++; loadList(); } }, 'Starsze ›') : null].filter(Boolean)); // puste miejsca (null) wypisałyby się jako tekst
    } catch (e) { listEl.replaceChildren(h('div', { class: 'callout bad m-pad' }, e.message)); }
  };

  const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg); } catch (e) { toast(e.message, true); } };
  async function openMsg(uid) {
    mbx.open = uid; wrap.classList.add('reading');
    listEl.querySelectorAll('.m-row').forEach((b) => b.classList.toggle('on', +b.dataset.uid === uid));
    readEl.replaceChildren(h('p', { class: 'muted m-pad' }, 'Otwieram…'));
    let m;
    try { m = await api(`/admin/inbox/msg?${new URLSearchParams({ folder: mbx.folder, uid })}`); } catch (e) { readEl.replaceChildren(h('div', { class: 'callout bad m-pad' }, e.message)); return; }
    const row = listEl.querySelector(`.m-row[data-uid="${uid}"]`); if (row) row.classList.remove('unseen');
    const role = cur().role, self = mbx.cfg.email.toLowerCase();
    const replyTo = (m.replyTo && m.replyTo[0]) || m.from;
    const back = h('button', { class: 'btn small quiet m-back', onclick: () => { wrap.classList.remove('reading'); mbx.open = null; } }, '← Lista');
    const B = (label, fn, cls = '') => h('button', { class: `btn small ${cls}`, type: 'button', onclick: fn }, label);
    const move = (to, msg) => act(async () => { await api('/admin/inbox/move', { method: 'POST', body: { folder: mbx.folder, uid, to } }); mbx.open = null; wrap.classList.remove('reading'); readEl.replaceChildren(h('div', { class: 'm-empty' }, msg)); await Promise.all([loadList(), loadFolders()]); }, msg);
    const actions = h('div', { class: 'row m-actions' }, back,
      B('↩ Odpowiedz', () => compose({ to: addrTxt(replyTo), subject: replySubj(m), text: quoteBlock(m), reply: { folder: mbx.folder, uid } }).then((v) => v && loadList()), 'primary'),
      B('Odpowiedz wszystkim', () => {
        const all = [...m.to, ...m.cc].filter((a) => a.email !== self && a.email !== replyTo?.email);
        compose({ to: addrTxt(replyTo), cc: all.map(addrTxt).join(', '), subject: replySubj(m), text: quoteBlock(m), reply: { folder: mbx.folder, uid } }).then((v) => v && loadList());
      }),
      B('Przekaż', () => compose({ subject: reSubj(m.subject, 'Fwd'), text: `\n\n---------- Przekazana wiadomość ----------\nOd: ${addrTxt(m.from)}\nData: ${m.date ? new Date(m.date).toLocaleString('pl-PL') : ''}\nTemat: ${m.subject}\nDo: ${m.to.map(addrTxt).join(', ')}\n\n${m.text}`, forward: { folder: mbx.folder, uid }, fwdAtts: m.atts })),
      h('span', { class: 'spacer' }),
      B('Nieprzeczytana', () => act(async () => { await api('/admin/inbox/flag', { method: 'POST', body: { folder: mbx.folder, uid, seen: false } }); await Promise.all([loadList(), loadFolders()]); lastNotify = 0; refreshNotify(); }, 'Oznaczono jako nieprzeczytaną'), 'quiet'),
      B(m.flagged ? '★ Odznacz' : '☆ Oznacz', () => act(async () => { await api('/admin/inbox/flag', { method: 'POST', body: { folder: mbx.folder, uid, flagged: !m.flagged } }); m.flagged = !m.flagged; await loadList(); openMsg(uid); }), 'quiet'),
      role !== 'junk' && mbx.folders.some((f) => f.role === 'junk') ? B('Spam', () => move('junk', 'Przeniesiono do spamu'), 'quiet') : null,
      role === 'junk' || role === 'trash' ? B('Do odebranych', () => move('inbox', 'Przeniesiono do odebranych'), 'quiet') : null,
      role !== 'archive' && role !== 'trash' ? B('Archiwizuj', () => move('archive', 'Zarchiwizowano'), 'quiet') : null,
      role === 'trash' ? B('Usuń na zawsze', async () => { if (await confirmDlg('Usunąć na zawsze?', 'Tej wiadomości nie da się przywrócić.', 'Usuń', 'danger')) move('delete', 'Usunięto'); }, 'danger') : B('Usuń', () => move('trash', 'Przeniesiono do kosza'), 'danger'));
    const people = (label, list) => (list.length ? h('div', { class: 'small' }, h('span', { class: 'muted' }, `${label}: `), list.map(addrTxt).join(', ')) : null);
    let bodyEl;
    const textEl = h('div', { class: 'm-text' }, m.text || '(pusta wiadomość)');
    if (m.html) {
      // treść HTML w piaskownicy: bez skryptów, bez formularzy, bez dostępu do panelu; obrazki z internetu blokuje CSP strony
      const doc = `<!DOCTYPE html><meta charset="utf-8"><base target="_blank"><meta name="referrer" content="no-referrer"><style>body{font:15px/1.5 system-ui,sans-serif;color:#222;background:#fff;margin:14px;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style>${m.html}`;
      const fr = h('iframe', { class: 'm-html', sandbox: 'allow-popups allow-popups-to-escape-sandbox', title: 'Treść wiadomości', referrerpolicy: 'no-referrer' });
      fr.srcdoc = doc;
      let asText = false;
      const sw = h('button', { class: 'btn small quiet', onclick: () => { asText = !asText; fr.hidden = asText; textEl.hidden = !asText; sw.textContent = asText ? 'Pokaż z formatowaniem' : 'Pokaż jako tekst'; } }, 'Pokaż jako tekst');
      textEl.hidden = true;
      bodyEl = [h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', { class: 'hint' }, 'Obrazki z internetu są zablokowane (ochrona przed śledzeniem).'), sw), fr, textEl];
    } else bodyEl = [textEl];
    const atts = m.atts.length ? h('div', { class: 'att-list' }, m.atts.map((a) => h('button', { class: 'att', type: 'button', onclick: (e) => act(async () => {
      const btn = e.currentTarget; btn.disabled = true;
      try {
        const x = await api(`/admin/inbox/att?${new URLSearchParams({ folder: mbx.folder, uid, id: a.id })}`);
        const bin = Uint8Array.from(atob(x.data), (ch) => ch.charCodeAt(0));
        const url = URL.createObjectURL(new Blob([bin], { type: 'application/octet-stream' })); // zawsze pobranie, nigdy otwarcie w panelu
        const link = h('a', { href: url, download: x.name }); document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
      } finally { btn.disabled = false; }
    }) }, `📎 ${a.name}`, h('span', { class: 'muted' }, bytes(a.size))))) : null;
    readEl.replaceChildren(h('article', { class: 'm-msg' }, actions,
      h('h2', {}, m.subject || '(bez tematu)'),
      h('div', { class: 'm-meta' }, h('div', {}, h('b', {}, addrShort(m.from)), m.from?.name ? h('span', { class: 'muted' }, ` <${m.from.email}>`) : null), h('time', { class: 'muted small' }, m.date ? new Date(m.date).toLocaleString('pl-PL', { dateStyle: 'full', timeStyle: 'short' }) : '')),
      people('Do', m.to), people('DW', m.cc), m.replyTo?.length && m.replyTo[0].email !== m.from?.email ? people('Odpowiedź do', m.replyTo) : null,
      atts, ...bodyEl));
    loadFolders().catch(() => {}); lastNotify = 0; refreshNotify();
  }

  let st = null;
  q.addEventListener('input', () => { clearTimeout(st); st = setTimeout(() => { mbx.q = q.value.trim(); mbx.page = 1; loadList(); }, 400); });
  await loadFolders();
  await loadList();
  if (mbx.open) openMsg(mbx.open);
  return [
    head('Skrzynka', `${mbx.cfg.email}`,
      h('button', { class: 'btn primary', onclick: () => compose().then((v) => v && cur().role === 'sent' && loadList()) }, '✎ Napisz'),
      h('button', { class: 'btn', onclick: () => { loadFolders(); loadList(); refreshNotify(true); } }, 'Odśwież'),
      h('button', { class: 'btn quiet', onclick: () => mboxSetup(info, true) }, 'Ustawienia skrzynki')),
    info.local && !info.local.ok ? h('div', { class: 'alerts' }, h('div', { class: 'alert warn' }, h('span', { class: 'ico' }, '!'),
      h('div', {}, h('b', {}, 'Poczta z zewnątrz jeszcze tu nie przychodzi'), h('small', {}, `Rekord MX domeny wskazuje: ${info.local.mx.join(', ') || 'brak'}. Zmień go w strefie DNS – instrukcja w Ustawieniach skrzynki.`)),
      h('button', { class: 'btn small', onclick: () => mboxSetup(info, true) }, 'Pokaż'))) : null,
    wrap,
  ];
}

// ===================== ZGŁOSZENIA =====================
const fbFilter = { f: 'new' };
async function zgloszenia() {
  const [{ items }, info] = await Promise.all([api('/admin/feedback'), api('/admin/inbox')]);
  mbx.cfg = info.config;
  const nNew = items.filter((x) => x.status === 'new').length;
  counts.zgloszenia = nNew ? { n: nNew } : null; drawNav();
  const list = items.filter((x) => fbFilter.f === 'all' || x.status === 'new');
  const card = (x) => {
    const el = h('div', { class: `card fb${x.status === 'done' ? ' done' : ''}` },
      h('div', { class: 'row' }, h('span', { class: `badge ${x.status === 'new' ? 'admin' : ''}` }, x.status === 'new' ? 'nowe' : 'załatwione'), h('b', {}, x.where === 'www' ? 'Strona www' : 'Aplikacja'),
        x.page ? h('span', { class: 'muted small' }, `· ${x.page}`) : null, h('span', { class: 'spacer' }), h('time', { class: 'muted small', datetime: x.t, title: new Date(x.t).toLocaleString('pl-PL') }, when(x.t))),
      h('div', { class: 'fb-text' }, x.text),
      h('div', { class: 'muted small' }, [x.login ? `konto: ${x.login}` : 'bez logowania', x.email || 'bez e-maila', x.ver ? `wersja ${x.ver}` : null, device(x.ua)].filter(Boolean).join(' · ')),
      x.via ? h('div', { class: 'small' }, h('span', { class: `dot ${x.via.startsWith('nie') ? 'bad' : 'ok'}` }), x.via === 'skrzynka' ? 'trafiło do skrzynki kontaktowej' : x.via === 'e-mail' ? 'wysłane e-mailem na adres kontaktowy' : x.via) : null,
      h('div', { class: 'row end' },
        x.email && mbx.cfg ? h('button', { class: 'btn small primary', onclick: () => compose({ to: x.email, subject: 'Re: Twoje zgłoszenie w Floorsio', text: `\n\nTwoja wiadomość z ${longDate(x.t)}:\n${x.text.split('\n').map((l) => `> ${l}`).join('\n')}` }).then(async (v) => { if (v && x.status === 'new') { await api(`/admin/feedback/${x.id}`, { method: 'PATCH', body: { status: 'done' } }); reload(); } }) }, '↩ Odpowiedz') : null,
        x.email && !mbx.cfg ? h('a', { class: 'btn small', href: `mailto:${x.email}?subject=${encodeURIComponent('Re: Twoje zgłoszenie w Floorsio')}` }, 'Odpisz e-mailem') : null,
        h('button', { class: 'btn small', onclick: async () => { await api(`/admin/feedback/${x.id}`, { method: 'PATCH', body: { status: x.status === 'new' ? 'done' : 'new' } }).catch((e) => toast(e.message, true)); reload(); } }, x.status === 'new' ? '✓ Załatwione' : 'Przywróć jako nowe'),
        h('button', { class: 'btn small danger', onclick: async () => { if (await confirmDlg('Usunąć zgłoszenie?', 'Zniknie z listy (kopia w skrzynce zostaje).', 'Usuń', 'danger')) { await api(`/admin/feedback/${x.id}`, { method: 'DELETE' }).catch((e) => toast(e.message, true)); reload(); } } }, 'Usuń')));
    return el;
  };
  return [
    head('Zgłoszenia', 'Uwagi i błędy z dymka „Zgłoś uwagę” w aplikacji i na stronie. Każde trafia też do skrzynki kontaktowej.'),
    h('div', { class: 'toolbar' }, h('div', { class: 'chips' },
      [['new', `Nowe (${nNew})`], ['all', `Wszystkie (${items.length})`]].map(([k, l]) => h('button', { class: `chip${fbFilter.f === k ? ' on' : ''}`, onclick: () => { fbFilter.f = k; reload(); } }, l)))),
    list.length ? h('div', { class: 'stack' }, list.map(card)) : h('div', { class: 'card empty' }, fbFilter.f === 'new' ? 'Brak nowych zgłoszeń. 👍' : 'Jeszcze nikt nic nie zgłosił.'),
  ];
}

// ===================== BŁĘDY APLIKACJI =====================
const errFilter = { f: 'new' };
const WHERE_LABEL = { apk: 'APK', pwa: 'zainstalowana ze strony', web: 'przeglądarka' };
async function bledy() {
  const { items } = await api('/admin/errors');
  const nNew = items.filter((x) => x.status === 'new').length;
  counts.bledy = nNew ? { n: nNew, bad: true } : null; drawNav();
  const list = items.filter((x) => errFilter.f === 'all' || x.status === 'new');
  const card = (x) => h('div', { class: `card fb err${x.status === 'done' ? ' done' : ''}` },
    h('div', { class: 'row' }, h('span', { class: `badge ${x.status === 'new' ? 'bad' : 'ok'}` }, x.status === 'new' ? 'nowy' : 'naprawiony'),
      h('b', {}, `${x.count}×`), h('span', { class: 'muted small' }, Object.entries(x.where || {}).map(([k, v]) => `${WHERE_LABEL[k] || k}: ${v}`).join(' · ')),
      h('span', { class: 'spacer' }), h('time', { class: 'muted small', datetime: x.last, title: new Date(x.last).toLocaleString('pl-PL') }, when(x.last))),
    h('div', { class: 'fb-text err-msg' }, x.msg),
    h('div', { class: 'muted small' }, [x.vers?.length ? `wersje: ${x.vers.join(', ')}` : null, x.view ? `ekran: ${x.view}` : null, x.lang ? `język: ${x.lang}` : null,
      `pierwszy raz: ${when(x.first)}`, device(x.ua)].filter(Boolean).join(' · ')),
    x.stack ? h('details', { class: 'err-stack' }, h('summary', { class: 'small' }, 'Miejsce w kodzie'), h('pre', {}, x.stack)) : null,
    h('div', { class: 'row end' },
      h('button', { class: 'btn small', onclick: async () => { await api(`/admin/errors/${x.key}`, { method: 'PATCH', body: { status: x.status === 'new' ? 'done' : 'new' } }).catch((e) => toast(e.message, true)); reload(); } }, x.status === 'new' ? '✓ Naprawione' : 'Przywróć jako nowy'),
      h('button', { class: 'btn small danger', onclick: async () => { if (await confirmDlg('Usunąć błąd z listy?', 'Jeśli się powtórzy, pojawi się znowu.', 'Usuń', 'danger')) { await api(`/admin/errors/${x.key}`, { method: 'DELETE' }).catch((e) => toast(e.message, true)); reload(); } } }, 'Usuń')));
  const nDone = items.length - nNew;
  return [
    head('Błędy aplikacji', 'Aplikacja sama zgłasza nieobsłużone błędy: treść błędu, miejsce w kodzie, wersję i rodzaj urządzenia – bez danych zleceń i klientów. Te same błędy są zgrupowane. „Naprawione” wraca jako nowe, jeśli błąd pojawi się w nowszej wersji.'),
    h('div', { class: 'toolbar' }, h('div', { class: 'chips' },
      [['new', `Nowe (${nNew})`], ['all', `Wszystkie (${items.length})`]].map(([k, l]) => h('button', { class: `chip${errFilter.f === k ? ' on' : ''}`, onclick: () => { errFilter.f = k; reload(); } }, l))),
      nDone ? h('button', { class: 'btn small', onclick: async () => { if (await confirmDlg('Wyczyścić naprawione?', `Z listy znikną naprawione błędy (${nDone}).`, 'Wyczyść')) { await api('/admin/errors', { method: 'DELETE' }).catch((e) => toast(e.message, true)); reload(); } } }, 'Wyczyść naprawione') : null),
    list.length ? h('div', { class: 'stack' }, list.map(card)) : h('div', { class: 'card empty' }, errFilter.f === 'new' ? 'Brak nowych błędów. 👍' : 'Aplikacja nie zgłosiła jeszcze żadnego błędu.'),
  ];
}

// ===================== WIZYTÓWKI =====================
// Publiczne strony montażystów (floorsio.pl/m/nazwa/). Administrator może je ukryć albo usunąć – np. po zgłoszeniu nadużycia.
async function wizytowki() {
  const { items } = await api('/admin/profiles');
  const card = (x) => {
    const url = `/m/${x.slug}/`;
    return h('div', { class: `card fb${x.hidden ? ' done' : ''}` },
      h('div', { class: 'row' }, x.logo && !x.hidden ? h('img', { src: `${url}${x.logo}`, alt: '', style: 'width:44px;height:44px;object-fit:contain;border-radius:8px;border:1px solid #ddd' }) : null,
        h('div', {}, h('b', {}, x.name), h('div', { class: 'muted small' }, `konto: ${x.login} · ${x.phone || '—'} · ${x.email || '—'}`)),
        h('span', { class: 'spacer' }), x.hidden ? h('span', { class: 'badge' }, 'ukryta') : h('span', { class: 'badge admin' }, 'widoczna')),
      x.address ? h('div', { class: 'small' }, x.address) : null,
      !x.hidden && x.photos.length ? h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap' }, x.photos.map((f) => h('img', { src: `${url}${f}`, alt: '', loading: 'lazy', style: 'width:92px;height:69px;object-fit:cover;border-radius:6px' }))) : null,
      h('div', { class: 'muted small' }, `${x.photos.length} zdj. · zmieniona ${when(x.updated)} · `, x.hidden ? url : h('a', { href: url, target: '_blank', rel: 'noopener' }, url)),
      h('div', { class: 'row end' },
        h('button', { class: 'btn small', onclick: async () => { await api(`/admin/profiles/${x.uid}`, { method: 'PATCH', body: { hidden: !x.hidden } }).catch((e) => toast(e.message, true)); reload(); } }, x.hidden ? 'Pokaż' : 'Ukryj'),
        h('button', { class: 'btn small danger', onclick: async () => { if (await confirmDlg('Usunąć wizytówkę?', `Strona ${url} i jej zdjęcia znikną z serwera. Właściciel może później utworzyć nową.`, 'Usuń', 'danger')) { await api(`/admin/profiles/${x.uid}`, { method: 'DELETE' }).catch((e) => toast(e.message, true)); reload(); } } }, 'Usuń')));
  };
  return [
    head('Wizytówki', 'Publiczne strony montażystów pod floorsio.pl/m/… – tylko dane i zdjęcia, które sami opublikowali w aplikacji. Ukryta wizytówka nie jest widoczna dla nikogo poza tym panelem.'),
    items.length ? h('div', { class: 'stack' }, items.map(card)) : h('div', { class: 'card empty' }, 'Nikt jeszcze nie opublikował wizytówki.'),
  ];
}

const VIEWS = { pulpit, strona, serwer, skrzynka, zgloszenia, bledy, konta, wizytowki, zaproszenia, poczta, ustawienia, dziennik };
render();
