// Obliczenia materiałów, drzwi i wyceny.
import { area, perimeter, dist, sub, norm, dot, mul, inwardNormal, interiorAngle } from './geom.js';
import { productById, DOOR_SIZES, DOOR_HOLE_H, DOOR_LEAF_H, frameRangeFor, LOCK_TYPES, PATTERNS } from './catalog.js';
import { computeLayout, orderInfo, frameFrom } from './layout.js';
import { store } from './store.js';
import { toWorld, toRoom, dirToWorld, dirToRoom } from './place.js';
import { roomArea, obstacleSkirting } from './obstacles.js';
import { t, T, LOC } from './i18n.js';

const layoutCache = new Map();

/** Pomieszczenie, z którym podłoga jest ciągła (ten sam kierunek i linie rzędów), jeśli da się je wyznaczyć. */
export function alignMaster(room) {
  const mid = room.floor.alignWith;
  if (!mid || mid === room.id || !room.pos) return null;
  const f = store.findRoom(mid);
  const m = f && f.room;
  if (!m || !m.pos || m.floor.alignWith) return null;
  return m;
}

export function roomLayout(room) {
  const master = alignMaster(room);
  const floor = master ? { ...room.floor, productId: master.floor.productId, pattern: master.floor.pattern, diagonal: master.floor.diagonal } : room.floor;
  const product = productById(floor.productId, store.state.customProducts);
  const mKey = master ? JSON.stringify([master.pts, master.floor, master.pos, room.pos]) : '';
  const key = JSON.stringify([room.pts, floor, product.l, product.w, product.id, mKey, room.obstacles || []]);
  const hit = layoutCache.get(room.id);
  if (hit && hit.key === key) return hit.value;
  let opts = {};
  if (master) {
    const ml = roomLayout(master).layout;
    if (ml) {
      const fw = ml.frame;
      const C = toRoom(room, toWorld(master, fw.C));
      const u = dirToRoom(room, dirToWorld(master, fw.u)), v = dirToRoom(room, dirToWorld(master, fw.v));
      opts = { frame: frameFrom(C, u, v, room.floor.startWall, 100), align: { v0: ml.v0, u0: ml.u0, tu: ml.tu, tv: ml.tv, vmid: ml.vmid, su: ml.su } };
    }
  }
  const value = { layout: computeLayout(room, product, floor, opts), product, master };
  layoutCache.set(room.id, { key, value });
  return value;
}
export function invalidateLayout(room) { layoutCache.delete(room.id); }

/** Czy dany otwór prowadzi do pomieszczenia z ciągłą podłogą (bez progu) i czy próg liczy drugie pomieszczenie. */
function openingLink(room, o) {
  const pr = store.findRoom(room.id)?.project;
  const l = pr && (pr.links || []).find((x) => (x.a.r === room.id && x.a.o === o.id) || (x.b.r === room.id && x.b.o === o.id));
  if (!l) return null;
  const otherId = l.a.r === room.id ? l.b.r : l.a.r;
  const other = pr.rooms.find((r) => r.id === otherId);
  if (!other) return null;
  const cont = room.floor.alignWith === other.id || other.floor.alignWith === room.id || (room.floor.alignWith && room.floor.alignWith === other.floor.alignWith);
  return { other, continuous: !!cont, counted: l.a.r === room.id };
}

/** Wysokość gotowej podłogi nad wylewką (mm): panel / deska / winyl + podkład (przy klejeniu bez podkładu). */
export function floorBuildMm(room) {
  const { product } = roomLayout(room);
  const glued = !!(room.mat?.glue || product.glue);
  const under = room.mat?.underlay && !glued ? (product.type === 'winyl' ? 1.5 : 2) : 0;
  return (product.t || 8) + under;
}
/** Rodzaje listew w drzwiach i przejściach. */
export const THRESHOLD_KINDS = {
  flat: T("Listwa dylatacyjna (płaska)"),
  ramp: T("Listwa przejściowa (wyrównująca)"),
  end: T("Listwa progowa / końcowa"),
};
export const thresholdName = (x) => t(THRESHOLD_KINDS[x.kind] || THRESHOLD_KINDS.end);
/** „Listwa przejściowa 93 cm (różnica 6 mm)” – pojedynczy próg albo pozycja zsumowana ({n, maxDiff}). */
export function thresholdText(x) {
  const diff = x.diff ?? x.maxDiff;
  let s = `${x.n ? `${x.n} × ` : ''}${thresholdName(x)} ${t("{0} cm", x.len)}`;
  if (x.kind === 'ramp' && diff) s += ` (${t(x.n > 1 ? "różnica do {0} mm" : "różnica {0} mm", fmt1(diff))})`;
  return s;
}
const fmt1 = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
/** Ściany bez listwy, np. „Ś2, Ś5”. */
export const noSkirtLabel = (room) => (room.noSkirt || []).filter((i) => i < room.pts.length).map((i) => `Ś${i + 1}`).join(', ');

