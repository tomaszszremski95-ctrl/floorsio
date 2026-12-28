// Skrzynka pocztowa dla panelu administratora (np. contact@floorsio.pl w OVH): odczyt przez IMAP, budowa wiadomości MIME.
// Bez zewnętrznych bibliotek. Połączenie zawsze szyfrowane (TLS ze sprawdzeniem certyfikatu).
import { connect as tlsConnect } from 'node:tls';
import { isIP } from 'node:net';
import { randomBytes, createHash } from 'node:crypto';

// ======================= IMAP =======================
export class ImapError extends Error {}

const quote = (s) => `"${String(s).replace(/[\\"]/g, (c) => `\\${c}`)}"`;
/** Napis IMAP: w cudzysłowie, a z polskimi znakami / długi – jako literał. */
const astr = (s) => (/[^\x20-\x7e]/.test(s) || s.length > 300 ? { lit: Buffer.from(String(s), 'utf8') } : quote(s));
const box = (path) => { if (/[\r\n\0]/.test(path) || path.length > 300) throw new ImapError('Niepoprawna nazwa folderu'); return astr(path); };

/** Odpowiedź IMAP → drzewo: napisy, null (NIL), Buffer (literał), tablice (nawiasy). */
function tokens(text, lits) {
  let i = 0;
  const list = () => {
    const out = [];
    while (i < text.length) {
      const c = text[i];
      if (c === ' ') { i++; continue; }
      if (c === '(') { i++; out.push(list()); continue; }
      if (c === ')') { i++; return out; }
      if (c === '"') {
        let s = ''; i++;
        while (i < text.length && text[i] !== '"') { if (text[i] === '\\') i++; s += text[i++]; }
        i++; out.push(s); continue;
      }
      if (c === '\0') { const e = text.indexOf('\0', i + 1); out.push(lits[+text.slice(i + 2, e)]); i = e + 1; continue; }
      let s = '';
      while (i < text.length) {
        const ch = text[i];
        if (ch === '[') { const e = text.indexOf(']', i); const end = e < 0 ? text.length : e + 1; s += text.slice(i, end); i = end; continue; }
        if (ch === ' ' || ch === '(' || ch === ')' || ch === '\0' || ch === '"') break;
        s += ch; i++;
      }
      out.push(s === 'NIL' ? null : s);
    }
    return out;
  };
  return list();
}
/** Pary FETCH (UID 5 FLAGS (...) BODY[...] {n}) → obiekt; treść pod kluczem BODY. */
function fetchMap(arr) {
  const o = {};
  for (let i = 0; i + 1 < (arr || []).length; i += 2) {
    const k = String(arr[i]).toUpperCase();
    o[k.startsWith('BODY[') ? 'BODY' : k] = arr[i + 1];
  }
  return o;
}
const asText = (v) => (Buffer.isBuffer(v) ? v.toString('utf8') : v == null ? '' : String(v));

export function decodeMUtf7(s) {
  return String(s).replace(/&([^-]*)-/g, (_, b) => {
    if (!b) return '&';
    try { const buf = Buffer.from(b.replace(/,/g, '/'), 'base64'); return (buf.length % 2 ? buf.subarray(0, buf.length - 1) : buf).swap16().toString('utf16le'); } catch { return `&${b}-`; }
  });
}

export class Imap {
  constructor({ host, port = 993, user, pass }) {
    Object.assign(this, { host, port, user, pass });
    this.n = 0; this.chunks = []; this.len = 0; this.need = 0;
    this.pending = null; this.untagged = []; this.cont = null; this.closed = false; this.caps = new Set();
    this.queue = Promise.resolve();
  }
  open() {
    return new Promise((ok, bad) => {
      this.greet = { ok, bad };
      const sock = tlsConnect({ host: this.host, port: this.port, servername: isIP(this.host) ? undefined : this.host });
      this.sock = sock;
      sock.setTimeout(45000, () => sock.destroy(new Error('przekroczony czas odpowiedzi serwera poczty')));
      sock.on('data', (d) => this.onData(d));
      sock.on('error', (e) => this.fail(e));
      sock.on('close', () => this.fail(new Error('połączenie z serwerem poczty zamknięte')));
    }).then(async () => {
      try { await this.cmd('LOGIN', astr(this.user), astr(this.pass)); }
      catch (e) { this.close(); throw new ImapError(`Logowanie do skrzynki nieudane – sprawdź adres i hasło (${String(e.message).slice(0, 120)})`); }
      const r = await this.cmd('CAPABILITY');
      for (const u of r.untagged) if (/^\* CAPABILITY /i.test(u.text)) for (const c of u.text.slice(13).split(' ')) this.caps.add(c.toUpperCase());
      return this;
    });
  }
  fail(e) {
    if (this.closed) return;
    this.closed = true;
    const err = new Error(`Poczta: ${e?.message || e}`);
    if (this.greet) { const g = this.greet; this.greet = null; g.bad(err); }
    if (this.pending) { const p = this.pending; this.pending = null; p.bad(err); }
  }
  close() { this.closed = true; try { this.sock?.destroy(); } catch { /* */ } }
  async logout() { try { if (!this.closed) await this.cmd('LOGOUT'); } catch { /* */ } this.close(); }

