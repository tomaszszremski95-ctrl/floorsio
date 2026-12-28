// Słowniki: każdy wpis [polski, українська, English]. Brak wpisu = tekst zostaje po polsku (nazwy własne itp.).
import d1 from './d1.js';
import d2 from './d2.js';
import d3 from './d3.js';
import d4 from './d4.js';
import d5 from './d5.js';
import d6 from './d6.js';
import d7 from './d7.js';
import d8 from './d8.js';
import d9 from './d9.js';
import d10 from './d10.js';
import d11 from './d11.js';
import d12 from './d12.js';
import d13 from './d13.js';
import d14 from './d14.js'; // od tego pliku wpisy mają 4 kolumny: [pl, uk, en, de]
// niemiecki dla d1–d13: osobne pliki [polski, Deutsch]
import g1 from './de/p1.js';
import g2 from './de/p2.js';
import g3 from './de/p3.js';
import g4 from './de/p4.js';
import g5 from './de/p5.js';
import g6 from './de/p6.js';

export const uk = {};
export const en = {};
export const de = {};
for (const [pl, u, e] of [...d1, ...d2, ...d3, ...d4, ...d5, ...d6, ...d7, ...d8, ...d9, ...d10, ...d11, ...d12, ...d13, ...d14]) { uk[pl] = u; en[pl] = e; }
for (const [pl, d] of [...g1, ...g2, ...g3, ...g4, ...g5, ...g6]) de[pl] = d;
for (const [pl, , , d] of d14) de[pl] = d;
