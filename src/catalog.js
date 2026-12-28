
import { t, T } from './i18n.js';
// Katalog podłóg i mebli. Wymiary paneli w mm, paczki w m².
// Parametry są orientacyjne (typowe dla danej serii) – przed zamówieniem sprawdź kartę produktu.

export const DECORS = {
  dab_naturalny: { name: T("Dąb naturalny"), base: '#c49a6c', grain: '#8f6a43', var: 0.10 },
  dab_jasny: { name: T("Dąb jasny skandynawski"), base: '#dcc3a1', grain: '#b39472', var: 0.08 },
  dab_bielony: { name: T("Dąb bielony"), base: '#e6dccd', grain: '#c2b19a', var: 0.06 },
  dab_miodowy: { name: T("Dąb miodowy"), base: '#c8893f', grain: '#8e5a22', var: 0.10 },
  dab_szary: { name: T("Dąb szary"), base: '#a89e93', grain: '#7a7067', var: 0.08 },
  dab_piaskowy: { name: T("Dąb piaskowy beż"), base: '#cfb48c', grain: '#a48660', var: 0.09 },
  dab_dymiony: { name: T("Dąb dymiony"), base: '#7a5a3f', grain: '#4d3625', var: 0.10 },
  dab_ciemny: { name: T("Dąb ciemny brąz"), base: '#5c4030', grain: '#3a281c', var: 0.10 },
  dab_rustykalny: { name: T("Dąb rustykalny z sękami"), base: '#b5875a', grain: '#704a2a', var: 0.16, knots: true },
  dab_koniakowy: { name: T("Dąb koniakowy"), base: '#9a6233', grain: '#63391a', var: 0.11 },
  orzech: { name: T("Orzech amerykański"), base: '#6b4a35', grain: '#3f2a1c', var: 0.12 },
  jesion: { name: T("Jesion naturalny"), base: '#d9c29b', grain: '#ad9168', var: 0.08 },
  buk: { name: T("Buk"), base: '#d6a77a', grain: '#b07f55', var: 0.06 },
  sosna: { name: T("Sosna skandynawska"), base: '#e0c08f', grain: '#b58d55', var: 0.12, knots: true },
  grafit: { name: T("Dąb grafitowy"), base: '#5e5b58', grain: '#3c3a38', var: 0.07 },
  bialy: { name: T("Dąb śnieżny"), base: '#efe9e1', grain: '#d4c9ba', var: 0.04 },
  beton_jasny: { name: T("Beton jasnoszary"), base: '#bdbab5', grain: '#a29e98', var: 0.05, stone: true },
  beton_ciemny: { name: T("Beton antracyt"), base: '#6f6e6c', grain: '#5a5957', var: 0.05, stone: true },
  marmur: { name: T("Marmur biały"), base: '#e9e7e3', grain: '#b9b5ae', var: 0.03, stone: true, marble: true },
  trawertyn: { name: T("Trawertyn beż"), base: '#d8cbb3', grain: '#b8a988', var: 0.05, stone: true },
  dab_wedzony: { name: T("Dąb wędzony"), base: '#6a4a33', grain: '#3f2a1b', var: 0.12 },
  dab_szarobrazowy: { name: T("Dąb szarobrązowy"), base: '#8f7a66', grain: '#5f4e3f', var: 0.10 },
  merbau: { name: T("Merbau"), base: '#7a3b22', grain: '#4e2312', var: 0.10 },
  hikora: { name: T("Hikora"), base: '#a8784e', grain: '#6b4527', var: 0.18, knots: true },
};
/** Kolory ogólne (bez konkretnego producenta) – do własnych produktów i gdy nie znasz dekoru. */
export const GENERIC_DECORS = Object.keys(DECORS);
export const isRealDecor = (id) => !!DECORS[id]?.real;

/**
 * Prawdziwe dekory producentów. Każdy dostaje wygląd (kolor/usłojenie) z jednego z kolorów ogólnych.
 * Wiersz: [kod, nazwa, wygląd]. Nazwy wg stron producentów / dystrybutorów (stan: 12.2026) – przed zamówieniem
 * sprawdź dostępność dekoru u dostawcy.
 */
