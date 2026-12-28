// Obrazek do udostępniania linku (site/img/og-<język>.jpg, 1024×500): render salonu + zrzut 3D z telefonu. node tools/site-og.mjs <katalog roboczy>
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const dir = resolve(process.argv[2]), img = (f) => pathToFileURL(resolve('site/img', f)).href; mkdirSync(dir, { recursive: true });
const TXT = { pl: 'Pomiar, plan, ułożenie podłogi i wycena w telefonie', en: 'Measure, plan, lay out the floor and quote on your phone', uk: 'Замір, план, розкладка підлоги й кошторис у телефоні' };
for (const [l, t] of Object.entries(TXT)) {
  const f = join(dir, `og-${l}.html`), prof = join(dir, `prof-${l}`);
  writeFileSync(f, `<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;width:1024px;height:500px;overflow:hidden;position:relative;font-family:Bahnschrift,"Segoe UI",sans-serif;color:#fff;background:#241d17}
.b{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:40% 62%}.s{position:absolute;left:0;bottom:0;width:640px;padding:26px 40px 30px;background:#241d17;border-radius:0 28px 0 0}
.l{display:flex;align-items:center;gap:18px;font:700 58px/1 Bahnschrift,sans-serif;font-stretch:condensed}.l svg{width:68px;height:68px}p{margin:16px 0 0;font:500 28px/1.2 Bahnschrift,sans-serif;font-stretch:condensed;color:#e9e1d5}
.p{position:absolute;right:52px;top:34px;width:236px;border-radius:30px;padding:7px;background:#141210;box-shadow:0 24px 50px rgba(0,0,0,.5)}.p img{display:block;width:100%;border-radius:24px}</style>
<img class="b" src="${img('salon-1.webp')}"><div class="s"><div class="l"><svg viewBox="0 0 108 108"><rect width="108" height="108" rx="26" fill="#e0742b"/><path fill="#fff" d="M33,44 L53.2,30.53 L53.2,38.53 L33,52 Z M54.8,30.53 L75,44 L75,52 L54.8,38.53 Z M33,56 L53.2,42.53 L53.2,50.53 L33,64 Z M54.8,42.53 L75,56 L75,64 L54.8,50.53 Z M33,68 L53.2,54.53 L53.2,62.53 L33,76 Z M54.8,54.53 L75,68 L75,76 L54.8,62.53 Z"/></svg>Floorsio</div><p>${t}</p></div><div class="p"><img src="${img(`${l}-3d.webp`)}"></div>`);
  execFileSync(process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--hide-scrollbars', '--allow-file-access-from-files', `--user-data-dir=${prof}`, '--window-size=1024,500', '--virtual-time-budget=3000', `--screenshot=${resolve(`site/img/og-${l}.jpg`)}`, pathToFileURL(f).href], { stdio: 'ignore', timeout: 25000 });
  try { rmSync(prof, { recursive: true, force: true }); } catch { /* Chrome trzyma plik */ }
}
console.log('OG OK');
