// Zakładka „Zlecenie”: kontakt z klientem, terminy, postęp montażu, zdjęcia, odbiór.
import { roomArea } from './obstacles.js';
import { store } from './store.js';
import { h, icon, field, selectInput, toast } from './ui.js';
import { area, fmt } from './geom.js';
import { roomLayout } from './materials.js';
import { openExternal, addCalendarEvent, isAndroid } from './bridge.js';
import { askReview } from './help.js';
import { photoGallery } from './photos.js';
import { cutPlanScreen } from './cutplan.js';
import { protocolScreen, protoNumber } from './protocol.js';
import { contractScreen, contractState, contractNumber } from './contract.js';
import { checklistSheet } from './tools.js';
import { t, T, LOC } from './i18n.js';

export const STATUS = { wycena: T("Wycena"), umowione: T("Umówione"), realizacja: T("W realizacji"), zakonczone: T("Zakończone") };

/** Terminy zlecenia (z migracją starego pola `date`). */
export function projectDates(p) {
  if (!p.dates) p.dates = { survey: '', start: p.date || '', end: '' };
  return p.dates;
}
export function telHref(phone) { return `tel:${String(phone || '').replace(/[^\d+]/g, '')}`; }
export function navHref(address) {
  const q = encodeURIComponent(address);
  return isAndroid() ? `geo:0,0?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`;
}

/** Postęp montażu pomieszczenia: {done, total}. */
export function roomProgress(room) {
  const lay = roomLayout(room).layout;
  const total = lay?.cutRows?.length || 0;
  const done = (room.install?.done || []).filter((n) => n <= total).length;
  return { done, total };
}

