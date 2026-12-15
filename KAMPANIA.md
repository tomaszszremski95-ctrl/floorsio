# Floorsio – darmowa kampania i SEO (grudzień 2026)

## Stan na 15.12.2026

- Google Search Console: mapa strony przeczytana 14.12 (7 adresów, „Sukces”), 0 kliknięć z wyszukiwarki – strona jest nowa, Google dopiero ją indeksuje.
- Strona główna ma poprawne SEO (tytuł, opis, canonical, hreflang PL/UK/EN, dane strukturalne SoftwareApplication), ale to jedna strona o aplikacji – nikt nie wpisuje w Google „aplikacja dla montażysty” (Google nie podpowiada nawet tej frazy).
- Ludzie wpisują konkretne pytania: „kalkulator paneli podłogowych”, „ile paczek paneli na 20m2” (i na 10, 12, 15, 16, 25, 30), „układanie paneli w jodełkę ile zapasu”, „kalkulator listew przypodłogowych”, „ile podkładu pod panele”, „protokół odbioru prac wzór”, „калькулятор ламінату”, „скільки ламінату потрібно на 16 м²”, „laminate calculator”, „herringbone calculator”. Konkurencja to głównie sklepy (Castorama, Leroy Merlin) – kalkulator sklepu nie pokazuje ułożenia ani wyceny.

## Co zrobione (SEO)

Nowe strony – darmowe narzędzia, które odpowiadają na te pytania i na końcu zapraszają do Floorsio:

| Adres | Fraza |
|---|---|
| /kalkulator-paneli/ | kalkulator paneli podłogowych, ile paczek paneli na X m² (tabela 10–30 m²), ile podkładu |
| /kalkulator-jodelki/ | kalkulator jodełka, układanie paneli w jodełkę ile zapasu, paczki A/B |
| /kalkulator-listew/ | kalkulator listew przypodłogowych |
| /protokol-odbioru-prac/ | protokół odbioru prac wzór (wypełnij, drukuj/PDF) |
| /uk/kalkulyator-laminatu/ | калькулятор ламінату, скільки ламінату потрібно |
| /en/laminate-calculator/ | laminate calculator |
| /en/herringbone-calculator/ | herringbone calculator |

- Każda strona: tekst w HTML (Google czyta bez JavaScriptu), działający kalkulator, FAQ (dane strukturalne FAQPage + okruszki), hreflang między językami, link do Floorsio z `?ref=seo-<strona>` – w panelu admina, karta „Strona www”, widać, która strona przyprowadza ludzi.
- Strony są w sitemap.xml i w stopce strony głównej (PL/UK/EN).
- Kod: `seo-pages.mjs` (treść i szablon), wywoływany z `build.mjs --web`.

## Po wgraniu na serwer (Twoje konto Google, ok. 5 minut)

1. Search Console → Sprawdzanie adresu URL → wklej `https://floorsio.pl/kalkulator-paneli/` → „Poproś o zindeksowanie”. Powtórz dla pozostałych 6 adresów. (Google pozwala na kilka–kilkanaście próśb dziennie).
2. Bing Webmaster Tools (bing.com/webmasters) → „Importuj z Google Search Console” – jedno kliknięcie, Bing i DuckDuckGo zaczną widzieć stronę.

## Darmowe kanały – kolejność według zysku do wysiłku

### 1. Profil Firmy w Google (Google Business Profile) – raczej NIE
Floorsio nie ma lokalu ani obsługi klientów na miejscu, więc profil firmy byłby niezgodny z zasadami Google (aplikacje się nie kwalifikują). Pomijamy.

### 2. Grupy na Facebooku dla monterów (największy zasięg w PL)
Szukaj: „układanie paneli”, „montaż drzwi”, „parkieciarze”, „wykończenia wnętrz – fachowcy”, „remonty zlecenia”. Czytaj regulamin grupy – w wielu reklama tylko w wątku tygodniowym. Nie wrzucaj tego samego tekstu do 10 grup jednego dnia (Facebook to blokuje jako spam) – 1–2 grupy dziennie.

