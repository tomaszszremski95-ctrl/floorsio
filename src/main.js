// Floorsio – aplikacja główna: lista zleceń, ustawienia, narzędzia, nawigacja.
import './polyfills.js'; // zamienniki dla starszych WebView – przed wszystkim innym
import './errors.js'; // łapie też błędy przy starcie pozostałych modułów
import './dom-safe.js'; // „warunek ? element : null” nie wypisze „null” na ekranie
import { roomArea } from './obstacles.js';
import { store, newProject, newRoom, DEFAULT_RATES, DEFAULT_MAT_PRICES } from './store.js';
import { h, icon, sheet, toast, confirmDlg, textDlg, field, numInput, textInput, selectInput, toggle, segmented, closeTopSheet, plural } from './ui.js';
import { projectScreen } from './projectView.js';
import { toolsScreen } from './tools.js';
import { area, fmt, uid } from './geom.js';
import { productById, decorById } from './catalog.js';
import { projectQuote, money } from './materials.js';
import { CURRENCIES, perUnit } from './currency.js';
import { countEntry, countDemo } from './visit.js';
import { newOpening } from './roomops.js';
import { applyTheme } from './theme.js';
import { scheduleView, nextEvent, ymd } from './schedule.js';
import { projectDates } from './jobTab.js';
import { autoArrange } from './apartment.js';
import { backupOpts, backupToDrive, backupToDownloads, restoreBackup, backupDue, snoozeBackup, lastBackupText } from './backup.js';
import { boot, accountCard, accountMenu, donateCard, adminPanel, pull, sync, syncDot, checkUpdate, currentUser, LOGO_SVG, guestBanner, isDemo } from './account.js';
import { profileCard } from './profile.js';
import { haptic } from './bridge.js';
import { feedbackSheet, feedbackFab, adminBell, refreshBell, maybeInstallHint } from './feedback.js';
import { helpCard, homeTour, maybeHomeTour, closeTour } from './help.js';
import { rangefinderSheet, ble } from './measure.js';
import { assetsReady } from './assets.js';
import { t, T, LOC, LANGS, uiLang, setUiLang, APP_NAME, APP_VERSION } from './i18n.js';

applyTheme();

const appEl = document.getElementById('app');
const stack = [];

// animacja wejścia ekranu (do przodu / wstecz)
function animIn(el, cls) {
  el.classList.remove('scr-fwd', 'scr-back');
  void el.offsetWidth; // restart animacji
  el.classList.add(cls);
  el.addEventListener('animationend', () => el.classList.remove(cls), { once: true });
}

const app = {
  lastTab: 'plan',
  push(screen) {
    const top = stack[stack.length - 1];
    if (top) top.el.remove();
    stack.push(screen);
    appEl.append(screen.el);
    if (top) animIn(screen.el, 'scr-fwd');
    screen.onShow && screen.onShow();
  },
  back() {
    if (stack.length <= 1) return false;
    const s = stack.pop();
    s.destroy && s.destroy();
    s.el.remove();
    const top = stack[stack.length - 1];
    appEl.append(top.el);
    animIn(top.el, 'scr-back');
    top.onShow && top.onShow();
    return true;
  },
  openProject(id, opts) {
    // tylko jedno zlecenie na stosie
    while (stack.length > 1) { const s = stack.pop(); s.destroy && s.destroy(); s.el.remove(); }
    const scr = projectScreen(app, id, opts);
    app.push(scr);
    if (opts?.tour) setTimeout(() => { if (stack[stack.length - 1] === scr) scr.startTour(); }, 500);
  },
  openSettings(section) { app.push(settingsScreen(section)); },
  feedback(page) { feedbackSheet(page); },
  startTour() { while (stack.length > 1) app.back(); setTimeout(() => homeTour(() => openDemoProject(true)), 350); },
  openTools() { app.push(simpleScreen(t("Narzędzia montera"), toolsScreen(app))); },
  openAdmin() { app.push(simpleScreen(t("Panel administratora"), adminPanel())); },
};

// Przycisk „wstecz” w Androidzie
window.__back = () => {
  if (closeTour()) return true;
  if (closeTopSheet()) return true;
  if (stack.length > 1) { app.back(); return true; }
  return false;
};
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.__back(); });
// delikatna wibracja przy dotknięciu przycisków (można wyłączyć w Ustawieniach)
document.addEventListener('click', (e) => {
  if (store.settings?.haptics === false) return;
  if (e.target.closest && e.target.closest('button:not(:disabled), a.btn, .pcard, .dash-tile, .recent-card, label.toggle, .sw, .chip')) haptic();
}, true);

function simpleScreen(title, body) {
  const el = h('div', { class: 'screen' },
    h('header', { class: 'appbar' }, h('button', { class: 'icon-btn', onclick: () => app.back() }, icon('back')), h('div', { class: 'title-wrap' }, h('div', { class: 'title' }, title))),
    h('main', { class: 'content' }, body));
  return { el };
}

// ===================== LISTA ZLECEŃ =====================
const STATUS = { wycena: T("Wycena"), umowione: T("Umówione"), realizacja: T("W realizacji"), zakonczone: T("Zakończone") };
const STATUS_IC = { wycena: 'calc', umowione: 'calendar', realizacja: 'hammer', zakonczone: 'check' };
/** Etykieta statusu: kolor + ikona + nazwa (status widać z daleka, nie tylko po kolorze). */
const statusPill = (st) => h('span', { class: `status s-${st}` }, icon(STATUS_IC[st] || 'calc'), STATUS[st] || st);

