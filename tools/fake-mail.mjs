// Udawany serwer poczty do testów i podglądu panelu: IMAP + SMTP po TLS z własnym certyfikatem (tylko lokalnie).
import { createServer } from 'node:tls';
import { generateKeyPairSync, sign, randomBytes } from 'node:crypto';
import { parseMessage } from '../server/mailbox.mjs';

// ---------- certyfikat dla „localhost” (DER składany ręcznie) ----------
function der(tag, ...parts) {
  const body = Buffer.concat(parts.map((p) => (Buffer.isBuffer(p) ? p : Buffer.from(p))));
  const n = body.length;
  const len = n < 128 ? Buffer.from([n]) : n < 256 ? Buffer.from([0x81, n]) : Buffer.from([0x82, n >> 8, n & 255]);
  return Buffer.concat([Buffer.from([tag]), len, body]);
}
const seq = (...p) => der(0x30, ...p);
const oid = (s) => { const a = s.split('.').map(Number); const out = [a[0] * 40 + a[1]]; for (const v of a.slice(2)) { const b = []; let x = v; do { b.unshift(x & 127); x >>= 7; } while (x); for (let i = 0; i < b.length - 1; i++) b[i] |= 128; out.push(...b); } return der(0x06, Buffer.from(out)); };
const utc = (d) => der(0x17, Buffer.from(d.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
export function makeCert() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const name = seq(der(0x31, seq(oid('2.5.4.3'), der(0x0c, Buffer.from('localhost')))));
  const alg = seq(oid('1.2.840.113549.1.1.11'), der(0x05));
  const ext = der(0xa3, seq(
    seq(oid('2.5.29.17'), der(0x04, seq(der(0x82, Buffer.from('localhost')), der(0x87, Buffer.from([127, 0, 0, 1]))))),
    seq(oid('2.5.29.19'), der(0x01, Buffer.from([0xff])), der(0x04, seq(der(0x01, Buffer.from([0xff]))))),
  ));
  const tbs = seq(der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, Buffer.concat([Buffer.from([1]), randomBytes(8)])), alg, name,
    seq(utc(new Date(Date.now() - 864e5)), utc(new Date(Date.now() + 864e5))), name, publicKey.export({ type: 'spki', format: 'der' }), ext);
  const cert = seq(tbs, alg, der(0x03, Buffer.concat([Buffer.from([0]), sign('sha256', tbs, privateKey)])));
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').replace(/.{1,64}/g, '$&\n')}-----END CERTIFICATE-----\n` };
}

// ---------- wiadomości testowe ----------
const CRLF = (s) => s.replace(/\r?\n/g, '\r\n');
export const iso2 = Buffer.from([0xaf, 0xf3, 0xb3, 0x74, 0x61, 0x20, 0xb1]); // „Żółta ą” w ISO-8859-2
export const M1 = Buffer.concat([Buffer.from(CRLF(`From: =?UTF-8?B?SmFuIEtvd2Fsc2tp?= <jan@example.com>
To: contact@floorsio.pl
Subject: =?UTF-8?B?WmFweXRhbmllIG8gcGFu?= =?UTF-8?B?ZWxlIMW8w7PFgnRl?=
Date: Mon, 07 Dec 2026 10:15:00 +0100
Message-ID: <m1@example.com>
Content-Type: text/plain; charset=iso-8859-2
Content-Transfer-Encoding: quoted-printable

Dzie=F1 dobry, cena za =3D 50 z=B3?
`), 'latin1')]);
export const pngData = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export const M2 = Buffer.from(CRLF(`From: "Nowak, Anna" <anna@example.org>
To: contact@floorsio.pl, "Biuro" <biuro@example.org>
Cc: kopia@example.org
Subject: =?ISO-8859-2?Q?Zdj=EAcia_pod=B3ogi?=
Date: Tue, 08 Dec 2026 09:00:00 +0000
Message-ID: <m2@example.org>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="XX"

--XX
Content-Type: multipart/related; boundary="YY"

--YY
Content-Type: text/html; charset=utf-8
Content-Transfer-Encoding: base64

${Buffer.from('<p>Zdjęcie <b>poniżej</b>:</p><img src="cid:foto1@x"><script>alert(1)</script>').toString('base64')}
--YY
Content-Type: image/png
Content-Transfer-Encoding: base64
Content-ID: <foto1@x>

${pngData.toString('base64')}
--YY--
--XX
Content-Type: application/pdf; name="=?UTF-8?B?b2ZlcnRhLnBkZg==?="
Content-Disposition: attachment; filename*=UTF-8''wycena%20%C5%82azienka.pdf
Content-Transfer-Encoding: base64

${Buffer.from('%PDF-1.4 test').toString('base64')}
--XX--
`));

