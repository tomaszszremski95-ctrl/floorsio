// Zrzuty telefonu na stronę (site/img/<język>-<ekran>.webp) z przykładowego mieszkania w www/.
// node tools/site-shots.mjs <katalog wyników> [pl,uk,en]  – potrzebny Chrome; serwer i profil tymczasowe, sprzątane na końcu.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';
const out = resolve(process.argv[2] || 'shots'), langs = (process.argv[3] || 'pl,uk,en').split(','); mkdirSync(out, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const srv = createServer((q, r) => { const p = decodeURIComponent(q.url.split('?')[0]); try { const b = readFileSync(join('www', p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': TYPES[extname(p) || '.html'] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } });
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}/`;
const prof = mkdtempSync(join(tmpdir(), 'floorsio-shots-'));
const chrome = spawn(process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--hide-scrollbars', '--no-first-run', '--enable-gpu', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((res, rej) => { let s = ''; chrome.stderr.on('data', (d) => { s += d; const m = s.match(/ws:\/\/\S+/); if (m) res(m[0]); }); setTimeout(() => rej(new Error('Chrome nie wstał')), 15000); });
const ws = new WebSocket(wsUrl); await new Promise((r) => { ws.onopen = r; });
let id = 0; const wait = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (wait.has(m.id)) { const [a, b] = wait.get(m.id); wait.delete(m.id); m.error ? b(new Error(m.error.message)) : a(m.result); } };
const send = (method, params = {}, sessionId) => new Promise((a, b) => { const i = ++id; wait.set(i, [a, b]); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function run(lang) {
  const { browserContextId } = await send('Target.createBrowserContext'); // osobny schowek na język
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId }); const { sessionId: s } = await send('Target.attachToTarget', { targetId, flatten: true });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${x}})()`, awaitPromise: true, returnByValue: true }, s); if (r.exceptionDetails) throw new Error(lang + ': ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, s); await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }, s);
  await send('Page.enable', {}, s); await send('Page.navigate', { url: base }, s); await sleep(1500);
  await ev(`localStorage.setItem(${JSON.stringify('floorio-lang')}, '${lang}')`);
  await send('Page.navigate', { url: base + '?l=' + lang + '#demo' }, s); await sleep(3000);
  const shot = async (n) => { const { data } = await send('Page.captureScreenshot', { format: 'webp', quality: 82 }, s); writeFileSync(join(out, `${lang}-${n}.webp`), Buffer.from(data, 'base64')); };
  const hush = `document.querySelectorAll('.toast').forEach((e)=>e.remove());`;
  const tab = async (n, ms = 1200) => { await ev(`document.querySelector('[data-tab="${n}"]').click(); await new Promise(r=>setTimeout(r,${ms})); ${hush}`); };
  await ev(hush); await shot('plan'); await tab('floor'); await shot('floor');
  await tab('3d', 5500); await shot('3d-orbit');
  const seg = (i) => ev(`const b=[...document.querySelectorAll('button')].filter(b=>b.closest('[class*=seg]')&&b.offsetParent); b[${i}].click(); await new Promise(r=>setTimeout(r,6000)); document.querySelectorAll('[class*=hint3d],[class*=hint]').forEach(e=>e.style.visibility='hidden'); ${hush}`);
  await seg(2); await shot('3d'); await tab('mat'); await shot('mat'); await tab('quote'); await shot('quote');
  console.log('OK', lang, await ev(`return document.documentElement.lang`));
}
try { await Promise.all(langs.map(run)); } catch (e) { console.error(String(e)); process.exitCode = 1; }
await send('Browser.close').catch(() => {}); srv.close(); await sleep(800); try { rmSync(prof, { recursive: true, force: true }); } catch { /* Chrome jeszcze trzyma plik */ }
process.exit();
