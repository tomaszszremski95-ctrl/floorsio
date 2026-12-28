// Budowanie aplikacji webowej do katalogu www/ (i kopiowanie do assets Androida).
// --web: dodatkowo wersja na serwer (PWA, offline) w katalogu dist-web/.
import * as esbuild from 'esbuild';
import { copyFileSync, mkdirSync, existsSync, cpSync, rmSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { createHash, createPrivateKey, createPublicKey, createSign } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { buildSeoPages } from './seo-pages.mjs';

// Content-Security-Policy jako <meta> w samym pliku – działa w przeglądarce i w APK (tam pliki nie idą przez nginx).
// Skrypty: tylko własne pliki i wbudowane skrypty z tego pliku (skróty SHA-256 liczone przy budowaniu) – wstrzyknięty
// cudzy skrypt się nie wykona. Style 'unsafe-inline': aplikacja ustawia style w kodzie, a styl nie uruchamia kodu.
// Aplikacja łączy się z serwerem kont (w APK to inny adres niż strona), zdjęcia i pliki to blob:/data:.
const CSP_APP = [
  "default-src 'self'", "script-src 'self' __HASHES__", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "font-src 'self' data:", "media-src 'self' data: blob:",
  "connect-src 'self' https://floorsio.pl https://monter.vault3r.pl", "worker-src 'self'", "manifest-src 'self'",
  "frame-src 'self' blob: data:", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
].join('; ');
const CSP_SITE = [
  "default-src 'self'", "script-src 'self' __HASHES__", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:", "media-src 'self'", "connect-src 'self'", "worker-src 'self'", "manifest-src 'self'",
  "frame-src 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'",
].join('; ');

const dev = process.argv.includes('--dev');
const web = process.argv.includes('--web');
mkdirSync('www', { recursive: true });
await esbuild.build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: !dev,
  sourcemap: dev ? 'inline' : false,
  format: 'iife',
  target: ['chrome90'],
  // faktury i części mebli z Blendera (src/assets, skrypty w tools/blender) siedzą w app.js – działają offline,
  // w APK i pod podpisem web-sig.json bez dodatkowych plików
  loader: { '.webp': 'dataurl', '.bin': 'binary' },
  outfile: 'www/app.js',
  legalComments: 'none',
});
await esbuild.build({ entryPoints: ['src/styles.css'], bundle: true, minify: !dev, outfile: 'www/app.css' });
copyFileSync('src/index.html', 'www/index.html');
addCsp('www/index.html', CSP_APP);
const assets = 'android/app/src/main/assets/www';
if (existsSync('android/app/src/main')) {
  rmSync(assets, { recursive: true, force: true });
  mkdirSync(assets, { recursive: true });
  cpSync('www', assets, { recursive: true });
}
console.log('OK: www/ zbudowane');

