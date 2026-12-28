// Wyciąga modele mebli z aplikacji (src/furniture3d.js) do plików dla Blendera – miniatury i rendery na stronę.
// node tools/blender/export.mjs <katalog>  → katalog/catalog.json|bin (każdy mebel z listy) i katalog/flat.json|bin (przykładowe mieszkanie)
import * as esbuild from 'esbuild';
import { writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const out = resolve(process.argv[2]); mkdirSync(out, { recursive: true });
const main = readFileSync('src/main.js', 'utf8').replace(/\r/g, '');
const demo = main.slice(main.indexOf('function demoProject()'), main.indexOf('\n}\n', main.indexOf('function demoProject()')) + 3);
const entry = `
import * as THREE from 'three';
import { buildFurniture } from './src/furniture3d.js';
import { FURNITURE, furnElev, decorById, productById } from './src/catalog.js';
import { computeLayout } from './src/layout.js';
import { newProject, newRoom } from './src/store.js';
import { newOpening } from './src/roomops.js';
import { uid } from './src/geom.js';
import { autoArrange } from './src/apartment.js';
import { ymd } from './src/schedule.js';
import { t } from './src/i18n.js';
${demo}
export { buildFurniture, FURNITURE, furnElev, decorById, productById, computeLayout, demoProject, THREE };`;
const tmp = join(out, '_bundle.mjs');
await esbuild.build({ stdin: { contents: entry, resolveDir: process.cwd() }, bundle: true, format: 'esm', platform: 'node', outfile: tmp, loader: { '.webp': 'dataurl', '.bin': 'binary' }, logLevel: 'error' });
// namiastki przeglądarki – potrzebne są tylko kształty i kolory
const ctx = new Proxy({}, { get: (_, k) => (k === 'createImageData' || k === 'getImageData' ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w || a) * (h || b) * 4) }) : k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
const el = () => new Proxy({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, getContext: () => ctx, append() {}, setAttribute() {}, addEventListener() {}, width: 1, height: 1 }, { get: (o, k) => (k in o ? o[k] : undefined), set: (o, k, v) => { o[k] = v; return true; } });
const store = {};
Object.assign(globalThis, { document: { createElement: el, createElementNS: el, documentElement: el(), body: el(), addEventListener() {}, querySelector: () => null }, window: globalThis, localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem() {} }, location: { hash: '', search: '', pathname: '/', href: 'http://localhost/', origin: 'http://localhost', hostname: 'localhost' }, addEventListener: globalThis.addEventListener || (() => {}), matchMedia: () => ({ matches: false, addEventListener() {} }) });
const A = await import(pathToFileURL(tmp).href);
const col = (c) => [c.r, c.g, c.b].map((x) => +x.toFixed(4)); // liniowe RGB
function writer(name) {
  const bufs = []; let off = 0; const put = (a) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); bufs.push(b); const o = off; off += b.length; return o; };
  const mesh = (m) => {
    const g = m.geometry, mt = m.material, idx = g.index ? new Uint32Array(g.index.array) : Uint32Array.from({ length: g.attributes.position.count }, (_, i) => i);
    return { p: [put(new Float32Array(g.attributes.position.array)), g.attributes.position.count], n: put(new Float32Array(g.attributes.normal.array)), i: [put(idx), idx.length], u: put(new Float32Array(g.attributes.uv.array)),
      m: { c: col(mt.color), r: mt.roughness, k: mt.metalness, a: mt.transparent ? mt.opacity : 1, e: mt.emissive ? col(mt.emissive) : [0, 0, 0], ei: mt.emissive && mt.emissive.getHex() ? mt.emissiveIntensity : 0, cc: mt.clearcoat || 0,
        t: mt.userData.uvs === 5 ? 'fabric' : mt.userData.uvs ? 'wood' : mt.map ? 'rug' : '' } };
  };
  return { mesh, end: (json) => { writeFileSync(join(out, name + '.json'), JSON.stringify(json)); writeFileSync(join(out, name + '.bin'), Buffer.concat(bufs)); console.log(name, (off / 1e6).toFixed(1), 'MB'); } };
}
const meshes = (w, f) => { const l = []; A.buildFurniture(f).traverse((o) => { if (o.isMesh) l.push(w.mesh(o)); }); return l; };
{
  const w = writer('catalog');
  const list = A.FURNITURE.map((d) => { const ms = meshes(w, { ...d, id: 'k-' + d.type, x: 0, y: 0, rot: 0 }); return { type: d.type, w: d.w, d: d.d, h: d.h, elev: d.elev || 0, tris: ms.reduce((s, m) => s + m.i[1] / 3, 0), meshes: ms }; });
  w.end(list);
  console.log('mebli', list.length, 'najcięższe:', [...list].sort((a, b) => b.tris - a.tris).slice(0, 6).map((l) => `${l.type} ${l.tris}`).join(', '));
}
{
  const w = writer('flat'), p = A.demoProject();
  w.end(p.rooms.map((r) => { const lay = A.computeLayout(r, A.productById(r.floor.productId), r.floor); const dec = A.decorById(r.floor.decorId);
    return { name: r.name, pts: r.pts, pos: r.pos || null, height: r.height, openings: r.openings, base: dec.base, grain: dec.grain, L: lay.L, W: lay.W,
      pieces: lay.pieces.map((q) => ({ poly: q.poly.map((v) => [v.x, v.y]), o: [q.o.x, q.o.y], ax: [q.ax.x, q.ax.y], pe: [q.pe.x, q.pe.y], off: q.texOff || 0 })),
      furniture: r.furniture.map((f) => ({ type: f.type, x: f.x, y: f.y, rot: f.rot || 0, elev: A.furnElev(f), meshes: meshes(w, f) })) }; }));
}
// ten sam salon z różnymi podłogami – rendery na stronę (render.py)
{
  const w = writer('hero'), r = A.demoProject().rooms[0];
  const V = [['egger_classic8', 'egger_epl035', 'practical'], ['barlinek_jodla', 'dab_naturalny', 'herringbone'], ['qs_impressive', 'qs_im1854', 'third'], ['barlinek_jodla', 'orzech', 'herringbone']];
  w.end({ pts: r.pts, height: r.height, openings: r.openings, furniture: r.furniture.map((f) => ({ type: f.type, x: f.x, y: f.y, rot: f.rot || 0, elev: A.furnElev(f), meshes: meshes(w, f) })),
    floors: V.map(([p, d, pattern]) => { const prod = A.productById(p), fl = { ...r.floor, productId: p, decorId: d, pattern }; const lay = A.computeLayout({ ...r, floor: fl }, prod, fl), dec = A.decorById(d);
      return { decor: d, name: dec.name, base: dec.base, grain: dec.grain, L: lay.L, W: lay.W, pieces: lay.pieces.map((q) => ({ poly: q.poly.map((v) => [v.x, v.y]), o: [q.o.x, q.o.y], ax: [q.ax.x, q.ax.y], pe: [q.pe.x, q.pe.y], off: q.texOff || 0, row: q.row || 0 })) }; }) });
}
rmSync(tmp);
process.exit(0); // zegary z kodu aplikacji trzymałyby proces
