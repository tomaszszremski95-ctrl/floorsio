// Zmienia nazwy lokalnych zmiennych „t” (przesłaniających funkcję tłumaczącą) na „tv” w ich zakresie.
// Wywołania tłumaczenia t("tekst", ...) zostają nietknięte.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import MagicString from 'magic-string';

const NEW = 'tv';
for (const f of readdirSync('src').filter((x) => x.endsWith('.js'))) {
  const src = readFileSync(`src/${f}`, 'utf8');
  if (!/from '\.\/i18n\.js'/.test(src)) continue;
  if (new RegExp(`\\b${NEW}\\b`).test(src)) { console.log(`${f}: już używa „${NEW}” – pomijam`); continue; }
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module' });
  const isTrCall = (c) => c.type === 'CallExpression' && c.callee.type === 'Identifier' && c.callee.name === 't' && c.arguments[0] && c.arguments[0].type === 'Literal' && typeof c.arguments[0].value === 'string';
  // zakresy z lokalnym „t”
  const scopes = [];
  const declares = (pat) => {
    if (!pat) return false;
    if (pat.type === 'Identifier') return pat.name === 't';
    if (pat.type === 'ObjectPattern') return pat.properties.some((p) => declares(p.value || p.argument));
    if (pat.type === 'ArrayPattern') return pat.elements.some((e) => declares(e));
    if (pat.type === 'AssignmentPattern') return declares(pat.left);
    if (pat.type === 'RestElement') return declares(pat.argument);
    return false;
  };
  walk.fullAncestor(ast, (node, _s, anc) => {
    if (/Function/.test(node.type) && node.params.some(declares)) scopes.push(node);
    if (node.type === 'VariableDeclarator' && declares(node.id)) {
      const decl = anc[anc.length - 2];
      const holder = anc[anc.length - 3];
      // for (const t of …) – zakres pętli; zwykła deklaracja – najbliższy blok/funkcja
      if (holder && /^For(Of|In)?Statement$/.test(holder.type) && (holder.left === decl || holder.init === decl)) scopes.push(holder);
      else scopes.push([...anc].reverse().find((a, i) => i > 0 && /BlockStatement|Program|Function/.test(a.type)));
    }
  });
  if (!scopes.length) continue;
  const ms = new MagicString(src);
  let n = 0;
  walk.fullAncestor(ast, (node, _s, anc) => {
    if (node.type !== 'Identifier' || node.name !== 't') return;
    if (!scopes.some((s) => node.start >= s.start && node.end <= s.end)) return;
    const parent = anc[anc.length - 2];
    if (parent && isTrCall(parent) && parent.callee === node) return; // wywołanie tłumaczenia
    if (parent && parent.type === 'MemberExpression' && parent.property === node && !parent.computed) return; // obj.t
    if (parent && parent.type === 'Property' && parent.key === node && !parent.shorthand) return; // { t: … }
    if (parent && parent.type === 'Property' && parent.shorthand) { ms.overwrite(parent.start, parent.end, `t: ${NEW}`); n++; return; }
    if (parent && parent.type === 'ImportSpecifier') return;
    ms.overwrite(node.start, node.end, NEW); n++;
  });
  writeFileSync(`src/${f}`, ms.toString());
  console.log(`${f}: zmieniono ${n} odwołań`);
}