/** Otwór do samej podłogi (drzwi, przejście, okno balkonowe) – przerywa listwę. */
export const floorOpening = (o) => o.type === 'door' || o.type === 'passage' || (o.type === 'window' && !!o.balcony);
/** Ściana bez listwy przypodłogowej (np. zabudowa kuchenna, szafa wnękowa). */
export const noSkirtWall = (room, i) => Array.isArray(room.noSkirt) && room.noSkirt.includes(i);

/** Odcinki ścian pod listwy (bez otworów drzwiowych/przejść i ścian oznaczonych „bez listwy”). */
export function skirtingSegments(room) {
  const pts = room.pts, n = pts.length;
  const segs = [];
  for (let i = 0; i < n; i++) {
    if (noSkirtWall(room, i)) continue;
    const a = pts[i], b = pts[(i + 1) % n];
    const L = dist(a, b);
    const cuts = (room.openings || []).filter((o) => o.wall === i && floorOpening(o))
      .map((o) => [Math.max(0, o.at), Math.min(L, o.at + o.width)]).sort((p, q) => p[0] - q[0]);
    let x = 0;
    for (const [s, e] of cuts) { if (s - x > 1) segs.push({ wall: i, from: x, to: s, len: s - x }); x = Math.max(x, e); }
    if (L - x > 1) segs.push({ wall: i, from: x, to: L, len: L - x });
  }
  return segs;
}