function homeScreen() {
  const list = h('div', { class: 'project-list' });
  let filter = 'all', query = '', view = 'list';
  const sched = h('div', { class: 'sched-wrap' });
  const nextCard = h('div', {});
  const dash = h('div', { class: 'dash' });
  const greet = h('div', { class: 'greet' });
  const viewSeg = h('div', { class: 'segmented home-seg' }, [['list', t("Zlecenia")], ['cal', t("Terminarz")]].map(([v, l]) => h('button', {
    class: v === view ? 'on' : '', onclick: (e) => { view = v; viewSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === e.currentTarget)); render(); },
  }, l)));
  const setFilter = (k) => { filter = filter === k ? 'all' : k; filters.querySelectorAll('.chip').forEach((x) => x.classList.toggle('on', x.dataset.k === filter)); render(); list.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const renderDash = (gross) => {
    dash.innerHTML = ''; greet.innerHTML = '';
    const now = new Date();
    const hr = now.getHours();
    const who = (currentUser()?.name || store.settings.company.person || '').trim().split(/\s+/)[0];
    greet.append(h('b', {}, `${hr < 5 || hr >= 18 ? t("Dobry wieczór") : t("Dzień dobry")}${who ? `, ${who}` : ''}`),
      h('small', {}, now.toLocaleDateString(LOC(), { weekday: 'long', day: 'numeric', month: 'long' })));
    if (!store.projects.length) return;
    const by = (st) => store.projects.filter((p) => p.status === st);
    const month = ymd(now).slice(0, 7);
    const inMonth = store.projects.filter((p) => String(projectDates(p).start || p.created || '').slice(0, 7) === month);
    const m2 = inMonth.reduce((a, p) => a + p.rooms.reduce((b, r) => b + roomArea(r), 0), 0);
    const val = (arr) => arr.reduce((a, p) => a + (gross.get(p.id) || 0), 0);
    const tile = (k, label, n, sub) => h('button', { class: `dash-tile t-${k} ${filter === k ? 'on' : ''}`, onclick: () => setFilter(k) },
      h('small', {}, icon(STATUS_IC[k]), label), h('b', {}, String(n)), h('span', {}, sub));
    const wyc = by('wycena'), um = by('umowione'), real = by('realizacja');
    dash.append(
      h('div', { class: 'dash-hero' },
        h('div', {}, h('small', {}, t("Podłogi w tym miesiącu ({0})", now.toLocaleDateString(LOC(), { month: 'long' }))), h('b', {}, `${fmt(m2, 1)} m²`),
          h('span', {}, `${plural(inMonth.length, 'zlecenie', 'zlecenia', 'zleceń')} · ${money(val(inMonth))}`)),
        h('div', { class: 'dash-hero-art', html: '<svg viewBox="0 0 80 60" aria-hidden="true"><g fill="currentColor"><path d="M8 22 24 12 40 22v6L24 18 8 28z" opacity=".95"/><path d="M40 22 56 12 72 22v6L56 18 40 28z" opacity=".8"/><path d="M8 34 24 24 40 34v6L24 30 8 40z" opacity=".8"/><path d="M40 34 56 24 72 34v6L56 30 40 40z" opacity=".65"/><path d="M8 46 24 36 40 46v6L24 42 8 52z" opacity=".65"/><path d="M40 46 56 36 72 46v6L56 42 40 52z" opacity=".5"/></g></svg>' })),
      h('div', { class: 'dash-tiles' },
        tile('wycena', t("Wyceny"), wyc.length, money(val(wyc))),
        tile('umowione', t("Umówione"), um.length, money(val(um))),
        tile('realizacja', t("W realizacji"), real.length, money(val(real)))));
    const recent = [...store.projects].sort((a, b) => (b.updated || '').localeCompare(a.updated || '')).slice(0, 5);
    if (store.projects.length > 3) {
      dash.append(h('div', { class: 'recent' }, h('div', { class: 'recent-h' }, t("Ostatnio edytowane")),
        h('div', { class: 'recent-row' }, recent.map((p) => {
          const dec = p.rooms[0] ? decorById(p.rooms[0].floor.decorId) : null;
          return h('button', { class: 'recent-card', onclick: () => app.openProject(p.id) },
            h('span', { class: 'recent-sw', style: { background: dec ? `linear-gradient(135deg, ${dec.base}, ${dec.grain})` : '#ddd' } }),
            h('b', {}, p.name), h('small', {}, `${fmt(p.rooms.reduce((a, r) => a + roomArea(r), 0), 1)} m² · ${STATUS[p.status] || ''}`));
        }))));
    }
  };
  const render = () => {
    list.innerHTML = ''; sched.innerHTML = ''; nextCard.innerHTML = '';
    const has = store.projects.length > 0;
    viewSeg.style.display = has ? '' : 'none';
    const gross0 = new Map();
    for (const p of store.projects) { try { gross0.set(p.id, projectQuote(p).gross); } catch (e) { /* pomiń */ } }
    renderDash(gross0);
    dash.style.display = has && view === 'list' ? '' : 'none';
    if (has && view === 'cal') {
      search.style.display = filters.style.display = 'none';
      sched.append(scheduleView(app).el);
      return;
    }
    const gb = guestBanner();
    if (gb) nextCard.append(gb);
    const nx = has ? nextEvent() : null;
    if (nx) {
      const when = nx.day === ymd(new Date()) ? t("dziś") : new Date(`${nx.day}T00:00`).toLocaleDateString(LOC(), { weekday: 'long', day: 'numeric', month: 'long' });
      nextCard.append(h('div', { class: 'next-card', onclick: () => app.openProject(nx.p.id, { tab: 'job' }) },
        h('span', { class: 'next-ic' }, icon(nx.kind === 'pomiar' ? 'ruler' : 'hammer')),
        h('div', {}, h('small', {}, t("Najbliższy {0}: {1}{2}", nx.kind === 'pomiar' ? t("pomiar") : t("montaż"), when, nx.time ? `, ${nx.time}` : '')), h('b', {}, nx.p.name),
          nx.p.client?.address ? h('small', {}, nx.p.client.address) : null)));
    }
    if (has && !isDemo() && backupDue()) {
      const nudge = h('div', { class: 'backup-nudge' },
        h('span', { class: 'next-ic' }, icon('cloud')),
        h('div', {}, h('b', {}, t("Zrób kopię na Dysku Google")), h('small', {}, lastBackupText())),
        h('button', { class: 'btn small primary', onclick: async () => { if (await backupToDrive()) nudge.remove(); } }, t("Zrób kopię")),
        h('button', { class: 'icon-btn', 'aria-label': t("Później"), onclick: () => { snoozeBackup(3); nudge.remove(); } }, icon('close')));
      nextCard.append(nudge);
    }
    search.style.display = filters.style.display = has ? '' : 'none';
    const ps =store.projects.filter((p) => (filter === 'all' || p.status === filter) && `${p.name} ${p.client?.name || ''} ${p.client?.address || ''}`.toLowerCase().includes(query));
    if (!store.projects.length) {
      list.append(h('div', { class: 'empty' },
        h('div', { class: 'empty-art', html: '<svg viewBox="0 0 120 90"><rect x="8" y="8" width="104" height="74" rx="4" fill="#f3e3d3" stroke="#3b3a38" stroke-width="4"/><path d="M8 30h50M8 52h104M58 8v22M34 30v22M84 52v30M84 30h28" stroke="#c49a6c" stroke-width="3"/></svg>' }),
        h('h3', {}, t("Witaj w {0}", APP_NAME)),
        h('p', { class: 'muted' }, t("Narysuj pomieszczenie, dobierz panele i kolor, zobacz w 3D, policz materiał i przygotuj wycenę dla klienta.")),
        h('button', { class: 'btn primary', onclick: () => createProject() }, t("+ Nowe zlecenie")),
        h('button', { class: 'btn', onclick: () => openDemoProject() }, t("Otwórz przykładowe mieszkanie"))));
      return;
    }
    if (!ps.length) list.append(h('p', { class: 'muted center' }, t("Brak zleceń dla tego filtra.")));
    ps.forEach((p, i) => {
      const m2 = p.rooms.reduce((a, r) => a + roomArea(r), 0);
      const gross = gross0.get(p.id) || 0;
      const prod = p.rooms[0] ? productById(p.rooms[0].floor.productId, store.state.customProducts) : null;
      const dec = p.rooms[0] ? decorById(p.rooms[0].floor.decorId) : null;
      const start = projectDates(p).start;
      list.append(h('div', { class: `pcard st-${p.status}`, style: { animationDelay: `${Math.min(i, 8) * 35}ms` }, onclick: () => app.openProject(p.id) },
        h('div', { class: 'pcard-sw' }),
        h('div', { class: 'pcard-body' },
          h('div', { class: 'pcard-top' }, h('b', { class: 'pcard-name' }, p.name), statusPill(p.status)),
          h('div', { class: 'muted small pcard-client' }, [p.client?.name, p.client?.address].filter(Boolean).join(' · ') || t("brak danych klienta")),
          h('div', { class: 'pcard-meta' },
            h('span', { class: 'pm-area' }, `${fmt(m2)} m²`),
            gross ? h('span', { class: 'pm-money' }, money(gross)) : null,
            start ? h('span', { class: 'pm-date' }, icon('calendar'), new Date(`${start}T00:00`).toLocaleDateString(LOC(), { day: 'numeric', month: 'short' })) : null),
          h('div', { class: 'pcard-sub' },
            dec ? h('span', { class: 'pm-dec', style: { background: `linear-gradient(135deg, ${dec.base}, ${dec.grain})` } }) : null,
            h('span', {}, [prod ? `${prod.brand} ${prod.series}` : null, plural(p.rooms.length, 'pomieszczenie', 'pomieszczenia', 'pomieszczeń')].filter(Boolean).join(' · '))))));
    });
  };
  const search = h('input', { type: 'search', placeholder: t("Szukaj zlecenia, klienta, adresu…") });
  search.addEventListener('input', () => { query = search.value.toLowerCase(); render(); });
  const filters = h('div', { class: 'chips-scroll' }, [['all', t("Wszystkie")], ...Object.entries(STATUS)].map(([k, l]) => h('button', {
    class: `chip ${k === filter ? 'on' : ''} ${k !== 'all' ? `c-${k}` : ''}`, 'data-k': k, onclick: (e) => { filter = k; filters.querySelectorAll('.chip').forEach((x) => x.classList.remove('on')); e.currentTarget.classList.add('on'); render(); },
  }, k !== 'all' ? h('i', { class: 'dot' }) : null, l)));
  const logoEl = h('div', { class: 'logo' });
  const subEl = h('div', { class: 'subtitle' });
  const brand = () => {
    const c = store.settings.company;
    logoEl.innerHTML = '';
    if (c.logo) { logoEl.classList.add('own'); logoEl.append(h('img', { src: c.logo, alt: '' })); } else { logoEl.classList.remove('own'); logoEl.innerHTML = LOGO_SVG; }
    subEl.textContent = c.name || t("podłogi · drzwi · wyceny");
  };
  const el = h('div', { class: 'screen home' },
    h('header', { class: 'appbar brand' },
      logoEl,
      h('div', { class: 'title-wrap' }, h('div', { class: 'title' }, APP_NAME), subEl),
      syncDot(),
      adminBell(),
      h('button', { class: 'icon-btn', title: t("Narzędzia"), 'data-tour': 'tools', onclick: () => app.openTools() }, icon('tools')),
      h('button', { class: 'icon-btn', title: t("Ustawienia"), 'data-tour': 'settings', onclick: () => app.openSettings() }, icon('gear')),
      h('button', { class: 'icon-btn account-btn', title: t("Konto i wylogowanie"), onclick: () => accountMenu(app) }, icon('user'))),
    h('main', { class: 'content' }, h('div', { class: 'scroll pad' }, greet, viewSeg, dash, nextCard, search, filters, list, sched)),
    h('button', { class: 'fab', onclick: () => createProject() }, icon('plus'), h('span', {}, t("Nowe zlecenie"))),
    feedbackFab());
  const show = () => { brand(); render(); refreshBell(); };
  show();
  return { el, onShow: show };
}

