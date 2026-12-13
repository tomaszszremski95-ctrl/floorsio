// Wstawianie do DOM bez „null” na ekranie: przeglądarka zamienia null/undefined na tekst „null”,
// a w kodzie często piszemy „warunek ? element : null”. Puste elementy po prostu pomijamy.
for (const name of ['append', 'prepend', 'replaceChildren', 'before', 'after']) {
  for (const proto of [Element.prototype, DocumentFragment.prototype]) {
    const orig = proto[name];
    if (typeof orig !== 'function' || orig.__safe) continue;
    const safe = function (...nodes) { return orig.apply(this, nodes.filter((x) => x != null && x !== false)); };
    safe.__safe = true;
    proto[name] = safe;
  }
}
