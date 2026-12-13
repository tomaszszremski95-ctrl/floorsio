// Silnik układania paneli: wzory, symulacja zużycia (z odpadami), propozycja ułożenia.
import {
  sub, add, mul, dot, norm, dist, area, bbox, inwardNormal, insetPolygon, stripIntervals, fullStripIntervals,
  clipPolygon, signedArea, rng, hashStr, centroid,
} from './geom.js';
import { PATTERNS, installRules } from './catalog.js';
import { obstacleHoles, obstacleRect, isHole, pipeCenters, drillDia } from './obstacles.js';
import { t, T, LOC } from './i18n.js';

const SQ2 = Math.SQRT2;
const fmtN = (x) => (Math.round(x * 10) / 10).toLocaleString(LOC());

/** Zasady przesunięcia łączeń: zalecenia producenta albo własne wartości montera (floor.customRules). */
export function effectiveRules(floor, product) {
  const R = installRules(product);
  if (floor && floor.customRules) return { ...R, stagger: floor.stagger ?? R.stagger, minPiece: floor.minPiece ?? R.minPiece, minRow: floor.minRow ?? R.minRow, custom: true };
  return { ...R, custom: false };
}

export const DEFAULT_FLOOR = {
  productId: 'qs_impressive',
  decorId: 'dab_naturalny',
  pattern: 'practical',
  startWall: 0,
  startCorner: 'L',
  diagonal: 0,
  edgeMode: 'sym', // sym | full | manual
  shiftV: 0, // cm, ręczne przesunięcie w poprzek rzędów
  shiftU: 0, // cm, ręczne przesunięcie wzdłuż rzędów
  gap: 10, // mm dylatacji
  minPiece: 30, // cm
  stagger: 30, // cm
  seed: 1,
  reserve: 5, // % zapasu do zamówienia
};

/** Układ współrzędnych układania: u – wzdłuż paneli, v – w poprzek (w głąb pomieszczenia). */
export function layoutFrame(pts, f) {
  const n = pts.length;
  const sw = ((f.startWall % n) + n) % n;
  const A = pts[sw], B = pts[(sw + 1) % n];
  const nin = inwardNormal(pts, sw);
  const face = mul(nin, -1); // patrzymy na ścianę z wnętrza
  const left = { x: face.y, y: -face.x };
  const aIsLeft = dot(sub(A, B), left) > 0;
  const leftC = aIsLeft ? A : B, rightC = aIsLeft ? B : A;
  const C = f.startCorner === 'R' ? rightC : leftC;
  const other = f.startCorner === 'R' ? leftC : rightC;
  let u = norm(sub(other, C));
  let vv = nin;
  const ang = ((f.diagonal || 0) * Math.PI) / 180;
  if (ang) {
    const c = Math.cos(ang), s = Math.sin(ang);
    const u2 = add(mul(u, c), mul(vv, s));
    const v2 = add(mul(u, -s), mul(vv, c));
    u = u2; vv = v2;
  }
  const toF = (p) => { const d = sub(p, C); return { x: dot(d, u), y: dot(d, vv) }; };
  const toW = (q) => ({ x: C.x + u.x * q.x + vv.x * q.y, y: C.y + u.y * q.x + vv.y * q.y });
  return { C, u, v: vv, toF, toW, wall: sw, wallLen: dist(A, B) };
}

function rectPiece(frame, x0, y0, x1, y1, meta) {
  const poly = [frame.toW({ x: x0, y: y0 }), frame.toW({ x: x1, y: y0 }), frame.toW({ x: x1, y: y1 }), frame.toW({ x: x0, y: y1 })];
  return { poly, o: poly[0], ax: frame.u, pe: frame.v, len: x1 - x0, wid: y1 - y0, ...meta };
}

