// Konta użytkowników: logowanie, rejestracja, synchronizacja danych z serwerem, panel administratora.
// Każde konto ma własne dane (w telefonie i – zaszyfrowane – na serwerze). Szyfrowanie odbywa się w telefonie:
// serwer dostaje tylko szyfr i nie zna hasła ani klucza, więc nie widzi zleceń ani danych klientów.
// Bez internetu aplikacja działa dalej, a zmiany wysyłają się, gdy połączenie wróci.
import { h, icon, icLabel, sheet, toast, confirmDlg, field, toggle, plural } from './ui.js';
import { store, LEGACY_KEY, normalizeState, emptyState } from './store.js';
import { columnChart, barList } from './charts.js';
import { shareText, saveFile, openExternal } from './bridge.js';
import { deriveKeys, seal, unseal, isSealed, keyId, newRecoveryCode, validRecovery, recoveryKeys, wrapKey, unwrapKey, b64 } from './vault.js';
import { t, T, LOC, APP_NAME, curLang } from './i18n.js';
import { qrSvg } from './qr.js';

export const IS_APK = location.host === 'appassets.androidplatform.net';
const API = IS_APK ? 'https://floorsio.pl' : '';
/** Adres strony (do linków z zaproszeniem). */
export const SITE = IS_APK || location.protocol === 'file:' ? 'https://floorsio.pl' : location.origin;
/** Regulamin, polityka prywatności, usuwanie konta – strony na głównym adresie (obok strony sprzedażowej). */
export const legalUrl = (page) => `${SITE}/${page}`;
/** Tekst z linkami: „… {0} i {1}.” → węzły z <a> w miejscu {0}, {1}. */
function withLinks(text, links) {
  return text.split(/(\{\d\})/).map((p) => { const m = p.match(/^\{(\d)\}$/); if (!m) return p; const [label, url] = links[+m[1]]; return h('a', { href: url, target: '_blank', rel: 'noopener' }, label); });
}
const legalLinks = () => withLinks(t("Zakładając konto, akceptujesz {0} i {1}."), [[t("Regulamin"), legalUrl('regulamin.html')], [t("Politykę prywatności"), legalUrl('prywatnosc.html')]]);
const AUTH_KEY = 'monter-auth';
const KEY_PREFIX = 'floorio-key:'; // klucz szyfrujący konta – tylko w tym telefonie
// zapamiętane urządzenie 2FA (30 dni bez kodu): zostaje po wylogowaniu – po to jest; unieważnia je serwer
const trustKey = (login) => `floorio-trust:${String(login || '').trim().toLowerCase()}`;
const REC_PREFIX = 'floorio-rec:'; // klucz z kodu odzyskiwania (do ponownego zaszyfrowania klucza danych po zmianie hasła)

const readLS = (k) => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };

// ----- www: „Zapamiętaj mnie na 30 dni” -----
// Bez zaznaczenia logowanie trwa do zamknięcia przeglądarki: znacznikiem jest ciasteczko sesyjne (wspólne dla kart,
// znika z zamknięciem przeglądarki). Przy następnym otwarciu bez niego najpierw wysyłamy niewysłane zmiany, potem
// wylogowujemy i usuwamy z przeglądarki klucz i zlecenia (endEphemeral w boot). Gdy wysłać się nie da, zmiany zostają –
// jak przy zwykłym wylogowaniu. Zdjęcia zostają – są tylko tutaj, skasowanie byłoby nieodwracalne.
// W APK bez zmian: własny telefon, logowanie pamiętane jak dotąd.
const EPHEMERAL = 'floorio-ephemeral'; // id konta zalogowanego bez „zapamiętaj mnie”
const REMEMBER_CHOICE = 'floorio-remember'; // ostatni wybór w tej przeglądarce ('0' = nie)
const LIVE_COOKIE = 'floorio-live';
const hasLive = () => document.cookie.split(/;\s*/).includes(`${LIVE_COOKIE}=1`);
const setLive = () => { document.cookie = `${LIVE_COOKIE}=1; path=/; SameSite=Strict${location.protocol === 'https:' ? '; Secure' : ''}`; };
let ephemeralEnded = false;
if (!IS_APK) { try { ephemeralEnded = !!localStorage.getItem(EPHEMERAL) && !hasLive(); } catch { /* brak dostępu */ } }
let sess = readLS(AUTH_KEY); // { token, user }
const saveSess = () => {
  localStorage.setItem(AUTH_KEY, JSON.stringify(sess));
  localStorage.setItem('floorio-app', '1'); // po wylogowaniu adres główny otwiera dalej aplikację, nie stronę sprzedażową
};
export const currentUser = () => sess?.user || null;
export const isAdmin = () => sess?.user?.role === 'admin';
const encKey = () => (sess?.user ? localStorage.getItem(KEY_PREFIX + sess.user.id) : null);

