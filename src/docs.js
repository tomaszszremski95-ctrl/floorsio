// Dokumenty do druku/PDF: wycena dla klienta, karta montażu, listy tekstowe.
import { store } from './store.js';
import { esc } from './ui.js';
import { roomMaterials, projectQuote, money, doorInfo, roomLayout, patternName, lineName, thresholdText, noSkirtLabel } from './materials.js';
import { decorById, PATTERNS, LOCK_TYPES } from './catalog.js';
import { skirtingLabel } from './finishes.js';
import { projectMaterials } from './shopping.js';
import { PlanEditor } from './plan2d.js';
import { fmt } from './geom.js';
import { cutListHtml } from './cutplan.js';
import { t, T, LOC, curLang, withDoc } from './i18n.js';

export function planImage(room, { floor = true, furniture = false, px = 1400, cuts = false } = {}) {
  const cv = document.createElement('canvas');
  const pe = new PlanEditor(cv, {
    getRoom: () => room, getLayout: () => roomLayout(room).layout, getDecor: () => room.floor.decorId, layoutKey: () => 'x',
  });
  pe.showFloor = floor; pe.showFurniture = furniture; pe.highlightCuts = cuts;
  const out = pe.exportPNG(px);
  pe.destroy();
  return out.toDataURL('image/jpeg', 0.86);
}

const CSS = `
*{box-sizing:border-box} body{font-family:Arial,Helvetica,sans-serif;color:#222;margin:0;padding:18px 22px;font-size:12px}
h1{font-size:20px;margin:0 0 2px} h2{font-size:15px;margin:18px 0 6px;border-bottom:2px solid #e0742b;padding-bottom:3px}
h3{font-size:13px;margin:12px 0 4px}
.top{display:flex;justify-content:space-between;gap:20px;align-items:flex-start}
.box{border:1px solid #ddd;border-radius:6px;padding:8px 10px;min-width:220px}
.muted{color:#666} table{width:100%;border-collapse:collapse;margin-top:4px}
th,td{border-bottom:1px solid #e5e5e5;padding:5px 6px;text-align:left;vertical-align:top}
th{background:#f6f3ee;font-size:11px} td.n,th.n{text-align:right;white-space:nowrap}
.tot td{border:0;padding:3px 6px} .tot .g td{font-size:15px;font-weight:bold;border-top:2px solid #222}
.plan{max-width:100%;max-height:380px;display:block;margin:6px auto;border:1px solid #eee}
.room{page-break-inside:avoid} .sig{display:flex;justify-content:space-between;margin-top:50px}
.sig div{border-top:1px solid #999;width:40%;text-align:center;padding-top:4px;color:#666}
.badge{display:inline-block;background:#fdf0e6;color:#b4531a;border-radius:4px;padding:1px 6px;font-weight:bold}
.warn{color:#b42318}
.clogo{display:block;max-height:54px;max-width:190px;margin-bottom:6px;object-fit:contain}
.clogo.r{float:right;margin:0 0 6px 12px}
.made{margin-top:28px;padding-top:6px;border-top:1px solid #eee;color:#999;font-size:9px;text-align:center}
.made a{color:#999;text-decoration:none}
@page{size:A4;margin:12mm}
`;

