// Ekran zlecenia: pomieszczenia i zakładki Plan / Podłoga / 3D / Materiały / Wycena.
import { roomArea, OBSTACLE_TYPES, newObstacle, drillDia } from './obstacles.js';
import { frameCalc, frameCalcView, doorOrderSheet, doorsOrderScreen } from './doors.js';
import { store } from './store.js';
import {
  h, icon, icLabel, plural, sheet, toast, confirmDlg, numberDlg, textDlg, field, numInput, textInput, selectInput, toggle, segmented,
} from './ui.js';
import { PlanEditor } from './plan2d.js';
import { View3D } from './view3d.js';
import {
  PRODUCTS, DECORS, PATTERNS, FLOOR_TYPES, FURNITURE, furnitureDef, furnElev, productById, decorById, pcsPerPack, DOOR_SIZES, LOCK_TYPES, RULE_NAMES,
  FLOOR_KINDS, kindOfPattern, productKinds, SIZE_PRESETS, GENERIC_DECORS, isRealDecor, decorAllowed,
} from './catalog.js';
import { SKIRTINGS, roomSkirting, skirtingLabel, colorHex, WALL_COLORS, wallColorName, DOOR_DB, doorProducer, doorColors, doorHex, doorStyle } from './finishes.js';
import { suggestLayout, effectiveRules } from './layout.js';
import { roomLayout, invalidateLayout, roomMaterials, projectQuote, money, doorInfo, round2, patternName, alignMaster, lineName, noSkirtWall, noSkirtLabel, thresholdText } from './materials.js';
import { perUnit, curSym, currency } from './currency.js';

/** Stawki VAT w wycenie: polskie przy PLN, inne waluty – typowe stawki UE/UK; zawsze z bieżącą. */
function vatOptions(cur) {
  const o = currency() === 'PLN'
    ? [[8, t("8% (lokal mieszk.)")], [23, '23%'], ['zw', t("zwolniony")]]
    : [[0, '0%'], [5, '5%'], [19, '19%'], [20, '20%'], [21, '21%'], [23, '23%']];
  if (cur != null && !o.some(([v]) => v === cur)) o.unshift([cur, cur === 'zw' ? t("zwolniony") : `${cur}%`]);
  return o;
}
import {
  setWallLength, splitWall, deleteVertex, normalizeRoom, applyTemplate, TEMPLATES, buildFromWalls, newOpening, wallLen, clampOpenings, moveRoomToOrigin, toggleNoSkirt,
} from './roomops.js';
import { area, fmt, uid, interiorAngle, isSelfIntersecting, bbox, centroid, pointInPolygon, dist } from './geom.js';
import { swatch, lazySwatch } from './textures.js';
import { projectMaterials } from './shopping.js';
import { newRoom } from './store.js';
import { quoteHtml, quoteText, shoppingText, doorsText, installCardHtml } from './docs.js';
import { printHtml, shareText, saveFile, canvasToBlob, vibrate } from './bridge.js';
import { checklistSheet } from './tools.js';
import { cutPlanScreen } from './cutplan.js';
import { renderJob, projectDates, STATUS } from './jobTab.js';
import { protocolScreen } from './protocol.js';
import { contractScreen } from './contract.js';
import { deleteProjectPhotos } from './photos.js';
import { ensurePlaced, sharedWalls } from './place.js';
import { isDark, onTheme } from './theme.js';
import { onMeasure, bleAvailable, bleQuick, ble, onBle } from './measure.js';
import { ApartmentEditor, autoArrange, linkOpenings } from './apartment.js';
import { syncDot } from './account.js';
import { projectTour, askReview } from './help.js';
import { thumbStyle } from './assets.js';
import { t, T, tr } from './i18n.js';

/** Podgląd wyceny dla montera: co, ile i za ile + suma całości (bez wysyłania gdziekolwiek). */
export function quotePreviewSheet(project) {
  const q = projectQuote(project);
  const line = (it) => h('div', { class: 'qline' },
    h('span', {}, lineName(it), h('small', {}, `${fmt(it.qty, it.qty % 1 ? 2 : 0)} ${t(it.unit)} × ${money(it.price)}`)),
    h('b', {}, money(it.qty * it.price)));
  const block = (title, items, sum) => (items.length ? h('div', { class: 'card' }, h('h3', {}, title), ...items.map(line),
    h('div', { class: 'qline sub' }, h('span', {}, t("Razem")), h('b', {}, money(sum)))) : null);
  const mats = q.matNet ? q.materials.filter((m) => m.qty * m.price > 0) : [];
  sheet(t("Podgląd wyceny"), h('div', { class: 'quote-preview' },
    h('p', { class: 'muted small' }, [project.name, project.client?.name].filter(Boolean).join(' · ')),
    project.quote?.includeMaterials === false ? h('div', { class: 'callout small' }, t("Sama robocizna – materiał po stronie klienta.")) : null,
    block(t("Robocizna"), q.labor, q.laborNet),
    block(t("Materiały"), mats, q.matNet),
    h('div', { class: 'card totals' },
      q.discount ? h('div', { class: 'qline' }, h('span', {}, t("Rabat {0}%", q.discount)), h('b', {}, `−${money((q.laborNet + q.matNet) * q.discount / 100)}`)) : null,
      h('div', { class: 'qline' }, h('span', {}, t("Razem netto")), h('b', {}, money(q.net))),
      h('div', { class: 'qline' }, h('span', {}, q.vat === 'zw' ? t("VAT zw.") : t("VAT {0}%", q.vat)), h('b', {}, money(q.vatVal))),
      h('div', { class: 'qline big' }, h('span', {}, t("Suma całości")), h('b', {}, money(q.gross))))), { wide: true });
}

const TABS = [
  ['plan', T("Plan"), 'plan'], ['floor', T("Podłoga"), 'floor'], ['3d', '3D', 'cube'], ['mat', T("Materiały"), 'list'], ['quote', T("Wycena"), 'money'], ['job', T("Zlecenie"), 'person'],
];
const isWide = () => window.innerWidth >= 900;
const layoutKey = (room) => JSON.stringify([room.pts, room.floor, room.openings.length, room.obstacles || []]);