export async function api(path, { method = 'GET', body } = {}) {
  let r;
  try {
    r = await fetch(`${API}/api${path}`, {
      method, cache: 'no-store',
      headers: { 'x-floorio': '2', ...(body ? { 'content-type': 'application/json' } : {}), ...(sess?.token ? { authorization: `Bearer ${sess.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Object.assign(new Error(t("Brak połączenia z serwerem.")), { offline: true });
  }
  let j = null; try { j = await r.json(); } catch { /* pusta odpowiedź */ }
  if (!r.ok) throw Object.assign(new Error(j?.error ? t(j.error) : t("Błąd serwera ({0})", r.status)), { status: r.status, data: j });
  return j;
}

// ===================== SYNCHRONIZACJA =====================
export const sync = { rev: 0, dirty: false, gen: 0, status: 'idle', last: null, busy: false };
const syncListeners = new Set();
export const onSync = (fn) => { syncListeners.add(fn); return () => syncListeners.delete(fn); };
const notify = () => syncListeners.forEach((fn) => fn(sync));
const userKey = () => `${LEGACY_KEY}:u:${sess.user.id}`;
const metaKey = () => `monter-sync:${sess.user.id}`;
const saveMeta = () => localStorage.setItem(metaKey(), JSON.stringify({ rev: sync.rev, dirty: sync.dirty, last: sync.last }));

/** Łączy dane z dwóch urządzeń: zlecenia wg daty ostatniej zmiany, usunięte zostają usunięte. */
export function mergeStates(local, remote) {
  if (!remote) return local;
  const del = { ...(local.deleted || {}) };
  for (const [k, v] of Object.entries(remote.deleted || {})) if (!del[k] || v > del[k]) del[k] = v;
  const byId = new Map();
  for (const p of remote.projects || []) byId.set(p.id, p);
  for (const p of local.projects || []) { const r = byId.get(p.id); if (!r || (p.updated || '') >= (r.updated || '')) byId.set(p.id, p); }
  const order = [...new Set([...(local.projects || []).map((p) => p.id), ...(remote.projects || []).map((p) => p.id)])];
  const projects = order.map((id) => byId.get(id)).filter((p) => !(del[p.id] && del[p.id] >= (p.updated || '')));
  const customProducts = [...(local.customProducts || [])];
  for (const c of remote.customProducts || []) if (!customProducts.some((x) => x.id === c.id)) customProducts.push(c);
  // szablony: jak zlecenia – nowsza zmiana wygrywa, usunięte zostają usunięte
  const tpl = new Map();
  for (const tv of remote.templates || []) tpl.set(tv.id, tv);
  for (const tv of local.templates || []) { const r = tpl.get(tv.id); if (!r || (tv.updated || '') >= (r.updated || '')) tpl.set(tv.id, tv); }
  const templates = [...tpl.values()].filter((tv) => !(del[tv.id] && del[tv.id] >= (tv.updated || ''))).sort((a, b) => (b.created || '').localeCompare(a.created || ''));
  return { ...remote, ...local, projects, customProducts, templates, deleted: del };
}

/** Dane z serwera po odszyfrowaniu. null – brak danych, undefined – nie da się odczytać (inne hasło / uszkodzone). */
async function readRemote(d) {
  if (!d) return null;
  if (!isSealed(d)) return Array.isArray(d.projects) ? d : null; // dane sprzed szyfrowania (jednorazowo, do przeniesienia)
  const k = encKey();
  try { if (!k || d.kid !== (await keyId(k))) return undefined; return await unseal(d, k); } catch { return undefined; }
}

const round1 = (n) => Math.round(n * 10) / 10;
function polyArea(pts) {
  if (!Array.isArray(pts) || pts.length < 3) return 0;
  let a = 0; for (let i = 0; i < pts.length; i++) { const p1 = pts[i], p2 = pts[(i + 1) % pts.length]; a += (+p1.x || 0) * (+p2.y || 0) - (+p2.x || 0) * (+p1.y || 0); }
  return Math.abs(a) / 2 / 1e4;
}
/** Same liczby do panelu administratora (bez nazw, adresów i danych klientów): zlecenia, pomieszczenia, m², m² w miesiącach. */
export function usageStats(st) {
  const from = new Date(); from.setMonth(from.getMonth() - 12);
  const min = from.toISOString().slice(0, 7);
  const months = {};
  let rooms = 0, area = 0;
  for (const p of st.projects || []) {
    let a = 0;
    for (const r of p.rooms || []) { rooms++; a += polyArea(r.pts); }
    area += a;
    const m = String(p.dates?.start || p.date || p.created || '').slice(0, 7);
    if (/^\d{4}-\d\d$/.test(m) && m >= min) { const x = months[m] || (months[m] = { p: 0, a: 0 }); x.p++; x.a = round1(x.a + a); }
  }
  return { projects: (st.projects || []).length, rooms, area: round1(area), months };
}

let pushT = null;
function markDirty() { sync.dirty = true; sync.gen++; saveMeta(); clearTimeout(pushT); pushT = setTimeout(() => push(), 1500); notify(); }

export async function push(tries = 0) {
  if (!sess || sync.busy) { if (sync.busy) { clearTimeout(pushT); pushT = setTimeout(() => push(), 1500); } return; }
  if (!sync.dirty) return;
  const k = encKey();
  if (!k) { sync.status = 'auth'; notify(); return; }
  sync.busy = true; sync.status = 'sending'; notify();
  const gen = sync.gen;
  try {
    const data = await seal(store.state, k);
    const r = await api('/state', { method: 'PUT', body: { baseRev: sync.rev, data, stats: usageStats(store.state) } });
    sync.rev = r.rev; sync.last = new Date().toISOString();
    if (sync.gen === gen) sync.dirty = false;
    sync.status = 'ok';
  } catch (e) {
    if (e.status === 409 && e.data && tries < 3) {
      // ktoś zmienił dane na innym urządzeniu – łączymy i wysyłamy jeszcze raz
      sync.rev = e.data.rev;
      const remote = await readRemote(e.data.data);
      if (remote) {
        Object.assign(store.state, normalizeState(mergeStates(store.state, remote)));
        if (store.key) try { localStorage.setItem(store.key, JSON.stringify(store.state)); } catch { /* pełna pamięć */ }
        store.emit('merged');
      }
      sync.busy = false; saveMeta();
      return push(tries + 1);
    }
    sync.status = e.offline ? 'offline' : e.status === 401 ? 'auth' : e.data?.verify ? 'verify' : 'error';
    sync.error = e.message;
    if (e.data?.verify && sess?.user && !sess.user.pending) { sess.user.pending = true; saveSess(); }
    if (e.status === 401) toast(t("Sesja wygasła – zaloguj się ponownie (zmiany są zapisane w telefonie)."), 4000);
  } finally { sync.busy = false; saveMeta(); notify(); }
}

/** Pobiera dane z serwera. canReplace() – czy wolno teraz podmienić dane (np. nie ma otwartego zlecenia). */
export async function pull(canReplace = () => true) {
  if (!sess) return false;
  let r;
  try { r = await api('/state'); } catch (e) { sync.status = e.offline ? 'offline' : 'error'; if (e.status === 401) sync.status = 'auth'; notify(); return false; }
  let changed = false;
  const plain = r.data && !isSealed(r.data); // dane jeszcze niezaszyfrowane – trzeba je wysłać zaszyfrowane
  if (r.rev > sync.rev) {
    const remote = await readRemote(r.data);
    const hasLocal = store.state.projects.length > 0 || (store.state.templates || []).length > 0;
    if (!remote) {
      // brak danych na serwerze albo zapisane innym hasłem (np. po zmianie hasła przez administratora) – wysyłamy dane z telefonu
      sync.rev = r.rev;
      if (hasLocal) sync.dirty = true;
      if (remote === undefined && hasLocal) toast(t("Dane na serwerze były zapisane innym hasłem – wysyłam aktualne dane z tego urządzenia."), 4000);
    } else if (!sync.dirty && !plain) {
      if (!canReplace()) return false;
      store.replace(remote); changed = true;
      sync.rev = r.rev;
    } else {
      sync.rev = r.rev;
      Object.assign(store.state, normalizeState(mergeStates(store.state, remote)));
      store.save(true); changed = true;
    }
  } else if (r.rev < sync.rev) { sync.rev = r.rev; sync.dirty = true; }
  if (plain) sync.dirty = true;
  sync.status = 'ok'; sync.last = new Date().toISOString(); saveMeta(); notify();
  if (sync.dirty) await push();
  return changed;
}

window.addEventListener('online', () => { if (sync.dirty) push(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !sess?.token || !(sess.user?.pending || sync.status === 'verify')) return;
  api('/me').then((r) => {
    sess.user = r.user; saveSess();
    if (!r.user.pending) { if (sync.status === 'verify') sync.status = 'ok'; toast(t("E-mail potwierdzony – zlecenia zapisują się na koncie."), 3500); notify(); if (sync.dirty) push(); }
  }).catch(() => {});
});
/** Ponowny link potwierdzający na obecny adres. */
async function resendVerify() {
  try { const r = await api('/me/email', { method: 'POST', body: { email: sess.user.email, lang: curLang() } }); sess.user = r.user; saveSess(); toast(t("Wysłano link potwierdzający – sprawdź skrzynkę (także spam)."), 3500); }
  catch (e) { toast(e.message, 4000); }
}

// ===================== BEZ KONTA (APK, 7 dni) =====================
// Na telefonie można zacząć bez rejestracji: zlecenia zapisują się tylko w telefonie, bez synchronizacji.
// Po 7 dniach aplikacja prosi o darmowe konto (albo logowanie) – zlecenia z telefonu przechodzą wtedy na konto.
// Czas liczymy od pierwszego uruchomienia; cofnięcie zegara w telefonie go nie wydłuża (pamiętamy najpóźniejszą chwilę).
const GUEST = 'floorio-guest'; // { start, seen, done } – done: konto już założone/zalogowane, tryb bez konta zamknięty
const GUEST_DATA = `${LEGACY_KEY}:guest`;
const GUEST_DAYS = 7;
const AUTH_MODE = 'floorio-auth-mode'; // sessionStorage: z aplikacji bez konta do ekranu logowania ('login' | 'register')
const guestAllowed = () => IS_APK || localStorage.getItem('floorio-guest-test') === '1';
let guestOn = false;
let demoOn = false; // przykład ze strony (/app/#demo), patrz startDemo
let justRegistered = false;
export const isGuest = () => guestOn || demoOn;
const guestRec = () => readLS(GUEST);
/** Pełne dni, które zostały bez konta (0 = czas minął). */
export function guestDaysLeft() {
  const g = guestRec();
  if (g?.offline) return Infinity; // tryb offline: bez limitu
  if (!g?.start) return GUEST_DAYS;
  const now = Math.max(Date.now(), +g.seen || 0);
  return Math.max(0, Math.ceil((+g.start + GUEST_DAYS * 864e5 - now) / 864e5));
}
const guestCount = () => { const d = readLS(GUEST_DATA); return d?.projects?.length || 0; };
function startGuest() {
  const now = Date.now();
  const g = guestRec() || { start: now };
  g.seen = Math.max(+g.seen || 0, now);
  localStorage.setItem(GUEST, JSON.stringify(g));
  localStorage.setItem('floorio-app', '1');
  guestOn = true;
  store.open(GUEST_DATA);
  store.onSaved = null;
  sync.status = 'guest'; notify();
  // aplikacja otwarta przez noc: po powrocie sprawdzamy, czy czas nie minął; tryb offline: hasło po dłuższej przerwie
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') { hiddenAt = Date.now(); return; }
    const x = guestRec(); if (x) { x.seen = Math.max(+x.seen || 0, Date.now()); localStorage.setItem(GUEST, JSON.stringify(x)); }
    if (guestDaysLeft() <= 0) { store.save(true); location.reload(); return; }
    if (isOffline() && hiddenAt && Date.now() - hiddenAt >= LOCK_AFTER) lockNow();
  });
  return null;
}

// ===================== PRZYKŁAD ZE STRONY (www, /app/#demo) =====================
// Link „Zobacz gotowe przykładowe zlecenie – bez konta”: bez logowania, dane tylko w pamięci karty. Nic nie zapisujemy
// i nic nie wysyłamy. Zapamiętane konto w tej przeglądarce zostaje nietknięte – działa po wejściu na /app/.
export const DEMO_HASH = '#demo';
export const isDemo = () => demoOn;
function startDemo() {
  sess = null; demoOn = true; // tylko w pamięci: bez saveSess()
  store.open(null);
  store.onSaved = null;
  sync.status = 'guest'; notify();
  // powrót strzałką „wstecz”: przeglądarka przywraca zamrożoną kartę ze zmianami – zaczynamy przykład od nowa
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
  return null;
}
function demoSheet() {
  const s = sheet(t("Przykładowe zlecenie"), h('div', { class: 'form account-menu' },
    h('p', {}, t("To przykład do obejrzenia. Możesz wszystko zmieniać, ale zmiany znikną po zamknięciu karty.")),
    h('button', { class: 'btn block primary', onclick: () => { s.close(); guestAuth('register'); } }, ...icLabel('user', t("Załóż darmowe konto"))),
    h('button', { class: 'btn block', onclick: () => { s.close(); guestAuth('login'); } }, t("Mam konto – zaloguj się"))));
  return s;
}

// ===================== TRYB OFFLINE (APK, bez konta na stałe) =====================
// Na życzenie montera: aplikacja bez konta, bez limitu dni i bez synchronizacji – zlecenia są tylko w tym telefonie.
// Hasło zostaje: aplikacja pyta o nie przy każdym uruchomieniu i po 5 minutach w tle. W telefonie jest tylko
// skrót hasła (PBKDF2, jak przy koncie) i skrót klucza odzyskiwania – samego hasła ani klucza nie ma nigdzie.
// Darmowe konto można założyć w każdej chwili – zlecenia przechodzą na nie jak z 7 dni bez konta.
const UNLOCKED = 'floorio-offline-open'; // sessionStorage: odblokowane w tym uruchomieniu (przeładowanie nie pyta drugi raz)
const LOCK_AFTER = 5 * 60e3;
const offlineAllowed = () => guestAllowed() && !guestRec()?.done;
export const isOffline = () => guestOn && !!guestRec()?.offline;
const pwHash = (salt, password) => deriveKeys(`offline:${salt}`, password).then((k) => k.auth);
const newSalt = () => b64(crypto.getRandomValues(new Uint8Array(16)));
const setUnlocked = (v) => { try { if (v) sessionStorage.setItem(UNLOCKED, '1'); else sessionStorage.removeItem(UNLOCKED); } catch { /* brak */ } };
const isUnlocked = () => { try { return sessionStorage.getItem(UNLOCKED) === '1'; } catch { return false; } };
const pwField = (ac, ph) => {
  const inp = h('input', { type: 'password', autocomplete: ac, placeholder: ph, required: true });
  const eye = h('button', { type: 'button', class: 'pw-eye', 'aria-label': t("Pokaż hasło"), onclick: () => { inp.type = inp.type === 'password' ? 'text' : 'password'; } }, icon('eye'));
  return { inp, el: h('div', { class: 'pw-wrap' }, inp, eye) };
};
const pwProblem = (a, b) => (a.length < 8 ? t("Hasło musi mieć co najmniej 8 znaków.") : a !== b ? t("Hasła się różnią.") : '');

/** Włączenie trybu offline: hasło + klucz odzyskiwania. Zwraca klucz (do pokazania) albo null, gdy anulowano. */
function offlineSetupDlg() {
  return new Promise((done) => {
    const pw = pwField('new-password', t("co najmniej 8 znaków")), pw2 = pwField('new-password', t("powtórz hasło"));
    const err = h('div', { class: 'auth-err' });
    let code = null;
    sheet(t("Praca offline, bez konta"), h('div', { class: 'form' },
      h('p', {}, t("Aplikacja działa bez konta i bez internetu, bez limitu dni. Zlecenia są zapisane tylko w tym telefonie – nic nie wysyłamy na serwer.")),
      h('p', { class: 'small warn' }, t("Bez synchronizacji: po zgubieniu telefonu, resecie albo odinstalowaniu aplikacji zlecenia przepadną. Rób kopię zapasową (Ustawienia → Kopia zapasowa na Dysku Google).")),
      h('p', { class: 'small' }, t("Hasło chroni zlecenia i dane klientów – aplikacja zapyta o nie przy każdym uruchomieniu i po 5 minutach przerwy.")),
      field(t("Hasło"), pw.el), field(t("Powtórz hasło"), pw2.el), err,
      h('p', { class: 'muted small' }, t("Darmowe konto możesz założyć później w każdej chwili – wszystko, co masz, przejdzie na nie."))), {
      actions: [{ label: t("Anuluj"), value: false }, { label: t("Włącz tryb offline"), primary: true, onClick: async () => {
        const bad = pwProblem(pw.inp.value, pw2.inp.value);
        if (bad) { err.textContent = bad; return false; }
        err.textContent = t("Zabezpieczam…");
        const salt = newSalt(), c = newRecoveryCode();
        const [hash, rk] = await Promise.all([pwHash(salt, pw.inp.value), recoveryKeys(c)]);
        const now = Date.now();
        const g = guestRec() || { start: now };
        g.seen = Math.max(+g.seen || 0, now);
        g.offline = { salt, hash, rec: rk.auth, since: new Date(now).toISOString() };
        localStorage.setItem(GUEST, JSON.stringify(g));
        localStorage.setItem('floorio-app', '1');
        setUnlocked(true);
        code = c;
      } }],
      onClose: () => done(code),
    });
    setTimeout(() => pw.inp.focus(), 60);
  });
}
/** Z ekranu logowania albo z aplikacji bez konta: włącz tryb offline i pokaż klucz odzyskiwania. */
async function chooseOffline() {
  const code = await offlineSetupDlg();
  if (!code) return false;
  showRecoveryCode(code, true, true);
  if (guestOn) { sync.status = 'guest'; notify(); store.emit('merged'); } // odświeżenie ekranu głównego (bez paska 7 dni)
  return true;
}

/** Ekran hasła trybu offline. overlay – blokada nad otwartą aplikacją (po przerwie / „Zablokuj teraz”). */
function lockScreen(root, { overlay = false } = {}) {
  return new Promise((done) => {
    const el = h('div', { class: `auth-screen ${overlay ? 'lock-overlay' : ''}` }, h('div', { class: 'auth-bg', 'aria-hidden': 'true' }));
    const box = h('div', { class: 'auth-box' });
    el.append(box);
    root.append(el);
    document.getElementById('splash')?.remove();
    const err = h('div', { class: 'auth-err' });
    let mode = 'unlock', busy = false, wipeAsk = false;
    const finish = () => { setUnlocked(true); el.classList.add('leaving'); setTimeout(() => el.remove(), 260); done(); };
    const run = async (form, fn) => {
      if (busy) return;
      busy = true; err.textContent = '';
      const btn = form.querySelector('button[type=submit]'); btn.disabled = true;
      const label = btn.textContent; btn.textContent = t("Sprawdzam…");
      try { await fn(); } catch (e) { err.textContent = e.message; btn.disabled = false; btn.textContent = label; } finally { busy = false; }
    };
    const draw = () => {
      box.innerHTML = '';
      const head = h('div', { class: 'auth-head' }, h('div', { class: 'auth-logo', html: LOGO_SVG }), h('h1', {}, APP_NAME), h('p', {}, t("Tryb offline – zlecenia tylko w tym telefonie")));
      let form;
      if (mode === 'unlock') {
        const pw = pwField('current-password', t("Hasło"));
        form = h('form', { class: 'auth-form' }, field(t("Hasło"), pw.el), err,
          h('button', { class: 'btn primary block', type: 'submit' }, ...icLabel('lock', t("Odblokuj"))),
          h('button', { type: 'button', class: 'link-btn auth-forgot', onclick: () => { mode = 'recover'; err.textContent = ''; draw(); } }, t("Nie pamiętam hasła")));
        form.onsubmit = (e) => { e.preventDefault(); run(form, async () => {
          const o = guestRec()?.offline;
          if (!o || (await pwHash(o.salt, pw.inp.value)) === o.hash) return finish();
          pw.inp.value = ''; pw.inp.focus();
          throw new Error(t("Hasło jest niepoprawne."));
        }); };
        setTimeout(() => pw.inp.focus(), 60);
      } else {
        const code = h('input', { type: 'text', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX', required: true, class: 'mono' });
        const pw = pwField('new-password', t("co najmniej 8 znaków")), pw2 = pwField('new-password', t("powtórz hasło"));
        const wipeBtn = h('button', { type: 'button', class: `btn block ${wipeAsk ? 'danger' : ''}`, onclick: () => {
          if (!wipeAsk) { wipeAsk = true; draw(); return; }
          // bez hasła i klucza: na wyraźne życzenie – nowy start (zlecenia z telefonu znikają)
          for (const k of [GUEST_DATA, GUEST]) localStorage.removeItem(k);
          setUnlocked(false);
          location.reload();
        } }, wipeAsk ? t("Na pewno – usuń zlecenia z telefonu") : t("Usuń dane i zacznij od nowa"));
        form = h('form', { class: 'auth-form' },
          h('div', { class: 'callout small' }, h('b', {}, t("Nowe hasło. ")), t("Wpisz klucz odzyskiwania (32 znaki zapisane przy włączaniu trybu offline) i nowe hasło. Zlecenia zostają.")),
          field(t("Klucz odzyskiwania"), code), field(t("Nowe hasło"), pw.el), field(t("Powtórz hasło"), pw2.el), err,
          h('button', { class: 'btn primary block', type: 'submit' }, t("Ustaw nowe hasło")),
          h('button', { type: 'button', class: 'link-btn auth-forgot', onclick: () => { mode = 'unlock'; wipeAsk = false; err.textContent = ''; draw(); } }, t("← Wróć")),
          h('p', { class: 'muted small center' }, t("Nie masz klucza? Bez hasła ani klucza zleceń nie da się otworzyć – nikt nie ma ich kopii. Możesz tylko usunąć dane z tego telefonu i zacząć od nowa.")),
          wipeAsk ? h('p', { class: 'warn small center' }, t("Wszystkie zlecenia i dane klientów z tego telefonu zostaną usunięte. Tego nie da się cofnąć.")) : null,
          wipeBtn);
        form.onsubmit = (e) => { e.preventDefault(); run(form, async () => {
          if (!validRecovery(code.value)) throw new Error(t("Klucz odzyskiwania ma 32 znaki (np. ABCD-EFGH-…)."));
          const bad = pwProblem(pw.inp.value, pw2.inp.value);
          if (bad) throw new Error(bad);
          const g = guestRec();
          if (!g?.offline || (await recoveryKeys(code.value)).auth !== g.offline.rec) throw new Error(t("Klucz odzyskiwania jest niepoprawny."));
          const salt = newSalt();
          g.offline = { ...g.offline, salt, hash: await pwHash(salt, pw.inp.value) };
          localStorage.setItem(GUEST, JSON.stringify(g));
          finish();
          setTimeout(() => toast(t("Nowe hasło ustawione."), 3000), 300);
        }); };
      }
      box.append(h('div', { class: 'auth-card' }, head, form));
    };
    draw();
  });
}
/** Start aplikacji w trybie offline: hasło, chyba że już podane w tym uruchomieniu. */
async function unlockOffline(root) { if (!isUnlocked()) await lockScreen(root); }
/** „Zablokuj teraz” albo powrót po przerwie: ekran hasła nad aplikacją. */
let locking = false;
async function lockNow() {
  if (locking) return;
  locking = true; setUnlocked(false); store.save(true);
  try { await lockScreen(document.body, { overlay: true }); } finally { locking = false; }
}
/** Zmiana hasła trybu offline (obecne + nowe). */
function offlinePasswordDlg() {
  const cur = pwField('current-password', t("obecne hasło"));
  const pw = pwField('new-password', t("co najmniej 8 znaków")), pw2 = pwField('new-password', t("powtórz hasło"));
  const err = h('div', { class: 'auth-err' });
  sheet(t("Zmień hasło"), h('div', { class: 'form' }, field(t("Obecne hasło"), cur.el), field(t("Nowe hasło"), pw.el), field(t("Powtórz hasło"), pw2.el), err), {
    actions: [{ label: t("Anuluj") }, { label: t("Zmień hasło"), primary: true, onClick: async () => {
      const bad = pwProblem(pw.inp.value, pw2.inp.value);
      if (bad) { err.textContent = bad; return false; }
      err.textContent = t("Zabezpieczam…");
      const g = guestRec();
      if (!g?.offline || (await pwHash(g.offline.salt, cur.inp.value)) !== g.offline.hash) { err.textContent = t("Obecne hasło jest niepoprawne."); return false; }
      const salt = newSalt();
      g.offline = { ...g.offline, salt, hash: await pwHash(salt, pw.inp.value) };
      localStorage.setItem(GUEST, JSON.stringify(g));
      toast(t("Hasło zmienione."));
    } }],
  });
  setTimeout(() => cur.inp.focus(), 60);
}
/** Z aplikacji bez konta: ekran rejestracji / logowania (dane zostają w telefonie i przechodzą na konto). */
export function guestAuth(mode = 'register') {
  store.save(true);
  if (demoOn) clearHash(); // z przykładu do ekranu konta, a nie znowu do przykładu
  try { sessionStorage.setItem(AUTH_MODE, mode); } catch { /* brak */ }
  location.reload();
}
/** Po zalogowaniu: zlecenia zapisane bez konta przechodzą na konto. Wywołane po pobraniu danych konta z serwera. */
function adoptGuest() {
  const g = guestRec();
  if (g && !g.done) localStorage.setItem(GUEST, JSON.stringify({ ...g, done: true }));
  const raw = localStorage.getItem(GUEST_DATA);
  if (!raw) return;
  let old; try { old = normalizeState(JSON.parse(raw)); } catch { localStorage.removeItem(GUEST_DATA); return; }
  const n = old.projects.length;
  const c = store.state.settings?.company || {};
  // ustawienia (dane firmy, stawki) z telefonu – przy nowym koncie albo gdy konto ich jeszcze nie ma
  const takeSettings = justRegistered || (!store.state.projects.length && !c.name && !c.phone);
  const merged = mergeStates(store.state, old);
  if (takeSettings) merged.settings = old.settings;
  store.state = normalizeState(merged);
  store.save(true); // zapis pod kontem + wysyłka na serwer
  store.emit('merged');
  localStorage.removeItem(GUEST_DATA);
  if (n) setTimeout(() => toast(t("Zlecenia z telefonu są już na Twoim koncie: {0}", n), 3500), 900);
}
/** Okno „Pracujesz bez konta” (kropka zapisu, menu konta, wizytówka). */
export function guestSheet(app) {
  const left = guestDaysLeft();
  const off = isOffline();
  const s = sheet(off ? t("Tryb offline") : t("Pracujesz bez konta"), h('div', { class: 'form account-menu' },
    off ? h('p', {}, t("Pracujesz bez konta i bez synchronizacji – zlecenia są zapisane tylko w tym telefonie i chronione hasłem.")) : h('p', {}, t("Zlecenia są zapisane tylko w tym telefonie.")),
    off ? h('p', { class: 'small muted' }, t("Rób kopię zapasową (Ustawienia → Kopia zapasowa na Dysku Google). Gdy zechcesz synchronizacji, załóż darmowe konto – wszystko, co masz, przejdzie na nie."))
      : h('p', { class: 'small' }, t("Załóż darmowe konto – wszystko, co masz, zostanie, a zlecenia zapiszą się też zaszyfrowane na serwerze. Po zgubieniu telefonu nie przepadną, a otworzysz je też na komputerze.")),
    off ? null : h('p', { class: `small ${left <= 2 ? 'warn' : 'muted'}` }, t("Dni bez konta do końca: {0}. Potem aplikacja poprosi o założenie konta.", left)),
    h('button', { class: `btn block ${off ? '' : 'primary'}`, onclick: () => { s.close(); guestAuth('register'); } }, ...icLabel('user', t("Załóż darmowe konto"))),
    h('button', { class: 'btn block', onclick: () => { s.close(); guestAuth('login'); } }, t("Mam konto – zaloguj się")),
    off ? h('button', { class: 'btn block', onclick: () => { s.close(); lockNow(); } }, ...icLabel('lock', t("Zablokuj teraz"))) : null,
    off ? h('button', { class: 'btn block', onclick: () => { s.close(); offlinePasswordDlg(); } }, t("Zmień hasło")) : null,
    !off && offlineAllowed() ? h('button', { class: 'btn block', onclick: () => { s.close(); chooseOffline(); } }, ...icLabel('lock', t("Zostań bez konta – tryb offline"))) : null,
    app ? h('button', { class: 'btn block', onclick: () => { s.close(); app.openSettings(); } }, ...icLabel('gear', t("Ustawienia"))) : null,
    app ? h('button', { class: 'btn block', onclick: () => { s.close(); app.feedback('menu konta'); } }, ...icLabel('chat', t("Zgłoś uwagę lub błąd"))) : null));
  return s;
}
/** Dyskretny pasek na ekranie głównym (null, gdy jest konto albo wybrano tryb offline). */
export function guestBanner() {
  if (demoOn) return h('button', { class: 'guest-strip', type: 'button', onclick: () => demoSheet() }, icon('cloud'),
    h('span', {}, t("To przykład – zmiany znikną po zamknięciu karty.")), h('b', {}, t("Załóż konto")));
  if (!guestOn || isOffline()) return null;
  const left = guestDaysLeft();
  const urgent = left <= 2;
  return h('button', { class: `guest-strip ${urgent ? 'urgent' : ''}`, type: 'button', onclick: () => guestSheet() },
    icon('cloud'),
    h('span', {}, urgent ? t("Dni bez konta do końca: {0}. Załóż darmowe konto – nic nie stracisz.", left)
      : t("Bez konta · zlecenia tylko w telefonie. Załóż darmowe konto, żeby nic nie stracić.")),
    h('b', {}, t("Załóż konto")));
}
/** Karta w Ustawieniach zamiast „Konto”. */
function guestCard() {
  if (demoOn) return h('div', { class: 'card account-card', id: 'account' }, h('h3', {}, t("Konto")),
    h('p', { class: 'small' }, t("To przykład do obejrzenia. Możesz wszystko zmieniać, ale zmiany znikną po zamknięciu karty.")),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn small primary', onclick: () => guestAuth('register') }, ...icLabel('user', t("Załóż darmowe konto"))),
      h('button', { class: 'btn small', onclick: () => guestAuth('login') }, t("Mam konto – zaloguj się"))));
  const left = guestDaysLeft();
  const off = isOffline();
  return h('div', { class: 'card account-card', id: 'account' },
    h('h3', {}, off ? t("Tryb offline") : t("Konto")),
    off ? h('p', { class: 'small' }, t("Pracujesz bez konta i bez synchronizacji – zlecenia są tylko w tym telefonie i chronione hasłem. Rób kopię zapasową. Gdy zechcesz synchronizacji, załóż darmowe konto – wszystko, co masz, przejdzie na nie."))
      : h('p', { class: 'small' }, t("Pracujesz bez konta – zlecenia są zapisane tylko w tym telefonie. Załóż darmowe konto: wszystko, co już masz, przejdzie na nie.")),
    off ? null : h('p', { class: `small ${left <= 2 ? 'warn' : 'muted'}` }, t("Dni bez konta do końca: {0}. Potem aplikacja poprosi o założenie konta.", left)),
    h('div', { class: 'btn-row' },
      off ? h('button', { class: 'btn small', onclick: () => offlinePasswordDlg() }, t("Zmień hasło")) : null,
      off ? h('button', { class: 'btn small', onclick: () => lockNow() }, ...icLabel('lock', t("Zablokuj teraz"))) : null,
      !off && offlineAllowed() ? h('button', { class: 'btn small', onclick: () => chooseOffline().then((ok) => { if (ok) document.getElementById('account')?.replaceWith(guestCard()); }) }, ...icLabel('lock', t("Zostań bez konta – tryb offline"))) : null,
      h('button', { class: `btn small ${off ? '' : 'primary'}`, onclick: () => guestAuth('register') }, ...icLabel('user', t("Załóż darmowe konto"))),
      h('button', { class: 'btn small', onclick: () => guestAuth('login') }, t("Mam konto – zaloguj się")),
      IS_APK ? h('button', { class: 'btn small', onclick: () => checkUpdate(true) }, t("Sprawdź aktualizacje")) : null),
    h('div', { class: 'legal-row small' },
      h('a', { href: legalUrl('regulamin.html'), target: '_blank', rel: 'noopener' }, t("Regulamin")),
      h('a', { href: legalUrl('prywatnosc.html'), target: '_blank', rel: 'noopener' }, t("Polityka prywatności"))));
}

// ===================== START APLIKACJI =====================
/** Czeka na zalogowanie i otwiera dane konta. Zwraca użytkownika. */
const inviteToken = () => (location.hash.match(/zaproszenie=([A-Za-z0-9_-]{10,100})/) || [])[1] || null;
const clearHash = () => { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* brak */ } };

/** www bez „zapamiętaj mnie”, przeglądarka była zamknięta: wyślij zaległe zmiany, wyloguj, wyczyść przeglądarkę. */
async function endEphemeral() {
  const uid = sess?.user?.id || localStorage.getItem(EPHEMERAL);
  if (sess?.token && sess.user && encKey()) {
    store.open(userKey());
    Object.assign(sync, { rev: 0, dirty: false, last: null }, readLS(metaKey()) || {});
    if (sync.dirty) await Promise.race([push(), new Promise((r) => setTimeout(r, 8000))]);
    await api('/logout', { method: 'POST' }).catch(() => {});
    clearTimeout(store._t);
    if (!sync.dirty) { localStorage.removeItem(userKey()); localStorage.removeItem(metaKey()); }
    store.key = null;
  }
  for (const k of [KEY_PREFIX + uid, REC_PREFIX + uid, AUTH_KEY, EPHEMERAL]) localStorage.removeItem(k);
  sess = null;
  Object.assign(sync, { rev: 0, dirty: false, last: null, status: 'idle' });
}

export async function boot(root) {
  if (!IS_APK && location.hash === DEMO_HASH) return startDemo();
  sessionStorage.removeItem('monter-admin-view'); // dawny podgląd cudzego konta – już nie istnieje
  if (ephemeralEnded) { ephemeralEnded = false; await endEphemeral().catch(() => {}); }
  if (!sess?.token) {
    let mode = null; try { mode = sessionStorage.getItem(AUTH_MODE); sessionStorage.removeItem(AUTH_MODE); } catch { /* brak */ }
    const g = guestRec();
    if (guestAllowed() && !g?.done) {
      const left = g ? guestDaysLeft() : GUEST_DAYS;
      // tryb offline: najpierw hasło (chyba że podane już w tym uruchomieniu)
      if (g?.offline && !mode) { await unlockOffline(root); return startGuest(); }
      if (g && left > 0 && !mode) return startGuest();
      // pierwsze uruchomienie: „Zacznij bez konta”; z aplikacji: powrót bez konta; po 7 dniach: konto albo tryb offline
      const r = await loginScreen(root, { guest: !g ? 'new' : left > 0 ? 'back' : 'expired', mode });
      if (r === 'guest' || r === 'offline') { if (guestRec()?.offline) await unlockOffline(root); return startGuest(); }
    } else await loginScreen(root, { mode });
  } else if (!encKey()) await loginScreen(root, { relogin: sess.user?.login || '' }); // aktualizacja: potrzebne hasło, żeby utworzyć klucz
  else if (inviteToken()) { clearHash(); setTimeout(() => toast(t("Ten link z zaproszeniem jest dla nowej osoby – Ty już masz konto."), 4000), 800); }
  if (sess.user?.pending) await verifyScreen(root);
  // w przeglądarce: prośba o trwałe miejsce, żeby zdjęcia i zlecenia nie znikały przy porządkach przeglądarki
  if (!IS_APK) try { navigator.storage?.persist?.().catch(() => {}); } catch { /* starsza przeglądarka */ }
  store.open(userKey());
  Object.assign(sync, { rev: 0, dirty: false, last: null }, readLS(metaKey()) || {});
  await adoptLegacy();
  store.onSaved = markDirty;
  await Promise.race([pull(), new Promise((r) => setTimeout(r, 6000))]);
  adoptGuest(); // zlecenia zapisane wcześniej bez konta → na konto
  // sprawdzenie konta w tle (np. zablokowane / zmienione uprawnienia)
  api('/me').then((r) => { sess.user = r.user; saveSess(); }).catch((e) => { if (e.status === 401) { sync.status = 'auth'; notify(); } });
  return sess.user;
}

/** Zlecenia zapisane w telefonie przed wprowadzeniem kont – przeniesienie na konto. */
async function adoptLegacy() {
  const raw = localStorage.getItem(LEGACY_KEY);
  if (!raw) return;
  let old; try { old = normalizeState(JSON.parse(raw)); } catch { localStorage.removeItem(LEGACY_KEY); return; }
  const n = old.projects.length;
  const fresh = !store.state.projects.length && sync.rev === 0;
  if (n && !(await confirmDlg(t("W tym telefonie są zlecenia zapisane przed wprowadzeniem kont ({0}). Przenieść je na Twoje konto?", n), { ok: t("Przenieś"), cancel: t("Nie teraz") }))) return;
  const merged = mergeStates(store.state, old);
  if (fresh) { merged.settings = old.settings; merged.customProducts = old.customProducts; }
  store.state = normalizeState(merged);
  localStorage.setItem(userKey(), JSON.stringify(store.state));
  localStorage.removeItem(LEGACY_KEY);
  sync.dirty = true; sync.gen++; saveMeta();
  if (n) toast(t("Przeniesiono zleceń: {0}", n));
}

export async function logout(all = false) {
  if (sync.dirty) await push();
  if (sync.dirty && !(await confirmDlg(t("Części zmian nie udało się wysłać (brak internetu). Zostaną w tym telefonie i wyślą się po ponownym zalogowaniu na to konto. Wylogować?"), { ok: t("Wyloguj") }))) return;
  await api(all ? '/logout-all' : '/logout', { method: 'POST' }).catch(() => {});
  store.onSaved = null; clearTimeout(store._t);
  if (!sync.dirty) { localStorage.removeItem(userKey()); localStorage.removeItem(metaKey()); store.key = null; } // bez kopii w telefonie
  localStorage.removeItem(KEY_PREFIX + sess.user.id);
  localStorage.removeItem(REC_PREFIX + sess.user.id);
  localStorage.removeItem(AUTH_KEY);
  localStorage.removeItem(EPHEMERAL);
  location.reload();
}

// ===================== EKRAN LOGOWANIA =====================
/** Logo aplikacji (jodełka) – SVG. */
export const LOGO_PATH = 'M33,44 L53.2,30.53 L53.2,38.53 L33,52 Z M54.8,30.53 L75,44 L75,52 L54.8,38.53 Z M33,56 L53.2,42.53 L53.2,50.53 L33,64 Z M54.8,42.53 L75,56 L75,64 L54.8,50.53 Z M33,68 L53.2,54.53 L53.2,62.53 L33,76 Z M54.8,54.53 L75,68 L75,76 L54.8,62.53 Z';
export const LOGO_SVG = `<svg viewBox="0 0 108 108" aria-hidden="true"><rect width="108" height="108" rx="26" fill="#e0742b"/><path fill="#fff" d="${LOGO_PATH}"/></svg>`;

function loginScreen(root, { relogin = null, guest = null, mode: startMode = null } = {}) {
  return new Promise((done) => {
    const el = h('div', { class: 'auth-screen' }, h('div', { class: 'auth-bg', 'aria-hidden': 'true' }));
    const box = h('div', { class: 'auth-box' });
    el.append(box);
    root.append(el);
    document.getElementById('splash')?.remove();
    let mode = startMode === 'register' || (guest === 'expired' && startMode !== 'login') ? 'register' : 'login';
    let status = null;
    const leave = (v) => { el.classList.add('leaving'); setTimeout(() => el.remove(), 260); done(v); };
    let busy = false;
    let pending2fa = null; // { body: { login, auth }, key, recovery, useRec } – po dobrym haśle, przed kodem 2FA
    // www: „Zapamiętaj mnie na 30 dni” (domyślnie jak ostatnio w tej przeglądarce); w APK zawsze pamiętamy
    let remember = IS_APK || localStorage.getItem(REMEMBER_CHOICE) !== '0';
    const rememberToggle = () => (IS_APK ? null : toggle(t("Zapamiętaj mnie na 30 dni"), remember, (v) => { remember = v; },
      t("Bez zaznaczenia wylogujemy Cię po zamknięciu przeglądarki, a zlecenia znikną z tego komputera. Nie zaznaczaj na cudzym komputerze.")));
    const invTok = inviteToken();
    let invite = invTok ? 'loading' : null; // null | 'loading' | false (nieważne) | { name, role }
    if (invTok) api(`/invite?t=${encodeURIComponent(invTok)}`).then((r) => { invite = r; mode = 'register'; draw(); }).catch((e) => { invite = false; draw(); showErr(e.message); });
    const err = h('div', { class: 'auth-err' });
    const showErr = (m) => { err.textContent = m || ''; };
    const pwInput = (ac, ph = t("Hasło")) => {
      const inp = h('input', { type: 'password', autocomplete: ac, placeholder: ph, required: true, minlength: ac === 'new-password' ? 8 : null });
      const eye = h('button', { type: 'button', class: 'pw-eye', 'aria-label': t("Pokaż hasło"), onclick: () => { inp.type = inp.type === 'password' ? 'text' : 'password'; } }, icon('eye'));
      return { inp, el: h('div', { class: 'pw-wrap' }, inp, eye) };
    };
    const draw = () => {
      box.innerHTML = '';
      const needsAdmin = status?.needsAdmin;
      const inv = invite && invite !== 'loading' && !needsAdmin ? invite : null;
      const canReg = needsAdmin || status?.registrationOpen || !!inv;
      if (needsAdmin || inv) mode = 'register';
      else if (status && !canReg && mode === 'register') mode = 'login';
      if (relogin != null && mode !== '2fa') mode = 'login';
      const head = h('div', { class: 'auth-head' }, h('div', { class: 'auth-logo', html: LOGO_SVG }), h('h1', {}, APP_NAME), h('p', {}, t("Pomiary · ułożenie podłogi · wyceny · zlecenia")));
      const tabs = canReg && !needsAdmin && !inv && relogin == null && mode !== 'recover' && mode !== '2fa' ? h('div', { class: 'segmented auth-tabs' },
        h('button', { type: 'button', class: mode === 'login' ? 'on' : '', onclick: () => { mode = 'login'; showErr(''); draw(); } }, t("Zaloguj się")),
        h('button', { type: 'button', class: mode === 'register' ? 'on' : '', onclick: () => { mode = 'register'; showErr(''); draw(); } }, t("Załóż konto"))) : null;
      const login = h('input', { type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', placeholder: t("np. jan.kowalski lub e-mail"), required: true, value: relogin || '' });
      let form;
      if (mode === '2fa' && pending2fa) {
        // weryfikacja dwuetapowa: hasło już sprawdzone, teraz kod z aplikacji / zapasowy albo (zgubiony telefon) klucz odzyskiwania
        const useRec = pending2fa.useRec;
        const code = useRec
          ? h('input', { type: 'text', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX', required: true, class: 'mono' })
          : h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', autocapitalize: 'characters', spellcheck: 'false', placeholder: '123456', required: true, class: 'mono otp-input', maxlength: 9 });
        // APK: przełącznik tutaj (domyślnie włączony – własny telefon); www: decyduje „Zapamiętaj mnie” z kroku z hasłem
        if (pending2fa.remember == null) pending2fa.remember = remember;
        form = h('form', { class: 'auth-form' },
          h('div', { class: 'callout small' }, h('b', {}, t("Weryfikacja dwuetapowa. ")),
            useRec ? t("Wpisz klucz odzyskiwania (32 znaki zapisane przy zakładaniu konta). Weryfikacja dwuetapowa zostanie wyłączona – włączysz ją potem na nowym telefonie.")
              : t("Wpisz 6-cyfrowy kod z aplikacji uwierzytelniającej albo jeden z kodów zapasowych.")),
          field(useRec ? t("Klucz odzyskiwania") : t("Kod"), code),
          useRec || !IS_APK ? null : toggle(t("Zapamiętaj to urządzenie na 30 dni"), pending2fa.remember, (v) => { pending2fa.remember = v; },
            t("Przez 30 dni zalogujesz się tu samym hasłem. Nie zaznaczaj na cudzym komputerze.")),
          err,
          h('button', { class: 'btn primary block', type: 'submit' }, t("Zaloguj się")),
          !useRec && pending2fa.recovery ? h('button', { type: 'button', class: 'link-btn auth-forgot', onclick: () => { pending2fa.useRec = true; showErr(''); draw(); } }, t("Nie mam telefonu ani kodów zapasowych")) : null,
          h('button', { type: 'button', class: 'link-btn auth-forgot', onclick: () => { pending2fa = null; mode = 'login'; showErr(''); draw(); } }, t("← Wróć do logowania")));
        form.onsubmit = async (e) => {
          e.preventDefault();
          if (useRec && !validRecovery(code.value)) return showErr(t("Klucz odzyskiwania ma 32 znaki (np. ABCD-EFGH-…)."));
          const extra = useRec ? { recAuth: (await recoveryKeys(code.value)).auth } : { otp: code.value.trim(), remember: !!pending2fa.remember };
          submit('/login', { ...pending2fa.body, ...extra }, form);
        };
        setTimeout(() => code.focus(), 50);
      } else if (mode === 'login') {
        const pw = pwInput('current-password');
        form = h('form', { class: 'auth-form' },
          relogin != null ? h('div', { class: 'callout small' }, h('b', {}, t("Nowa wersja szyfruje Twoje dane. ")), t("Wpisz hasło jeszcze raz – telefon utworzy z niego klucz. Zlecenia w telefonie zostają bez zmian.")) : null,
          field(t("Login"), login), field(t("Hasło"), pw.el), rememberToggle(), err, h('button', { class: 'btn primary block', type: 'submit' }, t("Zaloguj się")),
          h('button', { type: 'button', class: 'link-btn auth-forgot', onclick: () => { mode = 'recover'; relogin = null; showErr(''); draw(); } }, t("Nie pamiętam hasła")));
        form.onsubmit = (e) => { e.preventDefault(); submit('/login', { login: login.value, password: pw.inp.value }, form); };
      } else if (mode === 'recover') {
        const code = h('input', { type: 'text', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', placeholder: 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX', required: true, class: 'mono' });
        const pw = pwInput('new-password', t("co najmniej 8 znaków")), pw2 = pwInput('new-password', t("powtórz hasło"));
        form = h('form', { class: 'auth-form' },
          h('div', { class: 'callout small' }, h('b', {}, t("Odzyskiwanie konta. ")), t("Wpisz login i klucz odzyskiwania (zapisany przy zakładaniu konta), a potem nowe hasło. Dane z serwera odszyfruje ten telefon.")),
          field(t("Login"), login), field(t("Klucz odzyskiwania"), code), field(t("Nowe hasło"), pw.el), field(t("Powtórz hasło"), pw2.el),
          err, h('button', { class: 'btn primary block', type: 'submit' }, t("Ustaw nowe hasło")),
          h('button', { type: 'button', class: 'link-btn auth-forgot', onclick: () => { mode = 'login'; showErr(''); draw(); } }, t("← Wróć do logowania")),
          h('p', { class: 'muted small center' }, t("Nie masz klucza odzyskiwania? Bez hasła ani klucza zaszyfrowanych danych nie da się odczytać – nikt nie ma ich kopii. Możesz założyć konto od nowa.")));
        form.onsubmit = (e) => {
          e.preventDefault();
          if (!validRecovery(code.value)) return showErr(t("Klucz odzyskiwania ma 32 znaki (np. ABCD-EFGH-…)."));
          if (pw.inp.value !== pw2.inp.value) return showErr(t("Hasła się różnią."));
          if (pw.inp.value.length < 8) return showErr(t("Hasło musi mieć co najmniej 8 znaków."));
          recoverSubmit(login.value, code.value, pw.inp.value, form);
        };
      } else {
        const name = h('input', { type: 'text', autocomplete: 'name', placeholder: t("Imię i nazwisko lub firma"), value: inv?.name || '' });
        const pw = pwInput('new-password', t("co najmniej 8 znaków")), pw2 = pwInput('new-password', t("powtórz hasło"));
        const code = needsAdmin ? h('input', { type: 'text', autocapitalize: 'characters', autocomplete: 'off', placeholder: t("kod z serwera"), required: true }) : null;
        const needMail = !!status?.requireEmail && !needsAdmin && !inv;
        const email = h('input', { type: 'email', autocomplete: 'email', autocapitalize: 'none', required: needMail, placeholder: needMail ? t("wyślemy link potwierdzający") : t("opcjonalnie – potwierdzenie konta") });
        form = h('form', { class: 'auth-form' },
          needsAdmin ? h('div', { class: 'callout small' }, h('b', {}, t("Pierwsze uruchomienie serwera. ")), t("Zakładasz konto administratora – będziesz zarządzać wszystkimi kontami. Podaj kod z serwera.")) : null,
          inv ? h('div', { class: 'callout small invite-callout' }, h('b', {}, icon('mail'), t("Zaproszenie do zespołu. ")), t("{0}Wymyśl login i hasło – administrator {1}.", inv.name ? t("Dla: {0}. ", inv.name) : '', inv.role === 'admin' ? t("nadał Ci uprawnienia administratora") : t("zobaczy Twoje konto w panelu"))) : null,
          field(t("Nazwa"), name), field(t("Login"), login), field(t("E-mail"), email), field(t("Hasło"), pw.el), field(t("Powtórz hasło"), pw2.el),
          code ? field(t("Kod administratora"), code) : null,
          err, h('button', { class: 'btn primary block', type: 'submit' }, needsAdmin ? t("Załóż konto administratora") : t("Załóż konto")),
          h('p', { class: 'muted small center legal-note' }, ...legalLinks()));
        form.onsubmit = (e) => {
          e.preventDefault();
          if (pw.inp.value !== pw2.inp.value) return showErr(t("Hasła się różnią."));
          if (pw.inp.value.length < 8) return showErr(t("Hasło musi mieć co najmniej 8 znaków."));
          if (needMail && !email.value.trim()) return showErr(t("Podaj adres e-mail – wyślemy na niego link potwierdzający konto."));
          submit('/register', { login: login.value, password: pw.inp.value, name: name.value, email: email.value.trim() || undefined, lang: curLang(), setupCode: code?.value, invite: inv ? invTok : undefined }, form);
        };
      }
      const nGuest = guest ? guestCount() : 0;
      // tryb offline (na stałe bez konta, z hasłem) – tylko w APK, na wyraźne życzenie
      const offlineBtn = guest && !invTok && mode !== '2fa' && mode !== 'recover' && !guestRec()?.offline
        ? h('button', { type: 'button', class: `btn block ${guest === 'expired' ? '' : 'ghost'} auth-offline`, onclick: () => chooseOffline().then((ok) => { if (ok) leave('offline'); }) },
          ...icLabel('lock', guest === 'expired' ? t("Zostań bez konta – tryb offline") : t("Tylko offline, bez konta na stałe"))) : null;
      const guestTop = guest === 'new' && !invTok && (mode === 'login' || mode === 'register') ? h('div', { class: 'auth-guest' },
        h('button', { type: 'button', class: 'btn primary block', onclick: () => leave('guest') }, t("Zacznij bez konta")),
        h('p', { class: 'muted small center' }, t("Przez 7 dni bez rejestracji – zlecenia zapisują się w telefonie. Potem załóż darmowe konto, a wszystko przejdzie na nie.")),
        offlineBtn,
        offlineBtn ? h('p', { class: 'muted small center' }, t("Bez konta i bez limitu dni: zlecenia tylko w telefonie, bez synchronizacji, chronione hasłem.")) : null,
        h('div', { class: 'auth-or' }, h('span', {}, t("albo"))))
        : guest === 'expired' ? h('div', {}, h('div', { class: 'callout small' }, h('b', {}, t("Minęło 7 dni bez konta. ")), t("Załóż darmowe konto albo zaloguj się, żeby dalej korzystać z aplikacji."), ' ',
          nGuest ? t("Zlecenia z tego telefonu ({0}) przejdą na konto – nic nie stracisz.", nGuest) : null),
          offlineBtn ? h('div', { class: 'auth-guest' }, offlineBtn, h('p', { class: 'muted small center' }, t("Bez konta i bez limitu dni: zlecenia tylko w telefonie, bez synchronizacji, chronione hasłem.")), h('div', { class: 'auth-or' }, h('span', {}, t("albo")))) : null)
        : guest === 'back' && nGuest ? h('div', { class: 'callout small' }, t("Zlecenia z tego telefonu ({0}) przejdą na konto – nic nie stracisz.", nGuest)) : null;
      const guestBack = guest === 'back' && mode !== '2fa' ? h('button', { type: 'button', class: 'link-btn auth-forgot', onclick: () => leave('guest') }, guestRec()?.offline ? t("← Wróć do trybu offline") : t("← Wróć do aplikacji bez konta")) : null;
      box.append(h('div', { class: 'auth-card' }, head, guestTop, tabs, form, guestBack,
        status === null ? h('p', { class: 'muted small center' }, t("Łączenie z serwerem…")) : null,
        status === false ? h('p', { class: 'warn small center' }, t("Brak połączenia z serwerem. Pierwsze logowanie wymaga internetu – potem aplikacja działa też offline.")) : null,
        status && !canReg ? h('p', { class: 'muted small center' }, IS_APK ? t("Konto zakłada administrator. Masz link z zaproszeniem? Otwórz go w przeglądarce telefonu, a potem zaloguj się tutaj.") : t("Konto zakłada administrator albo wysyła Ci link z zaproszeniem.")) : null,
        h('p', { class: 'muted small center' }, t("Zlecenia są szyfrowane w telefonie – serwer ich nie widzi. Zapamiętaj hasło: bez niego dane z serwera są nie do odczytania."))),
      IS_APK ? null : h('a', { class: 'auth-apk', href: '/apk/', onclick: (e) => { e.preventDefault(); downloadApkLink(); } }, ...icLabel('download', t("Aplikacja na Androida"))),
      IS_APK ? null : h('a', { class: 'auth-home', href: '/' }, t("← Strona główna")));
      if (mode !== '2fa' && guest !== 'new') setTimeout(() => login.focus(), 50);
    };
    const submit = async (path, { password, ...body }, form) => {
      // zapamiętane urządzenie: serwer nie zapyta o kod 2FA (hasło i tak sprawdza)
      const trust = path === '/login' && !body.otp && !body.recAuth ? localStorage.getItem(trustKey(body.login)) : null;
      if (trust) body = { ...body, trust };
      // www: sesja na serwerze 30 dni z „zapamiętaj mnie”, bez niego 1 dzień (i tak kończy się z zamknięciem przeglądarki)
      if (path === '/login' && !IS_APK) body = { ...body, days: remember ? 30 : 1 };
      if (busy) return;
      showErr('');
      const btn = form.querySelector('button[type=submit]'); btn.disabled = true; busy = true;
      const label = btn.textContent; btn.textContent = t("Zabezpieczam…");
      try {
        // hasło nie wychodzi z telefonu: na serwer idzie tylko klucz logowania (w kroku 2FA – ten sam, wyliczony wcześniej)
        const { key, auth } = password === undefined && pending2fa ? { key: pending2fa.key, auth: pending2fa.body.auth } : await deriveKeys(body.login, password);
        let r;
        try { r = await api(path, { method: 'POST', body: { ...body, auth } }); }
        catch (e) {
          // konto sprzed szyfrowania: jednorazowo hasło sprawdza jeszcze serwer, potem już tylko klucz logowania
          if (path === '/login' && e.data?.legacy) r = await api(path, { method: 'POST', body: { ...body, auth, password } });
          else if (path === '/login' && e.data?.need2fa && !e.data.bad) {
            // hasło dobre, konto ma weryfikację dwuetapową → drugi krok (zapamiętanie wygasło albo zostało cofnięte)
            if (trust) localStorage.removeItem(trustKey(body.login));
            pending2fa = { body: { login: body.login, auth }, key, recovery: !!e.data.recovery, useRec: false };
            mode = '2fa'; busy = false; draw(); return;
          } else throw e;
        }
        pending2fa = null;
        if (r.trust) localStorage.setItem(trustKey(body.login), r.trust);
        else if (body.recAuth || !r.user.twofa) localStorage.removeItem(trustKey(body.login));
        localStorage.setItem(KEY_PREFIX + r.user.id, key);
        sess = { token: r.token, user: r.user }; saveSess();
        if (!IS_APK) {
          const keep = path !== '/login' || remember;
          if (path === '/login') localStorage.setItem(REMEMBER_CHOICE, keep ? '1' : '0');
          if (keep) localStorage.removeItem(EPHEMERAL); else { localStorage.setItem(EPHEMERAL, r.user.id); setLive(); }
        }
        if (invTok) clearHash();
        el.classList.add('leaving'); setTimeout(() => el.remove(), 260); done(r.user);
        if (body.recAuth) setTimeout(() => toast(t("Weryfikacja dwuetapowa wyłączona. Włącz ją ponownie na nowym telefonie: Ustawienia → Konto."), 6000), 800);
        else if (body.otp && r.user.twofa && r.user.backupLeft <= 2) setTimeout(() => toast(t("Zostało kodów zapasowych: {0}. Utwórz nowe w Ustawieniach → Konto.", r.user.backupLeft), 6000), 800);
        if (path === '/register') {
          justRegistered = true;
          if (!r.user.pending) toast(r.user.role === 'admin' ? t("Konto administratora założone") : t("Konto założone – witaj!"));
          // od razu klucz odzyskiwania – jedyny ratunek, gdy hasło wyleci z głowy
          createRecovery(auth, key).then((codeTxt) => setTimeout(() => showRecoveryCode(codeTxt, true), 700)).catch(() => {});
        }
      } catch (e) { showErr(e.message); btn.disabled = false; btn.textContent = label; }
      finally { busy = false; }
    };
    /** Nie pamiętam hasła: klucz odzyskiwania → nowe hasło. Stary klucz danych odszyfrowuje telefon, dane przechodzą na nowe hasło. */
    const recoverSubmit = async (loginV, codeV, password, form) => {
      if (busy) return;
      showErr('');
      const btn = form.querySelector('button[type=submit]'); btn.disabled = true; busy = true;
      const label = btn.textContent; btn.textContent = t("Zabezpieczam…");
      try {
        const [{ key, auth }, rk] = await Promise.all([deriveKeys(loginV, password), recoveryKeys(codeV)]);
        const wrapped = await wrapKey(key, rk.wrap);
        const r = await api('/recover', { method: 'POST', body: { login: loginV, recAuth: rk.auth, auth, wrapped } });
        const oldKey = await unwrapKey(r.oldWrapped, rk.wrap);
        sess = { token: r.token, user: r.user }; saveSess();
        localStorage.setItem(KEY_PREFIX + r.user.id, key);
        localStorage.setItem(REC_PREFIX + r.user.id, rk.wrap);
        // dane z serwera: odszyfrowujemy starym kluczem, zapisujemy w telefonie; po starcie wyślą się zaszyfrowane nowym hasłem
        try {
          const st = await api('/state');
          if (st.data && isSealed(st.data) && st.data.kid === (await keyId(oldKey))) {
            const remote = normalizeState(await unseal(st.data, oldKey));
            const uk = `${LEGACY_KEY}:u:${r.user.id}`;
            const local = readLS(uk);
            localStorage.setItem(uk, JSON.stringify(local ? mergeStates(normalizeState(local), remote) : remote));
            localStorage.setItem(`monter-sync:${r.user.id}`, JSON.stringify({ rev: st.rev, dirty: true, last: null }));
          }
        } catch { /* dane zostaną w telefonie, jeśli tu były */ }
        el.classList.add('leaving'); setTimeout(() => el.remove(), 260); done(r.user);
        toast(t("Nowe hasło ustawione – dane odzyskane."), 3500);
      } catch (e) { showErr(e.message); btn.disabled = false; btn.textContent = label; }
      finally { busy = false; }
    };
    draw();
    api('/status').then((s) => { status = s; draw(); }).catch(() => { status = false; draw(); });
  });
}

// ===================== POTWIERDZENIE E-MAILA =====================
/** Konto działa dopiero po kliknięciu linku z e-maila. Ekran sam sprawdza, czy link został kliknięty. */
async function verifyScreen(root) {
  const fresh = (r) => { sess.user = r.user; saveSess(); return !r.user.pending; };
  const gone = () => { localStorage.removeItem(KEY_PREFIX + sess.user.id); localStorage.removeItem(REC_PREFIX + sess.user.id); localStorage.removeItem(AUTH_KEY); location.reload(); };
  try { if (fresh(await api('/me'))) return; } catch (e) { if (e.status === 401) { gone(); return new Promise(() => {}); } }
  return new Promise((done) => {
    document.getElementById('splash')?.remove();
    const el = h('div', { class: 'auth-screen' }, h('div', { class: 'auth-bg', 'aria-hidden': 'true' }));
    const box = h('div', { class: 'auth-box' }); el.append(box); root.append(el);
    const msg = h('p', { class: 'muted small center', role: 'status' });
    let changing = false, finished = false, timer = null;
    const finish = () => {
      if (finished) return; finished = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVis);
      el.classList.add('leaving'); setTimeout(() => el.remove(), 260);
      toast(t("E-mail potwierdzony – witaj w Floorsio!"), 3000); done();
    };
    const check = async (manual = false) => {
      try { if (fresh(await api('/me'))) return finish(); if (manual) msg.textContent = t("Jeszcze nie widzimy potwierdzenia. Kliknij link w e-mailu i wróć tutaj."); }
      catch (e) { if (e.status === 401) return gone(); if (manual) msg.textContent = e.offline ? t("Brak internetu – sprawdzimy, gdy wróci zasięg.") : e.message; }
    };
    const onVis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', onVis);
    timer = setInterval(() => { if (document.visibilityState === 'visible') check(); }, 5000);
    const send = async (email) => {
      msg.textContent = '';
      try { fresh(await api('/me/email', { method: 'POST', body: { email, lang: curLang() } })); changing = false; draw(); msg.textContent = t("Wysłano nowy link na {0}.", sess.user.email); }
      catch (e) { msg.textContent = e.message; }
    };
    const quit = async () => { await api('/logout', { method: 'POST' }).catch(() => {}); gone(); };
    const draw = () => {
      box.innerHTML = '';
      const head = h('div', { class: 'auth-head' }, h('div', { class: 'auth-logo', html: LOGO_SVG }), h('h1', {}, t("Potwierdź adres e-mail")),
        h('p', {}, t("Wysłaliśmy link na {0}. Kliknij go – wtedy konto zacznie działać.", sess.user.email)));
      let body;
      if (changing) {
        const inp = h('input', { type: 'email', autocomplete: 'email', autocapitalize: 'none', required: true, value: sess.user.email || '' });
        body = h('form', { class: 'auth-form', onsubmit: (e) => { e.preventDefault(); send(inp.value.trim()); } },
          field(t("Nowy adres e-mail"), inp), h('button', { class: 'btn primary block', type: 'submit' }, t("Wyślij link")),
          h('button', { type: 'button', class: 'link-btn auth-forgot', onclick: () => { changing = false; draw(); } }, t("← Wróć")));
        setTimeout(() => inp.focus(), 50);
      } else {
        body = h('div', { class: 'auth-form' },
          h('button', { class: 'btn primary block', onclick: () => check(true) }, t("Sprawdź, czy konto działa")),
          h('button', { class: 'btn block', onclick: () => send(sess.user.email) }, t("Wyślij link ponownie")),
          h('button', { type: 'button', class: 'link-btn auth-forgot', onclick: () => { changing = true; msg.textContent = ''; draw(); } }, t("Zmień adres e-mail")));
      }
      box.append(h('div', { class: 'auth-card' }, head, body, msg,
        h('p', { class: 'muted small center' }, t("Nie widzisz wiadomości? Zajrzyj do spamu. Niepotwierdzone konto usuniemy po 3 dniach."))),
        h('button', { class: 'link-btn auth-home', onclick: quit }, t("Wyloguj")));
    };
    draw();
  });
}

// ===================== KARTA KONTA (Ustawienia) =====================
const fmtDT = (s) => (s ? new Date(s).toLocaleString(LOC(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export function syncText() {
  if (demoOn) return t("To przykład – zmiany znikną po zamknięciu karty.");
  if (guestOn) return isOffline() ? t("● Tryb offline – bez synchronizacji, zlecenia są tylko w tym telefonie") : t("● Bez konta – zlecenia są tylko w tym telefonie");
  if (sync.status === 'sending') return t("⟳ Wysyłanie zmian…");
  if (sync.status === 'offline') return sync.dirty ? t("● Brak internetu – zmiany są w telefonie, wyślą się później") : t("● Brak internetu – pracujesz na danych z telefonu");
  if (sync.status === 'auth') return t("⚠ Sesja wygasła – wyloguj się i zaloguj ponownie");
  if (sync.status === 'verify') return t("● Potwierdź e-mail – konto zacznie działać po kliknięciu linku");
  if (sync.status === 'error') return t("⚠ Błąd synchronizacji: {0}", sync.error || '');
  if (sync.dirty) return t("● Zmiany czekają na wysłanie");
  return t("✓ Zapisane na koncie · {0}", fmtDT(sync.last));
}
/** Kropka stanu synchronizacji (nagłówek): zielona – zapisane, pomarańczowa – czeka/wysyła, szara – offline, czerwona – błąd. */
export function syncDot() {
  const el = h('button', { class: 'sync-dot', type: 'button', 'aria-label': t("Stan zapisu na koncie"), onclick: (e) => { e.stopPropagation(); if (demoOn) { demoSheet(); return; } if (guestOn) { guestSheet(); return; } toast(syncText(), 3200); if (sync.dirty && navigator.onLine) push(); } }, h('i'));
  updDot(el);
  // słaba referencja – kropka z zamkniętego ekranu nie trzyma się w pamięci
  const ref = new WeakRef(el);
  const off = onSync(() => { const d = ref.deref(); if (d) updDot(d); else off(); });
  return el;
}
function updDot(el) {
  el.dataset.st = isGuest() ? 'off' : sync.status === 'sending' ? 'busy' : sync.status === 'offline' ? 'off' : sync.status === 'auth' || sync.status === 'error' ? 'err' : sync.status === 'verify' || sync.dirty ? 'wait' : 'ok';
  el.title = syncText();
}

// ===================== AKTUALIZACJE APLIKACJI (APK) =====================
const appVersion = () => { try { return +(window.AndroidBridge?.getVersionCode?.() || 0); } catch { return 0; } };
/** Skąd jest aplikacja: 'play' – ze Sklepu Google Play (aktualizuje ją sklep), 'direct' – plik APK ze strony. */
export const appStore = () => { try { return String(window.AndroidBridge?.store?.() || 'direct'); } catch { return 'direct'; } };
export async function checkUpdate(manual = false) {
  if (!IS_APK) { if (manual) toast(t("Wersja w przeglądarce aktualizuje się sama.")); return; }
  if (appStore() === 'play') {
    if (!manual) return;
    // pyta Sklep Play od razu; brak nowej wersji albo błąd – otwiera stronę aplikacji w sklepie (od AAB 27)
    if (typeof window.AndroidBridge?.checkStoreUpdate === 'function') window.AndroidBridge.checkStoreUpdate();
    else location.href = 'https://play.google.com/store/apps/details?id=pl.floorsio.app';
    return;
  }
  const cur = appVersion();
  if (!cur) { if (manual) toast(t("Ta wersja nie obsługuje aktualizacji – zainstaluj nową ręcznie.")); return; }
  const last = +localStorage.getItem('monter-upd-check') || 0;
  if (!manual && Date.now() - last < 6 * 3600e3) return;
  let v;
  try { v = await api('/app-version'); } catch (e) { if (manual) toast(e.offline ? t("Brak internetu – nie mogę sprawdzić wersji.") : t("Nie udało się sprawdzić wersji.")); return; }
  localStorage.setItem('monter-upd-check', String(Date.now()));
  if (!(v.versionCode > cur)) { if (manual) toast(t("Masz najnowszą wersję ({0}).", v.versionName || cur)); return; }
  if (!manual && localStorage.getItem('monter-upd-skip') === String(v.versionCode)) return;
  const url = new URL(v.url, SITE).href;
  sheet(t("Nowa wersja {0}", v.versionName), h('div', {},
    h('div', { class: 'upd-hero', html: LOGO_SVG }),
    h('p', {}, t("Jest nowsza wersja aplikacji {0}. Twoje zlecenia zostają – są w telefonie i na koncie.", APP_NAME)),
    v.notes?.length ? h('ul', { class: 'upd-notes' }, v.notes.map((n) => h('li', {}, n))) : null,
    h('p', { class: 'muted small' }, t("{0}Android zapyta o zgodę na instalację z tej aplikacji – zaznacz „Zezwalaj”.", v.size ? t("{0} MB · ", (v.size / 1048576).toFixed(1)) : ''))), {
    actions: [
      { label: t("Później"), onClick: () => { localStorage.setItem('monter-upd-skip', String(v.versionCode)); } },
      { label: t("Pobierz i zainstaluj"), primary: true, onClick: () => {
        const ok = window.AndroidBridge?.downloadUpdate?.(url, `Floorsio-${v.versionName}.apk`);
        if (!ok) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; document.body.append(a); a.click(); a.remove(); }
        toast(t("Pobieram nową wersję…"), 3000);
      } },
    ],
  });
}
/** Wersja web: link do pobrania APK (najnowsza wersja z serwera). */
export async function downloadApkLink() {
  try { const v = await api('/app-version'); location.href = new URL(v.url, location.origin).href; }
  catch { toast(t("Plik aplikacji jest chwilowo niedostępny.")); }
}

export function accountCard(app) {
  if (isGuest()) return guestCard();
  const u = currentUser();
  const st = h('div', { class: 'muted small sync-line' }, syncText());
  const off = onSync(() => { st.textContent = syncText(); if (!st.isConnected) off(); });
  const secRow = (ic, label, value, ok, btnLabel, onclick) => h('div', { class: `sec-row ${ok ? 'ok' : 'warn'}` }, icon(ic),
    h('div', { class: 'sec-txt' }, h('small', {}, label), h('b', {}, value)), h('button', { class: 'btn small', onclick }, btnLabel));
  const card = h('div', { class: 'card account-card', id: 'account' },
    h('h3', {}, t("Konto")),
    h('div', {}, h('b', {}, u.name || u.login), h('div', { class: 'muted small' }, t("login: {0}{1}", u.login, u.role === 'admin' ? t(" · administrator") : ''))),
    st,
    secRow('lock', t("Klucz odzyskiwania"), u.recovery ? t("utworzony – trzymaj go w bezpiecznym miejscu") : t("brak – bez niego zapomniane hasło = utracone dane"), u.recovery,
      u.recovery ? t("Nowy klucz") : t("Utwórz klucz"), () => recoveryDlg()),
    secRow('phone', t("Weryfikacja dwuetapowa"), u.twofa ? t("włączona · kody zapasowe: {0}", u.backupLeft) : t("wyłączona – samo hasło wystarczy do zalogowania"), !!u.twofa,
      u.twofa ? t("Zarządzaj") : t("Włącz"), () => (u.twofa ? twofaManageDlg() : twofaSetupDlg())),
    secRow('mail', t("E-mail"), u.email ? `${u.email} · ${u.emailVerified ? t("potwierdzony") : u.pending ? t("czeka na potwierdzenie") : t("niepotwierdzony")}` : mailRequired() ? t("nie podano – dodaj adres do wiadomości o koncie") : t("nie podano (opcjonalny)"), !!u.emailVerified || (!u.email && !u.pending && !mailRequired()),
      u.email ? t("Zmień") : t("Dodaj"), () => emailDlg()),
    u.pending ? h('div', { class: 'callout small warn-callout' }, t("Kliknij link z e-maila – wtedy konto zacznie działać. Niepotwierdzone konto zniknie po 3 dniach."), h('br'),
      h('button', { class: 'btn small', onclick: () => resendVerify() }, t("Wyślij link ponownie"))) : null,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn small', onclick: async () => { toast(t("Synchronizacja…")); await pull(() => false); if (sync.dirty) await push(); toast(syncText()); } }, t("Synchronizuj")),
      h('button', { class: 'btn small', onclick: () => passwordDlg() }, t("Zmień hasło")),
      isAdmin() ? h('button', { class: 'btn small primary', onclick: () => app.openAdmin() }, t("Panel administratora")) : null,
      IS_APK ? h('button', { class: 'btn small', onclick: () => checkUpdate(true) }, t("Sprawdź aktualizacje")) : h('button', { class: 'btn small', onclick: () => downloadApkLink() }, ...icLabel('download', t("Aplikacja na Androida")))),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn small primary', onclick: () => logout() }, ...icLabel('logout', t("Wyloguj"))),
      h('button', { class: 'btn small', onclick: () => logoutAllDlg() }, t("Wyloguj na wszystkich urządzeniach"))),
    h('div', { class: 'privacy-note' }, icon('lock'), h('p', { class: 'small' },
      t("Zlecenia i dane klientów są szyfrowane w telefonie Twoim hasłem. Na serwer trafia tylko szyfr – ani serwer, ani administrator nie mogą ich odczytać. Zdjęcia w ogóle nie opuszczają telefonu."))),
    h('div', { class: 'legal-row small' },
      h('a', { href: legalUrl('regulamin.html'), target: '_blank', rel: 'noopener' }, t("Regulamin")),
      h('a', { href: legalUrl('prywatnosc.html'), target: '_blank', rel: 'noopener' }, t("Polityka prywatności")),
      h('button', { class: 'link-btn danger-text', type: 'button', onclick: () => deleteAccountDlg() }, t("Usuń konto"))));
  accountRerender = () => { if (card.isConnected) card.replaceWith(accountCard(app)); };
  return card;
}

// ---------- Wspomóż projekt ----------
// Link do dobrowolnych wpłat ustawia administrator (panel → „Wspomóż projekt”). Wersja ze Sklepu Google Play
// go nie pokazuje: zasady Google wymagają tam płatności przez Google Play.
const DONATE_KEY = 'floorio-donate';
const isPlayBuild = () => { try { return window.AndroidBridge?.store?.() === 'play'; } catch { return false; } };
export const donateUrl = () => (isPlayBuild() ? '' : localStorage.getItem(DONATE_KEY) || '');
export function refreshDonate() {
  return api('/status').then((s) => {
    if (s.donateUrl) localStorage.setItem(DONATE_KEY, s.donateUrl); else localStorage.removeItem(DONATE_KEY);
    const was = mailRequired();
    if (s.requireEmail) localStorage.setItem(REQ_MAIL_KEY, '1'); else localStorage.removeItem(REQ_MAIL_KEY);
    if (was !== mailRequired()) accountRerender?.();
    return donateUrl();
  }).catch(() => donateUrl());
}
// czy serwer wymaga adresu e-mail (zapamiętane z /status) – wtedy nie piszemy, że e-mail jest opcjonalny
const REQ_MAIL_KEY = 'floorio-reqmail';
const mailRequired = () => { try { return localStorage.getItem(REQ_MAIL_KEY) === '1'; } catch { return false; } };
export function openDonate() { const u = donateUrl(); if (u) openExternal(u); }
/** Karta w ustawieniach (null, gdy brak linku albo wersja ze sklepu). */
export function donateCard() {
  const box = h('div', { class: 'card donate-card', id: 'donate' });
  const fill = () => {
    box.innerHTML = '';
    if (!donateUrl()) { box.hidden = true; return; }
    box.hidden = false;
    box.append(h('div', { class: 'donate-head' }, icon('heart'), h('h3', {}, t("Wspomóż projekt"))),
      h('p', { class: 'small' }, t("Floorsio jest darmowe, bez reklam i bez limitów. Jeśli oszczędza Ci czas, możesz dorzucić się dobrowolnie – na serwer i nowe funkcje. Dziękujemy!")),
      h('button', { class: 'btn primary', onclick: openDonate }, ...icLabel('heart', t("Wspomóż projekt"))));
  };
  fill(); refreshDonate().then(fill);
  return box;
}

/** Menu konta z ekranu głównego: kto jest zalogowany, wylogowanie, ustawienia konta. */
export function accountMenu(app) {
  if (demoOn) return demoSheet();
  if (guestOn) return guestSheet(app);
  const u = currentUser();
  const s = sheet(u.name || u.login, h('div', { class: 'form account-menu' },
    h('div', { class: 'muted small' }, t("login: {0}{1}", u.login, u.role === 'admin' ? t(" · administrator") : '')),
    h('div', { class: 'muted small' }, syncText()),
    u.pending ? h('div', { class: 'callout small warn-callout' }, h('b', {}, t("Potwierdź adres e-mail. ")), t("Link wysłaliśmy na {0}. Konto zacznie działać po kliknięciu linku.", u.email),
      h('br'), h('button', { class: 'btn small', onclick: () => { s.close(); resendVerify(); } }, t("Wyślij link ponownie")), ' ',
      h('button', { class: 'btn small', onclick: () => { s.close(); emailDlg(); } }, t("Zmień adres"))) : null,
    u.recovery ? null : h('div', { class: 'callout small warn-callout' }, h('b', {}, t("Brak klucza odzyskiwania. ")), t("Gdy zapomnisz hasła, dane z serwera będą nie do odzyskania."),
      h('br'), h('button', { class: 'btn small', onclick: () => { s.close(); recoveryDlg(); } }, t("Utwórz klucz"))),
    h('button', { class: 'btn block', onclick: () => { s.close(); app.openSettings('account'); } }, ...icLabel('gear', t("Konto i bezpieczeństwo"))),
    donateUrl() ? h('button', { class: 'btn block', onclick: () => { s.close(); openDonate(); } }, ...icLabel('heart', t("Wspomóż projekt"))) : null,
    h('button', { class: 'btn block', onclick: () => { s.close(); app.feedback('menu konta'); } }, ...icLabel('chat', t("Zgłoś uwagę lub błąd"))),
    h('button', { class: 'btn block primary', onclick: () => { s.close(); logout(); } }, ...icLabel('logout', t("Wyloguj"))),
    h('button', { class: 'btn block', onclick: () => { s.close(); logoutAllDlg(); } }, t("Wyloguj na wszystkich urządzeniach"))));
}

async function logoutAllDlg() {
  if (!(await confirmDlg(t("Wylogować wszystkie urządzenia, także to? Na każdym trzeba będzie znowu wpisać hasło. Użyj tego, gdy zgubisz telefon albo logowałeś się na cudzym komputerze."), { ok: t("Wyloguj wszędzie") }))) return;
  logout(true);
}

/** Tworzy nowy klucz odzyskiwania: telefon szyfruje nim klucz danych, serwer dostaje szyfr i skrót. Zwraca kod do zapisania. */
async function createRecovery(auth, key) {
  const code = newRecoveryCode();
  const rk = await recoveryKeys(code);
  const r = await api('/recovery', { method: 'POST', body: { auth, recAuth: rk.auth, wrapped: await wrapKey(key, rk.wrap) } });
  localStorage.setItem(REC_PREFIX + r.user.id, rk.wrap);
  sess.user = r.user; saveSess();
  return code;
}
/** Kod pokazujemy raz – do zapisania na papierze / w menedżerze haseł. Nie wysyłamy go e-mailem i nie mamy kopii. */
function showRecoveryCode(code, fresh = false, offline = false) {
  const txt = offline
    ? t("Floorsio – klucz odzyskiwania (tryb offline)\nKlucz: {0}\n\nZachowaj w bezpiecznym miejscu. Służy do ustawienia nowego hasła w tym telefonie, gdy zapomnisz obecnego (ekran hasła → Nie pamiętam hasła).", code)
    : t("Floorsio – klucz odzyskiwania\nLogin: {0}\nKlucz: {1}\n\nZachowaj w bezpiecznym miejscu. Służy do ustawienia nowego hasła, gdy zapomnisz obecnego (Logowanie → Nie pamiętam hasła).", currentUser()?.login || '', code);
  sheet(t("Twój klucz odzyskiwania"), h('div', { class: 'form' },
    fresh ? h('p', {}, h('b', {}, offline ? t("Tryb offline jest włączony. Zapisz jeszcze ten klucz.") : t("Konto jest gotowe. Zapisz jeszcze ten klucz."))) : null,
    h('div', { class: 'recovery-code' }, code),
    h('p', { class: 'small' }, offline ? t("To jedyny sposób na otwarcie zleceń, gdy zapomnisz hasła. Zapisz go na kartce albo w menedżerze haseł. Nikt nie ma jego kopii – ani my, ani ten telefon.")
      : t("To jedyny sposób na odzyskanie danych, gdy zapomnisz hasła. Zapisz go na kartce albo w menedżerze haseł. Nie wysyłamy go e-mailem i nie mamy jego kopii – nawet administrator go nie zna.")),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn small', onclick: async () => { try { await navigator.clipboard.writeText(code); toast(t("Skopiowano")); } catch { toast(t("Nie udało się skopiować – przepisz klucz.")); } } }, t("Kopiuj")),
      h('button', { class: 'btn small', onclick: () => saveFile('floorsio-klucz-odzyskiwania.txt', 'text/plain', new Blob([txt], { type: 'text/plain' }), { share: false }) }, ...icLabel('download', t("Zapisz plik"))),
      h('button', { class: 'btn small', onclick: () => shareText(t("Klucz odzyskiwania Floorsio"), txt) }, t("Udostępnij…")))),
  { actions: [{ label: t("Zapisałem klucz"), primary: true }] });
}
function recoveryDlg() {
  const u = currentUser();
  const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: t("Twoje hasło") });
  const err = h('div', { class: 'auth-err' });
  let busy = false;
  const s = sheet(u.recovery ? t("Nowy klucz odzyskiwania") : t("Klucz odzyskiwania"), h('div', { class: 'form' },
    h('p', {}, t("Klucz pozwala ustawić nowe hasło i odczytać dane, gdy zapomnisz obecnego. Telefon szyfruje nim klucz danych – serwer dostaje tylko szyfr.")),
    u.recovery ? h('p', { class: 'warn small' }, t("Dotychczasowy klucz przestanie działać.")) : null,
    field(t("Hasło (potwierdzenie)"), pw), err), {
    actions: [{ label: t("Anuluj") }, {
      label: t("Utwórz klucz"), primary: true, onClick: () => {
        if (busy) return false;
        if (!pw.value) { err.textContent = t("Wpisz hasło."); return false; }
        busy = true; err.textContent = t("Zabezpieczam…");
        (async () => {
          const { auth, key } = await deriveKeys(u.login, pw.value);
          if (key !== encKey()) throw new Error(t("Hasło jest niepoprawne."));
          const code = await createRecovery(auth, key);
          s.close(); showRecoveryCode(code);
        })().catch((e) => { err.textContent = e.message; }).finally(() => { busy = false; });
        return false;
      },
    }],
  });
}
// ---------- weryfikacja dwuetapowa (2FA) ----------
// Kody z aplikacji uwierzytelniającej (Google Authenticator, Microsoft Authenticator, Aegis…). Wyłączyć może tylko
// właściciel konta: hasło + kod, a przy zgubionym telefonie hasło + klucz odzyskiwania. Administrator nie może.
const refreshUser = (r) => { if (r?.user) { sess.user = r.user; saveSess(); } };
let accountRerender = null; // karta Konto w Ustawieniach odświeża się po zmianie 2FA
const reopenAccount = () => accountRerender?.();
/** Wspólne okno „hasło (+ kod)” → wywołanie API. */
function twofaPwDlg(title, intro, withCode, okLabel, run, { danger = false } = {}) {
  const u = currentUser();
  const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: t("Twoje hasło") });
  const code = withCode ? h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', autocapitalize: 'characters', spellcheck: 'false', placeholder: '123456', class: 'mono otp-input', maxlength: 9 }) : null;
  const err = h('div', { class: 'auth-err' });
  let busy = false;
  const s = sheet(title, h('div', { class: 'form' }, h('p', { class: 'small' }, intro), field(t("Hasło"), pw),
    code ? field(t("Kod z aplikacji albo kod zapasowy"), code) : null, err), {
    actions: [{ label: t("Anuluj") }, {
      label: okLabel, primary: !danger, danger, onClick: () => {
        if (busy) return false;
        if (!pw.value) { err.textContent = t("Wpisz hasło."); return false; }
        if (code && !code.value.trim()) { err.textContent = t("Wpisz kod."); return false; }
        busy = true; err.textContent = t("Zabezpieczam…");
        (async () => {
          const { auth } = await deriveKeys(u.login, pw.value);
          await run({ auth, code: code?.value.trim() }, s);
        })().catch((e) => { err.textContent = e.message; }).finally(() => { busy = false; });
        return false;
      },
    }],
  });
}
function twofaSetupDlg() {
  twofaPwDlg(t("Weryfikacja dwuetapowa"),
    t("Po włączeniu do zalogowania na nowym urządzeniu potrzebne będzie hasło i 6-cyfrowy kod z aplikacji uwierzytelniającej w Twoim telefonie (np. Google Authenticator, Microsoft Authenticator, Aegis). Nawet ktoś, kto pozna Twoje hasło, nie zaloguje się bez telefonu."),
    false, t("Dalej"), async ({ auth }, s) => {
      const r = await api('/me/2fa/setup', { method: 'POST', body: { auth } });
      s.close(); twofaScanDlg(r);
    });
}
/** Krok 2: dodanie konta w aplikacji (QR z komputera albo link / klucz na telefonie) i pierwszy kod. */
function twofaScanDlg({ secret, uri }) {
  const pretty = secret.replace(/(.{4})/g, '$1 ').trim();
  const code = h('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', spellcheck: 'false', placeholder: '123456', class: 'mono otp-input', maxlength: 6 });
  const err = h('div', { class: 'auth-err' });
  let busy = false;
  const s = sheet(t("Dodaj konto w aplikacji"), h('div', { class: 'form twofa-setup' },
    h('p', { class: 'small' }, t("1. Na tym telefonie: dotknij przycisku niżej – otworzy się aplikacja uwierzytelniająca. Na komputerze: zeskanuj kod QR telefonem.")),
    h('div', { class: 'btn-row' }, h('a', { class: 'btn small primary', href: uri }, t("Otwórz aplikację uwierzytelniającą"))),
    h('div', { class: 'twofa-qr', html: qrSvg(uri), 'aria-label': t("Kod QR do zeskanowania") }),
    h('p', { class: 'small muted' }, t("Nie działa? Dodaj konto ręcznie: nazwa Floorsio, klucz:")),
    h('div', { class: 'recovery-code twofa-secret' }, pretty),
    h('button', { class: 'btn small', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(secret); toast(t("Skopiowano")); } catch { toast(t("Nie udało się skopiować – przepisz klucz.")); } } }, ...icLabel('copy', t("Kopiuj klucz"))),
    h('p', { class: 'small' }, t("2. Wpisz 6-cyfrowy kod, który pokazuje aplikacja:")), field(t("Kod"), code), err), {
    actions: [{ label: t("Anuluj") }, {
      label: t("Włącz"), primary: true, onClick: () => {
        if (busy) return false;
        if (!/^\d{6}$/.test(code.value.trim())) { err.textContent = t("Kod ma 6 cyfr."); return false; }
        busy = true; err.textContent = '';
        api('/me/2fa/enable', { method: 'POST', body: { code: code.value.trim() } }).then((r) => {
          refreshUser(r); s.close(); reopenAccount();
          showBackupCodes(r.backup, true);
        }).catch((e) => { err.textContent = e.message; }).finally(() => { busy = false; });
        return false;
      },
    }],
  });
}
/** Kody zapasowe pokazujemy raz – każdy działa jeden raz zamiast kodu z aplikacji. */
function showBackupCodes(codes, fresh = false) {
  const txt = t("Floorsio – kody zapasowe weryfikacji dwuetapowej\nLogin: {0}\n\n{1}\n\nKażdy kod działa tylko raz – zamiast kodu z aplikacji, gdy nie masz telefonu.", currentUser()?.login || '', codes.join('\n'));
  sheet(t("Kody zapasowe"), h('div', { class: 'form' },
    fresh ? h('p', {}, h('b', {}, t("Weryfikacja dwuetapowa włączona. Inne urządzenia zostały wylogowane."))) : null,
    h('div', { class: 'recovery-code backup-codes' }, codes.map((c) => h('span', {}, c))),
    h('p', { class: 'small' }, t("Zapisz te kody na kartce albo w menedżerze haseł. Każdy działa jeden raz zamiast kodu z aplikacji – gdy zgubisz telefon. Nie mamy ich kopii.")),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn small', onclick: async () => { try { await navigator.clipboard.writeText(codes.join('\n')); toast(t("Skopiowano")); } catch { toast(t("Nie udało się skopiować – przepisz kody.")); } } }, t("Kopiuj")),
      h('button', { class: 'btn small', onclick: () => saveFile('floorsio-kody-zapasowe.txt', 'text/plain', new Blob([txt], { type: 'text/plain' }), { share: false }) }, ...icLabel('download', t("Zapisz plik"))))),
  { actions: [{ label: t("Zapisałem kody"), primary: true }] });
}
function twofaManageDlg() {
  const u = currentUser();
  const s = sheet(t("Weryfikacja dwuetapowa"), h('div', { class: 'form' },
    h('p', { class: 'small' }, t("Włączona. Przy logowaniu na nowym urządzeniu podajesz hasło i kod z aplikacji uwierzytelniającej.")),
    h('p', { class: `small ${u.backupLeft <= 2 ? 'warn' : 'muted'}` }, t("Niewykorzystane kody zapasowe: {0}.", u.backupLeft)),
    h('p', { class: 'small muted' }, u.trusted ? t("Zapamiętane urządzenia (logują się bez kodu przez 30 dni): {0}.", u.trusted) : t("Żadne urządzenie nie jest zapamiętane – kod jest potrzebny przy każdym logowaniu.")),
    u.trusted ? h('button', { class: 'btn block', onclick: async () => {
      try { const r = await api('/me/2fa/forget', { method: 'POST' }); refreshUser(r); s.close(); reopenAccount(); toast(t("Zapamiętane urządzenia zapomniane – przy następnym logowaniu każde poprosi o kod.")); } catch (e) { toast(e.message); }
    } }, t("Zapomnij zapamiętane urządzenia")) : null,
    h('p', { class: 'small muted' }, t("Zgubiony telefon i brak kodów zapasowych? Przy logowaniu wybierz „Nie mam telefonu” i wpisz klucz odzyskiwania. Administrator nie może wyłączyć weryfikacji za Ciebie.")),
    h('button', { class: 'btn block', onclick: () => { s.close(); twofaPwDlg(t("Nowe kody zapasowe"), t("Dotychczasowe kody zapasowe przestaną działać."), true, t("Utwórz kody"), async (b, s2) => { const r = await api('/me/2fa/backup', { method: 'POST', body: b }); refreshUser(r); s2.close(); reopenAccount(); showBackupCodes(r.backup); }); } }, t("Nowe kody zapasowe")),
    h('button', { class: 'btn block danger', onclick: () => { s.close(); twofaPwDlg(t("Wyłączyć weryfikację dwuetapową?"), t("Do zalogowania znowu wystarczy samo hasło."), true, t("Wyłącz"), async (b, s2) => { const r = await api('/me/2fa/disable', { method: 'POST', body: b }); refreshUser(r); s2.close(); reopenAccount(); toast(t("Weryfikacja dwuetapowa wyłączona")); }, { danger: true }); } }, t("Wyłącz weryfikację dwuetapową"))), {});
}
function emailDlg() {
  const u = currentUser();
  const inp = h('input', { type: 'email', autocomplete: 'email', autocapitalize: 'none', value: u.email || '', placeholder: t("np. jan@poczta.pl") });
  const err = h('div', { class: 'auth-err' });
  let busy = false;
  const s = sheet(t("E-mail"), h('div', { class: 'form' },
    h('p', { class: 'small' }, t("Na ten adres przyjdzie link potwierdzający z noreply@floorsio.pl. Używamy go tylko do wiadomości o koncie – bez reklam. Klucza odzyskiwania ani haseł nigdy nie wysyłamy e-mailem.")),
    field(t("Adres e-mail"), inp), err), {
    actions: [{ label: t("Anuluj") }, {
      label: t("Zapisz"), primary: true, onClick: () => {
        if (busy) return false;
        busy = true; err.textContent = '';
        api('/me/email', { method: 'POST', body: { email: inp.value.trim(), lang: curLang() } }).then((r) => {
          sess.user = r.user; saveSess(); s.close();
          toast(r.sent ? t("Wysłano link potwierdzający – sprawdź skrzynkę (także spam).") : r.user.email ? t("Adres zapisany") : t("Adres usunięty"), 3500);
        }).catch((e) => { err.textContent = e.message; }).finally(() => { busy = false; });
        return false;
      },
    }],
  });
}

/** Usunięcie własnego konta: konto i zaszyfrowane dane znikają z serwera od razu; potem czyścimy telefon. */
function deleteAccountDlg() {
  const u = currentUser();
  const pw = h('input', { type: 'password', autocomplete: 'current-password', placeholder: t("Twoje hasło") });
  const err = h('div', { class: 'auth-err' });
  let busy = false;
  const s = sheet(t("Usunąć konto?"), h('div', { class: 'form' },
    h('p', {}, t("Konto „{0}” i wszystkie zaszyfrowane dane na serwerze zostaną usunięte od razu. Tego nie da się cofnąć.", u.login)),
    h('p', { class: 'muted small' }, t("Zlecenia znikną też z tego urządzenia. Jeśli chcesz je zachować, najpierw zrób kopię zapasową (Ustawienia → Kopia zapasowa na Dysku Google).")),
    field(t("Hasło"), pw), err), {
    actions: [{ label: t("Anuluj") }, {
      label: t("Usuń konto"), danger: true, onClick: () => {
        if (busy) return false;
        if (!pw.value) { err.textContent = t("Wpisz hasło."); return false; }
        busy = true; err.textContent = t("Zabezpieczam…");
        (async () => {
          const { auth } = await deriveKeys(u.login, pw.value);
          await api('/me/delete', { method: 'POST', body: { auth } });
          store.onSaved = null; clearTimeout(store._t);
          for (const k of [userKey(), metaKey(), KEY_PREFIX + u.id, AUTH_KEY]) localStorage.removeItem(k);
          s.close(); toast(t("Konto usunięte"), 2500);
          setTimeout(() => location.reload(), 1200);
        })().catch((e) => { err.textContent = e.message; }).finally(() => { busy = false; });
        return false;
      },
    }],
  });
}

function passwordDlg() {
  const u = currentUser();
  const old = h('input', { type: 'password', autocomplete: 'current-password', placeholder: t("obecne hasło") });
  const nw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: t("co najmniej 8 znaków") });
  const nw2 = h('input', { type: 'password', autocomplete: 'new-password', placeholder: t("powtórz") });
  const err = h('div', { class: 'auth-err' });
  let busy = false;
  const s = sheet(t("Zmiana hasła"), h('div', { class: 'form' }, field(t("Obecne hasło"), old), field(t("Nowe hasło"), nw), field(t("Powtórz nowe"), nw2), err), {
    actions: [{ label: t("Anuluj") }, {
      label: t("Zmień"), primary: true, onClick: () => {
        if (busy) return false;
        if (nw.value !== nw2.value) { err.textContent = t("Hasła się różnią."); return false; }
        if (nw.value.length < 8) { err.textContent = t("Hasło musi mieć co najmniej 8 znaków."); return false; }
        busy = true; err.textContent = t("Zabezpieczam…");
        (async () => {
          const [a, b] = await Promise.all([deriveKeys(u.login, old.value), deriveKeys(u.login, nw.value)]);
          // klucz odzyskiwania dalej działa: nowy klucz danych szyfrujemy kluczem z kodu (zapamiętanym w tym telefonie)
          const rw = localStorage.getItem(REC_PREFIX + u.id);
          const r = await api('/password', { method: 'POST', body: { oldAuth: a.auth, auth: b.auth, wrapped: rw ? await wrapKey(b.key, rw) : undefined } });
          // nowy klucz: dane wysyłają się jeszcze raz, zaszyfrowane nowym hasłem
          localStorage.setItem(KEY_PREFIX + u.id, b.key);
          sync.dirty = true; sync.gen++; saveMeta(); push();
          const lostRec = u.recovery && !r.recovery;
          sess.user = { ...sess.user, recovery: !!r.recovery }; saveSess();
          s.close(); toast(lostRec ? t("Hasło zmienione. Klucz odzyskiwania przestał działać – utwórz nowy w Ustawieniach → Konto.") : t("Hasło zmienione – inne urządzenia zostały wylogowane"), lostRec ? 5000 : 2400);
        })().catch((e) => { err.textContent = e.message; }).finally(() => { busy = false; });
        return false;
      },
    }],
  });
}
// ===================== PANEL ADMINISTRATORA =====================
/** Poczta z noreply@…: rekordy DNS do wpisania u dostawcy domeny, włączenie wysyłki, test. */
function mailCard(settings) {
  const dnsBox = h('div', { class: 'mail-dns muted small' }, t("Wczytywanie…"));
  api('/admin/mail').then((m) => {
    dnsBox.innerHTML = '';
    dnsBox.append(h('p', {}, t("Nadawca: {0}. Zanim włączysz wysyłkę, dodaj u dostawcy domeny (OVH → Strefa DNS) trzy rekordy TXT:", m.from)),
      ...m.dns.map((r) => h('div', { class: 'dns-rec' }, h('b', {}, r.name), r.note ? h('small', {}, r.note) : null, h('code', {}, r.value),
        h('button', { class: 'btn small', onclick: async () => { try { await navigator.clipboard.writeText(r.value); toast(t("Skopiowano")); } catch { toast(r.value); } } }, t("Kopiuj")))));
  }).catch((e) => { dnsBox.textContent = e.message; });
  const to = h('input', { type: 'email', placeholder: currentUser()?.email || t("adres do testu") });
  return h('div', { class: 'card' },
    h('h3', {}, t("Poczta (potwierdzenia kont)")),
    toggle(t("Wysyłaj e-maile"), !!settings.mailEnabled, async (v) => { try { await api('/admin/settings', { method: 'PUT', body: { mailEnabled: v } }); toast(v ? t("Wysyłka włączona") : t("Wysyłka wyłączona")); } catch (e) { toast(e.message); } }, t("wyłączona – konta działają normalnie, tylko bez e-maila")),
    dnsBox,
    h('div', { class: 'row-gap' }, to, h('button', { class: 'btn small', onclick: async () => {
      toast(t("Wysyłam…"));
      try { await api('/admin/mail/test', { method: 'POST', body: { to: to.value.trim() || undefined } }); toast(t("Wysłano – sprawdź skrzynkę (także spam).")); } catch (e) { toast(e.message, 6000); }
    } }, t("Wyślij test"))));
}
function donateAdminCard(settings) {
  const inp = h('input', { type: 'url', value: settings.donateUrl || '', placeholder: 'https://buycoffee.to/…' });
  return h('div', { class: 'card' },
    h('h3', {}, t("Wspomóż projekt")),
    h('p', { class: 'muted small' }, t("Link do dobrowolnych wpłat (np. buycoffee.to, Suppi, Patronite). Pojawi się na stronie, w aplikacji w przeglądarce i w APK ze strony – nie w wersji ze Sklepu Google Play. Puste = przycisk ukryty.")),
    h('div', { class: 'row-gap' }, inp, h('button', { class: 'btn small primary', onclick: async () => {
      try { await api('/admin/settings', { method: 'PUT', body: { donateUrl: inp.value.trim() } }); await refreshDonate(); toast(inp.value.trim() ? t("Link zapisany") : t("Przycisk ukryty")); } catch (e) { toast(e.message); }
    } }, t("Zapisz"))));
}
export function adminPanel() {
  const body = h('div', { class: 'scroll pad admin' });
  const load = async () => {
    body.innerHTML = '';
    body.append(h('p', { class: 'muted' }, t("Wczytywanie…")));
    let users, settings, st = null, invites = [];
    try {
      [users, settings, st, invites] = await Promise.all([api('/admin/users'), api('/admin/settings'), api('/admin/stats').catch(() => null), api('/admin/invites').then((r) => r.invites).catch(() => [])]);
      users = users.users;
    } catch (e) { body.innerHTML = ''; body.append(h('p', { class: 'warn' }, e.message), h('button', { class: 'btn', onclick: load }, t("Spróbuj ponownie"))); return; }
    body.innerHTML = '';
    const tot = users.reduce((a, u) => ({ p: a.p + u.projects, m: a.m + u.area }), { p: 0, m: 0 });
    const week = users.filter((u) => u.lastSeen && Date.now() - new Date(u.lastSeen) < 7 * 864e5).length;
    const MON = Array.from({ length: 12 }, (_, i) => new Date(2024, i, 15).toLocaleDateString(LOC(), { month: 'short' }).replace(/\.$/, ''));
    const mLabel = (m) => MON[+m.slice(5, 7) - 1];
    const fmtN = (n) => n.toLocaleString(LOC(), { maximumFractionDigits: 1 });
    body.append(
      h('div', { class: 'card' }, h('h3', {}, t("Pełny panel administratora")),
        h('p', { class: 'muted small' }, t("Konta, urządzenia, dziennik zdarzeń i poczta – wygodnie na komputerze.")),
        h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', onclick: () => { if (IS_APK) openExternal(`${SITE}/admin/`); else window.open('/admin/', '_blank', 'noopener'); } }, t("Otwórz panel")))),
      h('div', { class: 'stat-grid admin-stats' },
        h('div', { class: 'stat' }, h('small', {}, t("KONTA")), h('b', {}, String(users.length)), h('small', {}, t("aktywne w 7 dni: {0}", week))),
        h('div', { class: 'stat' }, h('small', {}, t("ZLECENIA")), h('b', {}, String(tot.p)), h('small', {}, t("{0} m² podłóg", Math.round(tot.m))))),
      st ? h('div', { class: 'card chart-card' },
        h('h3', {}, t("m² podłóg w miesiącach")), h('p', { class: 'muted small' }, t("Wszystkie konta, wg daty montażu (albo założenia zlecenia). Dotknij słupka.")),
        columnChart(st.months.map((m) => ({ label: mLabel(m.m), value: m.area, tip: t("{0} {1}: {2} m² · zleceń: {3}", mLabel(m.m), m.m.slice(0, 4), fmtN(m.area), m.projects) })), { unit: 'm²' })) : null,
      st ? h('div', { class: 'card chart-card' },
        h('h3', {}, t("Aktywne konta – ostatnie 30 dni")), h('p', { class: 'muted small' }, t("Ile osób danego dnia korzystało z aplikacji.")),
        columnChart(st.activity.map((a) => { const d = new Date(`${a.d}T12:00`); return { label: `${d.getDate()}.${d.getMonth() + 1}`, value: a.n, tip: `${d.toLocaleDateString(LOC(), { weekday: 'short', day: 'numeric', month: 'short' })}: ${plural(a.n, 'osoba', 'osoby', 'osób')}` }; }), { height: 120, labelEvery: 7 })) : null,
      st && st.users.some((u) => u.area > 0) ? h('div', { class: 'card chart-card' },
        h('h3', {}, t("m² podłóg na konto")),
        barList(st.users.filter((u) => u.area > 0 || u.projects > 0).sort((a, b) => b.area - a.area).slice(0, 12).map((u) => ({ label: u.name, value: u.area, note: t("zleceń: {0}", u.projects) })), { unit: 'm²' })) : null,
      mailCard(settings),
      donateAdminCard(settings),
      h('div', { class: 'card' },
        toggle(t("Rejestracja otwarta"), settings.registrationOpen, async (v) => { try { await api('/admin/settings', { method: 'PUT', body: { registrationOpen: v } }); toast(v ? t("Każdy może założyć konto") : t("Konta zakłada tylko administrator")); } catch (e) { toast(e.message); } }, t("wyłączona – nowe konta przez zaproszenie albo dodajesz je Ty")),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn primary', onclick: () => inviteDlg(load) }, ...icLabel('mail', t("Zaproś przez link"))),
          h('button', { class: 'btn', onclick: () => addUserDlg(load) }, t("+ Dodaj ręcznie"))),
        invites.length ? h('div', { class: 'invites' }, h('div', { class: 'field-label' }, t("Wysłane zaproszenia (czekają na rejestrację)")),
          invites.map((i) => h('div', { class: 'mline' }, h('span', {}, i.name || t("bez nazwy"), h('small', {}, t("{0}ważne do {1}", i.role === 'admin' ? t("administrator · ") : '', fmtDT(i.exp)))),
            h('button', { class: 'btn small danger', onclick: async () => { try { await api(`/admin/invites/${i.id}`, { method: 'DELETE' }); toast(t("Zaproszenie anulowane")); load(); } catch (e) { toast(e.message); } } }, t("Anuluj"))))) : null),
      h('h4', {}, t("Użytkownicy")),
      ...users.sort((a, b) => (b.lastSeen || '').localeCompare(a.lastSeen || '')).map((u) => {
        const self = u.id === currentUser().id;
        return h('div', { class: `card user-card ${u.blocked ? 'blocked' : ''}` },
          h('div', { class: 'row-between' },
            h('div', {}, h('b', {}, u.name || u.login),
              u.role === 'admin' ? h('span', { class: 'badge' }, 'admin') : null,
              u.blocked ? h('span', { class: 'badge red' }, t("zablokowane")) : null,
              self ? h('span', { class: 'badge gray' }, t("to Ty")) : null,
              u.plain ? h('span', { class: 'badge red' }, t("dane jeszcze niezaszyfrowane")) : null,
              h('div', { class: 'muted small' }, t("{0} · ostatnio: {1}", u.login, fmtDT(u.lastSeen))),
              h('div', { class: 'muted small' }, t("zleceń: {0} · pomieszczeń: {1} · {2} m² · {3} KB", u.projects, u.rooms, u.area.toLocaleString(LOC()), Math.ceil(u.size / 1024))))),
          h('div', { class: 'btn-row' },
            h('button', { class: 'btn small', onclick: () => userMenu(u, self, load) }, t("Zarządzaj"))));
      }));
  };
  load();
  return body;
}

function inviteDlg(reload) {
  const name = h('input', { type: 'text', placeholder: t("np. Marek Nowak") });
  let role = 'user';
  const roleSel = h('select', { onchange: (e) => { role = e.target.value; } }, h('option', { value: 'user' }, t("Użytkownik")), h('option', { value: 'admin' }, t("Administrator")));
  const err = h('div', { class: 'auth-err' });
  const box = h('div', { class: 'form' }, h('p', { class: 'muted small' }, t("Wyślesz pracownikowi link (SMS, WhatsApp, e-mail). Otworzy go w telefonie i sam ustawi login i hasło. Link działa raz, przez 7 dni – także przy wyłączonej rejestracji.")),
    field(t("Dla kogo"), name), field(t("Rola"), roleSel), err);
  const s = sheet(t("Zaproszenie przez link"), box, {
    actions: [{ label: t("Anuluj") }, {
      label: t("Utwórz link"), primary: true, onClick: () => {
        api('/admin/invites', { method: 'POST', body: { name: name.value, role } }).then((r) => {
          const url = `${SITE}/app/#zaproszenie=${r.token}`;
          const msg = t("Cześć{0}! Zakładam Ci konto w aplikacji {2}. Otwórz link i ustaw swój login i hasło (link ważny 7 dni):\n{1}", name.value ? ` ${name.value.split(' ')[0]}` : '', url, APP_NAME);
          s.close(); reload();
          sheet(t("Link gotowy"), h('div', {},
            h('p', {}, t("Wyślij ten link pracownikowi. Działa tylko raz.")),
            h('div', { class: 'link-box' }, url)), {
            actions: [
              { label: t("Kopiuj"), onClick: async () => { try { await navigator.clipboard.writeText(url); toast(t("Skopiowano link")); } catch { toast(t("Nie udało się skopiować – przytrzymaj link i skopiuj")); } return false; } },
              { label: t("Wyślij"), primary: true, onClick: () => { shareText(t("Zaproszenie – {0}", APP_NAME), msg); return false; } },
            ],
          });
        }).catch((e) => { err.textContent = e.message; });
        return false;
      },
    }],
  });
}

