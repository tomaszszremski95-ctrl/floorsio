// Test skrzynki w panelu i zgłoszeń uwag: node tools/test-mail.mjs
// Udawany serwer IMAP + SMTP (TLS z własnym certyfikatem) i wiadomości z polskimi znakami w różnych kodowaniach.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deriveKeys } from '../src/vault.js';
import { parseMessage, decodeWords, parseAddrs, buildMessage, headerSummary, decodeMUtf7, sha512crypt, stripInternal, replyMail } from '../server/mailbox.mjs';

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK  ' : 'BŁĄD'} ${msg}`); if (!cond) fails++; };

import { makeCert, imapServer, smtpServer, iso2, M1, M2, folders, PASS, imapLog, smtpGot, smtpFail } from './fake-mail.mjs';

// ---------- 1. odczyt MIME bez serwera ----------
const p1 = parseMessage(M1);
ok(p1.subject === 'Zapytanie o panele żółte', `temat z dwóch słów UTF-8: „${p1.subject}”`);
ok(p1.from.name === 'Jan Kowalski' && p1.from.email === 'jan@example.com', 'nadawca z zakodowaną nazwą');
ok(p1.text.trim() === 'Dzień dobry, cena za = 50 zł?', `ISO-8859-2 + quoted-printable: „${p1.text.trim()}”`);
const p2 = parseMessage(M2);
ok(p2.subject === 'Zdjęcia podłogi', `temat ISO-8859-2/Q: „${p2.subject}”`);
ok(p2.to.length === 2 && p2.cc[0].email === 'kopia@example.org' && parseAddrs('"Nowak, Anna" <anna@example.org>')[0].name === 'Nowak, Anna', 'adresy z przecinkiem w nazwie');
ok(p2.html.includes('data:image/png;base64,') && !p2.html.includes('cid:'), 'obrazek cid: wstawiony do treści');
ok(p2.text.includes('Zdjęcie poniżej'), 'tekst z HTML do cytowania');
const pdf = p2.atts.find((a) => a.type === 'application/pdf');
ok(pdf && pdf.name === 'wycena łazienka.pdf' && pdf.data.toString() === '%PDF-1.4 test', `załącznik z nazwą RFC 2231: „${pdf?.name}”`);
ok(p2.atts.find((a) => a.type === 'image/png')?.embedded === true, 'obrazek z treści nie jest na liście załączników');
ok(decodeWords('=?utf-8?q?Gr=C3=BC=C3=9F_Gott?= i =?UTF-8?B?xbvDs8WCdw==?=') === 'Grüß Gott i Żółw', 'słowa Q i B');
ok(decodeMUtf7('Wa&AXw-ne') === 'Ważne', 'nazwa folderu w zmodyfikowanym UTF-7');
ok(new TextDecoder('iso-8859-2').decode(iso2) === 'Żółta ą', 'TextDecoder zna ISO-8859-2 (pełne ICU)');
const built = buildMessage({ from: { name: 'Floorsio', email: 'contact@floorsio.pl' }, to: [{ name: 'Józef Żuraw', email: 'jz@example.com' }], subject: 'Odpowiedź w sprawie montażu podłogi w łazience i przedpokoju – termin', text: 'Treść\nz ą', attachments: [{ name: 'plan łazienki.pdf', type: 'application/pdf', data: Buffer.from('x') }], domain: 'floorsio.pl' });
const back = parseMessage(Buffer.from(built.headers.map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n' + built.body));
ok(back.subject === 'Odpowiedź w sprawie montażu podłogi w łazience i przedpokoju – termin' && back.to[0].name === 'Józef Żuraw', 'zbudowana wiadomość czyta się z powrotem (temat, adresat)');
ok(back.text.replace(/\r/g, '') === 'Treść\nz ą' && back.atts[0]?.name === 'plan łazienki.pdf', 'treść i załącznik po drodze w obie strony');
ok(built.headers.every(([, v]) => v.split('\r\n').every((l) => l.length <= 78)), 'długie nagłówki zawinięte');
ok(headerSummary(M2.subarray(0, M2.indexOf('\r\n\r\n'))).attach === true, 'lista: spinacz przy multipart/mixed');
// odpowiedź do klienta: bez danych technicznych zgłoszenia i bez linku do panelu
const fbReply = 'Wszystko poprawione.\n\n-- \nFloorsio\nhttps://floorsio.pl\n\nTwoja wiadomość z 13 grudnia 2026 10:13:\n> Nie działa wydruk\n> \n> —\n> Od: klient@example.com (konto: jan)\n> Skąd: aplikacja · start\n> Wersja: 2.18 www\n> Urządzenie: Mozilla/5.0\n> Wszystkie zgłoszenia: https://floorsio.pl/admin/#/zgloszenia';
const cleaned = stripInternal(fbReply);
ok(cleaned.includes('> Nie działa wydruk') && !/Od: |Wersja:|Urządzenie:|\/admin/.test(cleaned) && cleaned.includes('Wszystko poprawione.'), 'odpowiedź: cytat bez danych technicznych i linku do panelu');
const rm = replyMail(cleaned);
ok(rm.includes('Twoja wiadomość z 13 grudnia 2026 10:13') && rm.includes('Nie działa wydruk') && rm.includes('icon-192.png') && !rm.includes('/admin') && !rm.includes('&gt; '), 'odpowiedź: szablon Floorsio z ramką „Twoja wiadomość”');

// ---------- 2. przez API serwera ----------
const dir = mkdtempSync(join(tmpdir(), 'monter-mail-'));
const { key, cert } = makeCert();
writeFileSync(join(dir, 'ca.pem'), cert);
const IMAP_PORT = 19993, SMTP_PORT = 19465, PORT = 3992;
const im = imapServer({ key, cert }).listen(IMAP_PORT, '127.0.0.1');
const sm = smtpServer({ key, cert }).listen(SMTP_PORT, '127.0.0.1');
const usersFile = join(dir, 'mail-users'); writeFileSync(usersFile, ''); // plik haseł „Dovecota” (własny serwer poczty)
const srv = spawn(process.execPath, ['server/monter-api.mjs', '--data', dir, '--port', String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, NODE_EXTRA_CA_CERTS: join(dir, 'ca.pem'), MONTER_WEB: join(dir, 'web'), MONTER_MAIL_DOMAIN: 'floorsio.invalid', MONTER_MX_TEST: `127.0.0.1:${SMTP_PORT}`, MONTER_MAIL_USERS: usersFile, MONTER_LOCAL_IMAP: `127.0.0.1:${IMAP_PORT}` } });
await new Promise((r) => srv.stdout.on('data', (d) => { if (String(d).includes('Monter API')) r(); }));
const B = `http://127.0.0.1:${PORT}/api`;
const call = async (path, { method = 'GET', body, token, xf = true } = {}) => {
  const r = await fetch(B + path, { method, headers: { ...(xf ? { 'x-floorio': '2' } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, j: await r.json().catch(() => null) };
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const code = readFileSync(join(dir, 'setup-code.txt'), 'utf8').trim();
  let r = await call('/register', { method: 'POST', body: { login: 'szef', auth: (await deriveKeys('szef', 'TajneHaslo1')).auth, setupCode: code } });
  const T = r.j.token;
  r = await call('/register', { method: 'POST', body: { login: 'ola', auth: (await deriveKeys('ola', 'HasloOli12')).auth } });
  const U = r.j?.token;

  // zgłoszenie bez skrzynki: zapis + próba wysłania e-mailem
  r = await call('/feedback', { method: 'POST', body: { text: 'Przycisk drukuj nie działa', email: 'zly adres', where: 'www' }, xf: false });
  ok(r.status === 400, 'zgłoszenie: zły e-mail odrzucony');
  r = await call('/feedback', { method: 'POST', body: { text: 'Na stronie literówka w cenniku', where: 'www', page: '/', website: '' }, xf: false });
  ok(r.status === 200, 'zgłoszenie ze strony (bez logowania, bez nagłówka aplikacji)');
  r = await call('/feedback', { method: 'POST', body: { text: 'bot', website: 'http://spam' }, xf: false });
  r = await call('/admin/feedback', { token: T });
  ok(r.j.items.length === 1 && r.j.items[0].where === 'www' && !JSON.stringify(r.j).includes('spam'), 'zgłoszenia: zapisane, pułapka na boty działa');
  r = await call('/admin/notify', { token: T });
  ok(r.j.feedback === 1 && r.j.mail === null && r.j.mailbox === false, 'licznik do dzwonka: 1 zgłoszenie, brak skrzynki');
  r = await call('/admin/notify', { token: U });
  ok(r.status === 403, 'licznik tylko dla administratora');

  // ustawienie skrzynki
  const cfg = { email: 'contact@floorsio.invalid', name: 'Floorsio', imapHost: '127.0.0.1', imapPort: IMAP_PORT, user: 'contact@floorsio.pl' };
  r = await call('/admin/inbox/config', { method: 'PUT', token: T, body: { ...cfg, email: 'kontakt@gmail.com', pass: PASS } });
  ok(r.status === 400 && /domenie/.test(r.j.error), 'skrzynka spoza domeny serwera odrzucona (SPF/DKIM)');
  r = await call('/admin/inbox/config', { method: 'PUT', token: T, body: { ...cfg, pass: 'zle' } });
  ok(r.status === 400 && /hasło|Logowanie/i.test(r.j.error), `złe hasło skrzynki: „${r.j?.error}”`);
  ok(!existsSync(join(dir, 'mailbox.json')), 'nieudane połączenie niczego nie zapisuje');
  r = await call('/admin/inbox/config', { method: 'PUT', token: T, body: { ...cfg, pass: PASS } });
  ok(r.status === 200 && r.j.config.hasPass && !JSON.stringify(r.j).includes('hasło'), 'skrzynka ustawiona (hasło z polskimi znakami i cudzysłowem), hasło nie wraca');
  ok(imapLog.some((l) => /LOGIN .*\0L\d\0/.test(l)), 'hasło z polskimi znakami wysłane jako literał IMAP');
  if (process.platform !== 'win32') ok((statSync(join(dir, 'mailbox.json')).mode & 0o777) === 0o600, 'mailbox.json tylko dla właściciela');
  r = await call('/admin/inbox', { token: T });
  ok(r.j.contact === 'contact@floorsio.invalid' && r.j.config.imapPort === IMAP_PORT && !('smtpHost' in r.j.config) && !('forApp' in r.j.config), 'konfiguracja odczytana (bez ustawień wysyłki przez OVH)');

  r = await call('/admin/inbox/folders', { token: T });
  const roles = Object.fromEntries((r.j.folders || []).map((f) => [f.role || f.name, f]));
  ok(roles.inbox?.total === 2 && roles.inbox.unseen === 1 && roles.sent && roles.trash && roles.junk && roles['Ważne'], 'foldery z rolami i licznikami (także „Ważne”)');
  r = await call('/admin/inbox/list?folder=INBOX', { token: T });
  ok(r.j.total === 2 && r.j.messages[0].uid === 2 && r.j.messages[0].subject === 'Zdjęcia podłogi' && !r.j.messages[0].seen && r.j.messages[0].attach, 'lista: najnowsze pierwsze, temat, nieprzeczytana, spinacz');
  ok(r.j.messages[1].from.name === 'Jan Kowalski' && r.j.messages[1].seen, 'lista: nadawca i przeczytana');
  r = await call('/admin/inbox/list?folder=INBOX&q=' + encodeURIComponent('żółte'), { token: T });
  ok(r.j.total === 1 && r.j.messages[0].uid === 1, 'szukanie z polskimi znakami (literał UTF-8)');
  r = await call('/admin/inbox/msg?folder=INBOX&uid=2', { token: T });
  ok(r.j.subject === 'Zdjęcia podłogi' && r.j.atts.length === 1 && r.j.atts[0].name === 'wycena łazienka.pdf' && !('data' in r.j.atts[0]), 'wiadomość: treść i lista załączników (bez danych)');
  ok(r.j.html.includes('<script>'), 'HTML wraca surowy – panel pokazuje go w piaskownicy (bez skryptów)');
  r = await call('/admin/notify?fresh=1', { token: T });
  ok(r.j.mail === 0, 'po otwarciu wiadomość przeczytana – dzwonek: 0 nowych maili');
  r = await call('/admin/inbox/att?folder=INBOX&uid=2&id=' + pdf.id, { token: T });
  ok(Buffer.from(r.j.data, 'base64').toString() === '%PDF-1.4 test' && r.j.name === 'wycena łazienka.pdf', 'pobranie załącznika');
  r = await call('/admin/inbox/flag', { method: 'POST', token: T, body: { folder: 'INBOX', uid: 2, seen: false, flagged: true } });
  r = await call('/admin/inbox/list?folder=INBOX', { token: T });
  ok(!r.j.messages[0].seen && r.j.messages[0].flagged, 'oznacz jako nieprzeczytana + gwiazdka');
  r = await call('/admin/inbox/msg?folder=INBOX&uid=abc', { token: T });
  ok(r.status === 400, 'zły numer wiadomości odrzucony');
  r = await call('/admin/inbox/list?folder=' + encodeURIComponent('INBOX"\r\nA1 DELETE INBOX'), { token: T });
  ok(r.status === 400, 'wstrzyknięcie polecenia przez nazwę folderu zablokowane');

  // odpowiedź z załącznikiem + ukryta kopia
  r = await call('/admin/inbox/send', { method: 'POST', token: T, body: { to: 'Anna <anna@example.org>', cc: '', bcc: 'ukryty@example.com', subject: 'Re: Zdjęcia podłogi', text: 'Dziękuję!\n\n> Zdjęcie', reply: { folder: 'INBOX', uid: 2 }, attachments: [{ name: 'oferta ą.txt', type: 'text/plain', data: Buffer.from('oferta').toString('base64') }] } });
  ok(r.status === 200 && r.j.saved, `wysłano odpowiedź i zapisano w Wysłanych (${r.j?.error || 'ok'})`);
  const [s1, sent] = smtpGot.slice(-2);
  ok(s1 && sent && !s1.auth && !sent.auth && s1.rcpt.join(',') === 'anna@example.org' && sent.rcpt.join(',') === 'ukryty@example.com' && sent.msg === s1.msg,
    'wysyłka z naszego serwera (bez logowania do OVH), osobno do każdej domeny, ukryta kopia dostaje to samo');
  ok(/<contact@floorsio\.invalid>/.test(sent?.from || ''), `nadawca koperty = adres skrzynki (${sent?.from})`);
  const sm1 = sent ? parseMessage(Buffer.from(sent.msg)) : {};
  ok(sm1.subject === 'Re: Zdjęcia podłogi' && !/^Bcc:/mi.test(sent?.msg || '') && /^In-Reply-To: <m2@example.org>/m.test(sent?.msg || '') && /^DKIM-Signature:/m.test(sent?.msg || ''), 'wysłana: temat, wątek (In-Reply-To), podpis DKIM, bez nagłówka Bcc');
  ok(sm1.atts?.[0]?.name === 'oferta ą.txt', 'wysłana: załącznik z polską nazwą');
  ok(sm1.text?.startsWith('Dziękuję!') && /<blockquote[^>]*>[\s\S]*Zdjęcie/.test(sm1.html || '') && /multipart\/alternative/.test(sent?.msg || ''), 'odpowiedź: tekst + HTML (cytat jako blok)');
  const sentBox = folders.find((f) => f.path === 'Sent').msgs.at(-1);
  ok(sentBox && /^Bcc: <ukryty@example.com>/m.test(sentBox.raw.toString()) && sentBox.flags.has('\\Seen'), 'kopia w Wysłanych pokazuje ukrytą kopię');
  ok(folders[0].msgs.find((x) => x.uid === 2).flags.has('\\Answered'), 'oryginał oznaczony jako „odpowiedziano”');
  // przekazanie z oryginalnym załącznikiem
  r = await call('/admin/inbox/send', { method: 'POST', token: T, body: { to: 'ktos@example.com', subject: 'Fwd: Zdjęcia podłogi', text: 'Przesyłam', forward: { folder: 'INBOX', uid: 2, atts: [pdf.id] } } });
  ok(r.status === 200 && parseMessage(Buffer.from(smtpGot.at(-1).msg)).atts[0]?.name === 'wycena łazienka.pdf', 'przekazanie z oryginalnym załącznikiem');
  r = await call('/admin/inbox/send', { method: 'POST', token: T, body: { to: 'nie-adres', subject: 'x', text: 'x' } });
  ok(r.status === 400, 'zły adresat odrzucony');
  r = await call('/admin/inbox/send', { method: 'POST', token: U, body: { to: 'a@example.com', text: 'x' } });
  ok(r.status === 403, 'wysyłka tylko dla administratora');

  // kosz, usuwanie
  r = await call('/admin/inbox/move', { method: 'POST', token: T, body: { folder: 'INBOX', uid: 1, to: 'trash' } });
  ok(r.status === 200 && folders.find((f) => f.path === 'Trash').msgs.some((x) => x.uid === 1), 'do kosza');
  r = await call('/admin/inbox/move', { method: 'POST', token: T, body: { folder: 'Trash', uid: 1, to: 'trash' } });
  ok(r.j.deleted && !folders.find((f) => f.path === 'Trash').msgs.length, 'usunięcie z kosza na zawsze');
  r = await call('/admin/inbox/move', { method: 'POST', token: T, body: { folder: 'INBOX', uid: 2, to: 'archive' } });
  ok(r.status === 200 && folders.find((f) => f.path === 'Archive')?.msgs.length === 1, 'archiwum: folder założony i wiadomość przeniesiona');

  // zgłoszenie przy ustawionej skrzynce → prosto do Odebranych
  r = await call('/feedback', { method: 'POST', token: U, body: { text: 'Protokół się nie przewija\nna telefonie', email: 'ola@example.com', where: 'app', page: 'protokół', ver: '2.17' } });
  await wait(400);
  const fbMsg = folders[0].msgs.at(-1);
  const fbp = fbMsg ? parseMessage(fbMsg.raw) : {};
  ok(fbp.subject?.startsWith('Floorsio – zgłoszenie: Protokół się nie przewija') && fbp.replyTo?.[0]?.email === 'ola@example.com' && fbp.text.includes('konto: ola') && !fbMsg.flags.has('\\Seen'), 'zgłoszenie trafia do Odebranych skrzynki (Odpowiedz → do zgłaszającego)');
  r = await call('/admin/notify?fresh=1', { token: T });
  ok(r.j.feedback === 2 && r.j.mail === 1, 'dzwonek: 2 zgłoszenia, 1 nowy mail');
  r = await call('/admin/feedback', { token: T });
  const id = r.j.items[0].id;
  ok(r.j.items[0].via === 'skrzynka' && r.j.items[0].login === 'ola', 'zgłoszenie: dostarczone do skrzynki, z loginem');
  r = await call(`/admin/feedback/${id}`, { method: 'PATCH', token: T, body: { status: 'done' } });
  r = await call('/admin/notify', { token: T });
  ok(r.j.feedback === 1, 'załatwione zgłoszenie znika z dzwonka');
  let lim = null; for (let i = 0; i < 8; i++) lim = await call('/feedback', { method: 'POST', body: { text: `spam ${i}` }, xf: false });
  ok(lim.status === 429, 'limit zgłoszeń z jednego adresu');
  r = await call('/admin/events?type=admin', { token: T });
  ok(r.j.events.some((e) => e.type === 'mail_send' && e.by === 'szef' && e.info.includes('*@')) && !JSON.stringify(r.j).includes('anna@example.org'), 'dziennik: wysyłki bez pełnych adresów');
  r = await call('/admin/inbox/config', { method: 'DELETE', token: T });
  ok(r.status === 200 && !existsSync(join(dir, 'mailbox.json')), 'odłączenie skrzynki kasuje hasło z dysku');

  // skrzynka na własnym serwerze (Postfix + Dovecot): panel ustawia hasło w pliku Dovecota
  r = await call('/admin/inbox', { token: T });
  ok(r.j.local?.email === 'contact@floorsio.invalid' && r.j.local.ok === false && r.j.local.dns.some((d) => d.type === 'MX' && d.value === '10 floorsio.invalid.') && r.j.local.dns.some((d) => d.value === 'v=spf1 ip4:62.83.135.51 -all'), 'własny serwer poczty wykryty; MX jeszcze nie wskazuje – podpowiedź MX i SPF bez OVH');
  r = await call('/admin/inbox/local', { method: 'PUT', token: T, body: { pass: 'krótkie' } });
  ok(r.status === 400 && readFileSync(usersFile, 'utf8') === '', 'za krótkie hasło odrzucone, plik bez zmian');
  r = await call('/admin/inbox/local', { method: 'PUT', token: U, body: { pass: PASS } });
  ok(r.status === 403, 'hasło skrzynki ustawia tylko administrator');
  r = await call('/admin/inbox/local', { method: 'PUT', token: T, body: { pass: PASS, name: 'Floorsio', signature: 'Pozdrawiam' } });
  ok(r.status === 200 && r.j.config.local && r.j.config.email === 'contact@floorsio.invalid' && !JSON.stringify(r.j).includes(PASS), `skrzynka utworzona i połączona (${r.j?.error || 'ok'})`);
  const line = readFileSync(usersFile, 'utf8');
  const m = line.match(/^contact@floorsio\.invalid:\{SHA512-CRYPT\}(\$6\$rounds=100000\$([^$]+)\$[^:]+)::::::\n$/);
  ok(m && sha512crypt(PASS, m[2], 100000) === m[1] && !line.includes(PASS), 'plik haseł Dovecota: tylko skrót SHA512-CRYPT pasujący do hasła');
  r = await call('/admin/inbox/local', { method: 'PUT', token: T, body: { signature: 'Nowy podpis' } });
  ok(r.status === 200 && r.j.config.signature === 'Nowy podpis' && readFileSync(usersFile, 'utf8') === line, 'zmiana podpisu bez zmiany hasła');
  r = await call('/admin/inbox/folders', { token: T });
  ok(r.status === 200 && r.j.folders.some((x) => x.role === 'inbox'), 'panel czyta skrzynkę z własnego serwera');

  // potwierdzenie rejestracji e-mailem
  r = await call('/admin/settings', { method: 'PUT', token: T, body: { mailEnabled: true, requireEmail: true } });
  r = await call('/status');
  ok(r.j.requireEmail === true, 'status: rejestracja wymaga potwierdzenia e-mailem');
  const regBody = async (login, extra) => ({ login, auth: (await deriveKeys(login, 'HasloNowe12')).auth, ...extra });
  r = await call('/register', { method: 'POST', body: await regBody('bez.maila', {}) });
  ok(r.status === 400 && /e-mail/.test(r.j.error), 'bez adresu e-mail rejestracja odrzucona');
  const before = smtpGot.length;
  r = await call('/register', { method: 'POST', body: await regBody('oksana', { email: 'oksana@example.net', name: 'Oksana', lang: 'uk' }) });
  const P = r.j?.token;
  ok(r.status === 200 && r.j.user.pending === true && !r.j.user.emailVerified, 'konto założone, czeka na potwierdzenie');
  const vm = smtpGot.length > before ? parseMessage(Buffer.from(smtpGot.at(-1).msg)) : {};
  const link = (vm.text || '').match(/https?:\/\/\S+\/api\/verify\?t=[A-Za-z0-9_-]+/)?.[0] || '';
  ok(vm.subject === 'Вітаємо у Floorsio – підтвердіть адресу e-mail' && link && vm.html?.includes(link) && vm.html.includes('Oksana') && /floorsio\.pl\/icon-192\.png/.test(vm.html) && vm.text.includes('3 дні') && vm.text.includes('запрацює') && !vm.text.includes('телефоні'), `e-mail powitalny po ukraińsku: przycisk, logo, termin (${vm.subject})`);
  const sealed = { v: 1, kid: 'k1', iv: 'AAAAAAAAAAAAAAAA', ct: 'AAAA' };
  r = await call('/state', { method: 'PUT', token: P, body: { baseRev: 0, data: sealed } });
  ok(r.status === 403 && r.j.verify === true, 'przed potwierdzeniem zlecenia nie trafiają na serwer');
  r = await call('/state', { token: P });
  ok(r.status === 403 && r.j.verify === true, 'przed potwierdzeniem konto nie pobiera też danych');
  r = await call('/login', { method: 'POST', body: await regBody('oksana') });
  ok(r.status === 200 && r.j.user.pending === true, 'logowanie działa, ale konto dalej czeka (aplikacja pokaże ekran potwierdzenia)');
  r = await call('/me/email', { method: 'POST', token: P, body: { email: '' } });
  ok(r.status === 400, 'konto czekające nie może usunąć adresu');
  const vr = await fetch(link.replace(/^https?:\/\/[^/]+/, `http://127.0.0.1:${PORT}`));
  const page = await vr.text();
  ok(vr.status === 200 && page.includes('Адресу e-mail підтверджено') && page.includes('можна починати'), 'link z e-maila: strona po ukraińsku, konto aktywne');
  r = await call('/me', { token: P });
  ok(r.j.user.pending === false && r.j.user.emailVerified === true, 'po kliknięciu: konto potwierdzone');
  r = await call('/state', { method: 'PUT', token: P, body: { baseRev: 0, data: sealed } });
  ok(r.status === 200 && r.j.rev === 1, 'po potwierdzeniu zlecenia zapisują się na serwerze');
  r = await call('/me/email', { method: 'POST', token: P, body: { email: '' } });
  ok(r.status === 400 && /wymagany/.test(r.j.error), 'wymagany e-mail: potwierdzonego adresu nie da się usunąć');
  r = await call('/me/email', { method: 'POST', token: P, body: { email: 'oksana.nowy@example.net' } });
  ok(r.status === 200 && r.j.user.email === 'oksana.nowy@example.net', 'wymagany e-mail: adres można zmienić');
  smtpFail.on = true;
  r = await call('/register', { method: 'POST', body: await regBody('zly.adres', { email: 'ktos@odrzuca.invalid' }) });
  smtpFail.on = false;
  ok(r.status === 502 && !(await call('/admin/users', { token: T })).j.users.some((u) => u.login === 'zly.adres'), 'e-mail nie doszedł – konto nie powstaje (login wolny)');
  r = await call('/register', { method: 'POST', body: await regBody('zaproszony', { invite: 'zly' }) });
  ok(r.status === 403, 'zaproszenie dalej sprawdzane osobno');
  // pośrednik wysyłki (Brevo): logowanie AUTH, a gdy pośrednik odmówi – wysyłka wprost
  r = await call('/admin/mail/relay', { method: 'PUT', token: T, body: { host: '127.0.0.1', port: SMTP_PORT, user: 'relay@smtp-brevo.com', pass: PASS, on: true } });
  ok(r.status === 200 && r.j.on, `pośrednik ustawiony (${r.j?.error || 'ok'})`);
  r = await call('/admin/mail/test', { method: 'POST', token: T, body: { to: 'test@gmail.com' } });
  ok(r.status === 200 && /pośrednik/.test(r.j.via) && smtpGot.at(-1).auth === 'relay@smtp-brevo.com' && smtpGot.at(-1).rcpt.join() === 'test@gmail.com', `test poczty przez pośrednika z logowaniem (${r.j?.via || r.j?.error})`);
  r = await call('/admin/mail/relay', { method: 'PUT', token: T, body: { pass: 'zly-klucz' } });
  const nAuth = smtpGot.length;
  r = await call('/admin/mail/test', { method: 'POST', token: T, body: { to: 'test@gmail.com' } });
  ok(r.status === 200 && !/pośrednik/.test(r.j.via) && smtpGot.length === nAuth + 1 && !smtpGot.at(-1).auth, 'zły klucz pośrednika: wiadomość i tak wychodzi wprost');
  r = await call('/admin/mail/relay', { method: 'DELETE', token: T });
  r = await call('/admin/settings', { method: 'PUT', token: T, body: { requireEmail: false } });
  r = await call('/register', { method: 'POST', body: await regBody('bez.potw', {}) });
  ok(r.status === 200 && r.j.user.pending === false, 'wyłączone potwierdzanie: konto bez e-maila działa jak dawniej');
} finally {
  srv.kill(); im.close(); sm.close();
}
console.log(fails ? `\n${fails} BŁĘDÓW` : '\nWszystko OK');
process.exit(fails ? 1 : 0);