// Opis układu do listy szablonów: „3 pomieszczenia · 54,2 m²”
const layoutInfo = (p) => `${plural(p.rooms.length, 'pomieszczenie', 'pomieszczenia', 'pomieszczeń')} · ${fmt(p.rooms.reduce((a, r) => a + roomArea(r), 0))} m²`;

/** Wybór startu nowego zlecenia: puste / z szablonu / układ z innego zlecenia. undefined = anulowano, null = puste. */
function chooseStart() {
  return new Promise((res) => {
    let val;
    const pick = (v) => { val = v; s.close(); };
    const tplList = h('div', { class: 'menu-list' });
    const drawTpl = () => {
      tplList.innerHTML = '';
      if (!store.templates.length) {
        tplList.append(h('p', { class: 'muted small' }, t("Nie masz jeszcze szablonów. Otwórz zlecenie → menu ⋮ → „Zapisz jako szablon” – przyda się przy powtarzalnych mieszkaniach.")));
        return;
      }
      for (const tp of store.templates) {
        tplList.append(h('div', { class: 'tpl-row' },
          h('button', { class: 'tpl-pick', onclick: () => pick(tp) }, icon('layers'), h('span', {}, h('b', {}, tp.name), h('small', { class: 'muted' }, layoutInfo(tp.project)))),
          h('button', { class: 'icon-btn', 'aria-label': t("Usuń szablon {0}", tp.name), onclick: async () => {
            if (await confirmDlg(t("Usunąć szablon „{0}”? Zlecenia utworzone z niego zostają.", tp.name), { ok: t("Usuń"), danger: true })) { store.removeTemplate(tp.id); drawTpl(); }
          } }, icon('trash'))));
      }
    };
    drawTpl();
    const others = store.projects.slice(0, 40);
    const otherList = h('div', { class: 'menu-list hidden' }, others.map((p) => h('button', { class: 'tpl-pick', onclick: () => pick(p) },
      icon('copy'), h('span', {}, h('b', {}, p.name), h('small', { class: 'muted' }, layoutInfo(p))))));
    const body = h('div', { class: 'start-pick' },
      h('div', { class: 'menu-list' }, h('button', { class: 'tpl-pick main', onclick: () => pick(null) }, icon('plus'), h('span', {}, h('b', {}, t("Puste zlecenie")), h('small', { class: 'muted' }, t("Zaczynasz od jednego pokoju"))))),
      h('h4', {}, t("Z szablonu")), tplList,
      others.length ? h('button', { class: 'linkish', onclick: (e) => { otherList.classList.toggle('hidden'); e.currentTarget.remove(); } }, t("Skopiuj układ z innego zlecenia…")) : null,
      otherList,
      h('p', { class: 'muted small' }, t("Z szablonu i z innego zlecenia przechodzą pomieszczenia, wymiary, podłogi, materiały i ceny – bez klienta, terminów i zdjęć.")));
    const s = sheet(t("Nowe zlecenie"), body, { onClose: () => res(val) });
  });
}