function line(prefix, rows) {
  return rows.map(([code, name, look]) => {
    const id = `${prefix}_${(code || name).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_')}`;
    DECORS[id] = { ...DECORS[look], name: code ? `${code} ${name}` : name, code, real: true, look };
    return id;
  });
}
const QS_IMPRESSIVE = line('qs', [
  ['IM1847', 'Dąb klasyczny beżowy', 'dab_piaskowy'], ['IM1848', 'Dąb klasyczny naturalny', 'dab_naturalny'], ['IM1849', 'Dąb klasyczny brązowy', 'dab_koniakowy'],
  ['IM1854', 'Dąb spokojny jasny', 'dab_jasny'], ['IM1855', 'Dąb spokojny naturalny', 'dab_naturalny'], ['IM1856', 'Dąb spokojny', 'dab_naturalny'],
  ['IM3557', 'Dąb spokojny jasnobrązowy', 'dab_miodowy'], ['IM3558', 'Dąb spokojny szary', 'dab_szary'], ['IM3559', 'Dąb patynowy klasyczny jasny', 'dab_bielony'],
  ['IM3560', 'Dąb patynowy klasyczny szary', 'dab_szary'], ['IM8254', 'Dąb bawełniany', 'bialy'], ['IM8255', 'Dąb migdałowy', 'dab_jasny'],
  ['IM8256', 'Dąb truflowy', 'dab_ciemny'], ['IM8257', 'Dąb żytni', 'dab_piaskowy'], ['IM8258', 'Dąb srebrzysty', 'dab_szary'],
  ['IM8259', 'Dąb wydmowy', 'dab_jasny'], ['IM8260', 'Dąb bourbonowy', 'dab_koniakowy'], ['IM8261', 'Dąb wędzony', 'dab_wedzony'],
]);
const QS_ELIGNA = line('qs', [
  ['EL896', 'Dąb naturalny satynowy', 'dab_naturalny'], ['EL3908', 'Dąb Wenecja naturalny', 'dab_naturalny'], ['EL3990', 'Dąb Wenecja jasny', 'dab_jasny'],
  ['EL3574', 'Dąb Estate beżowy', 'dab_piaskowy'], ['EL1491', 'Dąb bielony jasny', 'dab_bielony'], ['EL915', 'Dąb biały satynowy', 'bialy'],
  ['EL3580', 'Dąb Newcastle szary', 'dab_szary'], ['EL3582', 'Dąb Newcastle brązowy', 'dab_koniakowy'], ['EL312', 'Dąb stary matowy olejowany', 'dab_rustykalny'],
  ['EL996', 'Merbau', 'merbau'],
]);
// Egger PRO (kolekcja 2021+, dekory EPL)
const EGGER_PRO = line('egger', [
  ['EPL034', 'Dąb Cortina biały', 'bialy'], ['EPL095', 'Dąb Brooklyn biały', 'bialy'], ['EPL137', 'Dąb Elton biały', 'dab_bielony'],
  ['EPL038', 'Dąb kredowy', 'dab_bielony'], ['EPL026', 'Dąb Western jasny', 'dab_jasny'], ['EPL102', 'Dąb Amiens jasny', 'dab_jasny'],
  ['EPL183', 'Dąb Sherman jasny', 'dab_jasny'], ['EPL092', 'Dąb Zermatt piaskowy beż', 'dab_piaskowy'], ['EPL204', 'Dąb Sherman jasnobrązowy', 'dab_piaskowy'],
  ['EPL035', 'Dąb Bardolino', 'dab_naturalny'], ['EPL064', 'Dąb Abergele naturalny', 'dab_naturalny'], ['EPL182', 'Dąb dziki naturalny', 'dab_rustykalny'],
  ['EPL190', 'Dąb Melba naturalny', 'dab_naturalny'], ['EPL196', 'Dąb Galway naturalny', 'dab_naturalny'], ['EPL198', 'Dąb Predaia naturalny', 'dab_naturalny'],
  ['EPL208', 'Dąb Nord naturalny', 'dab_naturalny'], ['EPL156', 'Dąb Asgil miodowy', 'dab_miodowy'], ['EPL139', 'Dąb Murom', 'dab_szarobrazowy'],
  ['EPL036', 'Dąb Bardolino szary', 'dab_szary'], ['EPL138', 'Dąb Murom szary', 'dab_szary'], ['EPL185', 'Dąb Sherman szary', 'dab_szary'],
  ['EPL174', 'Dąb Agira brązowy', 'dab_koniakowy'], ['EPL187', 'Dąb Cardiff brązowy', 'dab_koniakowy'], ['EPL186', 'Dąb Sherman antracytowy', 'grafit'],
  ['EPL019', 'Dąb parkietowy ciemny', 'dab_ciemny'],
]);
const KRONO_VARIO = line('krono', [
  ['K057', 'Dąb Clearwater', 'dab_jasny'], ['K337', 'Dąb Hayloft', 'dab_piaskowy'], ['5552', 'Dąb biały olejowany', 'dab_bielony'],
  ['K338', 'Dąb Credenza', 'dab_koniakowy'], ['K407', 'Dąb Ashenwood', 'dab_szarobrazowy'], ['5544', 'Dąb Reclaimed', 'dab_rustykalny'],
  ['5966', 'Dąb Khaki', 'dab_szarobrazowy'], ['5956', 'Hikora Mardi Gras', 'hikora'],
]);
const KRONO_SN = line('krono', [
  ['5540', 'Dąb Valley', 'dab_naturalny'], ['5541', 'Dąb Bedrock', 'dab_szarobrazowy'], ['5542', 'Dąb Boulder', 'dab_szary'],
  ['5543', 'Dąb Colorado', 'dab_rustykalny'], ['8633', 'Dąb Shire', 'dab_naturalny'], ['', 'Alabaster Barnwood', 'dab_bielony'],
]);
const KRONO_HB = line('krono', [
  ['K847', 'Dąb Blonde Montanara', 'dab_jasny'], ['5953', 'Dąb Chantilly', 'dab_bielony'], ['K326', 'Dąb Sundance', 'dab_piaskowy'],
  ['K476', 'Dąb Inca Carpenter', 'dab_naturalny'], ['K488', 'Dąb Rutherford', 'dab_naturalny'], ['5947', 'Dąb Historic', 'dab_rustykalny'],
  ['K848', 'Dąb Aged Montanara', 'dab_szary'], ['K450', 'Dąb Firebrand', 'dab_koniakowy'], ['K850', 'Dąb Smoked Montanara', 'dab_wedzony'],
]);
const BARLINEK_PURE = line('barlinek', [
  ['', 'Dąb Bright Grande', 'dab_jasny'], ['', 'Dąb Askania Grande', 'dab_naturalny'], ['', 'Dąb Modern Grande', 'dab_naturalny'],
  ['', 'Dąb Caramel Grande', 'dab_miodowy'], ['', 'Dąb Calvados Grande', 'dab_koniakowy'], ['', 'Dąb Madeira Grande', 'dab_koniakowy'],
  ['', 'Dąb Grand Canyon Grande', 'dab_rustykalny'], ['', 'Dąb Raisins Grande', 'dab_ciemny'],
]);
const BARLINEK_SENSES = line('barlinek', [
  ['', 'Dąb Gentle', 'dab_jasny'], ['', 'Dąb Touch', 'dab_piaskowy'], ['', 'Dąb Harmony', 'dab_naturalny'], ['', 'Dąb Still', 'dab_szarobrazowy'], ['', 'Dąb Intense', 'dab_dymiony'],
]);
const BARLINEK_HB = line('barlinek', [
  ['', 'Jesion Auric (jodełka klasyczna 130)', 'jesion'], ['', 'Dąb Cappuccino (jodełka klasyczna 130)', 'dab_naturalny'], ['', 'Dąb Brown Sugar (jodełka klasyczna 130)', 'dab_koniakowy'],
]);
const BARLINEK_CH = line('barlinek', [
  ['', 'Dąb Caramel (jodełka francuska 130)', 'dab_miodowy'], ['', 'Dąb Raisins (jodełka francuska 130)', 'dab_ciemny'],
]);
const ARBITON_WOOD = line('arbiton', [
  ['', 'Dąb Virgin', 'dab_jasny'], ['', 'Dąb Johannes', 'dab_naturalny'], ['', 'Dąb Menor', 'dab_piaskowy'], ['', 'Dąb Cornel', 'dab_naturalny'],
  ['', 'Dąb Montana', 'dab_rustykalny'], ['', 'Dąb Princeton', 'dab_miodowy'], ['', 'Dąb Rochester', 'dab_szary'], ['', 'Dąb Yankee', 'dab_koniakowy'], ['', 'Dąb Harlow', 'dab_szarobrazowy'],
]);
const ARBITON_HB = line('arbiton_hb', [['', 'Dąb Yankee', 'dab_koniakowy'], ['', 'Dąb Wembley', 'dab_naturalny'], ['', 'Dąb Burbon', 'dab_miodowy'], ['', 'Dąb Deventer', 'dab_szarobrazowy']]);
const ARBITON_CH = line('arbiton_ch', [['', 'Dąb Harlow', 'dab_szarobrazowy'], ['', 'Dąb Wembley', 'dab_naturalny']]);

