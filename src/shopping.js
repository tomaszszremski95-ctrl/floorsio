// Lista zakupów dla całego zlecenia: te same materiały ze wszystkich pomieszczeń zsumowane w jedną pozycję.
// Wspólna dla ekranu Materiały (widok „Całe zlecenie”) i listy wysyłanej SMS-em / komunikatorem.
import { roomMaterials } from './materials.js';
import { skirtingLabel } from './finishes.js';

/**
 * Podłoga: paczki = suma paczek z pomieszczeń (każde liczone z rozkroju osobno – bezpiecznie).
 * Podkład, masa, grunt, klej: z sumy potrzeb (resztki z jednego pomieszczenia idą do następnego).
 * Kliny: tyle, ile potrzeba w największym pomieszczeniu – używa się ich wielokrotnie.
 */
export function projectMaterials(project) {
  const floors = new Map(), skirts = new Map(), unders = new Map(), thr = new Map();
  const out = { area: 0, floors: [], skirting: [], underlay: [], foil: 0, thresholds: [], leveling: null, primer: 0, glue: 0, wedges: 0 };
  let levelKg = 0, levelMm = [];
  for (const r of project.rooms) {
    const mt = roomMaterials(r);
    out.area += mt.m2;
    if (mt.order) {
      const p = mt.product;
      const key = `${p.brand}|${p.series}|${p.l}x${p.w}x${p.t}|${r.floor.decorId}`;
      const f = floors.get(key) || { key, product: p, decorId: r.floor.decorId, packs: 0, planks: 0, m2: 0, rooms: [] };
      f.packs += mt.order.packsSim; f.planks += mt.order.simPlanks; f.m2 += mt.m2;
      f.rooms.push({ name: r.name, packs: mt.order.packsSim, m2: mt.m2 });
      floors.set(key, f);
    }
    if (mt.skirting) {
      const label = skirtingLabel(r);
      const key = `${label}|${mt.skirting.len}`;
      const s = skirts.get(key) || { key, label, len: mt.skirting.len, pieces: 0, m: 0, cornersIn: 0, cornersOut: 0, endCaps: 0, joints: 0, clips: 0, rooms: [] };
      s.pieces += mt.skirting.pieces; s.m += mt.skirtingM; s.cornersIn += mt.skirting.cornersIn; s.cornersOut += mt.skirting.cornersOut;
      s.endCaps += mt.skirting.endCaps; s.joints += mt.skirting.joints; s.clips += mt.skirting.clips; s.rooms.push(r.name);
      skirts.set(key, s);
    }
    if (mt.underlay) { const u = unders.get(mt.underlay.roll) || { roll: mt.underlay.roll, m2: 0 }; u.m2 += mt.underlay.m2; unders.set(mt.underlay.roll, u); }
    if (mt.foil) out.foil += mt.foil.m2;
    for (const x of mt.thresholds || []) thr.set(x.len, (thr.get(x.len) || 0) + 1);
    if (mt.leveling) { levelKg += mt.leveling.kg; levelMm.push(mt.leveling.mm); }
    if (mt.primer) out.primer += mt.primer.l;
    if (mt.glue) out.glue += mt.glue.kg;
    out.wedges = Math.max(out.wedges, mt.wedges);
  }
  out.floors = [...floors.values()];
  out.skirting = [...skirts.values()];
  out.underlay = [...unders.values()].map((u) => ({ ...u, rolls: Math.ceil(u.m2 / u.roll - 1e-9) }));
  out.thresholds = [...thr.entries()].sort((a, b) => a[0] - b[0]).map(([len, n]) => ({ len, n }));
  if (levelKg) out.leveling = { kg: levelKg, bags: Math.ceil(levelKg / 25 - 1e-9), mm: [Math.min(...levelMm), Math.max(...levelMm)] };
  return out;
}
