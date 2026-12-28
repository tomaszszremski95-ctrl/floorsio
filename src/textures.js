// Proceduralne tekstury desek/płytek i rysowanie ułożonej podłogi na canvasie.
import { rng, hashStr, bbox, inwardNormal, norm, sub } from './geom.js';
import { decorById, productById } from './catalog.js';
import { store } from './store.js';
import { img as assetImg } from './assets.js';
import { obstacleHoles, drawObstacles } from './obstacles.js';

const cache = new Map();
const VARIANTS = 8;

function hexToRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbStr(c, k = 1, a = 1) {
  return `rgba(${Math.max(0, Math.min(255, Math.round(c[0] * k)))},${Math.max(0, Math.min(255, Math.round(c[1] * k)))},${Math.max(0, Math.min(255, Math.round(c[2] * k)))},${a})`;
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/**
 * Deska z faktury zrobionej w Blenderze (assets/wood.webp: 12 desek 130×19,5 cm w szarości; 0,5 = kolor bazowy,
 * ciemniej = słój). Kolor nadaje dekor. L, B – wymiary panela w cm: krótka klepka dostaje wycinek, nie ściśniętą całość.
 */
let woodPx = null;
function blenderWood(dec, aspect, variant, W, L, B) {
  const SW = 1024, SH = 160;
  if (!woodPx) {
    const s = makeCanvas(assetImg.wood.width, assetImg.wood.height); const q = s.getContext('2d', { willReadFrequently: true });
    q.drawImage(assetImg.wood, 0, 0); woodPx = s;
  }
  const H = Math.max(24, Math.min(1024, Math.round(W / aspect)));
  const r = rng(hashStr(dec.name) + variant * 977);
  // dekory z sękami: połowa desek z wierszy 8–11 (sęki), reszta bez
  const row = dec.knots && variant % 2 ? 8 + ((variant >> 1) + Math.floor(r() * 4)) % 4 : (variant + Math.floor(r() * 8)) % 8;
  const sw = SW * Math.min(1, L / 130), sh = (SH - 2) * Math.min(1, B / 19.5);
  const sx = r() * (SW - sw), sy = row * SH + 1 + r() * (SH - 2 - sh);
  const c = makeCanvas(W, H), g = c.getContext('2d', { willReadFrequently: true });
  g.save();
  const fx = r() < 0.5, fy = r() < 0.5;
  g.translate(fx ? W : 0, fy ? H : 0); g.scale(fx ? -1 : 1, fy ? -1 : 1);
  g.drawImage(woodPx, sx, sy, sw, sh, 0, 0, W, H);
  g.restore();
  const base = hexToRgb(dec.base), grain = hexToRgb(dec.grain);
  const k = 1 + (r() - 0.5) * 2 * dec.var, k2 = k * (1 + (r() - 0.5) * dec.var), k3 = k * (1 + (r() - 0.5) * dec.var);
  // tablica: jasność faktury → kolor (słój = kolor „grain” dekoru, najgłębsze pory i sęki jeszcze ciemniejsze)
  const lut = new Float32Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const a = (0.53 - i / 255) * 3.1;
    for (let j = 0; j < 3; j++) {
      let v = a > 0 ? base[j] + (grain[j] - base[j]) * Math.min(1, a) : base[j] * (1 - a * 0.16);
      if (a > 1) v *= Math.max(0.35, 1 - (a - 1) * 0.75);
      lut[i * 3 + j] = v;
    }
  }
  const im = g.getImageData(0, 0, W, H), d = im.data;
  for (let y = 0, p = 0; y < H; y++) for (let x = 0; x < W; x++, p += 4) {
    const t = x / W, m = t < 0.5 ? k2 + (k - k2) * t * 2 : k + (k3 - k) * (t * 2 - 1), q = d[p] * 3;
    d[p] = lut[q] * m; d[p + 1] = lut[q + 1] * m; d[p + 2] = lut[q + 2] * m;
  }
  g.putImageData(im, 0, 0);
  return c;
}
function woodTexture(dec, aspect, variant, W = 1024, L = 130, B = L / aspect) {
  if (assetImg.wood) return blenderWood(dec, aspect, variant, W, L, B);
  const H = Math.max(48, Math.min(1024, Math.round(W / aspect)));
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const r = rng(hashStr(dec.name) + variant * 977);
  const base = hexToRgb(dec.base), grain = hexToRgb(dec.grain);
  const k = 1 + (r() - 0.5) * 2 * dec.var;
  // deska nie ma jednego koloru: łagodne przejście tonu wzdłuż długości
  const lg = g.createLinearGradient(0, 0, W, 0);
  const k2 = k * (1 + (r() - 0.5) * dec.var), k3 = k * (1 + (r() - 0.5) * dec.var);
  lg.addColorStop(0, rgbStr(base, k2)); lg.addColorStop(0.5, rgbStr(base, k)); lg.addColorStop(1, rgbStr(base, k3));
  g.fillStyle = lg;
  g.fillRect(0, 0, W, H);
  // szerokie pasy tonalne
  for (let i = 0; i < 6; i++) {
    const y = r() * H, h = H * (0.1 + r() * 0.35);
    g.fillStyle = rgbStr(base, k * (0.92 + r() * 0.16), 0.35);
    g.fillRect(0, y - h / 2, W, h);
  }
  // słoje
  const lines = Math.round(H / 2.2);
  for (let i = 0; i < lines; i++) {
    const y0 = r() * H;
    const amp = 1 + r() * (H * 0.04);
    const freq = 0.004 + r() * 0.01;
    const ph = r() * 10;
    g.strokeStyle = rgbStr(grain, 0.9 + r() * 0.25, 0.08 + r() * 0.22);
    g.lineWidth = 0.4 + r() * 1.4;
    g.beginPath();
    for (let x = 0; x <= W; x += 8) {
      const y = y0 + Math.sin(x * freq + ph) * amp + Math.sin(x * freq * 3.1 + ph * 2) * amp * 0.3;
      if (x === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  // „katedry” – łuki słojów
  const arches = 1 + Math.floor(r() * 3);
  for (let a = 0; a < arches; a++) {
    const cx = r() * W, cy = H * (0.2 + r() * 0.6);
    const len = W * (0.15 + r() * 0.3);
    for (let j = 0; j < 7; j++) {
      g.strokeStyle = rgbStr(grain, 0.95, 0.12 + r() * 0.12);
      g.lineWidth = 0.6 + r();
      g.beginPath();
      g.ellipse(cx, cy, len * (1 - j * 0.11), H * (0.08 + j * 0.05), 0, Math.PI * 0.55, Math.PI * 1.45);
      g.stroke();
    }
  }
  // sęki
  if (dec.knots && r() < 0.75) {
    const n = 1 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const x = r() * W, y = H * (0.2 + r() * 0.6), s = 2 + r() * H * 0.12;
      const grd = g.createRadialGradient(x, y, 0, x, y, s);
      grd.addColorStop(0, rgbStr(grain, 0.55, 0.95));
      grd.addColorStop(0.6, rgbStr(grain, 0.8, 0.6));
      grd.addColorStop(1, rgbStr(grain, 1, 0));
      g.fillStyle = grd;
      g.beginPath(); g.ellipse(x, y, s * 1.6, s, 0, 0, Math.PI * 2); g.fill();
    }
  }
  // pory – krótkie kreski wzdłuż włókien (to one sprawiają, że panel wygląda jak drewno, a nie jak plastik)
  const pores = Math.round((W * H) / 70);
  for (let i = 0; i < pores; i++) {
    const x = r() * W, y = r() * H, l = 3 + r() * 14;
    g.strokeStyle = rgbStr(grain, 0.7 + r() * 0.2, 0.06 + r() * 0.14);
    g.lineWidth = 0.6 + r() * 0.8;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (r() - 0.5) * 1.2); g.stroke();
  }
  // błyski rdzeniowe (dąb) – jasne, krótkie plamki
  if (!dec.knots || r() < 0.5) {
    for (let i = 0; i < W / 18; i++) {
      const x = r() * W, y = r() * H;
      g.fillStyle = rgbStr(base, 1.18, 0.05 + r() * 0.07);
      g.beginPath(); g.ellipse(x, y, 4 + r() * 16, 0.8 + r() * 1.6, 0, 0, Math.PI * 2); g.fill();
    }
  }
  // drobny szum
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 9;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return c;
}

function stoneTexture(dec, aspect, variant, W = 512) {
  const H = Math.max(64, Math.min(512, Math.round(W / aspect)));
  const c = makeCanvas(W, H);
  const g = c.getContext('2d');
  const r = rng(hashStr(dec.name) + variant * 131);
  const base = hexToRgb(dec.base), grain = hexToRgb(dec.grain);
  const k = 1 + (r() - 0.5) * 2 * dec.var;
  g.fillStyle = rgbStr(base, k);
  g.fillRect(0, 0, W, H);
  for (let i = 0; i < 40; i++) {
    const x = r() * W, y = r() * H, s = 10 + r() * 60;
    const grd = g.createRadialGradient(x, y, 0, x, y, s);
    grd.addColorStop(0, rgbStr(r() < 0.5 ? grain : base, 1.05, 0.18));
    grd.addColorStop(1, rgbStr(base, 1, 0));
    g.fillStyle = grd; g.fillRect(x - s, y - s, s * 2, s * 2);
  }
  if (dec.marble) {
    for (let v = 0; v < 5; v++) {
      g.strokeStyle = rgbStr(grain, 0.9, 0.25 + r() * 0.3);
      g.lineWidth = 0.6 + r() * 1.8;
      g.beginPath();
      let x = r() * W, y = 0;
      g.moveTo(x, y);
      while (y < H) { x += (r() - 0.5) * 40; y += 10 + r() * 20; g.lineTo(x, y); }
      g.stroke();
    }
  }
  const img = g.getImageData(0, 0, W, H);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * 16;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Zwraca tablicę wariantów tekstury dla dekoru i proporcji panela. */
export function plankTextures(decorId, aspect, L = 130) {
  const key = `${decorId}|${aspect.toFixed(2)}|${Math.round(L)}`;
  if (cache.has(key)) return cache.get(key);
  const dec = decorById(decorId);
  const arr = [];
  for (let i = 0; i < VARIANTS; i++) arr.push(dec.stone ? stoneTexture(dec, aspect, i) : woodTexture(dec, aspect, i, 1024, L));
  cache.set(key, arr);
  if (cache.size > 24) cache.delete(cache.keys().next().value);
  return arr;
}

/**
 * Mała próbka koloru (do list wyboru). Z własnych, małych tekstur (3 deski 256 px) – pełne tekstury podłogi
 * (8 × 1024 px na dekor) dla paska 25 dekorów liczyły się kilka sekund i wypychały z pamięci tę właściwą.
 */
const swCache = new Map();
function swatchTextures(decorId) {
  if (swCache.has(decorId)) return swCache.get(decorId);
  const dec = decorById(decorId);
  const arr = [0, 1, 2].map((i) => (dec.stone ? stoneTexture(dec, 6, i, 192) : woodTexture(dec, 6, i, 256)));
  swCache.set(decorId, arr);
  if (swCache.size > 120) swCache.delete(swCache.keys().next().value);
  return arr;
}
/** Próbka rysowana „w tle”: od razu kolor bazowy dekoru, słoje dorysowują się po kolei, gdy strona już się pokazała. */
const lazyQ = [];
let lazyT = null;
function lazyTick() {
  const t0 = performance.now();
  while (lazyQ.length && performance.now() - t0 < 12) {
    const { c, decorId, w, h } = lazyQ.shift();
    c.getContext('2d').drawImage(swatch(decorId, w, h), 0, 0);
  }
  lazyT = lazyQ.length ? setTimeout(lazyTick, 16) : null;
}
export function lazySwatch(decorId, w = 120, h = 40) {
  if (swCache.has(decorId)) return swatch(decorId, w, h);
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  g.fillStyle = decorById(decorId).base; g.fillRect(0, 0, w, h);
  lazyQ.push({ c, decorId, w, h });
  if (!lazyT) lazyT = setTimeout(lazyTick, 120);
  return c;
}
export function swatch(decorId, w = 120, h = 40) {
  const tex = swatchTextures(decorId);
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  const rows = 3;
  for (let i = 0; i < rows; i++) {
    const t = tex[i % tex.length];
    const off = (i * 0.37 % 1) * w;
    g.drawImage(t, -off, (h / rows) * i, w * 1.8, h / rows); // 1,8: ostatni rząd (przesunięty o 0,74) sięga prawej krawędzi
    g.strokeStyle = 'rgba(0,0,0,.25)';
    g.beginPath(); g.moveTo(0, (h / rows) * i); g.lineTo(w, (h / rows) * i); g.stroke();
  }
  return c;
}

/**
 * Rysuje ułożone panele. ctx musi mieć już ustawioną transformację świat (cm) → piksele.
 * pxPerCm – do grubości linii fug.
 */
export function drawFloor(ctx, room, layout, decorId, pxPerCm, opts = {}) {
  if (!layout) return;
  const tex = plankTextures(decorId, layout.L / layout.W, layout.L);
  const pts = room.pts;
  ctx.save();
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  // słupy, kominy, zabudowa – bez podłogi
  for (const hp of obstacleHoles(room)) { hp.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); }
  ctx.clip('evenodd');
  const dec = decorById(decorId);
  ctx.fillStyle = dec.base;
  ctx.fill('evenodd');
  // fazy (V-fuga): jasna krawędź od światła, ciemna po drugiej stronie
  let bevel = 0;
  try { bevel = productById(room.floor.productId, store.state.customProducts)?.bevel || 0; } catch (e) { /* bez faz */ }
  const bw = Math.max(0.22, 1.3 / pxPerCm);
  let idx = 0;
  for (const pc of layout.pieces) {
    const t = tex[(hashStr(`${pc.row}|${Math.round(pc.o.x)}|${Math.round(pc.o.y)}`) + idx++) % tex.length];
    ctx.save();
    ctx.beginPath();
    pc.poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.clip();
    ctx.transform(pc.ax.x, pc.ax.y, pc.pe.x, pc.pe.y, pc.o.x, pc.o.y);
    ctx.drawImage(t, pc.texOff || 0, 0, pc.L || pc.len, pc.wid);
    if (bevel && opts.bevel !== false) {
      ctx.fillStyle = 'rgba(255,255,255,.17)'; ctx.fillRect(-2, 0, pc.len + 4, bw);
      ctx.fillStyle = 'rgba(20,10,0,.17)'; ctx.fillRect(-2, pc.wid - bw, pc.len + 4, bw);
      if (bevel >= 4 && !pc.type) {
        ctx.fillStyle = 'rgba(255,255,255,.13)'; ctx.fillRect(0, 0, bw, pc.wid);
        ctx.fillStyle = 'rgba(20,10,0,.13)'; ctx.fillRect(pc.len - bw, 0, bw, pc.wid);
      }
    }
    if (opts.highlightCuts && pc.cut) {
      ctx.fillStyle = 'rgba(255,140,0,.28)';
      ctx.fillRect(0, 0, pc.len, pc.wid);
    }
    ctx.restore();
  }
  // fugi / fazy
  ctx.lineWidth = Math.max(0.12, 1.1 / pxPerCm);
  ctx.strokeStyle = opts.jointColor || 'rgba(40,25,10,.55)';
  ctx.beginPath();
  for (const pc of layout.pieces) {
    pc.poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
  }
  ctx.stroke();
  if (opts.light !== false) drawLight(ctx, room);
  if (opts.obstacles) { ctx.restore(); ctx.save(); drawObstacles(ctx, room, Math.max(0.12, 1 / pxPerCm)); }
  if (opts.rowNumbers && layout.rows) {
    ctx.fillStyle = 'rgba(0,0,0,.55)';
    ctx.font = `${Math.max(6, 11 / pxPerCm)}px sans-serif`;
  }
  ctx.restore();
}

/** Światło dzienne od okien (miękka poświata) i lekki cień w głębi pomieszczenia. Kontekst jest już przycięty do podłogi. */
function drawLight(ctx, room) {
  const pts = room.pts, n = pts.length;
  const bb = bbox(pts);
  const wins = (room.openings || []).filter((o) => o.type === 'window' || o.type === 'balcony');
  ctx.save();
  if (!wins.length) {
    const g = ctx.createLinearGradient(bb.minX, bb.minY, bb.minX + bb.w, bb.minY + bb.h);
    g.addColorStop(0, 'rgba(255,248,232,.16)'); g.addColorStop(0.55, 'rgba(255,248,232,0)'); g.addColorStop(1, 'rgba(25,15,5,.10)');
    ctx.fillStyle = g; ctx.fillRect(bb.minX, bb.minY, bb.w, bb.h);
    ctx.restore(); return;
  }
  ctx.fillStyle = 'rgba(25,15,5,.08)'; ctx.fillRect(bb.minX, bb.minY, bb.w, bb.h);
  ctx.globalCompositeOperation = 'screen';
  for (const o of wins) {
    const a = pts[o.wall % n], b = pts[(o.wall + 1) % n];
    if (!a || !b) continue;
    const d = norm(sub(b, a));
    const nin = inwardNormal(pts, o.wall % n);
    const t = (o.at || 0) + (o.width || 100) / 2;
    const R = Math.max(200, (o.width || 100) * 2.6);
    const cx = a.x + d.x * t + nin.x * R * 0.18, cy = a.y + d.y * t + nin.y * R * 0.18;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, 'rgba(255,246,225,.30)'); g.addColorStop(0.45, 'rgba(255,246,225,.12)'); g.addColorStop(1, 'rgba(255,246,225,0)');
    ctx.fillStyle = g; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  }
  ctx.restore();
}

/** Renderuje podłogę do osobnego canvasa (tekstura 3D). Zwraca {canvas, bb}. */
export function renderFloorCanvas(room, layout, decorId, maxPx = 2048, opts = {}) {
  const bb = bbox(room.pts);
  const scale = Math.min(maxPx / bb.w, maxPx / bb.h, 6);
  const c = makeCanvas(Math.max(4, Math.ceil(bb.w * scale)), Math.max(4, Math.ceil(bb.h * scale)));
  const g = c.getContext('2d');
  g.setTransform(scale, 0, 0, scale, -bb.minX * scale, -bb.minY * scale);
  drawFloor(g, room, layout, decorId, scale, { jointColor: 'rgba(30,20,10,.5)', obstacles: opts.obstacles, light: opts.light, bevel: opts.bevel });
  return { canvas: c, bb, scale };
}
