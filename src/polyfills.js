// Zamienniki brakujących funkcji w starszych przeglądarkach WebView (Android 8–11 bez aktualizacji Chrome).
// Musi być importowany jako pierwszy – store.js używa structuredClone już przy wczytaniu modułu.

// structuredClone jest dopiero od Chrome 98. Kopiujemy nim tylko zwykłe dane (napisy, liczby, tablice, obiekty),
// więc wystarczy kopia przez JSON.
if (typeof globalThis.structuredClone !== 'function') {
  globalThis.structuredClone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
}
