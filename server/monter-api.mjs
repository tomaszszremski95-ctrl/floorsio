// Floorsio – serwer kont (rejestracja, logowanie, zaszyfrowane dane każdego użytkownika, panel admina).
// Prywatność: aplikacja szyfruje dane w telefonie (AES-256-GCM) kluczem z hasła, którego serwer nie zna.
// Serwer przechowuje tylko szyfr + liczby do statystyk (zlecenia, m²) – bez nazwisk, adresów i danych klientów.
// Zamiast hasła dostaje „klucz logowania” wyliczony z hasła w telefonie (z niego nie da się odtworzyć klucza szyfrującego).
// Bez zewnętrznych bibliotek, Node 18+. Dane w plikach JSON w katalogu MONTER_DATA.
//   MONTER_DATA=/var/lib/monter MONTER_PORT=3077 node monter-api.mjs
//   (lokalnie z plikami aplikacji:) node monter-api.mjs --static www
import { createServer } from 'node:http';
import { randomBytes, scrypt as scryptCb, createHash, createHmac, timingSafeEqual, generateKeyPairSync, createPrivateKey, createPublicKey, sign as cryptoSign } from 'node:crypto';
import { connect as netConnect, isIP } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { promises as dnsPromises } from 'node:dns';
import fs, { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, unlinkSync, chmodSync, statSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { loadavg, cpus as osCpus, totalmem, freemem, uptime as osUptime } from 'node:os';
import { join, extname, normalize, resolve } from 'node:path';
import { promisify } from 'node:util';
import { Imap, ImapError, imapPool, folderRole, parseMessage, headerSummary, parseAddrs, buildMessage, fmtAddr, sha512crypt, mailLayout, replyMail, stripInternal, verifyMail, verifyPage, mailLang } from './mailbox.mjs';

const scrypt = promisify(scryptCb);
const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const DATA = resolve(process.env.MONTER_DATA || arg('--data') || './data');
const PORT = +(process.env.MONTER_PORT || arg('--port') || 3077);
const HOST = process.env.MONTER_HOST || '127.0.0.1';
const STATIC = arg('--static') ? resolve(arg('--static')) : null;
const ORIGINS = new Set(['https://appassets.androidplatform.net', 'https://floorsio.pl', 'https://monter.vault3r.pl', ...(process.env.MONTER_ORIGINS || '').split(',').filter(Boolean)]);
const WEB = resolve(process.env.MONTER_WEB || STATIC || '/var/www/monter'); // pliki strony (tu: apk/version.json)
const SESSION_DAYS = 120;
const INVITE_DAYS = 7;
const MAX_BODY = 30 * 1024 * 1024;

mkdirSync(join(DATA, 'states'), { recursive: true });
// dawne linki dla klienta (oferty z danymi klientów) – funkcja usunięta, pliki kasujemy
rmSync(join(DATA, 'shares'), { recursive: true, force: true });
rmSync(join(DATA, 'shares.json'), { force: true });

// ---------- pliki ----------
const fpath = (n) => join(DATA, n);
function readJSON(n, def) { try { return JSON.parse(readFileSync(fpath(n), 'utf8')); } catch { return def; } }
function writeJSON(n, v, mode = undefined) { const p = fpath(n), t = `${p}.${process.pid}.tmp`; writeFileSync(t, JSON.stringify(v), mode ? { mode } : undefined); renameSync(t, p); }
const STARTED = new Date().toISOString();

const db = {
  users: readJSON('users.json', []),
  sessions: readJSON('sessions.json', {}),
  settings: { registrationOpen: true, ...readJSON('settings.json', {}) },
  invites: readJSON('invites.json', {}), // sha(token) -> { id, name, role, created, exp, by }
  activity: readJSON('activity.json', {}), // 'RRRR-MM-DD' -> [uid]
  events: readJSON('events.json', []), // dziennik zdarzeń dla administratora (bez haseł, kluczy i danych klientów)
  feedback: readJSON('feedback.json', []), // zgłoszenia uwag i błędów (z aplikacji i ze strony)
  errors: readJSON('errors.json', []), // błędy aplikacji zgłoszone automatycznie (zgrupowane)
};
// ---------- dziennik zdarzeń ----------
// Zapisujemy: kto (login), co, kiedy, kto z adminów to zrobił, adres IP bez ostatniej części (np. 83.21.4.x).
const MAX_EVENTS = 3000;
let evT = null;
const saveEvents = (now = false) => { clearTimeout(evT); if (now) writeJSON('events.json', db.events); else evT = setTimeout(() => writeJSON('events.json', db.events), 1500); };
const maskIp = (ip) => {
  const s = String(ip || '').replace(/^::ffff:/, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) return s.replace(/\.\d+$/, '.x');
  if (s.includes(':')) return `${s.split(':').slice(0, 3).join(':')}:…`;
  return '';
};
function logEvent(type, { u = null, by = null, ip = null, info = '' } = {}) {
  db.events.push({ t: new Date().toISOString(), type, uid: u?.id || null, login: u?.login || null, by: by && by !== u ? by.login : null, ip: ip ? maskIp(ip) : null, info: String(info || '').slice(0, 300) });
  if (db.events.length > MAX_EVENTS) db.events.splice(0, db.events.length - MAX_EVENTS);
  saveEvents();
}
// przy zatrzymaniu serwera zapisujemy od razu to, co czeka na zapis
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { if (usersT) saveUsers(); if (visT) saveVisits(); saveEvents(true); writeJSON('activity.json', db.activity); saveSessions(true); saveMetrics(); } catch { /* */ } process.exit(0); });
let usersT = null;
const saveUsers = () => { clearTimeout(usersT); usersT = null; writeJSON('users.json', db.users); };
// drobne zmiany (ostatnia aktywność, statystyki z synchronizacji) zapisujemy zbiorczo najwyżej co 3 s – plik ze wszystkimi kontami nie jest przepisywany przy każdym żądaniu
const saveUsersSoon = () => { if (!usersT) usersT = setTimeout(saveUsers, 3000); };
// adresy IP, z których konto działało (tylko w pamięci i tylko jako skrót): cudze złe próby logowania nie blokują właściciela
const knownIps = new Map();
const markIp = (uid, ip) => {
  if (!ip) return;
  let m = knownIps.get(uid); if (!m) knownIps.set(uid, (m = new Map()));
  const k = sha(`ip:${ip}`); m.delete(k); m.set(k, Date.now());
  if (m.size > 20) m.delete(m.keys().next().value);
};
const knownIp = (uid, ip) => { const t = knownIps.get(uid)?.get(sha(`ip:${ip}`)); return !!t && Date.now() - t < 30 * 864e5; };
const saveInvites = () => writeJSON('invites.json', db.invites);
let actT = null;
const saveActivity = () => { clearTimeout(actT); actT = setTimeout(() => writeJSON('activity.json', db.activity), 3000); };
function markActive(uid) {
  const d = new Date().toISOString().slice(0, 10);
  const a = db.activity[d] || (db.activity[d] = []);
  if (a.includes(uid)) return;
  a.push(uid);
  const keep = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
  for (const k of Object.keys(db.activity)) if (k < keep) delete db.activity[k];
  saveActivity();
}
// ---------- odwiedziny strony floorsio.pl (bez cookies, bez zapisu adresów IP) ----------
// Strona wysyła POST /api/visit: adres podstrony, domenę, z której ktoś przyszedł, strefę czasową (→ kraj) i szerokość ekranu.
// Unikalnych liczymy skrótem (losowa sól dnia + IP + przeglądarka) trzymanym tylko w pamięci do końca dnia. Sól nigdy nie trafia
// na dysk, więc ze skrótu nie da się odtworzyć adresu ani połączyć wizyt z różnych dni. Na dysku tylko liczby dzienne (400 dni).
const visits = readJSON('visits.json', {});
let visT = null;
const saveVisits = () => { clearTimeout(visT); visT = null; writeJSON('visits.json', visits); };
const saveVisitsSoon = () => { if (!visT) visT = setTimeout(saveVisits, 5000); };
let visDay = '', visSalt = null, visSeen = new Set();
const TZ_CC = Object.fromEntries(Object.entries({
  PL: 'Warsaw', UA: 'Kiev Kyiv Uzhgorod Zaporozhye Simferopol', DE: 'Berlin Busingen', GB: 'London', IE: 'Dublin', NL: 'Amsterdam', BE: 'Brussels',
  FR: 'Paris', ES: 'Madrid', PT: 'Lisbon', IT: 'Rome', AT: 'Vienna', CH: 'Zurich', CZ: 'Prague', SK: 'Bratislava', HU: 'Budapest', RO: 'Bucharest',
  BG: 'Sofia', GR: 'Athens', LT: 'Vilnius', LV: 'Riga', EE: 'Tallinn', BY: 'Minsk', MD: 'Chisinau', RU: 'Moscow Kaliningrad', SE: 'Stockholm',
  NO: 'Oslo', DK: 'Copenhagen', FI: 'Helsinki', HR: 'Zagreb', SI: 'Ljubljana', RS: 'Belgrade', BA: 'Sarajevo', ME: 'Podgorica', MK: 'Skopje',
  AL: 'Tirane', TR: 'Istanbul', LU: 'Luxembourg', MT: 'Malta', CY: 'Nicosia', GE: 'Tbilisi', IS: 'Reykjavik',
}).flatMap(([cc, cities]) => cities.split(' ').map((c) => [`Europe/${c}`, cc])).concat([
  ['Asia/Tbilisi', 'GE'], ['Atlantic/Reykjavik', 'IS'], ['Atlantic/Canary', 'ES'], ['Asia/Nicosia', 'CY'], ['Asia/Kolkata', 'IN'], ['Asia/Calcutta', 'IN'],
  ...'New_York Chicago Denver Los_Angeles Phoenix Anchorage Detroit Indiana/Indianapolis Boise'.split(' ').map((c) => [`America/${c}`, 'US']), ['Pacific/Honolulu', 'US'],
  ...'Toronto Vancouver Edmonton Winnipeg Halifax Regina St_Johns'.split(' ').map((c) => [`America/${c}`, 'CA']),
  ...'Sydney Melbourne Brisbane Perth Adelaide Hobart Darwin'.split(' ').map((c) => [`Australia/${c}`, 'AU']),
]));
const VIS_SRC = [[/(^|\.)tiktok\.com$/, 'TikTok'], [/(^|\.)(google\.[a-z.]+|googleusercontent\.com)$/, 'Google'], [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'], [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'Facebook'], [/(^|\.)instagram\.com$/, 'Instagram'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)reddit\.com$/, 'Reddit'], [/(^|\.)(t\.co|twitter\.com|x\.com)$/, 'X (Twitter)'],
  [/(^|\.)linkedin\.com$/, 'LinkedIn'], [/(^|\.)(wykop\.pl)$/, 'Wykop'], [/(^|\.)(floorsio\.pl|vault3r\.pl)$/, '']];
function visitSource(ref, utm) {
  const u = typeof utm === 'string' ? utm.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40) : '';
  const host = typeof ref === 'string' ? ref.trim().toLowerCase().replace(/^www\./, '').slice(0, 80) : '';
  const name = u || host;
  if (!name || !/^[a-z0-9.-]+$/.test(name)) return 'Bezpośrednio';
  for (const [re, label] of VIS_SRC) if (re.test(name) || re.test(`${name}.com`)) return label || 'Bezpośrednio';
  if (/^android-app$|quicksearchbox/.test(name)) return 'Google';
  return name;
}
const bump = (o, k, max = 300) => { if (!k) return; if (!(k in o) && Object.keys(o).length >= max) k = 'inne'; o[k] = (o[k] || 0) + 1; };
const VIS_BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|python|curl|wget|axios|node-fetch|go-http|java\//i;
function recordVisit(b, ua, ip) {
  if (!ua || VIS_BOT.test(ua) || !b || typeof b !== 'object') return;
  const day = new Date().toISOString().slice(0, 10);
  if (day !== visDay) {
    visDay = day; visSalt = randomBytes(32); visSeen = new Set();
    const keep = new Date(Date.now() - 400 * 864e5).toISOString().slice(0, 10);
    for (const k of Object.keys(visits)) if (k < keep) delete visits[k];
  }
  const d = visits[day] || (visits[day] = { pv: 0, uv: 0, pages: {}, src: {}, cc: {}, dev: {}, ev: {} });
  if (typeof b.ev === 'string') { if (/^(apk|play|app|demo)$/.test(b.ev)) { bump(d.ev, b.ev); saveVisitsSoon(); } return; }
  const page = typeof b.p === 'string' && /^\/[a-z0-9/._-]{0,80}$/i.test(b.p) ? b.p.replace(/^\/strona\//, '/').replace(/index\.html$/, '').replace(/\.html$/, '') || '/' : '/';
  d.pv++; bump(d.pages, page, 100);
  const vid = createHash('sha256').update(visSalt).update(String(ip)).update(ua).digest('base64url').slice(0, 22);
  if (visSeen.has(vid)) { saveVisitsSoon(); return; }
  if (visSeen.size < 300000) visSeen.add(vid);
  d.uv++;
  bump(d.src, visitSource(b.r, b.s));
  bump(d.cc, TZ_CC[typeof b.tz === 'string' ? b.tz : ''] || '?', 100);
  const w = +b.w;
  bump(d.dev, w > 0 && w < 768 ? 'telefon' : w >= 768 && w < 1100 ? 'tablet' : 'komputer');
  saveVisitsSoon();
}
let sessT = null;
const saveSessions = (now = false) => { clearTimeout(sessT); if (now) writeJSON('sessions.json', db.sessions); else sessT = setTimeout(() => writeJSON('sessions.json', db.sessions), 2000); };
const saveSettings = () => writeJSON('settings.json', db.settings);
const stateFile = (uid) => `states/${uid.replace(/[^a-z0-9]/gi, '')}.json`;
const getState = (uid) => readJSON(stateFile(uid), { rev: 0, updated: null, data: null });
const putState = (uid, data) => { const cur = getState(uid); const s = { rev: cur.rev + 1, updated: new Date().toISOString(), data }; writeJSON(stateFile(uid), s); return s; };

// Kod do założenia pierwszego konta administratora (jednorazowy; plik czyta tylko właściciel serwera).
const REG_DAY_DEFAULT = 50;
const regDayMax = () => (Number.isInteger(db.settings.regDayMax) ? db.settings.regDayMax : REG_DAY_DEFAULT);
const hasAdmin = () => db.users.some((u) => u.role === 'admin' && !u.blocked);
const CODE_FILE = fpath('setup-code.txt');
function ensureSetupCode() {
  if (hasAdmin()) { if (existsSync(CODE_FILE)) unlinkSync(CODE_FILE); return; }
  if (!existsSync(CODE_FILE)) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = [...randomBytes(10)].map((b) => alphabet[b % alphabet.length]).join('');
    writeFileSync(CODE_FILE, `${code}\n`);
    try { chmodSync(CODE_FILE, 0o600); } catch { /* Windows */ }
  }
  console.log(`Brak administratora – kod do założenia konta admina jest w pliku ${CODE_FILE}`);
}
ensureSetupCode();

// ---------- hasła i sesje ----------
async function hashPw(pw, salt = randomBytes(16).toString('base64')) {
  const key = await scrypt(pw.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return { salt, hash: key.toString('base64') };
}
async function checkPw(u, pw) {
  const { hash } = await hashPw(pw, u.salt);
  const a = Buffer.from(hash, 'base64'), b = Buffer.from(u.hash, 'base64');
  return a.length === b.length && timingSafeEqual(a, b);
}
const sha = (t) => createHash('sha256').update(t).digest('base64url');
function newSession(u, req, days = SESSION_DAYS) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  db.sessions[sha(token)] = { uid: u.id, created: now, exp: now + days * 864e5, seen: now, ua: String(req.headers['user-agent'] || '').slice(0, 120) };
  for (const [k, s] of Object.entries(db.sessions)) if (s.exp < now) delete db.sessions[k];
  saveSessions(true);
  return token;
}
/** Wylogowanie urządzeń; razem z nim przestają działać zapamiętane urządzenia 2FA (np. zgubiony telefon, zmiana hasła). */
const killSessions = (uid, except = null) => {
  for (const [k, s] of Object.entries(db.sessions)) if (s.uid === uid && k !== except) delete db.sessions[k];
  saveSessions(true);
  const u = db.users.find((x) => x.id === uid);
  if (u?.totp?.trusted?.length) { u.totp.trusted = []; saveUsers(); }
};
// ---------- zapamiętane urządzenie (2FA) ----------
// Po haśle i kodzie można zaznaczyć „nie pytaj o kod na tym urządzeniu przez 30 dni”. Urządzenie dostaje losowy klucz,
// serwer trzyma tylko jego skrót i datę ważności (w u.totp – znika razem z wyłączeniem 2FA). Hasło jest potrzebne zawsze.
const TRUST_DAYS = 30, TRUST_MAX = 10;
function newTrust(u, req) {
  const token = randomBytes(32).toString('base64url'), now = Date.now();
  const list = (u.totp.trusted || []).filter((x) => x.exp > now).slice(-(TRUST_MAX - 1));
  list.push({ h: sha(token), exp: now + TRUST_DAYS * 864e5, ua: String(req.headers['user-agent'] || '').slice(0, 120) });
  u.totp.trusted = list; saveUsers();
  return token;
}
const trustOk = (u, token) => typeof token === 'string' && token.length >= 40 && token.length <= 60 && !!u.totp?.trusted?.some((x) => x.exp > Date.now() && x.h === sha(token));