const WOOD_ALL = ['dab_naturalny', 'dab_jasny', 'dab_bielony', 'dab_miodowy', 'dab_szary', 'dab_piaskowy', 'dab_dymiony', 'dab_ciemny', 'dab_rustykalny', 'dab_koniakowy', 'dab_wedzony', 'dab_szarobrazowy', 'orzech', 'jesion', 'grafit', 'bialy'];
const WOOD_PREMIUM = ['dab_naturalny', 'dab_jasny', 'dab_bielony', 'dab_rustykalny', 'dab_dymiony', 'dab_koniakowy', 'orzech', 'jesion'];
const VINYL = ['dab_naturalny', 'dab_jasny', 'dab_szary', 'dab_piaskowy', 'dab_rustykalny', 'grafit', 'bialy', 'beton_jasny', 'beton_ciemny', 'marmur', 'trawertyn'];
const STONE = ['beton_jasny', 'beton_ciemny', 'marmur', 'trawertyn'];

export const FLOOR_TYPES = {
  laminat: T("Panele laminowane"),
  winyl: T("Panele winylowe (LVT/SPC)"),
  deska: T("Deska warstwowa / parkiet"),
  plytki_winyl: T("Płytki winylowe"),
};

// pattern: dozwolone wzory układania
const STRAIGHT = ['practical', 'half', 'third', 'stack', 'random'];
const HB = ['herringbone', 'herringbone_double']; // klepki prostokątne – jodełka francuska wymaga klepek ze ściętymi końcami

/** Rodzaj podłogi wg wzoru: panele/deski w rzędach, jodełka klasyczna, jodełka francuska. */
export const FLOOR_KINDS = {
  straight: { name: T("Panele / deski"), short: T("Panele"), patterns: ['practical', 'half', 'third', 'random', 'stack'], def: 'uni_laminat' },
  hb: { name: T("Jodełka klasyczna"), short: T("Jodełka"), patterns: ['herringbone', 'herringbone_double'], def: 'uni_hb' },
  chevron: { name: T("Jodełka francuska"), short: T("Francuska"), patterns: ['chevron'], def: 'uni_chevron' },
};
export const kindOfPattern = (pat) => (pat === 'chevron' ? 'chevron' : pat === 'herringbone' || pat === 'herringbone_double' ? 'hb' : 'straight');
export const productKinds = (p) => [...new Set(p.patterns.map(kindOfPattern))];
/** Typowe formaty do szybkiego wyboru (mm). */
export const SIZE_PRESETS = {
  straight: [[1380, 193, 8, 'laminat'], [1285, 192, 8, 'laminat'], [1292, 246, 8, 'laminat'], [1220, 180, 5, 'winyl'], [1511, 229, 5, 'winyl'], [2200, 180, 14, 'deska']],
  hb: [[600, 120, 8, 'laminat'], [630, 126, 8, 'laminat'], [625, 110, 14, 'deska'], [500, 100, 14, 'deska'], [700, 140, 14, 'deska'], [600, 100, 5, 'winyl']],
  chevron: [[600, 120, 14, 'deska'], [600, 120, 5, 'winyl'], [580, 100, 14, 'deska'], [700, 140, 14, 'deska']],
};