// ---------- Pule odpadów (realistyczny rozkrój z uwzględnieniem pióra/wpustu) ----------
// Każdy odłożony odpad ma numer (#), żeby monter mógł go podpisać ołówkiem i użyć w kolejnym rzędzie.
class Stock {
  constructor(L, minPiece) { this.L = L; this.min = minPiece; this.startPool = []; this.endPool = []; this.planks = 0; this.waste = 0; this.cuts = 0; this.nextId = 1; }
  take(pool, need) {
    let bi = -1;
    for (let i = 0; i < pool.length; i++) if (pool[i].len >= need - 0.05 && (bi < 0 || pool[i].len < pool[bi].len)) bi = i;
    if (bi < 0) return null;
    const v = pool[bi]; pool.splice(bi, 1); return v;
  }
  _off(len, row) { return { id: this.nextId++, len, row }; }
  // kawałek startowy rzędu (wykorzystuje prawą część panela – z wpustem/piórem po prawej)
  start(s, row) {
    const L = this.L;
    if (s >= L - 0.05) { this.planks++; return { src: 'full' }; }
    const got = this.take(this.startPool, s);
    if (got) { this.waste += got.len - s; if (got.len - s > 0.05) this.cuts++; return { src: 'reuse', from: got, waste: got.len - s }; }
    this.planks++; this.cuts++;
    const rest = L - s;
    if (rest >= this.min) { const o = this._off(rest, row); this.endPool.push(o); return { src: 'new', rest: o }; }
    this.waste += rest;
    return { src: 'new', waste: rest };
  }
  // kawałek końcowy rzędu (lewa część panela) – reszta trafia do puli startowej
  end(e, row) {
    const L = this.L;
    if (e >= L - 0.05) { this.planks++; return { src: 'full' }; }
    const got = this.take(this.endPool, e);
    if (got) { this.waste += got.len - e; if (got.len - e > 0.05) this.cuts++; return { src: 'reuse', from: got, waste: got.len - e }; }
    this.planks++; this.cuts++;
    const rest = L - e;
    if (rest >= this.min) { const o = this._off(rest, row); this.startPool.push(o); return { src: 'new', rest: o }; }
    this.waste += rest;
    return { src: 'new', waste: rest };
  }
  single(r) {
    const L = this.L;
    if (r >= L - 0.05) { this.planks++; return { src: 'full' }; }
    const got = this.take(this.startPool, r) ?? this.take(this.endPool, r);
    if (got) { this.waste += got.len - r; this.cuts++; return { src: 'reuse', from: got, waste: got.len - r }; }
    this.planks++; this.cuts += 2; this.waste += L - r; return { src: 'new', waste: L - r };
  }
  full() { this.planks++; }
}

/** Pole części wspólnej wielokąta pomieszczenia i wypukłego kształtu, bez otworów (słupy, kominy). */
function coverArea(fpts, shape, holes) {
  let a = area(clipPolygon(fpts, shape));
  for (const hp of holes || []) a -= area(clipPolygon(hp, shape));
  return a;
}

/** Czy kawałek wymaga wycięcia (narożnik/występ ściany, słup), a nie tylko cięcia na długość? */
function needsNotch(fpts, x0, y0, x1, y1, holes) {
  const r = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const full = (x1 - x0) * (y1 - y0);
  if (full < 1) return false;
  return coverArea(fpts, r, holes) < full * 0.985;
}

/** Odejmuje od przedziałów [a,b] przedziały zajęte przez otwory. */
function subtractIntervals(iv, cuts) {
  let out = iv.map((x) => x.slice());
  for (const [c0, c1] of cuts) {
    const next = [];
    for (const [a, b] of out) {
      if (c1 <= a || c0 >= b) { next.push([a, b]); continue; }
      if (c0 - a > 0.5) next.push([a, c0]);
      if (b - c1 > 0.5) next.push([c1, b]);
    }
    out = next;
  }
  return out;
}

