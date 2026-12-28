// Stan aplikacji, zapis w localStorage, cofanie zmian.
import { uid } from './geom.js';
import { DEFAULT_FLOOR } from './layout.js';
import { t, T, LOC, setDocLangSource } from './i18n.js';

export const LEGACY_KEY = 'monter-podlog-v1';

export const DEFAULT_RATES = {
  layStraight: { name: T("Układanie paneli/desek – prosto"), unit: 'm²', price: 35 },
  layDiagonal: { name: T("Układanie po skosie"), unit: 'm²', price: 45 },
  layHerringbone: { name: T("Układanie jodełki / chevron"), unit: 'm²', price: 85 },
  underlay: { name: T("Rozłożenie podkładu i folii"), unit: 'm²', price: 4 },
  skirting: { name: T("Montaż listew przypodłogowych"), unit: 'mb', price: 20 },
  threshold: { name: T("Montaż listwy progowej"), unit: 'szt.', price: 30 },
  door: { name: T("Montaż drzwi z ościeżnicą regulowaną"), unit: 'szt.', price: 280 },
  doorUndercut: { name: T("Podcięcie ościeżnicy / drzwi"), unit: 'szt.', price: 40 },
  demolition: { name: T("Demontaż starej podłogi"), unit: 'm²', price: 15 },
  leveling: { name: T("Wylewka samopoziomująca (robocizna)"), unit: 'm²', price: 30 },
  priming: { name: T("Gruntowanie podłoża"), unit: 'm²', price: 5 },
  transport: { name: T("Dojazd / transport"), unit: 'kpl.', price: 100 },
};

export const DEFAULT_MAT_PRICES = {
  underlay: { name: T("Podkład"), unit: 'm²', price: 9 },
  foil: { name: T("Folia paroizolacyjna PE 0,2 mm"), unit: 'm²', price: 2 },
  skirting: { name: T("Listwa przypodłogowa"), unit: 'szt.', price: 39 },
  cornerIn: { name: T("Narożnik wewnętrzny"), unit: 'szt.', price: 6 },
  cornerOut: { name: T("Narożnik zewnętrzny"), unit: 'szt.', price: 6 },
  endCap: { name: T("Zaślepka listwy"), unit: 'szt.', price: 5 },
  connector: { name: T("Łącznik listwy"), unit: 'szt.', price: 4 },
  clips: { name: T("Klipsy montażowe"), unit: 'szt.', price: 0.6 },
  threshold: { name: T("Listwa progowa / przejściowa"), unit: 'szt.', price: 45 },
  wedges: { name: T("Kliny dystansowe (opak.)"), unit: 'opak.', price: 15 },
  leveling: { name: T("Masa samopoziomująca 25 kg"), unit: 'worek', price: 55 },
  primer: { name: T("Grunt 5 l"), unit: 'szt.', price: 45 },
  glue: { name: T("Klej do parkietu/winylu"), unit: 'kg', price: 22 },
};

export const DEFAULT_SETTINGS = {
  company: { name: '', person: '', phone: '', email: '', nip: '', address: '', account: '' },
  rates: DEFAULT_RATES,
  matPrices: DEFAULT_MAT_PRICES,
  productPrices: {}, // productId -> cena za m² w walucie ustawień
  vat: 8,
  quoteValidDays: 14,
  skirtingLen: 240,
  underlayRoll: 10,
  gapDefault: 10,
  quality: 'high',
  shadows: true,
  theme: 'system',
  warrantyMonths: 24,
  docLang: 'pl', // język dokumentów dla klienta (pl/uk/en)
  currency: 'PLN', // waluta wycen i cennika wizytówki (PLN/EUR/GBP/UAH/USD)
};

export function newRoom(name = t("Pokój"), w = 400, h = 350) {
  return {
    id: uid(), name,
    pts: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }],
    height: 260, wallThickness: 12,
    openings: [], furniture: [], obstacles: [],
    floor: { ...DEFAULT_FLOOR },
    mat: {
      underlay: true, foil: true, skirting: true, thresholds: true,
      leveling: false, levelMm: 3, priming: false, glue: false, demolition: false,
      skirtingLen: 240, underlayRoll: 10, matPrice: null,
    },
    wallColor: '#efebe4', notes: '', subfloor: 'beton', heating: false,
  };
}

