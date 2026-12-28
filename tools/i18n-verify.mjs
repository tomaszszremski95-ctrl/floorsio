// Sprawdza słowniki: brakujące tłumaczenia, zgodność {0} {1}…, znaki nowej linii, duplikaty, wpisy nieużywane.
import { readFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import d1 from '../src/lang/d1.js';
import d2 from '../src/lang/d2.js';
import d3 from '../src/lang/d3.js';
import d4 from '../src/lang/d4.js';
import d5 from '../src/lang/d5.js';
import d6 from '../src/lang/d6.js';
import d7 from '../src/lang/d7.js';
import d8 from '../src/lang/d8.js';
import d9 from '../src/lang/d9.js';
import d10 from '../src/lang/d10.js';
import d11 from '../src/lang/d11.js';
import d12 from '../src/lang/d12.js';
import d13 from '../src/lang/d13.js';
import d14 from '../src/lang/d14.js';
import { de } from '../src/lang/index.js';

execSync('node tools/i18n-wrap.mjs --keys', { stdio: 'ignore' });
const used = new Set(Object.keys(JSON.parse(readFileSync('tools/i18n-keys.json', 'utf8'))));
const extra = existsSync('tools/i18n-extra.txt') ? readFileSync('tools/i18n-extra.txt', 'utf8').split(/\r?\n/).filter(Boolean) : [];
extra.forEach((k) => used.add(k));
// nazwy własne – celowo bez tłumaczenia
const SAME = /^(Porta|DRE|Pol-Skone|Erkado|Classen|Voster|Intenso|Invado|Radex|Naka|DISTO|GLM|PLR|Bosch|Leica DISTO|Bosch GLM \/ PLR|AC4| SPC|SMS|E-mail|PDF| PDF|WYC\/\{0\}\/\{1\}\/\{2\}|PO\/\{0\}\/\{1\}\/\{2\})$/;

const all = [...d1, ...d2, ...d3, ...d4, ...d5, ...d6, ...d7, ...d8, ...d9, ...d10, ...d11, ...d12, ...d13, ...d14.map((r) => { if (r.length !== 4) throw new Error(`d14: ${r[0]}`); return r.slice(0, 3); })];
const dict = new Map();
let bad = 0;
const ph = (s) => (s.match(/\{\d+\}/g) || []).sort().join(',');
const nl = (s) => (s.match(/\n/g) || []).length;
for (const row of all) {
  const [pl, uk, en] = row;
  if (row.length !== 3 || !uk || !en || !de[pl]) { console.log('NIEPEŁNY:', JSON.stringify(row)); bad++; continue; }
  if (dict.has(pl)) { console.log('DUPLIKAT:', JSON.stringify(pl)); bad++; }
  dict.set(pl, row);
  for (const [lang, s] of [['uk', uk], ['en', en], ['de', de[pl]]]) {
    if (ph(s) !== ph(pl)) { console.log(`ZNACZNIKI ${lang}:`, JSON.stringify(pl), '→', JSON.stringify(s)); bad++; }
    if (nl(s) !== nl(pl)) { console.log(`NOWE LINIE ${lang}:`, JSON.stringify(pl)); bad++; }
    if (/^\s/.test(pl) !== /^\s/.test(s) || /\s$/.test(pl) !== /\s$/.test(s)) { console.log(`SPACJE ${lang}:`, JSON.stringify(pl), '→', JSON.stringify(s)); bad++; }
  }
}
const missing = [...used].filter((k) => !dict.has(k) && !SAME.test(k));
for (const k of missing) console.log('BRAK:', JSON.stringify(k));
const unused = [...dict.keys()].filter((k) => !used.has(k));
console.log(`wpisów: ${dict.size}, używanych kluczy: ${used.size}, brakuje: ${missing.length}, nieużywane: ${unused.length}${unused.length ? ` (${unused.slice(0, 8).map((x) => JSON.stringify(x)).join(', ')}…)` : ''}`);
process.exit(bad || missing.length ? 1 : 0);