async function createProject() {
  let src = null;
  if (store.templates.length || store.projects.length) {
    src = await chooseStart();
    if (src === undefined) return;
  }
  const name = await textDlg(t("Nazwa zlecenia"), t("Zlecenie {0}", new Date().toLocaleDateString(LOC())), t("np. Kowalski – Wrocław, Długa 5"));
  if (name == null) return;
  if (src) {
    const p = store.projectFrom(src, name || undefined);
    toast(t("Skopiowano układ: {0}", layoutInfo(p)));
    app.openProject(p.id);
    return;
  }
  const p = newProject(name || undefined);
  if (store.state.lastFloor) { for (const r of p.rooms) Object.assign(r.floor, { productId: store.state.lastFloor.productId, decorId: store.state.lastFloor.decorId }); }
  p.rooms[0].floor.gap = store.settings.gapDefault || 10;
  p.rooms[0].mat.skirtingLen = store.settings.skirtingLen;
  p.rooms[0].mat.underlayRoll = store.settings.underlayRoll;
  p.guide = {}; // przewodnik „jak zacząć” w nowym zleceniu
  store.addProject(p);
  app.openProject(p.id);
}

/** Otwiera przykładowe mieszkanie (to, które już jest na liście, albo nowe); tour – z przewodnikiem po zakładkach. */
function openDemoProject(tour = false) {
  const name = t("Przykład: mieszkanie 3-pokojowe");
  let p = tour ? store.projects.find((x) => x.name === name) : null;
  if (!p) { p = demoProject(); store.addProject(p); countDemo(); }
  app.openProject(p.id, tour ? { tour: true } : undefined);
}