// ---------- udawany serwer IMAP ----------
export const folders = [
  { path: 'INBOX', flags: [], msgs: [] }, { path: 'Sent', flags: ['\\Sent'], msgs: [] }, { path: 'Trash', flags: ['\\Trash'], msgs: [] },
  { path: 'Junk', flags: ['\\Junk'], msgs: [] }, { path: 'Wa&AXw-ne', flags: [], msgs: [] },
];
let nextUid = 1;
export const addMsg = (path, raw, flags = []) => folders.find((f) => f.path === path).msgs.push({ uid: nextUid++, raw, flags: new Set(flags) });
addMsg('INBOX', M1, ['\\Seen']); addMsg('INBOX', M2);
export const PASS = 'Tajne"hasło\\1';
export const imapLog = [];
export function imapServer(tlsOpts) {
  return createServer(tlsOpts, (sock) => {
    let buf = Buffer.alloc(0), sel = null, need = null, partial = null;
    const w = (s) => sock.write(s);
    w('* OK test IMAP gotowy\r\n');
    const lit = (b) => Buffer.concat([Buffer.from(`{${b.length}}\r\n`), b]);
    const strOf = (t) => (t.startsWith('"') ? t.slice(1, -1).replace(/\\(.)/g, '$1') : t);
    const handle = (line, lits) => {
      imapLog.push(line);
      const m = line.match(/^(\S+) (UID )?(\S+) ?(.*)$/); if (!m) return;
      const [, tag, uidp, cmdRaw, rest] = m; const cmd = cmdRaw.toUpperCase();
      const okk = (t = 'gotowe') => w(`${tag} OK ${t}\r\n`);
      const fld = (n) => folders.find((f) => f.path === n);
      const argStr = (i) => { const parts = rest.match(/"(?:[^"\\]|\\.)*"|\0L\d+\0|\S+/g) || []; const p = parts[i] || ''; return p.startsWith('\0L') ? lits[+p.slice(2, -1)].toString('utf8') : strOf(p); };
      if (cmd === 'LOGIN') { if (['contact@floorsio.pl', 'contact@floorsio.invalid'].includes(argStr(0)) && argStr(1) === PASS) okk('zalogowano'); else w(`${tag} NO [AUTHENTICATIONFAILED] złe hasło\r\n`); return; }
      if (cmd === 'CAPABILITY') { w('* CAPABILITY IMAP4rev1 MOVE UIDPLUS\r\n'); return okk(); }
      if (cmd === 'LOGOUT') { w('* BYE\r\n'); okk(); return sock.end(); }
      if (cmd === 'LIST') { for (const f of folders) w(`* LIST (${['\\HasNoChildren', ...f.flags].join(' ')}) "/" "${f.path}"\r\n`); return okk(); }
      if (cmd === 'STATUS') { const f = fld(argStr(0)); if (!f) return w(`${tag} NO brak\r\n`); w(`* STATUS "${f.path}" (MESSAGES ${f.msgs.length} UNSEEN ${f.msgs.filter((x) => !x.flags.has('\\Seen')).length})\r\n`); return okk(); }
      if (cmd === 'SELECT') { sel = fld(argStr(0)); if (!sel) return w(`${tag} NO brak\r\n`); w(`* ${sel.msgs.length} EXISTS\r\n* OK [UIDVALIDITY 1]\r\n`); return okk('[READ-WRITE]'); }
      if (cmd === 'CREATE') { folders.push({ path: argStr(0), flags: [], msgs: [] }); return okk(); }
      if (cmd === 'APPEND') { const f = fld(argStr(0)); const fl = (rest.match(/\(([^)]*)\)/) || [, ''])[1].split(' ').filter(Boolean); addMsg(f.path, lits[0], fl); return okk('[APPENDUID 1 1]'); }
      if (uidp && cmd === 'SEARCH') {
        let list = sel.msgs;
        const tm = rest.match(/TEXT (.*)$/);
        if (tm) { const q = tm[1].startsWith('\0L') ? lits[0].toString('utf8') : strOf(tm[1]); list = list.filter((x) => { const p = parseMessage(x.raw); return `${p.subject} ${p.text} ${p.from?.email}`.toLowerCase().includes(q.toLowerCase()); }); }
        w(`* SEARCH ${list.map((x) => x.uid).join(' ')}\r\n`); return okk();
      }
      if (uidp && cmd === 'FETCH') {
        const [set, ...items] = rest.split(' '); const it = items.join(' ');
        const uids = set.split(',').map(Number);
        sel.msgs.filter((x) => uids.includes(x.uid)).forEach((x, i) => {
          const parts = [Buffer.from(`* ${i + 1} FETCH (UID ${x.uid} FLAGS (${[...x.flags].join(' ')}) RFC822.SIZE ${x.raw.length} INTERNALDATE "07-Dec-2026 10:15:00 +0100"`)];
          if (/HEADER\.FIELDS/.test(it)) { const end = x.raw.indexOf('\r\n\r\n'); parts.push(Buffer.from(' BODY[HEADER.FIELDS (FROM TO SUBJECT DATE CONTENT-TYPE)] '), lit(x.raw.subarray(0, end + 4))); }
          else if (/BODY\.PEEK\[\]/.test(it)) parts.push(Buffer.from(' BODY[] '), lit(x.raw));
          parts.push(Buffer.from(')\r\n')); w(Buffer.concat(parts));
        });
        return okk();
      }
      if (uidp && cmd === 'STORE') { const [u, op, ...fl] = rest.split(' '); const x = sel.msgs.find((y) => y.uid === +u); const flags = fl.join(' ').replace(/[()]/g, '').split(' '); if (x) for (const f of flags) op.startsWith('+') ? x.flags.add(f) : x.flags.delete(f); return okk(); }
      if (uidp && cmd === 'MOVE') { const [u] = rest.split(' '); const dest = fld(argStr(1)); const i = sel.msgs.findIndex((y) => y.uid === +u); if (i >= 0) dest.msgs.push(sel.msgs.splice(i, 1)[0]); return okk(); }
      if (uidp && cmd === 'EXPUNGE') { sel.msgs = sel.msgs.filter((y) => !y.flags.has('\\Deleted')); return okk(); }
      w(`${tag} BAD nieznane polecenie\r\n`);
    };
    let lits = [];
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (need) { if (buf.length < need) return; partial += `\0L${lits.length}\0`; lits.push(buf.subarray(0, need)); buf = buf.subarray(need); need = null; continue; }
        const nl = buf.indexOf('\r\n'); if (nl < 0) return;
        const line = buf.toString('utf8', 0, nl); buf = buf.subarray(nl + 2);
        const full = (partial ?? '') + line;
        const lm = line.match(/\{(\d+)\}$/);
        if (lm) { partial = full.slice(0, -lm[0].length); need = +lm[1]; w('+ dalej\r\n'); continue; }
        const l = lits; partial = null; lits = [];
        handle(full, l);
      }
    });
    sock.on('error', () => {});
  });
}
// ---------- udawany serwer SMTP (port jak 465: od razu TLS) ----------
export const smtpGot = [];
/** smtpFail.on = true – serwer odrzuca adresata (550), jak Gmail przy liście Spamhaus. */
export const smtpFail = { on: false };
export function smtpServer(tlsOpts) {
  return createServer(tlsOpts, (sock) => {
    let buf = '', data = false, cur = { rcpt: [], auth: null, from: null, msg: '' };
    sock.write('220 test SMTP\r\n');
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, nl); buf = buf.slice(nl + 2);
        if (data) { if (line === '.') { data = false; smtpGot.push(cur); cur = { rcpt: [], auth: cur.auth, from: null, msg: '' }; sock.write('250 2.0.0 przyjęto\r\n'); } else cur.msg += `${line.replace(/^\.\./, '.')}\r\n`; continue; }
        const c = line.slice(0, 4).toUpperCase();
        if (c === 'EHLO') sock.write('250-test\r\n250 AUTH PLAIN\r\n');
        else if (c === 'AUTH') { const [, u, p] = Buffer.from(line.split(' ')[2], 'base64').toString('utf8').split('\0'); cur.auth = u; sock.write(p === PASS ? '235 ok\r\n' : '535 złe hasło\r\n'); }
        else if (c === 'MAIL') { cur.from = line; sock.write('250 ok\r\n'); }
        else if (c === 'RCPT') { if (smtpFail.on) { sock.write('550 5.7.1 odrzucone (test)\r\n'); return; } cur.rcpt.push(line.match(/<([^>]+)>/)[1]); sock.write('250 ok\r\n'); }
        else if (c === 'DATA') { data = true; sock.write('354 dalej\r\n'); }
        else if (c === 'QUIT') { sock.write('221 pa\r\n'); sock.end(); }
        else sock.write('500 ?\r\n');
      }
    });
    sock.on('error', () => {});
  });
}

