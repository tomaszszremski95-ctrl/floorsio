// Modele mebli 3D (jednostki: metry). Przód mebla = +Z, tył = −Z.
// Zaokrąglone krawędzie (RoundedBox), poduchy, faktury drewna i tkaniny (proceduralne, w pamięci podręcznej),
// fronty z fugami, uchwyty, nogi zwężane – żeby mieszkanie w 3D wyglądało jak mieszkanie, a nie jak klocki.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { furnitureDef, furnElev } from './catalog.js';
import { img, part } from './assets.js';

// ---------- losowość powtarzalna ----------
function rnd(seed) { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const seedOf = (f) => { const s = String(f.id || `${Math.round(f.x)}|${Math.round(f.y)}|${f.type}`); let hsh = 2166136261; for (let i = 0; i < s.length; i++) hsh = Math.imul(hsh ^ s.charCodeAt(i), 16777619); return hsh >>> 0; };

// ---------- tekstury detali (szare, barwione kolorem materiału) ----------
const texCache = {};
function canvasTex(key, size, draw, srgb = true) {
  if (texCache[key]) return texCache[key];
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.userData.shared = true;
  return (texCache[key] = t);
}
/** Słoje drewna – poziome, bezszwowe w poziomie (1 powtórzenie ≈ 1 m). */
const woodTex = () => (img.veneer ? veneerTex() : woodTexOld());
function veneerTex() {
  const fresh = !texCache.veneer;
  const t = canvasTex('veneer', 768, (g, S) => {
    g.drawImage(img.veneer, 0, 0, S, S);
    const im = g.getImageData(0, 0, S, S), d = im.data;
    // szarość 0,5 = kolor mebla; słoje ciemniejsze i cieplejsze
    for (let i = 0; i < d.length; i += 4) { const k = Math.max(0, 0.62 - d[i] / 255); d[i] = 255 * (1 - k * 0.62); d[i + 1] = 255 * (1 - k * 0.78); d[i + 2] = 255 * (1 - k * 0.92); }
    g.putImageData(im, 0, 0);
  });
  if (fresh) t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; // odbicie lustrzane = brak szwu
  return t;
}
const woodTexOld = () => canvasTex('wood', 512, (g, S) => {
  const r = rnd(7);
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 16; i++) { const y = r() * S, hh = S * (0.02 + r() * 0.09); g.fillStyle = `rgba(70,40,10,${0.03 + r() * 0.05})`; g.fillRect(0, y, S, hh); g.fillRect(0, y - S, S, hh); }
  for (let i = 0; i < 260; i++) {
    const y0 = r() * S, amp = 1 + r() * 7, k = (2 * Math.PI / S) * (1 + Math.floor(r() * 3)), ph = r() * 6.28;
    g.strokeStyle = `rgba(60,32,8,${0.04 + r() * 0.14})`; g.lineWidth = 0.5 + r() * 1.6;
    for (const off of [0, -S, S]) {
      g.beginPath();
      for (let x = 0; x <= S; x += 8) { const y = y0 + off + Math.sin(x * k + ph) * amp + Math.sin(x * k * 3 + ph) * amp * 0.25; if (x) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
    }
  }
});
/** Splot tkaniny (1 powtórzenie ≈ 20 cm). */
const fabricTex = () => canvasTex('fabric', 256, (g, S) => {
  const r = rnd(11);
  const img = g.createImageData(S, S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const weave = ((x >> 1) + (y >> 1)) % 2 ? 0.96 : 0.9;
    const v = Math.round(255 * Math.min(1, weave + (r() - 0.5) * 0.09));
    const i = (y * S + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(0,0,0,${0.02 + r() * 0.03})`; g.fillRect(0, r() * S, S, 1 + r() * 2); g.fillRect(r() * S, 0, 1 + r() * 2, S); }
});
/** Dywan: obramowanie i pole ze strukturą (UV 0..1 na całym dywanie). */
const rugTex = () => canvasTex('rug', 512, (g, S) => {
  const r = rnd(5);
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, S, S);
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) { const n = (r() - 0.5) * 30; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  g.putImageData(img, 0, 0);
  g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = S * 0.035; g.strokeRect(S * 0.07, S * 0.07, S * 0.86, S * 0.86);
  g.strokeStyle = 'rgba(0,0,0,.14)'; g.lineWidth = S * 0.01; g.strokeRect(S * 0.12, S * 0.12, S * 0.76, S * 0.76);
  g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(0, 0, S, S * 0.03); g.fillRect(0, S * 0.97, S, S * 0.03);
}, true);

// ---------- materiały ----------
const matCache = new Map();
/** kind: fabric | wood | lacquer | metal | chrome | ceramic | glass | leaf | plain */
function M(color, kind = 'plain', extra = {}) {
  const key = `${kind}|${color}|${JSON.stringify(extra)}`;
  if (matCache.has(key)) return matCache.get(key);
  let m;
  switch (kind) {
    case 'fabric': m = new THREE.MeshStandardMaterial({ color, map: fabricTex(), bumpMap: fabricTex(), bumpScale: 0.6, roughness: 0.96, ...extra }); m.userData.uvs = 5; break;
    case 'wood': case 'woodv': m = new THREE.MeshStandardMaterial({ color, map: woodTex(), bumpMap: woodTex(), bumpScale: 0.25, roughness: 0.55, ...extra }); m.userData.uvs = 1.1; m.userData.vertical = kind === 'woodv'; break;
    case 'lacquer': m = new THREE.MeshStandardMaterial({ color, roughness: 0.36, ...extra }); break;
    case 'metal': m = new THREE.MeshStandardMaterial({ color, metalness: 0.75, roughness: 0.38, ...extra }); break;
    case 'chrome': m = new THREE.MeshStandardMaterial({ color: color || '#d8dadc', metalness: 1, roughness: 0.12, ...extra }); break;
    case 'ceramic': m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.18, clearcoat: 0.6, clearcoatRoughness: 0.1, ...extra }); break;
    case 'glass': m = new THREE.MeshPhysicalMaterial({ color, transparent: true, opacity: 0.25, roughness: 0.04, metalness: 0, depthWrite: false, ...extra }); break;
    case 'leaf': m = new THREE.MeshStandardMaterial({ color, roughness: 0.62, side: THREE.DoubleSide, ...extra }); break;
    default: m = new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
  }
  matCache.set(key, m);
  return m;
}
function shade(hex, k) { const c = new THREE.Color(hex); c.multiplyScalar(k); return `#${c.getHexString()}`; }
const isLight = (hex) => { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.45; };
/** Korpus: jasne kolory = lakier/laminat, ciemniejsze = drewno. */
const cabinet = (col) => M(col, isLight(col) ? 'lacquer' : 'wood');

// ---------- bryły ----------
/** UV z rzutu na płaszczyznę według normalnej (faktura w skali świata, bez rozciągania). */
function projUV(geo, s = 1, vertical = false) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); } else if (ax >= az) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); }
    if (vertical && ay < Math.max(ax, az)) [u, v] = [v, u];
    uv[i * 2] = u * s; uv[i * 2 + 1] = v * s;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}