export function newProject(name) {
  const d = new Date();
  return {
    id: uid(), name: name || t("Zlecenie {0}", d.toLocaleDateString(LOC())),
    client: { name: '', phone: '', email: '', address: '' },
    status: 'wycena', created: d.toISOString(), updated: d.toISOString(),
    notes: '', rooms: [newRoom(t("Salon"), 520, 410)], checklist: {}, extras: [],
    // rodzaj wyceny jak w ostatnio wybranym (z materiałem / sama robocizna)
    quote: { includeMaterials: !store.state?.settings?.laborOnly, discount: 0, vat: null, notes: t("Cena obejmuje robociznę zgodnie z zakresem. Materiał wg wyceny lub po stronie klienta.") },
    doorsMeasure: [],
  };
}

/** Nadaje pomieszczeniom nowe identyfikatory (kopia zlecenia, import) i poprawia odwołania. Zwraca mapę stary→nowy. */
export function reidRooms(p) {
  const map = {};
  for (const r of p.rooms) { const n = uid(); map[r.id] = n; r.id = n; }
  for (const r of p.rooms) if (r.floor && r.floor.alignWith) r.floor.alignWith = map[r.floor.alignWith] || null;
  p.links = (p.links || []).filter((l) => map[l.a.r] && map[l.b.r]).map((l) => ({ a: { ...l.a, r: map[l.a.r] }, b: { ...l.b, r: map[l.b.r] } }));
  return map;
}

export function normalizeState(s) {
  if (!s) return null;
  s.projects = s.projects || [];
  s.deleted = s.deleted || {};
      s.settings = { ...DEFAULT_SETTINGS, ...s.settings };
      s.settings.rates = { ...DEFAULT_RATES, ...s.settings.rates };
      s.settings.matPrices = { ...DEFAULT_MAT_PRICES, ...s.settings.matPrices };
      s.settings.company = { ...DEFAULT_SETTINGS.company, ...s.settings.company };
      s.customProducts = s.customProducts || [];
      s.templates = s.templates || [];
      for (const p of [...(s.projects || []), ...s.templates.map((tv) => tv.project)]) for (const r of p.rooms) {
        r.floor = { ...DEFAULT_FLOOR, ...r.floor };
        r.mat = { ...newRoom().mat, ...r.mat };
        r.openings = r.openings || []; r.furniture = r.furniture || [];
      }
      return s;
}
function load(key) {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return normalizeState(JSON.parse(raw));
  } catch (e) { console.warn(t("Błąd odczytu danych"), e); }
  return null;
}
export const emptyState = () => ({ projects: [], settings: structuredClone(DEFAULT_SETTINGS), customProducts: [], templates: [], deleted: {}, firstRun: true });

/** Część zlecenia, która przechodzi do szablonu: pomieszczenia, podłogi, materiały, wycena – bez klienta, terminów i postępu. */
function templateBody(src) {
  const c = JSON.parse(JSON.stringify(src));
  const p = newProject();
  for (const k of ['rooms', 'links', 'extras', 'quote', 'doorsMeasure', 'doorDefaults']) if (c[k] !== undefined) p[k] = c[k];
  for (const r of p.rooms) { delete r.install; delete r.photos; }
  return p;
}

class Store {
  constructor() {
    this.key = null; // ustawiane po zalogowaniu (osobny zapis dla każdego konta)
    this.state = emptyState();
    this.onSaved = null; // synchronizacja z kontem
    this.listeners = new Set();
    this.undoStack = []; this.redoStack = [];
    this._t = null;
  }
  /** Otwiera dane konta (zapis w telefonie pod kluczem key; null = tylko w pamięci, np. podgląd admina). */
  open(key, state = undefined) {
    clearTimeout(this._t);
    this.key = key;
    this.state = normalizeState(state !== undefined ? state : load(key)) || emptyState();
    this.undoStack = []; this.redoStack = [];
    this.emit('open');
  }
  /** Podmienia dane (np. nowsze z serwera) bez zapisu jako lokalna zmiana. */
  replace(state) { this.state = normalizeState(state) || emptyState(); if (this.key) try { localStorage.setItem(this.key, JSON.stringify(this.state)); } catch (e) { console.error(e); } this.emit('replace'); }
  get projects() { return this.state.projects; }
  get settings() { return this.state.settings; }
  project(id) { return this.state.projects.find((p) => p.id === id); }
  room(pid, rid) { return this.project(pid)?.rooms.find((r) => r.id === rid); }
  /** Szuka pomieszczenia w dowolnym zleceniu: {project, room}. */
  findRoom(rid) {
    for (const p of this.state.projects) { const r = p.rooms.find((x) => x.id === rid); if (r) return { project: p, room: r }; }
    return null;
  }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(what) { for (const fn of this.listeners) fn(what); }
  save(immediate = false) {
    clearTimeout(this._t);
    const doSave = () => {
      try { if (this.key) localStorage.setItem(this.key, JSON.stringify(this.state)); }
      catch (e) { console.error(e); }
      if (this.onSaved) this.onSaved();
    };
    if (immediate) doSave(); else this._t = setTimeout(doSave, 300);
  }
  touch(project) { if (project) project.updated = new Date().toISOString(); this.save(); }