export function renderJob(c, { app, project, clientSheet, refreshHeader }) {
  const wrap = h('div', { class: 'scroll pad job' });
  c.append(wrap);
  const cl = project.client || (project.client = {});
  const dates = projectDates(project);
  const co = store.settings.company;
  const save = () => store.touch(project);

  // ---- klient
  const smsBody = () => {
    const d = dates.start ? new Date(dates.start).toLocaleDateString(LOC()) : '';
    return t("Dzień dobry, {0}{1}", d ? t("potwierdzam termin montażu: {0}.", d) : t("kontaktuję się w sprawie montażu podłogi."), co.name || co.person ? ` ${co.person || co.name}` : '');
  };
  const act = (label, ic, fn, disabled) => h('button', { class: 'act', disabled: !!disabled, onclick: fn }, h('span', { class: 'act-ic' }, icon(ic)), h('span', {}, label));
  wrap.append(h('div', { class: 'card client-card' },
    h('div', { class: 'row-between' },
      h('div', {}, h('div', { class: 'label' }, t("Klient")), h('b', {}, cl.name || t("— brak danych —")),
        h('div', { class: 'muted small' }, cl.address || t("brak adresu")), cl.phone ? h('div', { class: 'muted small' }, cl.phone) : null),
      h('button', { class: 'btn small', onclick: () => clientSheet() }, t("Edytuj"))),
    h('div', { class: 'act-row' },
      act(t("Zadzwoń"), 'phone', () => openExternal(telHref(cl.phone)), !cl.phone),
      act(t("SMS"), 'chat', () => openExternal(`sms:${String(cl.phone || '').replace(/[^\d+]/g, '')}?body=${encodeURIComponent(smsBody())}`), !cl.phone),
      act(t("Nawiguj"), 'nav', () => openExternal(navHref(cl.address)), !cl.address),
      act(t("E-mail"), 'mail', () => openExternal(`mailto:${cl.email}?subject=${encodeURIComponent(project.name)}`), !cl.email)),
    !cl.phone && !cl.address ? h('div', { class: 'muted small' }, t("Uzupełnij telefon i adres, aby dzwonić i nawigować jednym dotknięciem.")) : null));

  // ---- terminy
  const statusSel = selectInput(Object.entries(STATUS), project.status, (v) => { project.status = v; save(); refreshHeader && refreshHeader(); if (v === 'zakonczone') askReview(); });
  const dateRow = (label, key, type, mkEvent) => {
    const inp = h('input', { type, value: dates[key] || '' });
    inp.addEventListener('change', () => {
      dates[key] = inp.value; if (key === 'start') project.date = inp.value; // zgodność wstecz
      if (key === 'start' && inp.value && (!dates.end || dates.end < inp.value)) { dates.end = inp.value; endInp && (endInp.value = inp.value); }
      if (key === 'start' && inp.value && project.status === 'wycena') { project.status = 'umowione'; statusSel.value = 'umowione'; }
      save();
    });
    const cal = h('button', { class: 'btn small', title: t("Dodaj do kalendarza telefonu"), onclick: () => { if (!dates[key]) return toast(t("Najpierw wybierz datę")); addCalendarEvent(mkEvent()); } }, icon('calendar'));
    return { row: h('div', { class: 'date-row' }, field(label, inp), cal), inp };
  };
  const loc = () => cl.address || '';
  const desc = () => [cl.name, cl.phone ? t("tel. {0}", cl.phone) : '', `${fmt(project.rooms.reduce((a, r) => a + roomArea(r), 0))} m²`, project.notes || ''].filter(Boolean).join('\n');
  const survey = dateRow(t("Pomiar / oględziny (data i godzina)"), 'survey', 'datetime-local', () => {
    const b = new Date(dates.survey); return { title: t("Pomiar: {0}", project.name), location: loc(), desc: desc(), begin: b, end: new Date(b.getTime() + 3600e3) };
  });
  const installEvent = () => {
    const s = dates.start || dates.end, e0 = dates.end && dates.end >= s ? dates.end : s;
    const b = new Date(`${s}T00:00`); const e = new Date(`${e0}T00:00`); e.setDate(e.getDate() + 1);
    return { title: t("Montaż: {0}", project.name), location: loc(), desc: desc(), begin: b, end: e, allDay: true };
  };
  let endInp = null;
  const start = dateRow(t("Montaż – początek"), 'start', 'date', installEvent);
  const end = dateRow(t("Montaż – koniec"), 'end', 'date', installEvent);
  endInp = end.inp;
  wrap.append(h('div', { class: 'card form' }, h('div', { class: 'label' }, t("Status i terminy")), field(t("Status"), statusSel), survey.row, h('div', { class: 'row2 dates2' }, start.row, end.row),
    h('div', { class: 'muted small' }, t("Przycisk z kalendarzem otwiera kalendarz telefonu z wypełnionym wydarzeniem (adres, telefon klienta, metraż)."))));

  // ---- umowa
  const cs = contractState(project);
  wrap.append(h('div', { class: 'card' },
    h('div', { class: 'row-between' },
      h('div', {}, h('div', { class: 'label' }, t("Umowa z klientem")),
        h('b', {}, cs === 'signed' ? t("Podpisana ✓ {0}", contractNumber(project)) : cs === 'part' ? t("Brakuje jednego podpisu") : cs === 'draft' ? t("W przygotowaniu") : t("Jeszcze nie ma umowy")),
        h('div', { class: 'muted small' }, t("Sam wybierasz punkty umowy. Zakres i cena są z wyceny, podpisy na ekranie albo na wydruku."))),
      h('button', { class: `btn ${cs === 'none' ? 'primary' : ''}`, onclick: () => app.push(contractScreen(app, project)) }, cs === 'none' ? t("Utwórz") : t("Otwórz")))));

  // ---- postęp montażu
  const prog = h('div', { class: 'card' }, h('div', { class: 'row-between' }, h('div', { class: 'label' }, t("Montaż – plan cięć i postęp")),
    h('button', { class: 'btn small ghost', onclick: () => checklistSheet(project) }, icon('checklist'), h('span', {}, t("Checklista")))));
  let allDone = 0, allTotal = 0;
  for (const r of project.rooms) {
    const { done, total } = roomProgress(r);
    allDone += done; allTotal += total;
    const lay = roomLayout(r).layout;
    const hb = lay && !lay.cutRows?.length;
    prog.append(h('button', { class: 'prog-row', onclick: () => app.push(cutPlanScreen(app, project, r)) },
      h('div', { class: 'row-between' }, h('b', {}, r.name), h('span', { class: 'muted small' }, hb ? t("jodełka – podgląd") : total ? t("{0}/{1} rzędów", done, total) : '—')),
      h('div', { class: 'progress' }, h('div', { class: `bar ${done && done === total ? 'ok' : ''}`, style: { width: `${total ? (done / total) * 100 : 0}%` } })),
      h('span', { class: 'go' }, t("Plan cięć ›"))));
  }
  if (allTotal) prog.querySelector('.label').textContent = t("Montaż – postęp {0}%", Math.round((allDone / allTotal) * 100));
  wrap.append(prog);

  // ---- zdjęcia
  const gal = photoGallery(project);
  wrap.append(h('div', { class: 'card' }, h('div', { class: 'label' }, t("Zdjęcia")), gal.el));

  // ---- odbiór
  const pr = project.protocol;
  wrap.append(h('div', { class: 'card' },
    h('div', { class: 'row-between' },
      h('div', {}, h('div', { class: 'label' }, t("Odbiór robót")),
        h('b', {}, pr?.sigClient ? t("Podpisany ✓ {0}", protoNumber(project)) : pr ? t("Rozpoczęty – brak podpisu klienta") : t("Protokół odbioru")),
        h('div', { class: 'muted small' }, t("Zakres prac, usterki, zdjęcia i podpisy na ekranie → PDF dla klienta."))),
      h('button', { class: 'btn primary', onclick: () => app.push(protocolScreen(app, project)) }, pr ? t("Otwórz") : t("Utwórz")))));
  return { refreshPhotos: gal.refresh };
}
