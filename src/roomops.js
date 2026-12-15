// Operacje na kształcie pomieszczenia: długości ścian, dzielenie, usuwanie, szablony.
import { dist, sub, add, mul, norm, dot, cross, projectToSegment, signedArea, uid, bbox, pointInPolygon, inwardNormal, centroid } from './geom.js';
import { t, T } from './i18n.js';

export function wallLen(room, i) {
  const n = room.pts.length;
  return dist(room.pts[i], room.pts[(i + 1) % n]);
}

/** Zmiana długości ściany i: przesuwa kolejne wierzchołki aż do najbliższej ściany równoległej. */
export function setWallLength(room, i, newLen) {
  const pts = room.pts, n = pts.length;
  const a = pts[i], b = pts[(i + 1) % n];
  const d = norm(sub(b, a));
  const delta = newLen - dist(a, b);
  if (Math.abs(delta) < 0.01) return { ok: true };
  const shift = mul(d, delta);
  const moved = [(i + 1) % n];
  let k = (i + 1) % n;
  let foundParallel = false;
  for (let step = 0; step < n - 2; step++) {
    const p = pts[k], q = pts[(k + 1) % n];
    const dd = norm(sub(q, p));
    if (Math.abs(Math.abs(dot(dd, d)) - 1) < 0.01) { foundParallel = true; break; }
    k = (k + 1) % n;
    if (k === i) break;
    moved.push(k);
  }
  if (!foundParallel) {
    // brak ściany równoległej – przesuwamy tylko koniec ściany
    moved.length = 1;
  }
  const backup = pts.map((p) => ({ ...p }));
  for (const m of moved) { pts[m].x += shift.x; pts[m].y += shift.y; }
  // kontrola: żadna ściana nie może mieć długości ≤ 1 cm
  for (let j = 0; j < n; j++) {
    if (dist(pts[j], pts[(j + 1) % n]) < 1) {
      for (let z = 0; z < n; z++) pts[z] = backup[z];
      return { ok: false, msg: t("Taka długość sprawiłaby, że inna ściana znika. Zmień najpierw ścianę równoległą.") };
    }
  }
  clampOpenings(room);
  return { ok: true };
}

export function clampOpenings(room) {
  const n = room.pts.length;
  for (const o of room.openings) {
    if (o.wall >= n) o.wall = n - 1;
    const L = wallLen(room, o.wall);
    if (o.width > L) o.width = Math.max(10, L - 2);
    o.at = Math.max(0, Math.min(L - o.width, o.at));
  }
  keepFurnitureInside(room);
}

/**
 * Po zmianie kształtu pokoju (krótsza ściana, przesunięty narożnik) meble, które wystają za ściany,
 * wracają do środka – dosuwane do najbliższej ściany, zamiast wisieć w powietrzu za pokojem.
 */
export function keepFurnitureInside(room) {
  const pts = room.pts, n = pts.length;
  if (!room.furniture || !room.furniture.length || n < 3) return;
  const nearestWall = (p) => {
    let best = null;
    for (let i = 0; i < n; i++) { const pr = projectToSegment(p, pts[i], pts[(i + 1) % n]); if (!best || pr.d < best.d) best = { ...pr, i }; }
    return best;
  };
  // punkt w pokoju albo na ścianie (mebel dosunięty do ściany jest w porządku)
  const inside = (p) => pointInPolygon(p, pts) || nearestWall(p).d < 0.6;
  const cornersOf = (f) => {
    const ang = ((f.rot || 0) * Math.PI) / 180;
    const ax = { x: Math.cos(ang), y: Math.sin(ang) }, ay = { x: -Math.sin(ang), y: Math.cos(ang) };
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({
      x: f.x + ax.x * sx * f.w / 2 + ay.x * sy * f.d / 2,
      y: f.y + ax.y * sx * f.w / 2 + ay.y * sy * f.d / 2,
    }));
  };
  // meble, których środek wypadł za ścianę, przesuwamy razem (stół zostaje z krzesłami)
  const lost = room.furniture.filter((f) => !pointInPolygon(f, pts));
  if (lost.length) {
    const bb = bbox(lost.flatMap(cornersOf));
    const gc = { x: (bb.minX + bb.maxX) / 2, y: (bb.minY + bb.maxY) / 2 };
    if (!pointInPolygon(gc, pts)) {
      const nw = nearestWall(gc), nin = inwardNormal(pts, nw.i);
      const edge = Math.abs(nin.x) * (bb.maxX - bb.minX) / 2 + Math.abs(nin.y) * (bb.maxY - bb.minY) / 2;
      const dx = nw.p.x + nin.x * (edge + 1) - gc.x, dy = nw.p.y + nin.y * (edge + 1) - gc.y;
      for (const f of lost) { f.x += dx; f.y += dy; }
    }
  }
  for (const f of room.furniture) {
    const x0 = f.x, y0 = f.y;
    const corners = () => cornersOf(f);
    // narożniki za ścianą: dosuń
    for (let k = 0; k < 6; k++) {
      const out = corners().filter((c) => !inside(c));
      if (!out.length) break;
      let far = null;
      for (const c of out) { const nw = nearestWall(c); if (!far || nw.d > far.nw.d) far = { c, nw }; }
      const nin = inwardNormal(pts, far.nw.i);
      const push = far.nw.d + 1;
      f.x += nin.x * push; f.y += nin.y * push;
    }
    // wciąż poza (mebel większy niż pokój) – przynajmniej środek w pokoju
    if (!pointInPolygon(f, pts)) { const c = centroid(pts); f.x = c.x; f.y = c.y; }
    if (f.x !== x0 || f.y !== y0) { f.x = Math.round(f.x * 10) / 10; f.y = Math.round(f.y * 10) / 10; }
  }
}

