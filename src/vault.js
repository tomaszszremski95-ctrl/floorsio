// Szyfrowanie danych w telefonie (przeglądarce), zanim trafią na serwer.
// Z hasła powstają dwa niezależne klucze:
//   • klucz szyfrujący – zostaje w telefonie, serwer go nigdy nie dostaje,
//   • klucz logowania – idzie na serwer zamiast hasła (z niego nie da się odtworzyć hasła ani klucza szyfrującego).
// Serwer przechowuje więc tylko szyfr (AES-256-GCM) i nie może odczytać zleceń ani danych klientów.
// Działa też w Node 18+ (testy).
const te = new TextEncoder(), td = new TextDecoder();
const ITER = 600000; // PBKDF2-SHA256 – zalecenie OWASP

export const b64 = (buf) => {
  const a = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000));
  return btoa(s);
};
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const normLogin = (s) => String(s || '').trim().toLowerCase();

/** Z loginu i hasła: { key } – do szyfrowania (zostaje w telefonie), { auth } – do logowania (na serwer). */
export async function deriveKeys(login, password) {
  const S = crypto.subtle;
  const base = await S.importKey('raw', te.encode(String(password).normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = await S.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(`floorio:v1:${normLogin(login)}`), iterations: ITER }, base, 256);
  const hk = await S.importKey('raw', master, 'HKDF', false, ['deriveBits']);
  const part = (info) => S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode(info) }, hk, 256);
  const [encRaw, authRaw] = await Promise.all([part('floorio-enc'), part('floorio-auth')]);
  return { key: b64(encRaw), auth: b64(authRaw) };
}

const aesKey = (k) => crypto.subtle.importKey('raw', unb64(k), 'AES-GCM', false, ['encrypt', 'decrypt']);
/** Krótki identyfikator klucza – żeby rozpoznać dane zaszyfrowane innym (starym) hasłem. */
export async function keyId(k) { return b64(await crypto.subtle.digest('SHA-256', unb64(`${k}`))).slice(0, 12); }

async function gzip(bytes, out) {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([bytes]).stream().pipeThrough(out ? new CompressionStream('gzip') : new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Dane do wysłania na serwer: { v, kid, z, iv, ct } – sam szyfr. */
export async function seal(obj, k) {
  let data = te.encode(JSON.stringify(obj)), z = 0;
  const c = await gzip(data, true);
  if (c) { data = c; z = 1; }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(k), data);
  return { v: 1, kid: await keyId(k), z, iv: b64(iv), ct: b64(ct) };
}
export const isSealed = (d) => !!d && d.v === 1 && typeof d.ct === 'string' && typeof d.iv === 'string';
/** Odszyfrowanie danych z serwera (błąd, jeśli klucz nie pasuje albo dane uszkodzone). */
export async function unseal(blob, k) {
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv) }, await aesKey(k), unb64(blob.ct)));
  return JSON.parse(td.decode(blob.z ? await gzip(pt, false) : pt));
}

// ---------------- KLUCZ ODZYSKIWANIA ----------------
// Losowy kod (160 bitów) pokazywany raz – użytkownik go zapisuje. Z kodu powstają dwa klucze:
//   • wrap – szyfruje klucz danych (zaszyfrowany klucz trzyma serwer, ale bez kodu nic z nim nie zrobi),
//   • auth – serwer sprawdza nim, czy kod jest prawdziwy (przechowuje tylko skrót).
// Kod nigdy nie trafia na serwer ani do e-maila.
const B32 = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // bez 0/O, 1/I – łatwiej przepisać
export function newRecoveryCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  let bits = 0, val = 0, out = '';
  for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  return out.match(/.{4}/g).join('-'); // 32 znaki: XXXX-XXXX-…
}
export const normRecovery = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const validRecovery = (s) => { const n = normRecovery(s); return n.length === 32 && [...n].every((c) => B32.includes(c)); };
/** { wrap, auth } z kodu odzyskiwania (kod ma dużo entropii – wystarczy HKDF). */
export async function recoveryKeys(code) {
  const S = crypto.subtle;
  const hk = await S.importKey('raw', te.encode(`floorio-rec:v1:${normRecovery(code)}`), 'HKDF', false, ['deriveBits']);
  const part = (info) => S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode(info) }, hk, 256);
  const [w, a] = await Promise.all([part('floorio-rec-wrap'), part('floorio-rec-auth')]);
  return { wrap: b64(w), auth: b64(a) };
}
/** Klucz danych zaszyfrowany kluczem z kodu odzyskiwania. */
export const wrapKey = (dataKey, wrap) => seal({ k: dataKey }, wrap);
export const unwrapKey = async (blob, wrap) => (await unseal(blob, wrap)).k;
