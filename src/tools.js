// Narzędzia montera: kalkulatory, poradnik, checklisty.
import { store } from './store.js';
import { h, icon, sheet, field, numInput, selectInput, toggle, segmented } from './ui.js';
import { fmt } from './geom.js';
import { PRODUCTS, pcsPerPack } from './catalog.js';
import { frameCalcCard } from './doors.js';
import { t, T } from './i18n.js';

export const CHECKLIST = [
  [T("Przed montażem podłogi"), [
    ['cm', T("Pomiar wilgotności podłoża metodą CM: cementowe ≤ 2,0% (z ogrzewaniem ≤ 1,8%), anhydrytowe ≤ 0,5% (≤ 0,3%)")],
    ['flat', T("Równość podłoża – zwykle maks. 2 mm na 1 m (wg instrukcji producenta)")],
    ['clean', T("Podłoże czyste, odkurzone, nośne, bez pęknięć")],
    ['acclim', T("Aklimatyzacja paczek w pomieszczeniu min. 48 h (nierozpakowane, poziomo)")],
    ['climate', T("Temperatura ≥ 15–18 °C, wilgotność powietrza ok. 40–65%")],
    ['batch', T("Sprawdzenie numeru partii/dekoru na wszystkich paczkach")],
    ['heating', T("Ogrzewanie podłogowe: protokół wygrzewania, obniżona temperatura na czas montażu")],
    ['frames', T("Ościeżnice podcięte pod grubość podłogi z podkładem")],
    ['foil', T("Folia PE na podłożu mineralnym – zakład min. 20 cm, wywinięcie na ściany")],
  ]],
  [T("W trakcie montażu"), [
    ['gap', T("Dylatacja 8–10 mm przy ścianach, rurach, ościeżnicach, progach (kliny)")],
    ['rows', T("Pierwszy rząd prosty – sprawdzić sznurkiem/laserem, pióro od ściany odcięte")],
    ['stagger', T("Przesunięcie łączeń krótkich boków min. 30 cm (wg producenta)")],
    ['pieces', T("Ostatni rząd i kawałki nie węższe/krótsze niż zalecane minimum")],
    ['doors', T("Przerwa dylatacyjna w drzwiach + listwa progowa / przejściowa")],
    ['pipes', T("Otwory na rury o 2 cm większe od średnicy + rozety")],
    ['damage', T("Kontrola paneli przed ułożeniem (wady, uszkodzenia zamków)")],
  ]],
  [T("Drzwi"), [
    ['dmeasure', T("Otwór zmierzony w 3 miejscach szer. i 2 miejscach wys. od poziomu gotowej podłogi")],
    ['dwall', T("Grubość muru zmierzona w kilku miejscach → zakres ościeżnicy regulowanej")],
    ['dhand', T("Kierunek otwierania (lewe/prawe) potwierdzony z klientem")],
    ['dbath', T("Łazienka: tuleje wentylacyjne lub podcięcie (min. 220 cm²)")],
    ['dfoam', T("Pianka niskoprężna do ościeżnic + rozpórki na czas wiązania")],
    ['dlevel', T("Pion, poziom i przekątne ościeżnicy sprawdzone przed piankowaniem")],
  ]],
  [T("Odbiór"), [
    ['skirt', T("Listwy zamontowane, narożniki i zaślepki, silikon/akryl tam gdzie trzeba")],
    ['photos', T("Zdjęcia po montażu (dokumentacja)")],
    ['spare', T("Pozostawienie klientowi zapasowych paneli i instrukcji pielęgnacji")],
    ['protocol', T("Protokół odbioru podpisany, rozliczenie")],
  ]],
];