function openingCenters(room) {
  const n = room.pts.length;
  return room.openings.map((o) => {
    const a = room.pts[o.wall % n], b = room.pts[(o.wall + 1) % n];
    const d = norm(sub(b, a));
    return add(a, mul(d, o.at + o.width / 2));
  });
}
function reassignOpenings(room, centers) {
  const n = room.pts.length;
  room.openings.forEach((o, idx) => {
    const c = centers[idx];
    let best = 0, bd = Infinity, bt = 0;
    for (let i = 0; i < n; i++) {
      const pr = projectToSegment(c, room.pts[i], room.pts[(i + 1) % n]);
      if (pr.d < bd) { bd = pr.d; best = i; bt = pr.t; }
    }
    o.wall = best;
    o.at = bt * wallLen(room, best) - o.width / 2;
  });
  clampOpenings(room);
}

// Ściany „bez listwy” (room.noSkirt) trzymamy jako numery ścian – przy dzieleniu, usuwaniu narożnika
// i odwracaniu obiegu przenumerowujemy je tak, żeby oznaczenie zostało przy tej samej ścianie.
function noSkirtAfterSplit(room, i) {
  if (!Array.isArray(room.noSkirt) || !room.noSkirt.length) return;
  const out = [];
  for (const w of room.noSkirt) { if (w < i) out.push(w); else if (w === i) out.push(i, i + 1); else out.push(w + 1); }
  room.noSkirt = out;
}
/** Usunięcie narożnika k (przy n narożnikach przed zmianą): ściany k-1 i k łączą się w jedną. */
function noSkirtAfterRemove(room, k, n) {
  if (!Array.isArray(room.noSkirt) || !room.noSkirt.length) return;
  const n2 = n - 1, prev = (k - 1 + n) % n;
  const merged = k === 0 ? n2 - 1 : k - 1;
  const set = new Set(room.noSkirt), out = new Set();
  for (const w of set) {
    if (w === prev || w === k) continue;
    out.add(w > k ? w - 1 : w);
  }
  if (set.has(prev) && set.has(k)) out.add(merged); // obie łączone ściany bez listwy → zostaje bez listwy
  room.noSkirt = [...out].sort((a, b) => a - b);
}
function noSkirtAfterReverse(room, n) {
  if (!Array.isArray(room.noSkirt) || !room.noSkirt.length) return;
  room.noSkirt = room.noSkirt.map((w) => (n - 2 - w + n) % n).sort((a, b) => a - b);
}
export function toggleNoSkirt(room, i) {
  const s = new Set(room.noSkirt || []);
  if (s.has(i)) s.delete(i); else s.add(i);
  room.noSkirt = [...s].sort((a, b) => a - b);
  return s.has(i);
}

export function splitWall(room, i, tv = 0.5) {
  const centers = openingCenters(room);
  const n = room.pts.length;
  const a = room.pts[i], b = room.pts[(i + 1) % n];
  const p = { x: Math.round(a.x + (b.x - a.x) * tv), y: Math.round(a.y + (b.y - a.y) * tv) };
  room.pts.splice(i + 1, 0, p);
  // korekta indeksu ściany startowej
  if (room.floor.startWall > i) room.floor.startWall++;
  noSkirtAfterSplit(room, i);
  reassignOpenings(room, centers);
  return i + 1;
}

export function deleteVertex(room, j) {
  if (room.pts.length <= 3) return false;
  const centers = openingCenters(room);
  noSkirtAfterRemove(room, j, room.pts.length);
  room.pts.splice(j, 1);
  if (room.floor.startWall >= room.pts.length) room.floor.startWall = 0;
  else if (room.floor.startWall >= j && room.floor.startWall > 0) room.floor.startWall--;
  reassignOpenings(room, centers);
  return true;
}