// ---------- weryfikacja dwuetapowa (2FA) ----------
// Kody z aplikacji uwierzytelniającej (TOTP, RFC 6238: HMAC-SHA1, 6 cyfr, 30 s) + 8 jednorazowych kodów zapasowych.
// Wyłączyć może tylko właściciel (hasło + kod, albo hasło + klucz odzyskiwania). Administrator nie ma takiej możliwości –
// nikt nie wyłudzi zdjęcia 2FA, pisząc do administratora.
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function b32enc(buf) {
  let bits = 0, val = 0, out = '';
  for (const b of buf) { val = ((val << 8) | b) & 0xffffff; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits) out += B32[(val << (5 - bits)) & 31];
  return out;
}
function b32dec(s) {
  let bits = 0, val = 0; const out = [];
  for (const c of String(s).toUpperCase()) { const i = B32.indexOf(c); if (i < 0) continue; val = ((val << 5) | i) & 0xffff; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return Buffer.from(out);
}
function hotp(secret, counter) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac('sha1', b32dec(secret)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const TOTP_STEP = 30e3;
const totpStep = () => Math.floor(Date.now() / TOTP_STEP);
const eqStr = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
/** Kod z aplikacji: bieżący krok ±1 (zegar telefonu może się spieszyć). Zwraca krok albo 0. Kodu już użytego nie przyjmujemy drugi raz. */
function totpMatch(secret, code, after = 0) {
  const now = totpStep();
  for (const s of [now, now - 1, now + 1]) if (s > after && eqStr(hotp(secret, s), code)) return s;
  return 0;
}
const BACKUP_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const normBackup = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const newBackupCodes = () => Array.from({ length: 8 }, () => { const s = [...randomBytes(8)].map((b) => BACKUP_ABC[b % BACKUP_ABC.length]).join(''); return `${s.slice(0, 4)}-${s.slice(4)}`; });
/** Sprawdza kod 2FA konta: z aplikacji ('totp') albo zapasowy ('backup' – zużyty, znika z listy). '' – zły kod. */
function check2fa(u, code) {
  const c = String(code || '').replace(/\s/g, '');
  if (/^\d{6}$/.test(c)) {
    const s = totpMatch(u.totp.secret, c, u.totp.last || 0);
    if (s) { u.totp.last = s; saveUsers(); return 'totp'; }
    return '';
  }
  const b = normBackup(c);
  if (b.length === 8) {
    const hsh = sha(`backup:${u.id}:${b}`);
    const i = (u.totp.backup || []).findIndex((x) => eqStr(x, hsh));
    if (i >= 0) { u.totp.backup.splice(i, 1); saveUsers(); return 'backup'; }
  }
  return '';
}
const backupHashes = (u, codes) => codes.map((c) => sha(`backup:${u.id}:${normBackup(c)}`));
/** Klucz odzyskiwania (32 znaki z kartki) – sprawdzenie skrótu. */
async function checkRecovery(u, recAuth) {
  if (!u?.recovery?.hash || !AUTH_RE.test(String(recAuth || ''))) { await hashPw('x'); return false; }
  const { hash } = await hashPw(recAuth, u.recovery.salt);
  const a = Buffer.from(hash, 'base64'), c = Buffer.from(u.recovery.hash, 'base64');
  return a.length === c.length && timingSafeEqual(a, c);
}

// ---------- limity prób ----------
const hits = new Map();
function limited(key, max, windowMs) {
  const now = Date.now(); const h = hits.get(key);
  if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return false; }
  h.n++; return h.n > max;
}
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (h.reset < now) hits.delete(k); }, 600e3).unref();
/** Konta, które przez 3 dni nie potwierdziły adresu (tylko przy włączonym potwierdzaniu), znikają razem z danymi. */
function purgePending() {
  const now = Date.now();
  const old = db.users.filter((u) => isPending(u) && now - Date.parse(u.created) > PENDING_TTL);
  if (!old.length) return;
  db.users = db.users.filter((u) => !old.includes(u)); saveUsers();
  for (const u of old) {
    killSessions(u.id);
    try { unlinkSync(fpath(stateFile(u.id))); } catch { /* brak danych */ }
    for (const a of Object.values(db.activity)) { const i = a.indexOf(u.id); if (i >= 0) a.splice(i, 1); }
    logEvent('user_delete', { u, info: 'niepotwierdzony e-mail – 3 dni' });
  }
  saveActivity();
}
setTimeout(() => { try { purgePending(); } catch (e) { console.error('sprzątanie kont:', e.message); } }, 30e3).unref();
setInterval(() => { try { purgePending(); } catch (e) { console.error('sprzątanie kont:', e.message); } }, 3600e3).unref();

// ---------- pomocnicze ----------
const pub = (u) => ({ id: u.id, login: u.login, name: u.name || '', role: u.role, blocked: !!u.blocked, created: u.created, lastSeen: u.lastSeen || null,
  email: u.email || '', emailVerified: !!u.emailVerified, recovery: !!u.recovery?.wrapped, pending: isPending(u),
  twofa: !!u.totp, backupLeft: u.totp ? (u.totp.backup || []).length : 0, trusted: u.totp ? (u.totp.trusted || []).filter((x) => x.exp > Date.now()).length : 0 });
/** Konto założone przy włączonym potwierdzaniu e-mailem i jeszcze niepotwierdzone: zlecenia nie trafiają na serwer, po 3 dniach konto znika. */
const isPending = (u) => !!(u.pending && !u.emailVerified && db.settings.requireEmail);
const PENDING_TTL = 3 * 864e5;
/** Zaszyfrowany (w telefonie) klucz danych do klucza odzyskiwania – serwer go nie odczyta. */
const validWrapped = (w) => !!w && w.v === 1 && typeof w.kid === 'string' && w.kid.length <= 20 && typeof w.iv === 'string' && w.iv.length === 16 && typeof w.ct === 'string' && w.ct.length < 400 && B64_RE.test(w.iv) && B64_RE.test(w.ct);
const cleanWrapped = (w) => ({ v: 1, kid: w.kid, z: w.z ? 1 : 0, iv: w.iv, ct: w.ct });
const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@[a-z0-9.-]{1,180}\.[a-z]{2,24}$/i;