export const PRODUCTS = [
  // Quick-Step
  { id: 'qs_impressive', brand: 'Quick-Step', series: 'Impressive', type: 'laminat', l: 1380, w: 190, t: 8, ac: 'AC4', pack: 1.835, decors: QS_IMPRESSIVE, patterns: STRAIGHT, bevel: 4, water: true },
  { id: 'qs_impressive_ultra', brand: 'Quick-Step', series: 'Impressive Ultra', type: 'laminat', l: 1380, w: 190, t: 12, ac: 'AC5', pack: 1.311, decors: QS_IMPRESSIVE, patterns: STRAIGHT, bevel: 4, water: true, note: T("Dekory jak w Impressive, kody IMU…") },
  { id: 'qs_eligna', brand: 'Quick-Step', series: 'Eligna', type: 'laminat', l: 1380, w: 156, t: 8, ac: 'AC4', pack: 1.722, decors: QS_ELIGNA, patterns: STRAIGHT, bevel: 0 },
  { id: 'qs_livyn', brand: 'Quick-Step', series: 'Livyn Balance Click', type: 'winyl', l: 1251, w: 187, t: 4.5, ac: '33', pack: 2.105, decors: VINYL, patterns: STRAIGHT, bevel: 2 },
  // Egger
  { id: 'egger_classic8', brand: 'Egger', series: 'PRO Classic 8 mm', type: 'laminat', l: 1292, w: 193, t: 8, ac: 'AC4', pack: 1.995, decors: EGGER_PRO, patterns: STRAIGHT, bevel: 4 },
  { id: 'egger_classic10', brand: 'Egger', series: 'PRO Classic 10 mm', type: 'laminat', l: 1292, w: 193, t: 10, ac: 'AC4', pack: 1.745, decors: EGGER_PRO, patterns: STRAIGHT, bevel: 4 },
  { id: 'egger_large', brand: 'Egger', series: 'PRO Large 8 mm', type: 'laminat', l: 1292, w: 246, t: 8, ac: 'AC4', pack: 1.907, decors: EGGER_PRO, patterns: STRAIGHT, bevel: 4 },
  { id: 'egger_kingsize', brand: 'Egger', series: 'PRO Kingsize 8 mm', type: 'laminat', l: 1291, w: 327, t: 8, ac: 'AC4', pack: 2.533, decors: [...EGGER_PRO, ...STONE], patterns: STRAIGHT, bevel: 4 },
  // Krono Original (Swiss Krono / Kronopol)
  { id: 'krono_variostep', brand: 'Krono Original', series: 'Variostep Classic', type: 'laminat', l: 1285, w: 192, t: 8, ac: 'AC4', pack: 2.22, decors: KRONO_VARIO, patterns: STRAIGHT, bevel: 4 },
  { id: 'krono_supernatural', brand: 'Krono Original', series: 'Super Natural Classic', type: 'laminat', l: 1285, w: 192, t: 8, ac: 'AC4', pack: 2.22, decors: KRONO_SN, patterns: STRAIGHT, bevel: 4 },
  { id: 'krono_herringbone', brand: 'Krono Original', series: 'Herringbone 8 (jodełka)', type: 'laminat', l: 630, w: 126, t: 8, ac: 'AC5', pack: 1.27, decors: KRONO_HB, patterns: HB, bevel: 2, ab: true, check: true, water: true },
  // Kronospan
  { id: 'kronospan_forte', brand: 'Kronospan', series: 'Forte Classic', type: 'laminat', l: 1380, w: 193, t: 8, ac: 'AC4', pack: 2.131, decors: WOOD_ALL, patterns: STRAIGHT, bevel: 4, check: true },
  // Barlinek
  { id: 'barlinek_pure', brand: 'Barlinek', series: 'Pure Line Grande 180', type: 'deska', l: 2200, w: 180, t: 14, ac: 'lakier/olej', pack: 2.77, decors: BARLINEK_PURE, patterns: STRAIGHT, bevel: 2 },
  { id: 'barlinek_senses', brand: 'Barlinek', series: 'Senses 207', type: 'deska', l: 2200, w: 207, t: 14, ac: 'lakier/olej', pack: 2.73, decors: BARLINEK_SENSES, patterns: STRAIGHT, bevel: 2, check: true },
  { id: 'barlinek_jodla', brand: 'Barlinek', series: 'Jodła 1L 625×110', type: 'deska', l: 625, w: 110, t: 14, ac: 'lakier/olej', pack: 1.1, decors: WOOD_PREMIUM, patterns: HB, bevel: 2, ab: true, glue: true, check: true },
  { id: 'barlinek_hb130', brand: 'Barlinek', series: 'Jodełka klasyczna 130', type: 'deska', l: 650, w: 130, t: 14, ac: 'lakier/olej', pack: 1.18, decors: BARLINEK_HB, patterns: HB, bevel: 2, ab: true, glue: true, check: true },
  { id: 'barlinek_ch130', brand: 'Barlinek', series: 'Jodełka francuska 130', type: 'deska', l: 650, w: 130, t: 14, ac: 'lakier/olej', pack: 1.18, decors: BARLINEK_CH, patterns: ['chevron'], bevel: 2, ab: true, glue: true, check: true },
  // Arbiton / Tarkett – winyl
  { id: 'arbiton_amaron', brand: 'Arbiton', series: 'Amaron Wood (SPC)', type: 'winyl', l: 1511, w: 229, t: 5, ac: '33', pack: 2.08, decors: ARBITON_WOOD, patterns: STRAIGHT, bevel: 2, water: true },
  { id: 'arbiton_amaron_hb', brand: 'Arbiton', series: 'Amaron Herringbone (SPC)', type: 'winyl', l: 592, w: 148, t: 5, ac: '33', pack: 1.4, decors: ARBITON_HB, patterns: HB, bevel: 1, ab: true, check: true, water: true },
  { id: 'arbiton_amaron_ch', brand: 'Arbiton', series: 'Amaron Chevron (SPC)', type: 'winyl', l: 600, w: 120, t: 5, ac: '33', pack: 1.15, decors: ARBITON_CH, patterns: ['chevron'], bevel: 1, ab: true, check: true, water: true },
  { id: 'tarkett_starfloor', brand: 'Tarkett', series: 'Starfloor Click 55', type: 'winyl', l: 1211, w: 190.5, t: 4.5, ac: '33', pack: 1.61, decors: VINYL, patterns: STRAIGHT, bevel: 1 },
  // Uniwersalne – do własnych wymiarów
  { id: 'uni_laminat', brand: 'Uniwersalne', series: 'Panel laminowany 1380×193', type: 'laminat', l: 1380, w: 193, t: 8, ac: 'AC4', pack: 2.131, decors: WOOD_ALL, patterns: STRAIGHT, bevel: 4 },
  { id: 'uni_spc', brand: 'Uniwersalne', series: 'Winyl SPC 1220×180', type: 'winyl', l: 1220, w: 180, t: 5, ac: '33', pack: 2.196, decors: VINYL, patterns: STRAIGHT, bevel: 1 },
  { id: 'uni_hb', brand: 'Uniwersalne', series: 'Jodełka klasyczna 600×120', type: 'laminat', l: 600, w: 120, t: 8, ac: 'AC4', pack: 1.008, decors: WOOD_ALL, patterns: HB, bevel: 2, ab: true },
  { id: 'uni_chevron', brand: 'Uniwersalne', series: 'Jodełka francuska 45°', type: 'deska', l: 600, w: 120, t: 14, ac: 'lakier', pack: 1.008, decors: WOOD_PREMIUM, patterns: ['chevron'], bevel: 2, ab: true },
  { id: 'uni_tile', brand: 'Uniwersalne', series: 'Płytka winylowa 600×600', type: 'plytki_winyl', l: 600, w: 600, t: 5, ac: '33', pack: 1.8, decors: STONE, patterns: ['stack', 'half'], bevel: 1 },
];