  onData(d) {
    this.chunks.push(d); this.len += d.length;
    if (this.len < this.need) return; // czekamy na resztę dużego literału
    let buf = this.chunks.length === 1 ? this.chunks[0] : Buffer.concat(this.chunks);
    for (;;) {
      const r = this.take(buf);
      if (!r) break;
      buf = buf.subarray(r.used);
      this.handle(r);
    }
    this.chunks = buf.length ? [buf] : []; this.len = buf.length;
  }
  /** Jedna pełna odpowiedź (z literałami {n}) albo null, gdy jeszcze nie doszła. */
  take(buf) {
    let pos = 0; const segs = []; const lits = [];
    for (;;) {
      const nl = buf.indexOf('\r\n', pos);
      if (nl < 0) { this.need = buf.length + 1; return null; }
      const line = buf.toString('utf8', pos, nl);
      const m = line.match(/\{(\d+)\+?\}$/);
      if (m) {
        const n = +m[1], start = nl + 2;
        if (buf.length < start + n) { this.need = start + n; return null; }
        segs.push(line.slice(0, -m[0].length), `\0L${lits.length}\0`);
        lits.push(Buffer.from(buf.subarray(start, start + n)));
        pos = start + n;
        continue;
      }
      segs.push(line);
      this.need = 0;
      return { text: segs.join(''), lits, used: nl + 2 };
    }
  }
  handle(r) {
    const t = r.text;
    if (this.greet) { const g = this.greet; this.greet = null; if (/^\* (OK|PREAUTH)/i.test(t)) g.ok(); else g.bad(new Error(`Poczta: ${t.slice(0, 200)}`)); return; }
    if (t.startsWith('+')) { const c = this.cont; this.cont = null; if (c) c(); return; }
    if (t.startsWith('* ')) { this.untagged.push(r); return; }
    const sp = t.indexOf(' ');
    const p = this.pending;
    if (!p || t.slice(0, sp) !== p.tag) return;
    this.pending = null; this.cont = null;
    const rest = t.slice(sp + 1), untagged = this.untagged; this.untagged = [];
    if (/^OK/i.test(rest)) p.ok({ untagged, text: rest }); else p.bad(new ImapError(rest.replace(/^(NO|BAD)\s*/i, '').slice(0, 300)));
  }
  /** Polecenie; części to napisy albo { lit: Buffer }. Polecenia idą po kolei. */
  cmd(...parts) {
    const run = () => new Promise((ok, bad) => {
      if (this.closed) return bad(new Error('Poczta: połączenie zamknięte'));
      const tag = `A${++this.n}`;
      this.pending = { tag, ok, bad }; this.untagged = [];
      const out = []; let cur = tag;
      for (const p of parts) {
        if (p && p.lit) { out.push({ s: `${cur} {${p.lit.length}}\r\n`, wait: true }, { s: p.lit }); cur = ''; } else cur += ` ${p}`;
      }
      out.push({ s: `${cur}\r\n` });
      const send = (i) => { for (; i < out.length; i++) { this.sock.write(out[i].s); if (out[i].wait) { this.cont = () => send(i + 1); return; } } };
      send(0);
    });
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => {});
    return p;
  }

  async folders() {
    const r = await this.cmd('LIST', '""', '"*"');
    const out = [];
    for (const u of r.untagged) {
      const tk = tokens(u.text, u.lits);
      if (String(tk[1]).toUpperCase() !== 'LIST') continue;
      const flags = (tk[2] || []).map((f) => String(f).toLowerCase());
      const path = asText(tk[4]);
      if (flags.includes('\\noselect') || flags.includes('\\nonexistent')) continue;
      out.push({ path, name: decodeMUtf7(path), delim: tk[3] || '/', flags });
    }
    return out;
  }
  async status(path) {
    const r = await this.cmd('STATUS', box(path), '(MESSAGES UNSEEN)');
    for (const u of r.untagged) {
      const tk = tokens(u.text, u.lits);
      if (String(tk[1]).toUpperCase() === 'STATUS') { const m = fetchMap(tk[3]); return { total: +m.MESSAGES || 0, unseen: +m.UNSEEN || 0 }; }
    }
    return { total: 0, unseen: 0 };
  }
  async select(path) {
    const r = await this.cmd('SELECT', box(path));
    let exists = 0;
    for (const u of r.untagged) { const m = u.text.match(/^\* (\d+) EXISTS/i); if (m) exists = +m[1]; }
    this.selected = path;
    return exists;
  }
  async search(q) {
    const crit = q ? (/[^\x20-\x7e]/.test(q) ? ['CHARSET', 'UTF-8', 'TEXT', astr(q)] : ['TEXT', quote(q)]) : ['ALL'];
    const r = await this.cmd('UID', 'SEARCH', ...crit);
    const out = [];
    for (const u of r.untagged) if (/^\* SEARCH/i.test(u.text)) for (const x of u.text.slice(8).trim().split(/\s+/)) if (/^\d+$/.test(x)) out.push(+x);
    return out.sort((a, b) => b - a);
  }
  async fetch(uids, items) {
    if (!uids.length) return [];
    const r = await this.cmd('UID', 'FETCH', uids.join(','), items);
    const out = [];
    for (const u of r.untagged) {
      const tk = tokens(u.text, u.lits);
      if (String(tk[2]).toUpperCase() !== 'FETCH') continue;
      const m = fetchMap(tk[3]);
      if (m.UID) out.push(m);
    }
    return out;
  }
  store(uid, op, flags) { return this.cmd('UID', 'STORE', String(uid), `${op}FLAGS.SILENT`, `(${flags})`); }
  async expunge(uid) {
    await this.store(uid, '+', '\\Deleted');
    if (this.caps.has('UIDPLUS')) await this.cmd('UID', 'EXPUNGE', String(uid)); else await this.cmd('EXPUNGE');
  }
  async move(uid, dest) {
    if (this.caps.has('MOVE')) return this.cmd('UID', 'MOVE', String(uid), box(dest));
    await this.cmd('UID', 'COPY', String(uid), box(dest));
    return this.expunge(uid);
  }
  append(path, raw, flags = '\\Seen') { return this.cmd('APPEND', box(path), `(${flags})`, { lit: Buffer.isBuffer(raw) ? raw : Buffer.from(raw, 'utf8') }); }
  create(path) { return this.cmd('CREATE', box(path)); }
}