  /** Zapamiętuje stan pomieszczenia przed zmianą (do cofania). */
  snapshot(room) {
    this.undoStack.push({ id: room.id, data: JSON.stringify(room) });
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.redoStack = [];
  }
  undo(room) {
    for (let i = this.undoStack.length - 1; i >= 0; i--) {
      if (this.undoStack[i].id === room.id) {
        const snap = this.undoStack.splice(i, 1)[0];
        this.redoStack.push({ id: room.id, data: JSON.stringify(room) });
        Object.assign(room, JSON.parse(snap.data));
        this.save(); return true;
      }
    }
    return false;
  }
  redo(room) {
    for (let i = this.redoStack.length - 1; i >= 0; i--) {
      if (this.redoStack[i].id === room.id) {
        const snap = this.redoStack.splice(i, 1)[0];
        this.undoStack.push({ id: room.id, data: JSON.stringify(room) });
        Object.assign(room, JSON.parse(snap.data));
        this.save(); return true;
      }
    }
    return false;
  }
  canUndo(room) { return this.undoStack.some((s) => s.id === room.id); }
  canRedo(room) { return this.redoStack.some((s) => s.id === room.id); }

  addProject(p) { this.state.projects.unshift(p); this.save(true); return p; }
  removeProject(id) { this.state.projects = this.state.projects.filter((p) => p.id !== id); (this.state.deleted ||= {})[id] = new Date().toISOString(); this.save(true); }
  duplicateProject(id) {
    const src = this.project(id); if (!src) return null;
    const p = JSON.parse(JSON.stringify(src));
    p.id = uid(); p.name = t("{0} (kopia)", src.name); p.created = p.updated = new Date().toISOString();
    reidRooms(p);
    delete p.protocol; delete p.contract;
    for (const r of p.rooms) delete r.install;
    return this.addProject(p);
  }
  // ---- szablony zleceń (np. powtarzalne mieszkania od dewelopera) ----
  get templates() { return this.state.templates || (this.state.templates = []); }
  saveTemplate(project, name) {
    const now = new Date().toISOString();
    const tv = { id: uid(), name: name || project.name, created: now, updated: now, project: templateBody(project) };
    this.templates.unshift(tv); this.save(true); return tv;
  }
  renameTemplate(id, name) { const tv = this.templates.find((x) => x.id === id); if (tv) { tv.name = name; tv.updated = new Date().toISOString(); this.save(true); } }
  removeTemplate(id) { this.state.templates = this.templates.filter((tv) => tv.id !== id); (this.state.deleted ||= {})[id] = new Date().toISOString(); this.save(true); }
  /** Nowe zlecenie z szablonu albo z innego zlecenia (kopiowany jest tylko układ i wycena). */
  projectFrom(src, name) {
    const p = templateBody(src.project || src);
    const d = new Date();
    p.id = uid(); p.name = name || p.name; p.created = p.updated = d.toISOString();
    reidRooms(p);
    return this.addProject(p);
  }
  exportJSON(extra = {}) { return JSON.stringify({ app: 'monter-podlog', version: 1, exported: new Date().toISOString(), ...this.state, ...extra }, null, 1); }
  importJSON(text, merge = true) {
    const data = JSON.parse(text);
    if (!data.projects) throw new Error(t("To nie jest plik kopii zapasowej aplikacji."));
    this.lastImportMap = {}; this.lastRoomMap = {};
    if (merge) {
      const ids = new Set(this.state.projects.map((p) => p.id));
      const roomIds = new Set(this.state.projects.flatMap((p) => p.rooms.map((r) => r.id)));
      for (const p of data.projects) {
        const old = p.id;
        if (ids.has(p.id)) p.id = uid();
        if (p.rooms.some((r) => roomIds.has(r.id))) Object.assign(this.lastRoomMap, reidRooms(p));
        this.lastImportMap[old] = p.id;
        this.state.projects.push(p);
      }
      if (data.customProducts) this.state.customProducts.push(...data.customProducts.filter((c) => !this.state.customProducts.some((x) => x.id === c.id)));
    } else {
      this.state = { ...this.state, ...data };
      for (const p of data.projects) this.lastImportMap[p.id] = p.id;
    }
    delete this.state.photos;
    this.save(true);
    return data.projects.length;
  }
}

export const store = new Store();
setDocLangSource(() => store.settings?.docLang || 'pl');
