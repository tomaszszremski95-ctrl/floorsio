// Sprawdza, czy wywołania t()/T() nie są przesłonięte lokalną zmienną o tej samej nazwie.
import { readFileSync, readdirSync } from 'node:fs';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

let bad = 0;
for (const f of readdirSync('src').filter((x) => x.endsWith('.js'))) {
  const src = readFileSync(`src/${f}`, 'utf8');
  if (!/from '\.\/i18n\.js'/.test(src)) continue;
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  // zakresy (funkcje / bloki / pętle), w których zadeklarowano t lub T
  const shadows = [];
  const declares = (pat, names) => {
    if (!pat) return;
    if (pat.type === 'Identifier') names.push(pat.name);
    else if (pat.type === 'ObjectPattern') pat.properties.forEach((p) => declares(p.value || p.argument, names));
    else if (pat.type === 'ArrayPattern') pat.elements.forEach((e) => declares(e, names));
    else if (pat.type === 'AssignmentPattern') declares(pat.left, names);
    else if (pat.type === 'RestElement') declares(pat.argument, names);
  };
  walk.fullAncestor(ast, (node, _s, anc) => {
    const names = [];
    let scope = null;
    if (/Function/.test(node.type)) { node.params.forEach((p) => declares(p, names)); scope = node; if (node.id && node.type === 'FunctionDeclaration') { const n = []; declares(node.id, n); if (n.some((x) => x === 't' || x === 'T')) shadows.push({ name: node.id.name, s: (anc[anc.length - 2] || ast).start, e: (anc[anc.length - 2] || ast).end, line: node.loc.start.line }); } }
    if (node.type === 'VariableDeclarator') { declares(node.id, names); scope = [...anc].reverse().find((a, i) => i > 0 && (/Function|BlockStatement|Program|ForStatement|ForOfStatement|ForInStatement/.test(a.type))); }
    if (node.type === 'CatchClause') { declares(node.param, names); scope = node; }
    for (const n of names) if ((n === 't' || n === 'T') && scope) shadows.push({ name: n, s: scope.start, e: scope.end, line: node.loc.start.line });
  });
  walk.simple(ast, {
    CallExpression(c) {
      if (c.callee.type !== 'Identifier' || (c.callee.name !== 't' && c.callee.name !== 'T')) return;
      const sh = shadows.find((s) => s.name === c.callee.name && c.start >= s.s && c.end <= s.e);
      if (sh) { bad++; console.log(`${f}:${c.loc.start.line}  ${c.callee.name}() przesłonięte (deklaracja w linii ${sh.line})`); }
    },
  });
}
console.log(bad ? `PROBLEMÓW: ${bad}` : 'OK – brak przesłonięć t()/T()');
