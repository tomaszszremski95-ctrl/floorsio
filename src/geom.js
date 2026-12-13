import { LOC } from './i18n.js';
// Geometria 2D – wszystkie wymiary w centymetrach, układ ekranowy (y w dół).

export const EPS = 1e-6;

export const v = (x, y) => ({ x, y });
export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const cross = (a, b) => a.x * b.y - a.y * b.x;
export const len = (a) => Math.hypot(a.x, a.y);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const norm = (a) => { const l = len(a) || 1; return { x: a.x / l, y: a.y / l }; };
export const rot = (a, ang) => { const c = Math.cos(ang), s = Math.sin(ang); return { x: a.x * c - a.y * s, y: a.x * s + a.y * c }; };
export const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** Pole ze znakiem (w układzie y-w-dół dodatnie = zgodnie ze wskazówkami zegara na ekranie). */
export function signedArea(pts) {
  let s = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}
export const area = (pts) => Math.abs(signedArea(pts));

export function perimeter(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) s += dist(pts[i], pts[(i + 1) % pts.length]);
  return s;
}

export function centroid(pts) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    const f = p.x * q.y - q.x * p.y;
    a += f; cx += (p.x + q.x) * f; cy += (p.y + q.y) * f;
  }
  if (Math.abs(a) < EPS) return bbox(pts).center;
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function bbox(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x; if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x; if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY, center: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 } };
}

export function pointInPolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Rzut punktu na odcinek: zwraca {t, d, p}. */
export function projectToSegment(p, a, b) {
  const ab = sub(b, a);
  const l2 = dot(ab, ab) || 1;
  let t = dot(sub(p, a), ab) / l2;
  t = Math.max(0, Math.min(1, t));
  const q = add(a, mul(ab, t));
  return { t, d: dist(p, q), p: q };
}

/** Wektor normalny ściany skierowany do wnętrza pomieszczenia. */
export function inwardNormal(pts, i) {
  const a = pts[i], b = pts[(i + 1) % pts.length];
  const d = norm(sub(b, a));
  const s = signedArea(pts) > 0 ? 1 : -1;
  // dla obiegu zgodnego z ruchem wskazówek (pole > 0 w y-w-dół) wnętrze jest po prawej stronie kierunku
  return { x: -d.y * s, y: d.x * s };
}

/** Odsunięcie wielokąta do środka o d (cm). Działa dla prostych wielokątów przy małym d. */
export function insetPolygon(pts, d) {
  if (!d) return pts.map((p) => ({ ...p }));
  const n = pts.length;
  const lines = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    const nn = inwardNormal(pts, i);
    lines.push({ a: add(a, mul(nn, d)), b: add(b, mul(nn, d)) });
  }
  const out = [];
  for (let i = 0; i < n; i++) {
    const l1 = lines[(i - 1 + n) % n], l2 = lines[i];
    const p = lineIntersection(l1.a, l1.b, l2.a, l2.b);
    out.push(p || l2.a);
  }
  return out;
}

export function lineIntersection(p1, p2, p3, p4) {
  const d1 = sub(p2, p1), d2 = sub(p4, p3);
  const den = cross(d1, d2);
  if (Math.abs(den) < EPS) return null;
  const t = cross(sub(p3, p1), d2) / den;
  return add(p1, mul(d1, t));
}

/** Przycięcie wielokąta (może być wklęsły) przez wypukły wielokąt clip (Sutherland–Hodgman). */
export function clipPolygon(subject, clip) {
  let output = subject;
  const cs = signedArea(clip) > 0 ? 1 : -1;
  for (let i = 0; i < clip.length && output.length; i++) {
    const A = clip[i], B = clip[(i + 1) % clip.length];
    const input = output;
    output = [];
    const inside = (p) => cs * cross(sub(B, A), sub(p, A)) >= -EPS;
    for (let j = 0; j < input.length; j++) {
      const P = input[j], Q = input[(j + 1) % input.length];
      const pin = inside(P), qin = inside(Q);
      if (pin) output.push(P);
      if (pin !== qin) {
        const X = lineIntersection(P, Q, A, B);
        if (X) output.push(X);
      }
    }
  }
  return output;
}

