// Test serwera kont: node tools/test-api.mjs
// Sprawdza też prywatność: serwer dostaje tylko szyfr i klucz logowania (nigdy hasło ani dane klientów).
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scrypt as scryptCb, randomBytes, createHmac } from 'node:crypto';
import { promisify } from 'node:util';
import { deriveKeys, seal, unseal, newRecoveryCode, validRecovery, normRecovery, recoveryKeys, wrapKey, unwrapKey } from '../src/vault.js';

const dir = mkdtempSync(join(tmpdir(), 'monter-api-'));
const PORT = 3991;
// konto „stary” sprzed szyfrowania: hasło sprawdzane po staremu + niezaszyfrowane dane + dawny link dla klienta
const scrypt = promisify(scryptCb);
const salt = randomBytes(16).toString('base64');
const oldHash = (await scrypt('StareHaslo1'.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })).toString('base64');
writeFileSync(join(dir, 'users.json'), JSON.stringify([{ id: 'stary1', login: 'stary', name: 'Stary', role: 'user', salt, hash: oldHash, created: '2026-01-01T00:00:00Z', lastSeen: null, blocked: false }]));
mkdirSync(join(dir, 'states')); mkdirSync(join(dir, 'shares'));
writeFileSync(join(dir, 'states', 'stary1.json'), JSON.stringify({ rev: 3, updated: null, data: { projects: [{ id: 'p0', name: 'Nowak', client: { name: 'Jan Nowak', address: 'Długa 1' }, rooms: [] }] } }));
writeFileSync(join(dir, 'shares.json'), JSON.stringify({ abcdefgh12: { uid: 'stary1', pid: 'p0' } }));
writeFileSync(join(dir, 'shares', 'abcdefgh12.json'), '{"client":{"name":"Jan Nowak"}}');

