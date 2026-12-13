// Wykończenie pomieszczenia: listwy przypodłogowe, kolory ścian, drzwi (producenci, modele, kolory).
// Nazwy modeli i kolorów wg stron producentów (stan: 12.2026); kolory hex są przybliżone – tylko do podglądu.
import { T, t } from './i18n.js';
import { DECORS, decorById } from './catalog.js';

// ---------------- LISTWY ----------------
const C = (n, c) => ({ n, c });
const ARB_SOLID = [C('Biały 01', '#f4f2ee'), C('Szary 02', '#b9bbbd'), C('Ciemnoszary 03', '#6e7073'), C('Antracyt 04', '#3c3e40')];
const ARB_WOOD = [
  ['Dąb Scandinavian 102', 'dab_jasny'], ['Dąb Vermont 107', 'dab_naturalny'], ['Dąb Bradford 112', 'dab_piaskowy'], ['Dąb Monument 158', 'dab_szary'],
  ['Dąb Newport 159', 'dab_naturalny'], ['Dąb Calvia 160', 'dab_miodowy'], ['Dąb Goldberg 161', 'dab_koniakowy'], ['Dąb Sherman 184', 'dab_szarobrazowy'],
  ['Dąb Avalon 187', 'dab_bielony'], ['Dąb Freemont 188', 'dab_rustykalny'], ['Dąb Kinesawa 191', 'dab_dymiony'], ['Kasztan Girona 25', 'dab_ciemny'],
].map(([n, d]) => ({ n, d }));
const WHITE = [C(T("Biała"), '#f4f2ee')];

/** id, marka, model, wysokość (mm), długość (cm), materiał, kolory [{n, c} | {n, d: wygląd z DECORS}] */
export const SKIRTINGS = [
  { id: 'floor', brand: '', model: T("Dopasowana do podłogi"), h: 60, len: 240, mat: T("MDF foliowana w dekorze podłogi"), colors: [{ n: T("Jak podłoga"), floor: true }] },
  { id: 'mdf80', brand: '', model: T("MDF biała 80 mm"), h: 80, len: 240, mat: T("MDF lakierowana / do malowania"), colors: WHITE },
  { id: 'mdf100', brand: '', model: T("MDF biała 100 mm"), h: 100, len: 240, mat: T("MDF lakierowana / do malowania"), colors: WHITE },
  { id: 'mdf120', brand: '', model: T("MDF biała 120 mm"), h: 120, len: 240, mat: T("MDF lakierowana / do malowania"), colors: WHITE },
  { id: 'arb_vigo60', brand: 'Arbiton', model: 'Vigo 60', h: 60, len: 240, mat: T("hybrydowa, wodoodporna, elastyczna"), colors: [...ARB_SOLID, ...ARB_WOOD] },
  { id: 'arb_vigo80', brand: 'Arbiton', model: 'Vigo 80', h: 80, len: 240, mat: T("hybrydowa, wodoodporna"), colors: [C('Biały 01', '#f4f2ee'), C('Ciemnoszary 03', '#6e7073')] },
  { id: 'arb_vega60', brand: 'Arbiton', model: 'Vega 60', h: 60, len: 240, mat: T("HDPS, kanał na kable"), colors: WHITE },
  { id: 'arb_vega80', brand: 'Arbiton', model: 'Vega 80', h: 80, len: 240, mat: T("HDPS, kanał na kable"), colors: WHITE },
  { id: 'arb_vega100', brand: 'Arbiton', model: 'Vega 100', h: 100, len: 240, mat: T("HDPS, kanał na kable"), colors: WHITE },
  { id: 'arb_indo70', brand: 'Arbiton', model: 'Indo 70', h: 70, len: 240, mat: T("polimerowa"), colors: [...ARB_SOLID.slice(0, 1), ...ARB_WOOD.slice(0, 8)] },
  { id: 'arb_stiq60', brand: 'Arbiton', model: 'Stiq 60', h: 60, len: 240, mat: T("HDPS"), colors: ARB_SOLID },
  { id: 'arb_paintit60', brand: 'Arbiton', model: 'Paint It 60', h: 60, len: 240, mat: T("MDF do malowania"), colors: WHITE },
  { id: 'vox_esp101', brand: 'Vox', model: 'Espumo ESP 101', h: 65, len: 240, mat: T("polistyren, wodoodporna"), colors: [C(T("Biały"), '#f4f2ee')] },
  { id: 'vox_esp200', brand: 'Vox', model: 'Espumo ESP 201–207', h: 80, len: 240, mat: T("polistyren, wodoodporna"), colors: [C('201 biały', '#f4f2ee'), C('202 jasnoszary', '#cfd0d0'), C('203 szary', '#9a9c9d'), C('205 antracyt', '#3c3e40'), C('206 czarny', '#1f1f1f'), C('207 kaszmir', '#d6c8b6')] },
  { id: 'vox_esp301', brand: 'Vox', model: 'Espumo ESP 301', h: 80, len: 240, mat: T("polistyren, wodoodporna"), colors: [C('301 biały', '#f4f2ee')] },
  { id: 'vox_esp400', brand: 'Vox', model: 'Espumo ESP 401 / 406', h: 100, len: 240, mat: T("polistyren, wodoodporna"), colors: [C('401 biały', '#f4f2ee'), C('406 czarny', '#1f1f1f')] },
  { id: 'vox_esp500', brand: 'Vox', model: 'Espumo ESP 501 / 506', h: 120, len: 240, mat: T("polistyren, wodoodporna"), colors: [C('501 biały', '#f4f2ee'), C('506 czarny', '#1f1f1f')] },
];
export const skirtingById = (id) => SKIRTINGS.find((s) => s.id === id) || SKIRTINGS[0];
export const colorHex = (c, floorDecor) => (c.floor ? decorById(floorDecor).base : c.d ? (DECORS[c.d] || DECORS.dab_naturalny).base : c.c);

