// Terminarz na ekranie głównym: miesiąc z zaznaczonymi pomiarami i montażami, najbliższe terminy.
import { roomArea } from './obstacles.js';
import { store } from './store.js';
import { h, icon } from './ui.js';
import { area, fmt } from './geom.js';
import { projectQuote, money } from './materials.js';
import { projectDates, telHref, navHref, STATUS } from './jobTab.js';
import { openExternal } from './bridge.js';
import { t, T, LOC } from './i18n.js';

const MONTHS = [T("Styczeń"), T("Luty"), T("Marzec"), T("Kwiecień"), T("Maj"), T("Czerwiec"), T("Lipiec"), T("Sierpień"), T("Wrzesień"), T("Październik"), T("Listopad"), T("Grudzień")];
const DOW = [T("Pn"), T("Wt"), T("Śr"), T("Cz"), T("Pt"), T("So"), T("Nd")];
const p2 = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

/** Wszystkie terminy: [{day:'YYYY-MM-DD', kind:'pomiar'|'montaz', time, p, first, last}] */
export function allEvents() {
  const ev = [];
  for (const p of store.projects) {
    const d = projectDates(p);
    if (d.survey) ev.push({ day: d.survey.slice(0, 10), time: d.survey.slice(11, 16), kind: 'pomiar', p });
    if (d.start) {
      const s = new Date(`${d.start}T00:00`), e = new Date(`${d.end && d.end >= d.start ? d.end : d.start}T00:00`);
      let n = 0;
      for (const x = new Date(s); x <= e && n < 62; x.setDate(x.getDate() + 1), n++) ev.push({ day: ymd(x), kind: 'montaz', p, first: n === 0, last: ymd(x) === ymd(e) });
    }
  }
  return ev.sort((a, b) => (a.day + (a.time || '') < b.day + (b.time || '') ? -1 : 1));
}

export function scheduleView(app) {
  const el = h('div', { class: 'schedule' });
  const today = new Date();
  let month = new Date(today.getFullYear(), today.getMonth(), 1);
  let sel = ymd(today);
  const evRow = (e) => h('div', { class: `ev-row k-${e.kind} st-${e.p.status}`, onclick: () => app.openProject(e.p.id, { tab: 'job' }) },
    h('div', { class: 'ev-when' }, h('b', {}, e.kind === 'pomiar' ? (e.time || t("pomiar")) : t("montaż")), h('small', {}, new Date(`${e.day}T00:00`).toLocaleDateString(LOC(), { weekday: 'short', day: 'numeric', month: 'short' }))),
    h('div', { class: 'ev-txt' }, h('b', {}, e.p.name), h('small', {}, h('i', { class: 'st-dot' }), `${STATUS[e.p.status] || ''}${[e.p.client?.name, e.p.client?.address].filter(Boolean).length ? ` · ${[e.p.client?.name, e.p.client?.address].filter(Boolean).join(' · ')}` : ''}`)),
    h('div', { class: 'ev-acts' },
      e.p.client?.phone ? h('button', { class: 'icon-btn', title: t("Zadzwoń"), onclick: (x) => { x.stopPropagation(); openExternal(telHref(e.p.client.phone)); } }, icon('phone')) : null,
      e.p.client?.address ? h('button', { class: 'icon-btn', title: t("Nawiguj"), onclick: (x) => { x.stopPropagation(); openExternal(navHref(e.p.client.address)); } }, icon('nav')) : null));

  function render() {
    el.innerHTML = '';
    const ev = allEvents();
    const byDay = new Map();
    for (const e of ev) { if (!byDay.has(e.day)) byDay.set(e.day, []); byDay.get(e.day).push(e); }
    // podsumowanie miesiąca
    const mKey = `${month.getFullYear()}-${p2(month.getMonth() + 1)}`;
    const jobs = store.projects.filter((p) => (projectDates(p).start || '').startsWith(mKey));
    let m2 = 0, gross = 0;
    for (const p of jobs) { m2 += p.rooms.reduce((a, r) => a + roomArea(r), 0); try { gross += projectQuote(p).gross; } catch (e) { /* pomiń */ } }
    const cells = h('div', { class: 'cal-grid' }, DOW.map((d) => h('div', { class: 'cal-dow' }, d)));
    const first = (month.getDay() + 6) % 7;
    const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
    for (let i = 0; i < first; i++) cells.append(h('div', { class: 'cal-cell empty' }));
    for (let d = 1; d <= days; d++) {
      const key = `${mKey}-${p2(d)}`;
      const list = byDay.get(key) || [];
      cells.append(h('button', {
        class: `cal-cell ${key === ymd(today) ? 'today' : ''} ${key === sel ? 'sel' : ''} ${list.some((e) => e.kind === 'montaz') ? 'busy' : ''}`,
        onclick: () => { sel = key; render(); },
      }, h('span', {}, String(d)), h('span', { class: 'dots' }, list.slice(0, 3).map((e) => h('i', { class: `dot k-${e.kind}` })))));
    }
    const dayList = byDay.get(sel) || [];
    const upcoming = ev.filter((e) => e.day >= ymd(today) && (e.kind === 'pomiar' || e.first)).slice(0, 6);
    el.append(
      h('div', { class: 'card month-sum' },
        h('div', { class: 'row-between' },
          h('button', { class: 'icon-btn', 'aria-label': t("Poprzedni miesiąc"), onclick: () => { month = new Date(month.getFullYear(), month.getMonth() - 1, 1); render(); } }, '‹'),
          h('b', {}, `${MONTHS[month.getMonth()]} ${month.getFullYear()}`),
          h('button', { class: 'icon-btn', 'aria-label': t("Następny miesiąc"), onclick: () => { month = new Date(month.getFullYear(), month.getMonth() + 1, 1); render(); } }, '›')),
        h('div', { class: 'stat-grid three' },
          h('div', { class: 'stat' }, h('small', {}, t("Montaże")), h('b', {}, String(jobs.length))),
          h('div', { class: 'stat' }, h('small', {}, t("Metraż")), h('b', {}, `${fmt(m2, 0)} m²`)),
          h('div', { class: 'stat' }, h('small', {}, t("Wartość brutto")), h('b', {}, money(gross)))),
        cells,
        h('div', { class: 'cal-legend muted small' }, h('i', { class: 'dot k-montaz' }), t(" montaż "), h('i', { class: 'dot k-pomiar' }), t(" pomiar"))),
      h('div', { class: 'card' }, h('div', { class: 'label' }, new Date(`${sel}T00:00`).toLocaleDateString(LOC(), { weekday: 'long', day: 'numeric', month: 'long' })),
        dayList.length ? dayList.map(evRow) : h('p', { class: 'muted small' }, t("Brak terminów tego dnia. Terminy ustawisz w zleceniu → zakładka Zlecenie."))),
      h('div', { class: 'card' }, h('div', { class: 'label' }, t("Najbliższe terminy")),
        upcoming.length ? upcoming.map(evRow) : h('p', { class: 'muted small' }, t("Brak zaplanowanych terminów."))));
  }
  render();
  return { el, refresh: render };
}

/** Najbliższy termin (do karty na liście zleceń). */
export function nextEvent() {
  const tv = ymd(new Date());
  return allEvents().find((e) => e.day >= tv && (e.kind === 'pomiar' || e.first)) || null;
}
