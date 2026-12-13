// Pomiary bez przepisywania: wymiar głosem i dalmierz laserowy przez Bluetooth.
// Aplikacja Android: rozpoznawanie mowy i Bluetooth przez mostek (MainActivity).
// Przeglądarka (Chrome): Web Speech API i Web Bluetooth.
import { h, icon, sheet, toast } from './ui.js';
import { haptic, shareText } from './bridge.js';
import { fmt } from './geom.js';
import { t, T, LOC } from './i18n.js';

const A = () => window.AndroidBridge;
const hasA = (fn) => { try { return !!A() && typeof A()[fn] === 'function'; } catch (e) { return false; } };

// ============ rozpoznawanie wymiaru z mowy ============
const W = {
  zero: 0, jeden: 1, jedna: 1, jedno: 1, dwa: 2, dwie: 2, trzy: 3, cztery: 4, 'pięć': 5, 'sześć': 6, siedem: 7, osiem: 8, 'dziewięć': 9,
  'dziesięć': 10, 'jedenaście': 11, 'dwanaście': 12, 'trzynaście': 13, 'czternaście': 14, 'piętnaście': 15, 'szesnaście': 16,
  'siedemnaście': 17, 'osiemnaście': 18, 'dziewiętnaście': 19, 'dwadzieścia': 20, 'trzydzieści': 30, 'czterdzieści': 40,
  'pięćdziesiąt': 50, 'sześćdziesiąt': 60, 'siedemdziesiąt': 70, 'osiemdziesiąt': 80, 'dziewięćdziesiąt': 90,
  sto: 100, 'dwieście': 200, trzysta: 300, czterysta: 400, 'pięćset': 500, 'sześćset': 600, 'siedemset': 700, osiemset: 800, 'dziewięćset': 900,
};
const unitOf = (tv) => {
  if (/^(m|mb|metr|metra|metry|metrów|metrow|metrze|meter|meters|metre|metres|м|метр|метра|метри|метрів)$/.test(tv)) return 'm';
  if (/^(cm|centymetr|centymetra|centymetry|centymetrów|centymetrow|centy|centów|centimeter|centimeters|centimetre|centimetres|см|сантиметр|сантиметра|сантиметри|сантиметрів)$/.test(tv)) return 'cm';
  if (/^(mm|milimetr|milimetra|milimetry|milimetrów|milimetrow|mili|millimeter|millimeters|millimetre|millimetres|мм|міліметр|міліметра|міліметри|міліметрів)$/.test(tv)) return 'mm';
  return null;
};