export function roomMaterials(room) {
  const s = store.settings;
  const { layout, product } = roomLayout(room);
  const m2 = roomArea(room);
  const per = perimeter(room.pts) / 100;
  const mat = room.mat;
  const out = { m2, perimeter: per, product, layout, lines: [] };
  if (layout) {
    out.order = orderInfo(layout, product, room.floor);
  }
  const doors = (room.openings || []).filter((o) => o.type === 'door' || o.type === 'passage');
  // listwy
  const segs = skirtingSegments(room);
  const obsSk = obstacleSkirting(room);
  // listwy dookoła słupów / kominów: każdy bok osobno
  for (const o of room.obstacles || []) if (o.type === 'column' || o.type === 'chimney') segs.push({ wall: -1, len: o.w }, { wall: -1, len: o.d }, { wall: -1, len: o.w }, { wall: -1, len: o.d });
  const skLen = segs.reduce((a, b) => a + b.len, 0) / 100;
  out.skirtingM = skLen;
  if (mat.skirting) {
    const Lsk = (mat.skirtingLen || s.skirtingLen || 240) / 100;
    // rozkrój: każdy odcinek osobno, resztki ≥ 50 cm wykorzystywane dalej
    let pieces = 0, rest = [];
    const sorted = segs.map((x) => x.len / 100).sort((a, b) => b - a);
    let joints = 0;
    for (let segLen of sorted) {
      let parts = 0;
      while (segLen > 0.005) {
        const ri = rest.findIndex((r) => r >= Math.min(segLen, Lsk) - 0.005);
        if (segLen < Lsk && ri >= 0) { rest[ri] -= segLen; if (rest[ri] < 0.5) rest.splice(ri, 1); segLen = 0; }
        else { pieces++; const use = Math.min(Lsk, segLen); if (Lsk - use >= 0.5) rest.push(Lsk - use); segLen -= use; }
        parts++;
      }
      joints += Math.max(0, parts - 1);
    }
    const n = room.pts.length;
    let cIn = 0, cOut = 0, openEnds = 0;
    for (let i = 0; i < n; i++) {
      // narożnik i łączy ścianę i-1 ze ścianą i – liczymy go tylko, gdy obie mają listwę
      const prevNo = noSkirtWall(room, (i - 1 + n) % n), curNo = noSkirtWall(room, i);
      if (prevNo || curNo) { if (prevNo !== curNo) openEnds++; continue; }
      const a = interiorAngle(room.pts, i); if (a < 179) cIn++; else if (a > 181) cOut++;
    }
    cOut += obsSk.corners;
    // zaślepki: przy drzwiach/przejściach/oknach balkonowych po dwie + tam, gdzie listwa kończy się na ścianie bez listwy
    const cutDoors = (room.openings || []).filter((o) => floorOpening(o) && !noSkirtWall(room, o.wall)).length;
    out.skirting = { pieces, len: Lsk, joints, cornersIn: cIn, cornersOut: cOut, endCaps: cutDoors * 2 + openEnds, clips: Math.ceil(skLen / 0.5) + segs.length };
  }
  if (mat.underlay) {
    const need = m2 * 1.05;
    const roll = mat.underlayRoll || s.underlayRoll || 10;
    out.underlay = { m2: need, rolls: Math.ceil(need / roll), roll };
  }
  if (mat.foil && room.subfloor !== 'drewno') out.foil = { m2: m2 * 1.15 };
  if (mat.thresholds) {
    out.thresholds = [];
    out.continuousDoors = 0;
    for (const d of doors) {
      const lk = openingLink(room, d);
      if (lk && lk.continuous) { out.continuousDoors++; continue; } // podłoga przechodzi bez progu
      if (lk && !lk.counted) continue; // próg policzony w sąsiednim pomieszczeniu
      const len = d.width <= 90 ? 93 : 186;
      // drzwi do miejsca spoza wyceny (łazienka z płytkami, klatka schodowa) – nie znamy drugiej posadzki
      if (!lk) { out.thresholds.push({ width: d.width, len, kind: 'end' }); continue; }
      // dwa pomieszczenia z wyceny: porównujemy wysokości gotowych podłóg
      const diff = Math.round(Math.abs(floorBuildMm(room) - floorBuildMm(lk.other)) * 10) / 10;
      out.thresholds.push({ width: d.width, len, kind: diff <= 2 ? 'flat' : 'ramp', diff, other: lk.other.name, tooHigh: diff > 12 });
    }
  }
  if (mat.leveling) {
    const kg = m2 * (mat.levelMm || 3) * 1.6;
    out.leveling = { kg, bags: Math.ceil(kg / 25), mm: mat.levelMm || 3 };
  }
  if (mat.priming || mat.leveling) out.primer = { l: m2 * 0.15, cans: Math.ceil((m2 * 0.15) / 5) };
  if (mat.glue || product.glue) {
    const kgm = product.type === 'deska' ? 1.1 : 0.35;
    out.glue = { kg: Math.ceil(m2 * kgm) };
  }
  out.wedges = Math.max(1, Math.ceil(per / 30));
  return out;
}

/** Strona drzwi wg normy PL: patrząc od strony, w którą drzwi się otwierają (na siebie) – zawiasy po lewej = lewe. */
export function doorHand(room, o) {
  const pts = room.pts, n = pts.length;
  const a = pts[o.wall % n], b = pts[(o.wall + 1) % n];
  const d = norm(sub(b, a));
  const nin = inwardNormal(pts, o.wall % n);
  // drzwi otwierają się do pomieszczenia (in) – obserwator stoi w pomieszczeniu, patrzy na ścianę (-nin)
  const face = o.swing === 'out' ? nin : mul(nin, -1);
  const left = { x: face.y, y: -face.x };
  const hingeDir = o.hinge === 'end' ? d : mul(d, -1); // kierunek od środka otworu do zawiasów
  return dot(hingeDir, left) > 0 ? 'lewe' : 'prawe';
}