/** Listwa w pomieszczeniu: model, kolor, hex, wysokość. */
export function roomSkirting(room) {
  const m = room.mat || {};
  const s = skirtingById(m.skirtModel);
  const col = s.colors.find((c) => c.n === m.skirtColor) || s.colors[0];
  return { s, col, hex: colorHex(col, room.floor?.decorId), h: s.h };
}
export const skirtingLabel = (room) => {
  const { s, col } = roomSkirting(room);
  return [s.brand, t(s.model)].filter(Boolean).join(' ') + (s.id === 'floor' ? '' : ` · ${t(col.n)}`) + ` · ${s.h} mm`;
};

// ---------------- ŚCIANY ----------------
export const WALL_COLORS = [
  [T("Biel ciepła"), '#efebe4'], [T("Biel czysta"), '#ffffff'], [T("Kość słoniowa"), '#f2ead8'], [T("Beż piaskowy"), '#e3d5bf'],
  [T("Greige"), '#d9d4c7'], [T("Kaszmir"), '#d8cbb8'], [T("Gołębi szary"), '#cdd0d2'], [T("Szary chłodny"), '#e4e7ea'],
  [T("Szałwia"), '#c9d3c5'], [T("Oliwka"), '#9aa184'], [T("Błękit mglisty"), '#cfd8e3'], [T("Granat"), '#34405a'],
  [T("Róż pudrowy"), '#e8d6c8'], [T("Terakota"), '#c07a5a'], [T("Grafit"), '#8a8f94'], [T("Antracyt"), '#4b5258'],
];
export const wallColorName = (hex) => {
  const w = WALL_COLORS.find(([, c]) => c.toLowerCase() === String(hex || '').toLowerCase());
  return w ? t(w[0]) : (hex || '#efebe4');
};