export function checklistSheet(project) {
  const st = project.checklist || (project.checklist = {});
  const body = h('div', {});
  const done = () => CHECKLIST.reduce((a, [, items]) => a + items.filter(([k]) => st[k]).length, 0);
  const total = CHECKLIST.reduce((a, [, items]) => a + items.length, 0);
  const prog = h('div', { class: 'progress' }, h('div', { class: 'bar', style: { width: `${(done() / total) * 100}%` } }));
  const cnt = h('div', { class: 'muted small' }, `${done()} / ${total}`);
  body.append(prog, cnt);
  for (const [title, items] of CHECKLIST) {
    body.append(h('h4', {}, title));
    for (const [k, txt] of items) {
      body.append(h('label', { class: 'check' }, h('input', {
        type: 'checkbox', checked: !!st[k], onchange: (e) => {
          st[k] = e.target.checked; store.touch(project);
          prog.firstChild.style.width = `${(done() / total) * 100}%`; cnt.textContent = `${done()} / ${total}`;
        },
      }), h('span', {}, txt)));
    }
  }
  body.append(h('p', { class: 'muted small' }, t("Wartości są typowe – zawsze obowiązuje instrukcja montażu producenta.")));
  sheet(t("Checklista montera"), body, { wide: true, full: true });
}

function calcCard(title, inputs, compute) {
  const out = h('div', { class: 'calc-out' });
  const run = () => { out.innerHTML = ''; out.append(...[].concat(compute())); };
  const card = h('div', { class: 'card' }, h('h3', {}, title), ...inputs(run), out);
  run();
  return card;
}