// Przykładowe mieszkanie – pokazuje możliwości aplikacji
function demoProject() {
  const p = newProject(t("Przykład: mieszkanie 3-pokojowe"));
  p.client = { name: t("Jan Przykładowy"), phone: '500 000 000', address: t("ul. Przykładowa 1, Warszawa"), email: '' };
  p.status = 'wycena';
  const salon = p.rooms[0];
  salon.name = t("Salon z aneksem");
  salon.pts = [{ x: 0, y: 0 }, { x: 620, y: 0 }, { x: 620, y: 300 }, { x: 420, y: 300 }, { x: 420, y: 480 }, { x: 0, y: 480 }];
  Object.assign(salon.floor, { productId: 'egger_classic8', decorId: 'egger_epl035', pattern: 'practical' });
  const w1 = newOpening('window', 1, 60, 180); w1.sill = 50; w1.height = 200;
  const w2 = newOpening('window', 0, 150, 150);
  const d1 = newOpening('door', 4, 120, 90); Object.assign(d1, { install: true, size: 80, main: true, wallMm: 120, hinge: 'start', swing: 'in' });
  salon.openings = [w1, w2, d1];
  salon.furniture = [
    { id: uid(), type: 'rug', x: 180, y: 265, w: 190, d: 250, h: 1, rot: 90, color: '#c9b8a3' },
    { id: uid(), type: 'corner', x: 140, y: 97, w: 250, d: 180, h: 85, rot: 0, color: '#8b8f86' },
    { id: uid(), type: 'coffee', x: 185, y: 262, w: 110, d: 60, h: 42, rot: 0, color: '#9c7451' },
    { id: uid(), type: 'tv', x: 110, y: 458, w: 160, d: 40, h: 50, rot: 180, color: '#2f2f2f' },
    { id: uid(), type: 'k_oven', x: 330, y: 31, w: 60, d: 60, h: 90, rot: 0, color: '#e9e6e0' },
    { id: uid(), type: 'k_dish', x: 390, y: 31, w: 60, d: 60, h: 90, rot: 0, color: '#e9e6e0' },
    { id: uid(), type: 'k_sink', x: 460, y: 31, w: 80, d: 60, h: 90, rot: 0, color: '#e9e6e0' },
    { id: uid(), type: 'k_tall', x: 530, y: 31, w: 60, d: 60, h: 217, rot: 0, color: '#e9e6e0' },
    { id: uid(), type: 'k_fridge', x: 589, y: 31, w: 60, d: 60, h: 217, rot: 0, color: '#e9e6e0' },
    { id: uid(), type: 'k_hood', x: 330, y: 25, w: 60, d: 48, h: 90, rot: 0, color: '#c9ccce' },
    { id: uid(), type: 'k_wall', x: 430, y: 18, w: 140, d: 35, h: 72, rot: 0, color: '#e9e6e0' },
    { id: uid(), type: 'table', x: 500, y: 190, w: 160, d: 90, h: 76, rot: 0, color: '#9c7451' },
    { id: uid(), type: 'chair', x: 463, y: 143, w: 48, d: 52, h: 84, rot: 0, color: '#f0ebe3' },
    { id: uid(), type: 'chair', x: 537, y: 143, w: 48, d: 52, h: 84, rot: 0, color: '#f0ebe3' },
    { id: uid(), type: 'chair', x: 463, y: 240, w: 48, d: 52, h: 84, rot: 180, color: '#f0ebe3' },
    { id: uid(), type: 'chair', x: 537, y: 240, w: 48, d: 52, h: 84, rot: 180, color: '#f0ebe3' },
    { id: uid(), type: 'ficus', x: 45, y: 385, w: 70, d: 70, h: 180, rot: 0, color: '#4a7040' },
    { id: uid(), type: 'shelf', x: 400, y: 412, w: 100, d: 35, h: 200, rot: 90, color: '#f0ebe3' },
    { id: uid(), type: 'picture', x: 3, y: 265, w: 90, d: 4, h: 65, rot: 270, color: '#c98a62' },
  ];
  const syp = newRoom(t("Sypialnia"), 380, 340);
  Object.assign(syp.floor, { productId: 'qs_impressive', decorId: 'qs_im1854', pattern: 'third', startWall: 1 });
  const w3 = newOpening('window', 1, 100, 140);
  const d2 = newOpening('door', 3, 40, 90); Object.assign(d2, { install: true, size: 80, wallMm: 120, main: true, hinge: 'end', swing: 'in' });
  syp.openings = [w3, d2];
  syp.furniture = [
    { id: uid(), type: 'rug', x: 160, y: 190, w: 230, d: 160, h: 1, rot: 0, color: '#d8d0c2' },
    { id: uid(), type: 'bed', x: 160, y: 112, w: 170, d: 215, h: 100, rot: 0, color: '#a9a498' },
    { id: uid(), type: 'nightstand', x: 48, y: 24, w: 50, d: 40, h: 50, rot: 0, color: '#f0ebe3' },
    { id: uid(), type: 'nightstand', x: 272, y: 24, w: 50, d: 40, h: 50, rot: 0, color: '#f0ebe3' },
    { id: uid(), type: 'dresser', x: 290, y: 316, w: 120, d: 45, h: 85, rot: 180, color: '#ede8df' },
    { id: uid(), type: 'curtains', x: 370, y: 170, w: 200, d: 14, h: 245, rot: 90, color: '#cbbfae' },
    { id: uid(), type: 'plant', x: 345, y: 45, w: 50, d: 50, h: 110, rot: 0, color: '#4f7a46' },
  ];
  const kor = newRoom(t("Przedpokój"), 520, 150);
  Object.assign(kor.floor, { productId: 'barlinek_jodla', decorId: 'dab_naturalny', pattern: 'herringbone' });
  const d3 = newOpening('door', 1, 25, 100); Object.assign(d3, { install: false, main: true }); // drzwi wejściowe
  const dA = newOpening('door', 0, 330, 90); Object.assign(dA, { install: false, size: 80, hinge: 'end', swing: 'out' }); // do salonu
  const dB = newOpening('door', 2, 330, 90); Object.assign(dB, { install: false, size: 80, swing: 'out' }); // do sypialni
  kor.furniture = [
    { id: uid(), type: 'hall_rack', x: 360, y: 130, w: 100, d: 38, h: 200, rot: 180, color: '#a6825e' },
    { id: uid(), type: 'shoe_cab', x: 215, y: 14, w: 80, d: 26, h: 105, rot: 0, color: '#ede8df' },
    { id: uid(), type: 'picture', x: 215, y: 3, w: 70, d: 4, h: 50, rot: 0, color: '#6f8f8a' },
  ];
  kor.openings = [d3, dA, dB];
  p.rooms = [salon, syp, kor];
  p.links = [{ a: { r: salon.id, o: d1.id }, b: { r: kor.id, o: dA.id } }, { a: { r: syp.id, o: d2.id }, b: { r: kor.id, o: dB.id } }];
  autoArrange(p);
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
  p.dates = { survey: `${day(2)}T10:00`, start: day(7), end: day(9) };
  p.date = p.dates.start;
  p.status = 'umowione';
  return p;
}

