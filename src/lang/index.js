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

export const uk = {};
export const en = {};
for (const [pl, u, e] of [...d1, ...d2, ...d3, ...d4, ...d5, ...d6, ...d7, ...d8, ...d9, ...d10, ...d11, ...d12]) { uk[pl] = u; en[pl] = e; }