export const DOC_CSS = CSS;
/** Stopka „Przygotowano w Floorsio” na dokumentach dla klienta (wycena, protokół); monter może ją wyłączyć w Ustawieniach. */
export function madeWith(s) {
  if (s.docBrand === false) return '';
  const path = { uk: 'uk/', en: 'en/' }[curLang()] || '';
  return `<div class="made">${t("Przygotowano w Floorsio – darmowej aplikacji dla montażystów podłóg i drzwi")} · <a href="https://floorsio.pl/${path}?ref=pdf">floorsio.pl</a></div>`;
}
/** Logo firmy do dokumentów (tylko obrazek zapisany przez aplikację). */
export function logoImg(s, cls = 'clogo') {
  const l = s.company?.logo;
  return l && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(l) ? `<img class="${cls}" src="${l}" alt="">` : '';
}
export function companyBlock(s) {
  const c = s.company;
  if (!c.name && !c.person) return `${logoImg(s)}<div class="muted">${t("Uzupełnij dane firmy w Ustawieniach")}</div>`;
  return `${logoImg(s)}<b>${esc(c.name)}</b><br>${c.person ? esc(c.person) + '<br>' : ''}${c.address ? esc(c.address) + '<br>' : ''}${c.nip ? t("NIP: ") + esc(c.nip) + '<br>' : ''}${c.phone ? t("tel. ") + esc(c.phone) : ''}${c.email ? ' · ' + esc(c.email) : ''}`;
}
export function clientBlock(p) {
  const c = p.client || {};
  return `<b>${esc(c.name || '—')}</b><br>${c.address ? esc(c.address) + '<br>' : ''}${c.phone ? t("tel. ") + esc(c.phone) : ''}${c.email ? ' · ' + esc(c.email) : ''}`;
}
export function quoteNumber(p) {
  const d = new Date(p.created || Date.now());
  return t("WYC/{0}/{1}/{2}", d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), p.id.slice(0, 4).toUpperCase());
}

export const quoteHtml = (...a) => withDoc(() => quoteHtmlIn(...a));
function quoteHtmlIn(project, { withPlans = true } = {}) {
  const s = store.settings;
  const q = projectQuote(project);
  q.materials = q.materials.filter((m) => m.price > 0); // pozycje bez ceny pomijamy w dokumencie
  const laborOnly = project.quote?.includeMaterials === false;
  const today = new Date();
  const valid = new Date(today.getTime() + (s.quoteValidDays || 14) * 864e5);
  const rows = (arr) => arr.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(lineName(r))}</td><td class="n">${fmt(r.qty, r.qty % 1 ? 2 : 0)} ${esc(t(r.unit))}</td><td class="n">${money(r.price)}</td><td class="n">${money(r.qty * r.price)}</td></tr>`).join('');
  const head = `<tr><th>#</th><th>${t("Pozycja")}</th><th class="n">${t("Ilość")}</th><th class="n">${t("Cena jedn. netto")}</th><th class="n">${t("Wartość netto")}</th></tr>`;
  const vatLabel = q.vat === 'zw' ? t("VAT zw.") : t("VAT {0}%", q.vat);
  let rooms = '';
  for (const r of project.rooms) {
    const mt = roomMaterials(r);
    const dec = decorById(r.floor.decorId);
    rooms += `<div class="room"><h3>${esc(r.name)} – ${fmt(mt.m2)} m²</h3>
      <div class="muted">${esc(t(mt.product.brand))} ${esc(t(mt.product.series))}, ${t("kolor: {0}, wzór: {1}", esc(t(dec.name)), esc(t(patternName(mt.layout?.pattern))))}</div>
      ${withPlans ? `<img class="plan" src="${planImage(r, { furniture: false })}">` : ''}</div>`;
  }
  return `<!DOCTYPE html><html lang="${curLang()}"><head><meta charset="utf-8"><title>${t("Wycena {0}", esc(quoteNumber(project)))}</title><style>${CSS}</style></head><body>
  <div class="top"><div><h1>${laborOnly ? t("Wycena robocizny") : t("Wycena prac")}</h1><div class="muted">${t("Nr {0}", esc(quoteNumber(project)))} · ${today.toLocaleDateString(LOC())}<br>${t("Ważna do: {0}", valid.toLocaleDateString(LOC()))}</div></div>
  <div class="box"><div class="muted">${t("Wykonawca")}</div>${companyBlock(s)}</div></div>
  <div class="top" style="margin-top:12px"><div class="box"><div class="muted">${t("Klient")}</div>${clientBlock(project)}</div>
  <div class="box"><div class="muted">${t("Zlecenie")}</div><b>${esc(project.name)}</b><br>${t("Pomieszczeń: {0}", project.rooms.length)}<br>${t("Powierzchnia: {0} m²", fmt(project.rooms.reduce((a, r) => a + roomMaterials(r).m2, 0)))}</div></div>
  ${laborOnly ? `<p class="muted"><b>${t("Wycena obejmuje wyłącznie robociznę – materiał zapewnia klient.")}</b></p>` : ''}
  <h2>${t("Robocizna")}</h2><table>${head}${rows(q.labor)}</table>
  ${q.materials.length ? `<h2>${t("Materiały")}</h2><table>${head}${rows(q.materials)}</table>` : ''}
  <h2>${t("Podsumowanie")}</h2><table class="tot" style="width:auto;margin-left:auto">
  <tr><td>${t("Robocizna netto")}</td><td class="n">${money(q.laborNet)}</td></tr>
  ${q.materials.length ? `<tr><td>${t("Materiały netto")}</td><td class="n">${money(q.matNet)}</td></tr>` : ''}
  ${q.discount ? `<tr><td>${t("Rabat")}</td><td class="n">−${q.discount}%</td></tr>` : ''}
  <tr><td>${t("Razem netto")}</td><td class="n">${money(q.net)}</td></tr>
  <tr><td>${vatLabel}</td><td class="n">${money(q.vatVal)}</td></tr>
  <tr class="g"><td>${t("Do zapłaty brutto")}</td><td class="n">${money(q.gross)}</td></tr></table>
  ${project.quote?.notes ? `<h2>${t("Uwagi")}</h2><p>${esc(t(project.quote.notes)).replace(/\n/g, '<br>')}</p>` : ''}
  ${s.company.account ? `<p class="muted">${t("Nr konta: {0}", esc(s.company.account))}</p>` : ''}
  ${rooms ? `<h2>${t("Pomieszczenia")}</h2>${rooms}` : ''}
  <div class="sig"><div>${t("Wykonawca")}</div><div>${t("Zleceniodawca")}</div></div>
  ${madeWith(s)}
  </body></html>`;
}