/** Jedno połączenie na raz, utrzymywane przez minutę – kolejne kliknięcia w panelu nie logują się od nowa. */
export function imapPool(getCfg) {
  let conn = null, key = '', idle = null, lock = Promise.resolve();
  const drop = () => { const c = conn; conn = null; if (c) c.logout(); };
  async function get() {
    const cfg = getCfg();
    if (!cfg) throw new ImapError('Skrzynka nie jest jeszcze ustawiona.');
    const k = `${cfg.imapHost}|${cfg.imapPort}|${cfg.user}|${cfg.pass}`;
    if (conn && (conn.closed || key !== k)) drop();
    if (!conn) { const c = new Imap({ host: cfg.imapHost, port: cfg.imapPort, user: cfg.user, pass: cfg.pass }); await c.open(); conn = c; key = k; }
    return conn;
  }
  async function use(fn) {
    let release; const prev = lock; lock = new Promise((r) => { release = r; });
    await prev;
    clearTimeout(idle);
    try {
      const c = await get();
      try { return await fn(c); } catch (e) {
        if (e instanceof ImapError || !c.closed) throw e;
        return await fn(await get()); // serwer zamknął stare połączenie – jedna ponowna próba
      }
    } finally {
      idle = setTimeout(drop, 60000); idle.unref?.();
      release();
    }
  }
  return { use, reset: () => { clearTimeout(idle); drop(); } };
}

const ROLE_NAMES = {
  sent: ['sent', 'sent items', 'sent messages', 'sent mail', 'wysłane', 'elementy wysłane'],
  trash: ['trash', 'deleted', 'deleted items', 'deleted messages', 'kosz', 'elementy usunięte'],
  junk: ['junk', 'spam', 'junk e-mail', 'junk email', 'bulk mail', 'wiadomości-śmieci'],
  drafts: ['drafts', 'draft', 'szkice', 'wersje robocze'],
  archive: ['archive', 'archives', 'archiwum'],
};
export function folderRole(f) {
  if (f.path.toUpperCase() === 'INBOX') return 'inbox';
  for (const r of Object.keys(ROLE_NAMES)) if (f.flags.includes(`\\${r}`)) return r;
  const last = f.name.split(f.delim || '/').pop().toLowerCase();
  for (const [r, names] of Object.entries(ROLE_NAMES)) if (names.includes(last)) return r;
  return '';
}

