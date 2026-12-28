// Faktury i bryły zrobione w Blenderze (skrypty: tools/blender). Pliki są wbudowane w app.js (build.mjs: loader).
import woodUrl from './assets/wood.webp';
import veneerUrl from './assets/veneer.webp';
import viewUrl from './assets/view.webp';
import partsBin from './assets/parts.bin';
import partsMeta from './assets/parts.json';
import thumbsUrl from './assets/thumbs.webp';
import thumbsList from './assets/thumbs.json';

/** Obrazy po wczytaniu (null = jeszcze nie ma albo przeglądarka nie umie – wtedy działają stare faktury rysowane w kodzie). */
export const img = { wood: null, veneer: null, view: null };
const load = (key, url) => new Promise((res) => {
  const i = new Image();
  i.onload = () => { img[key] = i; res(); };
  i.onerror = () => res();
  i.src = url;
});
/** Gotowe, gdy faktury są w pamięci (zwykle kilkadziesiąt ms); najwyżej 2 s – start aplikacji nigdy na tym nie stanie. */
export const assetsReady = typeof Image === 'undefined' ? Promise.resolve()
  : Promise.race([Promise.all([load('wood', woodUrl), load('veneer', veneerUrl), load('view', viewUrl)]), new Promise((r) => setTimeout(r, 2000))]);

/** Miniatura mebla (render z Blendera) jako tło elementu; pole siatki 10 kolumn, proporcje 4:3. null = typ bez miniatury. */
let thumbCss = false;
export function thumbStyle(type) {
  const i = thumbsList.indexOf(type), rows = Math.ceil(thumbsList.length / 10);
  if (i < 0) return null;
  if (!thumbCss) { // jeden wpis w arkuszu zamiast 220 kB adresu data: przy każdym z 70 przycisków
    thumbCss = true;
    const st = document.createElement('style'); st.textContent = `.furn-th{background-image:url(${thumbsUrl});background-size:1000% ${rows * 100}%}`; document.head.append(st);
  }
  return { backgroundPosition: `${((i % 10) / 9) * 100}% ${(Math.floor(i / 10) / (rows - 1)) * 100}%` };
}

const cache = {};
/** Część mebla: {pos: Float32Array (sześcian −0,5..0,5), idx, size: [w, h, d] w metrach}. */
export function part(name) {
  if (cache[name]) return cache[name];
  const [po, nv, io, ni, ...size] = partsMeta[name];
  const dv = new DataView(partsBin.buffer, partsBin.byteOffset, partsBin.byteLength);
  const pos = new Float32Array(nv * 3), idx = new Uint16Array(ni);
  for (let i = 0; i < nv * 3; i++) pos[i] = dv.getInt16(po + i * 2, true) / 65534;
  for (let i = 0; i < ni; i++) idx[i] = dv.getUint16(io + i * 2, true);
  return (cache[name] = { pos, idx, size });
}