export const PATTERNS = {
  practical: { name: T("Z odpadu (metoda montera)"), short: T("Z odpadu"), desc: T("Odcięty kawałek z końca rzędu zaczyna następny rząd – najmniej odpadu, naturalny wygląd.") },
  half: { name: T("Przesunięcie o 1/2"), short: '1/2', desc: T("Klasyczny „mur” – łączenia co drugi rząd w jednej linii.") },
  third: { name: T("Przesunięcie o 1/3"), short: '1/3', desc: T("Schodkowe przesunięcie o 1/3 długości – spokojny, regularny rysunek.") },
  random: { name: T("Losowe przesunięcie"), short: T("Losowo"), desc: T("Nieregularne łączenia (z zachowaniem min. przesunięcia) – wygląd deski litej.") },
  stack: { name: T("Na równo (bez przesunięcia)"), short: T("Na równo"), desc: T("Łączenia w jednej linii – stosowane dla płytek.") },
  herringbone: { name: T("Jodełka klasyczna"), short: T("Jodełka"), desc: T("Klepki A/B pod kątem 90° do siebie, układane w zygzak.") },
  herringbone_double: { name: T("Jodełka podwójna"), short: T("Jodełka ×2"), desc: T("Po dwie klepki obok siebie – szerszy, wyrazisty zygzak.") },
  chevron: { name: T("Jodełka francuska (chevron 45°)"), short: T("Chevron"), desc: T("Klepki ze ściętymi końcami tworzące ciągłą strzałkę.") },
};

export function productById(id, custom = []) {
  return PRODUCTS.find((p) => p.id === id) || custom.find((p) => p.id === id) || PRODUCTS[0];
}
export function decorById(id) { return DECORS[id] || DECORS.dab_naturalny; }
/** Kolory do wyboru dla produktu: dekory producenta + kolory ogólne (gdy dekoru nie ma w bazie). */
export const decorAllowed = (product, id) => !!DECORS[id] && (product.decors.includes(id) || !isRealDecor(id));
export const pcsPerPack = (p) => Math.max(1, Math.round((p.pack * 1e6) / (p.l * p.w)));