// ---------- Wzory proste (rzędy) ----------
function rowsLayout(fpts, frame, L, W, f, pattern, align, holes = [], pipes = []) {
  const bb = bbox(fpts);
  const V = bb.h;
  const warnings = [];
  // pierwszy rząd
  let v0;
  const nRows = Math.floor(V / W + 1e-9);
  const r = V - nRows * W;
  if (align && align.v0 != null) {
    // ciągłość z innym pomieszczeniem: linie rzędów przechodzą przez drzwi
    v0 = align.v0 + Math.floor((bb.minY - align.v0) / W + 1e-9) * W;
  } else if (f.edgeMode === 'manual') {
    const s = ((f.shiftV % W) + W) % W;
    v0 = bb.minY - s;
  } else if (f.edgeMode === 'full' || r < 0.3) {
    v0 = bb.minY;
  } else {
    const first = (W + r) / 2; // symetryczne skrajne rzędy
    v0 = bb.minY - (W - first);
  }
  const rows = [];
  for (let k = 0, y = v0; y < bb.maxY - 0.05; k++, y += W) {
    const y0 = Math.max(y, bb.minY), y1 = Math.min(y + W, bb.maxY);
    if (y1 - y0 < 0.05) continue;
    const cuts = holes.flatMap((hp) => fullStripIntervals(hp, y0, y1));
    rows.push({ k, y, y0, y1, iv: cuts.length ? subtractIntervals(stripIntervals(fpts, y0, y1), cuts) : stripIntervals(fpts, y0, y1) });
  }

  const minP = Math.min(f.minPiece, L * 0.45);
  const stag = Math.min(f.stagger, L * 0.45);
  const rand = rng(f.seed * 7919 + 17);

  // dla wzorów regularnych – wybór fazy (przesunięcia) dającej najdłuższe skrajne kawałki
  const phaseOf = (k) => (pattern === 'half' ? (k % 2) * L / 2 : pattern === 'third' ? (k % 3) * L / 3 : 0);
  let u0 = bb.minX;
  if (pattern === 'half' || pattern === 'third' || pattern === 'stack') {
    if (align && align.u0 != null) u0 = align.u0;
    else if (f.shiftU) u0 = bb.minX + f.shiftU;
    else {
      let best = -1, bestU = bb.minX;
      for (let t = 0; t < L; t += 1) {
        let worst = Infinity;
        for (const row of rows) for (const [a, b] of row.iv) {
          const J = bb.minX + t + phaseOf(row.k);
          let s = (((J - a) % L) + L) % L; if (s < 0.05) s = L;
          const R = b - a;
          if (R <= s) { worst = Math.min(worst, R >= minP ? L : R); continue; }
          let e = (R - s) % L; if (e < 0.05) e = L;
          worst = Math.min(worst, s, e);
        }
        if (worst > best + 0.01) { best = worst; bestU = bb.minX + t; }
      }
      u0 = bestU;
    }
  }

  const stock = new Stock(L, minP);
  const pieces = [];
  const cutRows = [];
  let prevJoints = [], prevJoints2 = [];
  let shortPieces = 0;
  let staggerMin = Infinity, staggerViol = 0;
  const tolRepeat = Math.min(15, stag / 2); // unikanie regularnego wzoru: łączenia co drugi rząd nie w jednej linii
  for (const row of rows) {
    const joints = [];
    const num = cutRows.length + 1;
    const crow = { k: row.k, num, width: row.y1 - row.y0, rip: row.y1 - row.y0 < W - 0.05, segs: [] };
    cutRows.push(crow);
    const notch = (x0, x1) => needsNotch(fpts, x0, row.y0, x1, row.y1, holes);
    // rury w kawałku [x0,x1]: odległość od końca bliżej narożnika S i od krawędzi bliżej ściany startowej
    const pipesIn = (x0, x1) => pipes.filter((p) => p.x > x0 + 0.01 && p.x < x1 - 0.01 && p.y > row.y0 && p.y < row.y1)
      .map((p) => ({ dia: p.dia, drill: p.drill, du: p.x - x0, dv: p.y - row.y0, id: p.id }));
    for (const [a, b] of row.iv) {
      const R = b - a;
      const items = [];
      crow.segs.push({ a, b, len: R, items });
      const jointsOk = (s, tol, tol2 = 0) => {
        for (let x = a + s; x < b - 0.05; x += L) {
          for (const pj of prevJoints) if (Math.abs(pj - x) < tol) return false;
          if (tol2) for (const pj of prevJoints2) if (Math.abs(pj - x) < tol2) return false;
        }
        return true;
      };
      const endOf = (s) => { if (R <= s + 0.05) return 0; let e = (R - s) % L; if (e < 0.05) e = 0; return e; };
      let s;
      if (pattern === 'practical' || pattern === 'random') {
        const cands = [];
        if (pattern === 'random') {
          for (let i = 0; i < 40; i++) cands.push(minP + rand() * (L - minP));
          cands.push(...stock.startPool.map((o) => o.len).sort((p, q) => q - p));
        } else {
          cands.push(...stock.startPool.map((o) => o.len).reverse()); // najpierw ostatni odpad
          cands.push(L);
          for (let x = Math.floor(L); x >= minP; x -= 1) cands.push(x);
        }
        const pick = (tol, minLen, tol2 = 0) => cands.find((c) => {
          if (R <= c + 0.05) return R >= minLen || R < minLen; // cały rząd jednym kawałkiem
          if (c < minLen) return false;
          const e = endOf(c);
          if (e > 0 && e < minLen) return false;
          return jointsOk(c, tol, tol2);
        });
        s = pick(stag, minP, tolRepeat) ?? pick(stag, minP) ?? pick(stag / 2, minP) ?? pick(stag / 3, minP / 2) ?? L;
      } else {
        const J = u0 + phaseOf(row.k);
        s = (((J - a) % L) + L) % L; if (s < 0.05) s = L;
      }
      if (R <= s + 0.05) {
        const info = stock.single(R);
        items.push({ kind: 'single', len: R, notch: notch(a, b), holes: pipesIn(a, b), ...info });
        pieces.push(rectPiece(frame, a, row.y, b, row.y + W, { row: row.k, cut: R < L - 0.05, full: false, texOff: 0, L }));
        if (R < minP) shortPieces++;
        continue;
      }
      // start
      const info = stock.start(s, num);
      items.push({ kind: 'start', len: s, notch: notch(a, a + s), holes: pipesIn(a, a + s), ...info });
      pieces.push(rectPiece(frame, a, row.y, a + s, row.y + W, { row: row.k, cut: s < L - 0.05, texOff: s - L, src: info.src, L }));
      if (s < minP - 0.5) shortPieces++;
      let x = a + s;
      joints.push(x);
      let fullRun = null;
      while (b - x > L + 0.05) {
        stock.full();
        const nt = notch(x, x + L);
        const ph = pipesIn(x, x + L);
        if (!fullRun || nt || fullRun.notch || ph.length || fullRun.holes.length) { fullRun = { kind: 'full', n: 0, len: L, notch: nt, holes: ph }; items.push(fullRun); }
        fullRun.n++;
        pieces.push(rectPiece(frame, x, row.y, x + L, row.y + W, { row: row.k, cut: nt, texOff: 0, L }));
        x += L; joints.push(x);
      }
      const e = b - x;
      if (e > 0.05) {
        const inf2 = stock.end(e, num);
        items.push({ kind: 'end', len: e, notch: notch(x, b), holes: pipesIn(x, b), ...inf2 });
        pieces.push(rectPiece(frame, x, row.y, b, row.y + W, { row: row.k, cut: e < L - 0.05, texOff: 0, L }));
        if (e < minP - 0.5) shortPieces++;
      }
    }
    // kontrola przesunięcia względem poprzedniego rzędu
    if (prevJoints.length) for (const x of joints) {
      let d = Infinity;
      for (const pj of prevJoints) d = Math.min(d, Math.abs(pj - x));
      staggerMin = Math.min(staggerMin, d);
      if (d < stag - 0.5) staggerViol++;
    }
    if (joints.length || row.iv.length) { prevJoints2 = prevJoints; prevJoints = joints; }
  }
  const firstW = rows.length ? rows[0].y + W - bb.minY : 0;
  const lastW = rows.length ? bb.maxY - rows[rows.length - 1].y : 0;
  const minRow = Math.min(f.minRow ?? 5, W * 0.6);
  const who = (k) => (f.rulesBrand && (f.rulesOk || []).includes(k) ? t("zalecenie {0}", f.rulesBrand) : t("wartość typowa"));
  if (rows.length > 1 && Math.min(firstW, lastW) < minRow - 0.05) warnings.push(t("Skrajny rząd {0} cm – węższy niż {1} cm ({2}). Ustaw pierwszy rząd „symetrycznie”.", fmtN(Math.min(firstW, lastW)), fmtN(minRow), who('minRow')));
  if (shortPieces) warnings.push(t("Krótkie kawałki (< {0} cm): {1} szt. – rozważ inne przesunięcie.", fmtN(minP), shortPieces));
  if (staggerViol) warnings.push(t("Przesunięcie łączeń mniejsze niż {0} cm ({1}) w {2} {3} – zmień narożnik startowy, przesunięcie wzdłuż albo wzór.", fmtN(stag), who('stagger'), staggerViol, staggerViol === 1 ? t("miejscu") : t("miejscach")));
  return {
    pieces, planks: stock.planks, cuts: stock.cuts, rows: rows.length,
    firstRow: Math.min(firstW, W), lastRow: Math.min(lastW, W), warnings,
    leftover: { start: stock.startPool.slice(), end: stock.endPool.slice() },
    cutRows, v0, u0,
    staggerMin: staggerMin === Infinity ? null : staggerMin, staggerViol, staggerReq: stag,
  };
}