export function toolsScreen(app) {
  const wrap = h('div', { class: 'scroll pad' });
  // 1. paczki
  const pk = { m2: 25, pack: 2.131, waste: 7 };
  wrap.append(calcCard(t("Ile paczek?"), (run) => [
    h('div', { class: 'row3' },
      field(t("Powierzchnia"), numInput(pk.m2, (v) => { pk.m2 = v || 0; run(); }, { unit: 'm²', step: 0.01 })),
      field(t("W paczce"), numInput(pk.pack, (v) => { pk.pack = v || 1; run(); }, { unit: 'm²', step: 0.001 })),
      field(t("Odpad"), numInput(pk.waste, (v) => { pk.waste = v || 0; run(); }, { unit: '%' }))),
    h('div', { class: 'muted small' }, t("Typowo: prosto 5–8%, ukos 10–15%, jodełka 10–15%."))],
  () => { const n = Math.ceil((pk.m2 * (1 + pk.waste / 100)) / pk.pack); return h('div', { class: 'result' }, h('b', {}, t("{0} paczek", n)), ` = ${fmt(n * pk.pack)} m²`); }));
  // 2. wylewka
  const wl = { m2: 20, mm: 5, bag: 25, kgmm: 1.6 };
  wrap.append(calcCard(t("Masa samopoziomująca"), (run) => [
    h('div', { class: 'row2' },
      field(t("Powierzchnia"), numInput(wl.m2, (v) => { wl.m2 = v || 0; run(); }, { unit: 'm²' })),
      field(t("Średnia grubość"), numInput(wl.mm, (v) => { wl.mm = v || 0; run(); }, { unit: 'mm' }))),
    h('div', { class: 'row2' },
      field(t("Zużycie"), numInput(wl.kgmm, (v) => { wl.kgmm = v || 1.6; run(); }, { unit: t("kg/m²/mm"), step: 0.1 })),
      field(t("Worek"), numInput(wl.bag, (v) => { wl.bag = v || 25; run(); }, { unit: 'kg' })))],
  () => { const kg = wl.m2 * wl.mm * wl.kgmm; return h('div', { class: 'result' }, h('b', {}, t("{0} worków", Math.ceil(kg / wl.bag))), t(" ({0} kg) · grunt ok. {1} l", fmt(kg, 0), fmt(wl.m2 * 0.15, 1))); }));
  // 3. wilgotność
  const wg = { type: 'cem', heat: false, cm: 1.8 };
  wrap.append(calcCard(t("Wilgotność podłoża (CM)"), (run) => [
    h('div', { class: 'row2' },
      field(t("Podłoże"), selectInput([['cem', t("Cementowe")], ['anh', t("Anhydrytowe")]], wg.type, (v) => { wg.type = v; run(); })),
      field(t("Pomiar CM"), numInput(wg.cm, (v) => { wg.cm = v ?? 0; run(); }, { unit: '%', step: 0.1 }))),
    toggle(t("Ogrzewanie podłogowe"), wg.heat, (v) => { wg.heat = v; run(); })],
  () => {
    const lim = wg.type === 'cem' ? (wg.heat ? 1.8 : 2.0) : (wg.heat ? 0.3 : 0.5);
    const ok = wg.cm <= lim;
    return h('div', { class: `result ${ok ? 'ok' : 'bad'}` }, h('b', {}, ok ? t("✓ Można układać") : t("✗ Za mokro – suszyć")), t(" (limit {0}% CM – typowa wartość, sprawdź u producenta)", fmt(lim, 1)));
  }));
  // 4. drzwi – kalkulator ościeżnicy, podcięcia i pianki
  wrap.append(frameCalcCard());
  // 5. listwy
  const ls = { per: 18, doors: 1, len: 240 };
  wrap.append(calcCard(t("Listwy przypodłogowe"), (run) => [
    h('div', { class: 'row3' },
      field(t("Obwód"), numInput(ls.per, (v) => { ls.per = v || 0; run(); }, { unit: 'm', step: 0.01 })),
      field(t("Drzwi (×90 cm)"), numInput(ls.doors, (v) => { ls.doors = v || 0; run(); })),
      field(t("Długość listwy"), numInput(ls.len, (v) => { ls.len = v || 240; run(); }, { unit: 'cm' })))],
  () => { const m = Math.max(0, ls.per - ls.doors * 0.9); const n = Math.ceil((m * 1.08) / (ls.len / 100)); return h('div', { class: 'result' }, h('b', {}, t("{0} szt.", n)), t(" ({0} mb + 8% na docinki) · klipsy ok. {1} szt.", fmt(m), Math.ceil(m / 0.5))); }));
  // 6. jednostki
  const un = { l: 1380, w: 193, pcs: 8 };
  wrap.append(calcCard(t("Paczka: sztuki ↔ m²"), (run) => [
    h('div', { class: 'row3' },
      field(t("Długość"), numInput(un.l, (v) => { un.l = v || 1; run(); }, { unit: 'mm' })),
      field(t("Szerokość"), numInput(un.w, (v) => { un.w = v || 1; run(); }, { unit: 'mm' })),
      field(t("Sztuk w paczce"), numInput(un.pcs, (v) => { un.pcs = v || 1; run(); })))],
  () => h('div', { class: 'result' }, t("Paczka = "), h('b', {}, `${fmt((un.l * un.w * un.pcs) / 1e6, 3)} m²`), t(" · 1 panel = {0} m²", fmt((un.l * un.w) / 1e6, 4)))));
  // poradnik
  wrap.append(h('div', { class: 'card' }, h('h3', {}, t("Poradnik – jak dobrać kierunek układania")),
    h('ul', { class: 'reasons' },
      h('li', {}, t("Najczęściej: panele równolegle do padania światła z głównego okna – łączenia są mniej widoczne.")),
      h('li', {}, t("Wąskie i długie pomieszczenia (korytarz): wzdłuż dłuższego boku.")),
      h('li', {}, t("Kilka pomieszczeń z ciągłą podłogą: jeden kierunek w całym mieszkaniu, dylatacje w drzwiach.")),
      h('li', {}, t("Ostatni rząd węższy niż ok. 5 cm (lub 1/3 szerokości) – przytnij pierwszy rząd, żeby oba były równe.")),
      h('li', {}, t("Jodełka: oś „zygzaka” wzdłuż dłuższej osi pomieszczenia, wycentrowana.")),
      h('li', {}, t("Na legarach / deskach podłogowych: panele w poprzek starych desek.")))));
  wrap.append(h('button', { class: 'btn block', onclick: () => checklistSheet({ checklist: {} }) }, t("Checklista montera (podgląd)")));
  return wrap;
}