// ---------------- MEBLE ----------------
// w = szerokość (oś X), d = głębokość (oś Y), h = wysokość; cm
export const FURNITURE = [
  { type: 'sofa', name: T("Sofa 3-osobowa"), cat: T("Salon"), w: 220, d: 95, h: 85, color: '#7d8a99' },
  { type: 'corner', name: T("Narożnik"), cat: T("Salon"), w: 270, d: 180, h: 85, color: '#8b8f86' },
  { type: 'armchair', name: T("Fotel"), cat: T("Salon"), w: 85, d: 85, h: 85, color: '#b0846a' },
  { type: 'coffee', name: T("Stolik kawowy"), cat: T("Salon"), w: 110, d: 60, h: 42, color: '#3d3a36' },
  { type: 'tv', name: T("Szafka RTV + TV"), cat: T("Salon"), w: 180, d: 40, h: 50, color: '#2f2f2f' },
  { type: 'shelf', name: T("Regał na książki"), cat: T("Salon"), w: 100, d: 35, h: 200, color: '#f0ebe3' },
  { type: 'rug', name: T("Dywan"), cat: T("Salon"), w: 200, d: 300, h: 1, color: '#c9b8a3' },
  { type: 'plant', name: T("Roślina w donicy"), cat: T("Salon"), w: 50, d: 50, h: 130, color: '#4f7a46' },
  { type: 'floor_lamp', name: T("Lampa stojąca"), cat: T("Salon"), w: 40, d: 40, h: 165, color: '#efe6d6' },
  { type: 'pouf', name: T("Pufa"), cat: T("Salon"), w: 50, d: 50, h: 42, color: '#b0846a' },
  { type: 'lowboard', name: T("Komoda RTV niska"), cat: T("Salon"), w: 200, d: 42, h: 45, color: '#ede8df' },
  { type: 'tv_wall', name: T("Telewizor na ścianie"), cat: T("Salon"), w: 145, d: 8, h: 83, color: '#1b1b1b', elev: 95 },
  { type: 'side_table', name: T("Stolik pomocniczy"), cat: T("Salon"), w: 45, d: 45, h: 50, color: '#9c7451' },
  { type: 'ficus', name: T("Fikus"), cat: T("Salon"), w: 70, d: 70, h: 180, color: '#4a7040' },
  { type: 'fireplace', name: T("Kominek"), cat: T("Salon"), w: 130, d: 40, h: 110, color: '#e9e4dc' },
  { type: 'piano', name: T("Pianino"), cat: T("Salon"), w: 150, d: 60, h: 120, color: '#1c1a19' },
  { type: 'curtains', name: T("Zasłony"), cat: T("Salon"), w: 240, d: 14, h: 250, color: '#cbbfae' },
  { type: 'picture', name: T("Obraz"), cat: T("Salon"), w: 90, d: 4, h: 65, color: '#c98a62', elev: 130 },
  { type: 'table', name: T("Stół"), cat: T("Jadalnia"), w: 160, d: 90, h: 76, color: '#9c7451' },
  { type: 'chair', name: T("Krzesło"), cat: T("Jadalnia"), w: 45, d: 50, h: 90, color: '#2f2f2f' },
  { type: 'chair_uph', name: T("Krzesło tapicerowane"), cat: T("Jadalnia"), w: 50, d: 56, h: 86, color: '#8a9a8c' },
  { type: 'table_round', name: T("Stół okrągły"), cat: T("Jadalnia"), w: 110, d: 110, h: 76, color: '#a6825e' },
  { type: 'bench', name: T("Ławka"), cat: T("Jadalnia"), w: 140, d: 38, h: 46, color: '#a6825e' },
  { type: 'sideboard', name: T("Witryna"), cat: T("Jadalnia"), w: 100, d: 42, h: 195, color: '#ede8df' },
  { type: 'bed', name: T("Łóżko 160×200"), cat: T("Sypialnia"), w: 170, d: 215, h: 100, color: '#d9d2c5' },
  { type: 'bed_single', name: T("Łóżko 90×200"), cat: T("Sypialnia"), w: 100, d: 210, h: 90, color: '#d9d2c5' },
  { type: 'nightstand', name: T("Szafka nocna"), cat: T("Sypialnia"), w: 50, d: 40, h: 50, color: '#f0ebe3' },
  { type: 'wardrobe', name: T("Szafa"), cat: T("Sypialnia"), w: 200, d: 60, h: 220, color: '#ede8df' },
  { type: 'dresser', name: T("Komoda"), cat: T("Sypialnia"), w: 120, d: 45, h: 85, color: '#ede8df' },
  { type: 'ward_slide', name: T("Szafa przesuwna z lustrem"), cat: T("Sypialnia"), w: 240, d: 65, h: 240, color: '#ede8df' },
  { type: 'dressing', name: T("Toaletka"), cat: T("Sypialnia"), w: 100, d: 45, h: 140, color: '#f0ebe3' },
  { type: 'bunk', name: T("Łóżko piętrowe"), cat: T("Sypialnia"), w: 100, d: 210, h: 165, color: '#c7a57d' },
  { type: 'crib', name: T("Łóżeczko dziecięce"), cat: T("Sypialnia"), w: 125, d: 65, h: 90, color: '#f0ebe3' },
  { type: 'desk', name: T("Biurko"), cat: T("Biuro"), w: 140, d: 70, h: 75, color: '#a6825e' },
  { type: 'office_chair', name: T("Krzesło biurowe"), cat: T("Biuro"), w: 60, d: 60, h: 110, color: '#2b2b2b' },
  { type: 'office_shelf', name: T("Regał na dokumenty"), cat: T("Biuro"), w: 80, d: 38, h: 185, color: '#ede8df' },
  { type: 'kitchen', name: T("Szafki kuchenne dolne"), cat: T("Kuchnia"), w: 240, d: 60, h: 90, color: '#e9e6e0' },
  { type: 'k_sink', name: T("Szafka zlewozmywakowa"), cat: T("Kuchnia"), w: 80, d: 60, h: 90, color: '#e9e6e0' },
  { type: 'k_drawers', name: T("Szafka z szufladami"), cat: T("Kuchnia"), w: 60, d: 60, h: 90, color: '#e9e6e0' },
  { type: 'k_oven', name: T("Szafka z piekarnikiem i płytą"), cat: T("Kuchnia"), w: 60, d: 60, h: 90, color: '#e9e6e0' },
  { type: 'k_dish', name: T("Zmywarka w zabudowie"), cat: T("Kuchnia"), w: 60, d: 60, h: 90, color: '#e9e6e0' },
  { type: 'k_corner', name: T("Szafka narożna dolna"), cat: T("Kuchnia"), w: 90, d: 90, h: 90, color: '#e9e6e0' },
  { type: 'k_wall', name: T("Szafki kuchenne górne"), cat: T("Kuchnia"), w: 240, d: 35, h: 72, color: '#e9e6e0', elev: 145 },
  { type: 'k_wall_glass', name: T("Szafka górna z witryną"), cat: T("Kuchnia"), w: 80, d: 35, h: 72, color: '#e9e6e0', elev: 145 },
  { type: 'k_wall_corner', name: T("Szafka narożna górna"), cat: T("Kuchnia"), w: 65, d: 65, h: 72, color: '#e9e6e0', elev: 145 },
  { type: 'k_shelves', name: T("Półki kuchenne"), cat: T("Kuchnia"), w: 100, d: 24, h: 64, color: '#a6825e', elev: 145 },
  { type: 'k_hood', name: T("Okap"), cat: T("Kuchnia"), w: 60, d: 48, h: 90, color: '#c9ccce', elev: 160 },
  { type: 'k_tall_oven', name: T("Słupek z piekarnikiem i mikrofalówką"), cat: T("Kuchnia"), w: 60, d: 60, h: 217, color: '#e9e6e0' },
  { type: 'k_tall', name: T("Słupek kuchenny"), cat: T("Kuchnia"), w: 60, d: 60, h: 217, color: '#e9e6e0' },
  { type: 'k_fridge', name: T("Lodówka w zabudowie"), cat: T("Kuchnia"), w: 60, d: 60, h: 217, color: '#e9e6e0' },
  { type: 'stove', name: T("Kuchenka wolnostojąca"), cat: T("Kuchnia"), w: 60, d: 60, h: 86, color: '#f2f3f4' },
  { type: 'fridge', name: T("Lodówka"), cat: T("Kuchnia"), w: 60, d: 65, h: 185, color: '#d9dcdf' },
  { type: 'fridge_sbs', name: T("Lodówka dwudrzwiowa"), cat: T("Kuchnia"), w: 91, d: 72, h: 178, color: '#c9ccce' },
  { type: 'island', name: T("Wyspa kuchenna"), cat: T("Kuchnia"), w: 180, d: 90, h: 90, color: '#e9e6e0' },
  { type: 'bar_stool', name: T("Hoker"), cat: T("Kuchnia"), w: 44, d: 46, h: 95, color: '#8b8f86' },
  { type: 'hall_rack', name: T("Wieszak z siedziskiem"), cat: T("Przedpokój"), w: 100, d: 38, h: 200, color: '#a6825e' },
  { type: 'shoe_cab', name: T("Szafka na buty"), cat: T("Przedpokój"), w: 80, d: 26, h: 105, color: '#ede8df' },
  { type: 'mirror', name: T("Lustro stojące"), cat: T("Przedpokój"), w: 60, d: 35, h: 170, color: '#9c7451' },
  { type: 'bathtub', name: T("Wanna"), cat: T("Łazienka"), w: 170, d: 75, h: 58, color: '#f7f7f7' },
  { type: 'tub_free', name: T("Wanna wolnostojąca"), cat: T("Łazienka"), w: 170, d: 80, h: 58, color: '#f7f7f7' },
  { type: 'walkin', name: T("Prysznic walk-in"), cat: T("Łazienka"), w: 120, d: 90, h: 200, color: '#f7f7f7' },
  { type: 'vanity', name: T("Umywalka z szafką"), cat: T("Łazienka"), w: 80, d: 46, h: 85, color: '#f7f7f7' },
  { type: 'vanity2', name: T("Umywalka podwójna z szafką"), cat: T("Łazienka"), w: 130, d: 48, h: 85, color: '#f7f7f7' },
  { type: 'bath_tall', name: T("Słupek łazienkowy"), cat: T("Łazienka"), w: 35, d: 32, h: 160, color: '#c39c72', elev: 25 },
  { type: 'wc', name: T("WC"), cat: T("Łazienka"), w: 38, d: 60, h: 80, color: '#f7f7f7' },
  { type: 'bidet', name: T("Bidet"), cat: T("Łazienka"), w: 37, d: 54, h: 42, color: '#f7f7f7' },
  { type: 'towel_rail', name: T("Grzejnik łazienkowy"), cat: T("Łazienka"), w: 50, d: 12, h: 120, color: '#f2f3f4', elev: 50 },
  { type: 'shower', name: T("Kabina prysznicowa"), cat: T("Łazienka"), w: 90, d: 90, h: 200, color: '#f7f7f7' },
  { type: 'washer', name: T("Pralka"), cat: T("Łazienka"), w: 60, d: 55, h: 85, color: '#f2f3f4' },
  { type: 'laundry', name: T("Pralka i suszarka w słupku"), cat: T("Łazienka"), w: 60, d: 60, h: 172, color: '#f2f3f4' },
];
/** Wysokość spodu mebla nad podłogą (cm): szafki wiszące, obraz, okap; f.elev = ustawione ręcznie. */
export const furnElev = (f) => f.elev ?? furnitureDef(f.type).elev ?? 0;
export const furnitureDef = (type) => FURNITURE.find((f) => f.type === type) || FURNITURE[0];