/**
 * Jodełka: odcięta końcówka klepki przy jednej ścianie zwykle pasuje przy ścianie naprzeciwko.
 * Łączymy w pary docinane klepki tego samego typu (A/B), których łączny udział ≤ 0,9 długości.
 */
function pairCuts(pieces) {
  let saved = 0;
  for (const t of ['A', 'B']) {
    const fr = pieces.filter((p) => p.cut && p.type === t).map((p) => p.frac).sort((a, b) => a - b);
    let i = 0, j = fr.length - 1;
    while (i < j) {
      if (fr[i] + fr[j] <= 0.9) { saved++; i++; j--; } else j--;
    }
  }
  return saved;
}

// ---------- Jodełka ----------
function herringboneLayout(fpts, frame, L, W, f, double, align, holes = []) {
  const bb = bbox(fpts);
  const Wp = double ? W * 2 : W; // szerokość „modułu”
  const vmid = (bb.minY + bb.maxY) / 2 + (f.shiftV || 0);
  const tv = align && align.tv != null ? align.tv : vmid + Wp / (2 * SQ2);
  const tu = align && align.tu != null ? align.tu : bb.minX + (f.shiftU || 0);
  const P = (X, Y) => ({ x: (X + Y) / SQ2 + tu, y: (X - Y) / SQ2 + tv });
  const pieces = [];
  const iMin = Math.floor(((bb.minY - tv) * SQ2 - L) / (2 * L)) - 2;
  const iMax = Math.ceil(((bb.maxY - tv) * SQ2 + L) / (2 * L)) + 2;
  let A = 0, B = 0, full = 0, cut = 0;
  for (let i = iMin; i <= iMax; i++) {
    const kMin = Math.floor(((bb.minX - tu) * SQ2 - L * 2 - 2 * Math.abs(i) * 0) / (2 * Wp)) - Math.ceil(L / Wp) - 2;
    const kMax = Math.ceil(((bb.maxX - tu) * SQ2 + L * 2) / (2 * Wp)) + Math.ceil(L / Wp) + 2;
    for (let k = kMin; k <= kMax; k++) {
      const X = k * Wp + i * L, Y = k * Wp - i * L;
      const rects = [
        { t: 'A', x0: X, y0: Y, x1: X + L, y1: Y + Wp, along: 'x' },
        { t: 'B', x0: X, y0: Y + Wp, x1: X + Wp, y1: Y + Wp + L, along: 'y' },
      ];
      for (const rc of rects) {
        const subs = [];
        if (double) {
          if (rc.along === 'x') { subs.push({ ...rc, y1: rc.y0 + W }, { ...rc, y0: rc.y0 + W }); }
          else { subs.push({ ...rc, x1: rc.x0 + W }, { ...rc, x0: rc.x0 + W }); }
        } else subs.push(rc);
        for (const s of subs) {
          const fp = [P(s.x0, s.y0), P(s.x1, s.y0), P(s.x1, s.y1), P(s.x0, s.y1)];
          // szybki test bbox
          const pb = bbox(fp);
          if (pb.maxX < bb.minX || pb.minX > bb.maxX || pb.maxY < bb.minY || pb.minY > bb.maxY) continue;
          const inter = coverArea(fpts, fp, holes);
          if (inter < 1) continue;
          const isCut = inter < L * W * 0.985;
          if (s.t === 'A') A++; else B++;
          if (isCut) cut++; else full++;
          const poly = fp.map(frame.toW);
          const o = s.along === 'x' ? poly[0] : poly[0];
          const ax = s.along === 'x' ? norm(sub(poly[1], poly[0])) : norm(sub(poly[3], poly[0]));
          const pe = s.along === 'x' ? norm(sub(poly[3], poly[0])) : norm(sub(poly[1], poly[0]));
          pieces.push({ poly, o, ax, pe, len: L, wid: W, cut: isCut, type: s.t, texOff: 0, L, row: i, frac: inter / (L * W) });
        }
      }
    }
  }
  const saved = pairCuts(pieces);
  const ratioA = A / Math.max(1, A + B);
  return { pieces, planks: A + B - saved, cuts: cut, A: A - Math.round(saved * ratioA), B: B - (saved - Math.round(saved * ratioA)), rows: 0, firstRow: null, lastRow: null, warnings: [], tu, tv };
}