/** Zamienia wypowiedź („trzy metry dwadzieścia”, „3,25 m”, „325”, „trzy i pół metra”) na centymetry. null = nie zrozumiano. */
export function parseSpokenLength(text) {
  if (!text) return null;
  let s = ` ${String(text).toLowerCase()} `
    .replace(/(\d)[,.](\d)/g, '$1.$2')
    .replace(/(\d)([a-ząćęłńóśźżа-яіїєґ])/g, '$1 $2')
    .replace(/[^\d.a-ząćęłńóśźżа-яіїєґ ]/g, ' ');
  const tok = s.split(/\s+/).filter(Boolean);
  const groups = []; // {v, unit, digits}
  let cur = null; let frac = false;
  const flush = () => { if (cur) { groups.push(cur); cur = null; } };
  for (let i = 0; i < tok.length; i++) {
    const tv = tok[i];
    if (/^\d+(\.\d+)?$/.test(tv)) {
      const v = parseFloat(tv);
      if (frac && (cur || groups.length)) { const g = cur || groups[groups.length - 1]; g.v += v / 10 ** tv.length; frac = false; continue; }
      flush(); cur = { v, unit: null }; continue;
    }
    if (tv in W) {
      const v = W[tv];
      if (frac) { // „trzy przecinek dwadzieścia pięć” – zbieramy liczbę po przecinku
        let n = v; while (tok[i + 1] in W && W[tok[i + 1]] < 10 && n >= 20 && n % 10 === 0) { n += W[tok[++i]]; }
        const g = cur || groups[groups.length - 1];
        if (g) g.v += n / 10 ** String(n).length;
        frac = false; continue;
      }
      if (cur && cur.unit == null && cur.words && v < cur.last && !(cur.last < 10 && v < 10)) { cur.v += v; cur.last = v; continue; }
      flush(); cur = { v, unit: null, words: true, last: v }; continue;
    }
    if (tv === 'tysiąc' || tv === 'tysiące' || tv === 'tysięcy') { if (cur && cur.unit == null) { cur.v = (cur.v || 1) * 1000; cur.last = 1000; } else { flush(); cur = { v: 1000, unit: null, words: true, last: 1000 }; } continue; }
    if (tv === 'pół' || tv === 'half' || tv === 'пів') { if (cur) cur.v += 0.5; else if (groups.length) groups[groups.length - 1].v += 0.5; else cur = { v: 0.5, unit: null }; continue; }
    if (tv === 'przecinek' || tv === 'kropka' || tv === 'point' || tv === 'кома' || tv === 'крапка' || tv === '.') { frac = true; continue; }
    const u = unitOf(tv);
    if (u) { if (cur) { cur.unit = u; flush(); } else if (groups.length && !groups[groups.length - 1].unit) groups[groups.length - 1].unit = u; continue; }
  }
  flush();
  if (!groups.length) return null;
  const toCm = (g, def) => g.v * ({ m: 100, cm: 1, mm: 0.1 }[g.unit || def]);
  const [a, b] = groups;
  let cm;
  if (b && (a.unit === 'm' || (!a.unit && a.v < 20 && a.v === Math.floor(a.v))) && (b.unit === 'cm' || (!b.unit && b.v < 100))) cm = a.v * 100 + toCm(b, 'cm'); // 3 m 20 (cm)
  else if (a.unit) cm = toCm(a);
  else cm = a.v < 20 ? a.v * 100 : a.v; // „3,25” = metry, „325” = cm
  return Math.round(cm * 10) / 10;
}

export const voiceAvailable = () => hasA('voice') || !!(window.SpeechRecognition || window.webkitSpeechRecognition);

