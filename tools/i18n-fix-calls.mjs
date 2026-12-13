// Opakowuje w t() literały w wywołaniach toggle/L/C/sel/select/cls (pominięte przez główny skrypt).
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';
import MagicString from 'magic-string';

const APPLY = process.argv.includes('--apply');
const NAMES = new Set(['toggle', 'L', 'C', 'sel', 'select', 'cls']);
const VISIBLE = /[A-Za-ząćęłńóśźżĄĆĘŁŃÓŚŹŻ]{2}/;
const IDENT = /^[a-z0-9_\-.:\/#@?=&%,+*]+$/;
for (const f of readdirSync('src').filter((x) => x.endsWith('.js') && x !== 'i18n.js')) {
  const src = readFileSync(`src/${f}`, 'utf8');
  if (!/from '\.\/i18n\.js'/.test(src)) continue;
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  const ms = new MagicString(src);
  let n = 0;
  walk.simple(ast, {
    CallExpression(c) {
      if (c.callee.type !== 'Identifier' || !NAMES.has(c.callee.name)) return;
      for (const a of c.arguments) {
        if (a.type !== 'Literal' || typeof a.value !== 'string') continue;
        if (!VISIBLE.test(a.value) || IDENT.test(a.value) || /^[a-z]+[A-Z]\w*$/.test(a.value) || /[<>]/.test(a.value)) continue;
        console.log(`${f}:${a.loc.start.line}  ${c.callee.name}(…) ${JSON.stringify(a.value).slice(0, 80)}`);
        ms.overwrite(a.start, a.end, `t(${JSON.stringify(a.value)})`); n++;
      }
    },
  });
  if (APPLY && n) writeFileSync(`src/${f}`, ms.toString());
}