// ---------- e-mail (potwierdzenie konta) ----------
// Wysyłka bezpośrednio z tego serwera (bez zewnętrznych usług): SMTP do serwera odbiorcy + podpis DKIM.
// Włącza administrator w panelu, po dodaniu rekordów DNS (SPF, DKIM, DMARC) – patrz /admin/mail.
const MAIL_DOMAIN = process.env.MONTER_MAIL_DOMAIN || 'floorsio.pl';
const MAIL_FROM = `noreply@${MAIL_DOMAIN}`;
const SITE_URL = process.env.MONTER_SITE || `https://${MAIL_DOMAIN}`;
const DKIM_SELECTOR = process.env.MONTER_DKIM_SELECTOR || 'floorsio';
// poczta domeny jest na tym serwerze (Postfix + Dovecot) – SPF wpuszcza tylko ten serwer; MONTER_SPF_EXTRA dla innych nadawców
const SPF_EXTRA = process.env.MONTER_SPF_EXTRA ?? '';
const DKIM_FILE = fpath('dkim-private.pem');
let dkim = null;
function dkimKey() {
  if (dkim) return dkim;
  if (!existsSync(DKIM_FILE)) {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    writeFileSync(DKIM_FILE, privateKey.export({ type: 'pkcs8', format: 'pem' }));
    try { chmodSync(DKIM_FILE, 0o600); } catch { /* Windows */ }
  }
  const priv = createPrivateKey(readFileSync(DKIM_FILE));
  const pubDer = createPublicKey(priv).export({ type: 'spki', format: 'der' }).toString('base64');
  dkim = { priv, pub: pubDer };
  return dkim;
}
function mailDns() {
  const ip = process.env.MONTER_MAIL_IP || '62.83.135.51';
  return [
    { name: MAIL_DOMAIN, type: 'MX', value: `10 ${MAIL_DOMAIN}.`, note: 'jedyny rekord MX – usuń rekordy mx1/mx2/mx3.mail.ovh.net' },
    { name: MAIL_DOMAIN, type: 'TXT', value: `v=spf1 ${relayIsBrevo() ? 'include:spf.brevo.com ' : ''}${SPF_EXTRA ? `${SPF_EXTRA} ` : ''}ip4:${ip} -all`, note: 'zamiast obecnego rekordu v=spf1 (może być tylko jeden)' },
    { name: `${DKIM_SELECTOR}._domainkey.${MAIL_DOMAIN}`, type: 'TXT', value: `v=DKIM1; k=rsa; p=${dkimKey().pub}` },
    { name: `_dmarc.${MAIL_DOMAIN}`, type: 'TXT', value: 'v=DMARC1; p=none; adkim=s; aspf=s' },
  ];
}
const b64w = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n');
const encWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`);
// Dawny plik ustawień przekaźnika (z hasłem, stary format) nie jest już używany – usuwamy go.
try { rmSync(fpath('smtp.json'), { force: true }); } catch { /* brak */ }
const mailFrom = () => MAIL_FROM;
// Pośrednik SMTP (np. Brevo): Gmail odrzuca pocztę wysyłaną wprost z adresu VPS (550-5.7.1 mimo rDNS i czystego Spamhaus),
// więc wiadomości oddajemy pośrednikowi z dobrą reputacją. Login + klucz SMTP tylko w relay.json (chmod 600), panel nie dostaje klucza.
// Gdy pośrednik zawiedzie (np. limit dzienny), próbujemy jeszcze wprost – inne skrzynki zwykle przyjmują.
const RELAY_FILE = 'relay.json';
const RELAY_PORTS = [465, 587, 2525];
let relay = readJSON(RELAY_FILE, null); // { host, port, user, pass, on }
const relayOn = () => !!(relay && relay.on && relay.host && relay.user && relay.pass);
const relayPub = () => (relay ? { host: relay.host, port: relay.port, user: relay.user, hasPass: !!relay.pass, on: !!relay.on } : null);
const saveRelay = () => {
  if (relay) { writeJSON(RELAY_FILE, relay, 0o600); try { chmodSync(fpath(RELAY_FILE), 0o600); } catch { /* Windows */ } }
  else rmSync(fpath(RELAY_FILE), { force: true });
};
const relayIsBrevo = () => !!relay && /(^|\.)(brevo|sendinblue)\.com$/i.test(relay.host);
// tylko do testów: zamiast serwerów MX odbiorców – lokalny serwer SMTP (host:port, od razu TLS); w produkcji nieustawione
const MX_TEST = process.env.MONTER_MX_TEST || '';
/** Ostatnie wysyłki (do panelu): tylko domena odbiorcy, wynik i odpowiedź serwera pocztowego. */
const mailLog = [];
/** Wiadomość (tekst + HTML) z podpisem DKIM (relaxed/relaxed, rsa-sha256). */
function buildMail(to, subject, text, html, { replyTo = null } = {}) {
  const boundary = `b${randomBytes(12).toString('hex')}`;
  const headers = [
    ['From', `Floorsio <${mailFrom()}>`], ['To', `<${to}>`], ...(replyTo ? [['Reply-To', fmtAddr(replyTo)]] : []), ['Subject', encWord(subject)], ['Date', new Date().toUTCString().replace('GMT', '+0000')],
    ['Message-ID', `<${randomBytes(12).toString('hex')}@${MAIL_DOMAIN}>`], ['MIME-Version', '1.0'], ['Content-Type', `multipart/alternative; boundary="${boundary}"`],
    ['Auto-Submitted', 'auto-generated'],
  ];
  const body = [`--${boundary}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64w(text).trimEnd(),
    `--${boundary}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64w(html).trimEnd(), `--${boundary}--`, ''].join('\r\n');
  return dkimWrap(headers, body);
}
/** Podpis DKIM (relaxed/relaxed, rsa-sha256) nad nagłówkami, które są w wiadomości. */
function dkimWrap(headers, body) {
  const relaxedBody = body.split('\r\n').map((l) => l.replace(/[ \t]+/g, ' ').replace(/[ \t]+$/, '')).join('\r\n').replace(/(\r\n)*$/, '\r\n');
  const bh = createHash('sha256').update(relaxedBody).digest('base64');
  const signed = ['from', 'to', 'cc', 'reply-to', 'subject', 'date', 'message-id', 'in-reply-to', 'references', 'mime-version', 'content-type'].filter((k) => headers.some(([n]) => n.toLowerCase() === k));
  const canon = (k, v) => `${k.toLowerCase()}:${String(v).replace(/\r\n[ \t]/g, ' ').replace(/[ \t]+/g, ' ').trim()}`;
  const dkimVal = `v=1; a=rsa-sha256; c=relaxed/relaxed; d=${MAIL_DOMAIN}; s=${DKIM_SELECTOR}; t=${Math.floor(Date.now() / 1000)}; h=${signed.join(':')}; bh=${bh}; b=`;
  const toSign = [...signed.map((k) => canon(k, headers.find(([n]) => n.toLowerCase() === k)[1])), canon('DKIM-Signature', dkimVal)].join('\r\n');
  const sig = cryptoSign('sha256', Buffer.from(toSign), dkimKey().priv).toString('base64');
  return [`DKIM-Signature: ${dkimVal}${sig}`, ...headers.map(([k, v]) => `${k}: ${v}`)].join('\r\n') + '\r\n\r\n' + body;
}
/** Wysyłka bezpośrednio z naszego serwera do serwera pocztowego odbiorcy (MX). to: adres albo adresy z jednej domeny. */
async function smtpSend(to, msg, from = MAIL_FROM, { direct = false } = {}) {
  let lastErr = null, relayErr = '';
  if (relayOn() && !direct) {
    const r = relay;
    try {
      const resp = await smtpSession({ host: r.host, port: r.port, implicitTls: r.port === 465 || !!MX_TEST, strict: !MX_TEST, auth: { user: r.user, pass: r.pass }, to, msg, from });
      return { host: `${r.host} (pośrednik)`, resp };
    } catch (e) { relayErr = `pośrednik: ${String(e.message).slice(0, 200)}; `; console.error(`mail: pośrednik ${r.host}: ${String(e.message).slice(0, 300)} – próbuję wprost`); }
  }
  try { return await smtpDirect(to, msg, from); } catch (e) { lastErr = e; }
  throw new Error(`${relayErr}${lastErr.message}`);
}
/** Wprost do serwera pocztowego odbiorcy (MX), bez pośrednika. */
async function smtpDirect(to, msg, from) {
  let lastErr = null;
  if (MX_TEST) { const [host, port] = MX_TEST.split(':'); return { host, resp: await smtpSession({ host, port: +port, implicitTls: true, to, msg, from }) }; }
  const domain = [].concat(to)[0].split('@')[1];
  let mx = [];
  try { mx = (await dnsPromises.resolveMx(domain)).sort((a, b) => a.priority - b.priority).map((m) => m.exchange); } catch { mx = [domain]; }
  for (const host of mx.slice(0, 3)) {
    try { const resp = await smtpSession({ host, to, msg, from }); return { host, resp }; } catch (e) { lastErr = e; console.error(`mail: ${host}: ${String(e.message).slice(0, 300)}`); }
  }
  throw lastErr || new Error('Brak serwera pocztowego odbiorcy');
}
/** Ta sama wiadomość do wielu adresatów: osobno do każdej domeny. Zwraca domeny, do których się nie udało. */
async function sendToAll(rcpts, msg, from) {
  const byDom = new Map();
  for (const a of rcpts) { const d = a.split('@')[1].toLowerCase(); if (!byDom.has(d)) byDom.set(d, []); byDom.get(d).push(a); }
  const failed = [];
  for (const [d, list] of byDom) {
    try { const r = await smtpSend(list, msg, from); console.log(`mail: skrzynka -> *@${d} przez ${r.host}: ${r.resp}`); }
    catch (e) { const m = String(e.message).replace(/\s+/g, ' ').slice(0, 250); failed.push({ dom: d, error: m }); console.error(`mail: skrzynka -> *@${d} NIE: ${m}`); logEvent('mail_fail', { info: `skrzynka do *@${d}: ${m}` }); }
  }
  return failed;
}
/**
 * Jedna rozmowa SMTP. Bezpośrednio do odbiorcy: port 25, STARTTLS jeśli jest (bez sprawdzania certyfikatu – tak działa poczta
 * między serwerami). Przez skrzynkę (strict): szyfrowanie obowiązkowe ze sprawdzeniem certyfikatu + logowanie AUTH PLAIN.
 */
function smtpSession({ host, port = 25, implicitTls = false, strict = false, auth = null, from, to, msg }) {
  return new Promise((ok, bad) => {
    // tylko IPv4: SPF (ip4:) i rDNS są ustawione dla adresu IPv4 – przez IPv6 poczta odbiorcy odrzuciłaby wiadomość
    const opts = { port, host, family: 4 };
    const sni = isIP(host) ? undefined : host;
    let sock = implicitTls ? tlsConnect({ ...opts, servername: sni }) : netConnect(opts);
    const rcpts = [].concat(to);
    let buf = '', step = 'banner', tlsDone = implicitTls, authed = false, accepted = '', ri = 0;
    const timer = setTimeout(() => { sock.destroy(); bad(new Error(`SMTP ${host}: przekroczony czas (krok ${step})`)); }, 30000);
    const send = (l) => sock.write(`${l}\r\n`);
    const finish = (err) => { clearTimeout(timer); try { sock.end(); } catch { /* */ } err ? bad(err) : ok(accepted); };
    const mailFromCmd = () => { send(`MAIL FROM:<${from}>`); step = 'from'; };
    const onData = (d) => {
      buf += d.toString('utf8');
      if (!/(^|\r\n)\d{3} [^\r\n]*\r\n$/.test(buf)) return; // czekamy na ostatnią linię odpowiedzi
      const resp = buf; buf = '';
      const code = +resp.slice(-200).match(/(\d{3}) [^\r\n]*\r\n$/)[1];
      const want = (c) => { if (code !== c) throw new Error(`SMTP ${host}: ${resp.trim().slice(0, 200)}`); };
      try {
        if (step === 'banner') { want(220); send(`EHLO ${MAIL_DOMAIN}`); step = 'ehlo'; }
        else if (step === 'ehlo') {
          want(250);
          if (!tlsDone && /STARTTLS/i.test(resp)) { send('STARTTLS'); step = 'starttls'; }
          else if (strict && !tlsDone) throw new Error(`SMTP ${host}: serwer nie oferuje szyfrowania – użyj portu 465 albo 587`);
          else if (auth && !authed) { send(`AUTH PLAIN ${Buffer.from(`\0${auth.user}\0${auth.pass}`, 'utf8').toString('base64')}`); step = 'auth'; }
          else mailFromCmd();
        } else if (step === 'starttls') {
          want(220);
          sock.removeListener('data', onData);
          sock = tlsConnect({ socket: sock, servername: sni, rejectUnauthorized: strict /* między serwerami pocztowymi TLS jest oportunistyczny */ }, () => { tlsDone = true; step = 'ehlo'; send(`EHLO ${MAIL_DOMAIN}`); });
          sock.on('data', onData); sock.on('error', (e) => finish(e));
        } else if (step === 'auth') {
          if (code !== 235) throw new Error(`SMTP ${host}: logowanie do skrzynki nieudane – sprawdź login i hasło (${resp.trim().slice(0, 120)})`);
          authed = true; mailFromCmd();
        } else if (step === 'from') { want(250); send(`RCPT TO:<${rcpts[ri++]}>`); step = 'rcpt'; }
        else if (step === 'rcpt') { if (code !== 250 && code !== 251) want(250); if (ri < rcpts.length) send(`RCPT TO:<${rcpts[ri++]}>`); else { send('DATA'); step = 'data'; } }
        else if (step === 'data') { want(354); sock.write(`${msg.replace(/\r\n\./g, '\r\n..')}\r\n.\r\n`); step = 'sent'; }
        else if (step === 'sent') { want(250); send('QUIT'); step = 'quit'; accepted = resp.trim().slice(-200); finish(); }
      } catch (e) { finish(e); }
    };
    sock.on('data', onData);
    sock.on('error', (e) => finish(e));
  });
}
const mailOn = () => !!db.settings.mailEnabled;
// dziennik: tylko domena odbiorcy (bez adresu) i odpowiedź serwera pocztowego – do diagnozy dostarczania
async function sendMail(to, subject, text, html, kind = 'mail', opts = {}) {
  const dom = to.split('@')[1];
  const rec = { t: new Date().toISOString(), kind, dom, ok: false, via: 'bezpośrednio', resp: '' };
  mailLog.push(rec); if (mailLog.length > 100) mailLog.shift();
  try {
    const r = await smtpSend(to, buildMail(to, subject, text, html, opts));
    Object.assign(rec, { ok: true, via: r.host, resp: String(r.resp).slice(0, 300) });
    console.log(`mail: wysłano do *@${dom} przez ${r.host}: ${r.resp}`);
    return r;
  } catch (e) {
    rec.resp = String(e.message).replace(/\s+/g, ' ').slice(0, 300);
    console.error(`mail: NIE wysłano do *@${dom}: ${rec.resp}`);
    logEvent('mail_fail', { info: `${kind} do *@${dom}: ${rec.resp}` });
    throw e;
  }
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- skrzynka pocztowa w panelu (np. contact@floorsio.pl) i zgłoszenia uwag ----------
// Skrzynka jest u dostawcy poczty (OVH) tylko do odbioru – odczyt przez IMAP; wysyłka zawsze z naszego serwera. Hasło tylko w mailbox.json (chmod 600).
const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;
const MBOX_FILE = 'mailbox.json';
let mbox = readJSON(MBOX_FILE, null); // { email, name, imapHost, imapPort, user, pass, signature }
const saveMbox = () => {
  if (mbox) { writeJSON(MBOX_FILE, mbox, 0o600); try { chmodSync(fpath(MBOX_FILE), 0o600); } catch { /* Windows */ } }
  else rmSync(fpath(MBOX_FILE), { force: true });
};
const mboxPub = () => (mbox ? { email: mbox.email, name: mbox.name, imapHost: mbox.imapHost, imapPort: mbox.imapPort, user: mbox.user,
  hasPass: !!mbox.pass, signature: mbox.signature || '', local: !!mbox.local } : null);
const imap = imapPool(() => mbox);
// własny serwer poczty (deploy/poczta-serwer.sh): Dovecot czyta hasła z tego pliku – hasło skrzynki ustawia panel
const LOCAL_MAIL_USERS = process.env.MONTER_MAIL_USERS || '/var/lib/floorsio-mail/users';
/** Plik haseł Dovecota zapisany atomowo (plik obok + podmiana) z tymi samymi uprawnieniami i grupą (dovecot musi go czytać).
 *  Gdy nie da się ustawić grupy – zapis wprost, jak wcześniej (lepiej niż plik, którego Dovecot nie przeczyta). */
function writeMailUsers(text) {
  let st = null;
  try { st = statSync(LOCAL_MAIL_USERS); } catch { /* pierwszy zapis */ }
  const tmp = `${LOCAL_MAIL_USERS}.tmp`;
  try {
    writeFileSync(tmp, text, { mode: 0o640 });
    if (st) { fs.chownSync(tmp, st.uid, st.gid); chmodSync(tmp, st.mode & 0o777); }
    renameSync(tmp, LOCAL_MAIL_USERS);
  } catch {
    try { unlinkSync(tmp); } catch { /* nie było */ }
    writeFileSync(LOCAL_MAIL_USERS, text);
  }
}
const LOCAL_IMAP = process.env.MONTER_LOCAL_IMAP || `${MAIL_DOMAIN}:993`;
const localMailOn = () => existsSync(LOCAL_MAIL_USERS);
const LOCAL_BOX = () => `contact@${MAIL_DOMAIN}`;
/** Czy rekordy MX domeny wskazują na ten serwer (wszystkie). */
let mxCache = { t: 0, v: null };
async function mxStatus() {
  if (mxCache.v && Date.now() - mxCache.t < 120e3) return mxCache.v;
  const ip = process.env.MONTER_MAIL_IP || '62.83.135.51';
  let mx = [], ok = false;
  try {
    mx = (await dnsPromises.resolveMx(MAIL_DOMAIN)).sort((a, b) => a.priority - b.priority).map((m) => m.exchange.toLowerCase());
    ok = mx.length > 0;
    for (const h of mx) { let a = []; try { a = await dnsPromises.resolve4(h); } catch { /* brak */ } if (!a.includes(ip)) ok = false; }
  } catch { /* brak rekordów */ }
  mxCache = { t: Date.now(), v: { mx, ok, ip } };
  return mxCache.v;
}
const CONTACT = () => mbox?.email || `contact@${MAIL_DOMAIN}`;
const rawOf = (v) => (Buffer.isBuffer(v) ? v : Buffer.from(String(v ?? ''), 'utf8'));
let unseenCache = { t: 0, n: null };
async function inboxUnseen(fresh = false) {
  if (!mbox) return null;
  if (!fresh && Date.now() - unseenCache.t < 60e3) return unseenCache.n;
  try { unseenCache = { t: Date.now(), n: (await imap.use((c) => c.status('INBOX'))).unseen }; } catch { unseenCache = { t: Date.now(), n: null }; }
  return unseenCache.n;
}
const ROLE_ORDER = ['inbox', 'drafts', 'sent', 'archive', 'junk', 'trash', ''];
async function folderList(c) {
  return (await c.folders()).map((f) => ({ ...f, role: folderRole(f) }))
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name, 'pl'));
}
/** Folder o danej roli (Wysłane, Kosz…); gdy go nie ma, a podano nazwę – zakładamy. */
async function folderByRole(c, role, create = '') {
  const list = await folderList(c);
  const f = list.find((x) => x.role === role);
  if (f) return f.path;
  if (!create) return null;
  try { await c.create(create); return create; } catch {
    const d = list.find((x) => x.role === 'inbox')?.delim || '.';
    await c.create(`INBOX${d}${create}`); return `INBOX${d}${create}`;
  }
}
const saveFeedback = () => writeJSON('feedback.json', db.feedback);
const saveErrors = () => writeJSON('errors.json', db.errors);
/** Błędy, które nie wystąpiły od roku, znikają (tak mówi polityka prywatności). */
const purgeErrors = () => { const old = Date.now() - 365 * 864e5; const n = db.errors.length; db.errors = db.errors.filter((x) => Date.parse(x.last) > old); return n !== db.errors.length; };
/** Błąd zgłoszony przez aplikację: grupujemy po treści i miejscu w kodzie (bez adresu i numeru wersji pliku). */
function recordClientError(b, ua) {
  const s = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').slice(0, n);
  const msg = s(b.msg, 300).trim(); if (!msg) fail(400, 'Brak opisu błędu.');
  // Sklep Play chwilowo odmawia aktualizacji (rozładowana bateria, brak miejsca, emulator bez konta) – to stan telefonu, nie błąd aplikacji
  if (/InstallException: -6:/.test(msg)) return;
  const stack = s(b.stack, 2000);
  const frame = (stack.split('\n').find((l) => /:\d+:\d+/.test(l)) || '').replace(/https?:\/\/[^\s)]*\/([\w.-]+)(\?v=\w+)?/g, '$1').trim(); // tylko nazwa pliku – APK i www mają inne adresy
  const key = createHash('sha256').update(`${msg}|${frame}`).digest('hex').slice(0, 12);
  const where = ['apk', 'pwa', 'web'].includes(b.where) ? b.where : 'web';
  const apk = Number.isInteger(b.apk) && b.apk > 0 && b.apk < 1e6 ? b.apk : 0;
  const ver = s(b.ver, 12) + (where === 'apk' && apk ? ` · APK ${apk}` : '');
  const now = new Date().toISOString();
  let g = db.errors.find((x) => x.key === key);
  if (!g) { g = { key, msg, stack, first: now, count: 0, where: {}, vers: [], status: 'new' }; db.errors.push(g); }
  g.count++; g.last = now; g.stack = stack || g.stack; g.where[where] = (g.where[where] || 0) + 1;
  if (ver && !g.vers.includes(ver)) { g.vers.push(ver); if (g.vers.length > 8) g.vers.shift(); }
  g.kind = b.kind === 'promise' ? 'promise' : 'error'; g.view = s(b.view, 60); g.lang = s(b.lang, 5); g.ua = s(ua, 200);
  // naprawiony błąd wraca jako nowy tylko wtedy, gdy pojawił się w wersji, której nie było przy oznaczaniu
  if (g.status === 'done' && ver && !(g.doneVers || []).includes(ver)) g.status = 'new';
  purgeErrors();
  if (db.errors.length > 300) { db.errors.sort((a, b2) => (a.last < b2.last ? 1 : -1)); db.errors.length = 300; }
  saveErrors();
}
/** Zgłoszenie trafia do skrzynki kontaktowej: wprost do Odebranych (IMAP), a bez skrzynki w panelu – e-mailem. */
async function deliverFeedback(f) {
  const subject = `Floorsio – zgłoszenie: ${f.text.replace(/\s+/g, ' ').slice(0, 60)}`;
  const text = [f.text, '', '—', `Od: ${f.email || 'nie podano e-maila'}${f.login ? ` (konto: ${f.login})` : ''}`,
    `Skąd: ${f.where === 'www' ? 'strona www' : 'aplikacja'}${f.page ? ` · ${f.page}` : ''}`, `Wersja: ${f.ver || '–'}`, f.ua ? `Urządzenie: ${f.ua}` : '',
    `Wszystkie zgłoszenia: ${SITE_URL}/admin/#/zgloszenia`].filter(Boolean).join('\n');
  const replyTo = f.email ? { name: f.login || '', email: f.email } : null;
  if (mbox) {
    const m = buildMessage({ from: { name: 'Floorsio – zgłoszenia', email: mailFrom() }, to: [{ name: '', email: CONTACT() }], replyTo: replyTo ? [replyTo] : [], subject, text, domain: MAIL_DOMAIN });
    await imap.use((c) => c.append('INBOX', dkimWrap(m.headers, m.body), ''));
    unseenCache.t = 0;
    return 'skrzynka';
  }
  await sendMail(CONTACT(), subject, text, `<pre style="font:14px/1.5 system-ui,sans-serif;white-space:pre-wrap">${esc(text)}</pre>`, 'zgłoszenie', { replyTo });
  return 'e-mail';
}
/** E-mail z linkiem potwierdzającym adres. Nie zawiera haseł ani kluczy. */
async function sendVerify(u, { welcome = false } = {}) {
  const token = randomBytes(24).toString('base64url');
  u.emailTok = sha(token); u.emailTokExp = Date.now() + 3 * 864e5; saveUsers();
  const link = `${SITE_URL}/api/verify?t=${token}`;
  const m = verifyMail({ lang: u.lang, name: u.name, login: u.login, link, welcome, pending: isPending(u), site: SITE_URL, contact: CONTACT() });
  await sendMail(u.email, m.subject, m.text, m.html, welcome ? 'powitanie' : 'potwierdzenie');
}
function setEmail(u, email) {
  const e = String(email || '').trim().toLowerCase();
  if (!e) { delete u.email; delete u.emailVerified; delete u.emailTok; saveUsers(); return false; }
  if (!EMAIL_RE.test(e)) fail(400, 'Niepoprawny adres e-mail.');
  if (e !== u.email) { u.email = e; u.emailVerified = false; saveUsers(); }
  return true;
}
// login tylko jako krótki tekst: obiekt, tablica albo kilkumegabajtowy napis nie trafia do pamięci (np. jako klucz limitu prób)
const cleanLogin = (s) => (typeof s === 'string' && s.length <= 200 ? s.trim().toLowerCase() : '');
const LOGIN_RE = /^[a-z0-9][a-z0-9._@+-]{2,59}$/;
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
/** Klucz logowania z aplikacji: 32 bajty w base64 (hasło nigdy nie trafia na serwer). */
const AUTH_RE = /^[A-Za-z0-9+/]{43}=$/;
const needAuth = (a) => { if (typeof a !== 'string' || !AUTH_RE.test(a)) fail(426, 'Zaktualizuj aplikację – nowa wersja szyfruje dane w telefonie.'); return a; };
function validNew(login, auth) {
  if (!LOGIN_RE.test(login)) fail(400, 'Login: 3–60 znaków – litery, cyfry, kropka, myślnik, @ (np. adres e-mail).');
  needAuth(auth);
  if (db.users.some((u) => u.login === login)) fail(409, 'Taki login jest już zajęty.');
}
async function createUser({ login, auth, name, role }) {
  const { salt, hash } = await hashPw(auth);
  const u = { id: randomBytes(9).toString('base64url').replace(/[^a-z0-9]/gi, 'x'), login, name: String(name || '').trim().slice(0, 80), role: role === 'admin' ? 'admin' : 'user', salt, hash, kdf: 1, created: new Date().toISOString(), lastSeen: null, blocked: false };
  db.users.push(u); saveUsers();
  return u;
}
const round1 = (n) => Math.round(n * 10) / 10;
const num = (v, max = 1e7) => (Number.isFinite(+v) && +v >= 0 ? Math.min(+v, max) : 0);
/** Liczby do panelu admina przysłane przez aplikację (bez nazw i danych klientów). */
function cleanStats(s) {
  if (!s || typeof s !== 'object') return null;
  const months = {};
  for (const [m, v] of Object.entries(s.months || {}).slice(0, 24)) if (/^\d{4}-\d\d$/.test(m)) months[m] = { p: Math.round(num(v?.p, 1e5)), a: round1(num(v?.a)) };
  return { projects: Math.round(num(s.projects, 1e5)), rooms: Math.round(num(s.rooms, 1e6)), area: round1(num(s.area)), months };
}
function stats(u) {
  const st = getState(u.id);
  let size = 0; try { size = statSync(fpath(stateFile(u.id))).size; } catch { /* brak danych */ }
  const s = u.stats || {};
  return { projects: s.projects || 0, rooms: s.rooms || 0, area: s.area || 0, size, updated: st.updated, rev: st.rev, plain: !!(st.data && st.data.v !== 1) };
}
/** Wykresy w panelu admina: 12 miesięcy (zlecenia i m² wg daty montażu), konta, aktywność 30 dni. */
function adminStats() {
  const now = new Date();
  const months = [];
  for (let i = 11; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); months.push({ m: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, projects: 0, area: 0 }); }
  const idx = new Map(months.map((x, i) => [x.m, i]));
  const users = [];
  for (const u of db.users) {
    const s = u.stats || {};
    for (const [m, v] of Object.entries(s.months || {})) { const i = idx.get(m); if (i != null) { months[i].projects += v.p || 0; months[i].area += v.a || 0; } }
    users.push({ id: u.id, name: u.name || u.login, projects: s.projects || 0, area: s.area || 0 });
  }
  for (const m of months) m.area = round1(m.area);
  const activity = [];
  for (let i = 29; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); activity.push({ d, n: (db.activity[d] || []).length }); }
  return { months, users, activity };
}
const SECURITY_EVENTS = new Set(['reg_cap', 'login_fail', 'recover_fail', 'recover', 'password', 'password_reset', 'logout_all', 'sessions_kill', 'block', 'unblock', 'self_delete', 'user_delete', 'recovery_key', '2fa_on', '2fa_off', '2fa_backup', '2fa_forget']);
const ADMIN_EVENTS = new Set(['settings', 'mail_relay', 'mailbox', 'mail_send', 'invite', 'invite_revoke', 'user_create', 'user_delete', 'block', 'unblock', 'password_reset', 'verify_resend', 'sessions_kill', 'user_edit']);
const appVersion = () => { try { return JSON.parse(readFileSync(join(WEB, 'apk', 'version.json'), 'utf8')); } catch { return null; } };
/** Pulpit panelu: liczby kont i aktywności, stan poczty i serwera (bez danych klientów). */
function overview() {
  const now = Date.now(), day = 864e5;
  const us = db.users;
  const activeIn = (days) => { const s = new Set(); for (let i = 0; i < days; i++) for (const id of db.activity[new Date(now - i * day).toISOString().slice(0, 10)] || []) s.add(id); return s.size; };
  const newIn = (days) => us.filter((u) => now - Date.parse(u.created) < days * day).length;
  let dataSize = 0; for (const u of us) { try { dataSize += statSync(fpath(stateFile(u.id))).size; } catch { /* brak danych */ } }
  let disk = null; try { const s = fs.statfsSync?.(DATA); if (s) disk = { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { /* starszy Node */ }
  const tot = { projects: 0, rooms: 0, area: 0 };
  for (const u of us) { const s = u.stats || {}; tot.projects += s.projects || 0; tot.rooms += s.rooms || 0; tot.area += s.area || 0; }
  tot.area = round1(tot.area);
  const since24 = new Date(now - day).toISOString();
  const recent = db.events.filter((e) => e.t >= since24);
  return {
    users: { total: us.length, admins: us.filter((u) => u.role === 'admin').length, blocked: us.filter((u) => u.blocked).length, email: us.filter((u) => u.email).length, verified: us.filter((u) => u.emailVerified).length, recovery: us.filter((u) => u.recovery?.wrapped).length, twofa: us.filter((u) => u.totp).length, new7: newIn(7), new30: newIn(30) },
    active: { d1: activeIn(1), d7: activeIn(7), d30: activeIn(30) },
    sessions: Object.values(db.sessions).filter((s) => s.exp > now).length,
    invites: Object.values(db.invites).filter((i) => i.exp > now).length,
    totals: tot,
    last24: { loginFail: recent.filter((e) => e.type === 'login_fail').length, logins: recent.filter((e) => e.type === 'login').length, registers: recent.filter((e) => e.type === 'register').length, mailFail: recent.filter((e) => e.type === 'mail_fail').length },
    mail: { enabled: mailOn(), from: mailFrom(), last: mailLog.at(-1) || null },
    settings: db.settings,
    app: appVersion(),
    server: { started: STARTED, uptime: Math.round(process.uptime()), node: process.version, rss: process.memoryUsage().rss, load: loadavg(), dataSize, disk },
    recent: db.events.slice(-8).reverse(),
  };
}
// ---------- zasoby serwera (wykresy w panelu www) ----------
// Co minutę: procesor, pamięć, dysk i sieć całego VPS (z /proc; na innych systemach z modułu os). Żadnych danych użytkowników.
// Historia: 48 h co minutę + 35 dni co 15 minut, w metrics.json. Punkt: [czas ms, cpu %, ram %, dysk %, pobieranie B/s, wysyłanie B/s, load1, cpu max %].
const MET_STEP = 60e3, MET_AGG = 15 * 60e3, MET_FINE_MAX = 48 * 60, MET_COARSE_MAX = 35 * 96;
const met = { fine: [], coarse: [] };
{ const m = readJSON('metrics.json', {}); if (Array.isArray(m.fine)) met.fine = m.fine.slice(-MET_FINE_MAX); if (Array.isArray(m.coarse)) met.coarse = m.coarse.slice(-MET_COARSE_MAX); }
let metPrev = null, metNow = null, metBucket = null;
function cpuTimes() {
  try {
    const f = readFileSync('/proc/stat', 'utf8').split('\n')[0].trim().split(/\s+/).slice(1, 9).map(Number); // user nice system idle iowait irq softirq steal
    return { idle: f[3] + (f[4] || 0), total: f.reduce((a, b) => a + (b || 0), 0) };
  } catch {
    let idle = 0, total = 0; for (const c of osCpus()) { const t = c.times; idle += t.idle; total += t.user + t.nice + t.sys + t.idle + t.irq; } return { idle, total };
  }
}
function memInfo() {
  try {
    const m = {}; for (const l of readFileSync('/proc/meminfo', 'utf8').split('\n')) { const i = l.indexOf(':'); if (i > 0) m[l.slice(0, i)] = parseInt(l.slice(i + 1), 10) * 1024; }
    if (!m.MemTotal) throw new Error('brak');
    return { total: m.MemTotal, used: m.MemTotal - (m.MemAvailable ?? m.MemFree), swapTotal: m.SwapTotal || 0, swapUsed: (m.SwapTotal || 0) - (m.SwapFree || 0) };
  } catch { return { total: totalmem(), used: totalmem() - freemem(), swapTotal: 0, swapUsed: 0 }; }
}
function netBytes() {
  try {
    let rx = 0, tx = 0;
    for (const l of readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2)) {
      const i = l.indexOf(':'); if (i < 0) continue;
      if (/^(lo|docker|veth|br-|virbr)/.test(l.slice(0, i).trim())) continue; // tylko ruch z/do internetu
      const f = l.slice(i + 1).trim().split(/\s+/).map(Number); rx += f[0] || 0; tx += f[8] || 0;
    }
    return { rx, tx };
  } catch { return null; }
}
function diskInfo() {
  try { const s = fs.statfsSync('/'); const used = (s.blocks - s.bfree) * s.bsize, avail = s.bavail * s.bsize; return { total: s.blocks * s.bsize, used, free: avail, pct: used + avail > 0 ? (100 * used) / (used + avail) : 0 }; } catch { return null; }
}
function metSample() {
  const t = Date.now(), c = cpuTimes(), n = netBytes(), mem = memInfo(), disk = diskInfo(), load = loadavg();
  metNow = { t, mem, disk, cpus: osCpus().length, load, uptime: Math.round(osUptime()) };
  if (metPrev && t - metPrev.t > 5e3) {
    const dt = (t - metPrev.t) / 1000, dTot = c.total - metPrev.c.total;
    const cpu = dTot > 0 ? Math.min(100, Math.max(0, 100 * (1 - (c.idle - metPrev.c.idle) / dTot))) : 0;
    const rate = (k) => (n && metPrev.n && n[k] >= metPrev.n[k] ? Math.round((n[k] - metPrev.n[k]) / dt) : null);
    met.fine.push([t, round1(cpu), round1((100 * mem.used) / mem.total), disk ? round1(disk.pct) : null, rate('rx'), rate('tx'), Math.round(load[0] * 100) / 100, round1(cpu)]);
    if (met.fine.length > MET_FINE_MAX) met.fine.splice(0, met.fine.length - MET_FINE_MAX);
    metNow.cpu = round1(cpu);
  }
  metPrev = { t, c, n };
  // zakończony kwadrans → jeden punkt do historii 35 dni (średnie, dysk ostatni, procesor też maksimum)
  const b = Math.floor(t / MET_AGG) * MET_AGG;
  if (metBucket != null && b !== metBucket && !(met.coarse.at(-1)?.[0] >= metBucket)) {
    const pts = met.fine.filter((p) => p[0] >= metBucket && p[0] < metBucket + MET_AGG);
    if (pts.length) met.coarse.push(metAggregate(metBucket, pts));
    if (met.coarse.length > MET_COARSE_MAX) met.coarse.splice(0, met.coarse.length - MET_COARSE_MAX);
  }
  metBucket = b;
}
/** Średnia z punktów (null pomijamy), dysk – ostatni, procesor maks. – największy. */
function metAggregate(t, pts) {
  const avg = (i, d = 1) => { const v = pts.map((p) => p[i]).filter((x) => x != null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * d) / d : null; };
  const last = (i) => { for (let k = pts.length - 1; k >= 0; k--) if (pts[k][i] != null) return pts[k][i]; return null; };
  return [t, avg(1, 10), avg(2, 10), last(3), avg(4), avg(5), avg(6, 100), Math.max(...pts.map((p) => p[7] ?? 0))];
}
const saveMetrics = () => { try { writeJSON('metrics.json', met); } catch (e) { console.error('metrics:', e.message); } };
metSample();
setTimeout(metSample, 6e3).unref(); // po restarcie: drugi pomiar po 6 s, żeby panel nie pokazywał „–” przez pierwszą minutę
setInterval(metSample, MET_STEP).unref();
setInterval(saveMetrics, 10 * 60e3).unref();
const MET_RANGES = { '1h': [3600e3, 'fine', 60e3], '24h': [864e5, 'fine', 5 * 60e3], '7d': [7 * 864e5, 'coarse', MET_AGG], '30d': [30 * 864e5, 'coarse', 2 * 3600e3] };
/** Dane do wykresów: punkty z wybranego zakresu (zagęszczone do ≤ ~360) + stan teraz. */
function metrics(range) {
  const t1 = Date.now();
  const [span, src, bucket] = MET_RANGES[range] || MET_RANGES['24h'];
  const from = t1 - span;
  let pts = met[src].filter((p) => p[0] >= from);
  const base = src === 'fine' ? 60e3 : MET_AGG;
  if (bucket > base) {
    const groups = new Map();
    for (const p of pts) { const k = Math.floor(p[0] / bucket) * bucket; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); }
    pts = [...groups].map(([k, g]) => metAggregate(k, g));
  }
  return { range, step: bucket, from, to: t1, points: pts, now: metNow };
}