/** Normalizacja: obieg zgodny ze wskazówkami (na ekranie), usunięcie duplikatów. */
export function normalizeRoom(room) {
  const pts = room.pts;
  for (let i = pts.length - 1; i >= 0 && pts.length > 3; i--) {
    const j = (i + 1) % pts.length;
    if (dist(pts[i], pts[j]) < 0.5) { noSkirtAfterRemove(room, i, pts.length); pts.splice(i, 1); }
  }
  // usuń wierzchołki współliniowe
  for (let i = pts.length - 1; i >= 0 && pts.length > 3; i--) {
    const p = pts[(i - 1 + pts.length) % pts.length], c = pts[i], q = pts[(i + 1) % pts.length];
    if (Math.abs(cross(sub(c, p), sub(q, c))) < 0.01 * dist(p, c) * dist(c, q) && dot(sub(c, p), sub(q, c)) > 0) {
      if (!room.openings.some((o) => o.wall === i || o.wall === (i - 1 + pts.length) % pts.length)) { noSkirtAfterRemove(room, i, pts.length); pts.splice(i, 1); }
    }
  }
  if (signedArea(pts) < 0) {
    const centers = openingCenters(room);
    noSkirtAfterReverse(room, pts.length);
    pts.reverse();
    reassignOpenings(room, centers);
  }
  keepFurnitureInside(room);
}

export function moveRoomToOrigin(room) {
  const bb = bbox(room.pts);
  const dx = -bb.minX, dy = -bb.minY;
  for (const p of room.pts) { p.x += dx; p.y += dy; }
  for (const f of room.furniture) { f.x += dx; f.y += dy; }
}

// Szablony kształtów
export const TEMPLATES = {
  rect: { name: T("Prostokąt"), params: [['A', T("Szerokość"), 400], ['B', T("Długość"), 350]], make: ({ A, B }) => [[0, 0], [A, 0], [A, B], [0, B]] },
  L: {
    name: T("Kształt L"), params: [['A', T("Szerokość całk."), 500], ['B', T("Długość całk."), 450], ['C', T("Szer. wnęki"), 200], ['D', T("Dł. wnęki"), 200]],
    make: ({ A, B, C, D }) => [[0, 0], [A, 0], [A, B - D], [A - C, B - D], [A - C, B], [0, B]],
  },
  U: {
    name: T("Kształt U / wnęka"), params: [['A', T("Szerokość"), 500], ['B', T("Długość"), 400], ['C', T("Szer. wnęki"), 160], ['D', T("Głęb. wnęki"), 80], ['E', T("Odl. wnęki od lewej"), 170]],
    make: ({ A, B, C, D, E }) => [[0, 0], [A, 0], [A, B], [E + C, B], [E + C, B + D], [E, B + D], [E, B], [0, B]],
  },
  T: {
    name: T("Kształt T"), params: [['A', T("Szer. górna"), 600], ['B', T("Dł. górna"), 250], ['C', T("Szer. dolna"), 250], ['D', T("Dł. dolna"), 300]],
    make: ({ A, B, C, D }) => { const x = (A - C) / 2; return [[0, 0], [A, 0], [A, B], [x + C, B], [x + C, B + D], [x, B + D], [x, B], [0, B]]; },
  },
  corridor: { name: T("Korytarz"), params: [['A', T("Długość"), 600], ['B', T("Szerokość"), 130]], make: ({ A, B }) => [[0, 0], [A, 0], [A, B], [0, B]] },
  bevel: {
    name: T("Ze skosem w rogu"), params: [['A', T("Szerokość"), 450], ['B', T("Długość"), 400], ['C', T("Skos – bok X"), 120], ['D', T("Skos – bok Y"), 120]],
    make: ({ A, B, C, D }) => [[0, 0], [A - C, 0], [A, D], [A, B], [0, B]],
  },
};

export function applyTemplate(room, key, vals) {
  const tv = TEMPLATES[key];
  room.pts = tv.make(vals).map(([x, y]) => ({ x, y }));
  room.openings = []; room.noSkirt = [];
  room.floor.startWall = 0;
  normalizeRoom(room);
}

/** Budowa pomieszczenia „ściana po ścianie”: lista {len, turn: 'P'|'L', angle} */
export function buildFromWalls(list) {
  let p = { x: 0, y: 0 }, dir = 0; // kąt w stopniach, 0 = w prawo
  const pts = [{ ...p }];
  for (let i = 0; i < list.length; i++) {
    const w = list[i];
    const rad = (dir * Math.PI) / 180;
    p = { x: p.x + Math.cos(rad) * w.len, y: p.y + Math.sin(rad) * w.len };
    pts.push({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 });
    const ang = w.angle ?? 90;
    dir += w.turn === 'L' ? -ang : ang;
  }
  const gapLen = dist(pts[0], pts[pts.length - 1]);
  if (gapLen < 2) pts.pop();
  return { pts, gap: gapLen };
}

export function newOpening(type, wall, at, width) {
  const base = { id: uid(), type, wall, at, width, hinge: 'start', swing: 'in' };
  if (type === 'door') return { ...base, height: 205, size: 80, install: false, lock: 'klucz', wallMm: null, bathroom: false, main: false, holeW: null, holeH: null, undercut: false, note: '' };
  if (type === 'window') return { ...base, height: 150, sill: 85, note: '' };
  return { ...base, height: 210, note: '' };
}