// ===================== USTAWIENIA =====================
/** Logo firmy: zmniejszone do 320 px i zapisane w ustawieniach (synchronizuje się z kontem). */
function logoField(c, save) {
  const prev = h('div', { class: 'logo-prev' });
  const draw = () => {
    prev.innerHTML = '';
    prev.append(c.logo ? h('img', { src: c.logo, alt: t("Logo firmy") }) : h('span', { class: 'muted small' }, t("brak logo")));
    rm.style.display = c.logo ? '' : 'none';
  };
  const inp = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
  inp.addEventListener('change', () => {
    const f = inp.files[0]; if (!f) return;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 320 / Math.max(img.width, img.height));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      let data = cv.toDataURL('image/png');
      if (data.length > 160000) { // duże zdjęcie zamiast grafiki – JPEG na białym tle
        const g = cv.getContext('2d'); g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
        data = cv.toDataURL('image/jpeg', 0.86);
      }
      URL.revokeObjectURL(url);
      c.logo = data; save(); draw(); toast(t("Logo zapisane – pojawi się w nagłówku, na wycenach i protokołach"));
    };
    img.onerror = () => { URL.revokeObjectURL(url); toast(t("Nie udało się wczytać obrazka")); };
    img.src = url;
    inp.value = '';
  });
  const rm = h('button', { class: 'btn small danger', onclick: (e) => { e.preventDefault(); c.logo = ''; save(); draw(); } }, t("Usuń"));
  const row = h('div', { class: 'logo-field' }, prev, h('div', { class: 'logo-acts' },
    h('div', { class: 'field-label' }, t("Logo firmy")),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn small', onclick: (e) => { e.preventDefault(); inp.click(); } }, c.logo ? t("Zmień logo") : t("Wybierz logo")), rm),
    h('small', { class: 'muted' }, t("PNG z przezroczystym tłem wygląda najlepiej"))), inp);
  draw();
  return row;
}