export const quoteText = (...a) => withDoc(() => quoteTextIn(...a));
function quoteTextIn(project) {
  const q = projectQuote(project);
  q.materials = q.materials.filter((m) => m.price > 0);
  const s = store.settings;
  let tv = t("WYCENA {0} – {1}\n", quoteNumber(project), project.name);
  if (project.client?.name) tv += t("Klient: {0}\n", project.client.name);
  tv += t("\nROBOCIZNA:\n");
  for (const r of q.labor) tv += `• ${lineName(r)}: ${fmt(r.qty, r.qty % 1 ? 2 : 0)} ${t(r.unit)} × ${money(r.price)} = ${money(r.qty * r.price)}\n`;
  if (q.materials.length) {
    tv += t("\nMATERIAŁY:\n");
    for (const r of q.materials) tv += `• ${t(r.name)}: ${fmt(r.qty, r.qty % 1 ? 2 : 0)} ${t(r.unit)} × ${money(r.price)} = ${money(r.qty * r.price)}\n`;
  }
  if (project.quote?.includeMaterials === false) tv += t("\nWycena obejmuje wyłącznie robociznę – materiał zapewnia klient.\n");
  tv += t("\nRazem netto: {0}{1}\n{2}: {3}\nDO ZAPŁATY BRUTTO: {4}\n", money(q.net), q.discount ? t(" (rabat {0}%)", q.discount) : '', q.vat === 'zw' ? t("VAT zw.") : t("VAT {0}%", q.vat), money(q.vatVal), money(q.gross));
  if (s.company.name) tv += `\n${s.company.name}${s.company.phone ? t(", tel. ") + s.company.phone : ''}`;
  return tv;
}

