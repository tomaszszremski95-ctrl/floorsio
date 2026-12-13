# Floorsio

Aplikacja dla montażystów podłóg i drzwi: pomiar pomieszczeń, rysunek planu, ułożenie paneli i płytek, rozkrój, lista zakupów, wyceny, protokoły i harmonogram zleceń. Działa w przeglądarce i jako aplikacja na Androida, także bez internetu. Zlecenia synchronizują się między urządzeniami w postaci zaszyfrowanej: serwer nie zna ich treści.

Strona: https://floorsio.pl · Aplikacja w przeglądarce: https://floorsio.pl/app/ · Poradnik: https://floorsio.pl/poradnik.html

Języki: polski, ukraiński, angielski.

## Co jest w repozytorium

| Katalog | Zawartość |
|---|---|
| `src/` | aplikacja (czysty JavaScript, bez frameworka), panel administratora (`src/admin/`), tłumaczenia (`src/lang/`) |
| `server/` | serwer kont i synchronizacji (Node.js, bez zależności): logowanie, 2FA, szyfrowane kopie zleceń, poczta |
| `android/` | aplikacja na Androida (WebView + most do funkcji telefonu: pliki, udostępnianie, dalmierz Bluetooth, kalendarz, druk) |
| `site/` | strona floorsio.pl, poradnik, regulamin, polityka prywatności |
| `deploy/` | konfiguracja nginx, usługi systemd, skrypty instalacji na serwerze |
| `tools/` | budowanie poradnika, testy API i poczty, kontrola tłumaczeń |

## Uruchomienie

Wymagany Node.js 18+.

```
npm install
node build.mjs          # www/ + pliki dla Androida
node build.mjs --web    # dist-web/ (strona + aplikacja + panel)
node serve.mjs          # podgląd lokalny
```

Testy:

```
node tools/test-api.mjs
node tools/i18n-verify.mjs
node tools/i18n-check.mjs
```

Android (po `node build.mjs`): `cd android` i `gradlew assembleDirectRelease` (APK ze strony) albo `gradlew bundlePlayRelease` (Google Play). Podpis wymaga własnego pliku `keystore.properties`, którego nie ma w repozytorium.

## Bezpieczeństwo

Zlecenia są szyfrowane na urządzeniu kluczem wyprowadzonym z hasła; na serwer trafia tylko szyfrogram. Hasła na serwerze: scrypt. Sesje: losowe tokeny przechowywane jako skróty. Weryfikacja dwuetapowa (TOTP + kody zapasowe).

Błąd bezpieczeństwa? Napisz na contact@floorsio.pl zamiast zakładać publiczne zgłoszenie.

## Licencja

Kod: [PolyForm Noncommercial 1.0.0](LICENSE). Wolno go czytać, uruchamiać, zmieniać i udostępniać **wyłącznie w celach niekomercyjnych** (nauka, hobby, testy, organizacje non-profit). Każde użycie komercyjne – np. we własnej firmie, w płatnej usłudze albo w produkcie na sprzedaż – wymaga osobnej, pisemnej zgody: contact@floorsio.pl.

Nazwa „Floorsio” i logo nie są objęte licencją – własna wersja aplikacji musi mieć inną nazwę i wygląd, który nie myli jej z Floorsio. Serwis floorsio.pl działa według [regulaminu](https://floorsio.pl/regulamin.html).

---

**English:** Licensed under PolyForm Noncommercial 1.0.0 – noncommercial use only; commercial use requires written permission (contact@floorsio.pl). The Floorsio name and logo are not licensed. Floorsio is a measuring, layout and quoting app for floor and door installers (web + Android, works offline, end-to-end encrypted sync). Build with `node build.mjs --web`; tests in `tools/`. Report security issues to contact@floorsio.pl.
