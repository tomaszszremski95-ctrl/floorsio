// Poprawia istniejącą stronę nginx monter.vault3r.pl, zachowując wszystko inne (np. to, co dopisał certbot):
//  • /k/ (dawne linki dla klienta) -> serwer Node (odpowiada „oferta niedostępna”),
//  • access_log off – bez dziennika adresów IP odwiedzających (prywatność).
// Użycie: node patch-nginx.mjs <plik>. Wypisuje „bez zmian” albo listę zmian; kod 1 = błąd (nic nie zapisano).
import { readFileSync, writeFileSync } from 'node:fs';

const file = process.argv[2];
let src = readFileSync(file, 'utf8');
const done = [];
if (!/location \^~ \/k\//.test(src)) {
  let n = 0;
  src = src.replace(/^([ \t]*)location \^~ \/api\/ \{/gm, (m, ind) => {
    n++;
    return `${ind}# dawne linki dla klienta (/k/...) -> serwer Node\n${ind}location ^~ /k/ { proxy_pass http://127.0.0.1:3077; proxy_set_header Host $host; proxy_set_header X-Real-IP $remote_addr; }\n${m}`;
  });
  if (!n) { console.error('brak bloku location ^~ /api/ – nie zmieniam'); process.exit(1); }
  done.push('/k/');
}
if (!/location \^~ \/m\//.test(src)) {
  // wizytówki montażystów (/m/nazwa/) – strony generuje serwer Node
  let n = 0;
  src = src.replace(/^([ \t]*)location \^~ \/api\/ \{/gm, (m, ind) => {
    n++;
    return `${ind}# wizytówki montażystów (/m/...) -> serwer Node\n${ind}location ^~ /m/ { proxy_pass http://127.0.0.1:3077; proxy_set_header Host $host; proxy_set_header X-Real-IP $remote_addr; }\n${m}`;
  });
  if (!n) { console.error('brak bloku location ^~ /api/ – nie zmieniam'); process.exit(1); }
  done.push('/m/');
}
if (!/^\s*access_log\s+off;/m.test(src)) {
  let n = 0;
  src = src.replace(/^([ \t]*)server_name monter\.vault3r\.pl;/gm, (m, ind) => { n++; return `${m}\n${ind}access_log off; # prywatność: bez zapisywania adresów IP`; });
  if (!n) { console.error('brak server_name monter.vault3r.pl – nie zmieniam'); process.exit(1); }
  done.push('access_log off');
}
if (!/location = \/app\/sw\.js/.test(src)) {
  // aplikacja pod /app/ (pod / jest strona sprzedażowa): strona, service worker i manifest zawsze świeże
  let n = 0;
  src = src.replace(/^([ \t]*)location \/ \{/m, (m, ind) => {
    n++;
    return [
      `${ind}# aplikacja pod /app/ – strona, service worker i manifest zawsze świeże`,
      `${ind}location = /app { return 301 /app/; }`,
      `${ind}location = /app/index.html { add_header Cache-Control "no-cache"; }`,
      `${ind}location = /app/sw.js { add_header Cache-Control "no-cache"; try_files $uri =404; }`,
      `${ind}location = /app/manifest.webmanifest { default_type application/manifest+json; add_header Cache-Control "no-cache"; }`,
      m,
    ].join('\n');
  });
  if (!n) { console.error('brak bloku location / – nie zmieniam'); process.exit(1); }
  done.push('/app/');
}
if (!/location = \/admin\/index\.html/.test(src)) {
  // panel administratora: strona zawsze świeża, nie do osadzenia w ramce, poza wyszukiwarkami
  let n = 0;
  src = src.replace(/^([ \t]*)location \/ \{/m, (m, ind) => {
    n++;
    return [
      `${ind}# panel administratora`,
      `${ind}location = /admin { return 301 /admin/; }`,
      `${ind}location = /admin/index.html { add_header Cache-Control "no-cache"; add_header X-Frame-Options DENY; add_header X-Robots-Tag "noindex, nofollow"; add_header X-Content-Type-Options nosniff; add_header Referrer-Policy same-origin; add_header Content-Security-Policy "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"; }`,
      m,
    ].join('\n');
  });
  if (!n) { console.error('brak bloku location / – nie zmieniam'); process.exit(1); }
  done.push('/admin/');
}
if (/server_name floorsio\.pl/.test(src) && !src.includes('# jeden adres strony: bez index.html')) {
  // /index.html, /uk/index.html, /en/index.html -> adres bez index.html (jeden adres strony dla Google).
  // Sprawdzamy adres z żądania: nginx sam podaje /index.html dla „/” i zwykłe location = /index.html zapętliłoby stronę.
  let n = 0;
  src = src.replace(/^([ \t]*)location \/ \{/m, (m, ind) => {
    n++;
    return [`${ind}# jeden adres strony: bez index.html`, `${ind}if ($request_uri ~ "^/(uk/|en/)?index\\.html(\\?.*)?$") { return 301 /$1; }`, m].join('\n');
  });
  if (!n) { console.error('brak bloku location / – nie zmieniam'); process.exit(1); }
  done.push('301 z index.html');
}
const INC = 'include snippets/floorsio-headers.conf;';
if (!src.includes('snippets/floorsio-headers.conf')) {
  // nagłówki ochronne: zamiast dwóch linii na poziomie serwera – wspólny plik, dołączany też w blokach z własnym add_header
  const before = src;
  src = src.replace(/^([ \t]*)add_header X-Content-Type-Options nosniff always;\r?\n[ \t]*add_header Referrer-Policy same-origin always;/m, `$1${INC}`);
  if (src === before) { console.error('brak nagłówków na poziomie serwera – nie zmieniam'); process.exit(1); }
  src = src.split('\n').map((line) => {
    // panel administratora ma własny, pełniejszy zestaw (DENY, CSP) – dochodzi tylko HSTS
    if (/location = \/admin\/index\.html \{/.test(line)) return line.replace(/;(\s*\})\s*$/, '; add_header Strict-Transport-Security "max-age=31536000" always;$1');
    return /^\s*(location .*)?add_header Cache-Control "[^"]*";/.test(line) ? line.replace(/(add_header Cache-Control "[^"]*";)/, `$1 ${INC}`) : line;
  }).join('\n');
  done.push('nagłówki ochronne');
}
if (!done.length) { console.log('bez zmian'); process.exit(0); }
writeFileSync(file, src);
console.log(done.join(', '));