// ---------- zaproszenia ----------
function findInvite(token) {
  if (typeof token !== 'string' || token.length < 10 || token.length > 100) return null;
  const key = sha(token); const inv = db.invites[key];
  if (!inv) return null;
  if (inv.exp < Date.now()) { delete db.invites[key]; saveInvites(); return null; }
  return { ...inv, key };
}

// ---------- dawne linki dla klienta (/k/...) – funkcja usunięta ----------
const GONE_HEADERS = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'" };
const GONE_PAGE = '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><body style="font-family:system-ui;padding:40px;text-align:center;color:#444"><h2>Ta oferta nie jest już dostępna</h2><p>Skontaktuj się z wykonawcą.</p><p style="opacity:.7">Ця пропозиція більше недоступна · This offer is no longer available</p>';
// zwykłe żądania są małe; 30 MB przyjmujemy tylko tam, gdzie to potrzebne (zlecenia ze zdjęciami, poczta z załącznikami)
const SMALL_BODY = 256 * 1024;
function readBody(req, max = SMALL_BODY) {
  return new Promise((ok, bad) => {
    let size = 0; const chunks = [];
    // za duże: odpowiadamy 413 i zamykamy połączenie (reszty nie trzymamy w pamięci; nginx i tak tnie powyżej 30 MB)
    req.on('data', (c) => { size += c.length; if (size > max) { if (!req.tooBig) { chunks.length = 0; req.tooBig = true; bad(new HttpError(413, 'Za duże dane')); setTimeout(() => req.destroy(), 5000).unref(); } } else if (!req.tooBig) chunks.push(c); });
    req.on('end', () => { if (req.tooBig) return; if (!size) return ok({}); try { ok(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { bad(new HttpError(400, 'Błędny JSON')); } });
    req.on('error', bad);
  });
}
const ipOf = (req) => { const ra = req.socket.remoteAddress || ''; return (ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1') && req.headers['x-real-ip'] ? String(req.headers['x-real-ip']) : ra; };

// ---------- wizytówki montażystów (floorsio.pl/m/nazwa/) ----------
// Jedyne dane, które serwer pokazuje publicznie – i tylko te, które monter sam wpisał i opublikował w aplikacji:
// nazwa firmy, adres, telefon, e-mail, logo i najwyżej 5 zdjęć realizacji. Nic ze zleceń (te są zaszyfrowane).
// Zdjęcia: aplikacja zmniejsza je w telefonie, serwer usuwa jeszcze metadane (EXIF z GPS, opis aparatu).
const PROF_DIR = join(DATA, 'profiles');
mkdirSync(PROF_DIR, { recursive: true });
db.profiles = readJSON('profiles.json', {}); // uid -> { slug, name, address, phone, email, lang, logo, photos[], created, updated, hidden? }
const saveProfiles = () => writeJSON('profiles.json', db.profiles);
const MAX_PHOTOS = 5, MAX_PHOTO_BYTES = 900 * 1024, MAX_LOGO_BYTES = 300 * 1024;
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/;
const SLUG_RESERVED = new Set(['admin', 'api', 'app', 'apk', 'www', 'floorsio', 'pomoc', 'kontakt', 'regulamin', 'prywatnosc', 'login', 'konto', 'sitemap', 'uk', 'en', 'pl', 'test', 'null', 'undefined', 'index']);
const IMG_NAME_RE = /^[a-z0-9]{16}\.(jpg|png)$/;
const profFiles = (p) => [p.logo, ...(p.photos || [])].filter(Boolean);
const profImgPath = (uid, name) => join(PROF_DIR, uid, name);
function profileBySlug(slug) {
  for (const [uid, p] of Object.entries(db.profiles)) if (p.slug === slug) return { uid, p };
  return null;
}
function removeProfile(uid) {
  if (!db.profiles[uid]) return false;
  delete db.profiles[uid]; saveProfiles();
  rmSync(join(PROF_DIR, uid), { recursive: true, force: true });
  return true;
}
/** JPEG bez segmentów APP1–APP15 i komentarzy (EXIF, XMP, GPS); null = to nie jest poprawny JPEG. */
function stripJpeg(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const out = [buf.subarray(0, 2)];
  let i = 2;
  while (i + 1 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const m = buf[i + 1];
    if (m === 0xff) { i++; continue; } // bajty wypełnienia
    if (m === 0xd9) { out.push(buf.subarray(i, i + 2)); return Buffer.concat(out); }
    if (m === 0xda) { out.push(buf.subarray(i)); return Buffer.concat(out); } // dalej już dane obrazu
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { out.push(buf.subarray(i, i + 2)); i += 2; continue; }
    if (i + 4 > buf.length) return null;
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) return null;
    if (!((m >= 0xe1 && m <= 0xef) || m === 0xfe)) out.push(buf.subarray(i, i + 2 + len));
    i += 2 + len;
  }
  return null;
}
/** PNG tylko z fragmentami potrzebnymi do wyświetlenia (bez tekstów, EXIF, czasu). */
function stripPng(buf) {
  const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 8 || !buf.subarray(0, 8).equals(SIG)) return null;
  const KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'pHYs']);
  const out = [SIG];
  let i = 8, end = false;
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i), type = buf.toString('latin1', i + 4, i + 8);
    if (i + 12 + len > buf.length) return null;
    if (KEEP.has(type)) out.push(buf.subarray(i, i + 12 + len));
    i += 12 + len;
    if (type === 'IEND') { end = true; break; }
  }
  return end ? Buffer.concat(out) : null;
}
/** Obrazek z aplikacji (data:image/…;base64) → { buf, ext } bez metadanych albo błąd 400. */
function profImage(dataUrl, { png = false, max }) {
  const m = typeof dataUrl === 'string' && dataUrl.match(/^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!m || (m[1] === 'png' && !png)) fail(400, png ? 'Logo musi być plikiem JPG albo PNG.' : 'Zdjęcie musi być plikiem JPG.');
  const raw = Buffer.from(m[2], 'base64');
  if (raw.length > max) fail(413, 'Za duży plik obrazka.');
  const buf = m[1] === 'png' ? stripPng(raw) : stripJpeg(raw);
  if (!buf) fail(400, 'Uszkodzony plik obrazka.');
  return { buf, ext: m[1] === 'png' ? 'png' : 'jpg' };
}
/** Profil dla właściciela (w aplikacji) – adresy obrazków względne do strony wizytówki. */
function profOwnView(uid) {
  const p = db.profiles[uid];
  if (!p) return null;
  return { slug: p.slug, name: p.name, address: p.address, phone: p.phone, email: p.email, lang: p.lang, currency: p.currency || 'PLN', logo: p.logo || null, photos: p.photos || [],
    about: p.about || '', area: p.area || '', hours: p.hours || '', services: p.services || [], hidden: !!p.hidden, updated: p.updated, url: `https://floorsio.pl/m/${p.slug}/` };
}
const MAX_SERVICES = 12, SVC_UNITS = ['m2', 'mb', 'szt', 'kpl'];
const PROF_CURRENCIES = ['PLN', 'EUR', 'GBP', 'UAH', 'USD'];
async function saveProfileReq(u, b) {
  const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  const slug = String(b.slug || '').trim().toLowerCase();
  if (!SLUG_RE.test(slug) || slug.includes('--')) fail(400, 'Adres wizytówki: 3–40 znaków – małe litery bez polskich znaków, cyfry i myślniki.');
  if (SLUG_RESERVED.has(slug)) fail(400, 'Ten adres jest zarezerwowany – wybierz inny.');
  const other = profileBySlug(slug);
  if (other && other.uid !== u.id) fail(409, 'Ten adres jest już zajęty – wybierz inny.');
  const name = str(b.name, 80), address = str(b.address, 120), phone = str(b.phone, 30), email = str(b.email, 120).toLowerCase();
  if (name.length < 2) fail(400, 'Podaj nazwę firmy.');
  if (phone && !/^\+?[0-9 ()-]{6,30}$/.test(phone)) fail(400, 'Niepoprawny numer telefonu.');
  if (email && !EMAIL_RE.test(email)) fail(400, 'Niepoprawny adres e-mail.');
  if (!phone && !email) fail(400, 'Podaj telefon albo e-mail – klient musi mieć jak się skontaktować.');
  const lang = ['pl', 'uk', 'en', 'de'].includes(b.lang) ? b.lang : 'pl';
  const currency = PROF_CURRENCIES.includes(b.currency) ? b.currency : 'PLN';
  // opis może mieć akapity: zostawiamy pojedyncze i podwójne przejścia do nowej linii
  const about = String(b.about ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 800);
  const area = str(b.area, 120), hours = str(b.hours, 80);
  const svIn = Array.isArray(b.services) ? b.services : [];
  if (svIn.length > MAX_SERVICES) fail(400, `Najwyżej ${MAX_SERVICES} usług.`);
  const services = svIn.map((x) => {
    const sName = str(x?.name, 60);
    const price = x?.price == null || x.price === '' ? null : Number(x.price);
    if (price != null && !(Number.isFinite(price) && price > 0 && price <= 100000)) fail(400, 'Niepoprawna cena usługi.');
    return { name: sName, price: price == null ? null : Math.round(price * 100) / 100, unit: SVC_UNITS.includes(x?.unit) ? x.unit : 'kpl' };
  }).filter((x) => x.name.length >= 2);
  const old = db.profiles[u.id] || null;
  const oldFiles = new Set(old ? profFiles(old) : []);
  const dir = join(PROF_DIR, u.id);
  mkdirSync(dir, { recursive: true });
  const written = [];
  const store1 = (img) => { const n = `${randomBytes(12).toString('hex').slice(0, 16)}.${img.ext}`; writeFileSync(join(dir, n), img.buf); written.push(n); return n; };
  try {
    // logo: { keep: true } – bez zmian, { data } – nowe, brak – bez logo
    let logo = null;
    if (b.logo?.keep && old?.logo) logo = old.logo;
    else if (b.logo?.data) logo = store1(profImage(b.logo.data, { png: true, max: MAX_LOGO_BYTES }));
    const list = Array.isArray(b.photos) ? b.photos : [];
    if (list.length > MAX_PHOTOS) fail(400, `Najwyżej ${MAX_PHOTOS} zdjęć.`);
    const photos = [];
    for (const x of list) {
      if (x?.keep) { if (!oldFiles.has(x.keep) || !IMG_NAME_RE.test(x.keep)) fail(400, 'Nieznane zdjęcie – odśwież wizytówkę.'); photos.push(x.keep); }
      else photos.push(store1(profImage(x?.data, { max: MAX_PHOTO_BYTES })));
    }
    const now = new Date().toISOString();
    const p = { slug, name, address, phone, email, lang, currency, logo, photos, about, area, hours, services, created: old?.created || now, updated: now, ...(old?.hidden ? { hidden: true } : {}) };
    db.profiles[u.id] = p; saveProfiles();
    // pliki, których nowa wersja już nie używa
    const used = new Set(profFiles(p));
    for (const f of oldFiles) if (!used.has(f)) { try { unlinkSync(join(dir, f)); } catch { /* już nie ma */ } }
    return { old, p };
  } catch (e) {
    for (const n of written) { try { unlinkSync(join(dir, n)); } catch { /* nic */ } }
    throw e;
  }
}
const PROF_L = {
  pl: { about: 'O firmie', svc: 'Usługi i ceny', from: 'od', area: 'Obszar działania', hours: 'Godziny pracy', ask: 'wycena indywidualna', u: { m2: 'zł/m²', mb: 'zł/mb', szt: 'zł/szt.', kpl: 'zł' }, call: 'Zadzwoń', mail: 'Napisz e-mail', works: 'Realizacje', trade: 'Montaż podłóg i drzwi', made: 'Wizytówka z aplikacji Floorsio – darmowej aplikacji dla montażystów podłóg i drzwi', report: 'Zgłoś nadużycie', nf: 'Nie ma takiej wizytówki', nfHint: 'Sprawdź adres albo wróć na stronę Floorsio.' },
  uk: { about: 'Про фірму', svc: 'Послуги й ціни', from: 'від', area: 'Район роботи', hours: 'Години роботи', ask: 'ціна індивідуально', u: { m2: 'зл/м²', mb: 'зл/пог. м', szt: 'зл/шт.', kpl: 'зл' }, call: 'Подзвонити', mail: 'Написати e-mail', works: 'Виконані роботи', trade: 'Монтаж підлоги та дверей', made: 'Візитка з Floorsio – безкоштовного застосунку для майстрів підлоги й дверей', report: 'Поскаржитися', nf: 'Такої візитки немає', nfHint: 'Перевірте адресу або поверніться на сайт Floorsio.' },
  en: { about: 'About us', svc: 'Services and prices', from: 'from', area: 'Service area', hours: 'Opening hours', ask: 'price on request', u: { m2: 'PLN/m²', mb: 'PLN/m', szt: 'PLN/pc', kpl: 'PLN' }, call: 'Call', mail: 'Send an e-mail', works: 'Recent work', trade: 'Floor and door installation', made: 'Business card made with Floorsio – a free app for floor and door installers', report: 'Report abuse', nf: 'No such business card', nfHint: 'Check the address or go back to Floorsio.' },
  de: { about: 'Über uns', svc: 'Leistungen und Preise', from: 'ab', area: 'Einsatzgebiet', hours: 'Arbeitszeiten', ask: 'Preis auf Anfrage', u: { m2: 'PLN/m²', mb: 'PLN/m', szt: 'PLN/Stk.', kpl: 'PLN' }, call: 'Anrufen', mail: 'E-Mail schreiben', works: 'Referenzen', trade: 'Boden- und Türenmontage', made: 'Visitenkarte aus Floorsio – der kostenlosen App für Boden- und Türenmonteure', report: 'Missbrauch melden', nf: 'Diese Visitenkarte gibt es nicht', nfHint: 'Prüfen Sie die Adresse oder gehen Sie zurück zu Floorsio.' },
};
const PROF_HEADERS = { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
const PROF_CSS = `*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f6f3ef;color:#2b2622}
main{max-width:760px;margin:0 auto;padding:28px 18px 40px}.card{background:#fff;border-radius:18px;padding:22px;box-shadow:0 1px 2px rgba(60,40,20,.08)}
.top{display:flex;gap:18px;align-items:center}.logo{width:84px;height:84px;object-fit:contain;border-radius:14px;background:#fff;border:1px solid #eee;flex:none}
h1{margin:0;font-size:26px;line-height:1.2}.trade{color:#8a7f75;margin:2px 0 0}.addr{margin:14px 0 0;color:#4d4540}
.acts{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}.btn{display:inline-flex;align-items:center;gap:8px;padding:12px 18px;border-radius:12px;font-weight:700;text-decoration:none;border:2px solid #e0742b;color:#b4561a}
.btn.pri{background:#e0742b;color:#fff}.btn small{font-weight:400;opacity:.85}h2{font-size:18px;margin:28px 0 12px}
.gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px}.gal img{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:12px;display:block;background:#e9e4de}
footer{margin-top:30px;font-size:13px;color:#8a7f75;text-align:center}footer a{color:#8a7f75}@media(max-width:480px){h1{font-size:22px}.logo{width:64px;height:64px}}
.facts{display:flex;flex-wrap:wrap;gap:10px 28px;margin:16px 4px 0;color:#4d4540}.facts b{display:block;font-size:13px;color:#8a7f75;font-weight:600}
.about p{margin:0 0 10px}.about p:last-child{margin:0}.svc{width:100%;border-collapse:collapse}.svc td{padding:10px 0;border-bottom:1px solid #f0ebe5;vertical-align:top}
.svc tr:last-child td{border-bottom:0}.svc .pr{text-align:right;white-space:nowrap;padding-left:14px;color:#4d4540}.svc .pr b{color:#2b2622;font-size:17px}.svc .ask{color:#8a7f75;font-size:14px}`;
const fmtPrice = (v, lang) => new Intl.NumberFormat(lang === 'en' ? 'en-GB' : lang === 'uk' ? 'uk-UA' : lang === 'de' ? 'de-DE' : 'pl-PL', { maximumFractionDigits: 2 }).format(v);
// cena usługi na wizytówce: PLN jak dotąd („od 35 zł/m²”), inne waluty ze znakiem („od 35 €/m²”, „from £35/m²”)
const PROF_UNIT_SUFFIX = { pl: { m2: 'm²', mb: 'mb', szt: 'szt.', kpl: '' }, uk: { m2: 'м²', mb: 'пог. м', szt: 'шт.', kpl: '' }, en: { m2: 'm²', mb: 'm', szt: 'pc', kpl: '' }, de: { m2: 'm²', mb: 'm', szt: 'Stk.', kpl: '' } };
function svcPrice(x, p, L) {
  const cur = PROF_CURRENCIES.includes(p.currency) ? p.currency : 'PLN';
  if (cur === 'PLN') return `${esc(L.from)} <b>${esc(fmtPrice(x.price, p.lang))}</b> ${esc(L.u[x.unit] || L.u.kpl)}`;
  const loc = p.lang === 'en' ? 'en-GB' : p.lang === 'uk' ? 'uk-UA' : p.lang === 'de' ? 'de-DE' : 'pl-PL';
  const amount = new Intl.NumberFormat(loc, { style: 'currency', currency: cur, currencyDisplay: 'narrowSymbol', minimumFractionDigits: Number.isInteger(x.price) ? 0 : 2, maximumFractionDigits: 2 }).format(x.price);
  const suf = (PROF_UNIT_SUFFIX[p.lang] || PROF_UNIT_SUFFIX.pl)[x.unit] || '';
  return `${esc(L.from)} <b>${esc(amount)}</b>${suf ? `/${esc(suf)}` : ''}`;
}
const jsonLd = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
function profilePage(p) {
  const L = PROF_L[p.lang] || PROF_L.pl;
  const base = `https://floorsio.pl/m/${p.slug}/`;
  const img = (f) => `/m/${p.slug}/${f}`;
  const tel = p.phone ? p.phone.replace(/[^+0-9]/g, '') : '';
  const desc = (p.about ? `${p.about.replace(/\s+/g, ' ').slice(0, 150)}${p.about.length > 150 ? '…' : ''}` : '') || [L.trade, p.address || p.area, p.phone].filter(Boolean).join(' · ');
  const og = p.photos[0] || p.logo;
  const ld = { '@context': 'https://schema.org', '@type': 'HomeAndConstructionBusiness', name: p.name, url: base, ...(p.phone ? { telephone: p.phone } : {}), ...(p.email ? { email: p.email } : {}),
    ...(p.address ? { address: p.address } : {}), ...(p.area ? { areaServed: p.area } : {}), ...(p.about ? { description: p.about.slice(0, 300) } : {}), ...(p.logo ? { logo: `https://floorsio.pl${img(p.logo)}` } : {}), ...(p.photos.length ? { image: p.photos.map((f) => `https://floorsio.pl${img(f)}`) } : {}) };
  return `<!DOCTYPE html><html lang="${p.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.name)} – ${esc(L.trade)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${base}">
<meta property="og:type" content="website"><meta property="og:title" content="${esc(p.name)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${base}">${og ? `<meta property="og:image" content="https://floorsio.pl${img(og)}">` : ''}
<meta name="theme-color" content="#e0742b"><style>${PROF_CSS}</style><script type="application/ld+json">${jsonLd(ld)}</script></head><body><main>
<div class="card"><div class="top">${p.logo ? `<img class="logo" src="${img(p.logo)}" alt="">` : ''}<div><h1>${esc(p.name)}</h1><p class="trade">${esc(L.trade)}</p></div></div>
${p.address ? `<p class="addr">${esc(p.address)}</p>` : ''}
<div class="acts">${tel ? `<a class="btn pri" href="tel:${esc(tel)}">${esc(L.call)} <small>${esc(p.phone)}</small></a>` : ''}${p.email ? `<a class="btn" href="mailto:${esc(p.email)}">${esc(L.mail)}</a>` : ''}</div></div>
${p.area || p.hours ? `<div class="facts">${p.area ? `<div><b>${esc(L.area)}</b>${esc(p.area)}</div>` : ''}${p.hours ? `<div><b>${esc(L.hours)}</b>${esc(p.hours)}</div>` : ''}</div>` : ''}
${p.about ? `<h2>${esc(L.about)}</h2><div class="card about">${p.about.split(/\n{2,}/).map((para) => `<p>${esc(para).replace(/\n/g, '<br>')}</p>`).join('')}</div>` : ''}
${p.services?.length ? `<h2>${esc(L.svc)}</h2><div class="card"><table class="svc">${p.services.map((x) => `<tr><td>${esc(x.name)}</td><td class="pr">${x.price ? svcPrice(x, p, L) : `<span class="ask">${esc(L.ask)}</span>`}</td></tr>`).join('')}</table></div>` : ''}
${p.photos.length ? `<h2>${esc(L.works)}</h2><div class="gal">${p.photos.map((f, i) => `<img src="${img(f)}" alt="${esc(`${p.name} – ${L.works} ${i + 1}`)}" loading="${i > 1 ? 'lazy' : 'eager'}">`).join('')}</div>` : ''}
<footer><a href="https://floorsio.pl/${p.lang === 'pl' ? '' : p.lang === 'de' ? 'en/' : `${p.lang}/`}?ref=wizytowka">${esc(L.made)}</a><br><a href="mailto:contact@floorsio.pl?subject=${encodeURIComponent(`Wizytówka ${p.slug}`)}">${esc(L.report)}</a></footer>
</main></body></html>`;
}
function profileNotFound(lang = 'pl') {
  const L = PROF_L[lang] || PROF_L.pl;
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(L.nf)}</title><style>${PROF_CSS}</style></head><body><main><div class="card"><h1>${esc(L.nf)}</h1><p>${esc(L.nfHint)}</p><p><a class="btn pri" href="https://floorsio.pl/">floorsio.pl</a></p></div></main></body></html>`;
}
/** Publiczne adresy /m/…: strona wizytówki, jej obrazki i mapa witryny z wizytówkami. */
async function servePublicProfile(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  const head = req.method === 'HEAD';
  if (url.pathname === '/m/sitemap.xml') {
    const items = Object.values(db.profiles).filter((p) => !p.hidden).map((p) => `<url><loc>https://floorsio.pl/m/${p.slug}/</loc><lastmod>${p.updated.slice(0, 10)}</lastmod></url>`);
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    return res.end(head ? undefined : `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${items.join('')}</urlset>\n`);
  }
  const m = url.pathname.match(/^\/m\/([a-z0-9-]{3,40})(\/([a-z0-9]{16}\.(?:jpg|png))?)?$/);
  const found = m ? profileBySlug(m[1]) : null;
  if (!found || found.p.hidden) { res.writeHead(404, { ...PROF_HEADERS, 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }); return res.end(head ? undefined : profileNotFound()); }
  const { uid, p } = found;
  if (!m[2]) { res.writeHead(301, { Location: `/m/${p.slug}/` }); return res.end(); }
  if (m[3]) {
    if (!profFiles(p).includes(m[3])) { res.writeHead(404); return res.end(); }
    try {
      const data = await readFile(profImgPath(uid, m[3]));
      // aplikacja z Androida (inny adres) pokazuje miniatury przy edycji – wczytuje je przez fetch
      const origin = req.headers.origin;
      const cors = origin && ORIGINS.has(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {};
      res.writeHead(200, { ...cors, 'Content-Type': m[3].endsWith('.png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
      return res.end(head ? undefined : data);
    } catch { res.writeHead(404); return res.end(); }
  }
  res.writeHead(200, { ...PROF_HEADERS, 'Cache-Control': 'public, max-age=300' });
  return res.end(head ? undefined : profilePage(p));
}

// ---------- API ----------
async function api(req, res, path) {
  const method = req.method;
  const auth = String(req.headers.authorization || '');
  let me = null, sessKey = null;
  if (auth.startsWith('Bearer ')) {
    sessKey = sha(auth.slice(7).trim());
    const s = db.sessions[sessKey];
    if (s && s.exp > Date.now()) {
      me = db.users.find((u) => u.id === s.uid && !u.blocked) || null;
      if (me) { const now = Date.now(); if (now - (s.seen || 0) > 60e3) { s.seen = now; me.lastSeen = new Date(now).toISOString(); saveSessions(); saveUsersSoon(); markActive(me.id); markIp(me.id, ipOf(req)); } }
    }
  }
  const needUser = () => { if (!me) fail(401, 'Zaloguj się ponownie.'); return me; };
  const needAdmin = () => { needUser(); if (me.role !== 'admin') fail(403, 'Tylko dla administratora.'); return me; };
  const ip = ipOf(req);

  if (path === '/status' && method === 'GET') return { needsAdmin: !hasAdmin(), registrationOpen: !!db.settings.registrationOpen, requireEmail: !!db.settings.requireEmail && mailOn(), donateUrl: db.settings.donateUrl || '' };

  // najnowsza wersja aplikacji na Androida (plik apk/version.json obok strony)
  if (path === '/app-version' && method === 'GET') {
    const v = (() => { try { return JSON.parse(readFileSync(join(WEB, 'apk', 'version.json'), 'utf8')); } catch { return null; } })();
    if (!v) fail(404, 'Brak informacji o wersji.');
    return v;
  }

  // zgłoszenie uwag / błędu – z aplikacji i ze strony, także bez logowania
  if (path === '/feedback' && method === 'POST') {
    const b = await readBody(req);
    if (b.website) return { ok: true }; // ukryte pole – wypełniają je tylko boty
    if (limited(`fb:${ip}`, 6, 3600e3) || limited('fb:all', 300, 864e5)) fail(429, 'Za dużo zgłoszeń – spróbuj za jakiś czas.');
    const text = String(b.text || '').trim().slice(0, 4000);
    if (text.length < 3) fail(400, 'Napisz, co chcesz zgłosić.');
    const email = String(b.email || '').trim().toLowerCase();
    if (email && !EMAIL_RE.test(email)) fail(400, 'Niepoprawny adres e-mail.');
    const fb = { id: randomBytes(6).toString('base64url'), t: new Date().toISOString(), text, email, login: me?.login || '', where: b.where === 'www' ? 'www' : 'app',
      page: String(b.page || '').slice(0, 120), ver: String(b.ver || '').slice(0, 20), ua: String(req.headers['user-agent'] || '').slice(0, 200), status: 'new' };
    db.feedback.push(fb); if (db.feedback.length > 2000) db.feedback.splice(0, db.feedback.length - 2000); saveFeedback();
    logEvent('feedback', { u: me, info: fb.where === 'www' ? 'ze strony' : 'z aplikacji' });
    deliverFeedback(fb).then((via) => { fb.via = via; saveFeedback(); }, (e) => { fb.via = `nie dostarczono: ${String(e.message).slice(0, 150)}`; saveFeedback(); console.error('zgłoszenie:', e.message); });
    return { ok: true };
  }

  // błąd w aplikacji – wysyłany automatycznie (bez logowania); nadmiar po cichu pomijamy
  if (path === '/client-error' && method === 'POST') {
    const b = await readBody(req);
    if (limited(`err:${ip}`, 20, 3600e3) || limited('err:all', 3000, 864e5)) return { ok: true };
    recordClientError(b, req.headers['user-agent']);
    return { ok: true };
  }

  // odwiedziny strony – licznik bez cookies (wysyła go stat.js ze strony); z obcych stron i nadmiar po cichu pomijamy
  if (path === '/visit' && method === 'POST') {
    const b = await readBody(req, 4096);
    const origin = req.headers.origin;
    if ((!origin || ORIGINS.has(origin)) && !limited(`vis:${ip}`, 120, 3600e3)) recordVisit(b, String(req.headers['user-agent'] || ''), ip);
    return { ok: true };
  }

  // stare wersje aplikacji wysyłały dane bez szyfrowania – dostają tylko informację o aktualizacji
  if (req.headers['x-floorio'] !== '2' && path !== '/status') fail(426, 'Zaktualizuj aplikację – nowa wersja szyfruje dane w telefonie.');

  // zaproszenie: sprawdzenie linku przed rejestracją
  if (path === '/invite' && method === 'GET') {
    if (limited(`inv:${ip}`, 30, 900e3)) fail(429, 'Za dużo prób – odczekaj chwilę.');
    const inv = findInvite(new URL(req.url, 'http://x').searchParams.get('t'));
    if (!inv) fail(404, 'Zaproszenie jest nieważne albo zostało już użyte.');
    return { name: inv.name, role: inv.role, exp: new Date(inv.exp).toISOString() };
  }

  if (path === '/register' && method === 'POST') {
    if (limited(`reg:${ip}`, 8, 3600e3)) fail(429, 'Za dużo prób – spróbuj za godzinę.');
    const b = await readBody(req);
    const login = cleanLogin(b.login);
    let role = 'user', inv = null;
    if (!hasAdmin()) {
      const code = existsSync(CODE_FILE) ? readFileSync(CODE_FILE, 'utf8').trim() : '';
      const given = String(b.setupCode || '').trim().toUpperCase();
      if (!code || given.length !== code.length || !timingSafeEqual(Buffer.from(given), Buffer.from(code))) fail(403, 'Najpierw trzeba założyć konto administratora – podaj poprawny kod z serwera.');
      role = 'admin';
    } else if (b.invite) {
      inv = findInvite(b.invite);
      if (!inv) fail(403, 'Zaproszenie jest nieważne albo zostało już użyte – poproś o nowe.');
      role = inv.role;
    } else if (!db.settings.registrationOpen) fail(403, 'Rejestracja jest wyłączona – poproś administratora o konto.');
    // łączny limit nowych kont na dobę (otwarta rejestracja) – na boty z wielu adresów; liczone z dat założenia, więc restart go nie zeruje
    if (role === 'user' && !inv) {
      const max = regDayMax(), since = Date.now() - 864e5;
      if (max && db.users.filter((x) => Date.parse(x.created) > since).length >= max) {
        if (!limited('regcap:log', 1, 3600e3)) logEvent('reg_cap', { ip, info: `limit ${max} nowych kont na dobę` });
        fail(429, 'Dziś założono już bardzo dużo kont – spróbuj jutro albo poproś o zaproszenie.');
      }
    }
    validNew(login, b.auth);
    const email = String(b.email || '').trim().toLowerCase();
    // otwarta rejestracja przy włączonym potwierdzaniu: adres obowiązkowy, a e-mail musi dojść, zanim konto powstanie
    const verifyFirst = role === 'user' && !inv && !!db.settings.requireEmail && mailOn();
    if (verifyFirst && !email) fail(400, 'Podaj adres e-mail – wyślemy na niego link potwierdzający konto.');
    if (email && !EMAIL_RE.test(email)) fail(400, 'Niepoprawny adres e-mail.');
    if (verifyFirst && limited(`regmail:${email}`, 3, 864e5)) fail(429, 'Na ten adres wysłaliśmy już kilka linków – sprawdź skrzynkę (także spam).');
    const u = await createUser({ login, auth: b.auth, name: b.name || inv?.name, role });
    u.lang = mailLang(b.lang);
    if (email) setEmail(u, email);
    if (verifyFirst) {
      u.pending = true; saveUsers();
      try { await sendVerify(u, { welcome: true }); } catch (e) {
        db.users = db.users.filter((x) => x !== u); saveUsers();
        fail(502, 'Nie udało się wysłać e-maila na ten adres – sprawdź, czy jest poprawny, albo spróbuj innego.');
      }
    }
    u.lastSeen = u.created; saveUsers(); markActive(u.id); markIp(u.id, ip);
    if (!verifyFirst && mailOn() && u.email) sendVerify(u, { welcome: true }).catch((e) => console.error('mail:', e.message));
    if (inv) { delete db.invites[inv.key]; saveInvites(); }
    if (role === 'admin') ensureSetupCode();
    logEvent('register', { u, ip, info: inv ? 'z zaproszenia' : role === 'admin' ? 'pierwszy administrator' : '' });
    return { token: newSession(u, req), user: pub(u) };
  }

  if (path === '/login' && method === 'POST') {
    const b = await readBody(req);
    const login = cleanLogin(b.login);
    const u = db.users.find((x) => x.login === login);
    // limit na konto chroni przed zgadywaniem hasła z wielu adresów; z adresu, z którego właściciel już korzystał, ma własny limit –
    // obcy nie zablokuje mu logowania samymi złymi próbami
    if (limited(`login:${ip}`, 20, 900e3) || (limited(`login:${login}`, 10, 900e3) && !(u && knownIp(u.id, ip) && !limited(`login:${login}:${ip}`, 10, 900e3)))) fail(429, 'Za dużo nieudanych prób – odczekaj 15 minut.');
    const auth = needAuth(b.auth);
    let ok = false;
    if (u && u.kdf === 1) ok = await checkPw(u, auth);
    else if (u) {
      // konto sprzed szyfrowania: jednorazowo sprawdzamy hasło i zamieniamy je na klucz logowania
      if (typeof b.password !== 'string') throw Object.assign(new HttpError(401, 'Zły login lub hasło.'), { body: { legacy: true } });
      ok = await checkPw(u, b.password);
      if (ok) { Object.assign(u, await hashPw(auth), { kdf: 1 }); saveUsers(); }
    } else await hashPw('x');
    if (!ok) { logEvent('login_fail', { u, ip, info: u ? 'złe hasło' : 'nieznany login' }); fail(401, 'Zły login lub hasło.'); }
    if (u.blocked) { logEvent('login_fail', { u, ip, info: 'konto zablokowane' }); fail(403, 'Konto jest zablokowane – skontaktuj się z administratorem.'); }
    // weryfikacja dwuetapowa: po haśle jeszcze kod z aplikacji, kod zapasowy albo (zgubiony telefon) klucz odzyskiwania
    let how = '';
    if (u.totp) {
      const need = (msg, extra = {}) => { throw Object.assign(new HttpError(401, msg), { body: { need2fa: true, recovery: !!u.recovery?.wrapped, ...extra } }); };
      if (!b.recAuth && !b.otp && trustOk(u, b.trust)) how = 'trusted'; // zapamiętane urządzenie – hasło było dobre, kodu nie pytamy
      else if (b.recAuth) {
        if (limited(`otp:${u.id}`, 10, 900e3)) fail(429, 'Za dużo nieudanych prób – odczekaj 15 minut.');
        if (!(await checkRecovery(u, b.recAuth))) { logEvent('login_fail', { u, ip, info: 'zły klucz odzyskiwania (2FA)' }); need('Zły klucz odzyskiwania.', { bad: true }); }
        delete u.totp; saveUsers(); how = 'recovery';
        logEvent('2fa_off', { u, ip, info: 'kluczem odzyskiwania – zgubiony telefon' });
      } else {
        if (!b.otp) need('To konto ma weryfikację dwuetapową. Zaktualizuj aplikację albo zaloguj się w przeglądarce: floorsio.pl/app');
        if (limited(`otp:${u.id}`, 10, 900e3)) fail(429, 'Za dużo nieudanych prób – odczekaj 15 minut.');
        how = check2fa(u, b.otp);
        if (!how) { logEvent('login_fail', { u, ip, info: 'zły kod 2FA' }); need('Zły kod. Wpisz aktualny kod z aplikacji albo kod zapasowy.', { bad: true }); }
      }
      hits.delete(`otp:${u.id}`);
    }
    hits.delete(`login:${login}`); hits.delete(`login:${login}:${ip}`); markIp(u.id, ip);
    // „zapamiętaj to urządzenie na 30 dni”: tylko po prawdziwym kodzie (nie po kluczu odzyskiwania – wtedy 2FA i tak się wyłącza)
    const trust = b.remember === true && u.totp && (how === 'totp' || how === 'backup') ? newTrust(u, req) : undefined;
    logEvent('login', { u, ip, info: [how === 'totp' ? 'z kodem 2FA' : how === 'backup' ? `kodem zapasowym (zostało ${u.totp.backup.length})` : how === 'recovery' ? '2FA wyłączone kluczem odzyskiwania' : how === 'trusted' ? 'zapamiętane urządzenie (bez kodu 2FA)' : '', trust ? `urządzenie zapamiętane na ${TRUST_DAYS} dni` : ''].filter(Boolean).join(', ') });
    u.lastSeen = new Date().toISOString(); saveUsers(); markActive(u.id);
    // panel administratora prosi o krótszą sesję (1 dzień, albo 30 dni z „zapamiętaj mnie”)
    const days = Number.isInteger(b.days) && b.days >= 1 && b.days <= SESSION_DAYS ? b.days : SESSION_DAYS;
    return { token: newSession(u, req, days), user: pub(u), trust };
  }

  if (path === '/logout' && method === 'POST') { if (sessKey && db.sessions[sessKey]) { delete db.sessions[sessKey]; saveSessions(true); } return { ok: true }; }
  if (path === '/me' && method === 'GET') return { user: pub(needUser()), sessions: Object.values(db.sessions).filter((s) => s.uid === me.id && s.exp > Date.now()).length };
  // wyloguj wszystkie urządzenia (także to)
  if (path === '/logout-all' && method === 'POST') { needUser(); killSessions(me.id); logEvent('logout_all', { u: me, ip }); return { ok: true }; }

  // adres e-mail do potwierdzeń (opcjonalny)
  if (path === '/me/email' && method === 'POST') {
    needUser();
    if (limited(`mail:${me.id}`, 5, 3600e3)) fail(429, 'Za dużo prób – spróbuj za godzinę.');
    const b = await readBody(req);
    if (isPending(me) && !String(b.email || '').trim()) fail(400, 'Konto czeka na potwierdzenie – podaj adres e-mail.');
    // przy wymaganym e-mailu adres można zmienić, ale nie usunąć (konta założone wcześniej bez adresu działają dalej)
    if (me.email && !String(b.email || '').trim() && me.role !== 'admin' && db.settings.requireEmail && mailOn()) fail(400, 'Adres e-mail jest wymagany – możesz go zmienić, ale nie usunąć.');
    const has = setEmail(me, b.email);
    logEvent('email', { u: me, ip, info: has ? 'ustawiony' : 'usunięty' });
    if (b.lang) me.lang = mailLang(b.lang);
    if (has && !me.emailVerified && mailOn()) await sendVerify(me, { welcome: isPending(me) }).catch(() => fail(502, 'Nie udało się wysłać e-maila – sprawdź adres albo spróbuj później.'));
    return { user: pub(me), sent: has && !me.emailVerified && mailOn() };
  }

  // ----- weryfikacja dwuetapowa: tylko właściciel konta (hasło + kod); administrator nie ma tu nic do zrobienia -----
  if (path.startsWith('/me/2fa/') && method === 'POST') {
    needUser();
    if (limited(`2fa:${me.id}`, 15, 900e3)) fail(429, 'Za dużo prób – odczekaj 15 minut.');
    const b = await readBody(req);
    const needPw = async () => { if (me.kdf !== 1 || !(await checkPw(me, String(b.auth || '')))) fail(403, 'Hasło jest niepoprawne.'); };
    // 1. nowy sekret: aplikacja pokazuje go jako kod QR / link otpauth; działa dopiero po wpisaniu pierwszego kodu
    if (path === '/me/2fa/setup') {
      await needPw();
      if (me.totp) fail(400, 'Weryfikacja dwuetapowa jest już włączona.');
      const secret = b32enc(randomBytes(20));
      me.totpSetup = { secret, exp: Date.now() + 15 * 60e3 }; saveUsers();
      const label = encodeURIComponent(`Floorsio:${me.login}`);
      return { secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=Floorsio&algorithm=SHA1&digits=6&period=30` };
    }
    // 2. pierwszy kod z aplikacji potwierdza, że telefon ma sekret → 2FA włączone, kody zapasowe, inne urządzenia wylogowane
    if (path === '/me/2fa/enable') {
      if (me.totp) fail(400, 'Weryfikacja dwuetapowa jest już włączona.');
      const st = me.totpSetup;
      if (!st || st.exp < Date.now()) fail(400, 'Minął czas na dodanie konta do aplikacji – zacznij od nowa.');
      const step = totpMatch(st.secret, String(b.code || '').replace(/\s/g, ''));
      if (!step) fail(400, 'Zły kod. Sprawdź, czy zegar w telefonie jest ustawiony automatycznie, i wpisz aktualny kod.');
      const codes = newBackupCodes();
      me.totp = { secret: st.secret, since: new Date().toISOString(), last: step, backup: backupHashes(me, codes) };
      delete me.totpSetup; saveUsers();
      killSessions(me.id, sessKey);
      logEvent('2fa_on', { u: me, ip });
      return { user: pub(me), backup: codes };
    }
    if (!me.totp) fail(400, 'Weryfikacja dwuetapowa nie jest włączona.');
    // zapomnij zapamiętane urządzenia – odbiera wygodę, nie dostęp, więc bez hasła
    if (path === '/me/2fa/forget') {
      me.totp.trusted = []; saveUsers();
      logEvent('2fa_forget', { u: me, ip });
      return { user: pub(me) };
    }
    // wyłączenie i nowe kody zapasowe: hasło + aktualny kod (z aplikacji albo zapasowy)
    if (path === '/me/2fa/disable' || path === '/me/2fa/backup') {
      await needPw();
      if (!check2fa(me, b.code)) fail(403, 'Zły kod. Wpisz aktualny kod z aplikacji albo kod zapasowy.');
      if (path === '/me/2fa/disable') {
        delete me.totp; saveUsers();
        logEvent('2fa_off', { u: me, ip });
        return { user: pub(me) };
      }
      const codes = newBackupCodes();
      me.totp.backup = backupHashes(me, codes); saveUsers();
      logEvent('2fa_backup', { u: me, ip });
      return { user: pub(me), backup: codes };
    }
    fail(404, 'Nie ma takiej funkcji.');
  }

  if (path === '/password' && method === 'POST') {
    needUser();
    if (limited(`pw:${me.id}`, 10, 900e3)) fail(429, 'Za dużo prób – odczekaj 15 minut.');
    const b = await readBody(req);
    if (me.kdf !== 1 || !(await checkPw(me, String(b.oldAuth || '')))) fail(403, 'Obecne hasło jest niepoprawne.');
    Object.assign(me, await hashPw(needAuth(b.auth)), { kdf: 1 });
    // klucz odzyskiwania: telefon przesyła klucz danych zaszyfrowany na nowo; bez tego dotychczasowy przestaje działać
    if (me.recovery) { if (validWrapped(b.wrapped)) me.recovery.wrapped = cleanWrapped(b.wrapped); else delete me.recovery; }
    saveUsers();
    killSessions(me.id, sessKey);
    logEvent('password', { u: me, ip });
    return { ok: true, recovery: !!me.recovery };
  }

  // klucz odzyskiwania: serwer zna tylko skrót klucza i zaszyfrowany (w telefonie) klucz danych
  if (path === '/recovery' && method === 'POST') {
    needUser();
    if (limited(`rec:${me.id}`, 10, 900e3)) fail(429, 'Za dużo prób – odczekaj 15 minut.');
    const b = await readBody(req);
    if (me.kdf !== 1 || !(await checkPw(me, String(b.auth || '')))) fail(403, 'Hasło jest niepoprawne.');
    if (!AUTH_RE.test(String(b.recAuth || '')) || !validWrapped(b.wrapped)) fail(400, 'Błędne dane klucza odzyskiwania.');
    me.recovery = { ...(await hashPw(b.recAuth)), wrapped: cleanWrapped(b.wrapped), created: new Date().toISOString() };
    saveUsers(); logEvent('recovery_key', { u: me, ip });
    return { user: pub(me) };
  }
  // nie pamiętam hasła: login + klucz odzyskiwania → nowe hasło; dane odszyfrowuje telefon
  if (path === '/recover' && method === 'POST') {
    const b = await readBody(req);
    const login = cleanLogin(b.login);
    if (limited(`recover:${ip}`, 10, 3600e3) || limited(`recover:${login}`, 5, 3600e3)) fail(429, 'Za dużo prób – spróbuj za godzinę.');
    const recAuth = String(b.recAuth || '');
    const u = db.users.find((x) => x.login === login);
    let ok = false;
    if (u?.recovery?.wrapped && AUTH_RE.test(recAuth)) {
      const { hash } = await hashPw(recAuth, u.recovery.salt);
      const a = Buffer.from(hash, 'base64'), c = Buffer.from(u.recovery.hash, 'base64');
      ok = a.length === c.length && timingSafeEqual(a, c);
    } else await hashPw('x');
    if (!ok) { logEvent('recover_fail', { u, ip, info: u ? 'zły klucz' : 'nieznany login' }); fail(401, 'Zły login lub klucz odzyskiwania.'); }
    if (u.blocked) fail(403, 'Konto jest zablokowane – skontaktuj się z administratorem.');
    if (!validWrapped(b.wrapped)) fail(400, 'Błędne dane klucza odzyskiwania.');
    const old = u.recovery.wrapped;
    Object.assign(u, await hashPw(needAuth(b.auth)), { kdf: 1 });
    u.recovery.wrapped = cleanWrapped(b.wrapped);
    killSessions(u.id);
    u.lastSeen = new Date().toISOString(); saveUsers(); markActive(u.id);
    hits.delete(`recover:${login}`);
    logEvent('recover', { u, ip });
    return { token: newSession(u, req), user: pub(u), oldWrapped: old };
  }

  // usunięcie własnego konta (wymóg Google Play): konto, zaszyfrowane dane, sesje – od razu
  if (path === '/me/delete' && method === 'POST') {
    needUser();
    if (limited(`del:${me.id}`, 10, 900e3)) fail(429, 'Za dużo prób – odczekaj 15 minut.');
    const b = await readBody(req);
    if (me.kdf !== 1 || !(await checkPw(me, String(b.auth || '')))) fail(403, 'Hasło jest niepoprawne.');
    if (me.role === 'admin' && !db.users.some((x) => x.id !== me.id && x.role === 'admin' && !x.blocked)) fail(400, 'Jesteś jedynym administratorem serwera – najpierw nadaj komuś uprawnienia administratora.');
    db.users = db.users.filter((x) => x !== me); saveUsers(); killSessions(me.id);
    try { unlinkSync(fpath(stateFile(me.id))); } catch { /* brak danych */ }
    removeProfile(me.id);
    for (const a of Object.values(db.activity)) { const i = a.indexOf(me.id); if (i >= 0) a.splice(i, 1); }
    saveActivity();
    logEvent('self_delete', { u: me, ip });
    return { ok: true };
  }

  // wizytówka montażysty – publiczna strona floorsio.pl/m/nazwa/ (tylko to, co monter sam opublikował)
  if (path === '/me/profile') {
    needUser();
    if (method === 'GET') return { profile: profOwnView(me.id) };
    if (method === 'DELETE') { if (removeProfile(me.id)) logEvent('profile_delete', { u: me, ip }); return { ok: true }; }
    if (method === 'PUT') {
      if (isPending(me)) fail(403, 'Potwierdź adres e-mail, zanim opublikujesz wizytówkę.');
      if (limited(`prof:${me.id}`, 30, 3600e3)) fail(429, 'Za dużo zmian – spróbuj za godzinę.');
      const { old, p } = await saveProfileReq(me, await readBody(req, 8 * 1024 * 1024));
      logEvent(old ? 'profile_edit' : 'profile_new', { u: me, ip, info: `/m/${p.slug}/ · zdjęć: ${p.photos.length}` });
      return { profile: profOwnView(me.id) };
    }
  }

  if (path === '/state') {
    needUser();
    // konto bez potwierdzonego e-maila jeszcze nie działa – ani zapis, ani odczyt zleceń
    if (isPending(me)) throw Object.assign(new HttpError(403, `Potwierdź adres e-mail – link wysłaliśmy na ${me.email}. Konto zacznie działać po kliknięciu linku.`), { body: { verify: true } });
    if (method === 'GET') return getState(me.id);
    if (method === 'PUT') return saveStateReq(me, await readBody(req, MAX_BODY));
  }


  // ----- administrator -----
  if (path.startsWith('/admin/')) {
    needAdmin();
    const q = new URL(req.url, 'http://x').searchParams;
    if (path === '/admin/overview' && method === 'GET') return overview();
    // wizytówki: lista, ukrycie / pokazanie, usunięcie (np. po zgłoszeniu nadużycia)
    if (path === '/admin/profiles' && method === 'GET') {
      return { items: Object.entries(db.profiles).map(([uid, p]) => ({ uid, login: db.users.find((x) => x.id === uid)?.login || '?', ...p }))
        .sort((a, b) => (a.updated < b.updated ? 1 : -1)) };
    }
    const pm = path.match(/^\/admin\/profiles\/([A-Za-z0-9_-]+)$/);
    if (pm) {
      const p = db.profiles[pm[1]];
      if (!p) fail(404, 'Nie ma takiej wizytówki.');
      const owner = db.users.find((x) => x.id === pm[1]) || { id: pm[1], login: '?' };
      if (method === 'PATCH') {
        const b = await readBody(req);
        if (typeof b.hidden === 'boolean') { if (b.hidden) p.hidden = true; else delete p.hidden; saveProfiles(); logEvent(b.hidden ? 'profile_hide' : 'profile_show', { u: owner, by: me, ip, info: `/m/${p.slug}/` }); }
        return { ok: true };
      }
      if (method === 'DELETE') { removeProfile(pm[1]); logEvent('profile_remove', { u: owner, by: me, ip, info: `/m/${p.slug}/` }); return { ok: true }; }
    }
    // odwiedziny strony: dzień po dniu + źródła, kraje, podstrony, urządzenia i kliknięcia (pobranie APK, Google Play, aplikacja)
    if (path === '/admin/visits' && method === 'GET') {
      const n = [7, 30, 90, 365].includes(+q.get('days')) ? +q.get('days') : 30;
      const sum = { pages: {}, src: {}, cc: {}, dev: {}, ev: {} }; const days = []; let pv = 0, uv = 0;
      for (let i = n - 1; i >= 0; i--) {
        const k = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10), d = visits[k];
        days.push({ d: k, pv: d?.pv || 0, uv: d?.uv || 0 });
        if (!d) continue;
        pv += d.pv; uv += d.uv;
        for (const f of Object.keys(sum)) for (const [key, v] of Object.entries(d[f] || {})) sum[f][key] = (sum[f][key] || 0) + v;
      }
      const top = (o, m = 12) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, m);
      const today = visits[new Date().toISOString().slice(0, 10)];
      return { days: n, series: days, pv, uv, today: { pv: today?.pv || 0, uv: today?.uv || 0 }, pages: top(sum.pages), src: top(sum.src), cc: top(sum.cc), dev: top(sum.dev), ev: sum.ev, since: Object.keys(visits).sort()[0] || null };
    }
    if (path === '/admin/metrics' && method === 'GET') return metrics(q.get('range'));
    if (path === '/admin/settings') {
      if (method === 'PUT') {
        const b = await readBody(req);
        const ch = [];
        const regMax = b.regDayMax === undefined ? undefined : Number(b.regDayMax);
        if (regMax !== undefined && (!Number.isInteger(regMax) || regMax < 0 || regMax > 10000)) fail(400, 'Limit kont na dobę: liczba od 0 do 10000 (0 = bez limitu).');
        if (regMax !== undefined && regMax !== regDayMax()) { db.settings.regDayMax = regMax; ch.push(regMax ? `limit nowych kont: ${regMax} na dobę` : 'limit nowych kont wyłączony'); }
        if (typeof b.registrationOpen === 'boolean' && b.registrationOpen !== !!db.settings.registrationOpen) { db.settings.registrationOpen = b.registrationOpen; ch.push(`rejestracja ${b.registrationOpen ? 'otwarta' : 'zamknięta'}`); }
        if (typeof b.requireEmail === 'boolean' && b.requireEmail !== !!db.settings.requireEmail) { db.settings.requireEmail = b.requireEmail; ch.push(`potwierdzanie e-mailem ${b.requireEmail ? 'włączone' : 'wyłączone'}`); }
        if (typeof b.mailEnabled === 'boolean' && b.mailEnabled !== !!db.settings.mailEnabled) { db.settings.mailEnabled = b.mailEnabled; ch.push(`e-maile ${b.mailEnabled ? 'włączone' : 'wyłączone'}`); }
        if (typeof b.donateUrl === 'string') {
          const d = b.donateUrl.trim();
          if (d && (!/^https:\/\/[^\s<>"']{4,300}$/.test(d) || d.length > 300)) fail(400, 'Link musi zaczynać się od https://');
          if (d !== (db.settings.donateUrl || '')) ch.push(d ? `link wsparcia: ${d}` : 'link wsparcia usunięty');
          db.settings.donateUrl = d;
        }
        saveSettings();
        if (ch.length) logEvent('settings', { by: me, ip, info: ch.join(', ') });
      }
      return { ...db.settings, regDayMax: regDayMax() };
    }
    // poczta: rekordy DNS, ostatnie wysyłki, wiadomość testowa (wysyłka zawsze z naszego serwera)
    if (path === '/admin/mail' && method === 'GET') return { from: mailFrom(), domain: MAIL_DOMAIN, enabled: mailOn(), dns: mailDns(), log: mailLog.slice().reverse(), relay: relayPub() };
    // pośrednik SMTP (Brevo): klucz tylko zapisujemy, nigdy nie odsyłamy; puste pole klucza = zostaje poprzedni
    if (path === '/admin/mail/relay' && method === 'PUT') {
      const b = await readBody(req);
      const host = String(b.host ?? relay?.host ?? '').trim().toLowerCase();
      const port = Number(b.port ?? relay?.port ?? 587);
      const user = String(b.user ?? relay?.user ?? '').trim();
      const pass = typeof b.pass === 'string' && b.pass.trim() ? b.pass.trim() : relay?.pass || '';
      const on = typeof b.on === 'boolean' ? b.on : !!relay?.on;
      if (!HOST_RE.test(host) || host.length > 120) fail(400, 'Podaj adres serwera SMTP, np. smtp-relay.brevo.com');
      if (!RELAY_PORTS.includes(port) && !(MX_TEST && Number.isInteger(port))) fail(400, `Port: ${RELAY_PORTS.join(', ')}.`); // w testach dowolny port udawanego serwera
      if (!user || user.length > 200 || /[\s\0]/.test(user)) fail(400, 'Podaj login SMTP z panelu pośrednika.');
      if (pass.length > 300 || /[\r\n\0]/.test(pass)) fail(400, 'Niepoprawny klucz SMTP.');
      if (on && !pass) fail(400, 'Wpisz klucz SMTP, zanim włączysz pośrednika.');
      const was = relayOn();
      relay = { host, port, user, pass, on };
      saveRelay();
      logEvent('mail_relay', { by: me, ip, info: `${host}:${port} ${relayOn() ? 'włączony' : 'wyłączony'}${was !== relayOn() ? '' : ' (zmiana danych)'}` });
      return relayPub();
    }
    if (path === '/admin/mail/relay' && method === 'DELETE') {
      relay = null; saveRelay();
      logEvent('mail_relay', { by: me, ip, info: 'pośrednik usunięty – wysyłka wprost z serwera' });
      return { ok: true };
    }
    if (path === '/admin/mail/test' && method === 'POST') {
      if (limited(`mailtest:${me.id}`, 20, 3600e3)) fail(429, 'Za dużo testów – spróbuj za godzinę.');
      const b = await readBody(req);
      const to = String(b.to || me.email || '').trim();
      if (!EMAIL_RE.test(to)) fail(400, 'Podaj poprawny adres e-mail do testu.');
      let r;
      try { r = await sendMail(to, 'Floorsio – test poczty', `Test wysyłki z ${mailFrom()}. Jeśli to czytasz, poczta działa.`, mailLayout({ title: 'Poczta działa', pre: 'Test wysyłki z serwera Floorsio', body: `<p style="margin:0 0 24px">Ta wiadomość przyszła z <b>${esc(mailFrom())}</b> – prosto z Twojego serwera. Jeśli ją czytasz, wysyłka działa.</p>`, foot: `Floorsio · ${esc(SITE_URL)}` }), 'test'); }
      catch (e) { fail(502, `Nie udało się wysłać: ${String(e.message).slice(0, 300)}`); }
      return { ok: true, via: r.host, resp: r.resp };
    }
    // ----- skrzynka (mini-klient poczty), zgłoszenia, licznik do dzwonka w aplikacji -----
    const mb = async (fn) => { try { return await imap.use(fn); } catch (e) { if (e instanceof HttpError) throw e; fail(502, String(e.message).slice(0, 300)); } };
    const folderQ = (v) => { const s = String(v || 'INBOX'); if (/[\r\n\0]/.test(s) || s.length > 300) fail(400, 'Niepoprawny folder.'); return s; };
    const uidQ = (v) => { const n = +v; if (!Number.isInteger(n) || n < 1) fail(400, 'Niepoprawny numer wiadomości.'); return n; };
    if (path === '/admin/notify' && method === 'GET') return { feedback: db.feedback.filter((x) => x.status === 'new').length, errors: db.errors.filter((x) => x.status === 'new').length, mail: await inboxUnseen(q.get('fresh') === '1'), mailbox: !!mbox };
    if (path === '/admin/inbox' && method === 'GET') {
      const local = localMailOn() ? { email: LOCAL_BOX(), host: MAIL_DOMAIN, imapPort: 993, smtpPort: 465, ...(await mxStatus()), dns: mailDns().filter((d) => d.type !== 'TXT' || d.value.startsWith('v=spf1')) } : null;
      return { config: mboxPub(), contact: CONTACT(), local };
    }
    // skrzynka na tym serwerze: panel ustawia hasło w pliku Dovecota (SHA512-CRYPT) i od razu się nią łączy
    if (path === '/admin/inbox/local' && method === 'PUT') {
      if (!localMailOn()) fail(400, 'Na serwerze nie ma jeszcze serwera poczty (deploy/poczta-serwer.sh).');
      const b = await readBody(req);
      const email = LOCAL_BOX();
      let pass = typeof b.pass === 'string' ? b.pass : '';
      const keep = !pass && mbox?.local && mbox.user === email;
      if (keep) pass = mbox.pass;
      if (pass.length < 12) fail(400, 'Hasło skrzynki: co najmniej 12 znaków.');
      if (pass.length > 200 || /[\x00-\x1f\x7f]/.test(pass)) fail(400, 'Niepoprawne hasło.');
      if (!keep) {
        const lines = readFileSync(LOCAL_MAIL_USERS, 'utf8').split('\n').filter((l) => l.trim() && !l.toLowerCase().startsWith(`${email}:`));
        lines.push(`${email}:{SHA512-CRYPT}${sha512crypt(pass)}::::::`);
        writeMailUsers(`${lines.join('\n')}\n`);
      }
      const [host, port] = LOCAL_IMAP.split(':');
      const next = { email, name: String(b.name ?? mbox?.name ?? 'Floorsio').trim().slice(0, 80), imapHost: host, imapPort: +port || 993, user: email, pass,
        signature: String(b.signature ?? mbox?.signature ?? '').slice(0, 1000), local: true };
      const test = new Imap({ host: next.imapHost, port: next.imapPort, user: email, pass });
      try { await test.open(); } catch (e) { fail(502, `Hasło zapisane, ale serwer poczty nie przyjął logowania: ${String(e.message).replace(/^Poczta: /, '').slice(0, 200)}`); } finally { test.logout(); }
      mbox = next; saveMbox(); imap.reset(); unseenCache = { t: 0, n: null };
      logEvent('mailbox', { by: me, ip, info: `${email} na tym serwerze${keep ? '' : ' – nowe hasło'}` });
      return { config: mboxPub() };
    }
    if (path === '/admin/inbox/config' && method === 'PUT') {
      const b = await readBody(req);
      const host = (v, d) => { const x = String(v || d).trim().toLowerCase(); if (!HOST_RE.test(x) || x.length > 200) fail(400, 'Niepoprawny adres serwera poczty.'); return x; };
      const port = (v, d) => { const x = +(v || d); if (!Number.isInteger(x) || x < 1 || x > 65535) fail(400, 'Niepoprawny port.'); return x; };
      const email = String(b.email || '').trim().toLowerCase();
      if (!EMAIL_RE.test(email)) fail(400, 'Podaj adres skrzynki, np. contact@floorsio.pl');
      if (email.split('@')[1] !== MAIL_DOMAIN) fail(400, `Skrzynka musi być w domenie ${MAIL_DOMAIN} – poczta wychodzi z naszego serwera i tylko dla tej domeny ma SPF i DKIM.`);
      const user = String(b.user || email).trim().slice(0, 200);
      const next = { email, name: String(b.name ?? 'Floorsio').trim().slice(0, 80), imapHost: host(b.imapHost, 'ssl0.ovh.net'), imapPort: port(b.imapPort, 993),
        user,
        pass: typeof b.pass === 'string' && b.pass ? b.pass : mbox && mbox.user === user ? mbox.pass : '', signature: String(b.signature || '').slice(0, 1000) };
      if (!next.pass) fail(400, 'Podaj hasło skrzynki.');
      if (next.pass.length > 300) fail(400, 'Za długie hasło.');
      const test = new Imap({ host: next.imapHost, port: next.imapPort, user: next.user, pass: next.pass });
      try { await test.open(); } catch (e) { fail(400, `Nie udało się połączyć ze skrzynką: ${String(e.message).replace(/^Poczta: /, '').slice(0, 200)}`); } finally { test.logout(); }
      mbox = next; saveMbox(); imap.reset(); unseenCache = { t: 0, n: null };
      logEvent('mailbox', { by: me, ip, info: `${next.email} (${next.imapHost})` });
      return { config: mboxPub() };
    }
    if (path === '/admin/inbox/config' && method === 'DELETE') {
      if (mbox) logEvent('mailbox', { by: me, ip, info: `odłączono ${mbox.email}` });
      mbox = null; saveMbox(); imap.reset(); unseenCache = { t: 0, n: null };
      return { config: null };
    }
    if (path === '/admin/inbox/folders' && method === 'GET') {
      return { folders: await mb(async (c) => { const list = await folderList(c); const out = []; for (const f of list) out.push({ path: f.path, name: f.name, role: f.role, ...(await c.status(f.path).catch(() => ({ total: 0, unseen: 0 }))) }); return out; }) };
    }
    if (path === '/admin/inbox/list' && method === 'GET') {
      const folder = folderQ(q.get('folder')), page = Math.max(1, Math.floor(+q.get('page') || 1)), query = String(q.get('q') || '').trim().slice(0, 100);
      return mb(async (c) => {
        await c.select(folder);
        const uids = await c.search(query);
        const per = 40, pages = Math.max(1, Math.ceil(uids.length / per)), slice = uids.slice((page - 1) * per, page * per);
        const rows = new Map((await c.fetch(slice, '(UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE CONTENT-TYPE)])')).map((r) => [+r.UID, r]));
        const messages = slice.filter((u) => rows.has(u)).map((u) => {
          const r = rows.get(u), hs = headerSummary(rawOf(r.BODY)), flags = (r.FLAGS || []).map(String), idate = Date.parse(String(r.INTERNALDATE || '').replace(/^(\d+)-(\w+)-(\d+)/, '$1 $2 $3'));
          return { uid: u, ...hs, date: hs.date || (Number.isFinite(idate) ? new Date(idate).toISOString() : null), size: +r['RFC822.SIZE'] || 0,
            seen: flags.includes('\\Seen'), flagged: flags.includes('\\Flagged'), answered: flags.includes('\\Answered') };
        });
        return { folder, total: uids.length, page, pages, messages };
      });
    }
    if ((path === '/admin/inbox/msg' || path === '/admin/inbox/att') && method === 'GET') {
      const folder = folderQ(q.get('folder')), uid = uidQ(q.get('uid'));
      return mb(async (c) => {
        await c.select(folder);
        const [s] = await c.fetch([uid], '(UID RFC822.SIZE FLAGS)');
        if (!s) fail(404, 'Nie ma już tej wiadomości (może została przeniesiona).');
        if (+s['RFC822.SIZE'] > 40 * 1048576) fail(413, 'Wiadomość jest za duża do otwarcia w panelu – otwórz ją w poczcie dostawcy.');
        const [r] = await c.fetch([uid], '(UID BODY.PEEK[])');
        const m = parseMessage(rawOf(r?.BODY));
        if (path === '/admin/inbox/att') {
          const a = m.atts.find((x) => x.id === +q.get('id'));
          if (!a) fail(404, 'Nie ma takiego załącznika.');
          return { name: a.name, type: a.type, data: a.data.toString('base64') };
        }
        const flags = (s.FLAGS || []).map(String);
        if (!flags.includes('\\Seen')) { await c.store(uid, '+', '\\Seen'); unseenCache.t = 0; }
        const { atts, ...rest } = m;
        return { uid, folder, ...rest, atts: atts.filter((a) => !a.embedded).map(({ id, name, type, size }) => ({ id, name, type, size })),
          flagged: flags.includes('\\Flagged'), answered: flags.includes('\\Answered') };
      });
    }
    if (path === '/admin/inbox/flag' && method === 'POST') {
      const b = await readBody(req); const folder = folderQ(b.folder), uid = uidQ(b.uid);
      return mb(async (c) => {
        await c.select(folder);
        if (typeof b.seen === 'boolean') await c.store(uid, b.seen ? '+' : '-', '\\Seen');
        if (typeof b.flagged === 'boolean') await c.store(uid, b.flagged ? '+' : '-', '\\Flagged');
        unseenCache.t = 0;
        return { ok: true };
      });
    }
    if (path === '/admin/inbox/move' && method === 'POST') {
      const b = await readBody(req); const folder = folderQ(b.folder), uid = uidQ(b.uid);
      if (!['trash', 'junk', 'inbox', 'archive', 'delete'].includes(b.to)) fail(400, 'Niepoprawny cel.');
      return mb(async (c) => {
        const dest = b.to === 'delete' ? null : await folderByRole(c, b.to, { trash: 'Trash', archive: 'Archive' }[b.to] || '');
        if (b.to !== 'delete' && !dest) fail(400, b.to === 'junk' ? 'Ta skrzynka nie ma folderu Spam.' : 'Nie znaleziono folderu.');
        await c.select(folder);
        if (b.to === 'delete' || dest === folder) await c.expunge(uid); else await c.move(uid, dest);
        unseenCache.t = 0;
        return { ok: true, deleted: b.to === 'delete' || dest === folder };
      });
    }
    if (path === '/admin/inbox/send' && method === 'POST') {
      if (!mbox) fail(400, 'Najpierw ustaw skrzynkę.');
      if (limited(`mbsend:${me.id}`, 120, 3600e3)) fail(429, 'Za dużo wysyłek – spróbuj za godzinę.');
      const b = await readBody(req, MAX_BODY);
      const addrs = (v) => parseAddrs(String(Array.isArray(v) ? v.join(',') : v || '').replace(/;/g, ',')).map((a) => { if (!EMAIL_RE.test(a.email)) fail(400, `Niepoprawny adres: ${a.email.slice(0, 80)}`); return a; });
      const raw0 = String(Array.isArray(b.to) ? b.to.join(',') : b.to || '') + String(b.cc || '') + String(b.bcc || '');
      const to = addrs(b.to), cc = addrs(b.cc), bcc = addrs(b.bcc);
      if (!to.length && !cc.length && !bcc.length) fail(400, raw0.trim() ? 'Niepoprawny adres adresata.' : 'Podaj adresata.');
      if (to.length + cc.length + bcc.length > 50) fail(400, 'Najwyżej 50 adresatów.');
      const subject = String(b.subject || '').slice(0, 300), text = String(b.text || '').slice(0, 200000);
      const atts = []; let total = 0;
      for (const a of (Array.isArray(b.attachments) ? b.attachments : []).slice(0, 20)) {
        const data = Buffer.from(String(a.data || ''), 'base64'); total += data.length;
        atts.push({ name: String(a.name || 'plik'), type: String(a.type || ''), data });
      }
      return mb(async (c) => {
        let inReplyTo = '', references = '';
        const src = b.reply || b.forward;
        if (src) {
          await c.select(folderQ(src.folder));
          const [r] = await c.fetch([uidQ(src.uid)], '(UID BODY.PEEK[])');
          if (r) {
            const m = parseMessage(rawOf(r.BODY));
            if (b.reply && m.messageId) { inReplyTo = m.messageId; references = `${m.references} ${m.messageId}`.trim().split(/\s+/).slice(-20).join(' '); }
            if (b.forward) for (const id of Array.isArray(b.forward.atts) ? b.forward.atts : []) { const a = m.atts.find((x) => x.id === +id); if (a) { atts.push(a); total += a.size; } }
          }
        }
        if (total > 20 * 1048576) fail(413, 'Załączniki razem mogą mieć najwyżej 20 MB.');
        const clean = stripInternal(text); // klient nie może dostać danych technicznych zgłoszenia ani linku do panelu
        const msg = buildMessage({ from: { name: mbox.name, email: mbox.email }, to, cc, subject, text: clean, html: replyMail(clean, { site: SITE_URL, contact: mbox.email }), inReplyTo, references, attachments: atts, domain: MAIL_DOMAIN });
        const raw = dkimWrap(msg.headers, msg.body);
        const rcpt = [...to, ...cc, ...bcc].map((a) => a.email);
        // wysyłka z naszego serwera prosto do serwerów odbiorców; skrzynka w OVH służy tylko do odbioru i kopii w Wysłanych
        const failed = await sendToAll(rcpt, raw, mbox.email);
        if (failed.length === new Set(rcpt.map((a) => a.split('@')[1].toLowerCase())).size) fail(502, `Nie wysłano: ${failed[0].error}`);
        let saved = true;
        try { const sent = await folderByRole(c, 'sent', 'Sent'); await c.append(sent, (bcc.length ? `Bcc: ${bcc.map(fmtAddr).join(', ')}\r\n` : '') + raw, '\\Seen'); } catch { saved = false; }
        if (b.reply) try { await c.select(folderQ(b.reply.folder)); await c.store(uidQ(b.reply.uid), '+', '\\Answered'); } catch { /* oryginał mógł zniknąć */ }
        logEvent('mail_send', { by: me, ip, info: `${rcpt.length === 1 ? `do *@${rcpt[0].split('@')[1]}` : `do ${rcpt.length} adresatów`}${b.reply ? ' (odpowiedź)' : b.forward ? ' (przekazanie)' : ''}` });
        return { ok: true, saved, failed: failed.map((f) => `*@${f.dom}: ${f.error}`) };
      });
    }
    if (path === '/admin/feedback' && method === 'GET') return { items: db.feedback.slice().reverse() };
    if (path === '/admin/errors' && method === 'GET' && purgeErrors()) saveErrors();
    if (path === '/admin/errors' && method === 'GET') return { items: db.errors.slice().sort((a, b) => (a.last < b.last ? 1 : -1)) };
    const em = path.match(/^\/admin\/errors\/([a-f0-9]{12})$/);
    if (em) {
      const g = db.errors.find((x) => x.key === em[1]); if (!g) fail(404, 'Nie ma takiego błędu.');
      if (method === 'PATCH') { const b = await readBody(req); if (b.status === 'done') { g.status = 'done'; g.doneVers = [...g.vers]; } else if (b.status === 'new') g.status = 'new'; saveErrors(); return { ok: true }; }
      if (method === 'DELETE') { db.errors = db.errors.filter((x) => x !== g); saveErrors(); return { ok: true }; }
    }
    if (path === '/admin/errors' && method === 'DELETE') { db.errors = db.errors.filter((x) => x.status === 'new'); saveErrors(); return { ok: true }; }
    const fm = path.match(/^\/admin\/feedback\/([A-Za-z0-9_-]{4,20})$/);
    if (fm) {
      const fb = db.feedback.find((x) => x.id === fm[1]); if (!fb) fail(404, 'Nie ma takiego zgłoszenia.');
      if (method === 'PATCH') { const b = await readBody(req); if (b.status === 'new' || b.status === 'done') fb.status = b.status; saveFeedback(); return { item: fb }; }
      if (method === 'DELETE') { db.feedback = db.feedback.filter((x) => x !== fb); saveFeedback(); return { ok: true }; }
    }
    if (path === '/admin/stats' && method === 'GET') return adminStats();
    if (path === '/admin/events' && method === 'GET') {
      const type = q.get('type') || '', who = (q.get('q') || '').trim().toLowerCase(), before = q.get('before') || '';
      const limit = Math.min(Math.max(+q.get('limit') || 200, 1), 1000);
      const out = [];
      for (let i = db.events.length - 1; i >= 0 && out.length < limit; i--) {
        const e = db.events[i];
        if (before && e.t >= before) continue;
        if (type && !(type === 'security' ? SECURITY_EVENTS.has(e.type) : type === 'admin' ? !!e.by || ADMIN_EVENTS.has(e.type) : e.type === type)) continue;
        if (who && !`${e.login || ''} ${e.by || ''} ${e.info} ${e.ip || ''}`.toLowerCase().includes(who)) continue;
        out.push(e);
      }
      return { events: out, total: db.events.length };
    }
    if (path === '/admin/invites' && method === 'GET') {
      const now = Date.now();
      for (const [k, v] of Object.entries(db.invites)) if (v.exp < now) delete db.invites[k];
      const byLogin = (id) => db.users.find((u) => u.id === id)?.login || '';
      return { invites: Object.values(db.invites).map(({ id, name, role, created, exp, by }) => ({ id, name, role, created, exp: new Date(exp).toISOString(), by: byLogin(by) })) };
    }
    if (path === '/admin/invites' && method === 'POST') {
      const b = await readBody(req);
      const token = randomBytes(18).toString('base64url');
      const days = Math.min(Math.max(+b.days || INVITE_DAYS, 1), 30);
      const inv = { id: randomBytes(6).toString('base64url'), name: String(b.name || '').trim().slice(0, 80), role: b.role === 'admin' ? 'admin' : 'user', created: new Date().toISOString(), exp: Date.now() + days * 864e5, by: me.id };
      db.invites[sha(token)] = inv; saveInvites();
      logEvent('invite', { by: me, ip, info: `${inv.name || 'bez nazwy'} (${inv.role === 'admin' ? 'administrator' : 'użytkownik'}, ${days} dni)` });
      return { token, id: inv.id, exp: new Date(inv.exp).toISOString() };
    }
    const im = path.match(/^\/admin\/invites\/([A-Za-z0-9_-]+)$/);
    if (im && method === 'DELETE') {
      for (const [k, v] of Object.entries(db.invites)) if (v.id === im[1]) { delete db.invites[k]; logEvent('invite_revoke', { by: me, ip, info: v.name || 'bez nazwy' }); }
      saveInvites(); return { ok: true };
    }
    if (path === '/admin/users' && method === 'GET') {
      const now = Date.now();
      return { users: db.users.map((u) => ({ ...pub(u), ...stats(u), sessions: Object.values(db.sessions).filter((s) => s.uid === u.id && s.exp > now).length, self: u.id === me.id })) };
    }
    if (path === '/admin/users' && method === 'POST') {
      const b = await readBody(req); const login = cleanLogin(b.login);
      validNew(login, b.auth);
      if (b.email && !EMAIL_RE.test(String(b.email).trim())) fail(400, 'Niepoprawny adres e-mail.');
      const u = await createUser({ login, auth: b.auth, name: b.name, role: b.role });
      if (b.email) setEmail(u, b.email);
      logEvent('user_create', { u, by: me, ip, info: u.role === 'admin' ? 'administrator' : '' });
      return { user: pub(u) };
    }
    const m = path.match(/^\/admin\/users\/([A-Za-z0-9_-]+)(\/[a-z]+)?(?:\/([A-Za-z0-9_-]{16}))?$/);
    if (m) {
      const u = db.users.find((x) => x.id === m[1]); if (!u) fail(404, 'Nie ma takiego użytkownika.');
      const sub = m[2] || '';
      const otherAdmins = () => db.users.some((x) => x.id !== u.id && x.role === 'admin' && !x.blocked);
      if (sub === '' && method === 'GET' && !m[3]) {
        const now = Date.now();
        const sessions = Object.entries(db.sessions).filter(([, s]) => s.uid === u.id && s.exp > now)
          .map(([k, s]) => ({ id: k.slice(0, 16), created: new Date(s.created).toISOString(), seen: new Date(s.seen || s.created).toISOString(), exp: new Date(s.exp).toISOString(), ua: s.ua || '', current: k === sessKey }))
          .sort((a, b) => (a.seen < b.seen ? 1 : -1));
        const days = []; for (let i = 29; i >= 0; i--) { const d = new Date(now - i * 864e5).toISOString().slice(0, 10); days.push({ d, on: (db.activity[d] || []).includes(u.id) }); }
        const events = db.events.filter((e) => e.uid === u.id).slice(-60).reverse();
        return { user: { ...pub(u), ...stats(u), recoveryCreated: u.recovery?.created || null, self: u.id === me.id, months: u.stats?.months || {} }, sessions, days, events };
      }
      if (sub === '' && method === 'PATCH') {
        const b = await readBody(req);
        const ch = [];
        if (typeof b.name === 'string' && b.name.trim().slice(0, 80) !== (u.name || '')) { u.name = b.name.trim().slice(0, 80); ch.push(`nazwa: ${u.name || '–'}`); }
        if ((b.role === 'admin' || b.role === 'user') && b.role !== u.role) {
          if (b.role === 'user' && !otherAdmins()) fail(400, 'Musi zostać przynajmniej jeden administrator.');
          u.role = b.role; ch.push(b.role === 'admin' ? 'nadano uprawnienia administratora' : 'odebrano uprawnienia administratora');
        }
        if (typeof b.blocked === 'boolean' && b.blocked !== !!u.blocked) {
          if (b.blocked && u.id === me.id) fail(400, 'Nie możesz zablokować samego siebie.');
          if (b.blocked && u.role === 'admin' && !otherAdmins()) fail(400, 'Musi zostać przynajmniej jeden administrator.');
          u.blocked = b.blocked; if (b.blocked) killSessions(u.id);
          ch.push(b.blocked ? 'zablokowano' : 'odblokowano');
        }
        if (typeof b.email === 'string' && b.email.trim().toLowerCase() !== (u.email || '')) { const has = setEmail(u, b.email); ch.push(has ? 'zmieniono e-mail' : 'usunięto e-mail'); }
        if (b.emailVerified === true && u.email && !u.emailVerified) { u.emailVerified = true; delete u.pending; delete u.emailTok; delete u.emailTokExp; ch.push('e-mail potwierdzony ręcznie'); }
        saveUsers();
        if (ch.length) logEvent(b.blocked === true ? 'block' : b.blocked === false ? 'unblock' : 'user_edit', { u, by: me, ip, info: ch.join(', ') });
        return { user: pub(u) };
      }
      if (sub === '' && method === 'DELETE') {
        if (u.id === me.id) fail(400, 'Nie możesz usunąć własnego konta.');
        if (u.role === 'admin' && !otherAdmins()) fail(400, 'Musi zostać przynajmniej jeden administrator.');
        db.users = db.users.filter((x) => x !== u); saveUsers(); killSessions(u.id);
        try { unlinkSync(fpath(stateFile(u.id))); } catch { /* brak danych */ }
        removeProfile(u.id);
        for (const a of Object.values(db.activity)) { const i = a.indexOf(u.id); if (i >= 0) a.splice(i, 1); }
        saveActivity();
        logEvent('user_delete', { u, by: me, ip });
        return { ok: true };
      }
      if (sub === '/password' && method === 'POST') {
        const b = await readBody(req);
        Object.assign(u, await hashPw(needAuth(b.auth)), { kdf: 1 }); delete u.recovery; // stary klucz odzyskiwania nie pasuje do nowego hasła
        saveUsers(); killSessions(u.id, u.id === me.id ? sessKey : null);
        // dane na serwerze są zaszyfrowane starym hasłem – nikt ich już nie odczyta; telefon wyśle je ponownie po zalogowaniu
        if (getState(u.id).data) putState(u.id, null);
        logEvent('password_reset', { u, by: me, ip });
        return { ok: true };
      }
      if (sub === '/verify' && method === 'POST') {
        if (!u.email) fail(400, 'To konto nie ma adresu e-mail.');
        if (u.emailVerified) fail(400, 'Adres jest już potwierdzony.');
        if (!mailOn()) fail(400, 'Wysyłanie e-maili jest wyłączone (Ustawienia).');
        try { await sendVerify(u); } catch (e) { fail(502, `Nie udało się wysłać: ${String(e.message).slice(0, 300)}`); }
        logEvent('verify_resend', { u, by: me, ip });
        return { ok: true };
      }
      if (sub === '/sessions' && method === 'DELETE') {
        let n = 0;
        for (const [k, s] of Object.entries(db.sessions)) {
          if (s.uid !== u.id || k === sessKey) continue;
          if (m[3] && !k.startsWith(m[3])) continue;
          delete db.sessions[k]; n++;
        }
        saveSessions(true);
        logEvent('sessions_kill', { u, by: me, ip, info: m[3] ? 'jedno urządzenie' : `wszystkie urządzenia (${n})` });
        return { ok: true, n };
      }
    }
  }
  fail(404, 'Nieznany adres API.');
}
/** Zapis danych: przyjmujemy wyłącznie szyfr z aplikacji (niczego z niego nie odczytujemy). */
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
function saveStateReq(u, b) {
  const d = b?.data;
  if (!d || d.v !== 1 || typeof d.kid !== 'string' || d.kid.length > 20 || typeof d.iv !== 'string' || d.iv.length !== 16 || typeof d.ct !== 'string' || !B64_RE.test(d.iv) || !B64_RE.test(d.ct)) fail(426, 'Zaktualizuj aplikację – nowa wersja szyfruje dane w telefonie.');
  const cur = getState(u.id);
  if (+b.baseRev !== cur.rev) throw Object.assign(new HttpError(409, 'Dane zmieniły się na innym urządzeniu.'), { body: cur });
  const s = putState(u.id, { v: 1, kid: d.kid, z: d.z ? 1 : 0, iv: d.iv, ct: d.ct });
  const st = cleanStats(b.stats); if (st) { u.stats = st; saveUsersSoon(); }
  return { rev: s.rev, updated: s.updated };
}

// ---------- serwer HTTP ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const origin = req.headers.origin;
  const cors = origin && ORIGINS.has(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Access-Control-Allow-Headers': 'authorization, content-type, x-floorio', 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE', 'Access-Control-Max-Age': '86400' } : {};
  // link z e-maila: potwierdzenie adresu (strona HTML, nie JSON)
  if (url.pathname === '/api/verify' && req.method === 'GET') {
    const tok = url.searchParams.get('t') || '';
    const u = tok.length >= 20 && tok.length <= 80 ? db.users.find((x) => x.emailTok && x.emailTok === sha(tok) && x.emailTokExp > Date.now()) : null;
    const wasPending = u ? isPending(u) : false;
    if (u) { u.emailVerified = true; delete u.pending; delete u.emailTok; delete u.emailTokExp; saveUsers(); logEvent('email_verified', { u, info: wasPending ? 'konto aktywne' : '' }); }
    const al = String(req.headers['accept-language'] || '').toLowerCase();
    const lang = u?.lang || (al.startsWith('uk') ? 'uk' : al.startsWith('en') ? 'en' : 'pl');
    res.writeHead(u ? 200 : 410, { ...GONE_HEADERS });
    return res.end(verifyPage({ lang, ok: !!u, pending: wasPending }));
  }
  if (url.pathname.startsWith('/api/')) {
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    const send = (status, body) => { res.writeHead(status, { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...(req.tooBig ? { Connection: 'close' } : {}) }); res.end(JSON.stringify(body)); };
    try { send(200, await api(req, res, url.pathname.slice(4))); }
    catch (e) {
      if (e instanceof HttpError) send(e.status, { error: e.message, ...(e.body || {}) });
      else { console.error(e); send(500, { error: 'Błąd serwera.' }); }
    }
    return;
  }
  if (url.pathname.startsWith('/m/')) {
    try { return await servePublicProfile(req, res, url); } catch (e) { console.error(e); res.writeHead(500); return res.end(); }
  }
  const km = url.pathname.match(/^\/k\/([A-Za-z0-9_-]{8,40})\/?$/);
  if (km && (req.method === 'GET' || req.method === 'HEAD')) { res.writeHead(410, GONE_HEADERS); return res.end(GONE_PAGE); }
  if (!STATIC) { res.writeHead(404); return res.end(); }
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { res.writeHead(400); return res.end(); }
  const p = normalize(path).replace(/^([/\\])+/, '');
  const file = join(STATIC, !p || /[/\\]$/.test(p) ? `${p}index.html` : p);
  if (!file.startsWith(STATIC)) { res.writeHead(403); return res.end(); }
  try { const data = await readFile(file); res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data); }
  catch { res.writeHead(404); res.end('404'); }
}).listen(PORT, HOST, () => console.log(`Monter API: http://${HOST}:${PORT}  dane: ${DATA}${STATIC ? `  pliki: ${STATIC}` : ''}`));