export function shoppingText(project) {
  const pm = projectMaterials(project);
  let tv = t("LISTA MATERIAŁÓW – {0}\n", project.name);
  tv += t("\nPODŁOGA:\n");
  for (const f of pm.floors) tv += t("• {0}: {1} op. ({2} m²) – {3}\n", `${t(f.product.brand)} ${t(f.product.series)} – ${t(decorById(f.decorId).name)}`, f.packs, fmt(f.packs * f.product.pack), f.rooms.map((x) => `${x.name} ${fmt(x.m2)} m²`).join(', '));
  tv += t("\nAKCESORIA:\n");
  for (const u of pm.underlay) tv += t("• Podkład: {0} m²\n", fmt(u.rolls * u.roll, 0));
  if (pm.foil) tv += t("• Folia PE 0,2 mm: {0} m²\n", Math.ceil(pm.foil));
  for (const s of pm.skirting) tv += (pm.skirting.length > 1 ? `[${s.label}]\n` : '') + t("• Listwy przypodłogowe {0} m: {1} szt.\n• Narożniki wewn.: {2}, zewn.: {3}\n• Zaślepki: {4}, łączniki: {5}, klipsy: {6}\n", s.len, s.pieces, s.cornersIn, s.cornersOut, s.endCaps, s.joints, s.clips);
  for (const x of pm.thresholds) tv += `• ${thresholdText(x)}\n`;
  if (pm.leveling) tv += t("• Masa samopoziomująca 25 kg: {0} worków\n", pm.leveling.bags);
  if (pm.primer) tv += t("• Grunt: {0} l\n", Math.ceil(pm.primer));
  if (pm.glue) tv += t("• Klej: {0} kg\n", pm.glue);
  tv += t("• Kliny dystansowe: {0} opak.\n", pm.wedges);
  return tv;
}

export function doorsText(project) {
  let tv = t("ZAMÓWIENIE DRZWI – {0}\n", project.name);
  let n = 0;
  for (const r of project.rooms) for (const o of r.openings) {
    if (o.type !== 'door' || !o.install) continue;
    const di = doorInfo(r, o, roomLayout(r).product);
    n++;
    tv += t("\n{0}. {1} – drzwi „{2}” {3}\n   skrzydło {4}, ościeżnica regulowana {5} (mur {6} mm)\n   {7}{8}{9}\n", n, r.name, o.size, di.hand.toUpperCase(), di.leaf, t(di.frame), di.wallMm, t(LOCK_TYPES[o.lock] || ''), o.bathroom ? t(", z tulejami wentylacyjnymi") : '', o.note ? t("\n   Uwagi: {0}", o.note) : '');
    if (o.holeW || o.holeH) tv += t("   Otwór zmierzony: {0} × {1} cm\n", o.holeW || '?', o.holeH || '?');
  }
  if (!n) tv += t("\nBrak drzwi oznaczonych do montażu.\n");
  return tv;
}

