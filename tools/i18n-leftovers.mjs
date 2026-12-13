// Szuka tekstów, które mogły zostać po polsku: literały i szablony `…` z polskimi słowami poza t()/T().
import { readFileSync, readdirSync } from 'node:fs';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

const SKIP = new Set(['i18n.js', 'theme.js', 'geom.js', 'charts.js', 'textures.js', 'view3d.js', 'furniture3d.js', 'apartment.js', 'place.js']);
const WORD = /(^|[^A-Za-z_])(przy|oraz|lub|albo|jest|się|nie|dla|bez|z|od|do|na|w|kg|szt|cm|mm)\s|[ąćęłńóśźż]/i;
for (const f of readdirSync('src').filter((x) => x.endsWith('.js') && !SKIP.has(x))) {
  const src = readFileSync(`src/${f}`, 'utf8');
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  walk.fullAncestor(ast, (node, _s, anc) => {
    const parent = anc[anc.length - 2];
    const inT = anc.some((a) => a.type === 'CallExpression' && a.callee.type === 'Identifier' && (a.callee.name === 't' || a.callee.name === 'T') && a.arguments[0] && node.start >= a.arguments[0].start && node.end <= a.arguments[0].end);
    if (inT) return;
    let text = null;
    if (node.type === 'TemplateLiteral') text = node.quasis.map((q) => q.value.cooked).join('{}');
    else if (node.type === 'Literal' && typeof node.value === 'string') text = node.value;
    else return;
    if (!/[A-Za-ząćęłńóśźż]{3,}/.test(text) || !WORD.test(text)) return;
    if (/<[a-z]|^\s*[.#]?[\w-]+\s*\{|^(data:|https?:|M\d|#)/i.test(text)) return; // HTML/CSS/ścieżki
    if (parent && parent.type === 'ImportDeclaration') return;
    if (node.type === 'Literal' && parent?.type === 'Property' && parent.key === node) return;
    if (anc.some((a) => a.type === 'CallExpression' && a.callee.type === 'MemberExpression' && /^(replace|test|match|split|indexOf|startsWith|includes|querySelector)$/.test(a.callee.property.name))) return;
    if (/^\/\//.test(text)) return;
    console.log(`${f}:${node.loc.start.line}  ${JSON.stringify(text).slice(0, 110)}`);
  });
}