// ---------------- DRZWI ----------------
// Polskie wymiary drzwi wewnętrznych: skrzydło (mm) i orientacyjny otwór w murze pod ościeżnicę regulowaną (cm).
/**
 * Zalecenia montażowe producentów (panele w rzędach).
 * stagger – min. przesunięcie łączeń czołowych w sąsiednich rzędach [cm]
 * minPiece – min. długość kawałka na początku/końcu rzędu [cm]
 * minRow – min. szerokość skrajnego rzędu [cm]
 * ok – które wartości potwierdzono w instrukcji producenta; pozostałe to wartości typowe.
 */
export const INSTALL_RULES = {
  'Quick-Step': { stagger: 30, minPiece: 30, minRow: 5, ok: ['stagger'], src: T("Instrukcja montażu Quick-Step: łączenia czołowe kolejnych rzędów przesunięte min. 30 cm.") },
  'Krono Original': { stagger: 30, minPiece: 30, minRow: 5, ok: ['stagger', 'minPiece', 'minRow'], src: T("Krono Original (1clic 2go / Twin Clic): przesunięcie łączeń min. 30 cm, nowy rząd zaczynać resztą ≥ 30 cm; skrajny rząd węższy niż 5 cm – rozłożyć symetrycznie.") },
  Kronospan: { stagger: 30, minPiece: 30, minRow: 5, ok: ['stagger', 'minRow'], src: T("Kronospan: przesunięcie łączeń min. 30 cm; pierwszy rząd < 5 cm – podzielić symetrycznie z ostatnim.") },
  Arbiton: { stagger: 30, minPiece: 30, minRow: 10, ok: ['stagger', 'minRow'], src: T("Arbiton Amaron: łączenia poprzeczne przesunięte min. 30 cm, skrajne rzędy min. 10 cm szerokości.") },
  Tarkett: { stagger: 30, minPiece: 30, minRow: 5, ok: ['stagger'], src: T("Tarkett Starfloor Click 55: łączenia czołowe przesunięte min. 30 cm.") },
  Egger: { stagger: 30, minPiece: 30, minRow: 5, ok: [], src: T("Wartości typowe – sprawdź ulotkę montażową w paczce (Egger podaje zasady osobno dla systemu CLIC it! / JUST clic!).") },
  Barlinek: { stagger: 30, minPiece: 30, minRow: 5, ok: [], src: T("Wartości typowe – sprawdź instrukcję montażu Barlinek dla danej kolekcji (deska warstwowa).") },
};
export const RULES_DEFAULT = { stagger: 30, minPiece: 30, minRow: 5, ok: [], src: T("Wartości typowe dla paneli – obowiązuje instrukcja producenta z paczki.") };
export const RULE_NAMES = { stagger: T("przesunięcie łączeń"), minPiece: T("min. kawałek"), minRow: T("skrajny rząd") };

