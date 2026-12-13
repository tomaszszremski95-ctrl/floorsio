// Położenie pomieszczeń na planie całego mieszkania: room.pos = {x, y, rot (stopnie)}.
import { rot, add, sub, bbox, dist, norm, inwardNormal, dot } from './geom.js';

const rad = (d) => ((d || 0) * Math.PI) / 180;
const posOf = (room) => room.pos || { x: 0, y: 0, rot: 0 };

export function toWorld(room, p) { const s = posOf(room); const q = rot(p, rad(s.rot)); return { x: q.x + s.x, y: q.y + s.y }; }
export function toRoom(room, p) { const s = posOf(room); return rot({ x: p.x - s.x, y: p.y - s.y }, -rad(s.rot)); }
export function dirToWorld(room, d) { return rot(d, rad(posOf(room).rot)); }
export function dirToRoom(room, d) { return rot(d, -rad(posOf(room).rot)); }
export const worldPts = (room) => room.pts.map((p) => toWorld(room, p));

/** Pomieszczenia bez położenia ustawia obok siebie (rzędami), żeby nie nachodziły. */
export function ensurePlaced(project) {
  const rooms = project.rooms;
  if (rooms.every((r) => r.pos)) return false;
  const placed = rooms.filter((r) => r.pos);
  let x = 0, y = 0, rowH = 0;
  if (placed.length) {
    const all = placed.flatMap(worldPts);
    const bb = bbox(all);
    x = bb.minX; y = bb.maxY + 80;
  }
  const maxW = 1400;
  for (const r of rooms) {
    if (r.pos) continue;
    const bb = bbox(r.pts);
    if (x > 0 && x + bb.w > maxW) { x = 0; y += rowH + 60; rowH = 0; }
    r.pos = { x: x - bb.minX, y: y - bb.minY, rot: 0 };
    x += bb.w + 60; rowH = Math.max(rowH, bb.h);
  }
  return true;
}

/** Środek otworu (na wewnętrznej powierzchni ściany) i normalna do wnętrza – w układzie mieszkania. */
export function openingWorld(room, o) {
  const pts = room.pts, n = pts.length;
  const a = pts[o.wall % n], b = pts[(o.wall + 1) % n];
  const d = norm(sub(b, a));
  const c = add(a, { x: d.x * (o.at + o.width / 2), y: d.y * (o.at + o.width / 2) });
  return { c: toWorld(room, c), nin: dirToWorld(room, inwardNormal(pts, o.wall % n)), d: dirToWorld(room, d) };
}

/**
 * Ustawia pomieszczenie B tak, by jego otwór ob trafił naprzeciw otworu oa pomieszczenia A
 * (ściana działowa grubości max(tA, tB)).
 */
export function connectRooms(A, oa, B, ob) {
  const wa = openingWorld(A, oa);
  const pts = B.pts, n = pts.length;
  const ninB = inwardNormal(pts, ob.wall % n);
  // obrót B: normalna B ma wskazywać przeciwnie do normalnej A
  const target = Math.atan2(-wa.nin.y, -wa.nin.x);
  let r = ((target - Math.atan2(ninB.y, ninB.x)) * 180) / Math.PI;
  r = ((r % 360) + 360) % 360;
  const r90 = Math.round(r / 90) * 90;
  if (Math.abs(r - r90) < 3) r = r90 % 360;
  B.pos = { x: 0, y: 0, rot: Math.round(r * 100) / 100 };
  const t = Math.max(A.wallThickness || 12, B.wallThickness || 12);
  const wb = openingWorld(B, ob);
  const want = { x: wa.c.x - wa.nin.x * t, y: wa.c.y - wa.nin.y * t };
  B.pos.x = want.x - wb.c.x; B.pos.y = want.y - wb.c.y;
}

/** Ściany przylegające plecami do ściany innego pomieszczenia (ściana działowa): Map(roomId → Set(nr ściany)). */
export function sharedWalls(rooms) {
  const out = new Map(rooms.map((r) => [r.id, new Set()]));
  const W = rooms.map((r) => ({ r, P: worldPts(r) }));
  for (const A of W) for (const B of W) {
    if (A === B) continue;
    const t = Math.max(A.r.wallThickness || 12, B.r.wallThickness || 12) * 1.35;
    const n = A.P.length, m = B.P.length;
    for (let i = 0; i < n; i++) {
      const a = A.P[i], b = A.P[(i + 1) % n];
      const L = dist(a, b); if (L < 1) continue;
      const da = norm(sub(b, a));
      const na = dirToWorld(A.r, inwardNormal(A.r.pts, i));
      for (let j = 0; j < m; j++) {
        const c = B.P[j], e = B.P[(j + 1) % m];
        const dc = norm(sub(e, c));
        if (Math.abs(Math.abs(dot(da, dc)) - 1) > 0.003) continue;
        if (dot(na, dirToWorld(B.r, inwardNormal(B.r.pts, j))) > -0.99) continue;
        const gap = dot(sub(c, a), { x: -na.x, y: -na.y });
        if (gap < 1 || gap > t) continue;
        const p0 = dot(sub(c, a), da), p1 = dot(sub(e, a), da);
        const ov = Math.min(L, Math.max(p0, p1)) - Math.max(0, Math.min(p0, p1));
        if (ov > Math.min(L, dist(c, e)) * 0.3) { out.get(A.r.id).add(i); break; }
      }
    }
  }
  return out;
}

/** Przyciąganie przesuwanego pomieszczenia do ścian innych (równoległe ściany w odległości grubości muru). */
export function snapRoom(room, others, tolWorld) {
  const P = worldPts(room);
  const n = P.length;
  let best = null;
  for (const o of others) {
    const Q = worldPts(o), m = Q.length;
    const t = Math.max(room.wallThickness || 12, o.wallThickness || 12);
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n];
      const da = norm(sub(b, a));
      const na = dirToWorld(room, inwardNormal(room.pts, i));
      for (let j = 0; j < m; j++) {
        const c = Q[j], e = Q[(j + 1) % m];
        const dc = norm(sub(e, c));
        if (Math.abs(Math.abs(dot(da, dc)) - 1) > 0.002) continue;
        const nc = dirToWorld(o, inwardNormal(o.pts, j));
        if (dot(na, nc) > -0.99) continue; // ściany muszą być zwrócone do siebie plecami
        // odległość między liniami ścian (wzdłuż normalnej A, na zewnątrz)
        const gap = dot(sub(c, a), { x: -na.x, y: -na.y });
        const delta = gap - t;
        if (Math.abs(delta) > tolWorld) continue;
        // ściany muszą na siebie zachodzić wzdłuż kierunku
        const s0 = 0, s1 = dist(a, b);
        const p0 = dot(sub(c, a), da), p1 = dot(sub(e, a), da);
        if (Math.max(p0, p1) < s0 - tolWorld || Math.min(p0, p1) > s1 + tolWorld) continue;
        const move = { x: -na.x * delta, y: -na.y * delta };
        // wyrównanie końców ścian (narożników) wzdłuż kierunku
        let along = 0, bestA = tolWorld;
        for (const [x0, x1] of [[s0, Math.min(p0, p1)], [s1, Math.max(p0, p1)], [s0, Math.max(p0, p1)], [s1, Math.min(p0, p1)]]) {
          if (Math.abs(x1 - x0) < bestA) { bestA = Math.abs(x1 - x0); along = x1 - x0; }
        }
        const score = Math.abs(delta);
        if (!best || score < best.score) best = { score, move: { x: move.x + da.x * along, y: move.y + da.y * along } };
      }
    }
  }
  return best ? best.move : null;
}