function addUserDlg(reload) {
  const login = h('input', { type: 'text', autocapitalize: 'none', autocomplete: 'off', placeholder: 'login' });
  const name = h('input', { type: 'text', placeholder: t("imię i nazwisko / firma") });
  const pw = h('input', { type: 'text', autocomplete: 'off', placeholder: t("hasło startowe – min. 8 znaków") });
  let role = 'user';
  const roleSel = h('select', { onchange: (e) => { role = e.target.value; } }, h('option', { value: 'user' }, t("Użytkownik")), h('option', { value: 'admin' }, t("Administrator")));
  const err = h('div', { class: 'auth-err' });
  const s = sheet(t("Nowy użytkownik"), h('div', { class: 'form' }, field(t("Login"), login), field(t("Nazwa"), name), field(t("Hasło startowe"), pw, t("przekaż je użytkownikowi – zmieni je w Ustawieniach")), field(t("Rola"), roleSel), err), {
    actions: [{ label: t("Anuluj") }, {
      label: t("Dodaj"), primary: true, onClick: () => {
        if (pw.value.length < 8) { err.textContent = t("Hasło musi mieć co najmniej 8 znaków."); return false; }
        deriveKeys(login.value, pw.value).then(({ auth }) => api('/admin/users', { method: 'POST', body: { login: login.value, name: name.value, auth, role } }))
          .then(() => { s.close(); toast(t("Dodano użytkownika")); reload(); }).catch((e) => { err.textContent = e.message; });
        return false;
      },
    }],
  });
}

