// Modele mebli 3D (jednostki: metry). Przód mebla = +Z, tył = −Z.
// Zaokrąglone krawędzie (RoundedBox), poduchy, faktury drewna i tkaniny (proceduralne, w pamięci podręcznej),
// fronty z fugami, uchwyty, nogi zwężane – żeby mieszkanie w 3D wyglądało jak mieszkanie, a nie jak klocki.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { furnitureDef } from './catalog.js';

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
const woodTex = () => canvasTex('wood', 512, (g, S) => {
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
  const geo = rr > 0.0015 ? new RoundedBoxGeometry(w, h, d, seg, rr) : new THREE.BoxGeometry(w, h, d);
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
/** Poduszka (miękka bryła). */
const cushion = (g, w, h, d, x, y, z, m) => rb(g, w, h, d, x, y, z, m, Math.min(0.07, Math.min(w, h, d) * 0.42), 5);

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
      const fab = M(col, 'fabric'), fabD = M(shade(col, 0.82), 'fabric');
      const legH = 0.1, baseH = 0.2, armH = 0.62, armW = Math.min(0.2, W * 0.14), backD = Math.min(0.22, D * 0.26);
      legs(g, W - 0.1, D - 0.1, legH, woodLeg, { r: 0.022, inset: 0.04 });
      rb(g, W, baseH, D, 0, legH + baseH / 2, 0, fabD, 0.03);
      rb(g, W, H - legH, backD, 0, legH + (H - legH) / 2, -D / 2 + backD / 2, fabD, 0.05, 4);
      for (const s of [-1, 1]) cushion(g, armW, armH - legH, D, s * (W / 2 - armW / 2), legH + (armH - legH) / 2, 0, fab);
      const n = f.type === 'sofa' ? Math.max(2, Math.round((W - 2 * armW) / 0.7)) : 1;
      const cw = (W - 2 * armW) / n, seatTop = legH + baseH;
      for (let i = 0; i < n; i++) {
        const cx = -W / 2 + armW + cw * (i + 0.5);
        cushion(g, cw - 0.012, 0.16, D - backD - 0.02, cx, seatTop + 0.08, backD / 2 + 0.01, fab);
        const bc = cushion(g, cw - 0.02, H - seatTop - 0.18, 0.2, cx, seatTop + 0.16 + (H - seatTop - 0.18) / 2, -D / 2 + backD + 0.09, fab);
        bc.rotation.x = -0.13;
      }
      if (f.type === 'sofa') {
        const acc = M(R() < 0.5 ? '#d8c7a6' : '#c96f4a', 'fabric');
        for (const s of [-1, 1]) { const p = cushion(g, 0.42, 0.42, 0.13, s * (W / 2 - armW - 0.26), seatTop + 0.36, -D / 2 + backD + 0.22, acc); p.rotation.set(-0.25, s * 0.25, s * 0.12); }
      }
      break;
    }
    case 'corner': {
      const fab = M(col, 'fabric'), fabD = M(shade(col, 0.82), 'fabric');
      const legH = 0.1, baseH = 0.2, seatD = Math.min(0.98, D * 0.58), backD = 0.2, seatTop = legH + baseH;
      legs(g, W - 0.1, D - 0.1, legH, black, { r: 0.016, inset: 0.05 });
      rb(g, W, baseH, seatD, 0, legH + baseH / 2, -D / 2 + seatD / 2, fabD, 0.03);
      rb(g, seatD, baseH, D - seatD + 0.02, -W / 2 + seatD / 2, legH + baseH / 2, seatD / 2, fabD, 0.03);
      rb(g, W, H - legH, backD, 0, legH + (H - legH) / 2, -D / 2 + backD / 2, fabD, 0.05, 4);
      rb(g, backD, H - legH, D - backD, -W / 2 + backD / 2, legH + (H - legH) / 2, backD / 2, fabD, 0.05, 4);
      cushion(g, 0.2, 0.62 - legH, seatD, W / 2 - 0.1, legH + (0.62 - legH) / 2, -D / 2 + seatD / 2, fab);
      // siedziska
      const runW = W - backD - 0.2, n = Math.max(2, Math.round(runW / 0.75));
      for (let i = 0; i < n; i++) cushion(g, runW / n - 0.012, 0.16, seatD - backD - 0.02, -W / 2 + backD + (runW / n) * (i + 0.5), seatTop + 0.08, -D / 2 + backD + (seatD - backD) / 2, fab);
      const legLen = D - seatD;
      cushion(g, seatD - backD - 0.02, 0.16, legLen - 0.02, -W / 2 + backD + (seatD - backD) / 2, seatTop + 0.08, -D / 2 + seatD + legLen / 2, fab);
      // oparcia
      for (let i = 0; i < n; i++) { const c = cushion(g, runW / n - 0.02, H - seatTop - 0.18, 0.2, -W / 2 + backD + (runW / n) * (i + 0.5), seatTop + 0.16 + (H - seatTop - 0.18) / 2, -D / 2 + backD + 0.09, fab); c.rotation.x = -0.13; }
      const sc = cushion(g, 0.2, H - seatTop - 0.18, D - seatD - 0.05, -W / 2 + backD + 0.09, seatTop + 0.16 + (H - seatTop - 0.18) / 2, seatD / 2 + 0.05, fab); sc.rotation.z = 0.13;
      const acc = M('#d8c7a6', 'fabric');
      const p = cushion(g, 0.42, 0.42, 0.13, -W / 2 + backD + 0.32, seatTop + 0.36, -D / 2 + backD + 0.2, acc); p.rotation.set(-0.25, 0.6, 0.1);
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
    case 'chair': {
      const seat = 0.46, wd = M(R() < 0.5 ? '#9c7451' : '#6f5136', 'wood');
      const shell = isLight(col) ? M(col, 'lacquer') : M(col, 'fabric');
      legs(g, W - 0.04, D - 0.04, seat - 0.03, wd, { r: 0.017, inset: 0.035, taper: 0.7 });
      cushion(g, W, 0.05, D - 0.02, 0, seat - 0.005, 0.01, shell);
      for (const s of [-1, 1]) rb(g, 0.025, H - seat, 0.025, s * (W / 2 - 0.04), seat + (H - seat) / 2, -D / 2 + 0.03, wd, 0.004).rotation.x = -0.08;
      const bk = rb(g, W - 0.02, 0.22, 0.035, 0, H - 0.13, -D / 2 + 0.01, shell, 0.012, 4); bk.rotation.x = -0.1;
      break;
    }
    case 'office_chair': {
      const fab = M(col, 'fabric');
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const arm = rb(g, 0.3, 0.03, 0.045, Math.cos(a) * 0.15, 0.075, Math.sin(a) * 0.15, black, 0.01); arm.rotation.y = -a;
        const wheel = add(g, new THREE.SphereGeometry(0.03, 12, 8), black, Math.cos(a) * 0.29, 0.03, Math.sin(a) * 0.29);
        wheel.scale.set(1, 1, 0.7); wheel.rotation.y = -a;
      }
      cyl(g, 0.025, 0.03, 0.34, 0, 0.26, 0, chrome, 16);
      rb(g, 0.3, 0.04, 0.3, 0, 0.44, 0, black, 0.01);
      cushion(g, W * 0.82, 0.09, D * 0.78, 0, 0.5, 0.03, fab);
      const bk = cushion(g, W * 0.76, H - 0.62, 0.08, 0, 0.6 + (H - 0.62) / 2, -D / 2 + 0.08, fab); bk.rotation.x = -0.12;
      rb(g, 0.05, 0.3, 0.03, 0, 0.58, -D / 2 + 0.06, black, 0.01);
      for (const s of [-1, 1]) { rb(g, 0.025, 0.2, 0.025, s * W * 0.43, 0.62, 0.02, black, 0.008); rb(g, 0.06, 0.025, 0.24, s * W * 0.43, 0.73, 0.04, black, 0.01); }
      break;
    }
    case 'bed': case 'bed_single': {
      const fab = M(col, 'fabric'), frameH = 0.3, legH = 0.06;
      legs(g, W - 0.08, D - 0.08, legH, woodLeg, { r: 0.022, inset: 0.05 });
      rb(g, W, frameH - legH, D, 0, legH + (frameH - legH) / 2, 0, fab, 0.03);
      // zagłówek pikowany w pasy
      const hbT = 0.1, nP = Math.max(3, Math.round(W / 0.3)), pw = W / nP;
      rb(g, W, H - frameH + 0.1, hbT * 0.6, 0, frameH - 0.05 + (H - frameH + 0.1) / 2, -D / 2 + hbT * 0.3, M(shade(col, 0.85), 'fabric'), 0.02);
      for (let i = 0; i < nP; i++) cushion(g, pw - 0.008, H - 0.05, hbT * 0.6, -W / 2 + pw * (i + 0.5), (H - 0.05) / 2 + 0.05, -D / 2 + hbT * 0.6, fab);
      const mattT = 0.22, mTop = frameH + mattT;
      rb(g, W - 0.06, mattT, D - hbT - 0.04, 0, frameH + mattT / 2, hbT / 2, M('#f4f2ee', 'fabric'), 0.05, 4);
      // kołdra i narzuta
      const duvD = (D - hbT) * 0.66;
      cushion(g, W - 0.02, 0.07, duvD, 0, mTop + 0.01, D / 2 - duvD / 2 - 0.01, M('#ece8e1', 'fabric'));
      rb(g, W + 0.02, 0.03, 0.42, 0, mTop + 0.05, D / 2 - 0.36, M(R() < 0.5 ? '#8a9a8c' : '#b9876a', 'fabric'), 0.012, 3);
      const pwid = f.type === 'bed' ? (W - 0.22) / 2 : W - 0.25;
      const pz = -D / 2 + hbT + 0.25;
      const pillows = f.type === 'bed' ? [-1, 1] : [0];
      for (const s of pillows) { const p = cushion(g, pwid, 0.13, 0.4, s * (pwid / 2 + 0.03), mTop + 0.07, pz, M('#fbfaf8', 'fabric')); p.rotation.x = -0.35; }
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
        lathe(g, [[0.06, 0], [0.11, 0.14], [0.001, 0.14]], -W * 0.15, H + 0.25, -0.02, M('#f2eadb', 'fabric', { emissive: '#ffd9a0', emissiveIntensity: 0.15, side: THREE.DoubleSide }), 24);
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
          const b = rb(g, bw, bh, D * (0.62 + R() * 0.2), x + bw / 2, yb + bh / 2, 0.01, M(colors[Math.floor(R() * colors.length)], 'plain', { roughness: 0.6 }), 0.002);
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
    case 'plant': {
      const r = Math.min(W, D) / 2, potH = Math.min(0.42, Math.max(0.2, H * 0.3));
      lathe(g, [[0, 0], [r * 0.5, 0], [r * 0.56, 0.015], [r * 0.7, potH * 0.97], [r * 0.73, potH], [r * 0.67, potH], [r * 0.66, potH * 0.92], [0, potH * 0.92]], 0, 0, 0, M(R() < 0.5 ? '#ddd6cb' : '#4a4f55', 'ceramic'));
      cyl(g, r * 0.65, r * 0.65, 0.01, 0, potH * 0.9, 0, M('#3b2a1e', 'plain', { roughness: 1 }), 20);
      const leaf = [M(col, 'leaf'), M(shade(col, 0.78), 'leaf'), M(shade(col, 1.15), 'leaf')];
      const stems = 3 + Math.floor(R() * 3);
      for (let s = 0; s < stems; s++) {
        const a = R() * Math.PI * 2, top = potH + (H - potH) * (0.55 + R() * 0.35);
        const st = cyl(g, 0.007, 0.01, top - potH, Math.cos(a) * r * 0.12, potH + (top - potH) / 2, Math.sin(a) * r * 0.12, M('#5d6b3a', 'plain'), 6);
        st.rotation.set(Math.sin(a) * 0.12, 0, -Math.cos(a) * 0.12);
      }
      const N = 16 + Math.round(H * 10);
      for (let i = 0; i < N; i++) {
        const t = i / N, ang = i * 2.39996 + R() * 0.3;
        const len = (0.16 + R() * 0.14) * Math.min(1.5, Math.max(0.7, H / 1.1)) * (1.15 - t * 0.4);
        const piv = new THREE.Group();
        const rad = r * 0.14 * (0.4 + t);
        piv.position.set(Math.cos(ang) * rad, potH + (H - potH - len * 0.35) * (0.15 + 0.85 * Math.pow(t, 0.85)), Math.sin(ang) * rad);
        piv.rotation.y = Math.PI / 2 - ang;
        const tilt = new THREE.Group(); tilt.rotation.x = -(0.25 + (1 - t) * 0.65 * R() + 0.2);
        const geo = new THREE.SphereGeometry(1, 14, 8);
        const lf = new THREE.Mesh(geo, leaf[i % 3]);
        lf.scale.set(len * 0.2, 0.006, len / 2); lf.position.z = len / 2; lf.rotation.z = (R() - 0.5) * 0.6;
        lf.castShadow = true; lf.receiveShadow = true;
        tilt.add(lf); piv.add(tilt); g.add(piv);
      }
      break;
    }
    case 'kitchen': case 'island': {
      const plinth = 0.1, top = 0.035, cab = cabinet(col);
      rb(g, W - 0.03, plinth, D - 0.08, 0, plinth / 2, -0.04, M('#2f2f2f', 'plain'), 0.002);
      rb(g, W, H - plinth - top, D - 0.04, 0, plinth + (H - plinth - top) / 2, -0.02, cab, 0.004);
      const isl = f.type === 'island';
      const topM = isl ? M('#d7d2c9', 'ceramic', { clearcoat: 0.3, roughness: 0.3 }) : M('#a5815c', 'wood');
      rb(g, W + (isl ? 0.1 : 0.01), top, D + (isl ? 0.1 : 0.02), 0, H - top / 2, 0, topM, 0.004);
      const n = Math.max(1, Math.round(W / 0.6));
      fronts(g, -W / 2 + 0.005, W / 2 - 0.005, plinth + 0.004, H - top - 0.004, D / 2 - 0.04, n, 1, cab);
      if (!isl && W > 1.2) {
        // zlew i bateria
        const sx = W / 2 - 0.45;
        rb(g, 0.5, 0.004, 0.42, sx, H + 0.001, 0.02, steel, 0.02);
        rb(g, 0.42, 0.003, 0.34, sx, H + 0.003, 0.03, M('#8d9195', 'metal', { roughness: 0.25 }), 0.03);
        cyl(g, 0.016, 0.02, 0.28, sx, H + 0.14, -0.2, chrome, 16);
        const sp = add(g, new THREE.TorusGeometry(0.08, 0.011, 10, 20, Math.PI), chrome, sx, H + 0.28, -0.12); sp.rotation.y = Math.PI / 2;
      }
      if (W >= 1.8 || isl) {
        // płyta indukcyjna
        const hx = isl ? 0 : -W / 2 + 0.45;
        rb(g, 0.58, 0.006, 0.5, hx, H + 0.003, 0, M('#0d0d0d', 'lacquer', { roughness: 0.12 }), 0.004);
        for (const [dx, dz, rr] of [[-0.14, -0.11, 0.09], [0.14, -0.11, 0.07], [-0.14, 0.12, 0.07], [0.14, 0.12, 0.09]]) {
          const ring = add(g, new THREE.TorusGeometry(rr, 0.002, 4, 32), M('#5a5a5a', 'plain'), hx + dx, H + 0.007, dz, false); ring.rotation.x = Math.PI / 2;
        }
      }
      break;
    }
    case 'fridge': {
      rb(g, W, H, D, 0, H / 2, 0, M(col, 'metal', { metalness: 0.45, roughness: 0.3 }), 0.02);
      rb(g, W - 0.01, 0.004, 0.006, 0, H * 0.62, D / 2 + 0.001, M('#6b6e72', 'plain'), 0);
      bar(g, 0.42, W / 2 - 0.05, H * 0.82, D / 2 + 0.02, true, chrome);
      bar(g, 0.32, W / 2 - 0.05, H * 0.47, D / 2 + 0.02, true, chrome);
      break;
    }
    case 'bathtub': {
      const t = 0.07, cer = M(col, 'ceramic');
      rb(g, W, H - 0.02, D, 0, (H - 0.02) / 2, 0, M(shade(col, 0.95), 'lacquer'), 0.01);
      for (const [w, d, x, z] of [[W, t, 0, -D / 2 + t / 2], [W, t, 0, D / 2 - t / 2], [t, D, -W / 2 + t / 2, 0], [t, D, W / 2 - t / 2, 0]]) rb(g, w, 0.05, d, x, H - 0.025, z, cer, 0.022);
      rb(g, W - 2 * t + 0.01, 0.01, D - 2 * t + 0.01, 0, H - 0.05, 0, cer, 0.004);
      rb(g, W - 2 * t - 0.02, 0.002, D - 2 * t - 0.02, 0, H * 0.72, 0, M('#a9d8ef', 'glass', { opacity: 0.4 }), 0);
      cyl(g, 0.018, 0.022, 0.16, -W / 2 + 0.035, H + 0.08, 0, chrome, 16);
      const sp = add(g, new THREE.TorusGeometry(0.05, 0.01, 8, 16, Math.PI), chrome, -W / 2 + 0.085, H + 0.16, 0); sp.rotation.set(0, 0, 0);
      break;
    }
    case 'vanity': {
      const cab = M(R() < 0.5 ? '#c9a27c' : '#e9e4dc', R() < 0.5 ? 'wood' : 'lacquer');
      rb(g, W, H - 0.2, D - 0.02, 0, 0.2 + (H - 0.2) / 2 - 0.025, -0.01, cab, 0.004);
      fronts(g, -W / 2 + 0.008, W / 2 - 0.008, 0.2, H - 0.05, D / 2 - 0.02, 1, 2, cab, { handle: 'none' });
      const cer = M(col, 'ceramic');
      rb(g, W, 0.05, D, 0, H - 0.025, 0, cer, 0.015);
      const bowl = lathe(g, [[0.001, 0.005], [W * 0.17, 0.005], [W * 0.26, 0.03], [W * 0.27, 0.031]], 0, H - 0.03, 0.02, M(shade(col, 0.9), 'ceramic'));
      bowl.scale.z = (D * 0.6) / (W * 0.54);
      cyl(g, 0.012, 0.012, 0.004, 0, H - 0.024, 0.02, chrome, 12);
      cyl(g, 0.016, 0.02, 0.18, 0, H + 0.09, -D / 2 + 0.06, chrome, 16);
      rb(g, 0.02, 0.02, 0.12, 0, H + 0.17, -D / 2 + 0.11, chrome, 0.008);
      rb(g, W * 0.92, 0.72, 0.025, 0, H + 0.62, -D / 2 + 0.013, M('#2b2b2b', 'metal'), 0.01);
      rb(g, W * 0.92 - 0.03, 0.69, 0.004, 0, H + 0.62, -D / 2 + 0.027, M('#dfe9ee', 'chrome', { roughness: 0.03 }), 0);
      break;
    }
    case 'wc': {
      const cer = M(col, 'ceramic');
      const bowlD = D * 0.66;
      const bowl = lathe(g, [[0.001, 0], [0.11, 0], [0.13, 0.08], [0.17, 0.3], [0.19, 0.38], [0.19, 0.39], [0.001, 0.39]], 0, 0, D / 2 - bowlD / 2, cer);
      bowl.scale.set((W / 2) / 0.19, 1, (bowlD / 2) / 0.19);
      const seat = cyl(g, 0.19, 0.19, 0.03, 0, 0.405, D / 2 - bowlD / 2, cer, 32); seat.scale.set((W / 2) / 0.19, 1, (bowlD / 2) / 0.19);
      rb(g, W * 1.08, 0.38, 0.17, 0, 0.6, -D / 2 + 0.085, cer, 0.03);
      rb(g, W * 0.4, 0.008, 0.09, 0, 0.794, -D / 2 + 0.085, chrome, 0.003);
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
    case 'washer': {
      rb(g, W, H, D, 0, H / 2, 0, M(col, 'lacquer', { roughness: 0.3 }), 0.02);
      const ring = add(g, new THREE.TorusGeometry(W * 0.27, 0.022, 12, 40), chrome, 0, H * 0.45, D / 2 + 0.01); ring.rotation.set(0, 0, 0);
      const glass = cyl(g, W * 0.25, W * 0.25, 0.02, 0, H * 0.45, D / 2 + 0.005, M('#1e2830', 'lacquer', { roughness: 0.08, metalness: 0.4 }), 32); glass.rotation.x = Math.PI / 2;
      rb(g, W - 0.04, 0.11, 0.006, 0, H - 0.075, D / 2 + 0.002, M(shade(col, 0.93), 'lacquer'), 0.004);
      const knob = cyl(g, 0.028, 0.028, 0.02, W * 0.3, H - 0.075, D / 2 + 0.01, chrome, 20); knob.rotation.x = Math.PI / 2;
      rb(g, 0.12, 0.05, 0.004, -W * 0.25, H - 0.075, D / 2 + 0.006, M('#1b1b1b', 'lacquer', { emissive: '#0a2233', emissiveIntensity: 0.5 }), 0.003);
      break;
    }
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
    const gr = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    shadowTex = new THREE.CanvasTexture(c);
    shadowTex.userData.shared = true;
  }
  const k = f.type === 'rug' ? 0 : f.type === 'plant' || f.type === 'floor_lamp' || f.type === 'chair' ? 0.5 : 0.8;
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
