// Drzwi: kalkulator ościeżnicy (zakres, podcięcie, pianka) i zestawienie do zamówienia u producenta.
import { store } from './store.js';
import { h, icon, sheet, field, numInput, selectInput, toggle, textInput, toast, esc } from './ui.js';
import { fmt } from './geom.js';
import { DOOR_SIZES, DOOR_LEAF_H, DOOR_HOLE_H, FRAME_RANGES, LOCK_TYPES } from './catalog.js';
import { doorHand, roomLayout } from './materials.js';
import { shareText, printHtml } from './bridge.js';
import { DOC_CSS, companyBlock, clientBlock } from './docs.js';
import { t, T, LOC, curLang } from './i18n.js';

export const DOOR_PRODUCERS = [T("Porta"), T("DRE"), T("Pol-Skone"), T("Erkado"), T("Classen"), T("Voster"), T("Intenso"), T("Invado"), T("Radex"), T("Naka")];
export const GLASS = { pelne: T("Pełne"), szyba: T("Przeszklone"), czesc: T("Częściowo przeszklone") };
export const CONSTRUCTION = { przylg: T("Przylgowe"), bezprzylg: T("Bezprzylgowe") };
export const FRAME_TYPES = { reg: T("Regulowana"), stala: T("Stała"), ukryta: T("Ukryta (bezprzylgowa)"), metal: T("Metalowa") };
export const VENT = { brak: T("Bez wentylacji"), tuleje: T("Tuleje wentylacyjne"), podciecie: T("Podcięcie wentylacyjne"), kratka: T("Kratka wentylacyjna") };
const ORDER_KEYS = ['producer', 'model', 'finish', 'glass', 'construction', 'frameType', 'handle', 'insert', 'hinges', 'vent'];