export function doorInfo(room, o, product) {
  const size = DOOR_SIZES[o.size] || DOOR_SIZES[80];
  const wallMm = o.wallMm || (room.wallThickness || 12) * 10;
  const floorBuild = product ? (product.t + (room.mat.underlay ? 2 : 0)) / 10 : 1; // cm
  const res = {
    hand: t(doorHand(room, o)), handKey: doorHand(room, o),
    leaf: t("{0} × {1} mm", size.leaf, DOOR_LEAF_H),
    holeW: t("{0}–{1} cm", size.holeW[0], size.holeW[1]),
    holeH: t("{0}–{1} cm od gotowej podłogi ({2}–{3} cm od wylewki)", DOOR_HOLE_H[0], DOOR_HOLE_H[1], (DOOR_HOLE_H[0] + floorBuild).toFixed(1), (DOOR_HOLE_H[1] + floorBuild).toFixed(1)),
    frame: frameRangeFor(wallMm),
    wallMm,
    lock: LOCK_TYPES[o.lock] || LOCK_TYPES.klucz,
    checks: [],
  };
  if (o.holeW) {
    const [mn, mx] = size.holeW;
    if (o.holeW < mn) res.checks.push({ bad: true, t: t("Otwór za wąski o {0} cm – trzeba poszerzyć.", (mn - o.holeW).toFixed(1)) });
    else if (o.holeW > mx + 3) res.checks.push({ bad: true, t: t("Otwór za szeroki o {0} cm – zwęzić lub większe drzwi ({1}).", (o.holeW - mx).toFixed(1), nextSize(o.holeW)) });
    else res.checks.push({ bad: false, t: t("Szerokość otworu OK.") });
  }
  if (o.holeH) {
    const need = DOOR_HOLE_H[0] + floorBuild;
    if (o.holeH < need - 0.2) res.checks.push({ bad: true, t: t("Otwór za niski o {0} cm (z uwzględnieniem {1} cm podłogi).", (need - o.holeH).toFixed(1), floorBuild.toFixed(1)) });
    else if (o.holeH > DOOR_HOLE_H[1] + floorBuild + 4) res.checks.push({ bad: true, t: t("Otwór wysoki – zostanie {0} cm do wypełnienia nad ościeżnicą.", (o.holeH - DOOR_HOLE_H[1] - floorBuild).toFixed(1)) });
    else res.checks.push({ bad: false, t: t("Wysokość otworu OK.") });
  }
  if (o.bathroom) res.checks.push({ bad: false, t: t("Łazienka: skrzydło z tulejami/podcięciem wentylacyjnym (min. 220 cm² wg WT).") });
  return res;
}
function nextSize(w) {
  for (const k of [60, 70, 80, 90, 100]) if (DOOR_SIZES[k].holeW[1] + 2 >= w) return `„${k}”`;
  return t("drzwi na wymiar");
}

/** Pozycje wyceny dla całego projektu. */
// Nazwa pozycji robocizny w języku dokumentu – nazwa pokoju dochodzi dopiero po przetłumaczeniu stawki
export const lineName = (it) => t(it.name) + (it.note ? ` – ${it.note}` : '');