// ---------- Jodełka francuska (chevron 45°) ----------
function chevronLayout(fpts, frame, L, W, f, align, holes = []) {
  const bb = bbox(fpts);
  const c = L / SQ2; // szerokość kolumny
  const h = W * SQ2; // „wysokość” klepki mierzona wzdłuż osi
  const vmid = align && align.vmid != null ? align.vmid : (bb.minY + bb.maxY) / 2 + (f.shiftV || 0);
  const su = align && align.su != null ? align.su : (f.shiftU || 0) + bb.minX;
  const j0 = Math.floor((bb.minY - vmid) / c) - 1, j1 = Math.ceil((bb.maxY - vmid) / c) + 1;
  const pieces = [];
  let A = 0, B = 0, cut = 0;
  for (let j = j0; j <= j1; j++) {
    const s = (((j % 2) + 2) % 2) === 0 ? 1 : -1;
    const off = s === 1 ? 0 : c;
    const yA = vmid + j * c, yB = yA + c;
    const m0 = Math.floor((bb.minX - c - off - su) / h) - 1;
    const m1 = Math.ceil((bb.maxX + c - off - su) / h) + 1;
    for (let m = m0; m <= m1; m++) {
      const x = su + m * h + off;
      const fp = [{ x, y: yA }, { x: x + s * c, y: yB }, { x: x + h + s * c, y: yB }, { x: x + h, y: yA }];
      const pb = bbox(fp);
      if (pb.maxX < bb.minX || pb.minX > bb.maxX || pb.maxY < bb.minY || pb.minY > bb.maxY) continue;
      const inter = coverArea(fpts, fp, holes);
      if (inter < 1) continue;
      const isCut = inter < area(fp) * 0.985;
      if (s === 1) A++; else B++;
      if (isCut) cut++;
      const poly = fp.map(frame.toW);
      const ax = norm(sub(poly[1], poly[0]));
      const pe = { x: -ax.y, y: ax.x };
      // kierunek pe w stronę wnętrza klepki
      const toInner = sub(poly[3], poly[0]);
      const pe2 = dot(pe, toInner) >= 0 ? pe : mul(pe, -1);
      pieces.push({ poly, o: add(poly[0], mul(ax, -W)), ax, pe: pe2, len: L + 2 * W, wid: W, cut: isCut, type: s === 1 ? 'A' : 'B', texOff: 0, L: L + 2 * W, row: j, frac: inter / area(fp) });
    }
  }
  const saved = pairCuts(pieces);
  const ratioA = A / Math.max(1, A + B);
  return { pieces, planks: A + B - saved, cuts: cut, A: A - Math.round(saved * ratioA), B: B - (saved - Math.round(saved * ratioA)), rows: 0, firstRow: null, lastRow: null, warnings: [], vmid, su };
}

