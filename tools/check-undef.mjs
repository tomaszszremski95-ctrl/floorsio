// Szuka nazw używanych w src/*.js, które nigdzie w pliku nie są zadeklarowane ani nie są globalne (np. zgubione „const x =”).
import { readFileSync, readdirSync } from 'node:fs';
import * as acorn from 'acorn';
import * as walk from 'acorn-walk';

const GLOBALS = new Set(Object.getOwnPropertyNames(globalThis).concat(['window', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage', 'history', 'fetch', 'alert', 'confirm', 'prompt',
  'requestAnimationFrame', 'cancelAnimationFrame', 'getComputedStyle', 'matchMedia', 'Image', 'Blob', 'File', 'FileReader', 'URL', 'URLSearchParams', 'FormData', 'HTMLElement', 'Element', 'DocumentFragment', 'Node', 'NodeFilter',
  'Event', 'CustomEvent', 'KeyboardEvent', 'DOMParser', 'XMLSerializer', 'indexedDB', 'IDBKeyRange', 'crypto', 'performance', 'screen', 'devicePixelRatio', 'innerWidth', 'innerHeight', 'scrollX', 'scrollY',
  'speechSynthesis', 'SpeechSynthesisUtterance', 'webkitSpeechRecognition', 'SpeechRecognition', 'ResizeObserver', 'IntersectionObserver', 'MutationObserver', 'Path2D', 'OffscreenCanvas', 'ImageData',
  'createImageBitmap', 'CanvasRenderingContext2D', 'WebGLRenderingContext', 'AbortController', 'Response', 'Request', 'Headers', 'TextEncoder', 'TextDecoder', 'Notification', 'caches', 'self', 'open', 'print',
  'arguments', 'undefined', 'BroadcastChannel', 'DOMMatrix', 'DOMRect', 'PointerEvent', 'TouchEvent', 'MouseEvent', 'WheelEvent', 'ClipboardItem', 'HTMLCanvasElement', 'HTMLImageElement', 'HTMLInputElement', 'SVGElement', 'queueMicrotask', 'structuredClone', 'scrollTo', 'visualViewport', 'outerWidth', 'onload', 'top', 'parent', 'frames', 'name', 'status', 'event', 'origin']));
let bad = 0;
for (const f of readdirSync('src').filter((x) => x.endsWith('.js'))) {
  const src = readFileSync(`src/${f}`, 'utf8');
  const ast = acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  const declared = new Set();
  const addPat = (p) => {
    if (!p) return;
    if (p.type === 'Identifier') declared.add(p.name);
    else if (p.type === 'ObjectPattern') p.properties.forEach((q) => addPat(q.type === 'RestElement' ? q.argument : q.value));
    else if (p.type === 'ArrayPattern') p.elements.forEach(addPat);
    else if (p.type === 'AssignmentPattern') addPat(p.left);
    else if (p.type === 'RestElement') addPat(p.argument);
  };
  walk.full(ast, (n) => {
    if (n.type === 'VariableDeclarator') addPat(n.id);
    else if (/Function/.test(n.type)) { if (n.id) declared.add(n.id.name); n.params.forEach(addPat); }
    else if (n.type === 'ClassDeclaration' || n.type === 'ClassExpression') { if (n.id) declared.add(n.id.name); }
    else if (n.type === 'ImportSpecifier' || n.type === 'ImportDefaultSpecifier' || n.type === 'ImportNamespaceSpecifier') declared.add(n.local.name);
    else if (n.type === 'CatchClause') addPat(n.param);
  });
  const seen = new Set();
  walk.fullAncestor(ast, (n, _s, anc) => {
    if (n.type !== 'Identifier') return;
    const p = anc[anc.length - 2];
    if (p && ((p.type === 'MemberExpression' && p.property === n && !p.computed) || (p.type === 'Property' && p.key === n && !p.computed && !p.shorthand) || (p.type === 'MethodDefinition' && p.key === n) || (p.type === 'PropertyDefinition' && p.key === n)
      || p.type === 'LabeledStatement' || p.type === 'BreakStatement' || p.type === 'ContinueStatement' || p.type === 'ExportSpecifier' || p.type === 'MetaProperty')) return;
    if (declared.has(n.name) || GLOBALS.has(n.name) || seen.has(n.name)) return;
    seen.add(n.name); bad++;
    console.log(`${f}:${n.loc.start.line}  ${n.name}`);
  });
}
console.log(bad ? `niezdefiniowane: ${bad}` : 'OK – brak niezdefiniowanych nazw');
process.exit(bad ? 1 : 0);