const srv = spawn(process.execPath, ['server/monter-api.mjs', '--data', dir, '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, MONTER_WEB: join(dir, 'web') } });
await new Promise((r) => srv.stdout.on('data', (d) => { if (String(d).includes('Monter API')) r(); }));
const B = `http://127.0.0.1:${PORT}/api`;
let fakeIp = null; // testy 2FA: osobny adres IP, żeby nie wpaść w limit logowań z jednego adresu
const call = async (path, { method = 'GET', body, token, origin, old = false } = {}) => {
  const r = await fetch(B + path, { method, headers: { ...(old ? {} : { 'x-floorio': '2' }), ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(origin ? { origin } : {}), ...(fakeIp ? { 'x-real-ip': fakeIp } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, j: await r.json().catch(() => null), h: r.headers };
};
const K = {};
const keys = async (login, pw) => (K[`${login}:${pw}`] ||= await deriveKeys(login, pw));
const auth = async (login, pw) => (await keys(login, pw)).auth;
let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'BŁĄD'} ${msg}`); if (!cond) fails++; };
try {
  ok(!existsSync(join(dir, 'shares')) && !existsSync(join(dir, 'shares.json')), 'dawne linki dla klienta skasowane przy starcie');
  let pg = await fetch(`http://127.0.0.1:${PORT}/k/abcdefgh12`); ok(pg.status === 410 && (await pg.text()).includes('nie jest już dostępna'), 'stary link /k/ – „oferta niedostępna”');
  // klucze z hasła
  const a1 = await keys('Jan', 'haslo1234'), a2 = await keys('jan', 'haslo1234'), a3 = await keys('jan', 'haslo12345');
  ok(a1.auth === a2.auth && a1.key === a2.key && a1.auth !== a3.auth, 'klucze zależą od hasła (login bez wielkości liter)');
  ok(a1.auth !== a1.key, 'klucz logowania ≠ klucz szyfrujący');

  let r = await call('/status'); ok(r.j.needsAdmin === true, 'na starcie brak admina');
  r = await call('/login', { method: 'POST', body: { login: 'stary', password: 'StareHaslo1' }, old: true }); ok(r.status === 426, 'stara wersja aplikacji: prośba o aktualizację');
  r = await call('/register', { method: 'POST', body: { login: 'jan', auth: await auth('jan', 'haslo1234') } }); ok(r.status === 403, 'rejestracja bez admina zablokowana');
  const code = readFileSync(join(dir, 'setup-code.txt'), 'utf8').trim();
  r = await call('/register', { method: 'POST', body: { login: 'szef', password: 'TajneHaslo1', setupCode: code } }); ok(r.status === 426, 'rejestracja z hasłem zamiast klucza odrzucona');
  r = await call('/register', { method: 'POST', body: { login: 'Szef', auth: await auth('szef', 'TajneHaslo1'), name: 'Szef', setupCode: code } });
  ok(r.status === 200 && r.j.user.role === 'admin', 'pierwsze konto z kodem = admin');
  const admin = r.j.token;
  r = await call('/status'); ok(r.j.needsAdmin === false, 'kod zużyty, admin jest');
  r = await call('/register', { method: 'POST', body: { login: 'jan', auth: await auth('jan', 'haslo1234'), name: 'Jan' } }); ok(r.j.user.role === 'user', 'zwykła rejestracja = user');
  const jan = r.j.token; const janId = r.j.user.id;
  r = await call('/register', { method: 'POST', body: { login: 'JAN', auth: await auth('jan', 'haslo1234') } }); ok(r.status === 409, 'zajęty login (bez wielkości liter)');
  r = await call('/register', { method: 'POST', body: { login: 'ola', auth: await auth('ola', 'haslo5678'), email: 'Ola@Example.PL' } }); const ola = r.j.token;
  ok(r.j.user.email === 'ola@example.pl' && r.j.user.emailVerified === false && r.j.user.recovery === false, 'rejestracja z e-mailem (opcjonalnym)');
  r = await call('/state', { token: jan }); ok(r.j.rev === 0 && r.j.data === null, 'nowe konto ma puste dane');
  // dane zaszyfrowane w „telefonie”
  const dJan = { projects: [{ id: 'p1', name: 'Kowalski', client: { name: 'Pan Kowalski', address: 'Kwiatowa 5' }, dates: { start: new Date().toISOString().slice(0, 10) }, rooms: [{ pts: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }] }] }] };
  const sealed = await seal(dJan, (await keys('jan', 'haslo1234')).key);
  const stats = { projects: 1, rooms: 1, area: 12, months: { [new Date().toISOString().slice(0, 7)]: { p: 1, a: 12 } } };
  r = await call('/state', { method: 'PUT', token: jan, body: { baseRev: 0, data: dJan } }); ok(r.status === 426, 'niezaszyfrowane dane odrzucone');
  r = await call('/state', { method: 'PUT', token: jan, body: { baseRev: 0, data: sealed, stats } }); ok(r.j.rev === 1, 'zapis zaszyfrowanych danych jana');
  const onDisk = readFileSync(join(dir, 'states', `${janId}.json`), 'utf8');
  ok(!onDisk.includes('Kowalski') && !onDisk.includes('Kwiatowa'), 'na dysku serwera nie ma nazwiska ani adresu klienta');
  r = await call('/state', { token: jan }); ok(JSON.stringify(await unseal(r.j.data, (await keys('jan', 'haslo1234')).key)) === JSON.stringify(dJan), 'telefon odszyfrowuje dane z serwera');
  let badKey = false; try { await unseal(r.j.data, (await keys('jan', 'inne-haslo')).key); } catch { badKey = true; }
  ok(badKey, 'innym hasłem nie da się odszyfrować');
  r = await call('/state', { method: 'PUT', token: jan, body: { baseRev: 0, data: sealed } }); ok(r.status === 409 && r.j.rev === 1 && r.j.data.ct, 'konflikt wersji zwraca aktualny szyfr');
  r = await call('/state', { token: ola }); ok(r.j.data === null, 'ola NIE widzi danych jana');
  r = await call('/admin/users', { token: jan }); ok(r.status === 403, 'user nie ma panelu admina');
  r = await call('/admin/users', { token: admin }); const ju = r.j.users.find((u) => u.login === 'jan');
  ok(r.j.users.length === 4 && ju.projects === 1 && ju.area === 12 && !ju.plain, `admin widzi konta i liczby (${ju.area} m²)`);
  ok(r.j.users.find((u) => u.login === 'stary').plain === true, 'admin widzi konto z niezaszyfrowanymi danymi');
  r = await call(`/admin/users/${janId}/state`, { token: admin }); ok(r.status === 404, 'admin NIE ma dostępu do danych jana');
  r = await call(`/admin/users/${janId}/projects`, { token: admin }); ok(r.status === 404, 'admin NIE widzi listy zleceń jana');
  r = await call('/login', { method: 'POST', body: { login: 'jan', auth: await auth('jan', 'zle-haslo') } }); ok(r.status === 401 && !r.j.legacy, 'złe hasło odrzucone');
  r = await call('/login', { method: 'POST', body: { login: 'jan', auth: await auth('jan', 'haslo1234') } }); ok(r.status === 200, 'logowanie kluczem');
  // przejście starego konta na szyfrowanie
  r = await call('/login', { method: 'POST', body: { login: 'stary', auth: await auth('stary', 'StareHaslo1') } }); ok(r.status === 401 && r.j.legacy === true, 'stare konto: serwer prosi jednorazowo o hasło');
  r = await call('/login', { method: 'POST', body: { login: 'stary', auth: await auth('stary', 'zle'), password: 'zle' } }); ok(r.status === 401, 'stare konto: złe hasło odrzucone');
  r = await call('/login', { method: 'POST', body: { login: 'stary', auth: await auth('stary', 'StareHaslo1'), password: 'StareHaslo1' } }); ok(r.status === 200, 'stare konto: zalogowane i przestawione na klucz');
  const stary = r.j.token;
  r = await call('/login', { method: 'POST', body: { login: 'stary', auth: await auth('stary', 'StareHaslo1') } }); ok(r.status === 200, 'stare konto: dalej już samym kluczem');
  ok(!readFileSync(join(dir, 'users.json'), 'utf8').includes(oldHash), 'stary skrót hasła usunięty');
  r = await call('/state', { token: stary }); ok(r.j.rev === 3 && r.j.data.projects[0].name === 'Nowak', 'stare dane do przeniesienia (jednorazowo)');
  r = await call('/state', { method: 'PUT', token: stary, body: { baseRev: 3, data: await seal(r.j.data, (await keys('stary', 'StareHaslo1')).key), stats: { projects: 1 } } }); ok(r.j.rev === 4, 'stare dane wysłane zaszyfrowane');
  ok(!readFileSync(join(dir, 'states', 'stary1.json'), 'utf8').includes('Nowak'), 'po przeniesieniu brak nazwiska na serwerze');
  // blokada, hasła
  r = await call(`/admin/users/${janId}`, { method: 'PATCH', token: admin, body: { blocked: true } }); ok(r.j.user.blocked, 'blokada konta');
  r = await call('/state', { token: jan }); ok(r.status === 401, 'zablokowany traci sesję');
  r = await call('/login', { method: 'POST', body: { login: 'jan', auth: await auth('jan', 'haslo1234') } }); ok(r.status === 403, 'zablokowany nie zaloguje się');
  await call(`/admin/users/${janId}`, { method: 'PATCH', token: admin, body: { blocked: false } });
  r = await call(`/admin/users/${janId}/password`, { method: 'POST', token: admin, body: { auth: await auth('jan', 'noweHaslo99') } }); ok(r.j.ok, 'admin ustawia nowe hasło');
  r = await call('/login', { method: 'POST', body: { login: 'jan', auth: await auth('jan', 'noweHaslo99') } }); ok(r.status === 200, 'logowanie nowym hasłem');
  const jan2 = r.j.token;
  r = await call('/state', { token: jan2 }); ok(r.j.data === null && r.j.rev === 2, 'po zmianie hasła przez admina stary szyfr usunięty');
  r = await call('/password', { method: 'POST', token: jan2, body: { oldAuth: await auth('jan', 'zle'), auth: await auth('jan', 'trzecieHaslo3') } }); ok(r.status === 403, 'zmiana hasła: złe obecne hasło');
  r = await call('/password', { method: 'POST', token: jan2, body: { oldAuth: await auth('jan', 'noweHaslo99'), auth: await auth('jan', 'trzecieHaslo3') } }); ok(r.j.ok, 'zmiana własnego hasła');
  r = await call('/login', { method: 'POST', body: { login: 'jan', auth: await auth('jan', 'trzecieHaslo3') } }); ok(r.status === 200, 'logowanie po zmianie hasła');
  r = await call('/admin/settings', { method: 'PUT', token: admin, body: { registrationOpen: false } });
  r = await call('/register', { method: 'POST', body: { login: 'obcy', auth: await auth('obcy', 'haslo1234') } }); ok(r.status === 403, 'rejestracja wyłączona przez admina');
  r = await call('/admin/users', { method: 'POST', token: admin, body: { login: 'pomocnik', auth: await auth('pomocnik', 'haslo1234'), name: 'Pomocnik' } }); ok(r.j.user.login === 'pomocnik', 'admin zakłada konto ręcznie');
  r = await call('/login', { method: 'POST', body: { login: 'pomocnik', auth: await auth('pomocnik', 'haslo1234') } }); ok(r.status === 200, 'konto od admina działa');
  // zaproszenia
  r = await call('/admin/invites', { method: 'POST', token: admin, body: { name: 'Marek Pomocnik' } }); const invTok = r.j.token;
  ok(r.status === 200 && invTok && invTok.length > 20, 'admin tworzy zaproszenie');
  r = await call('/admin/invites', { method: 'POST', token: ola, body: {} }); ok(r.status === 403, 'user nie tworzy zaproszeń');
  r = await call(`/invite?t=${invTok}`); ok(r.status === 200 && r.j.name === 'Marek Pomocnik', 'link zaproszenia jest ważny');
  r = await call('/invite?t=zlytokenzlytokenzly'); ok(r.status === 404, 'zły link zaproszenia odrzucony');
  r = await call('/register', { method: 'POST', body: { login: 'marek', auth: await auth('marek', 'haslo1234'), invite: invTok } });
  ok(r.status === 200 && r.j.user.name === 'Marek Pomocnik' && r.j.user.role === 'user', 'rejestracja z zaproszenia mimo wyłączonej rejestracji');
  const marek = r.j.token;
  r = await call(`/invite?t=${invTok}`); ok(r.status === 404, 'zaproszenie działa tylko raz');
  r = await call('/admin/invites', { method: 'POST', token: admin, body: { name: 'X' } }); const inv2 = r.j.id;
  r = await call('/admin/invites', { token: admin }); ok(r.j.invites.length === 1, 'lista aktywnych zaproszeń');
  await call(`/admin/invites/${inv2}`, { method: 'DELETE', token: admin }); r = await call('/admin/invites', { token: admin }); ok(r.j.invites.length === 0, 'anulowanie zaproszenia');
  // statystyki do wykresów (z liczb przysłanych przez aplikację)
  r = await call('/admin/stats', { token: admin }); ok(r.status === 200 && r.j.months.length === 12 && r.j.activity.length === 30 && r.j.activity[29].n >= 1, 'statystyki: 12 miesięcy i aktywność');
  ok(r.j.months[11].area === 12 && r.j.months[11].projects === 1, 'm² w bieżącym miesiącu z liczb z aplikacji');
  r = await call('/admin/stats', { token: marek }); ok(r.status === 403, 'statystyki tylko dla admina');
  r = await call('/shares', { method: 'POST', token: marek, body: { pid: 'p9', data: {} } }); ok(r.status === 404, 'linków dla klienta już nie ma');
  r = await call('/app-version', { old: true }); ok(r.status === 404, 'brak pliku wersji APK = 404 (także dla starej wersji)');
  mkdirSync(join(dir, 'web', 'apk'), { recursive: true }); writeFileSync(join(dir, 'web', 'apk', 'version.json'), JSON.stringify({ versionCode: 7, versionName: '2.5', url: '/apk/x.apk' }));
  r = await call('/app-version', { origin: 'https://appassets.androidplatform.net', old: true }); ok(r.j.versionCode === 7 && r.h.get('access-control-allow-origin'), 'stara wersja APK dostaje informację o aktualizacji');
  const adminId = (await call('/me', { token: admin })).j.user.id;
  r = await call(`/admin/users/${adminId}`, { method: 'PATCH', token: admin, body: { role: 'user' } }); ok(r.status === 400, 'nie da się zdjąć ostatniego admina');
  r = await call(`/admin/users/${janId}`, { method: 'DELETE', token: admin }); ok(r.j.ok && !readdirSync(join(dir, 'states')).includes(`${janId}.json`), 'usunięcie konta razem z danymi');
  // usunięcie własnego konta (Google Play)
  const pomId = (await call('/admin/users', { token: admin })).j.users.find((u) => u.login === 'pomocnik').id;
  const pom = (await call('/login', { method: 'POST', body: { login: 'pomocnik', auth: await auth('pomocnik', 'haslo1234') } })).j.token;
  await call('/state', { method: 'PUT', token: pom, body: { baseRev: 0, data: await seal({ projects: [] }, (await keys('pomocnik', 'haslo1234')).key) } });
  r = await call('/me/delete', { method: 'POST', token: pom, body: { auth: await auth('pomocnik', 'zle') } }); ok(r.status === 403, 'usuwanie konta: złe hasło odrzucone');
  r = await call('/me/delete', { method: 'POST', token: pom, body: { auth: await auth('pomocnik', 'haslo1234') } });
  ok(r.j?.ok && !readdirSync(join(dir, 'states')).includes(`${pomId}.json`), 'użytkownik usuwa własne konto razem z danymi');
  r = await call('/me', { token: pom }); ok(r.status === 401, 'po usunięciu konta sesja nie działa');
  r = await call('/login', { method: 'POST', body: { login: 'pomocnik', auth: await auth('pomocnik', 'haslo1234') } }); ok(r.status === 401, 'usuniętym kontem nie da się zalogować');
  r = await call('/me/delete', { method: 'POST', token: admin, body: { auth: await auth('szef', 'TajneHaslo1') } }); ok(r.status === 400, 'jedyny admin nie usunie swojego konta');
  const pre = await fetch(`${B}/state`, { method: 'OPTIONS', headers: { origin: 'https://appassets.androidplatform.net', 'access-control-request-method': 'PUT', 'access-control-request-headers': 'x-floorio' } });
  ok(pre.status === 204 && pre.headers.get('access-control-allow-origin') === 'https://appassets.androidplatform.net' && pre.headers.get('access-control-allow-headers').includes('x-floorio'), 'CORS dla aplikacji Android');
  const evil = await fetch(`${B}/status`, { headers: { origin: 'https://zla-strona.pl' } }); ok(!evil.headers.get('access-control-allow-origin'), 'brak CORS dla obcych stron');
  // ---- klucz odzyskiwania (marek) ----
  const mk = await keys('marek', 'haslo1234');
  const dM = { projects: [{ id: 'm1', name: 'Wiśniewska', client: { name: 'Pani Wiśniewska' }, rooms: [] }] };
  r = await call('/state', { method: 'PUT', token: marek, body: { baseRev: 0, data: await seal(dM, mk.key) } }); ok(r.j.rev === 1, 'marek zapisuje dane');
  const recCode = newRecoveryCode(); const rk = await recoveryKeys(recCode);
  ok(validRecovery(recCode) && recCode.length === 39 && !validRecovery('ABCD-1234'), `kod odzyskiwania ma 32 znaki (${recCode.slice(0, 9)}…)`);
  ok(validRecovery(recCode.toLowerCase().replace(/-/g, ' ')), 'kod działa małymi literami i ze spacjami');
  r = await call('/recovery', { method: 'POST', token: marek, body: { auth: await auth('marek', 'zle'), recAuth: rk.auth, wrapped: await wrapKey(mk.key, rk.wrap) } }); ok(r.status === 403, 'klucz odzyskiwania tylko z hasłem');
  r = await call('/recovery', { method: 'POST', token: marek, body: { auth: mk.auth, recAuth: rk.auth, wrapped: await wrapKey(mk.key, rk.wrap) } }); ok(r.j.user?.recovery === true, 'klucz odzyskiwania zapisany');
  const uj = readFileSync(join(dir, 'users.json'), 'utf8');
  ok(!uj.includes(normRecovery(recCode)) && !uj.includes(rk.wrap) && !uj.includes(rk.auth) && !uj.includes(mk.key), 'serwer nie zna kodu ani kluczy (tylko skrót i szyfr)');
  // zmiana hasła z przekazaniem klucza – klucz dalej działa
  const mk2 = await keys('marek', 'haslo5555');
  r = await call('/password', { method: 'POST', token: marek, body: { oldAuth: mk.auth, auth: mk2.auth, wrapped: await wrapKey(mk2.key, rk.wrap) } }); ok(r.j.ok && r.j.recovery === true, 'zmiana hasła zachowuje klucz odzyskiwania');
  await call('/state', { method: 'PUT', token: marek, body: { baseRev: 1, data: await seal(dM, mk2.key) } });
  // zapomniane hasło
  const mk3 = await keys('marek', 'zapomnialem1');
  const badRk = await recoveryKeys(newRecoveryCode());
  r = await call('/recover', { method: 'POST', body: { login: 'marek', recAuth: badRk.auth, auth: mk3.auth, wrapped: await wrapKey(mk3.key, badRk.wrap) } }); ok(r.status === 401, 'zły klucz odzyskiwania odrzucony');
  r = await call('/recover', { method: 'POST', body: { login: 'nikt', recAuth: rk.auth, auth: mk3.auth, wrapped: await wrapKey(mk3.key, rk.wrap) } }); ok(r.status === 401, 'odzyskiwanie nieistniejącego konta odrzucone');
  r = await call('/recover', { method: 'POST', body: { login: 'Marek', recAuth: rk.auth, auth: mk3.auth, wrapped: await wrapKey(mk3.key, rk.wrap) } });
  ok(r.status === 200 && r.j.token && r.j.oldWrapped, 'odzyskanie konta kluczem → nowe hasło');
  const oldK = await unwrapKey(r.j.oldWrapped, rk.wrap); ok(oldK === mk2.key, 'telefon odszyfrowuje dawny klucz danych');
  const marek3 = r.j.token;
  r = await call('/state', { token: marek3 }); ok(JSON.stringify(await unseal(r.j.data, oldK)) === JSON.stringify(dM), 'dane po odzyskaniu czytelne');
  r = await call('/me', { token: marek }); ok(r.status === 401, 'odzyskanie wylogowuje inne urządzenia');
  r = await call('/login', { method: 'POST', body: { login: 'marek', auth: mk3.auth } }); ok(r.status === 200, 'logowanie nowym hasłem po odzyskaniu');
  r = await call('/recover', { method: 'POST', body: { login: 'marek', recAuth: rk.auth, auth: mk.auth, wrapped: await wrapKey(mk.key, rk.wrap) } }); ok(r.status === 200, 'ten sam klucz działa kolejny raz');
  // zmiana hasła bez przekazania klucza → klucz przestaje działać
  const m4 = r.j.token;
  r = await call('/password', { method: 'POST', token: m4, body: { oldAuth: mk.auth, auth: mk3.auth } }); ok(r.j.ok && r.j.recovery === false, 'bez nowego szyfru klucz odzyskiwania kasowany');
  // e-mail (wysyłka wyłączona – tylko zapis adresu)
  r = await call('/me/email', { method: 'POST', token: m4, body: { email: 'zly-adres' } }); ok(r.status === 400, 'zły e-mail odrzucony');
  r = await call('/me/email', { method: 'POST', token: m4, body: { email: 'Marek@Example.com' } }); ok(r.j.user.email === 'marek@example.com' && r.j.user.emailVerified === false && r.j.sent === false, 'e-mail zapisany (wysyłka wyłączona)');
  const mu = JSON.parse(readFileSync(join(dir, 'users.json'), 'utf8')).find((u) => u.login === 'marek');
  r = await call('/admin/mail', { token: admin }); ok(r.j.dns.length === 4 && r.j.dns[0].type === 'MX' && r.j.dns[1].value === 'v=spf1 ip4:62.83.135.51 -all' && r.j.dns[2].value.startsWith('v=DKIM1; k=rsa; p=') && r.j.from === 'noreply@floorsio.pl', 'admin widzi rekordy DNS (MX na ten serwer, SPF bez OVH, DKIM, DMARC)');
  r = await call('/admin/mail', { token: m4 }); ok(r.status === 403, 'poczta tylko dla admina');
  ok(!mu.emailVerified, 'adres niepotwierdzony');
  let v = await fetch(`http://127.0.0.1:${PORT}/api/verify?t=zlytokenzlytokenzlytoken`); ok(v.status === 410, 'zły link potwierdzający');
  // wyloguj wszędzie
  const m5 = (await call('/login', { method: 'POST', body: { login: 'marek', auth: mk3.auth } })).j.token;
  r = await call('/me', { token: m5 }); ok(r.j.sessions >= 2, `liczba zalogowanych urządzeń (${r.j.sessions})`);
  r = await call('/logout-all', { method: 'POST', token: m5 }); ok(r.j.ok, 'wyloguj wszędzie');
  ok((await call('/me', { token: m5 })).status === 401 && (await call('/me', { token: m4 })).status === 401, 'wszystkie sesje unieważnione');
  r = await call('/logout', { method: 'POST', token: ola }); r = await call('/me', { token: ola }); ok(r.status === 401, 'wylogowanie unieważnia token');
  ok(!readFileSync(join(dir, 'users.json'), 'utf8').match(/haslo|Haslo/), 'w users.json nie ma żadnego hasła');
  // ----- panel administratora -----
  r = await call('/admin/overview', { token: admin });
  ok(r.status === 200 && r.j.users.total >= 4 && r.j.users.admins === 1 && typeof r.j.server.uptime === 'number' && Array.isArray(r.j.recent), 'pulpit: liczby kont i stan serwera');
  ok(r.j.last24.loginFail >= 1, `pulpit: nieudane logowania z 24 h (${r.j.last24.loginFail})`);
  r = await call('/admin/users', { method: 'POST', token: admin, body: { login: 'kasia', name: 'Kasia', auth: await auth('kasia', 'haslo4321') } }); const kId = r.j.user.id;
  const kasia = (await call('/login', { method: 'POST', body: { login: 'kasia', auth: await auth('kasia', 'haslo4321') } })).j.token;
  const j2 = (await call('/login', { method: 'POST', body: { login: 'kasia', auth: await auth('kasia', 'haslo4321') } })).j.token;
  r = await call('/admin/overview', { token: kasia }); ok(r.status === 403, 'pulpit tylko dla admina');
  r = await call('/admin/events?type=security', { token: admin });
  ok(r.j.events.some((e) => e.type === 'login_fail' && e.login === 'jan') && r.j.events.every((e) => e.type !== 'login'), 'dziennik: zdarzenia bezpieczeństwa (filtr)');
  ok(r.j.events.filter((e) => e.type === 'login_fail').every((e) => !e.ip || /\.x$|…$/.test(e.ip)), 'dziennik: adres IP bez ostatniej części');
  r = await call('/admin/events?q=nikt', { token: admin }); ok(r.j.events.length === 0, 'dziennik nie zapisuje wpisanych nieistniejących loginów');
  await new Promise((res) => setTimeout(res, 1800)); // dziennik zapisuje się z opóźnieniem
  const evRaw = readFileSync(join(dir, 'events.json'), 'utf8').toLowerCase();
  ok(!evRaw.includes('haslo') && !evRaw.includes('kowalski'), 'w dzienniku nie ma haseł ani danych klientów');
  // sesje użytkownika
  r = await call(`/admin/users/${kId}`, { token: admin });
  ok(r.status === 200 && r.j.sessions.length >= 2 && r.j.days.length === 30 && r.j.sessions.every((s) => s.id.length === 16), `szczegóły konta: urządzenia (${r.j.sessions.length}) i aktywność`);
  const sid = r.j.sessions.find((s) => s.seen)?.id;
  r = await call(`/admin/users/${kId}/sessions/${sid}`, { method: 'DELETE', token: admin }); ok(r.j.n === 1, 'wylogowanie jednego urządzenia');
  r = await call(`/admin/users/${kId}/sessions`, { method: 'DELETE', token: admin });
  ok((await call('/me', { token: kasia })).status === 401 && (await call('/me', { token: j2 })).status === 401, 'wylogowanie wszystkich urządzeń użytkownika');
  r = await call(`/admin/users/${kId}`, { method: 'PATCH', token: admin, body: { email: 'kasia@example.com' } }); ok(r.j.user.email === 'kasia@example.com' && !r.j.user.emailVerified, 'admin ustawia e-mail');
  r = await call(`/admin/users/${kId}`, { method: 'PATCH', token: admin, body: { emailVerified: true } }); ok(r.j.user.emailVerified === true, 'admin potwierdza e-mail ręcznie');
  r = await call(`/admin/users/${kId}/verify`, { method: 'POST', token: admin }); ok(r.status === 400, 'ponowny link dla potwierdzonego adresu odrzucony');
  // pośrednik wysyłki (Brevo): tylko admin, walidacja, klucz nigdy nie wraca do panelu, plik 600
  r = await call('/admin/mail', { token: admin }); ok(r.j.from === 'noreply@floorsio.pl' && r.j.relay === null && !existsSync(join(dir, 'smtp.json')), 'poczta: nadawca noreply, bez pośrednika na start');
  r = await call('/admin/mail/relay', { method: 'PUT', token: kasia, body: { host: 'smtp-relay.brevo.com', port: 587, user: 'x@smtp-brevo.com', pass: 'k', on: true } }); ok(r.status === 401 || r.status === 403, 'pośrednik tylko dla admina');
  r = await call('/admin/mail/relay', { method: 'PUT', token: admin, body: { host: 'zły host!', port: 587, user: 'x', pass: 'k' } }); ok(r.status === 400, 'pośrednik: zły adres serwera odrzucony');
  r = await call('/admin/mail/relay', { method: 'PUT', token: admin, body: { host: 'smtp-relay.brevo.com', port: 25, user: 'x', pass: 'k' } }); ok(r.status === 400, 'pośrednik: port 25 odrzucony');
  r = await call('/admin/mail/relay', { method: 'PUT', token: admin, body: { host: 'smtp-relay.brevo.com', port: 587, user: '9a1b@smtp-brevo.com', on: true } }); ok(r.status === 400, 'pośrednik: bez klucza nie da się włączyć');
  r = await call('/admin/mail/relay', { method: 'PUT', token: admin, body: { host: 'smtp-relay.brevo.com', port: 587, user: '9a1b@smtp-brevo.com', pass: 'xsmtpsib-TajnyKlucz123', on: false } });
  ok(r.status === 200 && r.j.hasPass === true && !JSON.stringify(r.j).includes('TajnyKlucz'), 'pośrednik zapisany, klucz nie wraca w odpowiedzi');
  r = await call('/admin/mail/relay', { method: 'PUT', token: admin, body: { on: true } }); ok(r.status === 200 && r.j.on === true && r.j.user === '9a1b@smtp-brevo.com', 'pośrednik włączony bez ponownego wpisywania klucza');
  r = await call('/admin/mail', { token: admin });
  ok(r.j.relay.on && r.j.relay.hasPass && !JSON.stringify(r.j).includes('TajnyKlucz') && r.j.dns[1].value === 'v=spf1 include:spf.brevo.com ip4:62.83.135.51 -all', 'panel: pośrednik bez klucza, SPF z Brevo');
  if (process.platform !== 'win32') ok((statSync(join(dir, 'relay.json')).mode & 0o777) === 0o600, 'relay.json tylko dla właściciela (600)');
  ok(JSON.parse(readFileSync(join(dir, 'relay.json'), 'utf8')).pass === 'xsmtpsib-TajnyKlucz123', 'klucz zapisany na serwerze');
  r = await call('/admin/events?type=admin', { token: admin }); ok(r.j.events.some((e) => e.type === 'mail_relay' && !JSON.stringify(e).includes('TajnyKlucz')), 'dziennik: zmiana pośrednika bez klucza');
  r = await call('/admin/mail/relay', { method: 'DELETE', token: admin }); ok(r.status === 200 && !existsSync(join(dir, 'relay.json')), 'pośrednik usunięty');
  r = await call('/admin/mail', { token: admin }); ok(r.j.relay === null && r.j.dns[1].value === 'v=spf1 ip4:62.83.135.51 -all', 'po usunięciu: wysyłka wprost, SPF jak dawniej');
  r = await call('/admin/events?type=admin', { token: admin }); ok(r.j.events.some((e) => e.type === 'sessions_kill' && e.login === 'kasia' && e.by === 'szef'), 'dziennik: zmiany administratora (kto i komu)');
  // automatyczne zgłoszenia błędów z aplikacji
  const errBody = (o) => ({ msg: 'TypeError: x is undefined (kontakt jan@example.com)', stack: 'TypeError: x\n    at draw (https://appassets.androidplatform.net/app.js?v=abc:1:2345)', where: 'apk', ver: '2.19', apk: 22, lang: 'uk', view: '#/projekt', ...o });
  r = await call('/client-error', { method: 'POST', body: errBody() }); ok(r.status === 200, 'błąd aplikacji przyjęty bez logowania');
  await call('/client-error', { method: 'POST', body: errBody({ where: 'web', apk: 0, stack: 'TypeError: x\n    at draw (https://floorsio.pl/app/app.js?v=xyz:1:2345)' }) });
  r = await call('/client-error', { method: 'POST', body: { msg: '' } }); ok(r.status === 400, 'pusty błąd odrzucony');
  r = await call('/admin/errors', { token: kasia }); ok(r.status === 401 || r.status === 403, 'lista błędów tylko dla administratora');
  r = await call('/admin/errors', { token: admin });
  let g = r.j.items[0];
  ok(r.j.items.length === 1 && g.count === 2 && g.where.apk === 1 && g.where.web === 1 && g.vers.includes('2.19 · APK 22') && g.vers.includes('2.19'), 'ten sam błąd z APK i z www zgrupowany (inny adres i wersja pliku)');
  r = await call('/admin/notify', { token: admin }); ok(r.j.errors === 1, 'licznik nowych błędów w panelu');
  r = await call(`/admin/errors/${g.key}`, { method: 'PATCH', token: admin, body: { status: 'done' } });
  await call('/client-error', { method: 'POST', body: errBody() });
  r = await call('/admin/errors', { token: admin }); ok(r.j.items[0].status === 'done' && r.j.items[0].count === 3, 'naprawiony błąd ze starej wersji nie wraca jako nowy');
  await call('/client-error', { method: 'POST', body: errBody({ ver: '2.20', apk: 23 }) });
  r = await call('/admin/errors', { token: admin }); ok(r.j.items[0].status === 'new', 'ten sam błąd w nowszej wersji wraca jako nowy');
  r = await call(`/admin/errors/${g.key}`, { method: 'DELETE', token: admin }); r = await call('/admin/errors', { token: admin }); ok(r.j.items.length === 0, 'usunięcie błędu z listy');
  await call('/client-error', { method: 'POST', body: errBody({ msg: 'Sklep Play – sprawdzanie aktualizacji: com.google.android.play.core.install.InstallException: -6: Install Error(-6)' }) });
  r = await call('/admin/errors', { token: admin }); ok(r.j.items.length === 0, 'chwilowa odmowa Sklepu Play (-6) nie trafia do panelu');
  await call('/client-error', { method: 'POST', body: errBody({ msg: 'Sklep Play – sprawdzanie aktualizacji: com.google.android.play.core.install.InstallException: -100: Install Error(-100)' }) });
  r = await call('/admin/errors', { token: admin }); ok(r.j.items.length === 1, 'inne błędy Sklepu Play nadal trafiają do panelu');
  for (let i = 0; i < 25; i++) await call('/client-error', { method: 'POST', body: errBody({ msg: `Błąd ${i}` }) });
  r = await call('/admin/errors', { token: admin }); ok(r.j.items.length > 0 && r.j.items.length < 25, `limit zgłoszeń błędów z jednego adresu (${r.j.items.length} z 25)`);
  // ----- weryfikacja dwuetapowa (2FA) -----
  fakeIp = '10.9.8.7';
  const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const b32dec = (s) => { let bits = 0, val = 0; const out = []; for (const c of s) { val = ((val << 5) | B32.indexOf(c)) & 0xffff; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } } return Buffer.from(out); };
  const hotp = (sec, n) => { const m = Buffer.alloc(8); m.writeBigUInt64BE(BigInt(n)); const hh = createHmac('sha1', b32dec(sec)).update(m).digest(); const o = hh[hh.length - 1] & 15; return String((hh.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0'); };
  const stepNow = () => Math.floor(Date.now() / 30e3);
  ok(hotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 1) === '287082', 'TOTP zgodny z RFC 6238 (wektor testowy)');
  r = await call('/admin/users', { method: 'POST', token: admin, body: { login: 'tomek', auth: await auth('tomek', 'haslo2fa1') } }); // limit rejestracji z jednego IP już wyczerpany
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: await auth('tomek', 'haslo2fa1') } });
  let tomek = r.j.token; const tomekId = r.j.user.id;
  ok(r.j.user.twofa === false, 'nowe konto bez 2FA');
  const tk = await keys('tomek', 'haslo2fa1'); const rk1 = await recoveryKeys(newRecoveryCode());
  await call('/recovery', { method: 'POST', token: tomek, body: { auth: tk.auth, recAuth: rk1.auth, wrapped: await wrapKey(tk.key, rk1.wrap) } });
  const tomek2 = (await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth } })).j.token;
  r = await call('/me/2fa/setup', { method: 'POST', token: tomek, body: { auth: await auth('tomek', 'zle') } }); ok(r.status === 403, '2FA: włączenie wymaga hasła');
  r = await call('/me/2fa/setup', { method: 'POST', token: tomek, body: { auth: tk.auth } });
  const sec = r.j.secret;
  ok(/^[A-Z2-7]{32}$/.test(sec) && r.j.uri.startsWith('otpauth://totp/Floorsio%3Atomek?secret=') && r.j.uri.includes('issuer=Floorsio'), '2FA: sekret i link otpauth dla aplikacji');
  r = await call('/me', { token: tomek }); ok(r.j.user.twofa === false, '2FA nie działa przed potwierdzeniem kodem');
  r = await call('/me/2fa/enable', { method: 'POST', token: tomek, body: { code: '000000' === hotp(sec, stepNow()) ? '111111' : '000000' } }); ok(r.status === 400, '2FA: zły pierwszy kod odrzucony');
  const enableStep = stepNow(); // ten krok jest już zużyty – ten sam kod nie może zadziałać drugi raz
  r = await call('/me/2fa/enable', { method: 'POST', token: tomek, body: { code: hotp(sec, enableStep) } });
  const backup = r.j.backup;
  ok(r.status === 200 && r.j.user.twofa === true && backup.length === 8 && backup.every((c) => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c)) && r.j.user.backupLeft === 8, '2FA włączone + 8 kodów zapasowych');
  ok((await call('/me', { token: tomek2 })).status === 401 && (await call('/me', { token: tomek })).status === 200, '2FA: inne urządzenia wylogowane, to zostaje');
  const raw = readFileSync(join(dir, 'users.json'), 'utf8');
  ok(raw.includes(sec) && !backup.some((c) => raw.includes(c) || raw.includes(c.replace('-', ''))), 'kody zapasowe zapisane tylko jako skróty');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth } });
  ok(r.status === 401 && r.j.need2fa === true && r.j.recovery === true && !r.j.token && /Zaktualizuj aplikację/.test(r.j.error), 'logowanie samym hasłem: prośba o kod (starsza aplikacja dostaje czytelny komunikat)');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, otp: hotp(sec, stepNow() + 5) } }); ok(r.status === 401 && r.j.bad && !r.j.token, '2FA: zły kod odrzucony');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: await auth('tomek', 'zle'), otp: hotp(sec, stepNow() + 1) } }); ok(r.status === 401 && !r.j.need2fa, '2FA: kod nie pomoże bez hasła');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, otp: hotp(sec, enableStep) } }); ok(r.status === 401, '2FA: ten sam kod drugi raz nie działa');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, otp: hotp(sec, stepNow() + 1) } }); ok(r.status === 200 && r.j.token, '2FA: logowanie hasłem i kodem');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, otp: backup[0].toLowerCase() } }); ok(r.status === 200 && r.j.user.backupLeft === 7, '2FA: logowanie kodem zapasowym (małe litery też)');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, otp: backup[0] } }); ok(r.status === 401, '2FA: kod zapasowy działa tylko raz');
  tomek = (await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, otp: backup[1] } })).j.token;
  // administrator nie może zdjąć 2FA ani zobaczyć sekretu
  r = await call(`/admin/users/${tomekId}`, { method: 'PATCH', token: admin, body: { twofa: false, totp: null } });
  r = await call(`/admin/users/${tomekId}`, { token: admin });
  ok(r.j.user.twofa === true && !JSON.stringify(r.j).includes(sec), 'admin: widzi tylko, że 2FA jest włączone – nie zdejmie go i nie zna sekretu');
  r = await call('/admin/users', { token: admin }); ok(!JSON.stringify(r.j).includes(sec), 'admin: lista kont bez sekretów 2FA');
  r = await call('/admin/overview', { token: admin }); ok(r.j.users.twofa === 1, 'pulpit: liczba kont z 2FA');
  // zapamiętane urządzenie: 30 dni bez kodu, ale zawsze z hasłem (inny adres – limit 20 logowań na adres)
  fakeIp = '10.9.8.8';
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, otp: backup[6], remember: true } });
  const trustTok = r.j.trust;
  ok(r.status === 200 && typeof trustTok === 'string' && r.j.user.trusted === 1, '2FA: „zapamiętaj urządzenie” daje klucz urządzenia');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, trust: trustTok } });
  ok(r.status === 200 && r.j.token && !r.j.trust, '2FA: zapamiętane urządzenie loguje samym hasłem');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: await auth('tomek', 'zle-haslo'), trust: trustTok } }); ok(r.status === 401 && !r.j.token, '2FA: zapamiętane urządzenie bez dobrego hasła nie wejdzie');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, trust: 'x'.repeat(43) } }); ok(r.status === 401 && r.j.need2fa, '2FA: zmyślony klucz urządzenia nie omija kodu');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, otp: hotp(sec, stepNow() + 1), remember: 'tak' } }); ok(r.status === 401 || !r.j.trust, '2FA: zapamiętanie tylko na wyraźne „tak”');
  r = await call('/me/2fa/forget', { method: 'POST', token: tomek }); ok(r.status === 200 && r.j.user.trusted === 0, '2FA: „zapomnij urządzenia”');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, trust: trustTok } }); ok(r.status === 401 && r.j.need2fa, '2FA: zapomniane urządzenie znowu pyta o kod');
  const trust2 = (await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, otp: backup[7], remember: true } })).j.trust;
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk.auth, days: 1 } }); ok(r.status === 401 && r.j.need2fa, '2FA: krótsza sesja panelu nie omija kodu');
  fakeIp = '10.9.8.9';
  // zasoby serwera: tylko administrator; stan teraz zawsze jest (pierwszy pomiar przy starcie)
  ok((await call('/admin/metrics', { token: tomek })).status === 403 && (await call('/admin/metrics')).status === 401, 'zasoby serwera: tylko dla administratora');
  r = await call('/admin/metrics?range=7d', { token: admin });
  ok(r.status === 200 && r.j.range === '7d' && Array.isArray(r.j.points) && r.j.now?.mem?.total > 0 && r.j.now.cpus > 0 && r.j.to - r.j.from === 7 * 864e5, 'zasoby serwera: zakres 7 dni, pamięć i rdzenie');
  r = await call('/admin/metrics?range=zly', { token: admin }); ok(r.status === 200 && r.j.range === 'zly' && r.j.to - r.j.from === 864e5, 'zasoby serwera: nieznany zakres = 24 h');
  r = await call(`/admin/users/${tomekId}/password`, { method: 'POST', token: admin, body: { auth: await auth('tomek', 'nowe2fa12') } });
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: await auth('tomek', 'nowe2fa12') } }); ok(r.status === 401 && r.j.need2fa, 'hasło ustawione przez admina nie omija 2FA');
  tomek = (await call('/login', { method: 'POST', body: { login: 'tomek', auth: await auth('tomek', 'nowe2fa12'), otp: backup[2] } })).j.token;
  const tk2 = await keys('tomek', 'nowe2fa12');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk2.auth, trust: trust2 } }); ok(typeof trust2 === 'string' && r.status === 401 && r.j.need2fa, '2FA: reset hasła przez admina unieważnia zapamiętane urządzenia');
  // wyłączenie i nowe kody: hasło + kod
  r = await call('/me/2fa/disable', { method: 'POST', token: tomek, body: { auth: tk2.auth, code: '123456' === hotp(sec, stepNow() + 1) ? '654321' : '123456' } }); ok(r.status === 403, '2FA: wyłączenie bez dobrego kodu odrzucone');
  r = await call('/me/2fa/disable', { method: 'POST', token: tomek, body: { auth: tk.auth, code: backup[3] } }); ok(r.status === 403, '2FA: wyłączenie bez dobrego hasła odrzucone');
  r = await call('/me/2fa/backup', { method: 'POST', token: tomek, body: { auth: tk2.auth, code: backup[4] } });
  ok(r.status === 200 && r.j.backup.length === 8 && r.j.user.backupLeft === 8, '2FA: nowe kody zapasowe (hasło + kod)');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk2.auth, otp: backup[5] } }); ok(r.status === 401, '2FA: stare kody zapasowe przestały działać');
  // zgubiony telefon: hasło + klucz odzyskiwania wyłączają 2FA (admin ustawił hasło → klucz przepadł, więc tworzymy nowy)
  const rk2 = await recoveryKeys(newRecoveryCode());
  await call('/recovery', { method: 'POST', token: tomek, body: { auth: tk2.auth, recAuth: rk2.auth, wrapped: await wrapKey(tk2.key, rk2.wrap) } });
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk2.auth, recAuth: rk1.auth } }); ok(r.status === 401 && r.j.bad, '2FA: zły klucz odzyskiwania odrzucony');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: await auth('tomek', 'zle'), recAuth: rk2.auth } }); ok(r.status === 401 && !r.j.token, '2FA: sam klucz bez hasła nie wystarczy');
  r = await call('/login', { method: 'POST', body: { login: 'tomek', auth: tk2.auth, recAuth: rk2.auth } }); ok(r.status === 200 && r.j.user.twofa === false, 'zgubiony telefon: hasło + klucz odzyskiwania → 2FA wyłączone');
  r = await call('/admin/events?type=security', { token: admin }); ok(['2fa_on', '2fa_off', '2fa_backup'].every((tp) => r.j.events.some((e) => e.type === tp && e.login === 'tomek')), 'dziennik: zdarzenia 2FA');
  // łączny limit nowych kont na dobę
  fakeIp = '10.9.8.10';
  r = await call('/admin/settings', { method: 'PUT', token: admin, body: { regDayMax: -1 } }); ok(r.status === 400, 'limit kont: zła wartość odrzucona');
  r = await call('/admin/settings', { token: admin }); ok(r.j.regDayMax === 50, 'limit kont: domyślnie 50 na dobę');
  r = await call('/admin/settings', { method: 'PUT', token: admin, body: { registrationOpen: true, regDayMax: 1 } }); ok(r.status === 200 && r.j.regDayMax === 1, 'limit kont: admin ustawia 1');
  r = await call('/register', { method: 'POST', body: { login: 'bot1', auth: await auth('bot1', 'haslo1234') } }); ok(r.status === 429, 'limit kont: po przekroczeniu rejestracja wstrzymana');
  r = await call('/admin/events?type=security', { token: admin }); ok(r.j.events.some((e) => e.type === 'reg_cap'), 'limit kont: wpis w dzienniku');
  r = await call('/admin/invites', { method: 'POST', token: admin, body: { name: 'Gość' } });
  r = await call('/register', { method: 'POST', body: { login: 'gosc', auth: await auth('gosc', 'haslo1234'), invite: r.j.token } }); ok(r.status === 200, 'limit kont: zaproszenie działa mimo limitu');
  r = await call('/admin/settings', { method: 'PUT', token: admin, body: { regDayMax: 0 } });
  r = await call('/register', { method: 'POST', body: { login: 'nowy0', auth: await auth('nowy0', 'haslo1234') } }); ok(r.status === 200, 'limit kont: 0 = bez limitu');
  fakeIp = null;
  let last; for (let i = 0; i < 12; i++) last = await call('/login', { method: 'POST', body: { login: 'ola', auth: await auth('ola', 'zle') } }); ok(last.status === 429, 'limit prób logowania');
  // obcy z wielu adresów nie zablokuje właścicielowi logowania z jego zwykłego adresu (konto „nowy0” używane z 127.0.0.1)
  fakeIp = '10.77.9.9'; r = await call('/login', { method: 'POST', body: { login: 'nowy0', auth: await auth('nowy0', 'haslo1234') } }); ok(r.status === 200, 'blokada konta: właściciel loguje się ze swojego adresu');
  for (let i = 0; i < 12; i++) { fakeIp = `10.77.0.${i + 1}`; await call('/login', { method: 'POST', body: { login: 'nowy0', auth: await auth('nowy0', `zle${i}`) } }); }
  fakeIp = '10.77.1.1'; r = await call('/login', { method: 'POST', body: { login: 'nowy0', auth: await auth('nowy0', 'haslo1234') } }); ok(r.status === 429, 'blokada konta: z nowego adresu po cudzych próbach – czekaj');
  fakeIp = '10.77.9.9'; r = await call('/login', { method: 'POST', body: { login: 'nowy0', auth: await auth('nowy0', 'haslo1234') } }); ok(r.status === 200, 'blokada konta: właściciel ze swojego adresu loguje się mimo cudzych prób');
  // ogromne i dziwne dane w zwykłych żądaniach
  fakeIp = '10.77.2.1'; r = await call('/login', { method: 'POST', body: { login: 'x'.repeat(300 * 1024), auth: 'x' } }); ok(r.status === 413, 'zwykłe żądanie > 256 KB odrzucone');
  r = await call('/login', { method: 'POST', body: { login: 'y'.repeat(200 * 1024), auth: await auth('y', 'haslo1234') } }); ok(r.status === 401, 'długi login odrzucony bez trzymania go w pamięci');
  r = await call('/login', { method: 'POST', body: { login: ['ola'], auth: await auth('ola', 'haslo5678') } }); ok(r.status === 401, 'login jako tablica nie działa');
  r = await call('/login', { method: 'POST', body: { login: JSON.parse('['.repeat(5000) + ']'.repeat(5000)), auth: 'x' } }); ok(r.status === 401 || r.status === 426, `zagnieżdżona tablica jako login – bez błędu serwera (${r.status})`);
  fakeIp = null;
  // wizytówka: waluta cennika
  const prof = (over) => call('/me/profile', { method: 'PUT', token: admin, body: { slug: 'test-waluta', name: 'Firma Test', phone: '500 600 700', lang: 'pl', photos: [], logo: null, services: [{ name: 'Układanie paneli', price: 35, unit: 'm2' }, { name: 'Dojazd', price: 50, unit: 'kpl' }], ...over } });
  const card = async () => (await fetch(`http://127.0.0.1:${PORT}/m/test-waluta/`)).text();
  r = await prof({}); ok(r.status === 200 && r.j.profile.currency === 'PLN', 'wizytówka bez waluty = PLN');
  let html = await card(); ok(/od <b>35<\/b> zł\/m²/.test(html), 'wizytówka w PLN: „od 35 zł/m²” jak dotąd');
  r = await prof({ currency: 'EUR' }); html = await card();
  ok(r.j.profile.currency === 'EUR' && /od <b>35\s€<\/b>\/m²/.test(html) && /od <b>50\s€<\/b><\/td>/.test(html), 'wizytówka w EUR: „od 35 €/m²”, usługa bez jednostki');
  r = await prof({ currency: 'GBP', lang: 'en' }); html = await card();
  ok(/from <b>£35<\/b>\/m²/.test(html) && !html.includes('PLN'), 'wizytówka EN w GBP: „from £35/m²”, bez PLN');
  r = await prof({ currency: 'XYZ' }); ok(r.j.profile.currency === 'PLN', 'nieznana waluta → PLN');
  r = await call('/me/profile', { method: 'DELETE', token: admin }); ok(r.status === 200, 'wizytówka testowa usunięta');
  // licznik odwiedzin strony
  const UA = 'Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile';
  const visit = (body, { ua = UA, ip = '10.66.0.1', origin } = {}) => fetch(`${B}/visit`, { method: 'POST', headers: { 'content-type': 'text/plain;charset=UTF-8', 'user-agent': ua, 'x-real-ip': ip, ...(origin ? { origin } : {}) }, body: JSON.stringify(body) });
  let vr = await visit({ p: '/', r: 'www.tiktok.com', tz: 'Europe/Warsaw', w: 390 }); ok(vr.status === 200, 'licznik: wizyta przyjęta bez logowania i bez x-floorio');
  await visit({ p: '/poradnik.html', r: '', tz: 'Europe/Warsaw', w: 390 });
  await visit({ p: '/uk/', r: 'google.com', tz: 'Europe/Kyiv', w: 1440 }, { ip: '10.66.0.2', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131' });
  await visit({ p: '/', s: 'tiktok', tz: 'America/New_York', w: 1440 }, { ip: '10.66.0.3', ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/131' });
  await visit({ p: '/', r: 'evil.example', tz: 'Europe/Warsaw' }, { ip: '10.66.0.4', origin: 'https://evil.example' });
  await visit({ p: '/', tz: 'Europe/Warsaw' }, { ip: '10.66.0.5', ua: 'Mozilla/5.0 (compatible; Googlebot/2.1)' });
  await visit({ ev: 'apk' }); await visit({ ev: 'demo' }); await visit({ ev: 'rm -rf' });
  await visit({ p: '/<script>', r: '<img>', tz: 123, w: 'x' }, { ip: '10.66.0.6' });
  r = await call('/admin/visits?days=7', { token: admin });
  const vm = (list) => Object.fromEntries(list);
  ok(r.j.pv === 5 && r.j.uv === 4, `licznik: wyświetlenia i unikalni (${r.j.pv}/${r.j.uv}; bot i obca strona pominięte)`);
  ok(vm(r.j.src).TikTok === 2 && vm(r.j.src).Google === 1, `licznik: źródła TikTok (też ?ref=tiktok) i Google (${JSON.stringify(r.j.src)})`);
  ok(vm(r.j.cc).PL === 1 && vm(r.j.cc).UA === 1 && vm(r.j.cc).US === 1 && vm(r.j.cc)['?'] === 1, `licznik: kraje ze strefy czasowej (${JSON.stringify(r.j.cc)})`);
  ok(vm(r.j.pages)['/poradnik'] === 1 && vm(r.j.pages)['/uk/'] === 1 && !Object.keys(vm(r.j.pages)).some((k) => k.includes('<')), 'licznik: podstrony bez śmieci');
  ok(r.j.ev.apk === 1 && r.j.ev.demo === 1 && Object.keys(r.j.ev).length === 2, 'licznik: „Pobierz APK” i otwarcie przykładu, nieznane zdarzenia pominięte');
  ok(vm(r.j.dev).telefon === 1 && vm(r.j.dev).komputer === 3, `licznik: urządzenia (${JSON.stringify(r.j.dev)})`);
  ok(r.j.series.length === 7 && r.j.today.uv === 4, 'licznik: 7 dni na wykresie, dziś 4 osoby');
  fakeIp = '10.77.9.9'; r = await call('/login', { method: 'POST', body: { login: 'nowy0', auth: await auth('nowy0', 'haslo1234') } }); fakeIp = null;
  r = await call('/admin/visits', { token: r.j.token }); ok(r.status === 403, 'licznik: statystyki tylko dla administratora');
  r = await call('/admin/visits'); ok(r.status === 401, 'licznik: bez logowania nic nie widać');
  await new Promise((res) => setTimeout(res, 5600));
  const vf = readFileSync(join(dir, 'visits.json'), 'utf8');
  ok(!/10\.66\.|Mozilla|Android|Windows/.test(vf), 'licznik: w pliku nie ma adresów IP ani opisu przeglądarki');
} finally { srv.kill(); rmSync(dir, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} BŁĘDÓW` : '\nWszystko OK');
process.exit(fails ? 1 : 0);