/** Karta „Kopia zapasowa na Dysku Google” (Ustawienia). */
function backupCard() {
  const last = h('p', { class: 'muted small backup-last' }, lastBackupText());
  return h('div', { class: 'card', id: 'backup' }, h('h3', {}, t("Kopia zapasowa na Dysku Google")),
    h('p', { class: 'muted small' }, t("Plik ze wszystkimi zleceniami trafia na Twój Dysk Google – na Twoje konto, nie na nasz serwer. Przyda się po zgubieniu telefonu albo hasła. Na Androidzie zlecenia są też w automatycznej kopii telefonu (bez zdjęć).")),
    toggle(t("Dołącz zdjęcia ze zleceń"), backupOpts.photos, (v) => { backupOpts.photos = v; }, t("plik będzie większy")),
    h('button', { class: 'btn primary block', onclick: async () => { if (await backupToDrive()) last.textContent = lastBackupText(); } }, icon('cloud'), h('span', {}, t("Zapisz kopię na Dysku Google"))),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: async () => { await backupToDownloads(); last.textContent = lastBackupText(); } }, t("Zapisz w Pobranych")),
      h('button', { class: 'btn', onclick: () => restoreBackup() }, t("Przywróć z kopii"))),
    last);
}

function settingsScreen(section) {
  const s = store.settings;
  const save = () => store.save();
  const c = s.company;
  const body = h('div', { class: 'scroll pad' });
  body.append(
    donateCard(),
    accountCard(app),
    helpCard(() => app.startTour()),
    h('div', { class: 'card' }, h('h3', {}, `${t("Język")} · Language`),
      field(t("Język aplikacji"), selectInput(LANGS, uiLang(), (v) => { if (v !== uiLang()) setUiLang(v); })),
      field(t("Język dokumentów dla klienta"), selectInput(LANGS, s.docLang || 'pl', (v) => { s.docLang = v; save(); toast(t("Wyceny i protokoły: {0}", LANGS.find((x) => x[0] === v)[1])); })),
      h('p', { class: 'muted small' }, t("Wycena, protokół odbioru i SMS powstają w języku dokumentów. Karta montażu, plan cięć i listy zakupów – w języku aplikacji.")),
      field(t("Waluta wycen i cennika"), selectInput(CURRENCIES, s.currency || 'PLN', (v) => { s.currency = v; save(); toast(t("Ceny w: {0}", v)); app.back(); app.openSettings(); })),
      h('p', { class: 'muted small' }, t("Zmiana waluty nie przelicza kwot – wpisz swoje stawki w nowej walucie."))),
    h('div', { class: 'card' }, h('h3', {}, t("Dane firmy (na wycenach)")),
      logoField(c, save),
      field(t("Nazwa firmy"), textInput(c.name, (v) => { c.name = v; save(); })),
      field(t("Imię i nazwisko"), textInput(c.person, (v) => { c.person = v; save(); })),
      h('div', { class: 'row2' }, field(t("Telefon"), textInput(c.phone, (v) => { c.phone = v; save(); }, '', 'tel')), field(t("NIP"), textInput(c.nip, (v) => { c.nip = v; save(); }))),
      field(t("E-mail"), textInput(c.email, (v) => { c.email = v; save(); }, '', 'email')),
      field(t("Adres"), textInput(c.address, (v) => { c.address = v; save(); })),
      field(t("Nr konta"), textInput(c.account, (v) => { c.account = v; save(); }))),
    profileCard(),
  );
  const rates = h('div', { class: 'card', id: 'rates' }, h('h3', {}, t("Stawki robocizny (netto)")));
  for (const [k, r] of Object.entries(s.rates)) rates.append(field(t(r.name), numInput(r.price, (v) => { s.rates[k] = { ...r, price: v || 0 }; save(); }, { unit: perUnit(t(r.unit)), step: 0.5 })));
  rates.append(h('button', { class: 'btn small', onclick: async () => { if (await confirmDlg(t("Przywrócić domyślne stawki?"))) { s.rates = structuredClone(DEFAULT_RATES); save(); app.back(); app.openSettings('rates'); } } }, t("Przywróć domyślne")));
  const mats = h('div', { class: 'card' }, h('h3', {}, t("Ceny akcesoriów (netto)")));
  for (const [k, r] of Object.entries(s.matPrices)) mats.append(field(t(r.name), numInput(r.price, (v) => { s.matPrices[k] = { ...r, price: v || 0 }; save(); }, { unit: perUnit(t(r.unit)), step: 0.1 })));
  mats.append(h('button', { class: 'btn small', onclick: async () => { if (await confirmDlg(t("Przywrócić domyślne ceny?"))) { s.matPrices = structuredClone(DEFAULT_MAT_PRICES); save(); app.back(); app.openSettings(); } } }, t("Przywróć domyślne")));
  body.append(rates, mats,
    h('div', { class: 'card' }, h('h3', {}, t("Domyślne")),
      h('div', { class: 'row2' },
        field(t("VAT"), selectInput([[0, '0%'], [5, '5%'], [8, '8%'], [19, '19%'], [20, '20%'], [23, '23%'], ['zw', 'zw.']], s.vat, (v) => { s.vat = v === 'zw' ? 'zw' : +v; save(); })),
        field(t("Ważność wyceny"), numInput(s.quoteValidDays, (v) => { s.quoteValidDays = v || 14; save(); }, { unit: t("dni") }))),
      h('div', { class: 'row3' },
        field(t("Dylatacja"), numInput(s.gapDefault, (v) => { s.gapDefault = v || 10; save(); }, { unit: 'mm' })),
        field(t("Listwa"), numInput(s.skirtingLen, (v) => { s.skirtingLen = v || 240; save(); }, { unit: 'cm' })),
        field(t("Podkład w op."), numInput(s.underlayRoll, (v) => { s.underlayRoll = v || 10; save(); }, { unit: 'm²' })))),
    h('div', { class: 'card' }, h('h3', {}, t("Pomiary")),
      h('p', { class: 'muted small' }, t("Długość ściany możesz podyktować („trzy metry dwadzieścia”) albo zmierzyć dalmierzem z Bluetooth – wpisze się sama. Przycisk Bluetooth jest też na planie pomieszczenia.")),
      h('button', { class: 'btn block', onclick: () => rangefinderSheet() }, icon('bluetooth'), h('span', {}, ble.state === 'connected' ? t("Dalmierz: {0} ✓", ble.name) : t("Dalmierz Bluetooth")))),
    h('div', { class: 'card' }, h('h3', {}, t("Wygląd")),
      field(t("Motyw"), h('div', { class: 'segmented' }, [['system', t("Jak w telefonie")], ['light', t("Jasny")], ['dark', t("Ciemny")]].map(([v, l]) => h('button', {
        class: (s.theme || 'system') === v ? 'on' : '', onclick: (e) => { s.theme = v; save(); applyTheme(); e.currentTarget.parentNode.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === e.currentTarget)); },
      }, l)))),
      field(t("Rozmiar tekstu"), segmented([['normal', t("Normalny")], ['large', t("Duży")], ['xlarge', t("Bardzo duży")]], s.textSize || 'normal', (v) => { s.textSize = v; save(); applyTheme(); })),
      toggle(t("Tryb na budowę"), !!s.siteMode, (v) => { s.siteMode = v; save(); applyTheme(); toast(v ? t("Tryb na budowę: jasny ekran, mocny kontrast, większe przyciski") : t("Zwykły wygląd")); }, t("czytelny w słońcu, większe przyciski pod palec w rękawicy (zawsze jasny)")),
      toggle(t("Wibracja przy dotknięciu"), s.haptics !== false, (v) => { s.haptics = v; save(); if (v) haptic('heavy'); }, t("krótkie „kliknięcie” pod palcem na przyciskach")),
      field(t("Gwarancja na wykonane prace (protokół odbioru)"), numInput(s.warrantyMonths ?? 24, (v) => { s.warrantyMonths = v || 24; save(); }, { unit: t("mies.") }))),
    h('div', { class: 'card' }, h('h3', {}, t("Widok 3D")),
      field(t("Jakość"), selectInput([['high', t("Wysoka")], ['low', t("Oszczędna (słabsze telefony)")]], s.quality, (v) => { s.quality = v; save(); })),
      toggle(t("Cienie"), s.shadows, (v) => { s.shadows = v; save(); }, t("zmiana po ponownym otwarciu zlecenia"))),
    h('div', { class: 'card' }, h('h3', {}, t("Własne produkty")),
      ...(store.state.customProducts.length ? store.state.customProducts.map((p, i) => h('div', { class: 'row-between mline' }, h('span', {}, `${p.brand} ${p.series}`, h('small', {}, t("{0}×{1}×{2} mm · {3} m²", p.l, p.w, p.t, p.pack))), h('button', { class: 'icon-btn', onclick: async () => { if (await confirmDlg(t("Usunąć „{0}”?", p.series))) { store.state.customProducts.splice(i, 1); save(); app.back(); app.openSettings(); } } }, icon('trash')))) : [h('p', { class: 'muted small' }, t("Dodasz je w zakładce Podłoga → Zmień → Własny produkt."))])),
    backupCard(),
    h('p', { class: 'muted small center' }, t("{0} · dane katalogowe orientacyjne – weryfikuj z kartą produktu", `${APP_NAME} ${APP_VERSION}`)));
  const scr = simpleScreen(t("Ustawienia"), body);
  if (section) setTimeout(() => { const t = body.querySelector(`#${section}`); if (t) t.scrollIntoView({ behavior: 'smooth' }); }, 100);
  return scr;
}