/** Rama układania wyznaczona przez punkt C i kierunki u, v (np. przeniesiona z innego pomieszczenia). */
export function frameFrom(C, u, v, wall = 0, wallLen = 100) {
  const toF = (p) => { const d = sub(p, C); return { x: dot(d, u), y: dot(d, v) }; };
  const toW = (q) => ({ x: C.x + u.x * q.x + v.x * q.y, y: C.y + u.y * q.x + v.y * q.y });
  return { C, u, v, toF, toW, wall, wallLen };
}

/**
 * Główna funkcja: ułożenie podłogi w pomieszczeniu.
 * opts.frame + opts.align – ciągłość z innym pomieszczeniem (ten sam kierunek i linia rzędów).
 */
export function computeLayout(room, product, floor, opts = {}) {
  const f = { ...DEFAULT_FLOOR, ...floor };
  const pts = room.pts;
  if (!pts || pts.length < 3) return null;
  const rules = effectiveRules(floor, product);
  f.stagger = rules.stagger; f.minPiece = rules.minPiece; f.minRow = rules.minRow; f.rulesBrand = rules.custom ? null : rules.brand; f.rulesOk = rules.custom ? [] : rules.ok;
  const L = product.l / 10, W = product.w / 10;
  const pattern = product.patterns.includes(f.pattern) ? f.pattern : product.patterns[0];
  const inner = insetPolygon(pts, (f.gap || 0) / 10);
  const frame = opts.frame || layoutFrame(pts, f);
  const align = opts.frame ? opts.align : null;
  const fpts = inner.map(frame.toF);
  const gapCm = (f.gap || 0) / 10;
  const holesRoom = obstacleHoles(room, gapCm);
  const holes = holesRoom.map((hp) => hp.map(frame.toF));
  const pipes = (room.obstacles || []).filter((o) => o.type === 'pipe')
    .flatMap((o) => pipeCenters(o).map((c) => ({ ...frame.toF(c), dia: o.dia || 16, drill: drillDia(o.dia), id: o.id })));
  let res;
  if (pattern === 'herringbone' || pattern === 'herringbone_double') res = herringboneLayout(fpts, frame, L, W, f, pattern === 'herringbone_double', align, holes);
  else if (pattern === 'chevron') res = chevronLayout(fpts, frame, L, W, f, align, holes);
  else res = rowsLayout(fpts, frame, L, W, f, pattern, align, holes, pipes);
  res.holes = holesRoom;
  res.pipeCount = pipes.length;
  res.aligned = !!align;
  let netArea = area(pts); // cm²
  for (const o of (room.obstacles || [])) if (isHole(o)) netArea -= area(clipPolygon(pts, obstacleRect(o)));
  const plankArea = L * W;
  const usedArea = res.planks * plankArea;
  res.pattern = pattern;
  res.frame = frame;
  res.inner = inner;
  res.netArea = netArea;
  res.layArea = holesRoom.reduce((a, hp) => a - area(clipPolygon(inner, hp)), area(inner));
  res.wastePct = netArea > 0 ? Math.max(0, (usedArea - res.layArea) / res.layArea * 100) : 0;
  res.L = L; res.W = W;
  res.rules = rules;
  return res;
}