export function projectScreen(app, pid, initial = {}) {
  const project = store.project(pid);
  let room = project.rooms.find((r) => r.id === initial.rid) || project.rooms[0];
  let tab = initial.tab || 'plan';
  let editor = null, floorEditor = null, view3d = null, stale3d = true, offTheme3d = null;
  const view3dEl = h('div', { class: 'view3d' });
  let pendingAdd = null;

  const titleEl = h('div', { class: 'title' });
  const header = h('header', { class: 'appbar' },
    h('button', { class: 'icon-btn', 'aria-label': t("Wstecz"), onclick: () => app.back() }, icon('back')),
    h('div', { class: 'title-wrap', onclick: () => clientSheet() }, titleEl, h('div', { class: 'subtitle', id: 'proj-sub' })),
    syncDot(),
    h('button', { class: 'icon-btn', 'aria-label': t("Menu"), onclick: () => projectMenu() }, icon('more')));
  const chips = h('div', { class: 'room-chips' });
  const content = h('main', { class: 'content' });
  const nav = h('nav', { class: 'bottom-nav' });
  const guideEl = h('div', { class: 'guide hidden' });
  const el = h('div', { class: 'screen project' }, header, chips, guideEl, content, nav);

  // przewodnik „jak zacząć” – tylko w nowych zleceniach, znika po przejściu kroków albo po zamknięciu
  const GUIDE = [
    ['plan', t("Plan"), t("Narysuj pokój: stuknij wymiar na planie i wpisz długość ściany. Dodaj drzwi i okna.")],
    ['floor', t("Podłoga"), t("Wybierz panel, kolor i wzór – albo „Zaproponuj najlepsze ułożenie”.")],
    ['mat', t("Materiały"), t("Sprawdź ile paczek, podkładu i listew – odhaczaj, co już kupione.")],
    ['quote', t("Wycena"), t("Wpisz cenę panela za m², zobacz podgląd wyceny i wyślij klientowi PDF.")],
  ];
  function renderGuide() {
    const g = project.guide;
    const show = g && typeof g === 'object' && !g.off && GUIDE.some(([k]) => !g[k]);
    guideEl.classList.toggle('hidden', !show);
    if (!show) return;
    guideEl.innerHTML = '';
    const cur = GUIDE.find(([k]) => k === tab && !g[k]) ? tab : GUIDE.find(([k]) => !g[k])[0];
    guideEl.append(
      h('div', { class: 'guide-steps' }, GUIDE.map(([k, label], i) => h('button', {
        class: `g-step ${g[k] ? 'done' : ''} ${k === cur ? 'cur' : ''}`, onclick: () => setTab(k),
      }, h('i', {}, g[k] ? icon('check') : String(i + 1)), h('span', {}, label))),
      h('button', { class: 'icon-btn g-x', 'aria-label': t("Ukryj przewodnik"), onclick: () => { g.off = true; store.touch(project); renderGuide(); } }, '✕')),
      h('div', { class: 'guide-hint' }, GUIDE.find(([k]) => k === cur)[2]));
  }

  function updateHeader() {
    titleEl.textContent = project.name;
    const sub = el.querySelector('#proj-sub');
    const tot = project.rooms.reduce((a, r) => a + roomArea(r), 0);
    if (sub) sub.textContent = t("{0}{1} m² · {2} pom.", project.client?.name ? project.client.name + ' · ' : '', fmt(tot), project.rooms.length);
  }
  function updateChips() {
    chips.innerHTML = '';
    for (const r of project.rooms) {
      const c = h('button', { class: `chip ${r.id === room.id ? 'on' : ''}`, onclick: () => { if (r.id === room.id) roomSheet(); else selectRoom(r); } },
        r.name, h('small', {}, ` ${fmt(roomArea(r), 1)} m²`));
      chips.append(c);
    }
    chips.append(h('button', { class: 'chip add', onclick: () => addRoom() }, t("+ Pomieszczenie")));
    updateHeader();
    requestAnimationFrame(() => { chips.querySelector('.chip.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); chipsEdge(); });
  }
  /** Cieniowanie przy krawędzi paska pomieszczeń, gdy da się przewinąć dalej. */
  function chipsEdge() {
    chips.classList.toggle('more-r', chips.scrollLeft + chips.clientWidth < chips.scrollWidth - 4);
    chips.classList.toggle('more-l', chips.scrollLeft > 4);
  }
  chips.addEventListener('scroll', chipsEdge, { passive: true });
  function renderNav() {
    nav.innerHTML = '';
    for (const [k, label, ic] of TABS) nav.append(h('button', { 'data-tab': k, class: k === tab ? 'on' : '', onclick: () => setTab(k) }, icon(ic), h('span', {}, label)));
  }
  function selectRoom(r) { room = r; stale3d = true; if (tab === 'plan') planMode = 'room'; updateChips(); setTab(tab, true); }
  const tabOffs = [];
  function cleanupTab() {
    while (tabOffs.length) tabOffs.pop()();
    if (editor) { editor.destroy(); editor = null; }
    if (flatEditor) { flatEditor.destroy(); flatEditor = null; }
    if (floorEditor) { floorEditor.destroy(); floorEditor = null; }
    if (view3dEl.parentNode) view3dEl.remove();
  }
  function setTab(k, force) {
    if (k === tab && !force && content.childElementCount) return;
    cleanupTab();
    tab = k; app.lastTab = k;
    renderNav();
    content.innerHTML = '';
    content.className = `content tab-${k}`;
    ({ plan: renderPlan, floor: renderFloor, '3d': render3D, mat: renderMaterials, quote: renderQuote, job: renderJobTab })[k](content);
    renderGuide();
    // krok przewodnika odhacza się, gdy zakładka była otwarta chwilę (nie przy samym przeklikiwaniu)
    clearTimeout(guideTimer);
    if (project.guide && !project.guide.off && !project.guide[k] && GUIDE.some(([g]) => g === k)) {
      guideTimer = setTimeout(() => { if (tab === k) { project.guide[k] = 1; store.touch(project); } }, 4000);
    }
  }
  let guideTimer = 0;
  function renderJobTab(c) { renderJob(c, { app, project, clientSheet, refreshHeader: updateHeader }); }

  /** Wywoływane po każdej zmianie pomieszczenia. */
  function changed(kind = 'geometry') {
    store.touch(project);
    invalidateLayout(room);
    // pomieszczenia z ciągłą podłogą przejmują produkt, kolor i wzór
    for (const r of project.rooms) {
      if (r.floor.alignWith !== room.id) continue;
      Object.assign(r.floor, { productId: room.floor.productId, decorId: room.floor.decorId, pattern: room.floor.pattern, diagonal: room.floor.diagonal });
      invalidateLayout(r);
    }
    stale3d = true;
    if (editor) editor.invalidateFloor();
    if (floorEditor) floorEditor.invalidateFloor();
    updateChips();
    if (tab === 'plan') updatePlanPanel();
    if (tab === 'floor' && kind !== 'silent') updateFloorStats && updateFloorStats();
  }

  // ======================= PLAN =======================
  let planPanel, planBanner, undoBtn, redoBtn;
  let planMode = 'room', flatEditor = null;
  const planModeSeg = () => h('div', { class: 'plan-mode' }, segmented([['room', t("Pomieszczenie")], ['flat', t("Całe mieszkanie")]], planMode, (v) => { planMode = v; setTab('plan', true); }));

  function renderFlat(c) {
    const canvas = h('canvas', { class: 'plan-canvas' });
    const wrap = h('div', { class: 'canvas-wrap' }, canvas);
    const panel = h('div', { class: 'ctx-panel' });
    const tb = h('div', { class: 'float-toolbar' },
      h('button', { class: 'fab-mini', title: t("Dopasuj"), onclick: () => flatEditor.fit() }, icon('fit')),
      h('button', { class: 'fab-mini', title: t("Zdjęcie planu mieszkania"), onclick: async () => { const cv = flatEditor.exportCanvas(2400); saveFile(`mieszkanie-${safeName(project.name)}.png`, 'image/png', await canvasToBlob(cv, 'image/png'), { share: true }); } }, icon('camera')));
    c.append(wrap, tb, planModeSeg(), panel);
    const btn = (label, ic, fn, cls = '') => h('button', { class: `tool ${cls}`, onclick: fn }, ic ? icon(ic) : null, h('span', {}, label));
    const upd = () => {
      panel.innerHTML = '';
      const sel = flatEditor.sel;
      const tot = project.rooms.reduce((a, r) => a + roomArea(r), 0);
      if (!sel) {
        panel.append(h('div', { class: 'ctx-title' }, t("Mieszkanie · {0} pom. · {1} m²", project.rooms.length, fmt(tot))),
          h('div', { class: 'tools' },
            btn(t("Połącz drzwiami"), 'door', () => connectSheet(null), 'accent'),
            btn(t("Ułóż sam"), 'magic', () => { autoArrange(project); store.touch(project); flatEditor.fit(); stale3d = true; invalidateAll(); toast(t("Ułożono wg połączeń drzwiami")); }),
            btn(t("Dodaj pokój"), 'plus', () => { planMode = 'room'; addRoom(); })),
          h('div', { class: 'hint' }, t("Przeciągnij pokój – sam dosunie się do ściany sąsiada · stuknij = wybierz · dwuklik = edytuj pokój")));
      } else {
        panel.append(h('div', { class: 'ctx-title' }, `${sel.name} · ${fmt(roomArea(sel))} m²`),
          h('div', { class: 'tools' },
            btn(t("Obróć 90°"), 'rotate', () => { flatEditor.rotateSel(90); }),
            btn(t("Połącz drzwiami"), 'door', () => connectSheet(sel), 'accent'),
            btn(t("Edytuj pokój"), 'pencil', () => { room = sel; planMode = 'room'; updateChips(); setTab('plan', true); }),
            btn(t("Podłoga"), 'floor', () => { room = sel; updateChips(); setTab('floor', true); })));
      }
    };
    const invalidateAll = () => { for (const r of project.rooms) invalidateLayout(r); };
    flatEditor = new ApartmentEditor(canvas, {
      project, padBottom: isWide() ? 0 : 150, padRight: isWide() ? 380 : 0,
      onSelect: () => upd(),
      onChange: () => { store.touch(project); stale3d = true; for (const r of project.rooms) if (r.floor.alignWith) invalidateLayout(r); flatEditor.redraw(); upd(); },
      onOpenRoom: (r) => { room = r; planMode = 'room'; updateChips(); setTab('plan', true); },
    });
    store.touch(project);
    upd();
    function connectSheet(A0) {
      const doorsOf = (r) => r.openings.filter((o) => o.type !== 'window');
      const opts = [];
      for (const r of project.rooms) doorsOf(r).forEach((o, i) => opts.push([`${r.id}|${o.id}`, t("{0} – {1} {2} cm (Ś{3}){4}", r.name, o.type === 'door' ? t("drzwi") : t("przejście"), o.width, o.wall + 1, doorsOf(r).length > 1 ? ` #${i + 1}` : '')]));
      if (opts.length < 2) return toast(t("Dodaj drzwi lub przejścia w pomieszczeniach (Plan → Pomieszczenie)"));
      let a = A0 && doorsOf(A0)[0] ? `${A0.id}|${doorsOf(A0)[0].id}` : opts[0][0];
      let b = opts.find(([k]) => k.split('|')[0] !== a.split('|')[0])?.[0] || opts[1][0];
      sheet(t("Połącz pomieszczenia drzwiami"), h('div', { class: 'form' },
        h('p', { class: 'muted small' }, t("Wybierz te same drzwi widziane z obu pomieszczeń. Drugie pomieszczenie zostanie dosunięte i obrócone tak, aby otwory trafiły na siebie (ściana działowa = grubość ściany).")),
        field(t("Pomieszczenie stałe – otwór"), selectInput(opts, a, (v) => { a = v; })),
        field(t("Dosuń pomieszczenie – otwór"), selectInput(opts, b, (v) => { b = v; }))), {
        actions: [{ label: t("Anuluj") }, {
          label: t("Połącz"), primary: true, onClick: () => {
            const [ra, oa] = a.split('|'), [rb, ob] = b.split('|');
            if (ra === rb) { toast(t("Wybierz dwa różne pomieszczenia")); return false; }
            const A = project.rooms.find((r) => r.id === ra), B = project.rooms.find((r) => r.id === rb);
            linkOpenings(project, A, A.openings.find((o) => o.id === oa), B, B.openings.find((o) => o.id === ob));
            store.touch(project); stale3d = true; invalidateAll();
            flatEditor.sel = B; flatEditor.fit(); upd();
            toast(t("Połączono: {0} ↔ {1}", A.name, B.name));
          },
        }],
      });
    }
  }

  function renderPlan(c) {
    if (planMode === 'flat' && project.rooms.length > 1) return renderFlat(c);
    const canvas = h('canvas', { class: 'plan-canvas' });
    const wrap = h('div', { class: 'canvas-wrap' }, canvas);
    undoBtn = h('button', { class: 'fab-mini', title: t("Cofnij"), onclick: () => { if (store.undo(room)) { editor.sel = null; changed(); } } }, icon('undo'));
    redoBtn = h('button', { class: 'fab-mini', title: t("Ponów"), onclick: () => { if (store.redo(room)) { editor.sel = null; changed(); } } }, icon('redo'));
    const layersBtn = h('button', { class: 'fab-mini', title: t("Warstwy"), onclick: () => layersSheet() }, icon('eye'));
    const tb = h('div', { class: 'float-toolbar' }, undoBtn, redoBtn,
      h('button', { class: 'fab-mini', title: t("Dopasuj"), onclick: () => editor.fit() }, icon('fit')), layersBtn,
      h('button', { class: 'fab-mini', title: t("Zdjęcie planu"), onclick: () => exportPlan() }, icon('camera')));
    if (bleAvailable()) {
      const rfBtn = h('button', { class: 'fab-mini rf-btn', title: t("Dalmierz Bluetooth"), 'aria-label': t("Dalmierz Bluetooth"), onclick: () => bleQuick() }, icon('bluetooth'));
      const upd = () => { rfBtn.classList.toggle('on', ble.state === 'connected'); rfBtn.classList.toggle('busy', ble.state === 'connecting' || ble.state === 'scanning'); if (planPanel && editor) updatePlanPanel(); };
      upd();
      tabOffs.push(onBle(upd));
      tb.append(rfBtn);
    }
    tabOffs.push(onMeasure(planMeasure));
    planBanner = h('div', { class: 'banner hidden' });
    planPanel = h('div', { class: 'ctx-panel' });
    c.append(...[wrap, tb, project.rooms.length > 1 ? planModeSeg() : null, planBanner, planPanel].filter(Boolean));
    editor = new PlanEditor(canvas, {
      getRoom: () => room,
      getLayout: () => roomLayout(room).layout,
      getDecor: () => room.floor.decorId,
      layoutKey: () => layoutKey(room),
      onBeforeChange: () => store.snapshot(room),
      onChange: (k) => {
        if (k === 'geometry') {
          if (isSelfIntersecting(room.pts)) { store.undo(room); toast(t("Ściany nie mogą się przecinać – cofnięto.")); }
          else normalizeRoom(room);
        }
        changed(k);
      },
      padBottom: isWide() ? 0 : 150, padRight: isWide() ? 380 : 64,
      getPadBottom: () => (isWide() ? 0 : Math.max(150, (planPanel?.offsetHeight || 0) - 30)),
      onSelect: (sel) => {
        if (pendingAdd && sel && sel.kind === 'wall') {
          const type = pendingAdd; pendingAdd = null; hideBanner();
          addOpening(type, sel.i, sel.t);
          return;
        }
        if (pendingAdd) { pendingAdd = null; hideBanner(); }
        updatePlanPanel();
      },
      onEditWall: (i) => editWallLength(i),
      onWallDouble: (i, tv) => { store.snapshot(room); const v = splitWall(room, i, tv); editor.sel = { kind: 'vertex', i: v }; changed(); toast(t("Dodano narożnik – przeciągnij go")); },
      onDrawPoint: (pts) => showBanner(t("Narożników: {0}. Stuknij pierwszy punkt, aby zamknąć.", pts.length), [[t("Cofnij punkt"), () => { editor.drawMode.pts.pop(); editor.redraw(); }], [t("Anuluj"), () => { editor.cancelDraw(); hideBanner(); }]]),
      onDrawDone: (pts) => {
        hideBanner();
        store.snapshot(room);
        room.pts = pts.map((p) => ({ x: p.x, y: p.y }));
        room.openings = []; room.noSkirt = []; room.floor.startWall = 0;
        normalizeRoom(room);
        if (isSelfIntersecting(room.pts)) { store.undo(room); toast(t("Kształt przecina się sam ze sobą.")); }
        editor.fit(); changed(); toast(t("Kształt gotowy – popraw wymiary stukając w nie"));
      },
    });
    updatePlanPanel();
    // dopasuj jeszcze raz, gdy panel narzędzi ma już swoją wysokość
    requestAnimationFrame(() => { if (editor) { editor.fit(); editor.redraw(); } });
  }
  function showBanner(text, actions = []) {
    planBanner.innerHTML = '';
    planBanner.append(h('span', {}, text), ...actions.map(([l, fn]) => h('button', { class: 'btn small', onclick: fn }, l)));
    planBanner.classList.remove('hidden');
  }
  function hideBanner() { planBanner && planBanner.classList.add('hidden'); }

  function updatePlanPanel() {
    if (!planPanel || !editor) return;
    undoBtn.disabled = !store.canUndo(room); redoBtn.disabled = !store.canRedo(room);
    const sel = editor.sel;
    planPanel.innerHTML = '';
    const btn = (label, ic, fn, cls = '') => h('button', { class: `tool ${cls}`, onclick: fn }, ic ? icon(ic) : null, h('span', {}, label));
    const n = room.pts.length;
    if (!sel) {
      planPanel.append(
        h('div', { class: 'ctx-title' }, t("{0} · {1} m² · obwód {2} m", room.name, fmt(roomArea(room)), fmt(roomMaterials(room).perimeter))),
        h('div', { class: 'tools six' },
          btn(t("Kształt"), 'pencil', () => shapeSheet()),
          btn(t("Drzwi"), 'door', () => startAdd('door')),
          btn(t("Okno"), 'window', () => startAdd('window')),
          btn(t("Przejście"), 'plan', () => startAdd('passage')),
          btn(t("Mebel"), 'sofa', () => furniturePicker()),
          btn(t("Rury itp."), 'plus', () => obstaclePicker())),
        h('div', { class: 'hint' }, t("Stuknij wymiar, aby wpisać długość ściany · przeciągaj narożniki · dwuklik na ścianie = nowy narożnik")));
    } else if (sel.kind === 'wall') {
      const L = wallLen(room, sel.i);
      planPanel.append(
        h('div', { class: 'ctx-title' }, t("Ściana Ś{0} · {1} cm", sel.i + 1, fmt(L, L % 1 ? 1 : 0))),
        ...(ble.state === 'connected' ? [h('div', { class: 'rf-live' }, icon('bluetooth'), t("Dalmierz gotowy – zmierz ścianę Ś{0}", sel.i + 1))] : []),
        h('div', { class: 'tools' },
          btn(t("Długość"), 'pencil', () => editWallLength(sel.i), 'accent'),
          btn(t("Drzwi"), 'door', () => addOpening('door', sel.i, sel.t ?? 0.5)),
          btn(t("Okno"), 'window', () => addOpening('window', sel.i, sel.t ?? 0.5)),
          btn(t("Okno balk."), 'window', () => addOpening('balcony', sel.i, sel.t ?? 0.5)),
          btn(t("Przejście"), 'plan', () => addOpening('passage', sel.i, sel.t ?? 0.5)),
          btn(t("Podziel"), 'plus', () => { store.snapshot(room); const v = splitWall(room, sel.i, sel.t ?? 0.5); editor.sel = { kind: 'vertex', i: v }; changed(); }),
          btn(room.floor.startWall === sel.i ? t("Start ✓") : t("Start tu"), 'floor', () => { store.snapshot(room); room.floor.startWall = sel.i; changed(); toast(t("Układanie od ściany Ś{0}", sel.i + 1)); }),
          btn(noSkirtWall(room, sel.i) ? t("Bez listwy") : t("Listwa ✓"), 'skirting', () => {
            store.snapshot(room);
            const off = toggleNoSkirt(room, sel.i);
            changed('openings');
            toast(off ? t("Ś{0}: bez listwy przypodłogowej", sel.i + 1) : t("Ś{0}: z listwą przypodłogową", sel.i + 1));
          }, noSkirtWall(room, sel.i) ? 'off' : '')),
        !room.mat.skirting ? h('div', { class: 'hint' }, t("Listwy są wyłączone dla całego pomieszczenia (Materiały).")) : null);
    } else if (sel.kind === 'vertex') {
      const ang = interiorAngle(room.pts, sel.i);
      planPanel.append(
        h('div', { class: 'ctx-title' }, t("Narożnik {0} · kąt {1}°", sel.i + 1, fmt(ang, 1))),
        h('div', { class: 'tools' },
          btn(t("Usuń narożnik"), 'trash', () => { if (n <= 3) return toast(t("Minimum 3 narożniki")); store.snapshot(room); deleteVertex(room, sel.i); editor.sel = null; changed(); }),
          btn(t("Pozycja"), 'pencil', async () => {
            const p = room.pts[sel.i];
            const x = await numberDlg(t("Współrzędna X (cm)"), p.x, { min: -10000 }); if (x == null) return;
            const y = await numberDlg(t("Współrzędna Y (cm)"), p.y, { min: -10000 }); if (y == null) return;
            store.snapshot(room); p.x = x; p.y = y; normalizeRoom(room); changed();
          })),
        h('div', { class: 'hint' }, t("Przeciągnij narożnik – przyciąga do linii sąsiednich narożników (kąt prosty).")));
    } else if (sel.kind === 'opening') {
      const o = room.openings.find((x) => x.id === sel.id);
      if (!o) { editor.sel = null; return updatePlanPanel(); }
      const L = wallLen(room, o.wall);
      const name = o.balcony ? t("Okno balkonowe") : { door: t("Drzwi"), window: t("Okno"), passage: t("Przejście") }[o.type];
      planPanel.append(
        h('div', { class: 'ctx-title' }, t("{0} {1} cm · Ś{2} · {3} cm od narożnika / {4} cm od drugiego", name, o.width, o.wall + 1, fmt(o.at, 0), fmt(L - o.at - o.width, 0))),
        h('div', { class: 'tools' },
          btn(t("Edytuj"), 'pencil', () => openingSheet(o), 'accent'),
          o.type === 'door' ? btn(t("Zawiasy ⇄"), 'rotate', () => { store.snapshot(room); o.hinge = o.hinge === 'end' ? 'start' : 'end'; changed(); editor.redraw(); }) : null,
          o.type === 'door' ? btn(t("Otwieranie"), 'rotate', () => { store.snapshot(room); o.swing = o.swing === 'out' ? 'in' : 'out'; changed(); editor.redraw(); }) : null,
          btn(t("Usuń"), 'trash', () => { store.snapshot(room); room.openings = room.openings.filter((x) => x !== o); editor.sel = null; changed(); })));
      if (o.type === 'door') planPanel.append(h('div', { class: 'hint' }, t("Strona: drzwi {0} (patrząc od strony otwierania){1}", doorInfo(room, o).hand.toUpperCase(), o.install ? t(" · montaż drzwi ✓") : '')));
    } else if (sel.kind === 'obstacle') {
      const o = (room.obstacles || []).find((x) => x.id === sel.id);
      if (!o) { editor.sel = null; return updatePlanPanel(); }
      const T = OBSTACLE_TYPES[o.type];
      planPanel.append(
        h('div', { class: 'ctx-title' }, o.type === 'pipe' ? t("{0} · {1} × Ø{2} mm · otwór Ø{3} mm", T.name, o.n || 1, o.dia, drillDia(o.dia)) : t("{0} · {1}×{2} cm", T.name, o.w, o.d)),
        h('div', { class: 'tools' },
          btn(t("Edytuj"), 'pencil', () => obstacleSheet(o), 'accent'),
          btn(t("Obróć 90°"), 'rotate', () => { store.snapshot(room); o.rot = ((o.rot || 0) + 90) % 360; changed('obstacles'); editor.redraw(); }),
          btn(t("Kopiuj"), 'copy', () => { store.snapshot(room); const c2 = { ...o, id: uid(), x: o.x + 30, y: o.y + 30 }; room.obstacles.push(c2); editor.sel = { kind: 'obstacle', id: c2.id }; changed('obstacles'); }),
          btn(t("Usuń"), 'trash', () => { store.snapshot(room); room.obstacles = room.obstacles.filter((x) => x !== o); editor.sel = null; changed('obstacles'); })),
        h('div', { class: 'hint' }, o.type === 'pipe' ? t("Przeciągnij rury na miejsce – czerwone wymiary to odległość od ścian. Otwory w panelach pokaże plan cięć.") : t("Przeciągnij – dosuwa się do ścian. Powierzchnia pod spodem nie jest liczona do podłogi.")));
    } else if (sel.kind === 'furniture') {
      const f = room.furniture.find((x) => x.id === sel.id);
      if (!f) { editor.sel = null; return updatePlanPanel(); }
      planPanel.append(
        h('div', { class: 'ctx-title' }, t("{0} · {1}×{2} cm", furnitureDef(f.type).name, f.w, f.d)),
        h('div', { class: 'tools' },
          btn(t("Obróć 90°"), 'rotate', () => { store.snapshot(room); f.rot = ((f.rot || 0) + 90) % 360; changed('furniture'); editor.redraw(); }),
          btn(t("Edytuj"), 'pencil', () => furnitureSheet(f), 'accent'),
          btn(t("Kopiuj"), 'copy', () => { store.snapshot(room); const c2 = { ...f, id: uid(), x: f.x + 20, y: f.y + 20 }; room.furniture.push(c2); editor.sel = { kind: 'furniture', id: c2.id }; changed('furniture'); }),
          btn(t("Usuń"), 'trash', () => { store.snapshot(room); room.furniture = room.furniture.filter((x) => x !== f); editor.sel = null; changed('furniture'); })));
    }
  }

  function startAdd(type) {
    const sel = editor.sel;
    if (sel && sel.kind === 'wall') return addOpening(type, sel.i, sel.t ?? 0.5);
    pendingAdd = type;
    showBanner(t("Stuknij ścianę, na której ma być {0}.", type === 'door' ? t("drzwi") : type === 'window' ? t("okno") : t("przejście")), [[t("Anuluj"), () => { pendingAdd = null; hideBanner(); }]]);
  }
  function addOpening(type, wall, tv) {
    const balcony = type === 'balcony';
    if (balcony) type = 'window';
    const L = wallLen(room, wall);
    const width = Math.min(L - 4, type === 'door' ? 90 : balcony ? 90 : type === 'window' ? 120 : 90);
    if (width < 30) return toast(t("Ściana jest za krótka"));
    store.snapshot(room);
    const o = newOpening(type, wall, Math.max(0, Math.min(L - width, tv * L - width / 2)), width);
    if (balcony) Object.assign(o, { balcony: true, sill: 0, height: 220 });
    o.at = Math.round(o.at);
    if (type === 'door') { o.install = true; o.wallMm = (room.wallThickness || 12) * 10; if (!room.openings.some((x) => x.type === 'door')) o.main = true; }
    room.openings.push(o);
    editor.sel = { kind: 'opening', id: o.id };
    changed('openings');
    vibrate();
    openingSheet(o, true);
  }

  async function editWallLength(i) {
    const L = wallLen(room, i);
    const v = await numberDlg(t("Długość ściany Ś{0}", i + 1), Math.round(L * 10) / 10, { min: 5, max: 5000, measure: true, hint: t("Wymiar wewnętrzny w cm (od ściany do ściany). Przesuwane są kolejne narożniki do najbliższej ściany równoległej.") });
    if (v == null) return;
    applyWallLength(i, v);
  }
  function applyWallLength(i, v) {
    store.snapshot(room);
    const r = setWallLength(room, i, v);
    if (!r.ok) { store.undo(room); toast(r.msg, 4000); return false; }
    if (editor) editor.sel = { kind: 'wall', i };
    changed();
    return true;
  }
  // pomiar z dalmierza przy zaznaczonej ścianie: wpisz i przejdź do następnej (obchodzisz pokój dookoła)
  function planMeasure(cm) {
    if (!editor || editor.sel?.kind !== 'wall') return false;
    const i = editor.sel.i;
    if (!applyWallLength(i, cm)) return true;
    const nx = (i + 1) % room.pts.length;
    editor.sel = { kind: 'wall', i: nx };
    updatePlanPanel(); editor.redraw();
    toast(t("Ś{0} = {1} cm · teraz zmierz Ś{2}", i + 1, fmt(cm, 1), nx + 1), 3000);
    return true;
  }

  function layersSheet() {
    const body = h('div', { class: 'stack' },
      toggle(t("Pokaż ułożenie podłogi"), editor.showFloor, (v) => { editor.showFloor = v; editor.redraw(); }),
      toggle(t("Zaznacz docinane panele"), editor.highlightCuts, (v) => { editor.highlightCuts = v; editor.redraw(); }),
      toggle(t("Pokaż meble"), editor.showFurniture, (v) => { editor.showFurniture = v; editor.redraw(); }),
      toggle(t("Pokaż wymiary"), editor.showDims, (v) => { editor.showDims = v; editor.redraw(); }),
      toggle(t("Przyciąganie do siatki"), editor.snap, (v) => { editor.snap = v; }));
    sheet(t("Warstwy planu"), body);
  }

  async function exportPlan() {
    const cv = editor.exportPNG(2400);
    const blob = await canvasToBlob(cv, 'image/png');
    saveFile(`plan-${safeName(project.name)}-${safeName(room.name)}.png`, 'image/png', blob, { share: true });
  }

  // ---------- kształt ----------
  function shapeSheet() {
    const tpl = h('div', { class: 'tpl-grid' });
    for (const [key, tv] of Object.entries(TEMPLATES)) {
      const prev = templatePreview(tv.make(Object.fromEntries(tv.params.map((p) => [p[0], p[2]]))));
      tpl.append(h('button', { class: 'tpl', onclick: () => { s.close(); templateSheet(key); } }, prev, h('span', {}, tv.name)));
    }
    const s = sheet(t("Kształt pomieszczenia"), h('div', {},
      h('div', { class: 'tools wide' },
        h('button', { class: 'tool accent', onclick: () => { s.close(); wallsBuilder(); } }, icon('pencil'), h('span', {}, t("Ściana po ścianie"))),
        h('button', { class: 'tool', onclick: () => { s.close(); editor.startDraw(); showBanner(t("Stukaj w siatkę, aby dodać narożniki."), [[t("Anuluj"), () => { editor.cancelDraw(); hideBanner(); }]]); } }, icon('plan'), h('span', {}, t("Rysuj palcem")))),
      h('h4', {}, t("Szablony")), tpl), { wide: true });
  }
  function templatePreview(arr) {
    const c = document.createElement('canvas'); c.width = 90; c.height = 70;
    const g = c.getContext('2d');
    const pts = arr.map(([x, y]) => ({ x, y }));
    const bb = bbox(pts);
    const sc = Math.min(76 / bb.w, 56 / bb.h);
    g.translate(45 - bb.center.x * sc, 35 - bb.center.y * sc);
    g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x * sc, p.y * sc) : g.moveTo(p.x * sc, p.y * sc))); g.closePath();
    g.fillStyle = '#f3e3d3'; g.fill(); g.strokeStyle = '#3b3a38'; g.lineWidth = 3; g.stroke();
    return c;
  }
  function templateSheet(key) {
    const tv = TEMPLATES[key];
    const vals = Object.fromEntries(tv.params.map((p) => [p[0], p[2]]));
    if (key === 'rect' || key === 'corridor') { const bb = bbox(room.pts); vals.A = Math.round(bb.w); vals.B = Math.round(bb.h); }
    const prevWrap = h('div', { class: 'tpl-prev' });
    const redraw = () => { prevWrap.innerHTML = ''; prevWrap.append(templatePreview(tv.make(vals))); };
    const body = h('div', {}, prevWrap, ...tv.params.map(([k, label]) => field(`${k}: ${label}`, numInput(vals[k], (v) => { vals[k] = v || 0; redraw(); }, { unit: 'cm', step: 1 }))));
    redraw();
    sheet(tv.name, body, {
      actions: [{ label: t("Anuluj") }, {
        label: t("Zastosuj"), primary: true, onClick: () => {
          store.snapshot(room); applyTemplate(room, key, vals);
          if (isSelfIntersecting(room.pts)) { store.undo(room); toast(t("Nieprawidłowe wymiary")); return false; }
          room.furniture = room.furniture.filter((f) => pointInPolygon(f, room.pts));
          editor.sel = null; editor.fit(); changed();
        },
      }],
    });
  }
  function wallsBuilder() {
    const rows = [{ len: 400, turn: 'P', angle: 90 }, { len: 350, turn: 'P', angle: 90 }, { len: 400, turn: 'P', angle: 90 }];
    const list = h('div', { class: 'walls-list' });
    const info = h('div', { class: 'hint' });
    const prev = h('div', { class: 'tpl-prev' });
    const redraw = () => {
      list.innerHTML = '';
      rows.forEach((r, i) => {
        list.append(h('div', { class: 'wall-row' },
          h('b', {}, `Ś${i + 1}`),
          numInput(r.len, (v) => { r.len = v || 0; upd(); }, { unit: 'cm' }),
          h('span', { class: 'muted small' }, t("potem")),
          selectInput([['P', t("w prawo")], ['L', t("w lewo")]], r.turn, (v) => { r.turn = v; upd(); }),
          numInput(r.angle, (v) => { r.angle = v || 90; upd(); }, { unit: '°', width: '58px' }),
          h('button', { class: 'icon-btn', onclick: () => { rows.splice(i, 1); redraw(); } }, icon('trash'))));
      });
      upd();
    };
    const upd = () => {
      const res = buildFromWalls(rows);
      prev.innerHTML = '';
      if (res.pts.length >= 3) prev.append(templatePreview(res.pts.map((p) => [p.x, p.y])));
      info.textContent = t("Ostatnia ściana (zamykająca) zostanie dodana automatycznie: {0} cm. Idąc zgodnie z ruchem wskazówek zegara skręcaj „w prawo”.", fmt(res.gap, 1));
    };
    redraw();
    const body = h('div', {}, h('p', { class: 'muted small' }, t("Wpisz kolejne ściany idąc wzdłuż pomieszczenia (wymiary wewnętrzne).")), prev, list,
      h('button', { class: 'btn', onclick: () => { rows.push({ len: 100, turn: 'P', angle: 90 }); redraw(); } }, t("+ Dodaj ścianę")), info);
    sheet(t("Ściana po ścianie"), body, {
      wide: true,
      actions: [{ label: t("Anuluj") }, {
        label: t("Zbuduj"), primary: true, onClick: () => {
          const res = buildFromWalls(rows);
          if (res.pts.length < 3) { toast(t("Za mało ścian")); return false; }
          store.snapshot(room);
          room.pts = res.pts; room.openings = []; room.noSkirt = []; room.floor.startWall = 0;
          normalizeRoom(room);
          if (isSelfIntersecting(room.pts)) { store.undo(room); toast(t("Ściany przecinają się – sprawdź skręty")); return false; }
          moveRoomToOrigin(room); editor.sel = null; editor.fit(); changed();
        },
      }],
    });
  }

  // ---------- otwory ----------
  function openingSheet(o, isNew = false) {
    const L = wallLen(room, o.wall);
    const body = h('div', { class: 'form' });
    const refresh = () => { clampOpenings(room); changed('openings'); editor && editor.redraw(); };
    body.append(
      field(t("Rodzaj"), segmented([['door', t("Drzwi")], ['window', t("Okno")], ['balcony', t("Okno balk.")], ['passage', t("Przejście")]], o.type === 'window' && o.balcony ? 'balcony' : o.type, (v) => {
        const balcony = v === 'balcony', type = balcony ? 'window' : v;
        const fresh = newOpening(type, o.wall, o.at, o.width);
        for (const k of Object.keys(o)) if (!(k in fresh)) delete o[k]; // bez pól z poprzedniego rodzaju (np. dane drzwi)
        Object.assign(o, { ...fresh, id: o.id, at: o.at, width: o.width, type });
        if (balcony) Object.assign(o, { balcony: true, sill: 0, height: 220 });
        refresh(); s.close(); openingSheet(o);
      })),
      h('div', { class: 'row2' },
        field(t("Szerokość otworu"), numInput(o.width, (v) => { o.width = Math.max(10, v || 10); refresh(); }, { unit: 'cm' })),
        field(t("Wysokość"), numInput(o.height, (v) => { o.height = v || o.height; refresh(); }, { unit: 'cm' }))),
      h('div', { class: 'row2' },
        field(t("Od narożnika (początek Ś)"), numInput(Math.round(o.at), (v) => { o.at = v || 0; refresh(); }, { unit: 'cm' })),
        field(t("Od drugiego narożnika"), numInput(Math.round(L - o.at - o.width), (v) => { o.at = L - o.width - (v || 0); refresh(); }, { unit: 'cm' }))),
    );
    if (o.type === 'window' && !o.balcony) body.append(field(t("Wysokość parapetu"), numInput(o.sill, (v) => { o.sill = v || 0; refresh(); }, { unit: 'cm' })));
    if (o.type === 'window' && o.balcony) body.append(h('p', { class: 'muted small' }, t("Okno balkonowe sięga do podłogi – listwa przypodłogowa kończy się przy nim po obu stronach.")));
    if (o.type === 'door') {
      const handInfo = h('div', { class: 'callout' });
      const updHand = () => {
        const di = doorInfo(room, o, roomLayout(room).product);
        const fc = frameCalc(room, o, roomLayout(room).product);
        handInfo.innerHTML = '';
        handInfo.append(h('b', {}, t("Drzwi {0}", di.hand.toUpperCase())), ...frameCalcView(fc, o),
          ...di.checks.filter((c) => !c.t.startsWith(t("Łazienka"))).map((c) => h('div', { class: c.bad ? 'bad' : 'ok' }, `${c.bad ? '⚠' : '✓'} ${c.t}`)));
        if (gapField) gapField.style.display = o.undercut && !o.install ? '' : 'none';
      };
      const gapField = field(t("Szczelina pod skrzydłem teraz"), numInput(o.curGapMm ?? 8, (v) => { o.curGapMm = v ?? 8; updHand(); store.touch(project); }, { unit: 'mm' }), t("od obecnej posadzki – do obliczenia podcięcia skrzydła"));
      body.append(
        h('div', { class: 'row2' },
          field(t("Zawiasy"), segmented([['start', t("Przy początku")], ['end', t("Przy końcu")]], o.hinge, (v) => { o.hinge = v; refresh(); updHand(); })),
          field(t("Otwieranie"), segmented([['in', t("Do środka")], ['out', t("Na zewnątrz")]], o.swing, (v) => { o.swing = v; refresh(); updHand(); }))),
        toggle(t("Montuję te drzwi (lista do zamówienia)"), o.install, (v) => { o.install = v; refresh(); updHand(); }),
        h('div', { class: 'row2' },
          field(t("Rozmiar drzwi"), selectInput(Object.keys(DOOR_SIZES).map((k) => [k, `„${k}”`]), o.size, (v) => { o.size = +v; o.width = DOOR_SIZES[o.size].holeW[0]; refresh(); updHand(); s.close(); openingSheet(o); })),
          field(t("Zamek"), selectInput(Object.entries(LOCK_TYPES), o.lock, (v) => { o.lock = v; store.touch(project); }))),
        h('div', { class: 'row2' },
          field(t("Mur – najcieńsze miejsce"), numInput(o.wallMm || (room.wallThickness || 12) * 10, (v) => { o.wallMm = v; refresh(); updHand(); }, { unit: 'mm' })),
          field(t("Mur – najgrubsze miejsce"), numInput(o.wallMax || o.wallMm || (room.wallThickness || 12) * 10, (v) => { o.wallMax = v; updHand(); store.touch(project); }, { unit: 'mm' }))),
        h('div', { class: 'row2' },
          field(t("Zmierzony otwór – szer."), numInput(o.holeW, (v) => { o.holeW = v; updHand(); store.touch(project); }, { unit: 'cm', step: 0.1 })),
          field(t("Zmierzony otwór – wys."), numInput(o.holeH, (v) => { o.holeH = v; updHand(); store.touch(project); }, { unit: 'cm', step: 0.1 }))),
        field(t("Kolor drzwi (wizualizacja 3D)"), h('div', { class: 'color-row' }, [['#f2efe8', t("białe")], ['#e4dccd', t("kremowe")], ['#c9a77c', t("dąb jasny")], ['#9c7451', t("dąb")], ['#6b4a2b', t("orzech")], ['#8a8f94', t("szare")], ['#3a3a3a', t("antracyt")]].map(([c, n]) => h('button', {
          class: `color-dot ${(o.leafColor || '#f2efe8') === c ? 'on' : ''}`, title: n, style: { background: c },
          onclick: (e) => { o.leafColor = c; o.frameColor = c; e.currentTarget.parentNode.querySelectorAll('.color-dot').forEach((x) => x.classList.remove('on')); e.currentTarget.classList.add('on'); stale3d = true; store.touch(project); },
        })))),
        toggle(t("Łazienka (tuleje / podcięcie wentylacyjne)"), o.bathroom, (v) => { o.bathroom = v; if (v) o.lock = 'wc'; updHand(); store.touch(project); }),
        toggle(t("Podcięcie istniejącej ościeżnicy pod podłogę"), o.undercut, (v) => { o.undercut = v; updHand(); store.touch(project); }),
        gapField,
        toggle(t("Główne wejście do pomieszczenia"), o.main, (v) => { room.openings.forEach((x) => { x.main = false; }); o.main = v; store.touch(project); }, t("uwzględniane przy propozycji ułożenia")),
        handInfo,
        h('button', { class: 'btn block', onclick: () => doorOrderSheet(project, room, o) }, t("Do zamówienia: producent, model, kolor, klamka…")),
        field(t("Uwagi"), textInput(o.note, (v) => { o.note = v; store.touch(project); }, t("np. próg, inny kolor ościeżnicy"))));
      updHand();
    }
    const s = sheet(isNew ? t("Nowe: {0}", o.balcony ? t("okno balkonowe") : { door: t("drzwi"), window: t("okno"), passage: t("przejście") }[o.type]) : t("Otwór w ścianie"), body, {
      actions: [{ label: t("Usuń"), danger: true, onClick: () => { store.snapshot(room); room.openings = room.openings.filter((x) => x !== o); if (editor) editor.sel = null; changed(); } }, { label: t("Gotowe"), primary: true }],
    });
  }

  // ---------- przeszkody: rury, słupy, kominy ----------
  function obstaclePicker() {
    const desc = {
      pipe: t("Rury grzewcze / wodne wychodzące z podłogi – otwór w panelu i rozeta"),
      column: t("Słup konstrukcyjny, filar – podłoga i listwy dookoła"),
      chimney: t("Komin, kominek, występ – podłoga i listwy dookoła"),
      fixed: t("Np. zabudowa kuchenna lub wanna obudowana – bez podłogi pod spodem"),
    };
    const body = h('div', { class: 'pattern-list' }, Object.entries(OBSTACLE_TYPES).map(([k, T]) => h('button', {
      class: 'pat', onclick: () => {
        s.close();
        if (!room.obstacles) room.obstacles = [];
        store.snapshot(room);
        const c = centroid(room.pts);
        const o = newObstacle(k, c.x, c.y);
        room.obstacles.push(o);
        editor.sel = { kind: 'obstacle', id: o.id };
        changed('obstacles');
        toast(t("Przeciągnij na miejsce – odległości od ścian widać na planie"));
      },
    }, h('b', {}, T.name), h('small', {}, desc[k]))));
    const s = sheet(t("Rury, słupy, kominy"), body);
  }
  function obstacleSheet(o) {
    const T = OBSTACLE_TYPES[o.type];
    const upd = () => { changed('obstacles'); editor && editor.redraw(); info && renderInfo(); };
    let info = null;
    const renderInfo = () => { if (!info) return; info.textContent = t("Otwór w panelu: Ø {0} mm (rura Ø {1} mm + ok. 10 mm dylatacji z każdej strony). Po montażu – rozeta.", drillDia(o.dia), o.dia); };
    const body = h('div', { class: 'form' });
    if (o.type === 'pipe') {
      info = h('div', { class: 'callout' });
      body.append(
        h('div', { class: 'row2' },
          field(t("Liczba rur"), segmented([[1, '1'], [2, t("2 (zasilanie + powrót)")]], o.n || 1, (v) => { o.n = +v; upd(); s.close(); obstacleSheet(o); })),
          field(t("Średnica rury"), selectInput([12, 14, 15, 16, 18, 20, 22, 25, 28, 32, 40, 50].map((d) => [d, t("{0} mm", d)]), o.dia || 16, (v) => { o.dia = +v; upd(); }))),
        (o.n || 1) > 1 ? h('div', { class: 'row2' },
          field(t("Rozstaw osi rur"), numInput(o.pitch || 5, (v) => { o.pitch = Math.max(1, v || 5); upd(); }, { unit: 'cm', step: 0.5 })),
          field(t("Ułożenie pary"), segmented([[0, t("Wzdłuż X")], [90, t("Wzdłuż Y")]], (o.rot || 0) % 180, (v) => { o.rot = +v; upd(); }))) : null,
        info);
      renderInfo();
    } else {
      body.append(
        h('div', { class: 'row2' },
          field(t("Szerokość"), numInput(o.w, (v) => { o.w = Math.max(2, v || 2); upd(); }, { unit: 'cm' })),
          field(t("Głębokość"), numInput(o.d, (v) => { o.d = Math.max(2, v || 2); upd(); }, { unit: 'cm' }))),
        field(t("Obrót"), numInput(o.rot || 0, (v) => { o.rot = ((v || 0) % 360 + 360) % 360; upd(); }, { unit: '°', step: 15 })));
    }
    body.append(
      h('div', { class: 'row2' },
        field(t("Położenie X"), numInput(Math.round(o.x * 10) / 10, (v) => { o.x = v ?? o.x; upd(); }, { unit: 'cm', step: 0.5 })),
        field(t("Położenie Y"), numInput(Math.round(o.y * 10) / 10, (v) => { o.y = v ?? o.y; upd(); }, { unit: 'cm', step: 0.5 }))),
      h('div', { class: 'muted small' }, t("Najprościej: przeciągnij na planie i sprawdź czerwone wymiary od ścian.")),
      field(t("Uwagi"), textInput(o.note, (v) => { o.note = v; store.touch(project); }, o.type === 'pipe' ? t("np. rury CO pod grzejnikiem") : '')));
    store.snapshot(room);
    const s = sheet(T.name, body, {
      actions: [{ label: t("Usuń"), danger: true, onClick: () => { store.snapshot(room); room.obstacles = room.obstacles.filter((x) => x !== o); if (editor) editor.sel = null; changed('obstacles'); } }, { label: t("Gotowe"), primary: true }],
    });
  }

  // ---------- meble ----------
  function furniturePicker() {
    const cats = [...new Set(FURNITURE.map((f) => f.cat))];
    const body = h('div', {});
    for (const cat of cats) {
      body.append(h('h4', {}, cat), h('div', { class: 'furn-grid' }, FURNITURE.filter((f) => f.cat === cat).map((f) => h('button', {
        class: 'furn', onclick: () => {
          s.close();
          store.snapshot(room);
          const c = centroid(room.pts);
          const item = { id: uid(), type: f.type, x: Math.round(c.x), y: Math.round(c.y), w: f.w, d: f.d, h: f.h, rot: 0, color: f.color };
          room.furniture.push(item);
          if (editor) { editor.showFurniture = true; editor.sel = { kind: 'furniture', id: item.id }; }
          changed('furniture');
          toast(t("Przeciągnij mebel na miejsce – przy ścianie sam się dosunie"));
        },
      }, thumbStyle(f.type) ? h('span', { class: 'furn-th', style: thumbStyle(f.type) }) : h('span', { class: 'furn-sw', style: { background: f.color } }), h('span', {}, f.name), h('small', {}, `${f.w}×${f.d}`)))));
    }
    const s = sheet(t("Dodaj mebel"), body, { wide: true });
  }
  function furnitureSheet(f) {
    const def = furnitureDef(f.type);
    const colors = ['#7d8a99', '#8b8f86', '#b0846a', '#d9d2c5', '#ede8df', '#3d3a36', '#2f2f2f', '#9c7451', '#4f7a46', '#a14d3a', '#c9b8a3', '#2e4a6b', '#f7f7f7'];
    const upd = () => { changed('furniture'); editor && editor.redraw(); };
    const body = h('div', { class: 'form' },
      h('div', { class: 'row3' },
        field(t("Szerokość"), numInput(f.w, (v) => { f.w = Math.max(5, v || 5); upd(); }, { unit: 'cm' })),
        field(t("Głębokość"), numInput(f.d, (v) => { f.d = Math.max(5, v || 5); upd(); }, { unit: 'cm' })),
        field(t("Wysokość"), numInput(f.h ?? def.h, (v) => { f.h = Math.max(1, v || 1); upd(); }, { unit: 'cm' }))),
      def.elev != null && field(t("Wysokość od podłogi"), numInput(furnElev(f), (v) => { f.elev = Math.max(0, v || 0); upd(); }, { unit: 'cm' })),
      field(t("Obrót"), numInput(f.rot || 0, (v) => { f.rot = ((v || 0) % 360 + 360) % 360; upd(); }, { unit: '°', step: 15 })),
      field(t("Kolor"), h('div', { class: 'color-row' }, colors.map((c) => h('button', { class: `color-dot ${f.color === c ? 'on' : ''}`, style: { background: c }, onclick: (e) => { f.color = c; e.currentTarget.parentNode.querySelectorAll('.color-dot').forEach((x) => x.classList.remove('on')); e.currentTarget.classList.add('on'); upd(); } })))));
    store.snapshot(room);
    sheet(def.name, body, { actions: [{ label: t("Gotowe"), primary: true }] });
  }

  // ======================= PODŁOGA =======================
  let updateFloorStats = null;
  function renderFloor(c) {
    const canvas = h('canvas', { class: 'plan-canvas' });
    const prev = h('div', { class: 'floor-preview' }, canvas,
      h('div', { class: 'float-toolbar' }, h('button', { class: 'fab-mini', onclick: () => floorEditor.fit() }, icon('fit'))),
      h('div', { class: 'preview-hint' }, t("Stuknij ścianę = start układania")));
    const panel = h('div', { class: 'floor-panel' });
    c.append(prev, panel);
    floorEditor = new PlanEditor(canvas, {
      getRoom: () => room, getLayout: () => roomLayout(room).layout, getDecor: () => room.floor.decorId, layoutKey: () => layoutKey(room),
      padBottom: 34,
      onSelect: (sel) => {
        if (sel && sel.kind === 'wall') {
          if (room.floor.startWall === sel.i) room.floor.startCorner = room.floor.startCorner === 'L' ? 'R' : 'L';
          else room.floor.startWall = sel.i;
          floorEditor.sel = null;
          changed('floor'); buildFloorPanel();
          toast(t("Start: ściana Ś{0}, {1} narożnik", sel.i + 1, room.floor.startCorner === 'L' ? t("lewy") : t("prawy")));
        }
      },
    });
    floorEditor.readonly = true; floorEditor.showFurniture = false;
    const statsEl = h('div', { class: 'card stats' });
    const buildFloorPanel = () => {
      panel.innerHTML = '';
      const f = room.floor;
      const product = productById(f.productId, store.state.customProducts);
      if (!decorAllowed(product, f.decorId)) f.decorId = product.decors[0];
      if (!product.patterns.includes(f.pattern)) f.pattern = product.patterns[0];
      const set = (k, v, rebuild = false) => { f[k] = v; changed('floor'); if (rebuild) buildFloorPanel(); };
      const master = alignMaster(room);
      const followers = project.rooms.filter((r) => r.floor.alignWith === room.id);
      const candidates = project.rooms.filter((r) => r !== room && !r.floor.alignWith);
      const setAlign = (v) => {
        store.snapshot(room);
        if (v) {
          ensurePlaced(project);
          const m = project.rooms.find((r) => r.id === v);
          Object.assign(f, { alignWith: v, productId: m.floor.productId, decorId: m.floor.decorId, pattern: m.floor.pattern, diagonal: m.floor.diagonal });
          toast(t("Podłoga ciągła z: {0}", m.name));
        } else delete f.alignWith;
        changed('floor'); buildFloorPanel();
      };
      const contCard = followers.length
        ? h('div', { class: 'card' }, h('div', { class: 'label' }, t("Ciągłość podłogi")),
          h('div', { class: 'muted small' }, t("Z tym pomieszczeniem ciągła jest podłoga w: {0}. Zmiana produktu, koloru lub wzoru przeniesie się tam automatycznie.", followers.map((r) => r.name).join(', '))))
        : candidates.length ? h('div', { class: 'card' }, h('div', { class: 'label' }, t("Ciągłość podłogi")),
          field(t("Podłoga ciągła z (bez listwy progowej)"), selectInput([['', t("— osobna podłoga —")], ...candidates.map((r) => [r.id, r.name])], f.alignWith || '', (v) => setAlign(v))),
          h('div', { class: 'muted small' }, master
            ? t("Produkt, kolor, wzór i linie rzędów jak w „{0}”. Ustaw pomieszczenia obok siebie w Plan → Mieszkanie (połącz drzwiami), aby rzędy przechodziły dokładnie przez przejście.", master.name)
            : t("Np. przedpokój i salon jedną podłogą – rzędy i łączenia przechodzą przez drzwi bez przerwy."))) : null;
      const masterInfo = master ? h('div', { class: 'callout' }, h('b', {}, t("Podłoga ciągła z: {0}", master.name)), h('br'),
        t("{0} {1} · {2} · {3}. Zmieniaj je w pomieszczeniu „{4}”.", product.brand, product.series, decorById(f.decorId).name, patternName(f.pattern), master.name)) : null;
      panel.append(...[
        master ? null : h('button', { class: 'btn primary block magic', onclick: () => suggest() }, icon('magic'), t(" Zaproponuj najlepsze ułożenie")),
        statsEl,
        h('button', { class: 'btn block cut-btn', onclick: () => app.push(cutPlanScreen(app, project, room)) }, ...icLabel('scissors', t("Plan cięć rząd po rzędzie – tryb montażu"))),
        masterInfo, contCard,
        master ? null : h('div', { class: 'card kind-card' },
          h('div', { class: 'kind-seg' }, Object.entries(FLOOR_KINDS).map(([k, K]) => h('button', {
            class: `kind-btn ${kindOfPattern(f.pattern) === k ? 'on' : ''}`, onclick: () => switchKind(k),
          }, kindIcon(k), h('span', {}, K.short)))),
          h('div', { class: 'row-between' }, h('div', {}, h('div', { class: 'label' }, t("Produkt")), h('b', {}, `${product.brand} ${product.series}`),
            h('div', { class: 'muted small' }, t("{0} · {1}×{2}×{3} mm · {4} · {5} m²/op. ({6} szt.)", FLOOR_TYPES[product.type], product.l, product.w, product.t, t(product.ac), fmt(product.pack, 3), pcsPerPack(product))),
            product.check ? h('div', { class: 'warn small' }, t("⚠ Parametry orientacyjne – sprawdź w karcie produktu")) : null),
          h('button', { class: 'btn small', onclick: () => productPicker() }, t("Zmień"))),
          h('button', { class: 'btn small block', onclick: () => customProductSheet(kindOfPattern(f.pattern), product.custom ? product : null) },
            product.custom ? t("✎ Zmień wymiary ({0}×{1} mm)", product.l, product.w) : t("✎ Własne wymiary klepki / panela"))),
        finishCard(product, master ? null : (d) => set('decorId', d, true)),
        master ? null : h('div', { class: 'card' },
          h('div', { class: 'label' }, t("Wzór układania")),
          h('div', { class: 'pattern-list' }, product.patterns.map((p) => h('button', { class: `pat ${p === f.pattern ? 'on' : ''}`, onclick: () => set('pattern', p, true) }, h('b', {}, PATTERNS[p].name), h('small', {}, PATTERNS[p].desc)))),
          f.pattern === 'random' ? h('button', { class: 'btn small', onclick: () => set('seed', (f.seed || 1) + 1) }, ...icLabel('dice', t("Wylosuj ponownie"))) : null),
        master ? null : h('div', { class: 'card' },
          h('div', { class: 'label' }, t("Kierunek i start")),
          field(t("Ściana startowa (rzędy równolegle do niej)"), selectInput(room.pts.map((p, i) => [i, t("Ś{0} – {1} cm", i + 1, fmt(wallLen(room, i), 0))]), f.startWall, (v) => set('startWall', +v, true))),
          h('div', { class: 'row2' },
            field(t("Narożnik startowy"), segmented([['L', t("Lewy")], ['R', t("Prawy")]], f.startCorner, (v) => set('startCorner', v))),
            field(t("Kąt"), segmented([[0, t("Prosto")], [45, t("Ukos 45°")], [90, '90°']], f.diagonal || 0, (v) => set('diagonal', +v)))),
          ['herringbone', 'herringbone_double', 'chevron'].includes(f.pattern) ? null : field(t("Pierwszy rząd"), segmented([['sym', t("Symetrycznie")], ['full', t("Pełny")], ['manual', t("Ręcznie")]], f.edgeMode, (v) => set('edgeMode', v, true))),
          f.edgeMode === 'manual' || ['herringbone', 'herringbone_double', 'chevron'].includes(f.pattern) ? rangeField(t("Przesunięcie w poprzek"), f.shiftV || 0, -product.w / 10, product.w / 10 * (f.pattern.startsWith('herr') || f.pattern === 'chevron' ? 3 : 1), (v) => set('shiftV', v)) : null,
          ['half', 'third', 'stack', 'herringbone', 'herringbone_double', 'chevron'].includes(f.pattern) ? rangeField(t("Przesunięcie wzdłuż (0 = auto)"), f.shiftU || 0, 0, product.l / 10, (v) => set('shiftU', v)) : null),
        h('div', { class: 'card' },
          h('div', { class: 'label' }, t("Parametry montażu")),
          h('div', { class: 'row2' },
            field(t("Dylatacja"), numInput(f.gap, (v) => set('gap', v ?? 10), { unit: 'mm' })),
            field(t("Zapas do zamówienia"), numInput(f.reserve, (v) => set('reserve', v ?? 0), { unit: '%' }))),
          toggle(t("Zaznacz docinane panele na planie"), floorEditor.highlightCuts, (v) => { floorEditor.highlightCuts = v; floorEditor.redraw(); })),
        ['herringbone', 'herringbone_double', 'chevron'].includes(f.pattern) ? null : rulesCard(f, product, buildFloorPanel),
        h('button', { class: 'btn block', onclick: () => printHtml(installCardHtml(project), t("Karta montażu")) }, ...icLabel('print', t("Karta montażu (PDF) – plan rozkroju dla ekipy"))),
      ].filter(Boolean));
      updateFloorStats();
    };
    updateFloorStats = () => {
      const mt = roomMaterials(room);
      const lay = mt.layout;
      statsEl.innerHTML = '';
      if (!lay) return;
      const o = mt.order;
      const isHB = lay.A != null;
      statsEl.append(
        h('div', { class: 'stat-grid' },
          stat(t("Powierzchnia"), `${fmt(mt.m2)} m²`, t("obwód {0} m", fmt(mt.perimeter))),
          stat(t("Paczki"), t("{0} op.", o.packsSim), t("{0} m² · metoda %: {1} op.", fmt(o.packsSim * mt.product.pack), o.packsPct)),
          stat(isHB ? t("Klepki") : t("Panele"), t("{0} szt.", lay.planks), isHB ? `A: ${lay.A} · B: ${lay.B}` : t("docinanych: {0}", lay.cuts)),
          stat(t("Odpad"), `${fmt(lay.wastePct, 1)} %`, t("+ zapas {0}%", room.floor.reserve)),
          lay.firstRow != null ? stat(t("Skrajne rzędy"), t("{0} / {1} cm", fmt(lay.firstRow, 1), fmt(lay.lastRow, 1)), t("rzędów: {0} · szer. {1} cm", lay.rows, lay.W)) : stat(t("Wzór"), PATTERNS[lay.pattern].short, t("{0}×{1} cm", lay.L, lay.W)),
        ),
        ...(lay.warnings || []).map((w) => h('div', { class: 'warn small' }, `⚠ ${w}`)));
      updStagStatus(lay);
    };
    buildFloorPanel();
  }
  /** Zalecenia producenta dot. przesunięcia łączeń, min. kawałka i skrajnego rzędu. */
  function rulesCard(f, product, rebuild) {
    const R = effectiveRules(f, product);
    const card = h('div', { class: 'card rules-card' });
    const setRule = (k, v) => { store.snapshot(room); f[k] = v; changed('floor'); rebuild(); };
    const val = (k) => h('div', { class: 'rule' },
      h('small', {}, RULE_NAMES[k]),
      h('b', {}, t("{0}{1} cm", k === 'stagger' ? '≥ ' : '', fmt(R[k], R[k] % 1 ? 1 : 0))),
      R.custom ? h('span', { class: 'muted' }, t("własne")) : R.ok.includes(k) ? h('span', { class: 'okc' }, t("✓ instrukcja")) : h('span', { class: 'muted' }, t("typowo")));
    const who = R.custom ? t("własne wartości") : R.brand && R.ok.length ? t("zalecenia {0}", R.brand) : R.brand ? t("{0} – wartości typowe", R.brand) : t("wartości typowe");
    card.append(...[
      h('div', { class: 'row-between' }, h('div', { class: 'label' }, t("Przesunięcie paneli")), h('span', { class: 'muted small' }, who)),
      h('div', { class: 'rules3' }, val('stagger'), val('minPiece'), val('minRow')),
      stagStatus = h('div', { class: 'small' }),
      R.custom ? null : h('div', { class: 'muted small' }, t(R.src)),
      toggle(t("Własne wartości (np. inna instrukcja w paczce)"), !!f.customRules, (v) => {
        store.snapshot(room);
        if (v) { const B = effectiveRules({}, product); Object.assign(f, { customRules: true, stagger: B.stagger, minPiece: B.minPiece, minRow: B.minRow }); } else f.customRules = false;
        changed('floor'); rebuild();
      }),
      R.custom ? h('div', { class: 'row3' },
        field(t("Przesunięcie"), numInput(f.stagger, (v) => setRule('stagger', Math.max(5, v || 30)), { unit: 'cm' })),
        field(t("Min. kawałek"), numInput(f.minPiece, (v) => setRule('minPiece', Math.max(5, v || 30)), { unit: 'cm' })),
        field(t("Skrajny rząd"), numInput(f.minRow ?? 5, (v) => setRule('minRow', Math.max(1, v || 5)), { unit: 'cm' }))) : null,
    ].filter(Boolean));
    return card;
  }
  var stagStatus; // eslint-disable-line no-var -- hoisted: panel może powstać przed tą linią
  function updStagStatus(lay) {
    if (!stagStatus || !lay || lay.staggerMin == null) { if (stagStatus) stagStatus.textContent = ''; return; }
    const ok = !lay.staggerViol;
    stagStatus.className = `small ${ok ? 'okc' : 'warnc'}`;
    stagStatus.textContent = ok
      ? t("✓ W tym ułożeniu najmniejsze przesunięcie łączeń: {0} cm", fmt(lay.staggerMin, 1))
      : t("⚠ {0} {1} bliżej niż {2} cm (najmniej {3} cm)", lay.staggerViol, lay.staggerViol === 1 ? t("łączenie") : t("łączeń"), fmt(lay.staggerReq, 0), fmt(lay.staggerMin, 1));
  }
  function rangeField(label, value, min, max, onChange) {
    const out = h('b', {}, t("{0} cm", fmt(value, 1)));
    const r = h('input', { type: 'range', min, max, step: 0.5, value });
    r.addEventListener('input', () => { out.textContent = t("{0} cm", fmt(+r.value, 1)); });
    r.addEventListener('change', () => onChange(+r.value));
    return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label, ' ', out), r);
  }
  function stat(label, value, sub) { return h('div', { class: 'stat' }, h('small', {}, label), h('b', {}, value), sub ? h('span', {}, sub) : null); }

  function suggest() {
    const product = productById(room.floor.productId, store.state.customProducts);
    const res = suggestLayout(room, product, room.floor);
    if (!res) return toast(t("Brak danych pomieszczenia"));
    const body = h('div', {},
      h('ul', { class: 'reasons' }, res.reasons.map((r) => h('li', {}, r))),
      !room.openings.some((o) => o.type === 'window') ? h('div', { class: 'callout' }, t("Wskazówka: dodaj okna na planie – propozycja uwzględni kierunek padania światła.")) : null);
    sheet(t("Propozycja ułożenia"), body, {
      actions: [{ label: t("Anuluj") }, {
        label: t("Zastosuj"), primary: true, onClick: () => {
          store.snapshot(room);
          Object.assign(room.floor, { pattern: res.floor.pattern, startWall: res.floor.startWall, startCorner: res.floor.startCorner, diagonal: 0, edgeMode: res.floor.edgeMode, shiftU: 0, shiftV: 0 });
          changed('floor');
          setTab('floor', true);
          toast(t("Zastosowano propozycję"));
        },
      }],
    });
  }

  // ---------- szybka zmiana rodzaju: panele / jodełka / jodełka francuska ----------
  function kindIcon(k) {
    const paths = {
      straight: 'M3 5h18v14H3z M3 9.7h18 M3 14.3h18 M13 5v4.7 M8 9.7v4.6 M16 9.7v4.6 M11 14.3V19',
      hb: 'M4 20l6-6 M10 14l-6-6 M10 14l6-6 M16 8l-6-6 M10 20l6-6 M16 14l-6-6 M16 14l4 4 M16 8l4 4',
      chevron: 'M3 16l5-5 5 5 5-5 3 3 M3 10l5-5 5 5 5-5 3 3 M8 11v0 M13 16v0',
    };
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'kind-ic');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', paths[k]); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.7'); p.setAttribute('stroke-linejoin', 'round');
    svg.append(p);
    return svg;
  }
  const allProducts = () => [...PRODUCTS, ...store.state.customProducts];
  function applyProduct(p, pattern) {
    const f = room.floor;
    const prevKind = kindOfPattern(f.pattern);
    f.lastByKind = { ...(f.lastByKind || {}), [prevKind]: f.productId };
    f.productId = p.id;
    if (!decorAllowed(p, f.decorId)) f.decorId = p.decors[0];
    f.pattern = pattern && p.patterns.includes(pattern) ? pattern : p.patterns.includes(f.pattern) ? f.pattern : p.patterns[0];
    if (kindOfPattern(f.pattern) !== 'straight') { f.diagonal = 0; }
  }
  /** Przełącza rodzaj podłogi; jeśli obecny produkt go nie obsługuje – ostatnio używany / własny / uniwersalny. */
  function switchKind(k) {
    const f = room.floor;
    if (kindOfPattern(f.pattern) === k) return;
    const cur = productById(f.productId, store.state.customProducts);
    const K = FLOOR_KINDS[k];
    store.snapshot(room);
    let p = productKinds(cur).includes(k) ? cur : null;
    if (!p && f.lastByKind?.[k]) { const q = allProducts().find((x) => x.id === f.lastByKind[k]); if (q && productKinds(q).includes(k)) p = q; }
    if (!p) p = [...store.state.customProducts].reverse().find((x) => productKinds(x).includes(k));
    if (!p) p = allProducts().find((x) => x.id === K.def) || allProducts().find((x) => productKinds(x).includes(k));
    applyProduct(p, K.patterns.find((x) => p.patterns.includes(x)));
    changed('floor'); setTab('floor', true);
    toast(t("{0}: {1} {2} ({3}×{4} mm)", K.name, p.brand, p.series, p.l, p.w));
  }

  function productPicker() {
    const all = allProducts();
    const brands = [...new Set(all.map((p) => p.brand))];
    const list = h('div', {});
    let filter = '';
    let kind = kindOfPattern(room.floor.pattern);
    const seg = h('div', { class: 'kind-seg small' });
    const drawSeg = () => {
      seg.innerHTML = '';
      seg.append(...Object.entries(FLOOR_KINDS).map(([k, K]) => h('button', { class: `kind-btn ${kind === k ? 'on' : ''}`, onclick: () => { kind = k; drawSeg(); draw(); } }, kindIcon(k), h('span', {}, K.short))));
    };
    const draw = () => {
      list.innerHTML = '';
      for (const b of brands) {
        const items = all.filter((p) => p.brand === b && productKinds(p).includes(kind) && `${p.brand} ${p.series} ${FLOOR_TYPES[p.type]}`.toLowerCase().includes(filter));
        if (!items.length) continue;
        list.append(h('h4', {}, b), ...items.map((p) => h('button', {
          class: `prod ${p.id === room.floor.productId ? 'on' : ''}`, onclick: () => {
            s.close(); store.snapshot(room);
            applyProduct(p, FLOOR_KINDS[kind].patterns.find((x) => p.patterns.includes(x)));
            changed('floor'); setTab('floor', true);
          },
        }, h('span', { class: 'prod-sw' }, lazySwatch(p.decors[0], 54, 34)), h('span', { class: 'prod-txt' }, h('b', {}, t(p.series)), h('small', {}, t("{0} · {1}×{2}×{3} mm · {4} m²/op.{5}", FLOOR_TYPES[p.type], p.l, p.w, p.t, fmt(p.pack, 3), p.check ? t(" · ⚠ orient.") : ''))))));
      }
      if (!list.children.length) list.append(h('p', { class: 'muted' }, t("Brak produktów – dodaj własne wymiary.")));
    };
    const search = h('input', { type: 'search', placeholder: t("Szukaj (marka, seria, rodzaj)…") });
    search.addEventListener('input', () => { filter = search.value.toLowerCase(); draw(); });
    drawSeg(); draw();
    const s = sheet(t("Wybierz podłogę"), h('div', {}, seg, search,
      h('button', { class: 'btn block', onclick: () => { s.close(); customProductSheet(kind); } }, t("+ Własne wymiary (dowolny format)")),
      list, h('p', { class: 'muted small' }, t("Wymiary i m² w paczce są orientacyjne (typowe dla serii). Przed zamówieniem sprawdź kartę produktu – możesz dodać własny produkt z dokładnymi danymi."))), { wide: true, full: true });
  }

  /**
   * Własny produkt: panel, jodełka albo jodełka francuska – w kilka stuknięć.
   * edit – istniejący własny produkt do poprawienia (zmiana wymiarów przelicza wszystkie pomieszczenia z tym produktem).
   */
  function customProductSheet(kind = 'straight', edit = null) {
    const p = edit ? { ...edit } : { id: `custom_${uid()}`, brand: 'Własne', series: '', type: 'laminat', l: 1380, w: 193, t: 8, ac: '', pack: 0, decors: Object.keys(DECORS), bevel: 2, custom: true };
    p.autoName = edit ? (edit.autoName ?? /^(Panel|Jodełka( francuska)?) \d+×\d+$/.test(edit.series)) : true;
    let k = edit ? kindOfPattern(edit.patterns[0]) : kind;
    if (!edit) [p.l, p.w, p.t, p.type] = SIZE_PRESETS[k][0];
    let packMode = edit && edit.pcs ? 'pcs' : 'm2';
    let pcs = edit?.pcs || null;
    const body = h('div', { class: 'form custom-prod' });
    const info = h('div', { class: 'callout small' });
    const autoName = () => `${{ straight: t("Panel"), hb: t("Jodełka"), chevron: t("Jodełka francuska") }[k]} ${p.l}×${p.w}`;
    const recalcInfo = () => {
      const pieceM2 = (p.l * p.w) / 1e6;
      const m2 = packMode === 'pcs' && pcs ? pcs * pieceM2 : p.pack;
      const n = m2 && pieceM2 ? Math.round(m2 / pieceM2) : 0;
      info.innerHTML = '';
      info.append(t("Klepka/panel: {0} m²", fmt(pieceM2, 4)), m2 ? t(" · paczka: {0} m² ({1} szt.)", fmt(m2, 3), n) : t(" · podaj zawartość paczki (albo zostaw puste – liczę wtedy sztuki)"));
      if (k !== 'straight' && p.l / p.w < 3) info.append(h('div', { class: 'warnc' }, t("⚠ Proporcja {0}:1 – jodełka wygląda dobrze przy klepce ok. 4–6 razy dłuższej niż szeroka.", fmt(p.l / p.w, 1))));
      if (k !== 'straight') info.append(h('div', { class: 'muted' }, k === 'chevron' ? t("Jodełka francuska: klepki A i B ze ściętymi końcami (45°) – liczę A i B osobno.") : t("Jodełka klasyczna: klepki A (lewe) i B (prawe) – liczę osobno, zamawiaj parami.")));
    };
    const draw = () => {
      body.innerHTML = '';
      const presets = h('div', { class: 'chips-wrap' }, SIZE_PRESETS[k].map(([l, w, tv, type]) => h('button', {
        class: `chip ${p.l === l && p.w === w ? 'on' : ''}`, onclick: () => { Object.assign(p, { l, w, t: tv, type }); draw(); },
      }, `${l}×${w}${type === 'winyl' ? t(" SPC") : type === 'deska' ? t(" drewno") : ''}`)));
      body.append(
        h('div', { class: 'kind-seg' }, Object.entries(FLOOR_KINDS).map(([kk, K]) => h('button', {
          class: `kind-btn ${k === kk ? 'on' : ''}`, onclick: () => { if (k === kk) return; k = kk; if (!edit) [p.l, p.w, p.t, p.type] = SIZE_PRESETS[k][0]; draw(); },
        }, kindIcon(kk), h('span', {}, K.short)))),
        field(t("Typowe formaty (mm)"), presets),
        h('div', { class: 'row3' },
          field(k === 'straight' ? t("Długość") : t("Długość klepki"), numInput(p.l, (v) => { p.l = Math.max(50, v || p.l); draw(); }, { unit: 'mm' })),
          field(t("Szerokość"), numInput(p.w, (v) => { p.w = Math.max(20, v || p.w); draw(); }, { unit: 'mm' })),
          field(t("Grubość"), numInput(p.t, (v) => { p.t = Math.max(1, v || p.t); recalcInfo(); }, { unit: 'mm', step: 0.5 }))),
        h('div', { class: 'row2' },
          field(t("Materiał"), selectInput(Object.entries(FLOOR_TYPES), p.type, (v) => { p.type = v; })),
          field(t("Paczka"), segmented([['m2', 'm²'], ['pcs', t("sztuki")]], packMode, (v) => { packMode = v; draw(); }))),
        packMode === 'm2'
          ? field(t("m² w paczce (opcjonalnie)"), numInput(p.pack || null, (v) => { p.pack = v || 0; recalcInfo(); }, { unit: 'm²', step: 0.001 }))
          : field(t("Sztuk w paczce"), numInput(pcs, (v) => { pcs = v || null; recalcInfo(); }, { unit: 'szt.' })),
        h('div', { class: 'row2' },
          field(t("Producent"), textInput(tr('pl', p.brand) === 'Własne' ? '' : p.brand, (v) => { p.brand = v.trim() || t("Własne"); }, t("np. Barlinek (opcjonalnie)"))),
          field(t("Nazwa"), textInput(p.autoName ? '' : p.series, (v) => { p.series = v.trim(); p.autoName = !p.series; }, autoName()))),
        info);
      recalcInfo();
    };
    draw();
    const save = (asNew) => {
      if (!(p.l > 0) || !(p.w > 0)) { toast(t("Podaj długość i szerokość")); return false; }
      const pieceM2 = (p.l * p.w) / 1e6;
      if (packMode === 'pcs' && pcs) { p.pack = Math.round(pcs * pieceM2 * 1000) / 1000; p.pcs = pcs; } else delete p.pcs;
      if (!(p.pack > 0)) p.pack = Math.round(Math.max(1, Math.round(1 / pieceM2)) * pieceM2 * 1000) / 1000; // brak danych – paczka ≈ 1 m²
      p.patterns = [...FLOOR_KINDS[k].patterns];
      p.ab = k !== 'straight';
      if (!p.series || p.autoName) { p.series = autoName(); p.autoName = true; }
      if (!p.ac) p.ac = p.type === 'winyl' ? '33' : p.type === 'deska' ? 'lakier/olej' : t("AC4");
      if (edit && !asNew) {
        Object.assign(edit, p);
        for (const pr of store.projects) for (const r of pr.rooms) if (r.floor.productId === edit.id) { if (!edit.patterns.includes(r.floor.pattern)) r.floor.pattern = edit.patterns[0]; invalidateLayout(r); }
        store.save(true);
        store.snapshot(room);
      } else {
        if (asNew) p.id = `custom_${uid()}`;
        store.state.customProducts.push(p); store.save(true);
        store.snapshot(room);
        applyProduct(p, FLOOR_KINDS[k].patterns[0]);
      }
      changed('floor'); setTab('floor', true);
      toast(edit && !asNew ? t("Zmieniono wymiary – przeliczono ułożenie") : t("Dodano: {0}", p.series));
      return true;
    };
    sheet(edit ? t("Zmień wymiary") : t("Własne wymiary"), body, {
      actions: edit
        ? [{ label: t("Zapisz jako nowy"), onClick: () => save(true) }, { label: t("Zapisz"), primary: true, onClick: () => save(false) }]
        : [{ label: t("Anuluj") }, { label: t("Użyj"), primary: true, onClick: () => save(false) }],
    });
  }

  // ======================= 3D =======================
  let scope3d = 'room';
  function render3D(c) {
    c.append(view3dEl);
    if (!view3d) {
      view3d = new View3D(view3dEl, { shadows: store.settings.shadows, quality: store.settings.quality, dark: isDark() });
      offTheme3d = onTheme((d) => view3d && view3d.setDark(d));
    }
    if (project.rooms.length < 2) scope3d = 'room';
    const key3d = () => `${scope3d}:${scope3d === 'flat' ? 'all' : room.id}`;
    const build = () => {
      const keep = view3d.lastKey === key3d();
      const o3 = { furniture: opts3d.furniture, skirting: opts3d.skirting, keepCamera: keep, doorColor: doorHex(project.doorDefaults), doorStyle: doorStyle(project.doorDefaults || {}), focus: room };
      if (scope3d === 'flat') {
        ensurePlaced(project);
        const shared = sharedWalls(project.rooms);
        const items = project.rooms.map((r) => ({ room: r, layout: roomLayout(r).layout, decorId: r.floor.decorId, pos: r.pos, halfWalls: shared.get(r.id), skipOpenings: new Set(), thresholds: [] }));
        const byId = Object.fromEntries(items.map((it) => [it.room.id, it]));
        for (const l of project.links || []) {
          const A = byId[l.a.r], B = byId[l.b.r];
          const oa = A?.room.openings.find((o) => o.id === l.a.o);
          if (!A || !B || !oa || !B.room.openings.some((o) => o.id === l.b.o)) continue;
          B.skipOpenings.add(l.b.o); // jedne drzwi rysujemy tylko raz
          const cont = A.room.floor.alignWith === B.room.id || B.room.floor.alignWith === A.room.id || (A.room.floor.alignWith && A.room.floor.alignWith === B.room.floor.alignWith);
          A.thresholds.push({ o: oa, continuous: cont, color: cont ? decorById(A.room.floor.decorId).base : '#c9c5bd', depth: Math.max(A.room.wallThickness || 12, B.room.wallThickness || 12) });
        }
        view3d.buildScene(items, o3);
      } else {
        const { layout } = roomLayout(room);
        view3d.build(room, layout, room.floor.decorId, o3);
      }
      view3d.lastKey = key3d();
      stale3d = false;
    };
    requestAnimationFrame(() => { view3d.resize(); if (stale3d || view3d.lastKey !== key3d()) build(); });
    const hint = h('div', { class: `hint3d ${project.rooms.length > 1 ? 'low' : ''}` });
    const setHint = () => { hint.textContent = view3d.mode === 'walk' ? t("Przeciągnij, aby się rozejrzeć · stuknij podłogę, aby przejść") : t("Obracaj palcem · dwa palce = przybliż/przesuń"); };
    const product = productById(room.floor.productId, store.state.customProducts);
    const decorStrip = h('div', { class: 'decor-strip' }, product.decors.map((d) => h('button', {
      class: `sw ${d === room.floor.decorId ? 'on' : ''}`, onclick: (e) => {
        room.floor.decorId = d; store.touch(project); invalidateLayout(room);
        decorStrip.querySelectorAll('.sw').forEach((x) => x.classList.remove('on')); e.currentTarget.classList.add('on');
        build(); label.textContent = decorById(d).name;
      },
    }, lazySwatch(d, 64, 36))));
    const label = h('div', { class: 'decor-label' }, decorById(room.floor.decorId).name);
    const dayBtn = h('button', {
      class: 'fab-mini', title: t("Dzień / wieczór"), onclick: () => {
        view3d.setLighting(view3d.lighting === 'evening' ? 'day' : 'evening');
        dayBtn.replaceChildren(icon(view3d.lighting === 'evening' ? 'moon' : 'sun'));
      },
    }, icon(view3d.lighting === 'evening' ? 'moon' : 'sun'));
    const tools = h('div', { class: 'overlay-top' },
      h('div', { class: 'stack-gap' },
        segmented([['orbit', t("Orbita")], ['top', t("Z góry")], ['walk', t("Spacer")]], view3d.mode, (v) => { view3d.setMode(v, true); setHint(); }),
        project.rooms.length > 1 ? segmented([['room', t("Pokój")], ['flat', t("Całe mieszkanie")]], scope3d, (v) => { scope3d = v; build(); }) : null),
      h('div', { class: 'row-gap' },
        dayBtn,
        h('button', { class: 'fab-mini', title: t("Ustawienia widoku"), onclick: () => opts3dSheet(build) }, icon('gear')),
        h('button', { class: 'fab-mini', title: t("Zdjęcie"), onclick: async () => { const cv = view3d.screenshot(); const blob = await canvasToBlob(cv, 'image/jpeg', 0.92); saveFile(`wizualizacja-${safeName(room.name)}.jpg`, 'image/jpeg', blob, { share: true }); } }, icon('camera'))));
    const bottom = h('div', { class: 'overlay-bottom' }, label, decorStrip,
      h('button', { class: 'btn small fin-btn', onclick: () => finishSheet('floor') }, ...icLabel('bucket', t("Kolory: podłoga, listwy, ściany, drzwi"))));
    c.append(tools, hint, bottom);
    setHint();
  }
  const opts3d = { furniture: true, skirting: true };

  // ======================= KOLORY I WYKOŃCZENIE =======================
  // Jedno miejsce na kolory: podłoga (dekor producenta), listwy (model + kolor), ściany, drzwi.
  const colorDot = (hex) => h('i', { class: 'fin-dot', style: { background: hex || '#f2efe8' } });
  /** Karta na zakładce Podłoga: szybki wybór dekoru + podsumowanie listew, ścian i drzwi. */
  function finishCard(product, pickDecor) {
    const f = room.floor;
    const dd = project.doorDefaults || {};
    const row = (sec, preview, label, value) => h('button', { class: 'fin-row', onclick: () => finishSheet(sec) },
      preview, h('span', { class: 'fin-txt' }, h('small', {}, label), h('b', {}, value)), h('span', { class: 'fin-go' }, '›'));
    const real = product.decors.filter(isRealDecor);
    const strip = pickDecor ? h('div', { class: 'fin-strip' }, (real.length ? real : product.decors).map((d) => h('button', {
      class: `sw ${d === f.decorId ? 'on' : ''}`, title: t(DECORS[d].name), onclick: () => pickDecor(d),
    }, lazySwatch(d, 80, 40), h('small', {}, DECORS[d].code || t(DECORS[d].name))))) : null;
    return h('div', { class: 'card finish-card' },
      h('div', { class: 'row-between' }, h('div', { class: 'label' }, t("Kolory i wykończenie")),
        h('button', { class: 'btn small', onclick: () => finishSheet('floor') }, t("Wszystkie kolory"))),
      strip,
      row('floor', swatch(f.decorId, 44, 28), t("Podłoga"), t(decorById(f.decorId).name)),
      row('skirting', colorDot(roomSkirting(room).hex), t("Listwy"), room.mat.skirting ? skirtingLabel(room) : t("bez listew")),
      row('walls', colorDot(room.wallColor), t("Ściany"), wallColorName(room.wallColor)),
      row('doors', colorDot(doorHex(dd)), t("Drzwi"), [dd.producer, dd.model, dd.finish].filter(Boolean).join(' · ') || t("nie wybrano")));
  }

  function finishSheet(start = 'floor') {
    let sec = start;
    let s = null;
    const body = h('div', { class: 'finish-sheet' });
    const touch = () => { store.touch(project); stale3d = true; };
    const chip = (on, onclick, hex, label, sub) => h('button', { class: `fin-chip ${on ? 'on' : ''}`, onclick },
      hex ? colorDot(hex) : null, h('span', {}, h('b', {}, label), sub ? h('small', {}, sub) : null));
    const allRooms = (fn, msg) => h('button', { class: 'btn small', onclick: () => { for (const r of project.rooms) if (r !== room) fn(r); touch(); toast(msg); } }, t("Zastosuj w całym zleceniu"));

    const floorSec = () => {
      const master = alignMaster(room);
      if (master) return [h('div', { class: 'callout' }, t("Podłoga ciągła z: {0}", master.name), h('br'), t("Kolor podłogi zmieniaj w pomieszczeniu „{0}”.", master.name))];
      const f = room.floor;
      const product = productById(f.productId, store.state.customProducts);
      const real = product.decors.filter(isRealDecor);
      const sw = (d) => h('button', {
        class: `sw ${d === f.decorId ? 'on' : ''}`, title: t(DECORS[d].name),
        onclick: () => { store.snapshot(room); f.decorId = d; changed('floor'); stale3d = true; draw(); },
      }, lazySwatch(d, 96, 44), h('small', {}, t(DECORS[d].name)));
      const more = real.length ? h('details', { class: 'fin-more' }, h('summary', {}, t("Kolory ogólne – gdy dekoru nie ma na liście")), h('div', { class: 'swatches' }, GENERIC_DECORS.map(sw))) : null;
      if (more && !isRealDecor(f.decorId)) more.open = true;
      return [
        h('div', { class: 'row-between' }, h('div', {}, h('div', { class: 'label' }, t("Produkt")), h('b', {}, `${product.brand} ${t(product.series)}`)),
          h('button', { class: 'btn small', onclick: () => { s.close(); productPicker(); } }, t("Zmień"))),
        h('div', { class: 'label' }, real.length ? t("Dekory producenta ({0})", real.length) : t("Kolor: {0}", t(decorById(f.decorId).name))),
        h('div', { class: 'swatches' }, (real.length ? real : product.decors).map(sw)),
        more,
        real.length ? h('p', { class: 'muted small' }, t("Nazwy i kody dekorów wg producenta. Kolor na ekranie jest poglądowy – przed zamówieniem sprawdź próbkę.")) : null,
      ];
    };

    const skirtSec = () => {
      const m = room.mat;
      const cur = roomSkirting(room);
      const out = [toggle(t("Listwy przypodłogowe"), m.skirting, (v) => { m.skirting = v; touch(); draw(); })];
      if (!m.skirting) return out;
      out.push(h('div', { class: 'label' }, t("Kolor: {0}", t(cur.col.n))),
        h('div', { class: 'fin-chips' }, cur.s.colors.map((c) => chip(c === cur.col, () => { m.skirtColor = c.n; touch(); draw(); }, colorHex(c, room.floor.decorId), t(c.n)))));
      for (const b of [...new Set(SKIRTINGS.map((x) => x.brand))]) {
        out.push(h('div', { class: 'label' }, b || t("Ogólne")),
          h('div', { class: 'fin-chips' }, SKIRTINGS.filter((x) => x.brand === b).map((x) => chip(x.id === cur.s.id, () => {
            m.skirtModel = x.id; m.skirtColor = x.colors[0].n; m.skirtingLen = x.len; touch(); draw();
          }, null, t(x.model), `${x.h} mm · ${t(x.mat)}`))));
      }
      out.push(allRooms((r) => { Object.assign(r.mat, { skirting: m.skirting, skirtModel: m.skirtModel, skirtColor: m.skirtColor, skirtingLen: m.skirtingLen }); }, t("Listwy ustawione we wszystkich pomieszczeniach")),
        h('p', { class: 'muted small' }, t("Wysokość i kolor listwy widać w 3D. Ilość sztuk i narożników liczy się w zakładce Materiały.")),
        h('p', { class: 'muted small' }, noSkirtLabel(room) ? t("Bez listwy: {0}. Zmienisz to na planie: stuknij ścianę → „Bez listwy”.", noSkirtLabel(room)) : t("Nie każda ściana potrzebuje listwy (np. zabudowa kuchenna): na planie stuknij ścianę → „Listwa ✓”, aby ją wyłączyć.")));
      return out;
    };

    const wallSec = () => {
      const setW = (c) => { room.wallColor = c; touch(); draw(); };
      const custom = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(room.wallColor || '') ? room.wallColor : '#efebe4' });
      custom.addEventListener('change', () => setW(custom.value));
      return [
        h('div', { class: 'label' }, t("Kolor ścian: {0}", wallColorName(room.wallColor))),
        h('div', { class: 'fin-chips' }, WALL_COLORS.map(([n, c]) => chip(String(room.wallColor).toLowerCase() === c, () => setW(c), c, t(n)))),
        h('label', { class: 'fin-custom' }, custom, h('span', {}, t("Własny kolor (np. z wzornika farb)"))),
        allRooms((r) => { r.wallColor = room.wallColor; }, t("Kolor ścian ustawiony we wszystkich pomieszczeniach")),
      ];
    };

    const doorSec = () => {
      const d = project.doorDefaults || (project.doorDefaults = {});
      const P = doorProducer(d.producer);
      const model = textInput(d.model, (v) => { d.model = v; touch(); }, P?.models[0] ? t("np. {0}", P.models[0]) : t("Model"));
      const finish = textInput(d.finish, (v) => { d.finish = v; touch(); }, t("np. dąb naturalny"));
      const groups = new Map();
      for (const c of doorColors(d.producer)) { if (!groups.has(c.g)) groups.set(c.g, []); groups.get(c.g).push(c); }
      const curHex = doorHex(d);
      return [
        h('p', { class: 'muted small' }, t("Wspólne dla wszystkich drzwi w zleceniu – trafia do zamówienia drzwi i do widoku 3D.")),
        h('div', { class: 'label' }, t("Producent")),
        h('div', { class: 'fin-chips' }, DOOR_DB.map((p) => chip(d.producer === p.name, () => { d.producer = p.name; touch(); draw(); }, null, p.name))),
        h('div', { class: 'label' }, t("Model / kolekcja")),
        P?.models.length ? h('div', { class: 'fin-chips small' }, P.models.map((x) => chip(d.model === x, () => { d.model = x; touch(); draw(); }, null, x))) : null,
        model,
        h('div', { class: 'label' }, t("Kolor / okleina")),
        ...[...groups].map(([g, list]) => [h('small', { class: 'muted fin-group' }, t(g)),
          h('div', { class: 'fin-chips' }, list.map((c) => chip(curHex === c.c && t(c.n) === d.finish, () => { d.finish = t(c.n); d.finishHex = c.c; d.finishHexFor = t(c.n); touch(); draw(); }, c.c, t(c.n))))]),
        finish,
        h('button', { class: 'btn block', onclick: () => { s.close(); app.push(doorsOrderScreen(app, project)); } }, ...icLabel('door', t("Zamówienie drzwi – przeszklenie, ościeżnica, klamka"))),
      ];
    };

    const draw = () => {
      body.innerHTML = '';
      body.append(segmented([['floor', t("Podłoga")], ['skirting', t("Listwy")], ['walls', t("Ściany")], ['doors', t("Drzwi")]], sec, (v) => { sec = v; draw(); }),
        ...({ floor: floorSec, skirting: skirtSec, walls: wallSec, doors: doorSec })[sec]().flat());
    };
    draw();
    s = sheet(t("Kolory i wykończenie – {0}", room.name), body, { wide: true, onClose: () => setTab(tab, true) });
  }
  function opts3dSheet(build) {
    sheet(t("Widok 3D"), h('div', { class: 'stack' },
      toggle(t("Pokaż meble"), opts3d.furniture, (v) => { opts3d.furniture = v; build(); }),
      toggle(t("Pokaż listwy przypodłogowe"), opts3d.skirting, (v) => { opts3d.skirting = v; build(); }),
      field(t("Wysokość pomieszczenia"), numInput(room.height, (v) => { room.height = v || 260; store.touch(project); build(); }, { unit: 'cm' })),
      field(t("Grubość ścian"), numInput(room.wallThickness, (v) => { room.wallThickness = v || 12; store.touch(project); build(); }, { unit: 'cm' }))));
  }

  // ======================= MATERIAŁY =======================
  function renderMaterials(c) {
    const wrap = h('div', { class: 'scroll pad' });
    c.append(wrap);
    // podsumowanie projektu
    const tot = project.rooms.reduce((a, r) => a + roomArea(r), 0);
    const bought = project.bought || (project.bought = {});
    let nAll = 0, nDone = 0;
    const progTxt = h('span', {}), progBar = h('div', { class: 'bar' });
    const updProg = () => { progTxt.textContent = nAll ? t("Kupione: {0} z {1}", nDone, nAll) : ''; progBar.style.width = `${nAll ? (100 * nDone) / nAll : 0}%`; };
    const summary = h('div', { class: 'card' },
      h('div', { class: 'row-between' }, h('b', {}, t("Całe zlecenie: {0} m²", fmt(tot))), h('span', { class: 'muted small' }, plural(project.rooms.length, 'pomieszczenie', 'pomieszczenia', 'pomieszczeń'))),
      h('div', { class: 'buy-prog' }, h('div', { class: 'progress' }, progBar), h('div', { class: 'row-between small muted' }, progTxt,
        h('button', { class: 'linkish', onclick: () => { project.bought = {}; store.touch(project); setTab('mat', true); } }, t("Wyczyść odhaczenia")))),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn small', onclick: () => shareText(t("Lista materiałów"), shoppingText(project)) }, ...icLabel('cart', t("Wyślij listę zakupów"))),
        h('button', { class: 'btn small', onclick: () => app.push(doorsOrderScreen(app, project)) }, ...icLabel('door', t("Zamówienie drzwi"))),
        h('button', { class: 'btn small', onclick: () => printHtml(installCardHtml(project), t("Karta montażu")) }, ...icLabel('print', t("Karta montażu")))));
    wrap.append(summary);
    // widok: suma na całe zlecenie (to się kupuje w hurtowni) albo rozpiska na pomieszczenia (tu też ustawienia)
    const view = project.rooms.length > 1 ? (project.matView || 'all') : 'rooms';
    if (project.rooms.length > 1) {
      const sw = segmented([['all', t("Całe zlecenie")], ['rooms', t("Pomieszczenia")]], view, (v) => { project.matView = v; store.touch(project); setTab('mat', true); });
      sw.classList.add('mat-view');
      summary.insertBefore(sw, summary.children[1]);
    }
    /** Pozycja listy zakupów: miniatura · nazwa i szczegóły · ilość · odhaczenie „kupione”. */
    const line = (k, thumb, name, val, sub, sub2) => {
        nAll++; if (bought[k]) nDone++;
        const row = h('div', { class: `mline buy ${bought[k] ? 'done' : ''}` },
          h('span', { class: 'm-thumb' }, typeof thumb === 'string' ? icon(thumb) : thumb),
          h('span', { class: 'm-name' }, name, sub ? h('small', {}, sub) : null, sub2 ? h('small', {}, sub2) : null),
          h('b', { class: 'm-qty' }, val));
        const chk = h('button', {
          class: 'm-check', 'aria-label': t("Kupione: {0}", name), 'aria-pressed': String(!!bought[k]),
          onclick: () => {
            if (bought[k]) { delete bought[k]; nDone--; } else { bought[k] = true; nDone++; }
            row.classList.toggle('done', !!bought[k]); chk.setAttribute('aria-pressed', String(!!bought[k]));
            store.touch(project); updProg();
          },
        }, icon('check'));
        row.append(chk);
        return row;
    };
    if (view === 'all') renderTotals(wrap, line);
    for (const r of view === 'rooms' ? project.rooms : []) {
      const mt = roomMaterials(r);
      const o = mt.order;
      const lines = [];
      const L = (key, ...a) => lines.push(line(`${r.id}:${key}`, ...a));
      if (o) L('floor', swatch(r.floor.decorId, 44, 44), `${t(mt.product.brand)} ${t(mt.product.series)}`, t("{0} op.", o.packsSim), t("{0} · {1} szt. + {2}% → {3} szt. · {4} m²", t(decorById(r.floor.decorId).name), mt.layout.planks, r.floor.reserve, o.simPlanks, fmt(o.packsSim * mt.product.pack)));
      if (mt.underlay) L('underlay', 'layers', t("Podkład"), t("{0} op.", mt.underlay.rolls), t("{0} m² (op. {1} m²)", fmt(mt.underlay.m2), mt.underlay.roll));
      if (mt.foil) L('foil', 'foil', t("Folia PE 0,2 mm"), `${Math.ceil(mt.foil.m2)} m²`, t("zakład 20 cm + wywinięcie"));
      if (mt.skirting) {
        L('skirting', 'skirting', t("Listwy przypodłogowe"), t("{0} szt.", mt.skirting.pieces), `${skirtingLabel(r)} · ${t("{0} mb, dł. {1} m", fmt(mt.skirtingM), mt.skirting.len)}${noSkirtLabel(r) ? ` · ${t("bez listwy: {0}", noSkirtLabel(r))}` : ''}`);
        L('corners', 'corner', t("Narożniki wewn. / zewn."), `${mt.skirting.cornersIn} / ${mt.skirting.cornersOut}`);
        L('caps', 'clip', t("Zaślepki · łączniki · klipsy"), `${mt.skirting.endCaps} · ${mt.skirting.joints} · ${mt.skirting.clips}`);
      }
      if (mt.thresholds?.length) L('thresholds', 'threshold', t("Listwy w drzwiach i przejściach"), t("{0} szt.", mt.thresholds.length), mt.thresholds.map((x) => `${thresholdText(x)}${x.other ? ` → ${x.other}` : ''}`).join(' · '));
      if (mt.leveling) L('leveling', 'bucket', t("Masa samopoziomująca"), plural(mt.leveling.bags, 'worek', 'worki', 'worków'), t("{0} kg przy {1} mm", fmt(mt.leveling.kg, 0), mt.leveling.mm));
      if (mt.primer) L('primer', 'bucket', t("Grunt"), t("{0} l", Math.ceil(mt.primer.l)));
      if (mt.glue) L('glue', 'glue', t("Klej"), t("{0} kg", mt.glue.kg));
      L('wedges', 'wedge', t("Kliny dystansowe"), t("{0} opak.", mt.wedges));
      const m = r.mat;
      const setM = (k, v) => { m[k] = v; store.touch(project); invalidateLayout(r); setTab('mat', true); };
      const opts = h('details', { class: 'mat-opts' }, h('summary', {}, t("Ustawienia materiałów i podłoża")),
        h('div', { class: 'stack' },
          field(t("Podłoże"), selectInput([['beton', t("Wylewka cementowa / beton")], ['anhydryt', t("Anhydryt")], ['drewno', t("Drewniane / OSB")], ['stara', t("Stara podłoga (płytki, PCV)")]], r.subfloor, (v) => { r.subfloor = v; setM('foil', v !== 'drewno'); })),
          toggle(t("Ogrzewanie podłogowe"), r.heating, (v) => { r.heating = v; store.touch(project); setTab('mat', true); }),
          toggle(t("Podkład"), m.underlay, (v) => setM('underlay', v)),
          m.underlay ? field(t("Podkład – m² w opakowaniu"), numInput(m.underlayRoll, (v) => setM('underlayRoll', v || 10), { unit: 'm²' })) : null,
          toggle(t("Folia paroizolacyjna"), m.foil, (v) => setM('foil', v)),
          toggle(t("Listwy przypodłogowe"), m.skirting, (v) => setM('skirting', v)),
          m.skirting ? field(t("Długość listwy"), selectInput([[220, '2,2 m'], [240, '2,4 m'], [250, '2,5 m'], [260, '2,6 m'], [270, '2,7 m']], m.skirtingLen, (v) => setM('skirtingLen', +v))) : null,
          toggle(t("Listwy progowe w drzwiach/przejściach"), m.thresholds, (v) => setM('thresholds', v)),
          toggle(t("Demontaż starej podłogi"), m.demolition, (v) => setM('demolition', v)),
          toggle(t("Wylewka samopoziomująca"), m.leveling, (v) => setM('leveling', v)),
          m.leveling ? field(t("Średnia grubość wylewki"), numInput(m.levelMm, (v) => setM('levelMm', v || 3), { unit: 'mm' })) : null,
          toggle(t("Gruntowanie"), m.priming, (v) => setM('priming', v)),
          toggle(t("Klejenie (parkiet/winyl klejony)"), m.glue, (v) => setM('glue', v)),
          field(t("Notatki do pomieszczenia"), textInput(r.notes, (v) => { r.notes = v; store.touch(project); }, t("np. próg do łazienki, rura CO")))));
      const tips = [];
      if (r.heating) tips.push(t("Ogrzewanie podłogowe: sprawdź dopuszczenie produktu, opór cieplny podłogi z podkładem ≤ 0,15 m²K/W, protokół wygrzewania."));
      if (r.subfloor === 'anhydryt') tips.push(t("Anhydryt: wilgotność ≤ 0,5% CM (z ogrzewaniem ≤ 0,3%). Przeszlifować mleczko."));
      if (r.subfloor === 'beton') tips.push(t("Beton/wylewka: wilgotność ≤ 2,0% CM{0}.", r.heating ? t(" (z ogrzewaniem ≤ 1,8%)") : ''));
      for (const x of mt.thresholds || []) if (x.tooHigh) tips.push(t("Drzwi do: {0} – różnica poziomów {1} mm. Zwykła listwa przejściowa tego nie wyrówna: podnieś niższą podłogę (masa, płyta) albo zastosuj próg najazdowy.", x.other, fmt(x.diff, 1)));
      const maxSide = Math.max(bbox(r.pts).w, bbox(r.pts).h) / 100;
      if (maxSide > 12) tips.push(t("Długość pola {0} m – sprawdź maks. długość bez dylatacji wg producenta (często 10–13 m).", fmt(maxSide, 1)));
      wrap.append(h('div', { class: 'card' },
        h('div', { class: 'row-between' }, h('h3', {}, r.name), h('span', { class: 'pill' }, `${fmt(mt.m2)} m²`)),
        ...lines, ...tips.map((tv) => h('div', { class: 'tip' }, icon('info'), h('span', {}, tv))), opts));
    }
    updProg();
    // drzwi
    const doors = [];
    for (const r of project.rooms) for (const o of r.openings) if (o.type === 'door' && o.install) doors.push([r, o]);
    const dc = h('div', { class: 'card' }, h('h3', {}, t("Drzwi do montażu ({0})", doors.length)));
    if (!doors.length) dc.append(h('p', { class: 'muted small' }, t("Dodaj drzwi na planie i zaznacz „Montuję te drzwi”.")));
    for (const [r, o] of doors) {
      const di = doorInfo(r, o, roomLayout(r).product);
      dc.append(h('div', { class: 'door-item', onclick: () => { room = r; updateChips(); setTab('plan'); setTimeout(() => { editor.sel = { kind: 'opening', id: o.id }; updatePlanPanel(); editor.redraw(); openingSheet(o); }, 50); } },
        h('div', { class: 'row-between' }, h('b', {}, `${r.name} – „${o.size}” ${di.hand}`), h('span', { class: 'pill' }, di.frame)),
        h('div', { class: 'muted small' }, t("Skrzydło {0} · otwór {1} · {2}{3}", di.leaf, di.holeW, di.lock, o.bathroom ? t(" · tuleje") : '')),
        ...di.checks.map((ch) => h('div', { class: `small ${ch.bad ? 'bad' : 'ok'}` }, `${ch.bad ? '⚠' : '✓'} ${ch.t}`))));
    }
    wrap.append(dc);
  }

  /** Całe zlecenie: te same materiały ze wszystkich pomieszczeń w jednej pozycji. */
  function renderTotals(wrap, line) {
    const pm = projectMaterials(project);
    const lines = [];
    const L = (key, ...a) => lines.push(line(`all:${key}`, ...a));
    for (const f of pm.floors) {
      const p = f.product;
      L(`floor:${f.key}`, swatch(f.decorId, 44, 44), `${t(p.brand)} ${t(p.series)}`, t("{0} op.", f.packs),
        t("{0} · {1} m² podłogi · {2} m² w paczkach", t(decorById(f.decorId).name), fmt(f.m2), fmt(f.packs * p.pack)),
        f.rooms.length > 1 ? f.rooms.map((x) => `${x.name} ${x.packs}`).join(' · ') : null);
    }
    for (const u of pm.underlay) L(`underlay:${u.roll}`, 'layers', t("Podkład"), t("{0} op.", u.rolls), t("{0} m² (op. {1} m²)", fmt(u.m2), u.roll));
    if (pm.foil) L('foil', 'foil', t("Folia PE 0,2 mm"), `${Math.ceil(pm.foil)} m²`, t("zakład 20 cm + wywinięcie"));
    for (const s of pm.skirting) {
      L(`skirting:${s.key}`, 'skirting', t("Listwy przypodłogowe"), t("{0} szt.", s.pieces), `${s.label} · ${t("{0} mb, dł. {1} m", fmt(s.m), s.len)}`);
      L(`corners:${s.key}`, 'corner', t("Narożniki wewn. / zewn."), `${s.cornersIn} / ${s.cornersOut}`);
      L(`caps:${s.key}`, 'clip', t("Zaślepki · łączniki · klipsy"), `${s.endCaps} · ${s.joints} · ${s.clips}`);
    }
    if (pm.thresholds.length) L('thresholds', 'threshold', t("Listwy w drzwiach i przejściach"), t("{0} szt.", pm.thresholds.reduce((a, x) => a + x.n, 0)), pm.thresholds.map((x) => thresholdText(x)).join(' · '));
    if (pm.leveling) L('leveling', 'bucket', t("Masa samopoziomująca"), plural(pm.leveling.bags, 'worek', 'worki', 'worków'),
      t("{0} kg przy {1} mm", fmt(pm.leveling.kg, 0), pm.leveling.mm[0] === pm.leveling.mm[1] ? pm.leveling.mm[0] : pm.leveling.mm.join('–')));
    if (pm.primer) L('primer', 'bucket', t("Grunt"), t("{0} l", Math.ceil(pm.primer)));
    if (pm.glue) L('glue', 'glue', t("Klej"), t("{0} kg", pm.glue));
    if (pm.wedges) L('wedges', 'wedge', t("Kliny dystansowe"), t("{0} opak.", pm.wedges), t("przechodzą z pokoju do pokoju"));
    wrap.append(h('div', { class: 'card' },
      h('div', { class: 'row-between' }, h('h3', {}, t("Razem na całe zlecenie")), h('span', { class: 'pill' }, `${fmt(pm.area)} m²`)),
      lines.length ? lines : h('p', { class: 'muted small' }, t("Dodaj pomieszczenia i wybierz podłogę – tu pojawi się suma materiałów.")),
      h('p', { class: 'muted small' }, t("Podkład, masę i grunt liczę z sumy metrów, więc resztki z jednego pokoju idą do następnego. Ustawienia każdego pomieszczenia są w widoku „Pomieszczenia”."))));
  }

  // ======================= WYCENA =======================
  function renderQuote(c) {
    const wrap = h('div', { class: 'scroll pad' });
    c.append(wrap);
    const q = project.quote || (project.quote = { includeMaterials: true, discount: 0, vat: null, notes: '' });
    const s = store.settings;
    const re = () => { store.touch(project); setTab('quote', true); };
    const res = projectQuote(project);
    // rodzaj wyceny: z materiałem albo sama robocizna (materiał kupuje klient); ostatni wybór = domyślny dla nowych zleceń
    const laborOnly = q.includeMaterials === false;
    wrap.append(h('div', { class: 'card quote-kind' },
      segmented([['all', t("Robocizna + materiał")], ['labor', t("Sama robocizna")]], laborOnly ? 'labor' : 'all', (v) => {
        q.includeMaterials = v !== 'labor'; s.laborOnly = v === 'labor'; re();
      }),
      h('p', { class: 'muted small' }, laborOnly ? t("Wycena zawiera tylko robociznę i pozycje dodatkowe. Na PDF i w SMS-ie będzie dopisek, że materiał jest po stronie klienta.") : t("Wycena zawiera robociznę i materiał (panele, podkład, listwy…). Lista zakupów działa w obu wariantach."))));
    wrap.append(h('div', { class: 'card' },
      h('div', { class: 'row-between' }, h('div', {}, h('div', { class: 'label' }, t("Klient")), h('b', {}, project.client?.name || t("— brak danych —")), h('div', { class: 'muted small' }, project.client?.address || '')),
        h('button', { class: 'btn small', onclick: () => clientSheet() }, t("Edytuj"))),
      h('div', { class: 'row2' },
        field(t("VAT"), selectInput(vatOptions(q.vat ?? s.vat), q.vat ?? s.vat, (v) => { q.vat = v === 'zw' ? 'zw' : +v; re(); })),
        field(t("Rabat"), numInput(q.discount, (v) => { q.discount = v || 0; re(); }, { unit: '%' }))),
      toggle(t("Dojazd / transport"), q.transport !== false, (v) => { q.transport = v; re(); })));
    // ceny materiału podłogowego
    if (q.includeMaterials !== false) {
      const pc = h('div', { class: 'card' }, h('div', { class: 'label' }, t("Cena materiału podłogowego (netto za m²)")));
      let empty = 0;
      for (const r of project.rooms) {
        const p = productById(r.floor.productId, store.state.customProducts);
        const val = r.mat.matPrice ?? s.productPrices[p.id] ?? '';
        if (val === '' || val == null) empty++;
        const inp = numInput(val, (v) => { r.mat.matPrice = v; if (v != null) s.productPrices[p.id] = v; store.save(); re(); }, { unit: perUnit("m²"), step: 0.01 });
        inp.querySelector('input').placeholder = t("wpisz cenę, np. 59,90");
        pc.append(field(`${r.name}: ${p.brand} ${p.series}`, inp));
      }
      if (empty) pc.insertBefore(h('div', { class: 'empty-hint' }, icon('info'), h('span', {}, t("Wpisz cenę za m², żeby panele doliczyły się do wyceny. Bez ceny {0}.", empty === 1 ? t("ten materiał nie jest liczony") : t("te materiały nie są liczone")))), pc.children[1]);
      wrap.append(pc);
    }
    const table = (title, items, editable) => h('div', { class: 'card' }, h('div', { class: 'row-between' }, h('h3', {}, title), editable ? h('button', { class: 'btn small', onclick: () => app.openSettings('rates') }, t("Stawki")) : null),
      ...items.map((it) => h('div', { class: 'qline' }, h('span', {}, lineName(it), h('small', {}, `${fmt(it.qty, it.qty % 1 ? 2 : 0)} ${t(it.unit)} × ${money(it.price)}`)), h('b', {}, money(it.qty * it.price)))));
    wrap.append(table(t("Robocizna"), res.labor, true));
    // pozycje dodatkowe
    const ex = h('div', { class: 'card' }, h('h3', {}, t("Pozycje dodatkowe")));
    (project.extras || []).forEach((e, i) => {
      ex.append(h('div', { class: 'extra-row' },
        textInput(e.name, (v) => { e.name = v; re(); }, t("Nazwa")),
        numInput(e.qty, (v) => { e.qty = v || 0; re(); }, { width: '64px' }),
        selectInput([['szt.', t("szt.")], ['m²', 'm²'], ['mb', t("mb")], ['kpl.', t("kpl.")], ['h', t("h")]], e.unit, (v) => { e.unit = v; re(); }),
        numInput(e.price, (v) => { e.price = v || 0; re(); }, { unit: curSym(), width: '70px' }),
        h('button', { class: 'icon-btn', onclick: () => { project.extras.splice(i, 1); re(); } }, icon('trash'))));
    });
    const presets = [[t("Skucie płytek"), 'm²', 35], [t("Szlifowanie podłoża"), 'm²', 12], [t("Wniesienie materiału"), 'kpl.', 100], [t("Montaż listwy dylatacyjnej"), 'szt.', 30], [t("Wywóz gruzu"), 'kpl.', 250], [t("Podcięcie drzwi"), 'szt.', 40]];
    ex.append(h('div', { class: 'btn-row' },
      h('button', { class: 'btn small', onclick: () => { (project.extras ||= []).push({ name: '', qty: 1, unit: 'szt.', price: 0 }); re(); } }, t("+ Pozycja")),
      selectInput([['', t("Szybko dodaj…")], ...presets.map((p, i) => [i, p[0]])], '', (v) => { if (v === '') return; const p = presets[+v]; (project.extras ||= []).push({ name: p[0], qty: 1, unit: p[1], price: p[2] }); re(); })));
    wrap.append(ex);
    if (res.materials.length) wrap.append(table(t("Materiały"), res.materials, false));
    wrap.append(h('div', { class: 'card totals' },
      h('div', { class: 'qline' }, h('span', {}, t("Robocizna netto")), h('b', {}, money(res.laborNet))),
      res.materials.length ? h('div', { class: 'qline' }, h('span', {}, t("Materiały netto")), h('b', {}, money(res.matNet))) : null,
      res.discount ? h('div', { class: 'qline' }, h('span', {}, t("Rabat {0}%", res.discount)), h('b', {}, `−${money((res.laborNet + res.matNet) * res.discount / 100)}`)) : null,
      h('div', { class: 'qline' }, h('span', {}, t("Razem netto")), h('b', {}, money(res.net))),
      h('div', { class: 'qline' }, h('span', {}, res.vat === 'zw' ? t("VAT zw.") : t("VAT {0}%", res.vat)), h('b', {}, money(res.vatVal))),
      h('div', { class: 'qline big' }, h('span', {}, t("Brutto")), h('b', {}, money(res.gross)))),
      h('div', { class: 'card' }, field(t("Uwagi na wycenie"), h('textarea', { rows: 3, onchange: (e) => { q.notes = e.target.value; store.touch(project); } }, t(q.notes || '')))),
      h('button', { class: 'btn block client-link-btn', onclick: () => quotePreviewSheet(project) }, ...icLabel('eye', t("Podgląd wyceny – co i za ile + suma"))));
    // pasek na dole: kwota zawsze widoczna + akcje
    wrap.classList.add('with-bar');
    c.append(h('div', { class: 'quote-bar' },
      h('div', { class: 'qb-total', onclick: () => wrap.querySelector('.totals')?.scrollIntoView({ behavior: 'smooth', block: 'center' }) },
        h('small', {}, res.vat === 'zw' ? t("Do zapłaty") : t("Do zapłaty (brutto)")), h('b', {}, money(res.gross))),
      h('button', { class: 'btn primary', onclick: () => printHtml(quoteHtml(project), t("Wycena {0}", project.name)) }, ...icLabel('print', t("PDF"))),
      h('button', { class: 'btn', 'aria-label': t("Wyślij tekst wyceny"), onclick: () => shareText(t("Wycena – {0}", project.name), quoteText(project)) }, ...icLabel('send', t("Wyślij")))));
  }

  // ======================= POMIESZCZENIA / PROJEKT =======================
  async function addRoom() {
    const names = [t("Salon"), t("Sypialnia"), t("Pokój dziecięcy"), t("Gabinet"), t("Kuchnia"), t("Przedpokój"), t("Korytarz"), t("Łazienka"), t("Garderoba"), t("Jadalnia")];
    const used = new Set(project.rooms.map((r) => r.name));
    const pick = h('div', { class: 'chips-wrap' }, names.map((n) => h('button', { class: `chip ${used.has(n) ? 'dim' : ''}`, onclick: () => { s.close(); create(n); } }, n)));
    const create = (name) => {
      const r = newRoom(name, ['Korytarz', 'Przedpokój'].includes(tr('pl', name)) ? 450 : 400, ['Korytarz', 'Przedpokój'].includes(tr('pl', name)) ? 140 : 350);
      const prevRoom = room;
      r.floor = { ...prevRoom.floor, startWall: 0, shiftU: 0, shiftV: 0 };
      r.mat = { ...prevRoom.mat };
      r.wallColor = prevRoom.wallColor; r.height = prevRoom.height; r.wallThickness = prevRoom.wallThickness;
      project.rooms.push(r); store.touch(project);
      room = r; updateChips(); setTab('plan', true);
      setTimeout(() => shapeSheet(), 200);
    };
    const s = sheet(t("Nowe pomieszczenie"), h('div', {}, pick, h('button', { class: 'btn block', onclick: async () => { s.close(); const n = await textDlg(t("Nazwa pomieszczenia"), ''); if (n) create(n); } }, t("Inna nazwa…"))));
  }
  function roomSheet() {
    const body = h('div', { class: 'form' },
      field(t("Nazwa"), textInput(room.name, (v) => { room.name = v || room.name; store.touch(project); updateChips(); })),
      h('div', { class: 'row2' },
        field(t("Wysokość"), numInput(room.height, (v) => { room.height = v || 260; changed('meta'); }, { unit: 'cm' })),
        field(t("Grubość ścian (rysunek)"), numInput(room.wallThickness, (v) => { room.wallThickness = v || 12; changed('meta'); }, { unit: 'cm' }))));
    const s = sheet(t("Pomieszczenie: {0}", room.name), body, {
      actions: [
        { label: t("Usuń"), danger: true, onClick: async () => { if (project.rooms.length < 2) { toast(t("Zlecenie musi mieć choć jedno pomieszczenie")); return false; } if (!(await confirmDlg(t("Usunąć „{0}”?", room.name), { ok: t("Usuń"), danger: true }))) return false; project.rooms = project.rooms.filter((r) => r !== room); room = project.rooms[0]; store.touch(project); updateChips(); setTab(tab, true); } },
        { label: t("Duplikuj"), onClick: () => { const r = JSON.parse(JSON.stringify(room)); r.id = uid(); r.name += t(" (kopia)"); project.rooms.push(r); room = r; store.touch(project); updateChips(); setTab(tab, true); } },
        { label: t("OK"), primary: true },
      ],
    });
  }
  function clientSheet() {
    const c = project.client || (project.client = {});
    const body = h('div', { class: 'form' },
      field(t("Nazwa zlecenia"), textInput(project.name, (v) => { project.name = v || project.name; store.touch(project); updateHeader(); })),
      field(t("Klient"), textInput(c.name, (v) => { c.name = v; store.touch(project); updateHeader(); }, t("Imię i nazwisko / firma"))),
      field(t("Telefon"), textInput(c.phone, (v) => { c.phone = v; store.touch(project); }, '', 'tel')),
      field(t("E-mail"), textInput(c.email, (v) => { c.email = v; store.touch(project); }, '', 'email')),
      field(t("Adres inwestycji"), textInput(c.address, (v) => { c.address = v; store.touch(project); })),
      field(t("Status"), selectInput(Object.entries(STATUS), project.status, (v) => { project.status = v; store.touch(project); if (v === 'zakonczone') askReview(); })),
      field(t("Termin montażu"), h('input', { type: 'date', value: projectDates(project).start || '', onchange: (e) => { projectDates(project).start = e.target.value; project.date = e.target.value; store.touch(project); } })),
      field(t("Notatki"), h('textarea', { rows: 3, onchange: (e) => { project.notes = e.target.value; store.touch(project); } }, project.notes || '')),
      c.phone ? h('a', { class: 'btn block', href: `tel:${c.phone.replace(/[^\d+]/g, '')}` }, ...icLabel('phone', t("Zadzwoń do klienta"))) : null);
    sheet(t("Dane zlecenia"), body, { actions: [{ label: t("Gotowe"), primary: true }], onClose: () => { if (tab === 'job') setTab('job', true); } });
  }
  function projectMenu() {
    const s = sheet(t("Zlecenie"), h('div', { class: 'menu-list' },
      h('button', { onclick: () => { s.close(); clientSheet(); } }, icon('person'), t("Dane klienta i zlecenia")),
      h('button', { onclick: () => { s.close(); checklistSheet(project); } }, icon('list'), t("Checklista montera")),
      h('button', { onclick: () => { s.close(); app.push(cutPlanScreen(app, project, room)); } }, icon('floor'), t("Plan cięć – {0}", room.name)),
      h('button', { onclick: () => { s.close(); app.push(contractScreen(app, project)); } }, icon('sign'), t("Umowa z klientem")),
      h('button', { onclick: () => { s.close(); app.push(protocolScreen(app, project)); } }, icon('pencil'), t("Protokół odbioru z podpisem")),
      h('button', { onclick: () => { s.close(); app.push(doorsOrderScreen(app, project)); } }, icon('door'), t("Drzwi do zamówienia")),
      h('button', { onclick: () => { s.close(); shareText(t("Lista materiałów"), shoppingText(project)); } }, icon('share'), t("Udostępnij listę zakupów")),
      h('button', { onclick: () => { s.close(); printHtml(installCardHtml(project), t("Karta montażu")); } }, icon('floor'), t("Karta montażu (PDF)")),
      h('button', { onclick: () => { s.close(); printHtml(quoteHtml(project), t("Wycena")); } }, icon('money'), t("Wycena (PDF)")),
      h('button', { onclick: () => { s.close(); quotePreviewSheet(project); } }, icon('eye'), t("Podgląd wyceny")),
      h('button', { onclick: () => { s.close(); const p = store.duplicateProject(project.id); toast(t("Utworzono kopię")); app.openProject(p.id); } }, icon('copy'), t("Duplikuj zlecenie")),
      h('button', { onclick: async () => {
        s.close();
        const name = await textDlg(t("Nazwa szablonu"), project.name.replace(/\s*\(kopia\)$/, ''), t("np. Osiedle Zielone – M3 typ B"));
        if (name == null) return;
        store.saveTemplate(project, name);
        toast(t("Zapisano szablon – wybierzesz go przy „Nowe zlecenie”"), 3500);
      } }, icon('layers'), t("Zapisz jako szablon")),
      h('button', { onclick: () => { s.close(); saveFile(`zlecenie-${safeName(project.name)}.json`, 'application/json', JSON.stringify({ app: 'monter-podlog', version: 1, projects: [project] }, null, 1), { share: true }); } }, icon('share'), t("Eksport zlecenia (plik)")),
      h('button', { class: 'danger', onclick: async () => { s.close(); if (await confirmDlg(t("Usunąć zlecenie „{0}” razem ze zdjęciami? Tej operacji nie można cofnąć.", project.name), { ok: t("Usuń"), danger: true })) { deleteProjectPhotos(project.id).catch(() => {}); store.removeProject(project.id); app.back(); } } }, icon('trash'), t("Usuń zlecenie"))));
  }

  updateChips();
  renderNav();
  setTab(tab, true);
  return {
    el,
    destroy() { cleanupTab(); if (view3d) { view3d.dispose(); view3d = null; } if (offTheme3d) offTheme3d(); },
    onShow() { updateChips(); if (tab === 'job') setTab('job', true); },
    startTour() { projectTour(setTab, (k) => nav.querySelector(`[data-tab="${k}"]`)); },
  };
}

export function safeName(s) { return String(s || '').toLowerCase().replace(/[ąćęłńóśźż]/g, (c) => 'acelnoszz'['ąćęłńóśźż'.indexOf(c)]).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'plik'; }