const quarter = (x) => {
  const whole = Math.floor(x), fr = Math.round((x - whole) * 4);
  const f = ['', '¼', '½', '¾'][fr] || '';
  return `${whole || (f ? '' : '0')}${f}`;
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * Kalkulator ościeżnicy dla drzwi `o` w pomieszczeniu `room`.
 * Grubość muru: o.wallMm (najcieńsze miejsce) i o.wallMax (najgrubsze). Otwór zmierzony od wylewki (o.holeW/holeH, cm).
 */
export function frameCalc(room, o, product) {
  const size = DOOR_SIZES[o.size] || DOOR_SIZES[80];
  const wMin = o.wallMm || (room.wallThickness || 12) * 10;
  const wMax = Math.max(wMin, o.wallMax || wMin);
  const floorMm = product ? Math.round((product.t + (room.mat?.underlay ? 2 : 0)) * 10) / 10 : 10;
  const notes = [];
  // --- zakres ościeżnicy regulowanej
  let best = null;
  for (const [a, b] of FRAME_RANGES) {
    if (wMin >= a && wMax <= b) {
      const margin = Math.min(wMin - a, b - wMax);
      if (!best || margin > best.margin) best = { a, b, margin };
    }
  }
  let range;
  if (wMax < 75) { range = null; notes.push({ bad: true, t: t("Mur {0} mm – cieńszy niż najmniejsza ościeżnica regulowana (75 mm). Ościeżnica stała lub nachodząca.", wMax) }); }
  else if (wMax > 315) { range = null; notes.push({ bad: true, t: t("Mur {0} mm – grubszy niż 315 mm. Ościeżnica na zamówienie lub poszerzenie (listwa) do ościeżnicy.", wMax) }); }
  else if (best) {
    range = [best.a, best.b];
    if (best.margin < 3) {
      const atTop = best.b - wMax < 3;
      const alt = FRAME_RANGES.find(([a, b]) => (atTop ? a >= best.b - 1 : b <= best.a + 1) && (atTop ? a <= wMax : b >= wMin));
      notes.push({ bad: true, t: t("Mur na granicy zakresu ({0} mm zapasu). Zmierz jeszcze raz w kilku miejscach{1}. Po glazurze/tynku grubość rośnie.", best.margin, alt ? t(" – ewentualnie zakres {0}–{1} mm", alt[0], alt[1]) : '') });
    } else notes.push({ bad: false, t: t("Zakres pasuje z zapasem {0} mm.", best.margin) });
  } else {
    const r = FRAME_RANGES.find(([a, b]) => wMax >= a && wMax <= b);
    range = r;
    notes.push({ bad: true, t: t("Mur nierówny: {0}–{1} mm (różnica {2} mm) – jeden zakres nie obejmie całości. Weź {3}–{4} mm (na najgrubsze miejsce); w najcieńszym opaska odstanie o ok. {5} mm – wyrównaj tynk albo użyj akrylu.", wMin, wMax, wMax - wMin, r[0], r[1], r[0] - wMin) });
  }
  if (o.bathroom) notes.push({ bad: false, t: t("Łazienka: grubość muru mierz razem z klejem i glazurą.") });

  // --- poziom i podcięcia
  const frameCut = Math.ceil(floorMm + 1);
  const curGap = o.curGapMm ?? 8;
  const leafCut = Math.max(0, Math.ceil(floorMm + 6 - curGap));
  // --- otwór i pianka
  const frameOuterW = size.holeW[0] - 2.5; // cm, zewnętrzny wymiar ościeżnicy (orientacyjnie)
  const holeW = o.holeW || size.holeW[0] + 1;
  const holeHfin = o.holeH ? o.holeH - floorMm / 10 : DOOR_HOLE_H[0] + 1;
  const gapSide = (holeW - frameOuterW) / 2;
  const gapTop = holeHfin - 206;
  const gS = clamp(gapSide, 0.8, 4), gT = clamp(gapTop, 0.8, 6);
  const liters = ((2 * 205 * gS) + (frameOuterW * gT)) * (wMax / 10) * 0.6 / 1000 * 1.6;
  const cans = Math.max(0.25, Math.ceil((liters / 35) * 4) / 4);
  if (o.holeW && gapSide > 3) notes.push({ bad: true, t: t("Szczelina boczna ok. {0} cm – za duża na samą piankę. Zwęź otwór (płyta/kantówka) albo większe drzwi.", fmt(gapSide, 1)) });
  if (o.holeH && gapTop > 5) notes.push({ bad: true, t: t("Nad ościeżnicą zostanie ok. {0} cm – wypełnij przed piankowaniem (nadproże z płyty).", fmt(gapTop, 1)) });
  return {
    size, wMin, wMax, floorMm,
    range, rangeText: range ? t("{0}–{1} mm", range[0], range[1]) : t("niestandardowa"),
    frameCut, leafCut, curGap,
    gapSide, gapTop, foam: { liters, cans, cansText: quarter(cans) },
    level: t("Ościeżnicę ustaw na poziomie gotowej podłogi: podkładki {0} mm pod nogi (panel + podkład) albo montuj po ułożeniu podłogi.", fmt(floorMm, 1)),
    notes,
  };
}

/** Wynik kalkulatora jako elementy DOM (do okna drzwi i do narzędzi). */
export function frameCalcView(fc, o) {
  const row = (l, v) => h('div', {}, `${l}: `, h('b', {}, v));
  return [
    row(t("Ościeżnica regulowana"), `${fc.rangeText}${fc.wMax !== fc.wMin ? t(" (mur {0}–{1} mm)", fc.wMin, fc.wMax) : t(" (mur {0} mm)", fc.wMin)}`),
    row(t("Skrzydło"), t("{0} × {1} mm", fc.size.leaf, DOOR_LEAF_H)),
    row(t("Otwór w murze"), t("{0}–{1} × {2}–{3} cm od wylewki", fc.size.holeW[0], fc.size.holeW[1], fmt(DOOR_HOLE_H[0] + fc.floorMm / 10, 1), fmt(DOOR_HOLE_H[1] + fc.floorMm / 10, 1))),
    row(t("Podłoga pod drzwiami"), t("{0} mm (panel + podkład)", fmt(fc.floorMm, 1))),
    o.install !== false ? h('div', { class: 'muted small' }, fc.level) : null,
    o.undercut ? row(t("Podcięcie ościeżnicy"), t("{0} mm od wylewki", fc.frameCut)) : null,
    o.undercut && !o.install ? row(t("Podcięcie skrzydła"), fc.leafCut ? t("{0} mm (teraz szczelina {1} mm → zostanie ok. 6 mm)", fc.leafCut, fc.curGap) : t("niepotrzebne")) : null,
    o.install !== false ? row(t("Pianka niskoprężna"), t("ok. {0} 750 ml (≈{1} l) + 3 rozpórki", fc.foam.cans === 1 ? '1 puszka' : t("{0} puszki", fc.foam.cansText), fmt(fc.foam.liters, 0))) : null,
    ...fc.notes.map((c) => h('div', { class: c.bad ? 'bad' : 'ok' }, `${c.bad ? '⚠' : '✓'} ${c.t}`)),
  ].filter(Boolean);
}

// ---------------- zestawienie do zamówienia ----------------

function effOrder(project, o) {
  const d = project.doorDefaults || {};
  const own = o.order || {};
  const e = {};
  for (const k of ORDER_KEYS) e[k] = (own[k] ?? '') !== '' ? own[k] : (d[k] ?? '');
  if (!e.frameType) e.frameType = 'reg';
  if (!e.construction) e.construction = 'przylg';
  if (!e.glass) e.glass = 'pelne';
  if (!e.vent) e.vent = o.bathroom ? 'tuleje' : 'brak';
  return e;
}

export function doorRows(project) {
  const rows = [];
  for (const r of project.rooms) for (const o of r.openings) {
    if (o.type !== 'door' || !o.install) continue;
    const product = roomLayout(r).product;
    const fc = frameCalc(r, o, product);
    const e = effOrder(project, o);
    rows.push({
      room: r, o, fc, e,
      hand: t(doorHand(r, o)), handKey: doorHand(r, o),
      lock: t(LOCK_TYPES[o.lock] || LOCK_TYPES.klucz),
      frame: e.frameType === 'reg' ? `${t(FRAME_TYPES.reg)} ${fc.rangeText}` : t("{0} (mur {1} mm)", t(FRAME_TYPES[e.frameType]), fc.wMax),
    });
  }
  rows.forEach((x, i) => { x.no = i + 1; });
  return rows;
}

const descParts = (x) => [
  [x.e.producer, x.e.model].filter(Boolean).join(' ') || t("model do ustalenia"),
  x.e.finish, t(GLASS[x.e.glass]), t(CONSTRUCTION[x.e.construction]),
].filter(Boolean);
const groupKey = (x) => JSON.stringify([x.o.size, x.hand, x.e.producer, x.e.model, x.e.finish, x.e.glass, x.e.construction, x.frame, x.o.lock, x.e.handle, x.e.insert, x.e.vent, x.e.hinges]);

export function groupDoors(rows) {
  const m = new Map();
  for (const x of rows) {
    const k = groupKey(x);
    if (!m.has(k)) m.set(k, { x, n: 0, nos: [] });
    const g = m.get(k); g.n++; g.nos.push(x.no);
  }
  return [...m.values()];
}

export function doorsOrderText(project) {
  const rows = doorRows(project);
  const c = project.client || {};
  let tv = t("ZAMÓWIENIE DRZWI – {0}{1}\n", project.name, c.address ? t("\nAdres: {0}", c.address) : '');
  if (!rows.length) return t("{0}\nBrak drzwi oznaczonych do montażu.\n", tv);
  for (const x of rows) {
    tv += t("\n{0}. {1}: drzwi „{2}” {3}\n", x.no, x.room.name, x.o.size, x.hand.toUpperCase());
    tv += `   ${descParts(x).join(' · ')}\n`;
    tv += t("   Ościeżnica: {0}{1}\n", x.frame, x.e.frameType === 'reg' ? t(" (mur {0} mm)", x.fc.wMin === x.fc.wMax ? x.fc.wMin : `${x.fc.wMin}–${x.fc.wMax}`) : '');
    tv += `   ${x.lock}${x.e.insert && x.o.lock === 'wkladka' ? t(" – wkładka {0}", x.e.insert) : ''}${x.e.handle ? t(" · klamka: {0}", x.e.handle) : ''}${x.e.hinges ? t(" · zawiasy: {0}", x.e.hinges) : ''}\n`;
    if (x.e.vent !== 'brak') tv += `   ${t(VENT[x.e.vent])}\n`;
    if (x.o.holeW || x.o.holeH) tv += t("   Otwór zmierzony: {0} × {1} cm (od wylewki)\n", x.o.holeW || '?', x.o.holeH || '?');
    if (x.o.note) tv += t("   Uwagi: {0}\n", x.o.note);
  }
  const groups = groupDoors(rows);
  tv += t("\nRAZEM: {0} kpl.\n", rows.length);
  for (const g of groups) tv += t("• {0} × „{1}” {2} – {3}, {4}, {5}{6} (poz. {7})\n", g.n, g.x.o.size, g.x.hand, descParts(g.x).join(', '), g.x.frame, g.x.lock, g.x.e.handle ? t(", klamka {0}", g.x.e.handle) : '', g.nos.join(', '));
  tv += t("\nStrona drzwi: patrząc od strony otwierania (skrzydło na siebie) – zawiasy po lewej = lewe.");
  return tv;
}

export function doorsOrderHtml(project) {
  const rows = doorRows(project);
  const s = store.settings;
  const today = new Date().toLocaleDateString(LOC());
  const body = rows.map((x) => `<tr><td>${x.no}</td><td>${esc(x.room.name)}</td><td><b>„${x.o.size}”</b><br><small>${x.fc.size.leaf}×${DOOR_LEAF_H}</small></td>
    <td><span class="badge">${x.hand.toUpperCase()}</span></td><td>${esc(descParts(x).join(' · '))}</td>
    <td>${esc(x.frame)}<br><small>${t("mur {0} mm", x.fc.wMin === x.fc.wMax ? x.fc.wMin : `${x.fc.wMin}–${x.fc.wMax}`)}</small></td>
    <td>${esc(x.lock)}${x.e.insert && x.o.lock === 'wkladka' ? `<br><small>${t("wkładka {0}", esc(x.e.insert))}</small>` : ''}</td>
    <td>${esc(x.e.handle || '—')}${x.e.hinges ? `<br><small>${t("zawiasy: {0}", esc(x.e.hinges))}</small>` : ''}</td>
    <td>${x.e.vent !== 'brak' ? esc(t(VENT[x.e.vent])) : '—'}${x.o.holeW || x.o.holeH ? `<br><small>${t("otwór {0}×{1} cm", x.o.holeW || '?', x.o.holeH || '?')}</small>` : ''}${x.o.note ? `<br><small>${esc(x.o.note)}</small>` : ''}</td></tr>`).join('');
  const groups = groupDoors(rows).map((g) => `<tr><td class="n"><b>${g.n} ×</b></td><td>„${g.x.o.size}” ${g.x.hand}</td><td>${esc(descParts(g.x).join(', '))}</td><td>${esc(g.x.frame)}</td><td>${esc(g.x.lock)}${g.x.e.handle ? t(", klamka {0}", esc(g.x.e.handle)) : ''}</td><td class="muted">${t("poz. {0}", g.nos.join(', '))}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="${curLang()}"><head><meta charset="utf-8"><title>${t("Zamówienie drzwi")}</title><style>${DOC_CSS} td small{color:#666} table{font-size:11px}</style></head><body>
  <div class="top"><div><h1>${t("Zamówienie drzwi")}</h1><div class="muted">${esc(project.name)} · ${today}</div></div><div class="box">${companyBlock(s)}</div></div>
  <h2>${t("Inwestycja")}</h2><div>${clientBlock(project)}</div>
  <h2>${t("Pozycje ({0} kpl.)", rows.length)}</h2>
  <table><thead><tr><th>#</th>${[t("Pomieszczenie"), t("Rozmiar"), t("Strona"), t("Model / kolor"), t("Ościeżnica"), t("Zamek"), t("Klamka"), t("Wentylacja / uwagi")].map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${body || `<tr><td colspan="9">${t("Brak drzwi oznaczonych do montażu.")}</td></tr>`}</tbody></table>
  <h2>${t("Zestawienie zbiorcze")}</h2><table><tbody>${groups}</tbody></table>
  <p class="muted">${t("Strona drzwi wg PN: patrząc od strony otwierania (skrzydło otwiera się na patrzącego) – zawiasy po lewej = drzwi lewe. Wymiary otworów orientacyjne – obowiązują tolerancje producenta.")}</p>
  </body></html>`;
}

/** Okno szczegółów zamówienia jednych drzwi (nadpisuje ustawienia wspólne). */
export function doorOrderSheet(project, room, o, onDone) {
  const ord = o.order || (o.order = {});
  const d = project.doorDefaults || {};
  const save = () => { store.touch(project); };
  const sel = (key, map, label) => field(label, selectInput([['', t("wspólne ({0})", map[d[key]] || '—')], ...Object.entries(map)], ord[key] ?? '', (v) => { ord[key] = v; save(); }));
  const txt = (key, label, ph) => field(label, textInput(ord[key], (v) => { ord[key] = v; save(); }, d[key] ? t("wspólne: {0}", d[key]) : ph));
  // grubość muru tego otworu (te same pola co w oknie drzwi na planie) – od niej zależy zakres ościeżnicy
  const wallDef = (room.wallThickness || 12) * 10;
  const rangeInfo = h('div', { class: 'muted small' });
  const updRange = () => {
    const fc = frameCalc(room, o, roomLayout(room).product);
    rangeInfo.textContent = t("Ościeżnica regulowana: {0}", fc.rangeText);
  };
  const body = h('div', { class: 'form' },
    h('div', { class: 'muted small' }, t("Puste pola = ustawienia wspólne dla wszystkich drzwi w zleceniu.")),
    h('div', { class: 'row2' },
      field(t("Mur – najcieńsze miejsce"), numInput(o.wallMm || wallDef, (v) => { o.wallMm = v || null; updRange(); save(); }, { unit: 'mm' })),
      field(t("Mur – najgrubsze miejsce"), numInput(o.wallMax || o.wallMm || wallDef, (v) => { o.wallMax = v || null; updRange(); save(); }, { unit: 'mm' }))),
    rangeInfo,
    h('div', { class: 'row2' }, txt('producer', t("Producent"), t("np. Porta")), txt('model', t("Model"), t("np. Focus 1"))),
    h('div', { class: 'row2' }, txt('finish', t("Kolor / okleina"), t("np. dąb naturalny")), sel('glass', GLASS, t("Przeszklenie"))),
    h('div', { class: 'row2' }, sel('construction', CONSTRUCTION, t("Konstrukcja")), sel('frameType', FRAME_TYPES, t("Ościeżnica"))),
    h('div', { class: 'row2' }, txt('handle', t("Klamka"), t("model / kolor")), txt('hinges', t("Zawiasy"), t("np. czarne"))),
    h('div', { class: 'row2' },
      field(t("Zamek"), selectInput(Object.entries(LOCK_TYPES), o.lock, (v) => { o.lock = v; save(); })),
      txt('insert', t("Wkładka (przy zamku na wkładkę)"), t("np. 30/35"))),
    sel('vent', VENT, t("Wentylacja")),
    field(t("Uwagi do zamówienia"), textInput(o.note, (v) => { o.note = v; save(); }, t("np. próg, kolor ościeżnicy inny niż skrzydło"))));
  updRange();
  sheet(t("Drzwi – {0}", room.name), body, { actions: [{ label: t("Gotowe"), primary: true }], onClose: () => onDone && onDone() });
}

function defaultsSheet(project, onDone) {
  const d = project.doorDefaults || (project.doorDefaults = {});
  const save = () => store.touch(project);
  const txt = (key, label, ph) => field(label, textInput(d[key], (v) => { d[key] = v; save(); }, ph));
  const sel = (key, map, label, def) => field(label, selectInput(Object.entries(map), d[key] || def, (v) => { d[key] = v; save(); }));
  const prodInp = textInput(d.producer, (v) => { d.producer = v; save(); }, t("np. Porta"));
  prodInp.setAttribute('list', 'door-producers');
  const body = h('div', { class: 'form' },
    h('datalist', { id: 'door-producers' }, DOOR_PRODUCERS.map((p) => h('option', { value: p }))),
    h('div', { class: 'row2' }, field(t("Producent"), prodInp), txt('model', t("Model"), t("np. Focus 1"))),
    h('div', { class: 'row2' }, txt('finish', t("Kolor / okleina"), t("np. dąb naturalny")), sel('glass', GLASS, t("Przeszklenie"), 'pelne')),
    h('div', { class: 'row2' }, sel('construction', CONSTRUCTION, t("Konstrukcja"), 'przylg'), sel('frameType', FRAME_TYPES, t("Ościeżnica"), 'reg')),
    h('div', { class: 'row2' }, txt('handle', t("Klamka"), t("model / kolor")), txt('hinges', t("Zawiasy"), t("np. srebrne"))),
    txt('insert', t("Wkładka (gdy zamek na wkładkę)"), t("np. 30/35")));
  sheet(t("Wspólne dla wszystkich drzwi"), body, { actions: [{ label: t("Gotowe"), primary: true }], onClose: () => onDone && onDone() });
}

/** Ekran: zestawienie drzwi do zamówienia. */
export function doorsOrderScreen(app, project) {
  const list = h('div', { class: 'scroll pad doors-order' });
  const el = h('div', { class: 'screen' },
    h('header', { class: 'appbar' },
      h('button', { class: 'icon-btn', 'aria-label': t("Wstecz"), onclick: () => app.back() }, icon('back')),
      h('div', { class: 'title-wrap' }, h('div', { class: 'title' }, t("Drzwi do zamówienia")), h('div', { class: 'subtitle' }, project.name)),
      h('button', { class: 'icon-btn', 'aria-label': t("Udostępnij"), onclick: () => shareText(t("Zamówienie drzwi"), doorsOrderText(project)) }, icon('share'))),
    h('main', { class: 'content' }, list));

  function render() {
    list.innerHTML = '';
    const rows = doorRows(project);
    const d = project.doorDefaults || {};
    list.append(h('div', { class: 'card' },
      h('div', { class: 'row-between' }, h('h3', {}, t("Wspólne dla wszystkich")), h('button', { class: 'btn small', onclick: () => defaultsSheet(project, render) }, t("Ustaw"))),
      h('div', { class: 'muted' }, [[d.producer, d.model].filter(Boolean).join(' '), d.finish, GLASS[d.glass], CONSTRUCTION[d.construction], d.frameType ? t("ościeżnica {0}", FRAME_TYPES[d.frameType].toLowerCase()) : '', d.handle ? t("klamka {0}", d.handle) : ''].filter(Boolean).join(' · ') || t("Producent, model, kolor, klamka – ustaw raz, przejdą na wszystkie drzwi."))));
    if (!rows.length) {
      list.append(h('div', { class: 'card' }, h('p', { class: 'muted' }, t("Brak drzwi do montażu. Dodaj drzwi na planie pomieszczenia i zaznacz „Montuję te drzwi”."))));
      return;
    }
    for (const x of rows) {
      const bad = x.fc.notes.filter((n) => n.bad);
      list.append(h('div', { class: 'card door-card' },
        h('div', { class: 'row-between' },
          h('div', {}, h('b', {}, `${x.no}. ${x.room.name}`), h('div', { class: 'muted small' }, t("„{0}” · {1}×{2} mm", x.o.size, x.fc.size.leaf, DOOR_LEAF_H))),
          h('span', { class: `hand-badge ${x.handKey === 'lewe' ? 'l' : 'p'}` }, x.hand.toUpperCase())),
        h('div', {}, descParts(x).join(' · ')),
        h('div', { class: 'muted small' }, t("Ościeżnica: {0} · mur {1} mm", x.frame, x.fc.wMin === x.fc.wMax ? x.fc.wMin : `${x.fc.wMin}–${x.fc.wMax}`)),
        h('div', { class: 'muted small' }, [x.lock, x.e.handle ? t("klamka {0}", x.e.handle) : '', x.e.vent !== 'brak' ? VENT[x.e.vent] : ''].filter(Boolean).join(' · ')),
        ...bad.map((n) => h('div', { class: 'bad small' }, `⚠ ${n.t}`)),
        h('div', { class: 'act-row' }, h('button', { class: 'btn small', onclick: () => doorOrderSheet(project, x.room, x.o, render) }, t("Szczegóły")))));
    }
    const groups = groupDoors(rows);
    list.append(h('div', { class: 'card' }, h('h3', {}, t("Razem: {0} kpl.", rows.length)),
      ...groups.map((g) => h('div', { class: 'sum-row' }, h('b', {}, `${g.n} ×`), ` „${g.x.o.size}” ${g.x.hand} – ${descParts(g.x).join(', ')} · ${g.x.frame} · ${g.x.lock}`)),
      h('div', { class: 'act-row' },
        h('button', { class: 'btn primary', onclick: () => shareText(t("Zamówienie drzwi"), doorsOrderText(project)) }, icon('share'), t(" Wyślij")),
        h('button', { class: 'btn', onclick: () => printHtml(doorsOrderHtml(project), t("Zamówienie drzwi {0}", project.name)) }, icon('list'), t(" PDF")))));
  }
  render();
  return { el, onShow: render };
}

/** Karta kalkulatora w narzędziach. */
export function frameCalcCard() {
  const st = { size: 80, wMin: 120, wMax: 125, panel: 8, underlay: true, holeW: null, holeH: null, install: true, undercut: false, curGap: 8 };
  const out = h('div', { class: 'calc-out' });
  const run = () => {
    const room = { wallThickness: st.wMin / 10, mat: { underlay: st.underlay } };
    const o = { size: st.size, wallMm: st.wMin, wallMax: st.wMax, holeW: st.holeW, holeH: st.holeH, install: st.install, undercut: st.undercut, curGapMm: st.curGap };
    const fc = frameCalc(room, o, { t: st.panel });
    out.innerHTML = '';
    out.append(h('div', { class: 'result' }, ...frameCalcView(fc, o)));
  };
  const card = h('div', { class: 'card' }, h('h3', {}, t("Kalkulator ościeżnicy i podcięcia")),
    h('div', { class: 'row3' },
      field(t("Drzwi"), selectInput(Object.keys(DOOR_SIZES).map((k) => [k, `„${k}”`]), st.size, (v) => { st.size = +v; run(); })),
      field(t("Mur – najcieńsze"), numInput(st.wMin, (v) => { st.wMin = v || 0; run(); }, { unit: 'mm' })),
      field(t("Mur – najgrubsze"), numInput(st.wMax, (v) => { st.wMax = v || 0; run(); }, { unit: 'mm' }))),
    h('div', { class: 'row3' },
      field(t("Panel"), numInput(st.panel, (v) => { st.panel = v || 0; run(); }, { unit: 'mm', step: 0.5 })),
      field(t("Otwór szer."), numInput(st.holeW, (v) => { st.holeW = v; run(); }, { unit: 'cm', step: 0.1 })),
      field(t("Otwór wys. (od wylewki)"), numInput(st.holeH, (v) => { st.holeH = v; run(); }, { unit: 'cm', step: 0.1 }))),
    toggle(t("Podkład 2 mm"), st.underlay, (v) => { st.underlay = v; run(); }),
    toggle(t("Nowe drzwi (montaż ościeżnicy)"), st.install, (v) => { st.install = v; run(); }),
    toggle(t("Podcinam istniejącą ościeżnicę/skrzydło"), st.undercut, (v) => { st.undercut = v; run(); }),
    out,
    h('div', { class: 'muted small' }, t("Wartości orientacyjne – tolerancje otworu i zakresy podaje producent drzwi.")));
  run();
  return card;
}