function add(g, geo, m, x, y, z, shadow = true) {
  if (m.userData.uvs) projUV(geo, m.userData.uvs, m.userData.vertical);
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = shadow; mesh.receiveShadow = true;
  g.add(mesh);
  return mesh;
}
/** Prostopadłościan z zaokrąglonymi krawędziami (r w metrach). */
function rb(g, w, h, d, x, y, z, m, r = 0.006, seg = 3) {
  w = Math.max(0.002, w); h = Math.max(0.002, h); d = Math.max(0.002, d);
  const rr = Math.min(r, Math.min(w, h, d) / 2 - 0.0005);
  const geo = rr > 0.0015 ? new RoundedBoxGeometry(w, h, d, rr < 0.0045 ? 1 : seg, rr) : new THREE.BoxGeometry(w, h, d);
  return add(g, geo, m, x, y, z);
}
function cyl(g, rt, rbot, h, x, y, z, m, seg = 24) { return add(g, new THREE.CylinderGeometry(rt, rbot, h, seg), m, x, y, z); }
/** Bryła obrotowa z profilu [[promień, wysokość], …]. */
function lathe(g, prof, x, y, z, m, seg = 40) { return add(g, new THREE.LatheGeometry(prof.map(([r, yy]) => new THREE.Vector2(Math.max(0.0005, r), yy)), seg), m, x, y, z); }
/** Profil walca o zaokrąglonych krawędziach (pufa, poduszka okrągła). */
function roundProfile(R, H, e) {
  const p = [[0, 0]];
  for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2); p.push([R - e + Math.cos(a) * e, e + Math.sin(a) * e]); }
  for (let i = 0; i <= 6; i++) { const a = (i / 6) * (Math.PI / 2); p.push([R - e + Math.cos(a) * e, H - e + Math.sin(a) * e]); }
  p.push([0, H]);
  return p;
}
/** Nogi zwężane (drewno) albo cienkie metalowe. */
function legs(g, w, d, h, m, { inset = 0.05, r = 0.022, taper = 0.65, square = false } = {}) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (w / 2 - inset), z = sz * (d / 2 - inset);
    if (square) rb(g, r * 2, h, r * 2, x, h / 2, z, m, 0.002);
    else cyl(g, r, r * taper, h, x, h / 2, z, m, 14);
  }
}
/** Uchwyt – listwa metalowa. */
function bar(g, len, x, y, z, vertical = false, m = M('#9ea2a6', 'metal')) {
  return vertical ? rb(g, 0.012, len, 0.018, x, y, z, m, 0.004) : rb(g, len, 0.012, 0.018, x, y, z, m, 0.004);
}
/** Fronty szafek z fugą 3 mm: siatka cols×rows na prostokącie (x0..x1, y0..y1) przy z. */
function fronts(g, x0, x1, y0, y1, z, cols, rows, m, { handle = 'top', gap = 0.003 } = {}) {
  const cw = (x1 - x0) / cols, rh = (y1 - y0) / rows;
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const cx = x0 + cw * (c + 0.5), cy = y0 + rh * (r + 0.5);
    rb(g, cw - gap, rh - gap, 0.018, cx, cy, z + 0.009, m, 0.003);
    if (handle === 'top') bar(g, Math.min(0.32, cw * 0.45), cx, cy + rh / 2 - Math.min(0.05, rh * 0.22), z + 0.026);
    else if (handle === 'side') bar(g, Math.min(0.3, rh * 0.5), cx + (c % 2 ? -1 : 1) * (cw / 2 - 0.04), cy, z + 0.026, true);
  }
}
/** Część z Blendera (assets.js) rozciągnięta do wymiarów w×h×d, środek w (x, y, z). */
function P(g, name, w, h, d, x, y, z, m) {
  const src = part(name), n = src.pos.length, pos = new Float32Array(n);
  for (let i = 0; i < n; i += 3) { pos[i] = src.pos[i] * w; pos[i + 1] = src.pos[i + 1] * h; pos[i + 2] = src.pos[i + 2] * d; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(new Uint16Array(src.idx), 1));
  geo.computeVertexNormals();
  return add(g, geo, m, x, y, z);
}
/** Liść: ogonek w (x, y, z), długość len, obrót wokół pionu i pochylenie. */
function leafAt(g, name, len, x, y, z, yaw, tilt, m, wide = 1) {
  const [w, h, d] = part(name).size, k = len / d;
  const mesh = P(g, name, w * k * wide, h * k, len, 0, 0, 0, m);
  mesh.geometry.translate(0, h * k * 0.35, -len / 2);
  mesh.position.set(x, y, z); mesh.rotation.set(tilt, yaw, 0, 'YXZ');
  return mesh;
}
// ---- kuchnia: wspólne wymiary, żeby szafki z różnych pozycji listy pasowały do siebie
const PL = 0.1, TOP = 0.038;
const topMat = () => M('#b08a63', 'wood');
/** Korpus dolny: cokół, bok, blat. */
function kBase(g, W, D, H, cab, top = topMat()) {
  rb(g, W - 0.004, PL, D - 0.09, 0, PL / 2, -0.045, M('#2f2f2f', 'plain'), 0.002);
  rb(g, W, H - PL - TOP, D - 0.04, 0, PL + (H - PL - TOP) / 2, -0.02, cab, 0.002);
  if (top) rb(g, W, TOP, D + 0.01, 0, H - TOP / 2, 0.005, top, 0.004);
}
const DARK = () => M('#101112', 'lacquer', { roughness: 0.14 });
/** Płyta indukcyjna. */
function hob(g, x, y, z, w = 0.58) {
  rb(g, w, 0.006, 0.51, x, y + 0.003, z, DARK(), 0.004);
  for (const [dx, dz, rr] of [[-0.14, -0.11, 0.09], [0.14, -0.11, 0.07], [-0.14, 0.11, 0.07], [0.14, 0.11, 0.09]]) {
    const ring = add(g, new THREE.TorusGeometry(rr, 0.0016, 4, 40), M('#6a6a6a', 'plain'), x + dx * (w / 0.58), y + 0.0065, z + dz, false); ring.rotation.x = Math.PI / 2;
  }
}
/** Zlew podwieszany z baterią. */
function sink(g, x, y, z, w = 0.5) {
  const st = M('#b9bcbf', 'metal'), dk = M('#7d8185', 'metal', { roughness: 0.3 });
  rb(g, w, 0.005, 0.42, x, y + 0.001, z + 0.02, st, 0.002);
  P(g, 'basin', w - 0.05, 0.012, 0.35, x, y + 0.004, z + 0.035, dk);
  rb(g, w - 0.08, 0.002, 0.31, x, y + 0.0045, z + 0.035, M('#5d6165', 'metal', { roughness: 0.35 }), 0);
  P(g, 'faucet', 0.026, 0.36, 0.2, x, y + 0.18, z - 0.1, M('#dcdee0', 'chrome'));
  rb(g, 0.012, 0.012, 0.07, x + 0.03, y + 0.05, z - 0.19, M('#dcdee0', 'chrome'), 0.004).rotation.y = Math.PI / 2;
}
/** Front piekarnika / mikrofalówki: szkło, listwa z pokrętłami, uchwyt. z = lico zabudowy. */
function oven(g, w, h, x, y0, z, micro = false) {
  const st = M('#2a2c2e', 'metal', { roughness: 0.42 }), gl = M('#0b0d10', 'lacquer', { roughness: 0.08, metalness: 0.2 });
  rb(g, w, h, 0.02, x, y0 + h / 2, z + 0.01, st, 0.004);
  if (micro) {
    rb(g, w * 0.74, h - 0.04, 0.004, x - w * 0.11, y0 + h / 2, z + 0.021, gl, 0.002);
    rb(g, w * 0.15, 0.05, 0.004, x + w * 0.38, y0 + h - 0.06, z + 0.021, M('#0a1c26', 'lacquer', { emissive: '#1f7f9c', emissiveIntensity: 0.35 }), 0.002);
    const k = cyl(g, 0.018, 0.018, 0.016, x + w * 0.38, y0 + h * 0.4, z + 0.027, M('#c9ccce', 'metal'), 24); k.rotation.x = Math.PI / 2;
    return;
  }
  const ph = 0.095;
  rb(g, w - 0.05, h - ph - 0.05, 0.004, x, y0 + (h - ph) / 2, z + 0.021, gl, 0.002);
  for (const dx of [-0.2, 0.2]) { const k = cyl(g, 0.019, 0.019, 0.02, x + dx * (w / 0.6), y0 + h - ph / 2, z + 0.029, M('#c9ccce', 'metal'), 24); k.rotation.x = Math.PI / 2; }
  rb(g, 0.13, 0.036, 0.004, x, y0 + h - ph / 2, z + 0.021, M('#0a1c26', 'lacquer', { emissive: '#1f7f9c', emissiveIntensity: 0.35 }), 0.002);
  bar(g, w - 0.1, x, y0 + h - ph - 0.025, z + 0.05); for (const sx of [-1, 1]) rb(g, 0.012, 0.012, 0.035, x + sx * (w / 2 - 0.08), y0 + h - ph - 0.025, z + 0.035, M('#9ea2a6', 'metal'), 0.002);
}
/** Szafka z otwartym wnętrzem (korpus z płyt) – witryny, półki. */
function openBox(g, W, H, D, y0, cab, shelves, back) {
  const t = 0.018;
  for (const sx of [-1, 1]) rb(g, t, H, D, sx * (W / 2 - t / 2), y0 + H / 2, 0, cab, 0.002);
  for (const y of [y0 + t / 2, y0 + H - t / 2]) rb(g, W - 2 * t, t, D, 0, y, 0, cab, 0.002);
  rb(g, W - 2 * t, H - 2 * t, 0.008, 0, y0 + H / 2, -D / 2 + 0.005, back || cab, 0);
  for (let i = 1; i < shelves; i++) rb(g, W - 2 * t, 0.016, D - 0.03, 0, y0 + (H / shelves) * i, -0.01, cab, 0.002);
}
/** Naczynia na półkach: kubki, miski, talerze. */
function dishes(g, x0, x1, y, z, room, R) {
  const cs = ['#f4f1ea', '#d9cfc0', '#8fa39a', '#c78f6b', '#3f4a52'];
  let x = x0 + 0.05;
  while (x < x1 - 0.05) {
    const m = M(cs[Math.floor(R() * cs.length)], 'ceramic'), k = R();
    if (k < 0.45) { lathe(g, [[0, 0], [0.028, 0], [0.036, 0.02], [0.037, 0.085], [0.033, 0.085], [0.03, 0.01], [0, 0.01]], x, y, z, m, 18); x += 0.1; }
    else if (k < 0.75) { const n = 2 + Math.floor(R() * 3); for (let i = 0; i < n && 0.03 * i + 0.06 < room; i++) lathe(g, [[0, 0], [0.03, 0], [0.066, 0.045], [0.062, 0.045], [0.028, 0.008], [0, 0.008]], x + 0.02, y + i * 0.022, z, m, 22); x += 0.17; }
    else { const h = Math.min(room - 0.03, 0.15 + R() * 0.09); lathe(g, [[0, 0], [0.036, 0], [0.04, h * 0.6], [0.02, h * 0.85], [0.022, h], [0, h]], x, y, z, m, 18); x += 0.11; }
  }
}
/** Książki na półce od x0 do x1. */
function books(g, x0, x1, y, z, room, depth, R) {
  const cs = ['#8c3b2f', '#2f5d8c', '#c9a24a', '#3e7a4f', '#5b4a7a', '#c9c3b8', '#262626', '#d8d0c2', '#a7b4b8'];
  let x = x0;
  while (x < x1 - 0.03) { const bw = 0.02 + R() * 0.03, bh = Math.min(room - 0.02, 0.18 + R() * 0.1); rb(g, bw, bh, depth * (0.62 + R() * 0.2), x + bw / 2, y + bh / 2, z, M(cs[Math.floor(R() * cs.length)], 'plain', { roughness: 0.6 }), 0.001); x += bw + 0.002; }
}
const mirrorMat = () => M('#dfe9ee', 'chrome', { roughness: 0.03 });
const glassMat = () => M('#d6ecf5', 'glass', { opacity: 0.2, roughness: 0.03 });
const lampMat = () => M('#fff4dd', 'plain', { emissive: '#ffd9a0', emissiveIntensity: 0.9 });
/** Poduszka ozdobna stojąca przodem do Z (część leży płasko – obracamy ją do pionu). */
function pillowGeo(size, thick) {
  const src = part('pillow'), pos = new Float32Array(src.pos.length);
  for (let i = 0; i < pos.length; i += 3) { pos[i] = src.pos[i] * size; pos[i + 1] = -src.pos[i + 2] * size; pos[i + 2] = src.pos[i + 1] * thick; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(new THREE.BufferAttribute(new Uint16Array(src.idx), 1)); geo.computeVertexNormals();
  return projUV(geo, 5);
}
/** Zasłona: fałdy na całej wysokości. */
function drape(g, w, h, d, x, y, z, m) {
  const n = Math.max(3, Math.round(w / 0.085)), seg = n * 8, geo = new THREE.PlaneGeometry(w, h, seg, 6), p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i) / w + 0.5, v = p.getY(i) / h + 0.5; const a = u * n * Math.PI * 2; p.setZ(i, Math.sin(a + (1 - v) * 0.5) * d * (0.32 + 0.14 * (1 - v)) + Math.sin(a * 0.37) * d * 0.12); }
  geo.computeVertexNormals();
  return add(g, geo, m, x, y, z);
}

/** Poduszka (miękka bryła). */
const cushion = (g, w, h, d, x, y, z, m) => rb(g, w, h, d, x, y, z, m, Math.min(0.07, Math.min(w, h, d) * 0.42), 5);

/** Pralka / suszarka: korpus od y0 w górę. */
function washerBody(g, W, H, D, y0, col, chrome) {
  rb(g, W, H, D - 0.01, 0, y0 + H / 2, -0.005, M(col, 'lacquer', { roughness: 0.3 }), 0.012);
  const cy = y0 + H * 0.44, z = D / 2 - 0.01;
  add(g, new THREE.TorusGeometry(W * 0.27, 0.024, 14, 56), chrome, 0, cy, z + 0.008);
  const dome = add(g, new THREE.SphereGeometry(W * 0.255, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2), M('#1a232b', 'lacquer', { roughness: 0.06, metalness: 0.35 }), 0, cy, z); dome.rotation.x = Math.PI / 2; dome.scale.set(1, 0.16, 1);
  rb(g, W - 0.03, 0.1, 0.006, 0, y0 + H - 0.068, z + 0.003, M(shade(col, 0.93), 'lacquer'), 0.002);
  const kn = cyl(g, 0.027, 0.029, 0.022, 0, y0 + H - 0.068, z + 0.014, chrome, 28); kn.rotation.x = Math.PI / 2;
  rb(g, 0.13, 0.045, 0.004, W * 0.27, y0 + H - 0.068, z + 0.007, M('#1b1b1b', 'lacquer', { emissive: '#1f7f9c', emissiveIntensity: 0.3 }), 0.001);
  rb(g, W * 0.28, 0.07, 0.004, -W * 0.3, y0 + H - 0.068, z + 0.007, M(col, 'lacquer'), 0.001);
}