function userMenu(u, self, reload) {
  const act = (fn, msg) => async () => { try { await fn(); s.close(); if (msg) toast(msg); reload(); } catch (e) { toast(e.message, 3500); } };
  const patch = (body) => api(`/admin/users/${u.id}`, { method: 'PATCH', body });
  const s = sheet(u.name || u.login, h('div', { class: 'form' },
    h('p', { class: 'muted small' }, t("Login: {0} · konto od {1} · zalogowane urządzenia: {2}", u.login, fmtDT(u.created), u.sessions)),
    h('button', { class: 'btn block', onclick: () => { s.close(); setPwDlg(u); } }, t("Ustaw nowe hasło")),
    self ? null : h('button', { class: 'btn block', onclick: act(() => patch({ blocked: !u.blocked }), u.blocked ? t("Odblokowano") : t("Zablokowano – wylogowano z urządzeń")) }, u.blocked ? t("Odblokuj konto") : t("Zablokuj konto")),
    h('button', { class: 'btn block', onclick: act(() => patch({ role: u.role === 'admin' ? 'user' : 'admin' }), t("Zmieniono uprawnienia")) }, u.role === 'admin' ? t("Odbierz uprawnienia administratora") : t("Nadaj uprawnienia administratora")),
    self ? null : h('button', {
      class: 'btn block danger', onclick: async () => {
        if (!(await confirmDlg(t("Usunąć konto „{0}” razem z {1} zleceniami? Tego nie da się cofnąć.", u.login, u.projects), { ok: t("Usuń na zawsze"), danger: true }))) return;
        act(() => api(`/admin/users/${u.id}`, { method: 'DELETE' }), t("Konto usunięte"))();
      },
    }, t("Usuń konto i jego dane"))), {});
}

function setPwDlg(u) {
  const pw = h('input', { type: 'text', autocomplete: 'off', placeholder: t("min. 8 znaków") });
  const err = h('div', { class: 'auth-err' });
  const s = sheet(t("Nowe hasło: {0}", u.login), h('div', { class: 'form' }, field(t("Nowe hasło"), pw, t("użytkownik zostanie wylogowany ze wszystkich urządzeń")),
    h('p', { class: 'muted small' }, t("Dane tej osoby na serwerze są zaszyfrowane starym hasłem, więc zostaną usunięte z serwera. Po zalogowaniu nowym hasłem telefon wyśle je ponownie.")), err), {
    actions: [{ label: t("Anuluj") }, {
      label: t("Ustaw"), primary: true, onClick: () => {
        if (pw.value.length < 8) { err.textContent = t("Hasło musi mieć co najmniej 8 znaków."); return false; }
        deriveKeys(u.login, pw.value).then(({ auth }) => api(`/admin/users/${u.id}/password`, { method: 'POST', body: { auth } }))
          .then(() => { s.close(); toast(t("Hasło ustawione")); }).catch((e) => { err.textContent = e.message; });
        return false;
      },
    }],
  });
}