/** Przedziały x, w których pozioma linia y przecina wnętrze wielokąta. */
export function scanline(pts, y) {
  const xs = [];
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
      xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
  }
  xs.sort((p, q) => p - q);
  const out = [];
  for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
  return out;
}

export function unionIntervals(list) {
  const s = list.filter((i) => i[1] - i[0] > EPS).sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const it of s) {
    const last = out[out.length - 1];
    if (last && it[0] <= last[1] + 0.05) last[1] = Math.max(last[1], it[1]);
    else out.push([it[0], it[1]]);
  }
  return out;
}

/** Zakres x zajmowany przez wielokąt w pasie y∈[y0,y1]. */
export function stripIntervals(pts, y0, y1) {
  const ys = [y0 + 0.01, (y0 + y1) / 2, y1 - 0.01];
  for (const p of pts) if (p.y > y0 && p.y < y1) { ys.push(p.y - 0.005, p.y + 0.005); }
  let all = [];
  for (const y of ys) all = all.concat(scanline(pts, y));
  return unionIntervals(all);
}

/** Zakres x, w którym cały pas y∈[y0,y1] jest wewnątrz (przecięcie). */
export function fullStripIntervals(pts, y0, y1) {
  const ys = [y0 + 0.01, (y0 + y1) / 2, y1 - 0.01];
  for (const p of pts) if (p.y > y0 && p.y < y1) { ys.push(p.y - 0.005, p.y + 0.005); }
  let cur = null;
  for (const y of ys) {
    const iv = scanline(pts, y);
    if (!cur) { cur = iv; continue; }
    const next = [];
    for (const a of cur) for (const b of iv) {
      const lo = Math.max(a[0], b[0]), hi = Math.min(a[1], b[1]);
      if (hi > lo) next.push([lo, hi]);
    }
    cur = next;
  }
  return cur || [];
}

export function segIntersect(a, b, c, d) {
  const d1 = cross(sub(d, c), sub(a, c)), d2 = cross(sub(d, c), sub(b, c));
  const d3 = cross(sub(b, a), sub(c, a)), d4 = cross(sub(b, a), sub(d, a));
  return ((d1 > EPS && d2 < -EPS) || (d1 < -EPS && d2 > EPS)) && ((d3 > EPS && d4 < -EPS) || (d3 < -EPS && d4 > EPS));
}

export function isSelfIntersecting(pts) {
  const n = pts.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (Math.abs(i - j) <= 1 || (i === 0 && j === n - 1)) continue;
    if (segIntersect(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true;
  }
  return false;
}

/** Kąt wewnętrzny przy wierzchołku i w stopniach. */
export function interiorAngle(pts, i) {
  const n = pts.length;
  const p = pts[(i - 1 + n) % n], c = pts[i], q = pts[(i + 1) % n];
  const a = norm(sub(p, c)), b = norm(sub(q, c));
  let ang = Math.atan2(cross(a, b), dot(a, b)) * 180 / Math.PI;
  const s = signedArea(pts) > 0 ? 1 : -1;
  ang = -ang * s;
  if (ang < 0) ang += 360;
  return ang;
}

/** Czy narożnik jest wypukły (zewnętrzny róg ściany dla listew = wewnętrzny narożnik pomieszczenia). */
export function isConvexVertex(pts, i) {
  return interiorAngle(pts, i) < 180 - 0.5;
}

export const round = (x, d = 0) => { const k = 10 ** d; return Math.round(x * k) / k; };
export const fmt = (x, d = 2) => Number(x).toLocaleString(LOC(), { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmtCm = (x) => `${round(x, 1).toLocaleString(LOC())} cm`;
export const fmtM2 = (cm2) => `${fmt(cm2 / 10000, 2)} m²`;
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** Prosty deterministyczny generator losowy. */
export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
export function hashStr(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
