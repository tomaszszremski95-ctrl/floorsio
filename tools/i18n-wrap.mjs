// Owija teksty widoczne dla użytkownika funkcją tłumaczącą (na drzewie składni, nie przez zamianę tekstu).
//   node tools/i18n-wrap.mjs --report   – lista kandydatów (bez zmian w plikach)
//   node tools/i18n-wrap.mjs --apply    – zapis zmian
//   node tools/i18n-wrap.mjs --keys     – zbiera klucze t()/T()/plural() do tools/i18n-keys.json
// W funkcjach: t('tekst {0}', a) – tłumaczone w chwili wywołania.
// Poza funkcjami (stałe modułu): T('tekst') – obiekt tłumaczący się przy każdym użyciu (np. w języku dokumentów).
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

const MODE = process.argv[2] || '--report';
const ONLY = process.argv[3];
const SKIP_FILES = new Set(['i18n.js', 'theme.js', 'geom.js', 'charts.js', 'textures.js', 'view3d.js', 'furniture3d.js', 'apartment.js', 'place.js']);
const files = readdirSync('src').filter((f) => f.endsWith('.js') && !SKIP_FILES.has(f) && (!ONLY || f === ONLY));

const VISIBLE = /[A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ]{2}/;
const PL = /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/;
const IDENT = /^[a-z0-9_\-.:\/#@?=&%,+*]+$/; // klucze danych, klasy, adresy
const SKIP_CALLS = new Set(['querySelector', 'querySelectorAll', 'getElementById', 'addEventListener', 'removeEventListener', 'getItem', 'setItem', 'removeItem',
  'startsWith', 'endsWith', 'indexOf', 'lastIndexOf', 'split', 'replace', 'replaceAll', 'match', 'test', 'createElement', 'createElementNS', 'setAttribute', 'getAttribute', 'removeAttribute',
  'toggle', 'contains', 'matches', 'closest', 'fetch', 'api', 'toLocaleDateString', 'toLocaleString', 'toLocaleTimeString', 'toFixed', 'icon', 'emit', 'postMessage', 'plural',
  'require', 'Error_', 'padStart', 'padEnd', 'localeCompare', 'getContext', 'toDataURL', 'toBlob', 'canvasToBlob', 'Blob', 'File', 'saveFile_', 'getPropertyValue', 'setProperty', 'Event', 'CustomEvent',
  'evaluateJavascript', 'decorById', 'productById', 'furnitureDef', 'sel', 'select', 'cls', 'L', 'C']);
const SKIP_KEYS = new Set(['class', 'className', 'id', 'type', 'kind', 'key', 'k', 'status', 'tag', 'href', 'src', 'rel', 'target', 'accept', 'inputmode', 'mode', 'method', 'role',
  'style', 'd', 'viewBox', 'fill', 'stroke', 'lang', 'autocomplete', 'base', 'grain', 'color', 'font', 'icon', 'ic', 'unit_', 'value', 'pattern', 'productId', 'decorId', 'svc', 'chr', 'for', 'htmlFor', 'brand', 'series', 'ac', 'producer', 'model', 'method', 'mime']);

let total = 0;
const allKeys = new Map();
const report = [];

for (const f of files) {
  const path = `src/${f}`;
  const src = readFileSync(path, 'utf8');
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  const cands = [];
  const lineOf = (n) => n.loc.start.line;

  if (MODE === '--keys') {
    walk.simple(ast, {
      CallExpression(n) {
        const name = n.callee.type === 'Identifier' ? n.callee.name : n.callee.property?.name;
        const args = name === 't' || name === 'T' ? [n.arguments[0]] : name === 'plural' ? n.arguments.slice(1, 4) : [];
        for (const a of args) if (a && a.type === 'Literal' && typeof a.value === 'string') addKey(a.value, `${f}:${lineOf(a)}`);
      },
    });
    continue;
  }

  walk.fullAncestor(ast, (node, _st, anc) => {
    if (node.type !== 'Literal' && node.type !== 'TemplateLiteral') return;
    if (node.type === 'Literal' && (typeof node.value !== 'string' || node.regex)) return;
    const parent = anc[anc.length - 2];
    const text = node.type === 'Literal' ? node.value : node.quasis.map((q) => q.value.cooked).join('');
    if (!VISIBLE.test(text)) return;
    if (/[<>]/.test(text) && /<\/?[a-z][\s\S]*>/i.test(text)) { report.push(`${f}:${lineOf(node)}  [HTML – ręcznie] ${text.slice(0, 70).replace(/\n/g, ' ')}`); return; }
    if (IDENT.test(text)) return;
    if (/^(rgba?|hsla?|linear-gradient|radial-gradient|url)\(|^#[0-9a-f]{3,8}$|^\d|px\b.*;|^[\w-]+:[\w-]|^[A-Z;=]+:|^&\w+;$|^[a-z]+[A-Z][A-Za-z0-9]*$|^(GET|POST|PUT|DELETE|PATCH|Bearer ?|Authorization|Content-Type)$/.test(text)) return;
    if (!parent) return;
    // gdzie stoi literał
    if (parent.type === 'ImportDeclaration' || parent.type === 'ExportNamedDeclaration' || parent.type === 'ExportAllDeclaration' || parent.type === 'ImportExpression') return;
    if (parent.type === 'Property' && parent.key === node && !parent.computed) return;
    if (parent.type === 'Property' && parent.value === node) {
      const kn = parent.key.name ?? parent.key.value;
      if (SKIP_KEYS.has(kn) || /^(data-|aria-hidden)/.test(String(kn))) return;
    }
    if (parent.type === 'MemberExpression') return; // 'abc'.indexOf(...), obj['klucz']
    if (parent.type === 'BinaryExpression' && /^(===|!==|==|!=|in|instanceof)$/.test(parent.operator)) return;
    if (parent.type === 'SwitchCase' && parent.test === node) return;
    if (parent.type === 'TaggedTemplateExpression') return;
    if ((parent.type === 'CallExpression' || parent.type === 'NewExpression') && parent.arguments.includes(node)) {
      const c = parent.callee;
      const name = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' ? (c.property.name ?? c.property.value) : '';
      if (SKIP_CALLS.has(name)) return;
      if (name === 'h' && parent.arguments[0] === node) return; // nazwa znacznika
      if (name === 't' || name === 'T') return; // już przetłumaczone
      if (name === 'icLabel' && parent.arguments[0] === node) return;
      if (name === 'includes' && !PL.test(text)) return;
    }
    if (parent.type === 'AssignmentExpression' && parent.right === node && parent.left.type === 'MemberExpression') {
      const pn = parent.left.property.name;
      if (['className', 'id', 'type', 'href', 'src', 'lang', 'cssText', 'fillStyle', 'strokeStyle', 'font', 'textAlign', 'textBaseline', 'lineJoin', 'lineCap', 'globalCompositeOperation', 'hash', 'display'].includes(pn)) return;
    }
    // poza funkcją = stała modułu
    const inFn = anc.some((a) => /Function/.test(a.type));
    // pojedyncze małe słowo z polską literą – zwykle tekst (np. „pół”), ale mogą to być klucze: oznacz do przejrzenia
    const flag = /^[a-ząćęłńóśźż]+$/.test(text) ? ' [SPRAWDŹ]' : '';
    cands.push({ node, inFn, text, flag });
  });

  // tylko najwyżej położone kandydaty (zagnieżdżone obsługuje renderRange)
  cands.sort((a, b) => a.node.start - b.node.start);
  const byStart = cands;
  total += cands.length;
  for (const c of cands) report.push(`${f}:${lineOf(c.node)}${c.inFn ? '' : ' [MODUŁ]'}${c.flag}  ${JSON.stringify(c.text).slice(0, 110)}`);

  if (MODE !== '--apply') continue;

  const keyOf = (c) => (c.node.type === 'Literal' ? c.node.value : c.node.quasis.map((q, i) => q.value.cooked + (i < c.node.expressions.length ? `{${i}}` : '')).join(''));
  function renderRange(s, e) {
    let out = ''; let pos = s;
    for (const c of byStart) {
      if (c.node.start < pos || c.node.end > e || c.node.start < s) continue;
      out += src.slice(pos, c.node.start) + renderCand(c);
      pos = c.node.end;
    }
    return out + src.slice(pos, e);
  }
  function renderCand(c) {
    const fn = c.inFn ? 't' : 'T';
    if (c.node.type === 'Literal') return `${fn}(${JSON.stringify(c.node.value)})`;
    const args = c.node.expressions.map((x) => renderRange(x.start, x.end));
    return `${fn}(${JSON.stringify(keyOf(c))}${args.map((a) => `, ${a}`).join('')})`;
  }
  let out = renderRange(0, src.length);
  if (!/from '\.\/i18n\.js'/.test(out)) {
    // import po ostatnim imporcie
    const lastImport = [...ast.body].filter((n) => n.type === 'ImportDeclaration').pop();
    const at = lastImport ? lastImport.end : 0;
    out = `${out.slice(0, at)}\nimport { t, T } from './i18n.js';${out.slice(at)}`;
  }
  writeFileSync(path, out);
}

function addKey(k, where) { if (!allKeys.has(k)) allKeys.set(k, []); allKeys.get(k).push(where); }

if (MODE === '--keys') {
  const obj = Object.fromEntries([...allKeys.entries()].map(([k, v]) => [k, v.slice(0, 3).join(' ')]));
  writeFileSync('tools/i18n-keys.json', JSON.stringify(obj, null, 1));
  console.log(`kluczy: ${allKeys.size}`);
} else {
  if (MODE === '--report') writeFileSync(process.env.TEMP + '/i18n-report.txt', report.join('\n'));
  console.log(`kandydatów: ${total} w ${files.length} plikach${MODE === '--apply' ? ' – zapisano' : ` (raport: %TEMP%\\i18n-report.txt)`}`);
}