// ---------- meble ----------
export function buildFurniture(f) {
  const def = furnitureDef(f.type);
  const g = new THREE.Group();
  const W = f.w / 100, D = f.d / 100, H = (f.h || def.h) / 100;
  const col = f.color || def.color;
  const R = rnd(seedOf(f));
  const woodLeg = M('#6f5136', 'wood');
  const black = M('#232323', 'metal', { roughness: 0.5 });
  const steel = M('#b9bcbf', 'metal');
  const chrome = M('#dcdee0', 'chrome');
  switch (f.type) {
    case 'sofa': case 'armchair': {
      const fab = M(col, 'fabric'), fabD = M(shade(col, 0.86), 'fabric');
      const legH = 0.12, baseH = 0.17, armH = Math.min(0.62, H - 0.1), armW = Math.min(0.17, W * 0.15), backD = Math.min(0.17, D * 0.2);
      legs(g, W - 0.12, D - 0.14, legH, woodLeg, { r: 0.02, inset: 0.05 });
      rb(g, W - 0.02, baseH, D - 0.02, 0, legH + baseH / 2, 0, fabD, 0.035, 4);
      rb(g, W - 0.02, H - legH - 0.1, backD, 0, legH + (H - legH - 0.1) / 2, -D / 2 + backD / 2, fabD, 0.06, 5);
      for (const s of [-1, 1]) rb(g, armW, armH - legH, D, s * (W / 2 - armW / 2), legH + (armH - legH) / 2, 0, fab, 0.06, 5);
      const n = f.type === 'sofa' ? Math.max(2, Math.round((W - 2 * armW) / 0.75)) : 1;
      const cw = (W - 2 * armW) / n, seatTop = legH + baseH, sd = D - backD + 0.01, bh = H - seatTop - 0.1;
      for (let i = 0; i < n; i++) {
        const cx = -W / 2 + armW + cw * (i + 0.5);
        P(g, 'seat', cw + 0.008, 0.2, sd, cx, seatTop + 0.075, D / 2 - sd / 2 + 0.015, fab);
        P(g, 'back', cw + 0.004, bh, 0.23, cx, seatTop + 0.13 + bh / 2, -D / 2 + backD + 0.075, fab).rotation.x = -0.16;
      }
      if (f.type === 'sofa') {
        const acc = [M(R() < 0.5 ? '#d8c7a6' : '#c98a62', 'fabric'), M('#efe9de', 'fabric')];
        [[-1, 0.27, 0.46], [1, 0.27, 0.46], [-1, 0.56, 0.38]].forEach(([s, dx, z], i) => { const p = add(g, pillowGeo(z, 0.17), acc[i === 2 ? 1 : 0], s * (W / 2 - armW - dx), seatTop + 0.16 + z / 2, -D / 2 + backD + (i === 2 ? 0.34 : 0.27)); p.rotation.set(-0.3, s * 0.18, s * 0.09); });
      }
      break;
    }
    case 'corner': {
      const fab = M(col, 'fabric'), fabD = M(shade(col, 0.86), 'fabric');
      const legH = 0.09, baseH = 0.2, seatD = Math.min(0.98, D * 0.58), backD = 0.18, armW = 0.17, seatTop = legH + baseH, armT = 0.62;
      // nogi pod obiema częściami litery L (nie w pustym narożniku pokoju)
      for (const [x, z] of [[-W / 2 + 0.1, -D / 2 + 0.1], [W / 2 - 0.1, -D / 2 + 0.1], [W / 2 - 0.1, -D / 2 + seatD - 0.1], [-W / 2 + 0.1, D / 2 - 0.12], [-W / 2 + seatD - 0.1, D / 2 - 0.12]]) cyl(g, 0.016, 0.0105, legH, x, legH / 2, z, black, 14);
      rb(g, W - 0.02, baseH, seatD, 0, legH + baseH / 2, -D / 2 + seatD / 2, fabD, 0.035, 4);
      rb(g, seatD, baseH, D - seatD + 0.06, -W / 2 + seatD / 2 + 0.01, legH + baseH / 2, seatD / 2 - 0.03, fabD, 0.035, 4);
      rb(g, W - 0.02, H - legH - 0.1, backD, 0, legH + (H - legH - 0.1) / 2, -D / 2 + backD / 2, fabD, 0.06, 5);
      rb(g, backD, H - legH - 0.1, D - backD * 0.5, -W / 2 + backD / 2 + 0.01, legH + (H - legH - 0.1) / 2, backD * 0.25, fabD, 0.06, 5);
      rb(g, armW, armT - legH, seatD, W / 2 - armW / 2, legH + (armT - legH) / 2, -D / 2 + seatD / 2, fab, 0.06, 5);
      const x0 = -W / 2 + backD, runW = W - backD - armW, n = Math.max(2, Math.round(runW / 0.8)), cw = runW / n, sd = seatD - backD + 0.02, bh = H - seatTop - 0.1;
      // szezlong: jedno długie siedzisko, reszta – poduchy
      P(g, 'seat', cw + 0.008, 0.2, D - backD + 0.01, x0 + cw / 2, seatTop + 0.075, D / 2 - (D - backD) / 2 + 0.005, fab);
      for (let i = 1; i < n; i++) P(g, 'seat', cw + 0.008, 0.2, sd, x0 + cw * (i + 0.5), seatTop + 0.075, -D / 2 + seatD - sd / 2 + 0.015, fab);
      for (let i = 0; i < n; i++) P(g, 'back', cw + 0.004, bh, 0.23, x0 + cw * (i + 0.5), seatTop + 0.13 + bh / 2, -D / 2 + backD + 0.075, fab).rotation.x = -0.16;
      const acc = M('#d8c7a6', 'fabric'), acc2 = M('#efe9de', 'fabric');
      for (const [px, z, m, ry] of [[x0 + 0.3, 0.46, acc, 0.3], [x0 + 0.62, 0.38, acc2, 0.1], [W / 2 - armW - 0.28, 0.46, acc, -0.2]]) { const p = add(g, pillowGeo(z, 0.17), m, px, seatTop + 0.16 + z / 2, -D / 2 + backD + 0.3); p.rotation.set(-0.3, ry, 0.07); }
      break;
    }
    case 'coffee': {
      const top = 0.035;
      rb(g, W, top, D, 0, H - top / 2, 0, M(col, 'wood'), 0.008);
      rb(g, W - 0.12, 0.02, D - 0.12, 0, 0.14, 0, M(col, 'wood'), 0.004);
      legs(g, W, D, H - top, black, { square: true, r: 0.012, inset: 0.035 });
      // dekoracja: książki i miseczka
      rb(g, 0.24, 0.03, 0.17, -W * 0.18, H + 0.015, -D * 0.1, M('#c9c3b8', 'plain'), 0.003).rotation.y = 0.2;
      rb(g, 0.22, 0.025, 0.15, -W * 0.18, H + 0.042, -D * 0.1, M('#2f5d8c', 'plain'), 0.003).rotation.y = 0.05;
      lathe(g, [[0, 0], [0.05, 0], [0.09, 0.05], [0.085, 0.05], [0.045, 0.006], [0, 0.006]], W * 0.2, H, D * 0.05, M('#e8e2d8', 'ceramic'));
      break;
    }
    case 'table': {
      const top = 0.04, apron = 0.08;
      const w = M(col, 'wood');
      rb(g, W, top, D, 0, H - top / 2, 0, w, 0.01);
      rb(g, W - 0.14, apron, D - 0.14, 0, H - top - apron / 2, 0, M(shade(col, 0.85), 'wood'), 0.004);
      legs(g, W - 0.04, D - 0.04, H - top, M(shade(col, 0.9), 'wood'), { r: 0.026, inset: 0.06, taper: 0.6 });
      break;
    }
    case 'desk': {
      const top = 0.03;
      const w = cabinet(col);
      rb(g, W, top, D, 0, H - top / 2, 0, w, 0.006);
      legs(g, W, D, H - top, black, { square: true, r: 0.014, inset: 0.04 });
      rb(g, W - 0.1, 0.25, 0.015, 0, H - top - 0.14, -D / 2 + 0.05, w, 0.003);
      if (W > 1.1) {
        const cw = 0.42, ch = H - top - 0.12;
        rb(g, cw, ch, D - 0.08, W / 2 - cw / 2 - 0.06, 0.12 + ch / 2, 0, cabinet(isLight(col) ? col : '#ede8df'), 0.004);
        fronts(g, W / 2 - cw - 0.06, W / 2 - 0.06, 0.12, 0.12 + ch, D / 2 - 0.04, 1, 3, cabinet(isLight(col) ? col : '#ede8df'));
      }
      // monitor i lampka
      rb(g, 0.6, 0.36, 0.025, -W * 0.08, H + 0.28, -D / 2 + 0.16, M('#151515', 'lacquer'), 0.006);
      rb(g, 0.57, 0.33, 0.002, -W * 0.08, H + 0.28, -D / 2 + 0.174, M('#1d2836', 'lacquer', { emissive: '#0c1622', roughness: 0.15 }), 0);
      cyl(g, 0.012, 0.012, 0.1, -W * 0.08, H + 0.05, -D / 2 + 0.15, black, 10);
      rb(g, 0.2, 0.01, 0.14, -W * 0.08, H + 0.005, -D / 2 + 0.15, black, 0.004);
      break;
    }
    case 'chair': case 'chair_uph': {
      const up = f.type === 'chair_uph', seat = 0.45;
      const m = up || !isLight(col) ? M(col, 'fabric', { side: THREE.DoubleSide }) : M(col, 'lacquer', { side: THREE.DoubleSide });
      const lm = up ? black : M('#b48a60', 'wood');
      const sh = H - seat + 0.03;
      P(g, 'chair_shell', W, sh, D, 0, seat - 0.03 + sh / 2, 0, m);
      if (up) P(g, 'seat', W * 0.86, 0.07, D * 0.74, 0, seat + 0.03, D * 0.07, m);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const l = cyl(g, up ? 0.011 : 0.016, up ? 0.009 : 0.01, seat, sx * W * 0.38, seat / 2 - 0.004, sz * D * 0.32 + D * 0.03, lm, 12); l.rotation.set(-sz * 0.12, 0, sx * 0.1); }
      rb(g, W * 0.62, 0.02, 0.022, 0, seat - 0.035, D * 0.22, lm, 0.004); rb(g, W * 0.62, 0.02, 0.022, 0, seat - 0.035, -D * 0.16, lm, 0.004);
      break;
    }
    case 'bar_stool': {
      const m = M(col, 'fabric', { side: THREE.DoubleSide }), seat = Math.max(0.4, H - 0.27), sh = H - seat + 0.03;
      P(g, 'stool_shell', W, sh, D, 0, seat - 0.03 + sh / 2, 0, m);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const l = cyl(g, 0.011, 0.011, seat, sx * W * 0.38, seat / 2, sz * D * 0.33, black, 10); l.rotation.set(-sz * 0.07, 0, sx * 0.06); }
      for (const [w, d, x, z] of [[W * 0.84, 0.014, 0, D * 0.36], [W * 0.84, 0.014, 0, -D * 0.36], [0.014, D * 0.72, W * 0.41, 0], [0.014, D * 0.72, -W * 0.41, 0]]) rb(g, w, 0.014, d, x, 0.26, z, black, 0.004);
      break;
    }
    case 'bench': {
      const w = M(col, 'wood');
      rb(g, W, 0.04, D, 0, H - 0.02, 0, w, 0.01);
      for (const sx of [-1, 1]) { for (const sz of [-1, 1]) rb(g, 0.03, H - 0.04, 0.03, sx * (W / 2 - 0.12), (H - 0.04) / 2, sz * (D / 2 - 0.04), black, 0.004); rb(g, 0.03, 0.03, D - 0.08, sx * (W / 2 - 0.12), 0.015, 0, black, 0.004); }
      break;
    }
    case 'table_round': {
      const w = M(col, 'wood'), r = W / 2;
      lathe(g, [[0, 0], [r - 0.02, 0], [r - 0.004, 0.01], [r, 0.022], [r - 0.004, 0.034], [r - 0.012, 0.036], [0, 0.036]], 0, H - 0.036, 0, w, 64).scale.z = D / W;
      lathe(g, [[0, 0], [r * 0.52, 0], [r * 0.52, 0.012], [r * 0.2, 0.05], [0.055, 0.14], [0.05, H * 0.55], [0.09, H - 0.06], [r * 0.4, H - 0.036]], 0, 0, 0, M(shade(col, 0.88), 'wood'), 40);
      lathe(g, [[0, 0], [0.05, 0], [0.075, 0.09], [0.05, 0.2], [0.03, 0.24], [0.036, 0.26], [0, 0.26]], 0, H, 0, M('#e8e2d8', 'ceramic'), 28);
      break;
    }
    case 'side_table': {
      const r = W / 2;
      lathe(g, [[0, 0], [r - 0.006, 0], [r, 0.008], [r, 0.02], [r - 0.006, 0.026], [0, 0.026]], 0, H - 0.026, 0, M(col, 'wood'), 48).scale.z = D / W;
      cyl(g, 0.013, 0.013, H - 0.03, 0, H / 2, 0, black, 14); cyl(g, r * 0.62, r * 0.64, 0.012, 0, 0.006, 0, black, 40);
      rb(g, 0.15, 0.022, 0.2, -0.04, H + 0.011, 0.02, M('#2f5d8c', 'plain'), 0.003).rotation.y = 0.4;
      break;
    }
    case 'office_chair': {
      const fab = M(col, 'fabric', { side: THREE.DoubleSide });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        rb(g, 0.28, 0.028, 0.04, Math.cos(a) * 0.15, 0.075, Math.sin(a) * 0.15, black, 0.01).rotation.y = -a;
        const wheel = cyl(g, 0.028, 0.028, 0.04, Math.cos(a) * 0.28, 0.03, Math.sin(a) * 0.28, black, 16); wheel.rotation.set(Math.PI / 2, 0, a);
      }
      cyl(g, 0.022, 0.028, 0.34, 0, 0.26, 0, chrome, 16); rb(g, 0.24, 0.05, 0.26, 0, 0.42, 0, black, 0.015);
      P(g, 'seat', W * 0.84, 0.12, D * 0.8, 0, 0.485, 0.03, fab);
      const bh = H - 0.58, bk = P(g, 'back', W * 0.78, bh, 0.12, 0, 0.58 + bh / 2, -D / 2 + 0.09, fab); bk.rotation.x = -0.12;
      rb(g, 0.06, 0.34, 0.025, 0, 0.58, -D / 2 + 0.03, black, 0.01).rotation.x = -0.12;
      for (const s of [-1, 1]) { rb(g, 0.028, 0.21, 0.04, s * W * 0.44, 0.59, 0.02, black, 0.01); rb(g, 0.07, 0.028, 0.25, s * W * 0.44, 0.7, 0.03, black, 0.013); }
      break;
    }
    case 'bed': case 'bed_single': {
      const fab = M(col, 'fabric'), frameH = 0.3, legH = 0.07, hbT = 0.11;
      legs(g, W - 0.1, D - 0.1, legH, woodLeg, { r: 0.022, inset: 0.05 });
      rb(g, W, frameH - legH, D, 0, legH + (frameH - legH) / 2, 0, fab, 0.035, 4);
      // zagłówek: tapicerowane panele
      const nP = Math.max(3, Math.round(W / 0.34)), pw = W / nP;
      rb(g, W, H - 0.08, hbT * 0.5, 0, (H - 0.08) / 2 + 0.07, -D / 2 + hbT * 0.25, M(shade(col, 0.85), 'fabric'), 0.02);
      for (let i = 0; i < nP; i++) P(g, 'back', pw + 0.004, H - 0.2, 0.11, -W / 2 + pw * (i + 0.5), 0.2 + (H - 0.2) / 2, -D / 2 + hbT * 0.72, fab);
      const mattT = 0.2, mTop = frameH + mattT;
      rb(g, W - 0.07, mattT, D - hbT - 0.05, 0, frameH + mattT / 2, hbT / 2, M('#f4f2ee', 'fabric'), 0.05, 4);
      const lin = M('#eeeae3', 'fabric', { side: THREE.DoubleSide, roughness: 1 });
      const duvD = (D - hbT) * 0.72, duvH = 0.33;
      P(g, 'duvet', W + 0.09, duvH, duvD, 0, mTop + 0.045 - duvH / 2 + 0.03, D / 2 - duvD / 2 + 0.05, lin);
      const pwid = f.type === 'bed' ? (W - 0.16) / 2 : W - 0.22, pz = -D / 2 + hbT + 0.27;
      for (const s of f.type === 'bed' ? [-1, 1] : [0]) {
        P(g, 'pillow_bed', pwid + 0.04, 0.21, 0.48, s * (pwid / 2 + 0.02), mTop + 0.1, pz, M('#fbfaf8', 'fabric')).rotation.set(0.5, s * 0.03, 0);
        const q = add(g, pillowGeo(0.4, 0.15), M(R() < 0.5 ? '#9aa79b' : '#c39a7c', 'fabric'), s * pwid * 0.5, mTop + 0.27, pz + 0.17); q.rotation.set(-0.45, s * 0.1, s * 0.05);
      }
      break;
    }
    case 'bunk': {
      const wd = M(col, 'wood'), lin = M('#eeeae3', 'fabric', { side: THREE.DoubleSide });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) rb(g, 0.07, H, 0.07, sx * (W / 2 - 0.035), H / 2, sz * (D / 2 - 0.035), wd, 0.008);
      for (const y of [0.3, H - 0.38]) {
        for (const sx of [-1, 1]) rb(g, 0.03, 0.16, D - 0.14, sx * (W / 2 - 0.03), y, 0, wd, 0.004);
        for (const sz of [-1, 1]) for (const dy of [0, 0.24]) rb(g, W - 0.14, 0.09, 0.028, 0, y + dy, sz * (D / 2 - 0.035), wd, 0.004);
        rb(g, W - 0.09, 0.14, D - 0.1, 0, y + 0.1, 0, M('#f4f2ee', 'fabric'), 0.04, 4);
        P(g, 'duvet', W - 0.06, 0.16, (D - 0.1) * 0.66, 0, y + 0.14, D * 0.15, M(y < 0.6 ? '#b9c6cf' : '#d9c7a8', 'fabric', { side: THREE.DoubleSide }));
        P(g, 'pillow_bed', W * 0.62, 0.15, 0.4, 0, y + 0.22, -D / 2 + 0.3, lin);
      }
      for (const dy of [0.17, 0.3]) rb(g, 0.025, 0.07, D * 0.62, W / 2 - 0.03, H - 0.38 + dy, -D * 0.12, wd, 0.004);
      for (let i = 0; i < 5; i++) rb(g, 0.035, 0.035, 0.36, W / 2 + 0.005, 0.28 + i * ((H - 0.55) / 4), D / 2 - 0.26, wd, 0.008);
      for (const dz of [-0.18, 0.18]) rb(g, 0.04, H - 0.05, 0.03, W / 2 + 0.005, (H - 0.05) / 2, D / 2 - 0.26 + dz, wd, 0.006);
      break;
    }
    case 'crib': {
      const wd = cabinet(col);
      for (const sx of [-1, 1]) { rb(g, 0.03, H, D, sx * (W / 2 - 0.015), H / 2, 0, wd, 0.012); }
      for (const sz of [-1, 1]) { for (const y of [0.22, H - 0.03]) rb(g, W - 0.06, 0.045, 0.025, 0, y, sz * (D / 2 - 0.0125), wd, 0.006); const n = Math.round(W / 0.085); for (let i = 1; i < n; i++) cyl(g, 0.0075, 0.0075, H - 0.27, -W / 2 + (W / n) * i, 0.22 + (H - 0.25) / 2, sz * (D / 2 - 0.0125), wd, 8); }
      rb(g, W - 0.07, 0.11, D - 0.06, 0, 0.34, 0, M('#f4f2ee', 'fabric'), 0.03, 4);
      P(g, 'duvet', D - 0.07, 0.07, W * 0.55, W * 0.16, 0.42, 0, M('#cfdcd6', 'fabric', { side: THREE.DoubleSide })).rotation.y = Math.PI / 2;
      P(g, 'pillow_bed', D * 0.6, 0.07, 0.26, -W / 2 + 0.2, 0.42, 0, M('#fbfaf8', 'fabric')).rotation.y = Math.PI / 2;
      break;
    }
    case 'nightstand': case 'dresser': {
      const legH = 0.1, cab = cabinet(col);
      legs(g, W - 0.04, D - 0.04, legH, woodLeg, { r: 0.016, inset: 0.04 });
      rb(g, W, H - legH, D - 0.018, 0, legH + (H - legH) / 2, -0.009, cab, 0.006);
      const rows = f.type === 'dresser' ? 3 : 2, cols = f.type === 'dresser' && W > 1 ? 2 : 1;
      fronts(g, -W / 2 + 0.015, W / 2 - 0.015, legH + 0.015, H - 0.015, D / 2 - 0.02, cols, rows, cab);
      if (f.type === 'nightstand') {
        lathe(g, [[0, 0], [0.06, 0], [0.065, 0.02], [0.03, 0.2], [0.015, 0.25], [0, 0.25]], -W * 0.15, H, -0.02, M('#e8e2d8', 'ceramic'), 24);
        lathe(g, [[0.115, 0], [0.075, 0.15], [0.001, 0.15]], -W * 0.15, H + 0.25, -0.02, M('#f2eadb', 'fabric', { emissive: '#ffd9a0', emissiveIntensity: 0.15, side: THREE.DoubleSide }), 24);
      }
      break;
    }
    case 'wardrobe': {
      const cab = cabinet(col), plinth = 0.08;
      rb(g, W - 0.02, plinth, D - 0.06, 0, plinth / 2, -0.03, M('#3a3a3a', 'plain'), 0.002);
      rb(g, W, H - plinth, D - 0.02, 0, plinth + (H - plinth) / 2, -0.01, cab, 0.006);
      const n = Math.max(2, Math.round(W / 0.5));
      const dm = isLight(col) ? cab : M(col, 'woodv');
      fronts(g, -W / 2 + 0.01, W / 2 - 0.01, plinth + 0.01, H - 0.01, D / 2 - 0.02, n, 1, dm, { handle: 'side' });
      break;
    }
    case 'shelf': {
      const t = 0.022, cab = cabinet(col);
      rb(g, t, H, D, -W / 2 + t / 2, H / 2, 0, cab, 0.003); rb(g, t, H, D, W / 2 - t / 2, H / 2, 0, cab, 0.003);
      rb(g, W, t, D, 0, H - t / 2, 0, cab, 0.003); rb(g, W, 0.06, D, 0, 0.03, 0, cab, 0.003);
      rb(g, W - 0.01, H - 0.01, 0.008, 0, H / 2, -D / 2 + 0.004, M(shade(col, 0.92), 'plain'), 0);
      const n = Math.max(2, Math.round(H / 0.36));
      const colors = ['#8c3b2f', '#2f5d8c', '#d9b44a', '#3e7a4f', '#5b4a7a', '#c9c3b8', '#262626', '#d8d0c2'];
      for (let i = 1; i <= n; i++) {
        const y = 0.06 + ((H - 0.06 - t) / n) * i;
        if (i < n) rb(g, W - 2 * t, t, D - 0.012, 0, y, 0.006, cab, 0.002);
        const yb = 0.06 + ((H - 0.06 - t) / n) * (i - 1) + (i === 1 ? 0 : t / 2);
        const room = (H - 0.06 - t) / n - t;
        let x = -W / 2 + t + 0.015;
        const end = W / 2 - t - 0.02 - (R() < 0.6 ? W * 0.3 : 0);
        while (x < end) {
          const bw = 0.022 + R() * 0.03, bh = Math.min(room - 0.02, 0.18 + R() * 0.1);
          if (x + bw > end) break;
          const lean = R() < 0.08 && x > -W / 2 + 0.1;
          const b = rb(g, bw, bh, D * (0.62 + R() * 0.2), x + bw / 2, yb + bh / 2, 0.01, M(colors[Math.floor(R() * colors.length)], 'plain', { roughness: 0.6 }), 0.001);
          if (lean) { b.rotation.z = 0.25; b.position.x += 0.02; }
          x += bw + 0.002;
        }
        if (end < W / 2 - t - 0.05 && R() < 0.7) lathe(g, [[0, 0], [0.04, 0], [0.05, 0.06], [0.03, 0.14], [0.02, 0.16], [0, 0.16]], (end + W / 2 - t) / 2, yb, 0, M(R() < 0.5 ? '#e8e2d8' : '#5f7a6b', 'ceramic'), 20);
      }
      break;
    }
    case 'tv': case 'lowboard': {
      const legH = 0.12, cab = cabinet(col);
      legs(g, W - 0.06, D - 0.06, legH, f.type === 'tv' ? black : woodLeg, { r: 0.015, inset: 0.05 });
      rb(g, W, H - legH, D - 0.018, 0, legH + (H - legH) / 2, -0.009, cab, 0.006);
      const n = Math.max(2, Math.round(W / 0.55));
      fronts(g, -W / 2 + 0.012, W / 2 - 0.012, legH + 0.012, H - 0.012, D / 2 - 0.02, n, 1, cab, { handle: 'none' });
      if (f.type === 'tv') {
        const tw = Math.min(1.45, W * 0.78), th = tw * 0.565, y0 = H + 0.07;
        for (const s of [-1, 1]) rb(g, 0.04, 0.07, 0.16, s * tw * 0.38, H + 0.035, -0.02, black, 0.008);
        rb(g, tw, th, 0.028, 0, y0 + th / 2, -0.03, M('#121212', 'lacquer', { roughness: 0.3 }), 0.006);
        const scr = M('#0f1722', 'lacquer', { roughness: 0.12, metalness: 0.3, emissive: '#0b1624', emissiveIntensity: 0.6 });
        rb(g, tw - 0.016, th - 0.016, 0.002, 0, y0 + th / 2, -0.015, scr, 0);
        rb(g, 0.26, 0.06, 0.08, -W * 0.33, H + 0.03, 0, M('#1b1b1b', 'lacquer'), 0.01);
      } else {
        lathe(g, [[0, 0], [0.04, 0], [0.06, 0.08], [0.03, 0.22], [0.035, 0.26], [0, 0.26]], W * 0.32, H, -0.02, M('#e8e2d8', 'ceramic'), 24);
        rb(g, 0.3, 0.04, 0.22, -W * 0.25, H + 0.02, -0.02, M('#c9c3b8', 'plain'), 0.003);
      }
      break;
    }
    case 'rug': {
      const geo = new THREE.BoxGeometry(W, 0.012, D);
      const m = new THREE.MeshStandardMaterial({ color: col, map: rugTex(), bumpMap: fabricTex(), bumpScale: 0.8, roughness: 1 });
      m.userData.own = true;
      const mesh = new THREE.Mesh(geo, m); mesh.position.y = 0.006; mesh.receiveShadow = true;
      g.add(mesh);
      break;
    }
    case 'plant': case 'ficus': {
      const fic = f.type === 'ficus';
      const r = Math.min(W, D) / 2, potH = Math.min(0.42, Math.max(0.2, H * (fic ? 0.2 : 0.3)));
      lathe(g, [[0, 0], [r * 0.5, 0], [r * 0.56, 0.015], [r * 0.7, potH * 0.97], [r * 0.73, potH], [r * 0.67, potH], [r * 0.66, potH * 0.92], [0, potH * 0.92]], 0, 0, 0, M(R() < 0.5 ? '#ddd6cb' : '#4a4f55', 'ceramic'));
      cyl(g, r * 0.65, r * 0.65, 0.01, 0, potH * 0.9, 0, M('#3b2a1e', 'plain', { roughness: 1 }), 20);
      const leaf = [M(col, 'leaf'), M(shade(col, 0.8), 'leaf'), M(shade(col, 1.12), 'leaf')], stem = M('#5d6b3a', 'plain'), bark = M('#7a6248', 'plain', { roughness: 0.95 });
      if (fic) {
        const top = H * 0.93, pt = (t) => [Math.sin(t * 3.1) * 0.035, potH * 0.85 + (top - potH * 0.85) * t, Math.cos(t * 2.3) * 0.03];
        for (let i = 0; i < 6; i++) { const a = pt(i / 6), b = pt((i + 1) / 6), dy = b[1] - a[1], c = cyl(g, 0.013 - i * 0.0014, 0.0145 - i * 0.0014, dy * 1.03, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, bark, 8); c.rotation.set((b[2] - a[2]) / dy, 0, -(b[0] - a[0]) / dy); }
        const N = 58;
        for (let i = 0; i < N; i++) {
          const t = 0.34 + 0.66 * (i / N), p = pt(t), ang = i * 2.39996 + R() * 0.4, spread = r * 0.95 * Math.sin(Math.PI * Math.min(1, (t - 0.2) / 0.92)) * (0.35 + R() * 0.65);
          leafAt(g, 'ficus', (0.13 + R() * 0.07) * Math.min(1.35, Math.max(0.75, H / 1.6)), p[0] + Math.sin(ang) * -spread, p[1] + spread * 0.35 + (R() - 0.5) * 0.06, p[2] - Math.cos(ang) * spread, ang, 0.25 - R() * 0.75, leaf[i % 3]);
        }
      } else {
        const N = 11 + Math.round(H * 3), y0 = potH * 0.9;
        for (let i = 0; i < N; i++) {
          const t = (i + 0.5) / N, ang = i * 2.39996 + R() * 0.35, len = (0.24 + R() * 0.1) * Math.min(1.35, Math.max(0.7, H / 1.15)) * (W / 0.5) ** 0.4;
          const reach = r * (1.05 - t * 0.72), hy = y0 + (H - y0 - len * 0.25) * (0.28 + 0.72 * t);
          const ex = -Math.sin(ang) * reach, ez = -Math.cos(ang) * reach;
          // ogonek: łuk z trzech odcinków
          let px = 0, py = y0, pz = 0;
          for (let k = 1; k <= 3; k++) { const u = k / 3, qx = ex * u ** 1.7, qz = ez * u ** 1.7, qy = y0 + (hy - y0) * (1 - (1 - u) ** 1.6), v = new THREE.Vector3(qx - px, qy - py, qz - pz), L = v.length(); const c = cyl(g, 0.0045, 0.0055, L * 1.02, (px + qx) / 2, (py + qy) / 2, (pz + qz) / 2, stem, 6); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()); px = qx; py = qy; pz = qz; }
          leafAt(g, 'monstera', len, ex, hy, ez, ang, -0.15 - (1 - t) * 0.35 + R() * 0.15, leaf[i % 3]);
        }
      }
      break;
    }
    case 'kitchen': case 'k_sink': case 'k_drawers': case 'k_oven': case 'k_dish': {
      const cab = cabinet(col), z = D / 2 - 0.04, y0 = PL + 0.004, y1 = H - TOP - 0.004;
      kBase(g, W, D, H, cab);
      if (f.type === 'kitchen') {
        const n = Math.max(1, Math.round(W / 0.6));
        // pierwsza szafka z szufladami, reszta z drzwiczkami
        if (n > 1) { fronts(g, -W / 2 + 0.002, -W / 2 + W / n, y0, y1, z, 1, 3, cab); fronts(g, -W / 2 + W / n, W / 2 - 0.002, y0, y1, z, n - 1, 1, cab); } else fronts(g, -W / 2 + 0.002, W / 2 - 0.002, y0, y1, z, 1, 1, cab);
        if (W > 1.2) sink(g, W / 2 - 0.45, H, 0);
        if (W >= 1.8) hob(g, -W / 2 + 0.45, H, 0);
      } else if (f.type === 'k_sink') { fronts(g, -W / 2 + 0.002, W / 2 - 0.002, y0, y1, z, W > 0.65 ? 2 : 1, 1, cab); sink(g, 0, H, 0, Math.min(0.6, W - 0.12)); }
      else if (f.type === 'k_drawers') fronts(g, -W / 2 + 0.002, W / 2 - 0.002, y0, y1, z, 1, 3, cab);
      else if (f.type === 'k_oven') { const oh = 0.595; oven(g, W - 0.006, Math.min(oh, y1 - y0 - 0.08), 0, y1 - Math.min(oh, y1 - y0 - 0.08), z); rb(g, W - 0.006, y1 - y0 - oh - 0.004, 0.018, 0, y0 + (y1 - y0 - oh - 0.004) / 2, z + 0.009, cab, 0.003); hob(g, 0, H, 0, Math.min(0.58, W - 0.02)); }
      else { rb(g, W - 0.006, y1 - y0 - 0.1, 0.018, 0, y0 + (y1 - y0 - 0.1) / 2, z + 0.009, cab, 0.003); rb(g, W - 0.006, 0.094, 0.018, 0, y1 - 0.047, z + 0.009, M('#c3c6c9', 'metal'), 0.003); bar(g, W * 0.6, 0, y1 - 0.13, z + 0.026); rb(g, 0.09, 0.022, 0.003, W * 0.28, y1 - 0.047, z + 0.019, M('#0a1c26', 'lacquer', { emissive: '#1f7f9c', emissiveIntensity: 0.35 }), 0); }
      break;
    }
    case 'island': {
      const cab = cabinet(col), topM = M('#dcd7ce', 'ceramic', { clearcoat: 0.3, roughness: 0.3 }), n = Math.max(1, Math.round(W / 0.6));
      kBase(g, W, D, H, cab, null);
      rb(g, W + 0.08, TOP, D + 0.1, 0, H - TOP / 2, 0, topM, 0.004);
      fronts(g, -W / 2 + 0.002, W / 2 - 0.002, PL + 0.004, H - TOP - 0.004, D / 2 - 0.04, n, 1, cab);
      hob(g, 0, H, 0);
      lathe(g, [[0, 0], [0.06, 0], [0.13, 0.06], [0.125, 0.06], [0.055, 0.008], [0, 0.008]], W * 0.36, H, 0, M('#8fa39a', 'ceramic'), 32);
      break;
    }
    case 'k_corner': case 'k_wall_corner': {
      // narożnik w kształcie L: plecy przy −X i −Z, fronty we wnęce
      const up = f.type === 'k_wall_corner', cab = cabinet(col), t = up ? Math.min(0.35, W * 0.6) : Math.min(0.6, W * 0.7), fr = 0.02;
      const y0 = up ? 0 : PL, y1 = up ? H : H - TOP;
      const L = (y, h, m, a, sh = 0) => { rb(g, W - sh, h, a, -sh / 2, y + h / 2, -D / 2 + a / 2, m, 0.002); rb(g, a, h, D - a - sh, -W / 2 + a / 2, y + h / 2, a / 2 - sh / 2, m, 0.002); };
      if (!up) L(0, PL, M('#2f2f2f', 'plain'), t - 0.09);
      L(y0, y1 - y0, cab, t - (up ? fr : 0.04));
      if (!up) L(H - TOP, TOP, topMat(), t + 0.01);
      const zf = -D / 2 + t - (up ? fr : 0.04), xf = -W / 2 + t - (up ? fr : 0.04);
      fronts(g, xf + 0.02, W / 2 - 0.002, y0 + 0.004, y1 - 0.004, zf, 1, 1, cab, { handle: up ? 'none' : 'top' });
      rb(g, 0.018, y1 - y0 - 0.011, D / 2 - zf - 0.025, xf + 0.009, (y0 + y1) / 2, (D / 2 + zf + 0.02) / 2, cab, 0.003);
      if (!up) rb(g, 0.018, 0.012, Math.min(0.32, (D / 2 - zf) * 0.45), xf + 0.027, y1 - 0.055, (D / 2 + zf + 0.02) / 2, M('#9ea2a6', 'metal'), 0.004);
      break;
    }
    case 'k_wall': {
      const cab = cabinet(col), n = Math.max(1, Math.round(W / 0.5));
      rb(g, W, H, D - 0.02, 0, H / 2, -0.01, cab, 0.002);
      fronts(g, -W / 2 + 0.002, W / 2 - 0.002, 0.002, H - 0.002, D / 2 - 0.02, n, 1, cab, { handle: 'none' });
      for (let i = 0; i < n; i++) bar(g, Math.min(0.2, (W / n) * 0.4), -W / 2 + (W / n) * (i + 0.5), 0.035, D / 2 + 0.006);
      rb(g, W - 0.06, 0.008, 0.02, 0, -0.004, D / 2 - 0.08, lampMat(), 0.002); // listwa LED pod szafkami
      break;
    }
    case 'k_wall_glass': {
      const cab = cabinet(col), n = Math.max(1, Math.round(W / 0.45)), cw = W / n, z = D / 2 - 0.011;
      openBox(g, W, H, D - 0.022, 0, cab, 2, M('#e9dfcf', 'plain'));
      dishes(g, -W / 2 + 0.03, W / 2 - 0.03, 0.018, -0.02, H / 2 - 0.05, R); dishes(g, -W / 2 + 0.03, W / 2 - 0.03, H / 2 + 0.008, -0.02, H / 2 - 0.05, R);
      for (let i = 0; i < n; i++) { const x = -W / 2 + cw * (i + 0.5); for (const s of [-1, 1]) { rb(g, 0.035, H - 0.004, 0.018, x + s * (cw / 2 - 0.0195), H / 2, z, cab, 0.002); rb(g, cw - 0.074, 0.035, 0.018, x, H / 2 + s * (H / 2 - 0.0195), z, cab, 0.002); } rb(g, cw - 0.07, H - 0.07, 0.004, x, H / 2, z, glassMat(), 0).castShadow = false; }
      break;
    }
    case 'k_shelves': {
      const wd = M(col, 'wood'), n = Math.max(1, Math.round(H / 0.32));
      for (let i = 0; i < n; i++) { const y = (H / n) * i; rb(g, W, 0.03, D, 0, y + 0.015, 0, wd, 0.004); dishes(g, -W / 2 + 0.04, W / 2 - 0.06, y + 0.03, 0, H / n - 0.05, R); for (const s of [-1, 1]) rb(g, 0.02, 0.1, 0.012, s * (W / 2 - 0.14), y - 0.02, -D / 2 + 0.006, black, 0.003); }
      break;
    }
    case 'k_hood': {
      const st = M(col, 'metal', { roughness: 0.32 }), b = 0.05;
      rb(g, W, b, D, 0, b / 2, 0, st, 0.004);
      const geo = new THREE.CylinderGeometry(0.16 * Math.SQRT2, 0.5 * Math.SQRT2, 1, 4, 1).rotateY(Math.PI / 4); const nn = geo.toNonIndexed(); nn.computeVertexNormals();
      const hh = Math.min(0.24, H * 0.35), cone = add(g, nn, st, 0, b + hh / 2, -D * 0.12); cone.scale.set(W * 0.96, hh, D * 0.74);
      rb(g, Math.min(0.3, W * 0.45), H - b - hh + 0.02, Math.min(0.26, D * 0.5), 0, b + hh + (H - b - hh) / 2 - 0.01, -D / 2 + Math.min(0.26, D * 0.5) / 2, st, 0.003);
      for (const s of [-1, 1]) cyl(g, 0.03, 0.03, 0.004, s * W * 0.28, -0.001, D * 0.25, lampMat(), 20);
      rb(g, 0.12, 0.014, 0.003, 0, b / 2, D / 2 + 0.001, DARK(), 0);
      break;
    }
    case 'k_tall': case 'k_tall_oven': case 'k_fridge': {
      const cab = cabinet(col), z = D / 2 - 0.02, a = -W / 2 + 0.002, b = W / 2 - 0.002;
      rb(g, W - 0.004, PL, D - 0.07, 0, PL / 2, -0.035, M('#2f2f2f', 'plain'), 0.002);
      rb(g, W, H - PL, D - 0.02, 0, PL + (H - PL) / 2, -0.01, cab, 0.002);
      const y1 = H - 0.002, y0 = PL + 0.004;
      if (f.type === 'k_tall_oven') {
        const oy = Math.min(0.78, H * 0.38), mo = 0.38;
        fronts(g, a, b, y0, oy, z, 1, 2, cab); oven(g, W - 0.006, 0.595, 0, oy + 0.003, z); oven(g, W - 0.006, mo, 0, oy + 0.604, z, true);
        if (y1 - (oy + 0.99) > 0.1) { fronts(g, a, b, oy + 0.99, y1, z, 1, 1, cab, { handle: 'none' }); bar(g, 0.2, 0, oy + 1.03, z + 0.026); }
      } else {
        const m = f.type === 'k_fridge' ? H * 0.4 : H * 0.55;
        fronts(g, a, b, y0, m, z, W > 0.75 ? 2 : 1, 1, cab, { handle: 'none' }); fronts(g, a, b, m, y1, z, W > 0.75 ? 2 : 1, 1, cab, { handle: 'none' });
        const hx = W > 0.75 ? 0.04 : W / 2 - 0.045; for (const s of W > 0.75 ? [-1, 1] : [1]) { bar(g, 0.32, s * hx, m - 0.22, z + 0.026, true); bar(g, 0.32, s * hx, m + 0.22, z + 0.026, true); }
        if (f.type === 'k_fridge') for (let i = 0; i < 3; i++) rb(g, W * 0.6, 0.006, 0.004, 0, PL * 0.3 + i * 0.02, D / 2 - 0.068, M('#77797c', 'metal'), 0);
      }
      break;
    }
    case 'stove': {
      const wh = M(col, 'lacquer');
      rb(g, W, H - 0.05, D - 0.03, 0, 0.05 + (H - 0.05) / 2 - 0.005, -0.015, wh, 0.006); rb(g, W - 0.02, 0.05, D - 0.08, 0, 0.025, -0.03, M('#2f2f2f', 'plain'), 0.002);
      oven(g, W - 0.01, H - 0.29, 0, 0.24, D / 2 - 0.03); fronts(g, -W / 2 + 0.005, W / 2 - 0.005, 0.06, 0.235, D / 2 - 0.03, 1, 1, wh, { handle: 'none' });
      rb(g, W, 0.012, D, 0, H - 0.006, 0, DARK(), 0.004);
      for (const [dx, dz, rr] of [[-0.14, -0.12, 0.05], [0.14, -0.12, 0.04], [-0.14, 0.12, 0.04], [0.14, 0.12, 0.05]]) { cyl(g, rr * 0.8, rr, 0.014, dx, H + 0.007, dz, M('#2b2b2b', 'plain'), 24); for (const ry of [0, Math.PI / 2]) rb(g, 0.24, 0.012, 0.01, dx, H + 0.028, dz, black, 0.002).rotation.y = ry; }
      P(g, 'kettle', 0.18, 0.21, 0.18, -0.14, H + 0.139, -0.12, M('#b5473a', 'ceramic')); rb(g, 0.02, 0.012, 0.1, -0.14, H + 0.25, -0.12, black, 0.004);
      break;
    }
    case 'fridge_sbs': {
      const st = M(col, 'metal', { metalness: 0.5, roughness: 0.3 });
      rb(g, W, H, D - 0.05, 0, H / 2, -0.025, M(shade(col, 0.7), 'metal'), 0.008);
      for (const s of [-1, 1]) { rb(g, W / 2 - 0.004, H - 0.05, 0.05, s * W / 4, H / 2 + 0.02, D / 2 - 0.025, st, 0.012); rb(g, 0.02, H * 0.55, 0.025, s * 0.035, H * 0.55, D / 2 + 0.03, chrome, 0.008); }
      rb(g, 0.2, 0.32, 0.004, -W / 4 - 0.03, H * 0.62, D / 2 + 0.001, DARK(), 0.002); rb(g, 0.14, 0.12, 0.004, -W / 4 - 0.03, H * 0.585, D / 2 + 0.003, M('#2b3036', 'plain'), 0);
      break;
    }
    case 'fridge': {
      rb(g, W, H, D, 0, H / 2, 0, M(col, 'metal', { metalness: 0.45, roughness: 0.3 }), 0.02);
      rb(g, W - 0.01, 0.004, 0.006, 0, H * 0.62, D / 2 + 0.001, M('#6b6e72', 'plain'), 0);
      bar(g, 0.42, W / 2 - 0.05, H * 0.82, D / 2 + 0.02, true, chrome);
      bar(g, 0.32, W / 2 - 0.05, H * 0.47, D / 2 + 0.02, true, chrome);
      break;
    }
    case 'bathtub': case 'tub_free': {
      const cer = M(col, 'ceramic', { side: THREE.DoubleSide });
      if (f.type === 'tub_free') {
        P(g, 'tub', W, H, D, 0, H / 2, 0, cer);
        cyl(g, 0.014, 0.014, H + 0.32, 0, (H + 0.32) / 2, -D / 2 - 0.02, black, 14); cyl(g, 0.05, 0.05, 0.01, 0, 0.005, -D / 2 - 0.02, black, 24); rb(g, 0.024, 0.024, 0.24, 0, H + 0.3, -D / 2 + 0.09, black, 0.008);
      } else {
        // wanna w zabudowie: obudowa + niecka z Blendera wpuszczona w środek
        const c2 = M(shade(col, 0.97), 'lacquer');
        rb(g, W, H - 0.03, 0.02, 0, (H - 0.03) / 2, D / 2 - 0.01, c2, 0.004); rb(g, W, H - 0.03, 0.02, 0, (H - 0.03) / 2, -D / 2 + 0.01, c2, 0.004);
        for (const s of [-1, 1]) rb(g, 0.02, H - 0.03, D, s * (W / 2 - 0.01), (H - 0.03) / 2, 0, c2, 0.004);
        P(g, 'tub', W - 0.09, H - 0.02, D - 0.09, 0, H / 2 + 0.004, 0, cer);
        for (const [w, d, x, z] of [[W, 0.085, 0, -D / 2 + 0.0425], [W, 0.085, 0, D / 2 - 0.0425], [0.12, D, -W / 2 + 0.06, 0], [0.12, D, W / 2 - 0.06, 0]]) rb(g, w, 0.028, d, x, H - 0.016, z, cer, 0.013, 4);
        cyl(g, 0.014, 0.018, 0.13, -W / 2 + 0.05, H + 0.065, 0, chrome, 16); rb(g, 0.15, 0.022, 0.026, -W / 2 + 0.11, H + 0.125, 0, chrome, 0.009);
      }
      break;
    }
    case 'vanity': case 'vanity2': {
      const two = f.type === 'vanity2', wood = R() < 0.6, cab = M(wood ? '#c39c72' : '#e9e4dc', wood ? 'wood' : 'lacquer'), y0 = Math.min(0.32, H * 0.38), cer = M(col, 'ceramic', { side: THREE.DoubleSide });
      rb(g, W, H - y0 - 0.03, D - 0.02, 0, y0 + (H - y0 - 0.03) / 2, -0.01, cab, 0.003);
      fronts(g, -W / 2 + 0.003, W / 2 - 0.003, y0 + 0.003, H - 0.033, D / 2 - 0.02, two ? 2 : 1, 2, cab, { handle: 'none' });
      rb(g, W + 0.01, 0.03, D + 0.01, 0, H - 0.015, 0, wood ? M('#efebe4', 'ceramic', { roughness: 0.35 }) : M('#b08a63', 'wood'), 0.004);
      for (const x of two ? [-W / 4, W / 4] : [0]) {
        const bw = Math.min(0.52, (two ? W / 2 : W) * 0.7);
        P(g, 'basin', bw, 0.125, D * 0.78, x, H + 0.0625, 0.03, cer);
        cyl(g, 0.014, 0.017, 0.24, x, H + 0.12, -D / 2 + 0.05, chrome, 16); rb(g, 0.024, 0.018, 0.15, x, H + 0.235, -D / 2 + 0.115, chrome, 0.008); rb(g, 0.012, 0.012, 0.06, x, H + 0.256, -D / 2 + 0.05, chrome, 0.004);
        const mw = (two ? W / 2 : W) * 0.84, mh = 0.75, my = H + 0.72;
        rb(g, mw + 0.02, mh + 0.02, 0.018, x, my, -D / 2 + 0.009, lampMat(), 0.004); rb(g, mw, mh, 0.006, x, my, -D / 2 + 0.022, mirrorMat(), 0);
      }
      break;
    }
    case 'wc': case 'bidet': {
      const cer = M(col, 'ceramic'), bid = f.type === 'bidet';
      const back = bid ? 0 : 0.15, bd = D - back, bh = 0.4;
      P(g, 'wc_bowl', W, bh, bd, 0, bh / 2, D / 2 - bd / 2, cer);
      if (bid) { P(g, 'basin', W * 0.82, 0.03, bd * 0.66, 0, bh + 0.004, D * 0.06, M(shade(col, 0.94), 'ceramic', { side: THREE.DoubleSide })); cyl(g, 0.013, 0.016, 0.1, 0, bh + 0.05, -D / 2 + 0.07, chrome, 14); rb(g, 0.02, 0.018, 0.1, 0, bh + 0.095, -D / 2 + 0.11, chrome, 0.006); break; }
      P(g, 'wc_lid', W * 1.01, 0.045, bd * 0.98, 0, bh + 0.022, D / 2 - bd / 2 + 0.003, cer);
      rb(g, W, H - bh + 0.06, back + 0.02, 0, bh - 0.06 + (H - bh + 0.06) / 2, -D / 2 + (back + 0.02) / 2, cer, 0.03, 5);
      rb(g, W * 1.02, 0.03, back + 0.03, 0, H - 0.01, -D / 2 + (back + 0.03) / 2, cer, 0.012, 4); cyl(g, 0.024, 0.024, 0.006, 0, H + 0.007, -D / 2 + 0.085, chrome, 28);
      break;
    }
    case 'walkin': {
      rb(g, W, 0.03, D, 0, 0.015, 0, M('#d9d6d0', 'ceramic', { roughness: 0.5 }), 0.004); rb(g, W * 0.5, 0.003, 0.05, 0, 0.0315, -D / 2 + 0.08, chrome, 0);
      rb(g, W * 0.72, H - 0.03, 0.009, -W * 0.14, 0.03 + (H - 0.03) / 2, D / 2 - 0.006, glassMat(), 0).castShadow = false;
      rb(g, 0.018, H - 0.03, 0.02, -W / 2 + 0.009, 0.03 + (H - 0.03) / 2, D / 2 - 0.006, black, 0.003); rb(g, 0.014, 0.014, D, W * 0.22 - 0.01, H - 0.01, 0, black, 0.003);
      cyl(g, 0.011, 0.011, 1.05, -W * 0.2, H - 0.45, -D / 2 + 0.04, black, 12); rb(g, 0.02, 0.02, 0.36, -W * 0.2, H + 0.07, -D / 2 + 0.22, black, 0.006); cyl(g, 0.13, 0.13, 0.012, -W * 0.2, H + 0.05, -D / 2 + 0.38, black, 36);
      rb(g, 0.26, 0.035, 0.04, -W * 0.2, 1.05, -D / 2 + 0.04, black, 0.008);
      break;
    }
    case 'towel_rail': {
      const m = M(col, isLight(col) ? 'lacquer' : 'metal');
      for (const s of [-1, 1]) cyl(g, 0.016, 0.016, H, s * (W / 2 - 0.016), H / 2, -D / 2 + 0.05, m, 16);
      const n = Math.max(4, Math.round(H / 0.065)); for (let i = 0; i < n; i++) if ((i + 1) % 6) { const b = cyl(g, 0.0095, 0.0095, W - 0.03, 0, 0.04 + ((H - 0.08) / (n - 1)) * i, -D / 2 + 0.06, m, 10); b.rotation.z = Math.PI / 2; }
      rb(g, W * 0.6, H * 0.34, 0.045, 0, H * 0.62, -D / 2 + 0.065, M('#c7b299', 'fabric'), 0.016, 4);
      break;
    }
    case 'bath_tall': {
      const cab = cabinet(col), y0 = 0.02;
      rb(g, W, H - y0, D - 0.02, 0, y0 + (H - y0) / 2, -0.01, cab, 0.003); fronts(g, -W / 2 + 0.002, W / 2 - 0.002, y0 + 0.002, H - 0.002, D / 2 - 0.02, 1, 2, cab, { handle: 'none' });
      for (const y of [H / 2 - 0.12, H / 2 + 0.12]) bar(g, 0.16, W / 2 - 0.04, y, D / 2 + 0.006, true);
      break;
    }
    case 'laundry': {
      const h1 = H / 2 - 0.005; for (const y of [0, h1 + 0.01]) washerBody(g, W, h1, D, y, col, chrome);
      break;
    }
    case 'tv_wall': {
      rb(g, W, H, D * 0.45, 0, H / 2, -D * 0.1, M('#121212', 'lacquer', { roughness: 0.3 }), 0.006);
      rb(g, W - 0.014, H - 0.014, 0.002, 0, H / 2, D * 0.13, M('#0f1722', 'lacquer', { roughness: 0.12, metalness: 0.3, emissive: '#0b1624', emissiveIntensity: 0.6 }), 0); rb(g, W * 0.3, H * 0.4, D * 0.3, 0, H / 2, -D * 0.35, black, 0.004);
      break;
    }
    case 'picture': {
      rb(g, W, H, D, 0, H / 2, 0, M('#2b2622', 'wood'), 0.004); rb(g, W - 0.04, H - 0.04, 0.004, 0, H / 2, D / 2, M('#f5f2ec', 'plain'), 0);
      // prosta abstrakcja w kolorze wybranym przez użytkownika
      const z = D / 2 + 0.003, k = Math.min(W, H);
      const c1 = add(g, new THREE.CircleGeometry(k * 0.24, 48), M(col, 'plain'), W * 0.1, H * 0.58, z, false); c1.scale.x = 1;
      const c2 = add(g, new THREE.CircleGeometry(k * 0.3, 48, 0, Math.PI), M(shade(col, 0.6), 'plain'), -W * 0.08, H * 0.2, z + 0.001, false); c2.rotation.z = 0;
      rb(g, W * 0.6, 0.006, 0.001, 0, H * 0.2, z + 0.002, M('#2b2622', 'plain'), 0);
      break;
    }
    case 'curtains': {
      const m = M(col, 'fabric', { side: THREE.DoubleSide }), rod = cyl(g, 0.011, 0.011, W, 0, H - 0.03, 0, black, 12); rod.rotation.z = Math.PI / 2;
      for (const s of [-1, 1]) { add(g, new THREE.SphereGeometry(0.02, 16, 12), black, s * W / 2, H - 0.03, 0); drape(g, W * 0.24, H - 0.06, Math.min(0.14, D), s * W * 0.37, (H - 0.06) / 2 + 0.01, 0, m); }
      break;
    }
    case 'fireplace': {
      const st = M(col, 'lacquer', { roughness: 0.7 }), iw = W * 0.62, ih = H * 0.5, y = H * 0.2;
      rb(g, W, y, D, 0, y / 2, 0, st, 0.006); rb(g, W, H - y - ih, D, 0, y + ih + (H - y - ih) / 2, 0, st, 0.006);
      for (const s of [-1, 1]) rb(g, (W - iw) / 2, ih + 0.01, D, s * (iw + W) / 4, y + ih / 2, 0, st, 0.002);
      rb(g, iw, ih, 0.02, 0, y + ih / 2, -D / 2 + 0.02, M('#1a1715', 'plain', { roughness: 1 }), 0); rb(g, iw, 0.02, D - 0.04, 0, y + 0.011, 0, M('#1a1715', 'plain', { roughness: 1 }), 0);
      rb(g, W + 0.08, 0.04, D + 0.05, 0, H + 0.005, 0.01, M('#9c7451', 'wood'), 0.005);
      for (let i = 0; i < 4; i++) { const l = cyl(g, 0.032, 0.036, iw * 0.55, (i - 1.5) * 0.05, y + 0.055 + (i % 2) * 0.05, 0.02 * (i - 1.5), M('#5a4130', 'plain', { roughness: 1 }), 10); l.rotation.set(0, 0.3 * (i - 1.5), Math.PI / 2); }
      const fl = M('#ffb257', 'plain', { emissive: '#ff7a1a', emissiveIntensity: 1.6 }); for (let i = 0; i < 5; i++) { const hh = ih * (0.28 + R() * 0.28); lathe(g, [[0, 0], [0.022, hh * 0.22], [0.016, hh * 0.55], [0, hh]], (i - 2) * 0.06, y + 0.1, 0.01, fl, 10); }
      break;
    }
    case 'piano': {
      const m = M(col, 'lacquer', { roughness: 0.12 }), ky = H * 0.56;
      rb(g, W, H, D * 0.45, 0, H / 2, -D * 0.275, m, 0.008); rb(g, W, 0.14, D * 0.58, 0, ky, D * 0.2, m, 0.012); rb(g, W + 0.02, 0.025, D * 0.5, 0, H, -D * 0.26, m, 0.006);
      for (const s of [-1, 1]) { rb(g, 0.06, ky, 0.07, s * (W / 2 - 0.05), ky / 2, D / 2 - 0.05, m, 0.01); rb(g, 0.05, 0.1, D * 0.55, s * (W / 2 - 0.025), ky + 0.1, D * 0.18, m, 0.012); }
      rb(g, W - 0.12, 0.02, 0.15, 0, ky + 0.078, D * 0.36, M('#f7f5ef', 'ceramic'), 0.002); const n = 36; for (let i = 0; i < n; i++) if (![2, 6].includes(i % 7)) rb(g, 0.012, 0.014, 0.09, -W / 2 + 0.06 + ((W - 0.12) / n) * (i + 1), ky + 0.093, D * 0.33, M('#141414', 'lacquer'), 0.002);
      break;
    }
    case 'ward_slide': {
      const cab = cabinet(col), n = Math.max(2, Math.round(W / 1.0)), cw = W / n, z = D / 2 - 0.05;
      rb(g, W, H, D - 0.1, 0, H / 2, -0.05, cab, 0.004); for (const y of [0.02, H - 0.03]) rb(g, W, y < 1 ? 0.04 : 0.06, 0.1, 0, y, D / 2 - 0.05, cab, 0.003);
      for (let i = 0; i < n; i++) { const x = -W / 2 + cw * (i + 0.5), zz = z + (i % 2 ? 0.032 : 0); rb(g, cw + 0.02, H - 0.09, 0.022, x, H / 2 - 0.01, zz, M('#8f9397', 'metal'), 0.003); rb(g, cw - 0.03, H - 0.13, 0.004, x, H / 2 - 0.01, zz + 0.011, i % 2 ? mirrorMat() : (isLight(col) ? cab : M(col, 'woodv')), 0); }
      break;
    }
    case 'dressing': {
      const cab = cabinet(col), th = 0.76;
      rb(g, W, 0.025, D, 0, th - 0.0125, 0, cab, 0.004); rb(g, W - 0.04, 0.12, D - 0.03, 0, th - 0.085, -0.01, cab, 0.003); fronts(g, -W / 2 + 0.02, W / 2 - 0.02, th - 0.143, th - 0.028, D / 2 - 0.026, 2, 1, cab); legs(g, W - 0.02, D - 0.02, th - 0.14, woodLeg, { r: 0.017, inset: 0.04 });
      const r = Math.min(W * 0.32, (H - th) / 2); const mr = cyl(g, r, r, 0.014, 0, th + r + 0.01, -D / 2 + 0.03, M('#c9a45a', 'metal'), 56); mr.rotation.x = Math.PI / 2; const mi = cyl(g, r - 0.012, r - 0.012, 0.004, 0, th + r + 0.01, -D / 2 + 0.039, mirrorMat(), 56); mi.rotation.x = Math.PI / 2;
      lathe(g, [[0, 0], [0.022, 0], [0.024, 0.05], [0.01, 0.06], [0.01, 0.085], [0, 0.085]], W * 0.32, th, 0, M('#c98a8a', 'ceramic'), 18); lathe(g, [[0, 0], [0.04, 0], [0.042, 0.03], [0, 0.034]], W * 0.4, th, 0.06, M('#e8e2d8', 'ceramic'), 20);
      break;
    }
    case 'sideboard': {
      const cab = cabinet(col), y0 = 0.12, hb = H * 0.42;
      legs(g, W - 0.04, D - 0.04, y0, woodLeg, { r: 0.016, inset: 0.05 }); rb(g, W, hb - y0, D - 0.02, 0, y0 + (hb - y0) / 2, -0.01, cab, 0.004); fronts(g, -W / 2 + 0.01, W / 2 - 0.01, y0 + 0.01, hb - 0.01, D / 2 - 0.02, 2, 1, cab, { handle: 'side' });
      const hu = H - hb, d2 = D - 0.03; openBox(g, W, hu, d2, hb, cab, 3, M(shade(col, 0.9), 'plain')); for (let i = 0; i < 3; i++) dishes(g, -W / 2 + 0.05, W / 2 - 0.05, hb + (hu / 3) * i + (i ? 0.008 : 0.018), 0, hu / 3 - 0.04, R);
      for (const s of [-1, 1]) { const cw = W / 2, x = s * cw / 2, z = d2 / 2 + 0.008; for (const q of [-1, 1]) { rb(g, 0.04, hu - 0.004, 0.018, x + q * (cw / 2 - 0.022), hb + hu / 2, z, cab, 0.002); rb(g, cw - 0.084, 0.04, 0.018, x, hb + hu / 2 + q * (hu / 2 - 0.022), z, cab, 0.002); } rb(g, cw - 0.08, hu - 0.08, 0.004, x, hb + hu / 2, z, glassMat(), 0).castShadow = false; }
      break;
    }
    case 'office_shelf': {
      const cab = cabinet(col), n = Math.max(3, Math.round(H / 0.37)), low = (H / n) * 2;
      openBox(g, W, H, D, 0, cab, n); fronts(g, -W / 2 + 0.004, W / 2 - 0.004, 0.004, low, D / 2 - 0.004, W > 0.6 ? 2 : 1, 1, cab, { handle: 'side' });
      const bc = ['#30363d', '#2f5d8c', '#8c3b2f', '#4f7a46']; for (let i = 2; i < n; i++) { let x = -W / 2 + 0.03; const e = W / 2 - 0.05 - R() * W * 0.35; const c = M(bc[Math.floor(R() * 4)], 'plain'); while (x < e - 0.07) { rb(g, 0.068, Math.min(0.3, H / n - 0.04), 0.27, x + 0.034, (H / n) * i + 0.01 + Math.min(0.3, H / n - 0.04) / 2, 0, c, 0.003); rb(g, 0.045, 0.09, 0.002, x + 0.034, (H / n) * i + 0.2, 0.136, M('#f4f1ea', 'plain'), 0); x += 0.071; } }
      break;
    }
    case 'hall_rack': {
      const wd = M(col, 'wood'), pk = M('#ece7de', 'fabric');
      rb(g, W, H - 0.45, 0.02, 0, 0.45 + (H - 0.45) / 2, -D / 2 + 0.01, wd, 0.003); for (let i = 1; i < Math.round(W / 0.1); i++) rb(g, 0.006, H - 0.47, 0.003, -W / 2 + 0.1 * i, 0.45 + (H - 0.45) / 2, -D / 2 + 0.021, M(shade(col, 0.55), 'plain'), 0);
      openBox(g, W, 0.4, D, 0, wd, 2); P(g, 'seat', W, 0.08, D, 0, 0.44, 0, pk); rb(g, W, 0.025, D * 0.75, 0, H - 0.0125, -D * 0.125, wd, 0.004);
      const n = Math.max(3, Math.round(W / 0.2)); for (let i = 0; i < n; i++) { const x = -W / 2 + (W / n) * (i + 0.5), k = cyl(g, 0.012, 0.009, 0.06, x, H - 0.28, -D / 2 + 0.05, black, 12); k.rotation.x = Math.PI / 2; }
      const coat = M('#5d6a72', 'fabric', { side: THREE.DoubleSide }); drape(g, 0.34, 0.85, 0.12, -W * 0.26, H - 0.7, -D / 2 + 0.1, coat);
      for (const x of [-0.24, 0.02]) for (const d of [0, 0.1]) rb(g, 0.085, 0.075, D * 0.7, x * W + d, 0.056, 0.01, M(x < 0 ? '#2b2b2b' : '#e9e4dc', 'plain'), 0.03, 4);
      break;
    }
    case 'shoe_cab': {
      const cab = cabinet(col), n = Math.max(2, Math.round(H / 0.36));
      rb(g, W, H - 0.04, D - 0.02, 0, 0.04 + (H - 0.04) / 2, -0.01, cab, 0.004); rb(g, W - 0.04, 0.04, D - 0.05, 0, 0.02, -0.02, M('#2f2f2f', 'plain'), 0.002); fronts(g, -W / 2 + 0.004, W / 2 - 0.004, 0.044, H - 0.02, D / 2 - 0.02, 1, n, cab);
      lathe(g, [[0, 0], [0.05, 0], [0.085, 0.035], [0.08, 0.035], [0.045, 0.006], [0, 0.006]], -W * 0.2, H, 0, M('#8fa39a', 'ceramic'), 28);
      break;
    }
    case 'mirror': {
      const p = new THREE.Group(); const fr = M(col, isLight(col) ? 'lacquer' : 'wood');
      rb(p, W, H, 0.03, 0, H / 2, 0, fr, 0.008); rb(p, W - 0.06, H - 0.06, 0.004, 0, H / 2, 0.015, mirrorMat(), 0); p.rotation.x = -Math.asin(Math.min(0.35, (D - 0.05) / H)); p.position.z = D / 2 - 0.03; g.add(p);
      break;
    }
    case 'floor_lamp': {
      const rr = Math.min(W, D);
      lathe(g, [[0, 0], [rr * 0.42, 0], [rr * 0.44, 0.012], [rr * 0.38, 0.028], [0, 0.03]], 0, 0, 0, black);
      cyl(g, 0.011, 0.013, H - 0.3, 0, (H - 0.3) / 2 + 0.02, 0, black, 10);
      const shadeM = new THREE.MeshStandardMaterial({ color: col, map: fabricTex(), roughness: 0.9, emissive: '#ffd9a0', emissiveIntensity: 0.25, side: THREE.DoubleSide });
      shadeM.userData.own = true;
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(rr * 0.32, rr * 0.45, 0.32, 32, 1, true), shadeM);
      sh.position.set(0, H - 0.16, 0); sh.castShadow = true; g.add(sh);
      g.userData.lamp = { y: H - 0.2 };
      break;
    }
    case 'pouf': {
      const m = lathe(g, roundProfile(W / 2, H, Math.min(0.06, H * 0.3)), 0, 0, 0, M(col, 'fabric'));
      m.scale.z = D / W;
      break;
    }
    case 'washer': { washerBody(g, W, H, D, 0, col, chrome); break; }
    case 'shower': {
      rb(g, W, 0.05, D, 0, 0.025, 0, M(col, 'ceramic'), 0.012);
      cyl(g, 0.035, 0.035, 0.004, 0, 0.051, 0, chrome, 16);
      const glassM = new THREE.MeshPhysicalMaterial({ color: '#d6ecf5', transparent: true, opacity: 0.2, roughness: 0.03, metalness: 0.1, depthWrite: false });
      glassM.userData.own = true;
      for (const [w, d, x, z] of [[W, 0.008, 0, D / 2 - 0.004], [0.008, D, W / 2 - 0.004, 0]]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, H - 0.05, d), glassM);
        m.position.set(x, 0.05 + (H - 0.05) / 2, z); g.add(m);
      }
      for (const [x, z] of [[W / 2 - 0.006, D / 2 - 0.006], [-W / 2 + 0.006, D / 2 - 0.006], [W / 2 - 0.006, -D / 2 + 0.006]]) rb(g, 0.016, H - 0.05, 0.016, x, 0.05 + (H - 0.05) / 2, z, chrome, 0.004);
      rb(g, W, 0.016, 0.016, 0, H - 0.008, D / 2 - 0.006, chrome, 0.004);
      cyl(g, 0.012, 0.012, H - 0.4, -W / 2 + 0.12, 0.25 + (H - 0.4) / 2, -D / 2 + 0.03, chrome, 12);
      const hd = cyl(g, 0.11, 0.11, 0.012, -W / 2 + 0.2, H - 0.12, -D / 2 + 0.2, chrome, 32);
      rb(g, 0.02, 0.02, 0.18, -W / 2 + 0.12, H - 0.11, -D / 2 + 0.11, chrome, 0.008).rotation.y = Math.PI / 4;
      hd.rotation.set(0.05, 0, 0);
      break;
    }
    default:
      rb(g, W, H, D, 0, H / 2, 0, cabinet(col), 0.01);
  }
  return mergeMeshes(g);
}