// ===================== START =====================
(async () => {
  maybeInstallHint(); // wejście z „zainstaluj ze strony” – podpowiedź od razu, także przed logowaniem
  countEntry(); // wejście z linku z kampanii (?ref=)
  await assetsReady; // faktury drewna i mebli (wbudowane w app.js, kilkadziesiąt ms)
  await boot(appEl);
  applyTheme();
  app.push(homeScreen());
  const sp = document.getElementById('splash');
  if (sp) { sp.classList.add('hide'); setTimeout(() => sp.remove(), 450); }
  setTimeout(() => checkUpdate(), 4000);
  if (isDemo()) { const p = demoProject(); store.addProject(p); app.openProject(p.id); countDemo(); }
  else maybeHomeTour(() => stack.length === 1 && !store.projects.length, () => openDemoProject(true));
})();
// nowsze dane z innego urządzenia – odświeżenie listy zleceń
const refreshHome = () => { if (stack.length === 1) stack[0].onShow && stack[0].onShow(); };
store.on((what) => { if (what === 'replace' || what === 'merged') refreshHome(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !sync.busy) pull(() => stack.length === 1); });
// zapamiętanie ostatnio użytej podłogi dla nowych zleceń
store.on(() => {});
window.addEventListener('beforeunload', () => store.save(true));
document.addEventListener('visibilitychange', () => { if (document.hidden) store.save(true); });