/** Słucha wypowiedzi; zwraca listę wariantów rozpoznanego tekstu (najlepszy pierwszy) albo null. */
export function listen(prompt = t("Powiedz wymiar, np. „trzy metry dwadzieścia”")) {
  return new Promise((res) => {
    if (hasA('voice')) {
      window.__voice = (arr) => { window.__voice = null; res(Array.isArray(arr) && arr.length ? arr : null); };
      try { A().voice(prompt); } catch (e) { res(null); }
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { res(null); return; }
    const r = new SR();
    r.lang = LOC(); r.maxAlternatives = 5; r.interimResults = false;
    let done = false;
    r.onresult = (e) => { done = true; res([...e.results[0]].map((x) => x.transcript)); };
    r.onerror = (e) => { if (!done) { done = true; if (e.error === 'not-allowed') toast(t("Brak zgody na mikrofon")); res(null); } };
    r.onend = () => { if (!done) res(null); };
    r.start();
    toast(t("Słucham… powiedz wymiar"), 2500);
  });
}

/** Słucha i zwraca centymetry (pierwszy wariant, który da się odczytać) – albo null z komunikatem. */
export async function listenLength() {
  const alts = await listen();
  if (!alts) return null;
  for (const tv of alts) { const v = parseSpokenLength(tv); if (v != null && v > 0) return { cm: v, text: tv }; }
  toast(t("Nie rozpoznałem wymiaru: „{0}”", alts[0]), 3500);
  return null;
}

// ============ dalmierz Bluetooth ============
// Obsługiwane: Leica DISTO (z Bluetooth Smart) i Bosch GLM / PLR z Bluetooth.
// Inne dalmierze: tryb klawiatury (HID) – wynik „wpisuje się” w zaznaczone pole w cm.
export const PROFILES = {
  leica: { name: T("Leica DISTO"), svc: '3ab10100-f831-4395-b29d-570977d5bf94', chr: '3ab10101-f831-4395-b29d-570977d5bf94' },
  bosch: { name: T("Bosch GLM / PLR"), svc: '02a6c0d0-0451-4000-b000-fb3210111989', chr: '02a6c0d1-0451-4000-b000-fb3210111989', init: [0xc0, 0x55, 0x02, 0x01, 0x00, 0x1a] },
};
const NAME_HINT = /disto|glm|plr|bosch|leica|zamo/i;

/** Ramka z dalmierza → centymetry (null = to nie pomiar odległości). */
export function parseFrame(profile, bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const f32 = (o) => new DataView(b.buffer, b.byteOffset + o, 4).getFloat32(0, true);
  let m = null;
  if (profile === 'leica' && b.length >= 4) m = f32(0);
  if (profile === 'bosch' && b.length >= 11 && b[0] === 0xc0 && b[1] === 0x55 && b[2] === 0x10 && b[3] === 0x06) m = f32(7);
  if (m == null || !isFinite(m) || m <= 0 || m > 300) return null;
  return Math.round(m * 1000) / 10; // m → cm z dokładnością do mm
}
const hexToBytes = (hex) => new Uint8Array((hex.match(/../g) || []).map((x) => parseInt(x, 16)));

export const ble = { state: 'off', name: '', profile: '', devices: [], log: [], services: [] };
// podgląd ostatnich ramek z dalmierza (gdyby jakiś model wysyłał dane inaczej – zrzut ekranu wystarczy do poprawki)
function logFrame(hex, cm) {
  ble.log.unshift({ t: new Date().toLocaleTimeString(LOC()), hex, cm });
  ble.log.length = Math.min(ble.log.length, 10);
  emitState();
}
const bytesToHex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const stateFns = new Set();
export const onBle = (fn) => { stateFns.add(fn); return () => stateFns.delete(fn); };
const emitState = () => stateFns.forEach((fn) => { try { fn(ble); } catch (e) { console.error(e); } });
const LAST = 'monter-dalmierz';
const lastDevice = () => { try { return JSON.parse(localStorage.getItem(LAST) || 'null'); } catch (e) { return null; } };

export const bleAvailable = () => hasA('bleScan') || !!navigator.bluetooth;

// ---- kto odbiera pomiar: otwarte okno wymiaru → zaznaczone pole „cm” → zaznaczona ściana na planie ----
const handlers = [];
/** Rejestruje odbiorcę pomiaru (ostatni zarejestrowany ma pierwszeństwo). Funkcja zwraca true, jeśli przyjęła pomiar. */
export function onMeasure(fn) { handlers.push(fn); return () => { const i = handlers.lastIndexOf(fn); if (i >= 0) handlers.splice(i, 1); }; }
function deliver(cm) {
  haptic('heavy');
  for (let i = handlers.length - 1; i >= 0; i--) if (handlers[i](cm)) return;
  const el = document.activeElement;
  if (el && el.matches && el.matches('input[data-cm]')) {
    el.value = String(cm); el.dispatchEvent(new Event('change', { bubbles: true }));
    const all = [...document.querySelectorAll('input[data-cm]')];
    const next = all[all.indexOf(el) + 1];
    if (next) { next.focus(); next.select && next.select(); }
    toast(t("Wpisano {0} cm", fmt(cm, 1)));
    return;
  }
  toast(t("Pomiar {0} cm – stuknij wymiar ściany albo pole w cm, potem zmierz jeszcze raz", fmt(cm, 1)), 3500);
}

// ---- Android (mostek) ----
window.__ble = (type, data) => {
  let d = data; try { if (typeof data === 'string') d = JSON.parse(data); } catch (e) { /* tekst */ }
  if (type === 'device') {
    if (!ble.devices.some((x) => x.addr === d.addr)) { ble.devices.push(d); emitState(); }
  } else if (type === 'state') {
    Object.assign(ble, { state: d.state, name: d.name || ble.name, profile: d.profile || '' });
    if (d.state === 'connected' && d.addr) localStorage.setItem(LAST, JSON.stringify({ addr: d.addr, name: d.name }));
    if (d.state === 'connected') toast(t("Połączono z dalmierzem {0}. Mierz – wynik trafi do zaznaczonej ściany.", ble.name), 3500);
    if (d.state === 'off' && d.lost) toast(t("Dalmierz rozłączony"));
    emitState();
  } else if (type === 'services') {
    ble.services = d.list || []; emitState();
  } else if (type === 'data') {
    const cm = parseFrame(d.profile, hexToBytes(d.hex));
    logFrame(d.hex, cm);
    if (cm != null) deliver(cm);
  } else if (type === 'error') {
    const raw = String(d.msg || d); const code = raw.match(/\(kod (-?\d+)\)/);
    toast(code ? t("Nie udało się wyszukać urządzeń (kod {0})", code[1]) : t(raw), 4000);
    if (ble.state !== 'connected') { ble.state = 'off'; emitState(); }
  }
};

// ---- przeglądarka (Web Bluetooth) ----
let webDev = null;
async function webConnect() {
  try {
    const dev = await navigator.bluetooth.requestDevice({
      filters: [{ services: [PROFILES.leica.svc] }, { services: [PROFILES.bosch.svc] }, { namePrefix: t("DISTO") }, { namePrefix: t("GLM") }, { namePrefix: t("PLR") }, { namePrefix: t("Bosch") }],
      optionalServices: [PROFILES.leica.svc, PROFILES.bosch.svc],
    });
    Object.assign(ble, { state: 'connecting', name: dev.name || t("dalmierz") }); emitState();
    const gatt = await dev.gatt.connect();
    let prof = null; let chr = null;
    for (const [k, p] of Object.entries(PROFILES)) {
      try { const svc = await gatt.getPrimaryService(p.svc); chr = await svc.getCharacteristic(p.chr); prof = k; break; } catch (e) { /* inny model */ }
    }
    if (!chr) { gatt.disconnect(); throw new Error(t("Ten dalmierz nie udostępnia pomiarów przez Bluetooth (spróbuj trybu klawiatury).")); }
    chr.addEventListener('characteristicvaluechanged', (e) => {
      const b = new Uint8Array(e.target.value.buffer, e.target.value.byteOffset, e.target.value.byteLength);
      const cm = parseFrame(prof, b);
      logFrame(bytesToHex(b), cm);
      if (cm != null) deliver(cm);
    });
    await chr.startNotifications();
    if (PROFILES[prof].init) await chr.writeValue(new Uint8Array(PROFILES[prof].init));
    dev.addEventListener('gattserverdisconnected', () => { Object.assign(ble, { state: 'off' }); emitState(); toast(t("Dalmierz rozłączony")); });
    webDev = dev;
    Object.assign(ble, { state: 'connected', profile: prof }); emitState();
    toast(t("Połączono z dalmierzem {0}", ble.name));
  } catch (e) {
    ble.state = 'off'; emitState();
    if (e && e.name !== 'NotFoundError') toast(e.message || t("Nie udało się połączyć z dalmierzem"), 4000);
  }
}

export function bleConnect(addr) {
  if (hasA('bleConnect')) { ble.state = 'connecting'; emitState(); A().bleConnect(addr); return; }
  webConnect();
}
export function bleDisconnect() {
  if (hasA('bleDisconnect')) A().bleDisconnect();
  if (webDev && webDev.gatt.connected) webDev.gatt.disconnect();
  ble.state = 'off'; emitState();
}
function bleScan() {
  ble.devices = []; ble.state = 'scanning'; emitState();
  A().bleScan();
}

/** Szybkie połączenie: ostatni dalmierz albo okno wyboru. */
export function bleQuick() {
  if (ble.state === 'connected') { rangefinderSheet(); return; }
  const last = lastDevice();
  if (last && hasA('bleConnect')) { ble.name = last.name; bleConnect(last.addr); return; }
  rangefinderSheet();
}

/** Okno „Dalmierz Bluetooth”: wyszukiwanie, połączenie, rozłączenie, podpowiedzi. */
export function rangefinderSheet() {
  const body = h('div', { class: 'rf' });
  const draw = () => {
    // rozwinięte sekcje zostają rozwinięte po odświeżeniu (np. gdy przychodzi pomiar)
    const keyOf = (d) => d.querySelector('summary').textContent.split(' (')[0];
    const opened = new Set([...body.querySelectorAll('details[open]')].map(keyOf));
    queueMicrotask(() => body.querySelectorAll('details').forEach((d) => { if (opened.has(keyOf(d))) d.open = true; }));
    body.innerHTML = '';
    const st = { off: t("nie połączono"), scanning: t("szukam…"), connecting: t("łączę…"), connected: t("połączono: {0}", ble.name) }[ble.state] || ble.state;
    body.append(h('div', { class: `rf-state s-${ble.state}` }, h('i'), h('b', {}, st)));
    if (ble.state === 'connected') {
      body.append(h('p', { class: 'small' }, t("Stuknij wymiar ściany na planie (albo zaznacz ścianę) i naciśnij pomiar na dalmierzu – długość wpisze się sama.")),
        h('button', { class: 'btn block', onclick: () => bleDisconnect() }, t("Rozłącz")));
    } else if (!bleAvailable()) {
      body.append(h('p', { class: 'muted small' }, t("Ta przeglądarka nie obsługuje Bluetooth. Użyj aplikacji na Androida albo Chrome.")));
    } else {
      const last = lastDevice();
      const native = hasA('bleScan');
      if (native) {
        if (last && ble.state === 'off') body.append(h('button', { class: 'btn primary block', onclick: () => { ble.name = last.name; bleConnect(last.addr); } }, ...[icon('link'), h('span', {}, t("Połącz: {0}", last.name))]));
        body.append(h('button', { class: `btn block ${last ? '' : 'primary'}`, disabled: ble.state === 'scanning', onclick: () => bleScan() }, ble.state === 'scanning' ? t("Szukam dalmierzy…") : t("Szukaj dalmierza")));
        const list = [...ble.devices].sort((a, b) => (NAME_HINT.test(b.name) - NAME_HINT.test(a.name)) || (b.rssi - a.rssi));
        if (list.length) body.append(h('div', { class: 'menu-list' }, list.map((d) => h('button', { onclick: () => { ble.name = d.name; bleConnect(d.addr); } },
          icon('ruler'), h('span', {}, h('b', {}, d.name), h('small', { class: 'muted' }, NAME_HINT.test(d.name) ? t(" · dalmierz") : ''))))));
        else if (ble.state === 'scanning') body.append(h('p', { class: 'muted small' }, t("Włącz Bluetooth w dalmierzu (zwykle przytrzymaj przycisk z symbolem Bluetooth).")));
      } else {
        body.append(h('button', { class: 'btn primary block', onclick: () => webConnect() }, t("Wybierz dalmierz")));
      }
    }
    body.append(h('details', { class: 'rf-help' }, h('summary', {}, t("Bosch – jak połączyć?")),
      h('p', { class: 'small' }, t('1. Włącz dalmierz i Bluetooth w nim (przycisk z symbolem Bluetooth – na wyświetlaczu pojawi się ikona Bluetooth).')),
      h('p', { class: 'small' }, t('2. Nie paruj go w ustawieniach telefonu i zamknij aplikację Bosch MeasureOn – dalmierz łączy się tylko z jedną aplikacją naraz.')),
      h('p', { class: 'small' }, t('3. Tu: „Szukaj dalmierza” → wybierz go z listy (nazwa zwykle zaczyna się od „GLM” albo „PLR”).')),
      h('p', { class: 'small' }, t("Sprawdzone: Bosch GLM 50 C i GLM 50-27 C / CG. Inne modele z Bluetooth (GLM 120 C, PLR 30/40/50 C, GLM 100 C) – prawdopodobnie tak samo; jeśli pomiar nie wpada, otwórz „Podgląd danych” poniżej i wyślij zrzut ekranu."))),
    h('details', { class: 'rf-help' }, h('summary', {}, t("Inne dalmierze")),
      h('p', { class: 'small' }, t("Leica DISTO z Bluetooth (np. D1, D2, D110, D510, D810, X3, X4) – łączą się tak samo jak Bosch.")),
      h('p', { class: 'small' }, t("Pozostałe dalmierze z Bluetooth: włącz w nich tryb klawiatury (HID) i sparuj w ustawieniach telefonu. Stuknij pole wymiaru w cm – pomiar wpisze się jak z klawiatury. Wynik w metrach (np. 3,254) aplikacja sama zamieni na cm."))));
    if (ble.log.length || ble.services.length || ble.state === 'connected') {
      const lines = [
        t("Dalmierz: {0} · profil: {1} · stan: {2}", ble.name || '–', ble.profile || '–', ble.state),
        ble.services.length ? t("Usługi: {0}", ble.services.join(', ')) : null,
        ...ble.log.map((l) => `${l.t}  ${l.hex}  →  ${l.cm != null ? t("{0} cm", fmt(l.cm, 1)) : t("nie pomiar")}`),
      ].filter(Boolean);
      body.append(h('details', { class: 'rf-help rf-diag' }, h('summary', {}, t("Podgląd danych z dalmierza ({0})", ble.log.length)),
        h('p', { class: 'muted small' }, ble.log.length ? t("Ostatnie ramki od dalmierza. Gdyby pomiar nie wpadał do aplikacji, wyślij ten widok.") : t("Zmierz coś dalmierzem – tu pojawią się odebrane dane.")),
        h('pre', {}, lines.join('\n')),
        h('button', { class: 'btn small', onclick: () => shareText(t("Dalmierz – dane diagnostyczne"), lines.join('\n')) }, t("Udostępnij"))));
    }
  };
  draw();
  const off = onBle(draw);
  sheet(t("Dalmierz Bluetooth"), body, { onClose: () => { off(); if (ble.state === 'scanning' && hasA('bleStop')) A().bleStop(); } });
}

/**
 * Pasek „Powiedz wymiar / Dalmierz” do okna wpisywania długości.
 * apply(cm) wpisuje wynik i zatwierdza okno.
 */
export function measureTools(apply) {
  const wrap = h('div', { class: 'measure-tools' });
  if (voiceAvailable()) {
    wrap.append(h('button', { type: 'button', class: 'btn', onclick: async (e) => {
      const btn = e.currentTarget; btn.classList.add('listening');
      const r = await listenLength();
      btn.classList.remove('listening');
      if (r) apply(r.cm, `„${r.text}”`);
    } }, icon('mic'), h('span', {}, t("Powiedz"))));
  }
  if (bleAvailable()) {
    const b = h('button', { type: 'button', class: 'btn', onclick: () => bleQuick() });
    const upd = () => { b.replaceChildren(icon('ruler'), h('span', {}, ble.state === 'connected' ? t("Dalmierz ✓") : ble.state === 'connecting' ? t("Łączę…") : t("Dalmierz"))); b.classList.toggle('on', ble.state === 'connected'); };
    upd();
    const off = onBle(upd);
    // odłącz nasłuch, gdy okno zniknie
    const mo = new MutationObserver(() => { if (!document.body.contains(wrap)) { off(); mo.disconnect(); } });
    setTimeout(() => mo.observe(document.body, { childList: true, subtree: true }), 0);
    wrap.append(b);
  }
  return wrap.children.length ? wrap : null;
}