/** Karta montażu dla ekipy: plany z kierunkiem, startem, parametry, materiały. */
export function installCardHtml(project) {
  let body = `${logoImg(store.settings, 'clogo r')}<h1>${t("Karta montażu – {0}", esc(project.name))}</h1><div class="muted">${esc(project.client?.address || '')} ${project.client?.phone ? t("· tel. ") + esc(project.client.phone) : ''}</div>`;
  for (const r of project.rooms) {
    const mt = roomMaterials(r);
    const lay = mt.layout;
    const f = r.floor;
    const dec = decorById(f.decorId);
    body += `<div class="room"><h2>${esc(r.name)} – ${t("{0} m² (obwód {1} m)", fmt(mt.m2), fmt(mt.perimeter))}</h2>
    <img class="plan" src="${planImage(r, { cuts: true })}">
    ${cutListHtml(r) ? `<h3>${t("Plan cięć rząd po rzędzie")}</h3>${cutListHtml(r)}` : ''}
    <table>
      <tr><th>${t("Produkt")}</th><td>${esc(t(mt.product.brand))} ${esc(t(mt.product.series))} – ${esc(t(dec.name))} (${mt.product.l}×${mt.product.w}×${mt.product.t} mm)</td></tr>
      <tr><th>${t("Wzór")}</th><td>${esc(t(PATTERNS[lay?.pattern]?.name || ''))}${f.diagonal ? t(", ukos {0}°", f.diagonal) : ''}</td></tr>
      <tr><th>${t("Start")}</th><td><span class="badge">S</span> ${t("ściana Ś{0}, {1} narożnik (patrząc na ścianę od środka pomieszczenia)", f.startWall + 1, f.startCorner === 'L' ? t("lewy") : t("prawy"))}</td></tr>
      ${lay?.firstRow != null ? `<tr><th>${t("Pierwszy / ostatni rząd")}</th><td>${fmt(lay.firstRow, 1)} cm / ${fmt(lay.lastRow, 1)} cm ${lay.firstRow < lay.W - 0.2 ? `<b>${t("– pierwszy rząd ciąć wzdłuż!")}</b>` : ''}</td></tr>` : ''}
      <tr><th>${t("Dylatacja")}</th><td>${f.gap} mm</td></tr>
      ${lay?.rules && lay.staggerReq != null ? `<tr><th>${t("Przesunięcie łączeń")}</th><td>${t("min. {0} cm · min. kawałek {1} cm · skrajny rząd min. {2} cm", fmt(lay.rules.stagger, 0), fmt(lay.rules.minPiece, 0), fmt(lay.rules.minRow, 0))} <small class="muted">(${lay.rules.custom ? t("wartości montera") : lay.rules.brand && lay.rules.ok.length ? t("zalecenia {0}", esc(lay.rules.brand)) : t("wartości typowe – sprawdź instrukcję w paczce")})</small>${lay.staggerMin != null ? t(" – w planie najmniej {0} cm{1}", fmt(lay.staggerMin, 1), lay.staggerViol ? ` <b class="warn">${t("⚠ za blisko w {0} miejscach", lay.staggerViol)}</b>` : ' ✓') : ''}</td></tr>` : ''}
      <tr><th>${t("Zamówienie")}</th><td>${mt.order ? t("{0} op. ({1} szt. z zapasem {2}%) · odpad {3}%", mt.order.packsSim, mt.order.simPlanks, f.reserve, fmt(lay.wastePct, 1)) : '—'}${lay?.A ? t(" · klepki A: {0}, B: {1}", lay.A, lay.B) : ''}</td></tr>
      ${mt.skirting ? `<tr><th>${t("Listwy")}</th><td>${esc(skirtingLabel(r))}<br>${t("{0} mb → {1} szt. · narożniki wewn. {2}, zewn. {3} · zaślepki {4}", fmt(mt.skirtingM), mt.skirting.pieces, mt.skirting.cornersIn, mt.skirting.cornersOut, mt.skirting.endCaps)}${noSkirtLabel(r) ? `<br><b>${t("Bez listwy: {0}", esc(noSkirtLabel(r)))}</b>` : ''}</td></tr>` : ''}
      ${mt.thresholds?.length ? `<tr><th>${t("Progi")}</th><td>${mt.thresholds.map((x) => `${esc(thresholdText(x))} – ${t("otwór {0} cm", x.width)}${x.other ? ` → ${esc(x.other)}` : ''}`).join('<br>')}</td></tr>` : ''}
      ${r.notes ? `<tr><th>${t("Uwagi")}</th><td>${esc(r.notes)}</td></tr>` : ''}
    </table>
    ${(lay?.warnings || []).map((w) => `<p class="warn">⚠ ${esc(w)}</p>`).join('')}
    ${r.openings.filter((o) => o.type === 'door' && o.install).map((o) => { const di = doorInfo(r, o, mt.product); return `<p>🚪 ${t("Drzwi „{0}” {1}, ościeżnica {2}, {3}", o.size, di.hand, t(di.frame), esc(t(di.lock)))}${o.bathroom ? t(", tuleje") : ''}</p>`; }).join('')}
    </div>`;
  }
  body += `<p class="muted" style="margin-top:20px">${t("Pomarańczowe pola na planie = panele docinane. „S” = punkt startowy, strzałka = kierunek układania rzędów.")}</p>`;
  return `<!DOCTYPE html><html lang="${curLang()}"><head><meta charset="utf-8"><title>${t("Karta montażu")}</title><style>${CSS}</style></head><body>${body}</body></html>`;
}