/** Zamówienie: paczki wg symulacji oraz wg metody procentowej. */
export function orderInfo(layout, product, floor) {
  const f = { ...DEFAULT_FLOOR, ...floor };
  const per = Math.max(1, Math.round((product.pack * 1e6) / (product.l * product.w)));
  const reserveK = 1 + (f.reserve || 0) / 100;
  const simPlanks = Math.ceil(layout.planks * reserveK);
  const packsSim = Math.ceil(simPlanks / per);
  const wasteStd = { practical: 5, half: 8, third: 7, random: 7, stack: 5, herringbone: 12, herringbone_double: 12, chevron: 15 }[layout.pattern] || 8;
  const diagExtra = f.diagonal ? 7 : 0;
  const m2 = layout.netArea / 1e4;
  const packsPct = Math.ceil((m2 * (1 + (wasteStd + diagExtra) / 100)) / product.pack);
  return { perPack: per, packsSim, packsPct, simPlanks, m2Packs: packsSim * product.pack, wasteStd: wasteStd + diagExtra };
}

// ---------- Propozycja ułożenia ----------
function wallDirs(pts) {
  const n = pts.length;
  const res = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    res.push({ i, d: norm(sub(b, a)), len: dist(a, b) });
  }
  return res;
}

/**
 * Proponuje najlepsze wizualnie ułożenie: kierunek wzdłuż padania światła, wzdłuż dłuższego boku,
 * od wejścia; ściana startowa bez drzwi; symetryczne skrajne rzędy; minimalny odpad.
 */