// ---------------- DRZWI ----------------
const GENERIC_DOOR_COLORS = [
  C(T("Biały"), '#f4f2ee'), C(T("Biały mat"), '#efede8'), C(T("Kaszmir"), '#d6c8b6'), C(T("Szary"), '#a9abac'), C(T("Antracyt"), '#3e4144'),
  C(T("Czarny"), '#222222'), C(T("Dąb jasny"), '#d8bf98'), C(T("Dąb naturalny"), '#c49a6c'), C(T("Dąb miodowy"), '#c8893f'),
  C(T("Dąb ciemny"), '#5c4030'), C(T("Orzech"), '#6b4a35'), C(T("Wenge"), '#3b2b22'),
];
/** Producenci drzwi: modele/kolekcje i kolory (grupa: okleina / lakier / CPL). */
export const DOOR_DB = [
  {
    name: 'Porta',
    models: ['Modern Classic', 'Classic', 'Basic Home', 'Hide (ukryte)', 'Motive', 'Geometric', 'Horizontal', 'Vertical', 'Rustic', 'Glass', 'Line', 'Koncept', 'Decor', 'Harmony', 'Level Line', 'Vigo', 'Bellaro'],
    colors: [
      { ...C('Biały (lakier UV)', '#f4f2ee'), g: T("lakier") },
      { ...C('Biały', '#f3f1ec'), g: 'Portadecor' }, { ...C('Szary', '#a7a9aa'), g: 'Portadecor' }, { ...C('Fiord', '#8f9a9e'), g: 'Portadecor' },
      { ...C('Oliwka', '#8c8a6a'), g: 'Portadecor' }, { ...C('Dąb Catania', '#a9805a'), g: 'Portadecor' }, { ...C('Orzech', '#6f4b33'), g: 'Portadecor' }, { ...C('Wiśnia', '#8a4b33'), g: 'Portadecor' },
      { ...C('Wenge White', '#ddd6cc'), g: 'Portasynchro 3D' }, { ...C('Dąb Ciemny', '#5c4030'), g: 'Portasynchro 3D' }, { ...C('Akacja Miodowa', '#c08a4a'), g: 'Portasynchro 3D' },
      { ...C('Akacja Srebrna', '#b9b1a5'), g: 'Portasynchro 3D' }, { ...C('Dąb Szkarłatny', '#8e5a3c'), g: 'Portasynchro 3D' }, { ...C('Sosna Norweska', '#e0c79e'), g: 'Portasynchro 3D' },
    ],
  },
  {
    name: 'DRE',
    models: ['Nestor', 'Nova-Cell', 'Nova-Synchro', 'Enter', 'Verso', 'Fargo', 'Finea', 'Soho', 'Silia', 'Ilis', 'Uni', 'Vico', 'Standard', 'Premium', 'Modern', 'Plus', 'Deco', 'City Mat', 'Hampton', 'Kioto', 'Piano', 'Scala', 'Velora'],
    colors: [
      { ...C('Biała Mat', '#efede8'), g: 'DRE-Cell' }, { ...C('Biały', '#f4f2ee'), g: 'DRE-Cell' }, { ...C('Dąb Bielony Ryfla', '#ddd0bd'), g: 'DRE-Cell' },
      { ...C('Dąb Złoty Ryfla', '#c39a62'), g: 'DRE-Cell' }, { ...C('Dąb Szary Ryfla', '#9d968d'), g: 'DRE-Cell' }, { ...C('Dąb Halifax', '#a7835c'), g: 'DRE-Cell' },
      { ...C('Wiąz Tabac', '#7d5a3c'), g: 'DRE-Cell' }, { ...C('Wiąz Antracyt', '#4a4746'), g: 'DRE-Cell' }, { ...C('Wiśnia Ciemna', '#6e3a28'), g: 'DRE-Cell' },
      { ...C('Beton Oxide', '#8e8c88'), g: 'DRE-Cell' }, { ...C('Miedź Antyczna', '#8a5a3a'), g: 'DRE-Cell' }, { ...C('Dąb Polski 3D', '#b98d5e'), g: 'DRE-3D' },
    ],
  },
  {
    name: 'Erkado',
    models: ['Amarylis', 'Anubis', 'Baldur', 'Jasmin', 'Laurencja', 'Milda', 'Miskant', 'Nemezja', 'Peonia', 'Sylena', 'Turan', 'Uno Premium', 'Werbena', 'Loft Art', 'Graf'],
    colors: [
      { ...C('Biały Tytanowy UV', '#f3f2ee'), g: T("lakier") }, { ...C('Kaszmir Tytanowy UV', '#d8cbb8'), g: T("lakier") }, { ...C('Biały ST CPL', '#f4f2ee'), g: 'CPL' },
    ],
  },
  ...['Pol-Skone', 'Classen', 'Voster', 'Intenso', 'Invado', 'Radex', 'Naka'].map((name) => ({ name, models: [], colors: [] })),
];
export const doorProducer = (name) => DOOR_DB.find((p) => p.name.toLowerCase() === String(name || '').trim().toLowerCase());
/** Kolory do wyboru dla producenta: jego okleiny/lakiery + kolory ogólne. */
export const doorColors = (producer) => [...(doorProducer(producer)?.colors || []), ...GENERIC_DOOR_COLORS.map((c) => ({ ...c, g: T("ogólne") }))];
/** Kolor drzwi do podglądu 3D (z nazwy koloru zamówienia albo zapisany hex). */
export function doorHex(d = {}) {
  const name = String(d.finish || '').trim().toLowerCase();
  if (!name) return null;
  if (d.finishHex && String(d.finishHexFor || '').toLowerCase() === name) return d.finishHex; // wybrany z listy
  const c = doorColors(d.producer).find((x) => t(x.n).toLowerCase() === name);
  return c ? c.c : null;
}

/**
 * Wygląd skrzydła w 3D z zamówienia drzwi: przeszklenie i model (słowa kluczowe nazw serii).
 * { style: 'flat' | 'hgroove' | 'vgroove' | 'panels', glass: 'none' | 'full' | 'part', handle: 'chrome' | 'black' | 'gold', wood: boolean }
 */
export function doorStyle(d = {}) {
  const txt = `${d.model || ''} ${d.finish || ''}`.toLowerCase();
  let style = 'flat';
  if (/ryfl|horizont|level|line|piano|scala|fargo|silia|city/.test(txt)) style = 'hgroove';
  else if (/vertical|verso|nova|loft|graf|motive/.test(txt)) style = 'vgroove';
  else if (/classic|hampton|laurencja|rustic|baldur|amarylis|kioto|jasmin|milda|harmony|decor/.test(txt)) style = 'panels';
  const glass = d.glass === 'szyba' ? 'full' : d.glass === 'czesc' ? 'part' : /glass|szyb/.test(txt) ? 'part' : 'none';
  const hd = String(d.handle || '').toLowerCase();
  const handle = /czarn|black|antracyt|grafit/.test(hd) ? 'black' : /złot|zlot|mosi|gold|brass/.test(hd) ? 'gold' : 'chrome';
  return { style, glass, handle, wood: /dąb|dab|orzech|jesion|buk|wenge|sosn|klon|oak|walnut/.test(txt) };
}