// ======================= MIME: odczyt =======================
export function decodeCs(b, cs = 'utf-8') {
  cs = String(cs || 'utf-8').trim().toLowerCase().replace(/^"|"$/g, '');
  if (!cs || cs === 'us-ascii' || cs === 'ascii' || cs === 'utf8') cs = 'utf-8';
  try { return new TextDecoder(cs).decode(b); } catch { try { return new TextDecoder('utf-8').decode(b); } catch { return Buffer.from(b).toString('latin1'); } }
}
export function qpDecode(s) {
  s = s.replace(/=\r?\n/g, '');
  const out = Buffer.alloc(s.length); let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 61 && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) { out[n++] = parseInt(s.substr(i + 1, 2), 16); i += 2; } else out[n++] = c & 0xff;
  }
  return out.subarray(0, n);
}
/** =?UTF-8?B?...?= i =?ISO-8859-2?Q?...?= – sąsiednie słowa sklejane przed dekodowaniem (znak może być podzielony). */
export function decodeWords(s) {
  s = String(s || '');
  const re = /=\?([^?*]+)(?:\*[^?]*)?\?([BbQq])\?([^?]*)\?=/g;
  let out = '', last = 0, pend = null;
  const flush = () => { if (pend) { out += decodeCs(Buffer.concat(pend.bufs), pend.cs); pend = null; } };
  for (let m; (m = re.exec(s));) {
    const between = s.slice(last, m.index);
    if (!(pend && /^\s*$/.test(between))) { flush(); out += between; }
    const [, cs, enc, txt] = m;
    let b;
    try { b = enc.toUpperCase() === 'B' ? Buffer.from(txt, 'base64') : qpDecode(txt.replace(/_/g, ' ')); } catch { b = Buffer.from(m[0]); }
    if (pend && pend.cs.toLowerCase() === cs.toLowerCase()) pend.bufs.push(b); else { flush(); pend = { cs, bufs: [b] }; }
    last = re.lastIndex;
  }
  flush();
  return out + s.slice(last);
}
function splitQ(s, sep) {
  const out = []; let cur = '', inQ = false, ang = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && inQ) { cur += c + (s[i + 1] || ''); i++; continue; }
    if (c === '"') inQ = !inQ;
    else if (!inQ && c === '<') ang++;
    else if (!inQ && c === '>') ang = Math.max(0, ang - 1);
    if (c === sep && !inQ && !ang) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out;
}
export function parseParams(v) {
  const parts = splitQ(String(v || ''), ';');
  const value = parts.shift().trim().toLowerCase();
  const params = {}, cont = {};
  for (const p of parts) {
    const i = p.indexOf('='); if (i < 0) continue;
    const k = p.slice(0, i).trim().toLowerCase();
    let val = p.slice(i + 1).trim();
    if (val.startsWith('"')) val = val.replace(/^"|"$/g, '').replace(/\\(.)/g, '$1');
    const m = k.match(/^([^*]+)\*(\d+)?(\*)?$/);
    if (m) (cont[m[1]] ||= []).push({ n: +(m[2] || 0), v: val, enc: !!m[3] || !m[2] });
    else params[k] = decodeWords(val);
  }
  for (const [name, arr] of Object.entries(cont)) {
    arr.sort((a, b) => a.n - b.n);
    let cs = 'utf-8'; const bufs = [];
    arr.forEach((x, idx) => {
      let val = x.v;
      if (x.enc) {
        if (idx === 0) { const mm = val.match(/^([^']*)'[^']*'(.*)$/); if (mm) { cs = mm[1] || cs; val = mm[2]; } }
        bufs.push(Buffer.from(val.replace(/%([0-9A-Fa-f]{2})/g, (_, hx) => String.fromCharCode(parseInt(hx, 16))), 'latin1'));
      } else bufs.push(Buffer.from(val, 'utf8'));
    });
    params[name] = decodeCs(Buffer.concat(bufs), cs);
  }
  return { value, params };
}
export function parseAddrs(v) {
  if (!v) return [];
  return splitQ(String(v), ',').map((p) => p.trim()).filter(Boolean).map((p) => {
    let name = '', email = '';
    const m = p.match(/^(.*?)<([^>]*)>\s*$/);
    if (m) { name = m[1].trim(); email = m[2].trim(); } else { const c = p.match(/\(([^)]*)\)/); email = p.replace(/\([^)]*\)/g, '').trim(); name = c ? c[1] : ''; }
    name = decodeWords(name.replace(/^"|"$/g, '').replace(/\\(.)/g, '$1')).trim();
    return { name, email: email.replace(/^.*:/, '').toLowerCase() };
  }).filter((a) => a.email.includes('@'));
}
function splitHeadBody(buf) {
  let i = buf.indexOf('\r\n\r\n'), sep = 4;
  if (i < 0) { i = buf.indexOf('\n\n'); sep = 2; }
  if (i < 0) return [buf, Buffer.alloc(0)];
  return [buf.subarray(0, i), buf.subarray(i + sep)];
}
export function parseHeaders(buf) {
  let s = Buffer.from(buf).toString('utf8');
  if (s.includes('\ufffd')) s = Buffer.from(buf).toString('latin1');
  const map = new Map();
  for (const line of s.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':'); if (i <= 0) continue;
    const k = line.slice(0, i).trim().toLowerCase();
    if (!map.has(k)) map.set(k, line.slice(i + 1).trim()); // pierwsze wystąpienie (np. pierwszy Received nie jest potrzebny)
  }
  return map;
}
function splitMultipart(body, b) {
  const s = body.toString('latin1'), delim = `--${b}`, parts = [];
  let i = s.indexOf(delim);
  while (i >= 0) {
    let start = i + delim.length;
    if (s.startsWith('--', start)) break;
    start = s.indexOf('\n', start); if (start < 0) break; start++;
    const j = s.indexOf(`\n${delim}`, start);
    if (j < 0) { parts.push(body.subarray(start)); break; }
    parts.push(body.subarray(start, s[j - 1] === '\r' ? j - 1 : j));
    i = j + 1;
  }
  return parts;
}
function decodeBody(body, cte) {
  if (cte === 'base64') return Buffer.from(body.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  if (cte === 'quoted-printable') return qpDecode(body.toString('latin1'));
  return body;
}
const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", oacute: 'ó', ndash: '–', mdash: '—', hellip: '…', bdquo: '„', rdquo: '”', laquo: '«', raquo: '»', copy: '©' };
export function htmlToText(html) {
  return String(html)
    .replace(/<(head|style|script)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h[1-6]|blockquote|table)>/gi, '\n').replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m))
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** Cała wiadomość → nagłówki, tekst, HTML, załączniki (z danymi). */
export function parseMessage(raw) {
  const out = { text: '', html: '', atts: [] };
  let top = null;
  const walk = (buf, depth) => {
    const [hb, body] = splitHeadBody(buf);
    const hd = parseHeaders(hb);
    if (!top) top = hd;
    const ct = parseParams(hd.get('content-type') || 'text/plain');
    const cte = String(hd.get('content-transfer-encoding') || '').trim().toLowerCase();
    const cd = parseParams(hd.get('content-disposition') || '');
    if (ct.value.startsWith('multipart/') && ct.params.boundary && depth < 12) { for (const p of splitMultipart(body, ct.params.boundary)) walk(p, depth + 1); return; }
    const data = decodeBody(body, cte);
    const name = cd.params.filename || ct.params.name || '';
    const att = cd.value === 'attachment' || !/^text\/(plain|html)$/.test(ct.value) || (!!name && cd.value !== 'inline');
    if (!att && ct.value === 'text/plain') { out.text += (out.text ? '\n\n' : '') + decodeCs(data, ct.params.charset); return; }
    if (!att && ct.value === 'text/html') { out.html += decodeCs(data, ct.params.charset); return; }
    const cid = String(hd.get('content-id') || '').trim().replace(/^<|>$/g, '');
    const ext = { 'message/rfc822': 'eml', 'text/calendar': 'ics', 'image/png': 'png', 'image/jpeg': 'jpg', 'application/pdf': 'pdf' }[ct.value] || 'bin';
    out.atts.push({ id: out.atts.length, name: (name || `zalacznik-${out.atts.length + 1}.${ext}`).replace(/[\\/\r\n]/g, '_').slice(0, 200), type: ct.value, size: data.length, cid, data });
  };
  walk(raw, 0);
  // obrazki wklejone w treść (cid:) → data: (tylko obrazki i rozsądny rozmiar)
  if (out.html) {
    let budget = 8 * 1048576;
    out.html = out.html.replace(/(["'(])cid:([^"')\s]+)/gi, (m, q, id) => {
      let dec = id;
      try { dec = decodeURIComponent(id); } catch { /* błędne %-kodowanie w cid: – porównujemy surowy tekst */ }
      const a = out.atts.find((x) => x.cid && x.cid.toLowerCase() === dec.toLowerCase());
      if (!a || !/^image\/(png|jpe?g|gif|webp)$/.test(a.type) || a.size > budget) return m;
      budget -= a.size; a.embedded = true;
      return `${q}data:${a.type};base64,${a.data.toString('base64')}`;
    });
  }
  const h = top || new Map();
  const d = Date.parse(h.get('date') || '');
  return {
    from: parseAddrs(h.get('from'))[0] || null, to: parseAddrs(h.get('to')), cc: parseAddrs(h.get('cc')), replyTo: parseAddrs(h.get('reply-to')),
    subject: decodeWords(h.get('subject') || ''), date: Number.isFinite(d) ? new Date(d).toISOString() : null,
    messageId: (h.get('message-id') || '').trim(), references: (h.get('references') || '').trim(),
    text: out.text || (out.html ? htmlToText(out.html) : ''), html: out.html, atts: out.atts,
  };
}
/** Nagłówki z listy (FROM TO SUBJECT DATE CONTENT-TYPE). */
export function headerSummary(buf) {
  const h = parseHeaders(buf || Buffer.alloc(0));
  const d = Date.parse(h.get('date') || '');
  const ct = parseParams(h.get('content-type') || 'text/plain').value;
  return { from: parseAddrs(h.get('from'))[0] || null, to: parseAddrs(h.get('to')), subject: decodeWords(h.get('subject') || ''), date: Number.isFinite(d) ? new Date(d).toISOString() : null, attach: ct === 'multipart/mixed' };
}

// ======================= MIME: budowa =======================
/** Słowo zakodowane, w kawałkach ≤ 45 bajtów, bez dzielenia znaków. */
export function encHeader(s) {
  s = String(s).replace(/[\r\n]+/g, ' ');
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const words = []; let cur = '';
  for (const ch of s) {
    if (Buffer.byteLength(cur + ch) > 45) { words.push(cur); cur = ''; }
    cur += ch;
  }
  if (cur) words.push(cur);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, 'utf8').toString('base64')}?=`).join('\r\n ');
}
export const fmtAddr = ({ name, email }) => {
  if (!name) return `<${email}>`;
  const n = /^[\x20-\x7e]*$/.test(name) ? `"${name.replace(/[\\"]/g, (c) => `\\${c}`)}"` : encHeader(name);
  return `${n} <${email}>`;
};
const b64lines = (buf) => buf.toString('base64').replace(/.{1,76}/g, '$&\r\n').trimEnd();
const pct = (s) => encodeURIComponent(s).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
/**
 * Wiadomość do wysłania: tekst (UTF-8) + załączniki. Zwraca nagłówki (do podpisu DKIM) i treść.
 * attachments: [{ name, type, data: Buffer }]
 */