export function suggestLayout(room, product, floor) {
  const pts = room.pts;
  if (!pts || pts.length < 3) return null;
  const walls = wallDirs(pts);
  const openings = room.openings || [];
  const windows = openings.filter((o) => o.type === 'window');
  const doors = openings.filter((o) => o.type === 'door' || o.type === 'passage');
  const mainDoor = doors.find((d) => d.main) || doors[0];
  const isHB = product.patterns.every((p) => ['herringbone', 'herringbone_double', 'chevron'].includes(p));
  const pattern = isHB ? (product.patterns.includes('herringbone') ? 'herringbone' : product.patterns[0])
    : product.type === 'plytki_winyl' ? (product.patterns.includes('half') ? 'half' : 'stack')
    : 'practical';

  // grupy kierunków (mod 180°)
  const groups = [];
  for (const w of walls) {
    if (w.len < 1) continue;
    let g = groups.find((G) => Math.abs(Math.abs(dot(G.d, w.d)) - 1) < 0.02);
    if (!g) { g = { d: w.d, walls: [] }; groups.push(g); }
    g.walls.push(w);
  }
  const results = [];
  for (const g of groups) {
    const u = g.d;
    const vdir = { x: -u.y, y: u.x };
    // rozpiętość pomieszczenia wzdłuż/ w poprzek
    const pu = pts.map((p) => dot(p, u)), pv = pts.map((p) => dot(p, vdir));
    const extU = Math.max(...pu) - Math.min(...pu), extV = Math.max(...pv) - Math.min(...pv);
    // światło: panele prostopadle do ściany z oknem (równolegle do promieni światła)
    let light = 0, lightW = 0;
    for (const w of windows) {
      const wd = walls[w.wall]?.d; if (!wd) continue;
      const ww = (w.width || 100) * (w.height || 150); // waga = powierzchnia przeszklenia
      lightW += ww;
      light += ww * (1 - Math.abs(dot(wd, u)));
    }
    const lightScore = lightW ? light / lightW : 0.5;
    const lenScore = extU / Math.max(extU, extV);
    let doorScore = 0.5;
    if (mainDoor && walls[mainDoor.wall]) doorScore = 1 - Math.abs(dot(walls[mainDoor.wall].d, u));
    // ściana startowa: najdłuższa, skrajna, bez drzwi
    let bestWall = null, bestWS = -Infinity;
    for (const w of g.walls) {
      const nin = inwardNormal(pts, w.i);
      const a = pts[w.i];
      const extreme = pts.every((p) => dot(sub(p, a), nin) >= -0.5);
      const nDoors = doors.filter((d) => d.wall === w.i).length;
      const ws = w.len + (extreme ? 400 : 0) - nDoors * 150;
      if (ws > bestWS) { bestWS = ws; bestWall = w; }
    }
    const corrBonus = extU / Math.max(1, extV) > 2.2 ? 0.6 : 0; // korytarz – wzdłuż
    // obliczenie zużycia dla obu trybów skrajnego rzędu
    let best = null;
    for (const edgeMode of isHB ? ['sym'] : ['sym', 'full']) {
      for (const corner of ['L', 'R']) {
        const fl = { ...DEFAULT_FLOOR, ...floor, pattern, startWall: bestWall.i, startCorner: corner, diagonal: 0, edgeMode, shiftU: 0, shiftV: 0 };
        const lay = computeLayout(room, product, fl);
        if (!lay) continue;
        const edgeMin = lay.firstRow == null ? lay.L : Math.min(lay.firstRow, lay.lastRow);
        const edgeScore = Math.min(1, edgeMin / (lay.W * 0.5));
        const sc = edgeScore * 0.8 - lay.wastePct / 100 * 4 + (edgeMode === 'full' && edgeScore >= 1 ? 0.15 : 0) + (corner === 'L' ? 0.02 : 0);
        if (!best || sc > best.sc) best = { sc, fl, lay, edgeMin };
      }
    }
    const total = 3 * lightScore * (windows.length ? 1 : 0.3) + 2 * lenScore + 1 * doorScore * (mainDoor ? 1 : 0.3) + corrBonus + best.sc;
    results.push({ total, u, lightScore, lenScore, doorScore, wall: bestWall, best, extU, extV, corr: corrBonus > 0 });
  }
  results.sort((a, b) => b.total - a.total);
  const top = results[0];
  if (!top) return null;
  const reasons = [];
  const pl = (x, d = 1) => x.toLocaleString(LOC(), { minimumFractionDigits: d, maximumFractionDigits: d });
  if (windows.length && top.lightScore > 0.55) reasons.push(t("Panele ułożone wzdłuż padania światła z głównego okna – łączenia krótkich boków są prawie niewidoczne, podłoga wygląda jednolicie."));
  else if (windows.length && top.lightScore < 0.45) reasons.push(t("Kierunek wzdłuż dłuższego boku / od wejścia wygrał z kierunkiem światła z okien."));
  if (top.lenScore > 0.99 && top.extU > top.extV * 1.15) reasons.push(t("Panele wzdłuż dłuższego boku ({0} m) – optycznie wydłużają wnętrze.", pl(top.extU / 100, 2)));
  if (top.corr) reasons.push(t("Wąskie pomieszczenie (korytarz) – układanie wzdłuż zapobiega efektowi „drabiny”."));
  if (mainDoor && top.doorScore > 0.7) reasons.push(t("Patrząc od wejścia widać panele wzdłuż – naturalny, spokojny odbiór."));
  reasons.push(t("Start od ściany Ś{0} ({1} m) – najdłuższa prosta ściana{2}, od {3} narożnika.", top.wall.i + 1, pl(top.wall.len / 100, 2), doors.some((d) => d.wall === top.wall.i) ? '' : t(" bez drzwi"), top.best.fl.startCorner === 'L' ? t("lewego") : t("prawego")));
  const lay = top.best.lay;
  if (lay.firstRow != null) {
    if (top.best.fl.edgeMode === 'sym') reasons.push(t("Skrajne rzędy symetryczne: {0} cm i {1} cm (pełna szer. {2} cm).", pl(lay.firstRow), pl(lay.lastRow), pl(lay.W)));
    else reasons.push(t("Pierwszy rząd pełny, ostatni {0} cm – bez cięcia wzdłużnego pierwszego rzędu.", pl(lay.lastRow)));
  }
  reasons.push(t("Wzór: {0}. Szacowany odpad: {1}%.", PATTERNS[lay.pattern].name, pl(lay.wastePct)));
  if (results[1]) reasons.push(t("Alternatywa: rzędy wzdłuż ściany Ś{0} (odpad {1}%).", results[1].wall.i + 1, pl(results[1].best.lay.wastePct)));
  return { floor: top.best.fl, layout: lay, reasons, alternatives: results.slice(1).map((r) => ({ floor: r.best.fl, total: r.total, waste: r.best.lay.wastePct })) };
}

export function roomCenter(room) { return centroid(room.pts); }
export const isClockwise = (pts) => signedArea(pts) > 0;
export function hashLayoutKey(room, floor, product) {
  return hashStr(JSON.stringify([room.pts, floor, product.id, product.l, product.w]));
}