if (web) {
  const out = 'dist-web';
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const h = createHash('sha256');
  for (const f of ['www/app.js', 'www/app.css', 'src/web/sw.js', 'src/web/index.html', 'src/web/icon.svg', 'src/web/icon-192.png', 'src/web/manifest.webmanifest']) h.update(readFileSync(f));
  const version = h.digest('hex').slice(0, 10);
  // Strona sprzedażowa pod / (regulamin, polityka, usuwanie konta obok), aplikacja pod /app/.
  // /strona/ zostaje jako kopia – linki z aplikacji 2.10.
  const app = `${out}/app`;
  mkdirSync(app, { recursive: true });
  copyFileSync('www/app.js', `${app}/app.js`);
  copyFileSync('www/app.css', `${app}/app.css`);
  for (const f of ['icon.svg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest']) copyFileSync(`src/web/${f}`, `${app}/${f}`);
  for (const f of ['icon.svg', 'icon-192.png']) copyFileSync(`src/web/${f}`, `${out}/${f}`);
  cpSync('site', out, { recursive: true });
  cpSync('site', `${out}/strona`, { recursive: true });
cpSync('media/film', `${out}/film`, { recursive: true }); // filmy z napisami (wersje na stronę, 720×1280) – tylko raz, pod /film/
  // kalkulatory i wzór protokołu pod wyszukiwarkę (/kalkulator-paneli/ itd.), linki do nich w stopce strony głównej
  const seo = buildSeoPages(out, statSync('seo-pages.mjs').mtime.toISOString().slice(0, 10));
  buildSiteLangs(out, seo.sitemap);
  for (const [dir, l] of [[out, 'pl'], [`${out}/strona`, 'pl'], [`${out}/uk`, 'uk'], [`${out}/en`, 'en']]) {
    const f = `${dir}/index.html`;
    const h = readFileSync(f, 'utf8');
    if (!h.includes('<!--kalkulatory-->')) throw new Error(`${f}: brak znacznika <!--kalkulatory--> w stopce`);
    writeFileSync(f, h.replace('<!--kalkulatory-->', seo.links[l]));
  }
  writeFileSync(`${app}/index.html`, readFileSync('src/web/index.html', 'utf8').replaceAll('__VERSION__', version));
  const list = ['./', `app.js?v=${version}`, `app.css?v=${version}`, 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
  writeFileSync(`${app}/sw.js`, readFileSync('src/web/sw.js', 'utf8').replaceAll('__VERSION__', version).replaceAll('__ASSETS__', JSON.stringify(list)));
  // dawny service worker spod / (aplikacja była kiedyś na głównym adresie) – sprząta po sobie i się wyrejestrowuje
  copyFileSync('src/web/sw-root.js', `${out}/sw.js`);
  // panel administratora pod /admin/ (tylko w przeglądarce, bez trybu offline)
  const adm = `${out}/admin`;
  mkdirSync(adm, { recursive: true });
  await esbuild.build({ entryPoints: ['src/admin/admin.js'], bundle: true, minify: !dev, format: 'iife', target: ['chrome90', 'safari15'], outfile: `${adm}/admin.js`, legalComments: 'none' });
  await esbuild.build({ entryPoints: ['src/admin/admin.css'], bundle: true, minify: !dev, outfile: `${adm}/admin.css` });
  const av = createHash('sha256').update(readFileSync(`${adm}/admin.js`)).update(readFileSync(`${adm}/admin.css`)).digest('hex').slice(0, 10);
  writeFileSync(`${adm}/index.html`, readFileSync('src/admin/index.html', 'utf8').replaceAll('__VERSION__', av));
  // CSP: aplikacja i strona (panel ma własny, ostrzejszy nagłówek z nginx)
  addCsp(`${app}/index.html`, CSP_APP);
  // licznik odwiedzin: nginx każe trzymać .js rok w pamięci przeglądarki, więc adres zmienia się razem z treścią
  const statV = createHash('sha256').update(readFileSync('site/stat.js')).digest('hex').slice(0, 8);
  for (const dir of [out, `${out}/strona`, `${out}/uk`, `${out}/en`]) {
    for (const f of ['index.html', 'poradnik.html', 'regulamin.html', 'prywatnosc.html', 'usun-konto.html']) {
      if (!existsSync(`${dir}/${f}`)) continue;
      writeFileSync(`${dir}/${f}`, readFileSync(`${dir}/${f}`, 'utf8').replaceAll('src="/stat.js"', `src="/stat.js?v=${statV}"`));
      addCsp(`${dir}/${f}`, CSP_SITE);
    }
  }
  for (const f of seo.files) {
    writeFileSync(f, readFileSync(f, 'utf8').replaceAll('src="/stat.js"', `src="/stat.js?v=${statV}"`));
    addCsp(f, CSP_SITE);
  }
  signWeb(app, version);
  // APK do pobrania + opis wersji dla automatycznych aktualizacji (GET /api/app-version)
  if (existsSync('MonterPodlog.apk')) {
    const g = readFileSync('android/app/build.gradle', 'utf8');
    const versionCode = +(g.match(/versionCode\s+(\d+)/) || [])[1];
    const versionName = (g.match(/versionName\s+'([^']+)'/) || [])[1];
    if (!versionCode || !versionName) throw new Error('Brak versionCode/versionName w build.gradle');
    mkdirSync(`${out}/apk`, { recursive: true });
    const file = `Floorsio-${versionName}.apk`;
    copyFileSync('MonterPodlog.apk', `${out}/apk/${file}`);
    const size = readFileSync('MonterPodlog.apk').length;
    const notes = existsSync('android/NOWOSCI.txt')
      ? readFileSync('android/NOWOSCI.txt', 'utf8').split(/\r?\n/).map((s) => s.replace(/^[-•*]\s*/, '').trim()).filter(Boolean)
      : [];
    writeFileSync(`${out}/apk/version.json`, JSON.stringify({ versionCode, versionName, url: `/apk/${file}`, size, notes }, null, 1));
    console.log(`OK: dist-web/apk/${file} (${(size / 1048576).toFixed(1)} MB, kod ${versionCode})`);
  }
  console.log(`OK: dist-web/ zbudowane (wersja ${version})`);
}

// Podpis plików aplikacji pobieranych przez APK ze strony (od 2.20): app/web-sig.json = skróty SHA-256
// index.html, app.js, app.css podpisane ECDSA P-256. Klucz prywatny tylko na komputerze wydającego
// (FLOORSIO_WEB_KEY albo %USERPROFILE%\floorsio-podpis\web-podpis.pem) – nigdy w repozytorium ani na serwerze.
// APK sprawdza podpis kluczem publicznym (deploy/web-podpis.pub.pem, wpisany w MainActivity) – podmieniony
// na serwerze kod nie uruchomi się w telefonach. Bez klucza: ostrzeżenie, a wgrywanie na serwer odmówi.
function signWeb(dir, version) {
  const keyFile = process.env.FLOORSIO_WEB_KEY || join(homedir(), 'floorsio-podpis', 'web-podpis.pem');
  if (!existsSync(keyFile)) { console.warn(`UWAGA: brak klucza podpisu (${keyFile}) – ${dir}/web-sig.json nie powstał`); return; }
  const key = createPrivateKey(readFileSync(keyFile));
  const files = {};
  for (const f of ['index.html', 'app.js', 'app.css']) files[f] = createHash('sha256').update(readFileSync(`${dir}/${f}`)).digest('hex');
  const payload = JSON.stringify({ v: 1, version, created: new Date().toISOString(), files });
  const sig = createSign('SHA256').update(payload, 'utf8').sign(key).toString('base64');
  const pub = createPublicKey(key).export({ type: 'spki', format: 'pem' });
  if (pub.trim() !== readFileSync('deploy/web-podpis.pub.pem', 'utf8').trim()) throw new Error('Klucz podpisu nie pasuje do deploy/web-podpis.pub.pem');
  writeFileSync(`${dir}/web-sig.json`, JSON.stringify({ payload, sig }));
  console.log(`OK: ${dir}/web-sig.json podpisany`);
}

function addCsp(file, policy) {
  // przeglądarka zamienia CRLF na LF, zanim policzy skrót skryptu – plik musi mieć już same LF
  let html = readFileSync(file, 'utf8').replace(/\r\n?/g, '\n').replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/i, '');
  const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/\btype="(?!text\/javascript|module)[^"]*"/i.test(m[1]))
    .map((m) => `'sha256-${createHash('sha256').update(m[2], 'utf8').digest('base64')}'`);
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy.replace(' __HASHES__', hashes.length ? ` ${[...new Set(hashes)].join(' ')}` : '')}">`;
  const before = html;
  html = html.replace(/(<meta charset="[^"]*"\s*\/?>)/i, `$1\n${meta}`);
  if (html === before) throw new Error(`${file}: brak <meta charset> – nie wiem, gdzie wstawić CSP`);
  writeFileSync(file, html);
}