export function buildMessage({ from, to = [], cc = [], replyTo = [], subject = '', text = '', html = '', inReplyTo = '', references = '', attachments = [], domain }) {
  const headers = [
    ['From', fmtAddr(from)],
    ['To', to.map(fmtAddr).join(',\r\n ') || 'undisclosed-recipients:;'],
    ...(cc.length ? [['Cc', cc.map(fmtAddr).join(',\r\n ')]] : []),
    ...(replyTo.length ? [['Reply-To', replyTo.map(fmtAddr).join(', ')]] : []),
    ['Subject', encHeader(subject)],
    ['Date', new Date().toUTCString().replace('GMT', '+0000')],
    ['Message-ID', `<${randomBytes(12).toString('hex')}@${domain}>`],
    ...(inReplyTo ? [['In-Reply-To', inReplyTo]] : []),
    ...(references ? [['References', references.replace(/\s+/g, '\r\n ')]] : []),
    ['MIME-Version', '1.0'],
  ];
  const b64t = (t) => b64lines(Buffer.from(String(t).replace(/\r?\n/g, '\r\n'), 'utf8'));
  // treść: sam tekst albo tekst + HTML (multipart/alternative – program pocztowy pokazuje wersję HTML)
  let textPart = ['Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64t(text)];
  if (html) {
    const ab = `a${randomBytes(12).toString('hex')}`;
    textPart = [`Content-Type: multipart/alternative; boundary="${ab}"`, '', `--${ab}`, ...textPart,
      `--${ab}`, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64t(html), `--${ab}--`, ''];
  }
  let body;
  if (!attachments.length) {
    const [ct, ...rest] = textPart;
    const [k, v] = ct.split(': ');
    headers.push([k, v]);
    if (!html) { headers.push(['Content-Transfer-Encoding', 'base64']); body = `${textPart[3]}\r\n`; }
    else body = rest.slice(1).join('\r\n');
  } else {
    const bd = `m${randomBytes(12).toString('hex')}`;
    headers.push(['Content-Type', `multipart/mixed; boundary="${bd}"`]);
    const parts = [`--${bd}`, ...textPart];
    for (const a of attachments) {
      const name = String(a.name || 'plik').replace(/[\r\n"\\]/g, '_').slice(0, 200);
      const ascii = name.replace(/[^\x20-\x7e]/g, '_');
      const type = /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(a.type || '') ? a.type : 'application/octet-stream';
      parts.push(`--${bd}`, `Content-Type: ${type}; name="${ascii}"`, 'Content-Transfer-Encoding: base64',
        `Content-Disposition: attachment; filename="${ascii}"${ascii !== name ? `; filename*=UTF-8''${pct(name)}` : ''}`, '', b64lines(a.data));
    }
    parts.push(`--${bd}--`, '');
    body = parts.join('\r\n');
  }
  return { headers, body };
}
/** Cytat do odpowiedzi: „> ” przed każdą linią. */
export const quoteText = (s) => String(s || '').replace(/\r/g, '').split('\n').map((l) => `> ${l}`).join('\n');

/** Hasło skrzynki w formacie SHA512-CRYPT ($6$, jak crypt(3)) – do pliku haseł Dovecota. Algorytm: U. Drepper, „Unix crypt using SHA-256 and SHA-512”. */
export function sha512crypt(password, salt = null, rounds = 100000) {
  const ITOA = './0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const H = (...parts) => { const h = createHash('sha512'); for (const p of parts) h.update(p); return h.digest(); };
  const K = Buffer.from(String(password), 'utf8');
  if (salt == null) salt = Array.from(randomBytes(16), (b) => ITOA[b & 63]).join('');
  const S = Buffer.from(String(salt).slice(0, 16), 'utf8');
  const custom = rounds !== 5000;
  rounds = Math.min(Math.max(rounds | 0, 1000), 999999999);
  const B = H(K, S, K);
  const a = [K, S];
  let n;
  for (n = K.length; n > 64; n -= 64) a.push(B);
  a.push(B.subarray(0, n));
  for (n = K.length; n > 0; n >>= 1) a.push(n & 1 ? B : K);
  const A = H(...a);
  const DP = H(...Array(K.length).fill(K));
  const P = Buffer.alloc(K.length); for (let i = 0; i < K.length; i++) P[i] = DP[i % 64];
  const DS = H(...Array(16 + A[0]).fill(S));
  const Sx = Buffer.alloc(S.length); for (let i = 0; i < S.length; i++) Sx[i] = DS[i % 64];
  let C = A;
  for (let r = 0; r < rounds; r++) {
    const h = createHash('sha512');
    h.update(r & 1 ? P : C);
    if (r % 3) h.update(Sx);
    if (r % 7) h.update(P);
    h.update(r & 1 ? C : P);
    C = h.digest();
  }
  let out = '';
  const enc = (b2, b1, b0, len) => { let w = (b2 << 16) | (b1 << 8) | b0; for (let i = 0; i < len; i++) { out += ITOA[w & 63]; w >>= 6; } };
  const T = [[0, 21, 42], [22, 43, 1], [44, 2, 23], [3, 24, 45], [25, 46, 4], [47, 5, 26], [6, 27, 48], [28, 49, 7], [50, 8, 29], [9, 30, 51], [31, 52, 10],
    [53, 11, 32], [12, 33, 54], [34, 55, 13], [56, 14, 35], [15, 36, 57], [37, 58, 16], [59, 17, 38], [18, 39, 60], [40, 61, 19], [62, 20, 41]];
  for (const [x, y, z] of T) enc(C[x], C[y], C[z], 4);
  enc(0, 0, C[63], 2);
  return `$6$${custom ? `rounds=${rounds}$` : ''}${S.toString('utf8')}$${out}`;
}

// ---------- wygląd e-maili Floorsio ----------
const escH = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FONT = 'Arial,Helvetica,sans-serif';
const INK = '#2b231d', MUTED = '#857a70', ORANGE = '#e0742b', PAPER = '#efe9e1', LINE = '#eee5dc';
const LOGO_URL = 'https://floorsio.pl/icon-192.png';
/**
 * Wspólny szablon e-maili z aplikacji: ciemny pasek z logo, biała karta, pomarańczowy przycisk, stopka.
 * Tabele i style w atrybutach – tak wyświetlają to poprawnie Gmail, Outlook i aplikacje w telefonach.
 */
export function mailLayout({ lang = 'pl', pre = '', title = '', body = '', button = null, after = '', foot = '' }) {
  const btn = button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 22px"><tr><td style="background:${ORANGE};border-radius:10px">`
    + `<a href="${escH(button.href)}" style="display:inline-block;padding:15px 28px;font:700 16px/1 ${FONT};color:#ffffff;text-decoration:none;border-radius:10px">${escH(button.label)}</a></td></tr></table>` : '';
  return `<!DOCTYPE html><html lang="${escH(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>${escH(title)}</title></head>`
    + `<body style="margin:0;padding:0;background:${PAPER};-webkit-text-size-adjust:100%">`
    + (pre ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escH(pre)}</div>` : '')
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER}"><tr><td align="center" style="padding:28px 12px">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden">`
    + `<tr><td style="background:${INK};padding:18px 28px"><table role="presentation" cellpadding="0" cellspacing="0"><tr>`
    + `<td style="vertical-align:middle"><img src="${LOGO_URL}" width="36" height="36" alt="" style="display:block;border:0;border-radius:9px"></td>`
    + `<td style="vertical-align:middle;padding-left:12px;font:700 20px/1 ${FONT};color:#ffffff">Floorsio</td></tr></table></td></tr>`
    + `<tr><td style="padding:32px 28px 6px;font:16px/1.6 ${FONT};color:${INK}">`
    + (title ? `<h1 style="margin:0 0 14px;font:700 24px/1.25 ${FONT};color:${INK}">${escH(title)}</h1>` : '')
    + body + btn + after + `</td></tr>`
    + (foot ? `<tr><td style="padding:18px 28px 26px;border-top:1px solid ${LINE};font:13px/1.55 ${FONT};color:${MUTED}">${foot}</td></tr>` : '')
    + `</table></td></tr></table></body></html>`;
}
const linkify = (escaped) => escaped
  .replace(/\bhttps?:\/\/[^\s<]+[^\s<.,;:!?)"']/g, (u) => `<a href="${u}" style="color:${ORANGE}">${u}</a>`)
  .replace(/(^|[\s(])([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})(?![^<]*<\/a>)/gi, (m, p, e) => `${p}<a href="mailto:${e}" style="color:${ORANGE}">${e}</a>`);
/**
 * Z odpowiedzi do klienta wycinamy wszystko, co wewnętrzne: dane techniczne zgłoszenia (blok „— Od: … Wersja: … Urządzenie: …”)
 * i linki do panelu administratora – nawet jeśli zostały w cytacie.
 */
export function stripInternal(text) {
  const L = String(text || '').replace(/\r/g, '').split('\n'); const out = []; let skip = false;
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (skip) { if (/^>/.test(l)) continue; skip = false; }
    if (/^>\s*—\s*$/.test(l) && /^>\s*Od: /.test(L[i + 1] || '')) { while (out.length && /^>\s*$/.test(out[out.length - 1])) out.pop(); skip = true; continue; }
    if (/\/admin\/(#|$|\s)|floorsio\.(pl|invalid)\/admin\b/.test(l)) continue;
    out.push(l);
  }
  return out.join('\n');
}

/**
 * Odpowiedź z panelu w HTML (treść karty): akapity, linki, podpis (po linii „-- ”), cytat („> ”).
 * Cytat poprzedzony linią kończącą się dwukropkiem („Twoja wiadomość z …:”) staje się ramką z oryginalną wiadomością.
 * Wersja tekstowa wiadomości zostaje bez zmian – to jej obraz.
 */
export function replyHtml(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const out = []; let para = [], quote = [], qHead = null, sig = null;
  const flushP = () => { if (para.length) out.push(`<p style="margin:0 0 14px">${para.map((l) => linkify(escH(l))).join('<br>')}</p>`); para = []; };
  const flushQ = () => {
    if (!quote.length) return;
    const inner = replyHtml(quote.join('\n')).replace(/^<div[^>]*>|<\/div>$/g, '');
    out.push(qHead
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:26px 0 8px;background:#faf6f1;border-radius:12px"><tr><td style="padding:16px 18px;font:14px/1.55 ${FONT};color:#5e554d">`
        + `<div style="font:700 13px/1.4 ${FONT};color:${MUTED};margin:0 0 8px">${escH(qHead.replace(/:\s*$/, ''))}</div>${inner.replace(/<p style="margin:0 0 14px">/g, '<p style="margin:0 0 10px">')}</td></tr></table>`
      : `<blockquote style="margin:0 0 14px;padding:2px 0 2px 14px;border-left:3px solid #f0c9ab;color:#6f665e">${inner}</blockquote>`);
    quote = []; qHead = null;
  };
  const flushS = () => {
    if (!sig) return;
    const [first = '', ...rest] = sig.filter((l, i, a) => l.trim() || (i > 0 && i < a.length - 1));
    out.push(`<div style="margin:22px 0 14px;padding-left:12px;border-left:3px solid ${ORANGE};font:14px/1.5 ${FONT};color:${MUTED}">`
      + `<b style="color:${INK};font-size:15px">${linkify(escH(first))}</b>${rest.map((l) => `<br>${linkify(escH(l))}`).join('')}</div>`);
    sig = null;
  };
  for (const l of lines) {
    if (sig) { if (l.trim() === '' && sig.length) { flushS(); continue; } sig.push(l); continue; }
    if (l === '-- ' || l === '--') { flushP(); flushQ(); sig = []; continue; }
    if (/^>/.test(l)) {
      if (!quote.length && para.length === 1 && /:\s*$/.test(para[0])) { qHead = para[0]; para = []; }
      flushP(); quote.push(l.replace(/^> ?/, '')); continue;
    }
    flushQ();
    if (l.trim() === '') flushP(); else para.push(l);
  }
  flushP(); flushQ(); flushS();
  return `<div style="font:16px/1.6 ${FONT};color:${INK}">${out.join('')}</div>`;
}

/** Cały e-mail z odpowiedzią: ten sam wygląd co pozostałe wiadomości Floorsio, bez niczego wewnętrznego. */
export function replyMail(text, { site = 'https://floorsio.pl', contact = 'contact@floorsio.pl' } = {}) {
  const pre = String(text || '').split('\n').filter((l) => l.trim() && !/^(>|-- ?$)/.test(l)).join(' ').slice(0, 110);
  const host = site.replace(/^https?:\/\//, '');
  return mailLayout({ pre, body: replyHtml(text),
    foot: `Floorsio · <a href="${escH(site)}" style="color:${MUTED}">${escH(host)}</a> · <a href="mailto:${escH(contact)}" style="color:${MUTED}">${escH(contact)}</a>` });
}

// e-mail z linkiem potwierdzającym (powitalny po rejestracji albo po zmianie adresu) – PL / UK / EN
const VT = {
  pl: { subW: 'Witaj w Floorsio – potwierdź adres e-mail', subC: 'Floorsio – potwierdź adres e-mail', pre: 'Jedno kliknięcie i konto jest gotowe.',
    hiW: (n) => (n ? `Witaj w Floorsio, ${n}!` : 'Witaj w Floorsio!'), hiC: 'Potwierdź adres e-mail',
    pW: (l) => `Konto <b>${l}</b> jest założone. Potwierdź jeszcze, że ten adres e-mail należy do Ciebie.`, pC: (l) => `Ten adres został dodany do konta <b>${l}</b> w Floorsio. Potwierdź, że należy do Ciebie.`,
    btn: 'Potwierdź adres e-mail', pend: 'Konto zacznie działać po kliknięciu przycisku powyżej. Niepotwierdzone konto usuniemy po 3 dniach.', valid: 'Link jest ważny 3 dni.',
    copy: 'Przycisk nie działa? Skopiuj ten adres do przeglądarki:', tipsH: 'Na dobry początek', guide: 'Cały poradnik krok po kroku',
    tips: ['Zmierz pomieszczenia – metry policzą się same.', 'Ułóż podłogę i sprawdź, ile paneli kupić.', 'Przygotuj wycenę i protokół dla klienta.'],
    ign: 'Jeśli to nie Ty – zignoruj tę wiadomość.', ignP: 'Jeśli to nie Ty – zignoruj tę wiadomość, a konto samo zniknie.', q: 'Masz pytanie? Napisz:', auto: 'Wiadomość wysłana automatycznie.' },
  uk: { subW: 'Вітаємо у Floorsio – підтвердіть адресу e-mail', subC: 'Floorsio – підтвердіть адресу e-mail', pre: 'Один клік – і акаунт готовий.',
    hiW: (n) => (n ? `Вітаємо у Floorsio, ${n}!` : 'Вітаємо у Floorsio!'), hiC: 'Підтвердіть адресу e-mail',
    pW: (l) => `Акаунт <b>${l}</b> створено. Підтвердіть, що ця адреса e-mail належить вам.`, pC: (l) => `Цю адресу додано до акаунта <b>${l}</b> у Floorsio. Підтвердіть, що вона належить вам.`,
    btn: 'Підтвердити адресу e-mail', pend: 'Акаунт запрацює після натискання кнопки вище. Непідтверджений акаунт буде видалено через 3 дні.', valid: 'Посилання дійсне 3 дні.',
    copy: 'Кнопка не працює? Скопіюйте цю адресу в браузер:', tipsH: 'Для початку', guide: 'Увесь порадник крок за кроком',
    tips: ['Виміряйте приміщення – метри порахуються самі.', 'Розкладіть підлогу й перевірте, скільки панелей купити.', 'Підготуйте кошторис і протокол для клієнта.'],
    ign: 'Якщо це були не ви – просто проігноруйте цей лист.', ignP: 'Якщо це були не ви – проігноруйте цей лист, і акаунт зникне сам.', q: 'Маєте питання? Пишіть:', auto: 'Лист надіслано автоматично.' },
  en: { subW: 'Welcome to Floorsio – please confirm your email', subC: 'Floorsio – confirm your email address', pre: 'One click and your account is ready.',
    hiW: (n) => (n ? `Welcome to Floorsio, ${n}!` : 'Welcome to Floorsio!'), hiC: 'Confirm your email address',
    pW: (l) => `Your account <b>${l}</b> has been created. Please confirm that this email address is yours.`, pC: (l) => `This address was added to the Floorsio account <b>${l}</b>. Please confirm that it is yours.`,
    btn: 'Confirm email address', pend: 'Your account starts working once you click the button above. Unconfirmed accounts are deleted after 3 days.', valid: 'The link is valid for 3 days.',
    copy: 'Button not working? Copy this address into your browser:', tipsH: 'To get started', guide: 'The full step-by-step guide',
    tips: ['Measure the rooms – the square metres add up automatically.', 'Lay out the floor and see how many panels to buy.', 'Prepare a quote and a handover report for your client.'],
    ign: 'If this wasn’t you, just ignore this email.', ignP: 'If this wasn’t you, ignore this email and the account will disappear on its own.', q: 'Questions? Write to', auto: 'This email was sent automatically.' },
};
export const mailLang = (l) => (VT[l] ? l : l === 'de' ? 'en' : 'pl'); // niemiecka aplikacja: e-maile po angielsku
/** Treść e-maila z linkiem potwierdzającym: { subject, text, html }. welcome – zaraz po rejestracji; pending – konto czeka na potwierdzenie. */
export function verifyMail({ lang = 'pl', name = '', login, link, welcome = true, pending = false, site, contact }) {
  const T = VT[mailLang(lang)];
  const hi = welcome ? T.hiW(name) : T.hiC;
  const lead = (welcome ? T.pW : T.pC)(escH(login));
  const note = pending ? T.pend : T.valid;
  const strip = (h) => h.replace(/<[^>]+>/g, '');
  const guideUrl = `${site}/poradnik.html${mailLang(lang) === 'pl' ? '' : `?lang=${mailLang(lang)}`}`;
  const text = [hi, '', strip(lead), '', `${T.btn}:`, link, '', note, ...(welcome ? ['', `${T.tipsH}:`, ...T.tips.map((x) => `• ${x}`), `${T.guide}: ${guideUrl}`] : []),
    '', pending ? T.ignP : T.ign, `${T.q} ${contact}`, '', `Floorsio · ${site}`, T.auto].join('\n');
  const html = mailLayout({
    lang: mailLang(lang), pre: T.pre, title: hi,
    body: `<p style="margin:0">${lead}</p>`,
    button: { href: link, label: T.btn },
    after: `<p style="margin:0 0 18px;color:${INK}">${escH(note)}</p>`
      + `<p style="margin:0 0 24px;font-size:13px;line-height:1.5;color:${MUTED}">${escH(T.copy)}<br><a href="${escH(link)}" style="color:${ORANGE};word-break:break-all">${escH(link)}</a></p>`
      + (welcome ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;background:#faf6f1;border-radius:12px"><tr><td style="padding:18px 20px">`
        + `<div style="font:700 15px/1.3 ${FONT};color:${INK};margin:0 0 8px">${escH(T.tipsH)}</div>`
        + T.tips.map((x) => `<div style="font:14px/1.5 ${FONT};color:${INK};padding:3px 0 3px 18px;position:relative"><span style="color:${ORANGE};font-weight:700;margin-left:-18px;display:inline-block;width:18px">›</span>${escH(x)}</div>`).join('')
        + `<div style="font:700 14px/1.5 ${FONT};padding:10px 0 0"><a href="${escH(guideUrl)}" style="color:${ORANGE}">${escH(T.guide)}</a></div>`
        + `</td></tr></table>` : ''),
    foot: `${escH(pending ? T.ignP : T.ign)}<br>${escH(T.q)} <a href="mailto:${escH(contact)}" style="color:${ORANGE}">${escH(contact)}</a><br>`
      + `<a href="${escH(site)}" style="color:${MUTED}">Floorsio</a> · ${escH(T.auto)}`,
  });
  return { subject: welcome ? T.subW : T.subC, text, html };
}
const VP = {
  pl: { ok: 'Adres e-mail potwierdzony', okP: 'Konto jest aktywne. Wróć do aplikacji – możesz zaczynać.', okS: 'Możesz zamknąć tę stronę.',
    bad: 'Link jest nieważny albo już użyty', badS: 'Nowy link wyślesz w aplikacji przyciskiem „Wyślij link ponownie”.', open: 'Otwórz Floorsio' },
  uk: { ok: 'Адресу e-mail підтверджено', okP: 'Акаунт активний. Поверніться до застосунку – можна починати.', okS: 'Цю сторінку можна закрити.',
    bad: 'Посилання недійсне або вже використане', badS: 'Нове посилання можна надіслати в застосунку кнопкою «Надіслати посилання ще раз».', open: 'Відкрити Floorsio' },
  en: { ok: 'Email address confirmed', okP: 'Your account is active. Go back to the app and get started.', okS: 'You can close this page.',
    bad: 'This link is invalid or has already been used', badS: 'You can send a new link in the app with “Send the link again”.', open: 'Open Floorsio' },
};
/** Strona po kliknięciu linku z e-maila. */
export function verifyPage({ lang = 'pl', ok, pending = false }) {
  const L = mailLang(lang), T = VP[L];
  return `<!DOCTYPE html><html lang="${L}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Floorsio</title>`
    + `<body style="margin:0;font:16px/1.6 system-ui,${FONT};color:${INK};background:${PAPER};display:grid;place-items:center;min-height:100vh">`
    + `<main style="max-width:420px;margin:24px;background:#fff;border-radius:18px;overflow:hidden;box-shadow:0 10px 30px rgba(43,35,29,.12);text-align:center">`
    + `<div style="background:${INK};padding:22px"><img src="/icon-192.png" width="48" height="48" alt="Floorsio" style="border-radius:12px"></div>`
    + `<div style="padding:26px 28px 30px"><div style="font-size:40px;line-height:1;color:${ok ? '#2f9e5b' : ORANGE}">${ok ? '✓' : '!'}</div>`
    + `<h1 style="font-size:22px;line-height:1.3;margin:12px 0 8px">${escH(ok ? T.ok : T.bad)}</h1>`
    + `<p style="margin:0 0 22px;color:${MUTED}">${escH(ok ? (pending ? T.okP : T.okS) : T.badS)}</p>`
    + `<a href="/app/" style="display:inline-block;background:${ORANGE};color:#fff;text-decoration:none;font-weight:700;padding:13px 24px;border-radius:10px">${escH(T.open)}</a></div></main>`;
}