/**
 * Scala wszystkie bryły grupy w jedną bryłę na materiał (i rzucanie cienia). Mebel z 40 części rysuje się
 * wtedy 3–5 poleceniami zamiast 40 (plus tyle samo w przebiegu cieni) – wygląd bez zmian, 3D dużo płynniejsze.
 */
export function mergeMeshes(g) {
  g.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
  const buckets = new Map();
  const rel = new THREE.Matrix4();
  const put = (o, material, geo) => {
    const key = `${material.uuid}|${o.castShadow ? 1 : 0}`;
    if (!buckets.has(key)) buckets.set(key, { m: material, cast: o.castShadow, geos: [] });
    for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    if (!geo.attributes.normal) geo.computeVertexNormals();
    geo.morphAttributes = {};
    geo.clearGroups();
    geo.applyMatrix4(rel.multiplyMatrices(inv, o.matrixWorld));
    buckets.get(key).geos.push(geo);
  };
  g.traverse((o) => {
    if (!o.isMesh) return;
    if (Array.isArray(o.material)) {
      // bryła z kilkoma materiałami (np. ściana z ciemnym wierzchem) – każda grupa ścian osobno
      const src = o.geometry;
      if (!src.index || !src.groups.length) return;
      for (const gr of src.groups) {
        const m = o.material[gr.materialIndex];
        if (!m) continue;
        const sub = src.clone();
        sub.setIndex(Array.from(src.index.array.slice(gr.start, gr.start + gr.count)));
        put(o, m, sub);
      }
    } else put(o, o.material, o.geometry.clone());
    o.geometry.dispose();
  });
  const out = new THREE.Group();
  out.userData = g.userData;
  for (const { m, cast, geos } of buckets.values()) {
    const allIdx = geos.every((q) => q.index);
    const list = allIdx ? geos : geos.map((q) => (q.index ? q.toNonIndexed() : q));
    const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
    if (!merged) { for (const q of list) { const mesh = new THREE.Mesh(q, m); mesh.castShadow = cast; mesh.receiveShadow = true; out.add(mesh); } continue; }
    if (list !== geos || list.length > 1) for (const q of list) if (q !== merged) q.dispose();
    const mesh = new THREE.Mesh(merged, m);
    mesh.castShadow = cast; mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

let shadowTex = null;
/** Miękki cień kontaktowy pod meblem (działa także bez cieni w ustawieniach). */
export function contactShadow(f) {
  if (!shadowTex) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const im = g.createImageData(128, 128), e = (v) => { const q = Math.min(1, Math.min(v, 1 - v) / 0.24); return q * q * (3 - 2 * q); };
    for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) im.data[(y * 128 + x) * 4 + 3] = 140 * e((x + 0.5) / 128) * e((y + 0.5) / 128);
    g.putImageData(im, 0, 0);
    shadowTex = new THREE.CanvasTexture(c);
    shadowTex.userData.shared = true;
  }
  const k = f.type === 'rug' || f.type === 'curtains' || furnElev(f) > 5 ? 0 : ['plant', 'ficus', 'floor_lamp', 'chair', 'chair_uph', 'bar_stool', 'table_round', 'table', 'bench'].includes(f.type) ? 0.45 : 0.8;
  if (!k) return null;
  const m = new THREE.Mesh(new THREE.PlaneGeometry((f.w + 24) / 100, (f.d + 24) / 100),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: k, depthWrite: false }));
  m.material.userData.own = true;
  m.rotation.x = -Math.PI / 2; m.position.y = 0.0025; m.renderOrder = 1;
  return m;
}

// ---------- dla drzwi w view3d ----------
/** Materiały skrzydła i ościeżnicy: okleina drewnopodobna (słój pionowo) albo lakier; fuga; szyba satynowa. */
export function doorMaterials(color, wood = false) {
  return {
    leaf: wood || !isLight(color) ? M(color, 'woodv') : M(color, 'lacquer', { roughness: 0.42 }),
    groove: M(shade(color, 0.7), 'plain'),
    glass: M('#eef4f6', 'glass', { opacity: 0.55, roughness: 0.35 }),
  };
}
export const handleMat = (k) => (k === 'black' ? M('#1d1d1d', 'metal', { roughness: 0.45 }) : k === 'gold' ? M('#c9a45a', 'chrome', { roughness: 0.2 }) : M('#dcdee0', 'chrome'));
export { projUV };