// Strona sprzedażowa po ukraińsku i angielsku pod /uk/ i /en/ – z gotowym tekstem w HTML, żeby wyszukiwarki
// widziały każdy język pod osobnym adresem. Tłumaczenia bierzemy ze słownika T w site/index.html.
// Plus mapa strony (sitemap.xml) z wersjami językowymi.
function buildSiteLangs(out, extra = []) {
  const SITE = 'https://floorsio.pl';
  const src = readFileSync('site/index.html', 'utf8');
  const tSrc = (src.match(/\nvar T = (\{[\s\S]*?\n\});\r?\n/) || [])[1];
  if (!tSrc) throw new Error('site/index.html: nie znalazłem słownika T');
  const T = new Function(`return ${tSrc}`)();
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const attr = (s) => esc(s).replace(/"/g, '&quot;');
  const LOCALE = { pl: 'pl_PL', uk: 'uk_UA', en: 'en_GB' };
  const url = (l) => (l === 'pl' ? `${SITE}/` : `${SITE}/${l}/`);
  for (const l of ['uk', 'en']) {
    const d = T[l];
    let h = src;
    const missing = new Set();
    const need = (k) => { if (d[k] == null) missing.add(k); return d[k]; };
    const sub = (re, fn) => { const before = h; h = h.replace(re, fn); if (h === before) throw new Error(`${l}: brak dopasowania ${re}`); };
    sub(/<html lang="pl">/, `<html lang="${l}">`);
    sub(/<title>[^<]*<\/title>/, `<title>${esc(need('title'))}</title>`);
    sub(/(<meta name="description" content=")[^"]*/, (_, a) => a + attr(need('desc')));
    sub(/(<link rel="canonical" href=")[^"]*/, (_, a) => a + url(l));
    sub(/(<meta property="og:locale" content=")[^"]*/, (_, a) => a + LOCALE[l]);
    sub(/(<meta property="og:url" content=")[^"]*/, (_, a) => a + url(l));
    sub(/(<meta property="og:title" content=")[^"]*/, (_, a) => a + attr(d.title));
    sub(/(<meta property="og:description" content=")[^"]*/, (_, a) => a + attr(need('h1')));
    sub(/(<meta property="og:image" content="[^"]*og-)pl\.jpg/, (_, a) => `${a}${l}.jpg`);
    sub(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/, (_, a, json, c) => {
      const ld = JSON.parse(json);
      Object.assign(ld, { url: url(l), description: d.desc, image: `${SITE}/img/og-${l}.jpg` });
      return `${a}\n${JSON.stringify(ld)}\n${c}`;
    });
    // teksty: data-t (sam tekst), data-t-html (HTML), data-t-alt, data-t-aria
    h = h.replace(/(<(\w+)\b[^>]*\bdata-t="(\w+)"[^>]*>)([^<]*)(<\/\2>)/g, (m, open, tag, k, _t, close) => (need(k) == null ? m : open + esc(d[k]) + close));
    h = h.replace(/(<(\w+)\b[^>]*\bdata-t-html="(\w+)"[^>]*>)([\s\S]*?)(<\/\2>)/g, (m, open, tag, k, _t, close) => (need(k) == null ? m : open + d[k] + close));
    h = h.replace(/<[^>]*\bdata-t-alt="(\w+)"[^>]*>/g, (m, k) => (need(k) == null ? m : m.replace(/\salt="[^"]*"/, ` alt="${attr(d[k])}"`)));
    h = h.replace(/<[^>]*\bdata-t-aria="(\w+)"[^>]*>/g, (m, k) => (need(k) == null ? m : m.replace(/\baria-label="[^"]*"/, `aria-label="${attr(d[k])}"`).replace(/\btitle="[^"]*"/, `title="${attr(d[k])}"`)));
    // zrzuty ekranu i film w tym języku, zaznaczony język w przełączniku
    h = h.replace(/\/img\/pl-(\w+)\.webp/g, `/img/${l}-$1.webp`);
    h = h.replace(/Floorsio-www-poziom-pl\.(webp|mp4)/g, `Floorsio-www-poziom-${l}.$1`).replace(/(class="js-film"[^>]*data-l=")pl"/, `$1${l}"`);
    h = h.replace(/(<a href="[^"]*" hreflang="\w+" lang="\w+" data-lang="(\w+)")( aria-current="page")?>/g, (_, a, dl) => `${a}${dl === l ? ' aria-current="page"' : ''}>`);
    // tekst bez tłumaczenia zostałby po polsku – lepiej przerwać budowanie
    const left = [...h.matchAll(/data-t(?:-html|-alt|-aria)?="(\w+)"/g)].map((x) => x[1]).filter((k) => d[k] == null);
    for (const k of left) missing.add(k);
    if (missing.size) throw new Error(`site/index.html: brak tłumaczeń ${l}: ${[...missing].join(', ')}`);
    mkdirSync(`${out}/${l}`, { recursive: true });
    writeFileSync(`${out}/${l}/index.html`, h);
  }
  // mapa strony: data zmiany z daty pliku źródłowego
  const day = (f) => statSync(f).mtime.toISOString().slice(0, 10);
  const alt = ['pl', 'uk', 'en'].map((l) => `<xhtml:link rel="alternate" hreflang="${l}" href="${url(l)}"/>`).join('')
    + `<xhtml:link rel="alternate" hreflang="x-default" href="${url('pl')}"/>`;
  const pages = [
    ...['pl', 'uk', 'en'].map((l) => `<url><loc>${url(l)}</loc><lastmod>${day('site/index.html')}</lastmod>${alt}</url>`),
    ...['poradnik', 'regulamin', 'prywatnosc', 'usun-konto'].map((p) => `<url><loc>${SITE}/${p}.html</loc><lastmod>${day(`site/${p}.html`)}</lastmod></url>`),
    ...extra,
  ];
  writeFileSync(`${out}/sitemap.xml`, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${pages.join('\n')}\n</urlset>\n`);
  console.log('OK: strona /uk/ i /en/, sitemap.xml');
}