export function projectQuote(project) {
  const s = store.settings;
  const R = s.rates, M = s.matPrices;
  const q = project.quote || {};
  const labor = [], materials = [];
  const addL = (key, qty, note = '') => { if (qty > 0.001) labor.push({ key, name: R[key].name, note: note || undefined, unit: R[key].unit, qty, price: R[key].price }); };
  const addM = (name, unit, qty, price) => { if (qty > 0.001) materials.push({ name, unit, qty, price: price || 0 }); };
  const agg = {};
  const addAgg = (k, qty) => { agg[k] = (agg[k] || 0) + qty; };
  let doorsCount = 0, undercuts = 0;
  for (const room of project.rooms) {
    const mt = roomMaterials(room);
    const pat = mt.layout?.pattern || 'practical';
    const key = ['herringbone', 'herringbone_double', 'chevron'].includes(pat) ? 'layHerringbone' : room.floor.diagonal ? 'layDiagonal' : 'layStraight';
    addL(key, round2(mt.m2), room.name);
    if (room.mat.underlay) addAgg('underlayL', mt.m2);
    if (room.mat.skirting) addAgg('skirtingL', mt.skirtingM);
    if (mt.thresholds) addAgg('thresholdL', mt.thresholds.length);
    if (room.mat.demolition) addAgg('demolition', mt.m2);
    if (room.mat.leveling) addAgg('leveling', mt.m2);
    if (room.mat.priming || room.mat.leveling) addAgg('priming', mt.m2);
    for (const o of room.openings) if (o.type === 'door' && o.install) { doorsCount++; if (o.undercut) undercuts++; }
    // materiały
    if (mt.order) {
      const price = room.mat.matPrice ?? s.productPrices[mt.product.id] ?? 0;
      addM(t("{0} {1} – {2} ({3} op. × {4} m²)", mt.product.brand, mt.product.series, room.name, mt.order.packsSim, mt.product.pack), 'm²', round2(mt.order.packsSim * mt.product.pack), price);
    }
    if (mt.underlay) addAgg('mUnderlay', mt.underlay.rolls * mt.underlay.roll);
    if (mt.foil) addAgg('mFoil', mt.foil.m2);
    if (mt.skirting) {
      addAgg('mSkirting', mt.skirting.pieces); addAgg('mCornerIn', mt.skirting.cornersIn); addAgg('mCornerOut', mt.skirting.cornersOut);
      addAgg('mEndCap', mt.skirting.endCaps); addAgg('mConnector', mt.skirting.joints); addAgg('mClips', mt.skirting.clips);
    }
    if (mt.thresholds) addAgg('mThreshold', mt.thresholds.length);
    if (mt.leveling) addAgg('mLeveling', mt.leveling.bags);
    if (mt.primer) addAgg('mPrimerL', mt.primer.l);
    if (mt.glue) addAgg('mGlue', mt.glue.kg);
    addAgg('mWedges', 0);
    for (const ob of room.obstacles || []) if (ob.type === 'pipe') addAgg('pipes', ob.n || 1);
  }
  if (agg.pipes) labor.push({ key: 'pipeHole', name: R.pipeHole?.name || t("Otwór w panelu na rurę + osadzenie rozety"), unit: 'szt.', qty: agg.pipes, price: R.pipeHole?.price ?? 15 });
  addL('underlay', round2(agg.underlayL || 0));
  addL('skirting', round2(agg.skirtingL || 0));
  addL('threshold', agg.thresholdL || 0);
  addL('door', doorsCount);
  addL('doorUndercut', undercuts);
  addL('demolition', round2(agg.demolition || 0));
  addL('leveling', round2(agg.leveling || 0));
  addL('priming', round2(agg.priming || 0));
  if (q.transport !== false) addL('transport', 1);
  for (const e of project.extras || []) labor.push({ name: e.name, unit: e.unit || 'szt.', qty: Number(e.qty) || 0, price: Number(e.price) || 0, extra: true });

  addM(M.underlay.name, 'm²', round2(agg.mUnderlay || 0), M.underlay.price);
  addM(M.foil.name, 'm²', Math.ceil(agg.mFoil || 0), M.foil.price);
  addM(M.skirting.name, 'szt.', agg.mSkirting || 0, M.skirting.price);
  addM(M.cornerIn.name, 'szt.', agg.mCornerIn || 0, M.cornerIn.price);
  addM(M.cornerOut.name, 'szt.', agg.mCornerOut || 0, M.cornerOut.price);
  addM(M.endCap.name, 'szt.', agg.mEndCap || 0, M.endCap.price);
  addM(M.connector.name, 'szt.', agg.mConnector || 0, M.connector.price);
  addM(M.clips.name, 'szt.', agg.mClips || 0, M.clips.price);
  addM(M.threshold.name, 'szt.', agg.mThreshold || 0, M.threshold.price);
  addM(M.leveling.name, 'worek', agg.mLeveling || 0, M.leveling.price);
  addM(M.primer.name, 'szt.', Math.ceil((agg.mPrimerL || 0) / 5), M.primer.price);
  addM(M.glue.name, 'kg', agg.mGlue || 0, M.glue.price);
  addM(M.wedges.name, 'opak.', 1, M.wedges.price);
  addM(M.rosette?.name || t("Rozeta do rury (pojedyncza)"), 'szt.', agg.pipes || 0, M.rosette?.price ?? 6);

  const sum = (arr) => arr.reduce((a, b) => a + b.qty * b.price, 0);
  const laborNet = sum(labor);
  const matNet = q.includeMaterials === false ? 0 : sum(materials);
  const discount = Number(q.discount) || 0;
  const net = (laborNet + matNet) * (1 - discount / 100);
  const vat = q.vat ?? s.vat;
  const vatVal = vat === 'zw' ? 0 : net * (Number(vat) / 100);
  return { labor, materials: q.includeMaterials === false ? [] : materials, laborNet, matNet, discount, net, vat, vatVal, gross: net + vatVal };
}

export const round2 = (x) => Math.round(x * 100) / 100;
export const money = (x) => t("{0} zł", Number(x || 0).toLocaleString(LOC(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const patternName = (p) => PATTERNS[p]?.name || p;