/** Zalecenia montażowe dla produktu (własny produkt: wg marki, jeśli znana). */
export function installRules(product) {
  const base = (product && INSTALL_RULES[product.brand]) || RULES_DEFAULT;
  return { brand: product && INSTALL_RULES[product.brand] ? product.brand : null, ...base, ...(product?.rules || {}) };
}

export const DOOR_SIZES = {
  60: { leaf: 644, holeW: [70, 72] },
  70: { leaf: 744, holeW: [80, 82] },
  80: { leaf: 844, holeW: [90, 92] },
  90: { leaf: 944, holeW: [100, 102] },
  100: { leaf: 1044, holeW: [110, 112] },
};
export const DOOR_LEAF_H = 2040; // mm
export const DOOR_HOLE_H = [207, 209]; // cm od poziomu gotowej podłogi
export const FRAME_RANGES = [[75, 95], [95, 115], [115, 135], [135, 155], [155, 175], [175, 195], [195, 215], [215, 235], [235, 255], [255, 275], [275, 295], [295, 315]];
export const LOCK_TYPES = { klucz: T("Zamek na klucz"), wc: T("Blokada WC"), wkladka: T("Wkładka patentowa"), brak: T("Bez zamka (zatrzask)") };

export function frameRangeFor(wallMm) {
  const r = FRAME_RANGES.find(([a, b]) => wallMm >= a && wallMm <= b);
  return r ? t("{0}–{1} mm", r[0], r[1]) : (wallMm < 75 ? t("ościeżnica stała / niestandard") : t("na zamówienie (>315 mm)"));
}