Tekst (PL):
> Zrobiłem darmową aplikację dla monterów podłóg i drzwi, bo miałem dość liczenia paczek na kartce. Rysujesz pokój w telefonie (albo mierzysz dalmierzem), wybierasz ułożenie – prosto, skos, jodełka – i od razu masz rozkład paneli, listę zakupów z zapasem i wycenę w PDF dla klienta. Na koniec protokół odbioru z podpisem klienta na ekranie. Działa na Androidzie, iPhonie i komputerze, bez reklam. Szukam monterów, którzy sprawdzą i powiedzą, czego brakuje: floorsio.pl/?ref=facebook

Tekst (UK, grupy ukraińskich fachowców w Polsce):
> Зробив безкоштовний застосунок для майстрів підлоги й дверей. Малюєте кімнату в телефоні (або міряєте далекоміром), вибираєте розкладку – прямо, діагональ, ялинка – і одразу бачите розкладку ламінату, список покупок із запасом і кошторис у PDF для клієнта. Працює на Android, iPhone і комп’ютері, без реклами. Шукаю майстрів, які перевірять і скажуть, чого бракує: floorsio.pl/uk/?ref=facebook

### 3. Fora budowlane – odpowiadanie na pytania
Muratordom (forum.muratordom.pl), forum.budujemydom.pl, elektroda.pl (dział budowlany). Szukaj wątków „ile paneli kupić”, „jodełka zapas”, „ile kosztuje układanie paneli”. Odpowiedz merytorycznie (liczby jak w kalkulatorze), a link dodaj tylko jako narzędzie: „policzysz tu: floorsio.pl/kalkulator-paneli/”. Link do kalkulatora, nie do aplikacji – fora tępią reklamę, a narzędzie przepuszczają.

### 4. YouTube i TikTok – opisy już kierują na stronę
Seria 15 filmów jest zaplanowana. Dodatkowo w opisie filmów o jodełce i materiałach można dać link do kalkulatora (`floorsio.pl/kalkulator-jodelki/?ref=youtube`) – ludzie z filmu przejdą na stronę, a Google dostanie linki.

### 5. Katalogi aplikacji i „pokaż swój projekt” (linki do strony)
- alternativeto.net – dodaj Floorsio jako alternatywę dla „magicplan”, „RoomScan”, „Floor Plan Creator”.
- GitHub – repo jest publiczne: dobre README z linkiem do floorsio.pl już daje link.
- Product Hunt (EN) – jednorazowy start; najlepiej we wtorek–czwartek.
- wykop.pl (#remont, #budownictwo, #programowanie – „zrobiłem aplikację dla monterów”).
Każde z nich wymaga konta – zakładasz sam.

### 6. Hurtownie i sklepy z podłogami (lokalnie)
Wydrukowana kartka A5 z kodem QR do floorsio.pl/?ref=hurtownia przy kasie hurtowni, w której kupujesz. Monterzy tam bywają codziennie. Koszt: kartka i rozmowa z kierownikiem.

### 7. Polecenia w aplikacji
Po wysłaniu wyceny albo protokołu klient dostaje PDF – stopka „Wycena przygotowana w Floorsio” (jeśli jej jeszcze nie ma) to darmowa reklama u każdego klienta montera.

## Jak mierzyć

Panel admina → „Strona www”: źródła wejść (`ref`). Oznaczenia do używania:
`?ref=facebook`, `?ref=forum`, `?ref=hurtownia`, `?ref=youtube`, `?ref=tiktok`, `?ref=producthunt`, `?ref=alternativeto`, a strony SEO same dają `seo-kalkulator-paneli` itd.
Search Console → Skuteczność: za 2–4 tygodnie pojawią się frazy i pozycje nowych stron.

## Następne strony SEO (gdy pierwsze zaczną łapać ruch)
- „cena układania paneli za m2” – strona z widełkami robocizny 2026 (trzeba rzetelnych danych, nie zmyślać cen).
- „ile podkładu pod panele” – osobna krótka strona.
- „kalkulator paneli winylowych” / „kalkulator płytek” – te same wzory, inne słowa.
- UK: „скільки ламінату на 16 м²” – strony na konkretne metraże.
