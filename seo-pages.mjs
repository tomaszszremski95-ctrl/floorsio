// Strony pod wyszukiwarkę: darmowe kalkulatory (panele, jodełka, listwy) i wzór protokołu odbioru.
// Każda strona ma gotowy tekst w HTML (dla Google), działający kalkulator (skrypt w pliku, CSP liczy skrót)
// i zachętę do Floorsio z oznaczeniem ?ref=seo-<strona>, żeby w panelu było widać, która strona przyprowadza ludzi.
// Frazy wybrane z podpowiedzi Google (grudzień 2026): „kalkulator paneli podłogowych”, „ile paczek paneli na 20m2”,
// „układanie paneli w jodełkę ile zapasu”, „kalkulator listew przypodłogowych”, „protokół odbioru prac wzór”,
// „калькулятор ламінату”, „laminate calculator”, „herringbone calculator”.
import { mkdirSync, writeFileSync } from 'node:fs';

const SITE = 'https://floorsio.pl';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = (s) => esc(s).replace(/"/g, '&quot;');
const LOGO = '<svg viewBox="0 0 108 108" aria-hidden="true"><rect width="108" height="108" rx="26" fill="#e0742b"/><path fill="#fff" d="M33,44 L53.2,30.53 L53.2,38.53 L33,52 Z M54.8,30.53 L75,44 L75,52 L54.8,38.53 Z M33,56 L53.2,42.53 L53.2,50.53 L33,64 Z M54.8,42.53 L75,56 L75,64 L54.8,50.53 Z M33,68 L53.2,54.53 L53.2,62.53 L33,76 Z M54.8,54.53 L75,68 L75,76 L54.8,62.53 Z"/></svg>';

// ---------- teksty wspólne ----------
const UI = {
  pl: {
    home: '/', homeName: 'Floorsio', crumbs: 'Kalkulatory', calcs: 'Inne darmowe kalkulatory',
    ctaH: 'Cały pokój, nie tylko metry', ctaP: 'Floorsio liczy z rysunku pokoju: narysujesz ściany albo zmierzysz dalmierzem, wybierzesz ułożenie, a aplikacja pokaże rozkład paneli, listę zakupów z zapasem i wycenę w PDF dla klienta. Za darmo, na Androida, iPhone’a i komputer.',
    ctaBtn: 'Zobacz Floorsio za darmo', faqH: 'Pytania', terms: 'Regulamin', priv: 'Polityka prywatności', guide: 'Poradnik',
    note: 'Wynik jest szacunkiem. Przed zamówieniem sprawdź metraż w paczce i zalecenia producenta.',
  },
  uk: {
    home: '/uk/', homeName: 'Floorsio', crumbs: 'Калькулятори', calcs: 'Інші безкоштовні калькулятори',
    ctaH: 'Уся кімната, а не лише метри', ctaP: 'Floorsio рахує з плану кімнати: малюєте стіни або міряєте далекоміром, вибираєте розкладку, а застосунок покаже розкладку панелей, список покупок із запасом і кошторис у PDF для клієнта. Безкоштовно, на Android, iPhone і комп’ютер.',
    ctaBtn: 'Подивитися Floorsio безкоштовно', faqH: 'Питання', terms: 'Умови', priv: 'Конфіденційність', guide: 'Посібник',
    note: 'Результат орієнтовний. Перед замовленням перевірте площу в пачці й рекомендації виробника.',
  },
  en: {
    home: '/en/', homeName: 'Floorsio', crumbs: 'Calculators', calcs: 'More free calculators',
    ctaH: 'The whole room, not just square metres', ctaP: 'Floorsio works from a plan of the room: draw the walls or measure with a laser, pick the layout, and the app shows the plank layout, a shopping list with spare and a PDF quote for the client. Free on Android, iPhone and desktop.',
    ctaBtn: 'See Floorsio – it’s free', faqH: 'Questions', terms: 'Terms', priv: 'Privacy', guide: 'Guide',
    note: 'The result is an estimate. Check the coverage per pack and the manufacturer’s advice before ordering.',
  },
};

// ---------- tabela „ile paczek na X m²” (liczona przy budowaniu, gotowa w HTML) ----------
function packTable(lang) {
  const areas = [10, 12, 15, 16, 18, 20, 25, 30];
  const packs = [2.0, 2.22, 2.47];
  const nf = (n, d = 2) => n.toLocaleString(lang === 'uk' ? 'uk-UA' : lang === 'en' ? 'en-GB' : 'pl-PL', { minimumFractionDigits: d, maximumFractionDigits: d });
  const head = { pl: ['Powierzchnia', 'paczka'], uk: ['Площа', 'пачка'], en: ['Floor area', 'pack'] }[lang];
  const unit = { pl: 'm²', uk: 'м²', en: 'm²' }[lang];
  const rows = areas.map((a) => `<tr><th scope="row">${a} ${unit}</th>${packs.map((p) => `<td>${Math.ceil((a * 1.07) / p)}</td>`).join('')}</tr>`).join('');
  return `<div class="tbl"><table><thead><tr><th scope="col">${head[0]}</th>${packs.map((p) => `<th scope="col">${head[1]} ${nf(p)} ${unit}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

// ---------- strony ----------
// calc: [pola], script: funkcja liczenia (tekst JS, dostaje obiekt v z wartościami pól i zwraca listę [etykieta, wynik])
const PAGES = [
  {
    slug: 'kalkulator-paneli', lang: 'pl', alt: { uk: 'uk/kalkulyator-laminatu', en: 'en/laminate-calculator' },
    title: 'Kalkulator paneli podłogowych – ile paczek na pokój | Floorsio',
    desc: 'Darmowy kalkulator paneli: podaj wymiary pokoju i metraż w paczce, a policzy paczki paneli z zapasem, podkład i listwy przypodłogowe. Tabela: ile paczek paneli na 10–30 m².',
    h1: 'Kalkulator paneli podłogowych', short: 'Kalkulator paneli',
    lead: 'Ile paczek paneli kupić na pokój? Wpisz wymiary i metraż w paczce – kalkulator doliczy zapas na docinki, podkład i listwy.',
    fields: [
      ['len', 'Długość pokoju (m)', 5, 0.01], ['wid', 'Szerokość pokoju (m)', 4, 0.01],
      ['pack', 'Metraż w paczce (m²)', 2.22, 0.001], ['doors', 'Szerokość drzwi razem (m)', 0.9, 0.01],
      ['waste', 'Sposób układania', 7, null, [[5, 'Prosto, duży pokój (5%)'], [7, 'Prosto, typowy pokój (7%)'], [10, 'Prosto, dużo narożników (10%)'], [12, 'Po skosie (12%)'], [12, 'Jodełka klasyczna (12%)'], [15, 'Jodełka francuska (15%)']]],
    ],
    out: ['Powierzchnia', 'Panele z zapasem', 'Paczek do kupienia', 'Podkład', 'Listwy przypodłogowe (po 2,5 m)'],
    body: () => `
<h2>Jak policzyć ilość paneli do pokoju</h2>
<p>Pomnóż długość przez szerokość pokoju – to powierzchnia podłogi. Do niej doliczasz zapas na docinki: przy układaniu prosto zwykle 5–7%, w pokoju z wnękami i słupami do 10%, po skosie i w jodełkę 12–15%. Wynik dzielisz przez metraż w paczce (jest na etykiecie, najczęściej 1,9–2,5 m²) i zaokrąglasz w górę.</p>
<p>Przykład: pokój 5 × 4 m to 20 m². Z zapasem 7% wychodzi 21,4 m². Przy paczce 2,22 m² potrzebujesz 21,4 ÷ 2,22 = 9,64, czyli <strong>10 paczek</strong>.</p>
<h2>Ile paczek paneli na 10, 15, 20 i 30 m²</h2>
<p>Tabela dla układania prosto z zapasem 7%, dla trzech popularnych rozmiarów paczek.</p>
${packTable('pl')}
<h2>Ile podkładu pod panele</h2>
<p>Podkład kupujesz na powierzchnię podłogi plus około 5% na docinki i zakłady. Pasy podkładu układa się na styk, prostopadle do paneli – nie na zakładkę, chyba że producent każe inaczej. Folię paroizolacyjną na wylewce zakłada się na zakład 20 cm i wywija na ściany.</p>
<h2>Ile listew przypodłogowych</h2>
<p>Zmierz obwód pokoju, odejmij szerokość drzwi i dolicz około 10% na cięcia pod kątem w narożnikach. Dokładniej policzysz w <a href="/kalkulator-listew/">kalkulatorze listew przypodłogowych</a>.</p>`,
    faq: [
      ['Ile zapasu paneli kupić?', 'Przy układaniu prosto w zwykłym pokoju 5–7%. Przy wielu narożnikach i wnękach do 10%, po skosie i w jodełkę 12–15%. Warto zostawić jedną paczkę na naprawy.'],
      ['Ile paczek paneli na 20 m²?', 'Przy paczce 2,22 m² i zapasie 7% – 10 paczek. Przy paczce 2,0 m² – 11 paczek, przy 2,47 m² – 9 paczek.'],
      ['Czy wliczać powierzchnię pod szafami?', 'Pod zabudową na stałe zwykle nie układa się paneli. Pod meble wolnostojące – tak, bo panele muszą mieć swobodę ruchu, a meble się przestawia.'],
    ],
  },
  {
    slug: 'kalkulator-jodelki', lang: 'pl', alt: { en: 'en/herringbone-calculator' },
    title: 'Kalkulator jodełki – ile paneli i paczek na jodełkę | Floorsio',
    desc: 'Darmowy kalkulator do jodełki klasycznej i francuskiej: liczba deszczułek, paczek A i B i zapas na docinki. Ile zapasu przy układaniu paneli w jodełkę.',
    h1: 'Kalkulator jodełki', short: 'Kalkulator jodełki',
    lead: 'Policz deszczułki i paczki do jodełki klasycznej lub francuskiej – z zapasem na docinki przy ścianach.',
    fields: [
      ['area', 'Powierzchnia podłogi (m²)', 20, 0.01], ['pl', 'Długość deszczułki (mm)', 600, 1], ['pw', 'Szerokość deszczułki (mm)', 120, 1],
      ['per', 'Sztuk w paczce', 18, 1],
      ['waste', 'Wzór', 12, null, [[10, 'Jodełka klasyczna, duży pokój (10%)'], [12, 'Jodełka klasyczna (12%)'], [15, 'Jodełka francuska (15%)'], [18, 'Jodełka francuska, mały pokój (18%)']]],
    ],
    out: ['Powierzchnia z zapasem', 'Deszczułek razem', 'Paczek A (lewe)', 'Paczek B (prawe)'],
    body: () => `
<h2>Ile zapasu przy jodełce</h2>
<p>Jodełka daje więcej odpadu niż układanie prosto, bo każda deszczułka przy ścianie jest docinana pod kątem. Przy jodełce klasycznej przyjmuje się 10–12% zapasu, przy francuskiej (deszczułki cięte pod kątem 45° lub 30°) 15% i więcej. W małych pokojach i korytarzach zapas rośnie, bo docinek przy ścianach jest więcej w stosunku do powierzchni.</p>
<h2>Paczki A i B</h2>
<p>Panele do jodełki są lewe i prawe – sprzedawane w osobnych paczkach oznaczonych A i B (albo L i R). Na podłogę idzie ich tyle samo, więc kupujesz po równo jednych i drugich.</p>
<h2>Od czego zacząć układanie</h2>
<p>Jodełkę zaczyna się od osi pokoju, a nie od ściany – najczęściej od linii widocznej od wejścia albo od okna. Pierwsze rzędy warto skleić na sucho w „choinkę” i dopiero ją dosunąć do sznurka. W Floorsio zobaczysz na rysunku pokoju, jak wypadną docinki przy ścianach, zanim zaczniesz.</p>`,
    faq: [
      ['Ile zapasu przy jodełce francuskiej?', 'Zwykle 15%, w małych pomieszczeniach nawet 18–20%. Przy jodełce klasycznej 10–12%.'],
      ['Ile kosztuje układanie paneli w jodełkę?', 'Robocizna przy jodełce jest wyraźnie droższa niż przy układaniu prosto – często dwa razy. Cena zależy od regionu, podłoża i tego, czy deszczułki są klejone. W Floorsio ustawisz własną stawkę za m² dla każdego wzoru.'],
      ['Czy jodełkę z paneli trzeba kleić?', 'Panele laminowane w jodełkę zwykle łączy się na zamek, jak zwykłe panele. Deski drewniane i winyl klejony – klei się do podłoża.'],
    ],
  },
  {
    slug: 'kalkulator-listew', lang: 'pl', alt: {},
    title: 'Kalkulator listew przypodłogowych – ile listew na pokój | Floorsio',
    desc: 'Darmowy kalkulator listew przypodłogowych: z wymiarów pokoju i drzwi policzy metry i sztuki listew, narożniki wewnętrzne i zewnętrzne oraz zaślepki.',
    h1: 'Kalkulator listew przypodłogowych', short: 'Kalkulator listew',
    lead: 'Ile listew przypodłogowych kupić? Podaj wymiary pokoju, drzwi i długość listwy – policzy sztuki z zapasem na cięcia.',
    fields: [
      ['len', 'Długość pokoju (m)', 5, 0.01], ['wid', 'Szerokość pokoju (m)', 4, 0.01], ['nd', 'Liczba drzwi', 1, 1], ['dw', 'Szerokość drzwi (m)', 0.9, 0.01],
      ['sl', 'Długość listwy (m)', 2.5, 0.01], ['ext', 'Narożniki zewnętrzne (np. przy wnęce)', 0, 1],
    ],
    out: ['Obwód bez drzwi', 'Listew do kupienia', 'Narożniki wewnętrzne', 'Narożniki zewnętrzne', 'Zaślepki'],
    body: () => `
<h2>Jak policzyć listwy przypodłogowe</h2>
<p>Obwód pokoju to dwa razy długość plus dwa razy szerokość. Odejmij szerokość drzwi – przy drzwiach listwy się nie montuje. Do wyniku dolicz około 10% na cięcia pod kątem i dopasowanie, podziel przez długość listwy i zaokrąglij w górę.</p>
<p>Prostokątny pokój ma 4 narożniki wewnętrzne. Narożniki zewnętrzne pojawiają się przy wnękach, kominach i słupach. Przy każdych drzwiach listwa kończy się zaślepką – po jednej z każdej strony.</p>
<h2>Listwy MDF, PCV czy drewniane</h2>
<p>Listwy MDF maluje się i przykleja albo montuje na klipsy, PCV z kanałem na kabel mocuje się na klipsy, a drewniane – na kołki lub klej. Kolor najczęściej dobiera się do drzwi albo ścian, nie do podłogi.</p>`,
    faq: [
      ['Ile zapasu listew kupić?', 'Około 10%. Przy wielu krótkich odcinkach (wnęki, skosy) lepiej 15%, bo z resztek krótszych niż 30 cm niewiele się zrobi.'],
      ['Czy listwę montuje się przy drzwiach balkonowych?', 'Zwykle tak – pod drzwiami balkonowymi i oknami tarasowymi podłoga biegnie do ramy, a listwa kończy się przy ościeżnicy. Przy drzwiach wewnętrznych listwy nie ma.'],
    ],
  },
  {
    slug: 'protokol-odbioru-prac', lang: 'pl', alt: {},
    title: 'Protokół odbioru prac – wzór do druku i PDF | Floorsio',
    desc: 'Darmowy wzór protokołu odbioru prac remontowych i podłogowych: uzupełnij na stronie, wydrukuj albo zapisz jako PDF. Bez rejestracji.',
    h1: 'Protokół odbioru prac – wzór', short: 'Protokół odbioru',
    lead: 'Uzupełnij pola na stronie i wydrukuj albo zapisz jako PDF. Wzór pasuje do układania podłóg, montażu drzwi i innych prac remontowych.',
    form: true,
    body: () => `
<h2>Co powinien zawierać protokół odbioru</h2>
<p>Dane zamawiającego i wykonawcy, adres, zakres wykonanych prac, daty, stwierdzone usterki z terminem ich usunięcia oraz podpisy obu stron. Protokół podpisany bez uwag potwierdza, że prace zostały wykonane, i zwykle otwiera termin płatności.</p>
<h2>Usterki przy odbiorze</h2>
<p>Każdą usterkę wpisz osobno i konkretnie: gdzie, co i do kiedy zostanie poprawione. Zdjęcia usterek warto zrobić od razu, przy kliencie. Ten wzór jest ogólny – przy większych umowach sprawdź, czy umowa nie wymaga dodatkowych zapisów.</p>`,
    faq: [
      ['Czy protokół odbioru musi być podpisany przez obie strony?', 'Tak, podpisują zamawiający i wykonawca. Jeśli klient odmawia podpisu, warto zapisać powód odmowy i datę.'],
      ['Czy można podpisać protokół na telefonie?', 'Tak. W Floorsio klient podpisuje protokół palcem na ekranie, a PDF z podpisem i zdjęciami zapisuje się przy zleceniu.'],
    ],
  },
  {
    slug: 'uk/kalkulyator-laminatu', lang: 'uk', alt: { pl: 'kalkulator-paneli', en: 'en/laminate-calculator' },
    title: 'Калькулятор ламінату – скільки пачок на кімнату | Floorsio',
    desc: 'Безкоштовний калькулятор ламінату: введіть розміри кімнати й площу в пачці – порахує пачки ламінату із запасом, підкладку та плінтуси. Таблиця: скільки пачок на 10–30 м².',
    h1: 'Калькулятор ламінату', short: 'Калькулятор ламінату',
    lead: 'Скільки пачок ламінату купити на кімнату? Введіть розміри й площу в пачці – калькулятор додасть запас на підрізання, підкладку й плінтуси.',
    fields: [
      ['len', 'Довжина кімнати (м)', 5, 0.01], ['wid', 'Ширина кімнати (м)', 4, 0.01],
      ['pack', 'Площа в пачці (м²)', 2.22, 0.001], ['doors', 'Ширина дверей разом (м)', 0.9, 0.01],
      ['waste', 'Спосіб укладання', 7, null, [[5, 'Прямо, велика кімната (5%)'], [7, 'Прямо, звичайна кімната (7%)'], [10, 'Прямо, багато кутів (10%)'], [12, 'По діагоналі (12%)'], [12, 'Ялинка (12%)'], [15, 'Французька ялинка (15%)']]],
    ],
    out: ['Площа', 'Ламінат із запасом', 'Пачок купити', 'Підкладка', 'Плінтуси (по 2,5 м)'],
    body: () => `
<h2>Як порахувати ламінат на кімнату</h2>
<p>Помножте довжину на ширину кімнати – це площа підлоги. Додайте запас на підрізання: при прямому укладанні зазвичай 5–7%, у кімнаті з нішами до 10%, по діагоналі та ялинкою 12–15%. Поділіть на площу в пачці (вказана на етикетці, найчастіше 1,9–2,5 м²) і округліть угору.</p>
<p>Приклад: кімната 5 × 4 м – це 20 м². Із запасом 7% виходить 21,4 м². При пачці 2,22 м² потрібно 21,4 ÷ 2,22 = 9,64, тобто <strong>10 пачок</strong>.</p>
<h2>Скільки ламінату на 10, 15, 20 і 30 м²</h2>
<p>Таблиця для прямого укладання із запасом 7% для трьох поширених розмірів пачок.</p>
${packTable('uk')}
<h2>Скільки підкладки під ламінат</h2>
<p>Підкладку беруть на площу підлоги плюс близько 5% на підрізання. Смуги підкладки кладуть встик, перпендикулярно до панелей.</p>`,
    faq: [
      ['Скільки запасу ламінату брати?', 'При прямому укладанні у звичайній кімнаті 5–7%. Якщо багато кутів і ніш – до 10%, по діагоналі та ялинкою 12–15%.'],
      ['Скільки пачок ламінату на 16 м²?', 'При пачці 2,22 м² і запасі 7% – 8 пачок. При пачці 2,0 м² – 9 пачок.'],
    ],
  },
  {
    slug: 'en/laminate-calculator', lang: 'en', alt: { pl: 'kalkulator-paneli', uk: 'uk/kalkulyator-laminatu' },
    title: 'Laminate flooring calculator – how many packs | Floorsio',
    desc: 'Free laminate calculator: enter the room size and coverage per pack to get the number of packs with spare, underlay and skirting boards. Table for 10–30 m².',
    h1: 'Laminate flooring calculator', short: 'Laminate calculator',
    lead: 'How many packs of laminate for a room? Enter the size and the coverage per pack – the calculator adds spare for cuts, underlay and skirting.',
    fields: [
      ['len', 'Room length (m)', 5, 0.01], ['wid', 'Room width (m)', 4, 0.01],
      ['pack', 'Coverage per pack (m²)', 2.22, 0.001], ['doors', 'Total door width (m)', 0.9, 0.01],
      ['waste', 'Layout', 7, null, [[5, 'Straight, large room (5%)'], [7, 'Straight, typical room (7%)'], [10, 'Straight, many corners (10%)'], [12, 'Diagonal (12%)'], [12, 'Herringbone (12%)'], [15, 'Chevron (15%)']]],
    ],
    out: ['Floor area', 'Laminate with spare', 'Packs to buy', 'Underlay', 'Skirting (2.5 m lengths)'],
    body: () => `
<h2>How to work out laminate for a room</h2>
<p>Multiply the room length by the width to get the floor area. Add spare for cuts: 5–7% for a straight layout, up to 10% for rooms with alcoves, 12–15% for diagonal and herringbone. Divide by the coverage per pack (on the label, usually 1.9–2.5 m²) and round up.</p>
<p>Example: a 5 × 4 m room is 20 m². With 7% spare that’s 21.4 m². With 2.22 m² packs you need 21.4 ÷ 2.22 = 9.64, so <strong>10 packs</strong>.</p>
<h2>How many packs for 10, 15, 20 and 30 m²</h2>
<p>Straight layout with 7% spare, for three common pack sizes.</p>
${packTable('en')}`,
    faq: [
      ['How much spare laminate should I buy?', '5–7% for a straight layout in a normal room, up to 10% with many corners, 12–15% for diagonal and herringbone. Keep one pack for repairs.'],
      ['How many packs for 20 m²?', 'With 2.22 m² packs and 7% spare – 10 packs. With 2.0 m² packs – 11, with 2.47 m² packs – 9.'],
    ],
  },
  {
    slug: 'en/herringbone-calculator', lang: 'en', alt: { pl: 'kalkulator-jodelki' },
    title: 'Herringbone floor calculator – planks and packs | Floorsio',
    desc: 'Free herringbone and chevron calculator: number of planks, A and B packs and waste allowance for cuts at the walls.',
    h1: 'Herringbone floor calculator', short: 'Herringbone calculator',
    lead: 'Work out planks and packs for herringbone or chevron – with spare for the angled cuts at the walls.',
    fields: [
      ['area', 'Floor area (m²)', 20, 0.01], ['pl', 'Plank length (mm)', 600, 1], ['pw', 'Plank width (mm)', 120, 1],
      ['per', 'Planks per pack', 18, 1],
      ['waste', 'Pattern', 12, null, [[10, 'Herringbone, large room (10%)'], [12, 'Herringbone (12%)'], [15, 'Chevron (15%)'], [18, 'Chevron, small room (18%)']]],
    ],
    out: ['Area with spare', 'Planks in total', 'Packs A (left)', 'Packs B (right)'],
    body: () => `
<h2>How much waste for herringbone</h2>
<p>Herringbone wastes more than a straight layout because every plank at the wall is cut at an angle. Allow 10–12% for classic herringbone and 15% or more for chevron. Small rooms and hallways need more, as there are more wall cuts per square metre.</p>
<h2>A and B packs</h2>
<p>Herringbone planks come as left and right versions in separate packs marked A and B (or L and R). You lay the same number of each, so buy them in equal amounts.</p>`,
    faq: [
      ['How much extra for chevron?', 'Usually 15%, and 18–20% in small rooms. Classic herringbone needs 10–12%.'],
    ],
  },
];

// ---------- skrypt kalkulatora (w przeglądarce) ----------
const CALC = {
  'kalkulator-paneli': 'panels', 'uk/kalkulyator-laminatu': 'panels', 'en/laminate-calculator': 'panels',
  'kalkulator-jodelki': 'herring', 'en/herringbone-calculator': 'herring', 'kalkulator-listew': 'skirt',
};
function calcScript(kind, lang, outLabels) {
  const loc = { pl: 'pl-PL', uk: 'uk-UA', en: 'en-GB' }[lang];
  const u = { pl: { m2: 'm²', m: 'm', pcs: 'szt.', packs: 'paczek', rolls: 'rolek po 10 m²' }, uk: { m2: 'м²', m: 'м', pcs: 'шт.', packs: 'пачок', rolls: 'рулонів по 10 м²' }, en: { m2: 'm²', m: 'm', pcs: 'pcs', packs: 'packs', rolls: 'rolls of 10 m²' } }[lang];
  const fn = {
    panels: `var A=v.len*v.wid, need=A*(1+v.waste/100), packs=Math.ceil(need/v.pack-1e-9), under=A*1.05, per=Math.max(0,2*(v.len+v.wid)-v.doors), sk=Math.ceil(per*1.1/2.5-1e-9);
      return [f(A,2)+' ${u.m2}', f(need,2)+' ${u.m2}', packs+' ('+f(packs*v.pack,2)+' ${u.m2})', f(under,1)+' ${u.m2} ≈ '+Math.ceil(under/10-1e-9)+' ${u.rolls}', sk+' ${u.pcs} ('+f(per,2)+' ${u.m})'];`,
    herring: `var need=v.area*(1+v.waste/100), one=v.pl*v.pw/1e6, planks=Math.ceil(need/one-1e-9); if(planks%2)planks++; var p=Math.ceil(planks/2/v.per-1e-9);
      return [f(need,2)+' ${u.m2}', planks+' ${u.pcs}', p+' ${u.packs}', p+' ${u.packs}'];`,
    skirt: `var per=Math.max(0,2*(v.len+v.wid)-v.nd*v.dw), pcs=Math.ceil(per*1.1/v.sl-1e-9);
      return [f(per,2)+' ${u.m}', pcs+' ${u.pcs} ('+f(pcs*v.sl,1)+' ${u.m})', (4+v.ext)+' ${u.pcs}', v.ext+' ${u.pcs}', (2*v.nd)+' ${u.pcs}'];`,
  }[kind];
  return `(function(){var form=document.getElementById('calc'),out=document.getElementById('res');
function f(n,d){return n.toLocaleString('${loc}',{minimumFractionDigits:d,maximumFractionDigits:d});}
function calc(v){${fn}}
function run(){var v={},ok=true;[].forEach.call(form.elements,function(e){if(!e.name)return;var x=parseFloat(String(e.value).replace(',','.'));if(!(x>=0)){ok=false;}v[e.name]=x;});
if(!ok){return;}var r=calc(v),L=${JSON.stringify(outLabels)};out.innerHTML='';
r.forEach(function(t,i){var dt=document.createElement('dt');dt.textContent=L[i];var dd=document.createElement('dd');dd.textContent=t;if(i===${kind === 'herring' ? 1 : kind === 'skirt' ? 1 : 2})dd.className='big';out.appendChild(dt);out.appendChild(dd);});}
form.addEventListener('input',run);form.addEventListener('submit',function(e){e.preventDefault();run();});run();})();`;
}

// ---------- formularz protokołu ----------
function protocolForm() {
  const f = (label, rows = 1) => `<label class="pf"><span>${label}</span>${rows > 1 ? `<textarea rows="${rows}"></textarea>` : '<input type="text">'}</label>`;
  return `<form class="proto" id="proto">
<p class="proto-h">PROTOKÓŁ ODBIORU PRAC</p>
<div class="two">${f('Miejscowość i data')}${f('Adres wykonania prac')}</div>
<div class="two">${f('Zamawiający (imię i nazwisko / firma)', 2)}${f('Wykonawca (imię i nazwisko / firma, NIP)', 2)}</div>
${f('Zakres wykonanych prac (np. ułożenie paneli 46 m², montaż listew, montaż 3 skrzydeł drzwiowych)', 3)}
<div class="two">${f('Data rozpoczęcia prac')}${f('Data zakończenia prac')}</div>
${f('Stwierdzone usterki i uwagi (jeśli brak – wpisz „brak”)', 3)}
${f('Termin usunięcia usterek')}
<p class="pf-decl">Zamawiający oświadcza, że prace zostały wykonane zgodnie z zakresem i odbiera je <span class="nowrap">☐ bez zastrzeżeń</span> <span class="nowrap">☐ z zastrzeżeniami wpisanymi powyżej</span>.</p>
<div class="two sig"><div><span></span>Podpis zamawiającego</div><div><span></span>Podpis wykonawcy</div></div>
</form>
<p class="no-print"><button type="button" class="btn" id="print">Drukuj albo zapisz jako PDF</button></p>`;
}

// ---------- szablon ----------
function page(p, all) {
  const ui = UI[p.lang];
  const url = `${SITE}/${p.slug}/`;
  const alts = { [p.lang]: p.slug, ...p.alt };
  const hreflang = Object.entries(alts).map(([l, s]) => `<link rel="alternate" hreflang="${l}" href="${SITE}/${s}/">`).join('\n');
  const others = all.filter((o) => o.lang === p.lang && o.slug !== p.slug);
  const ld = [
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: p.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Floorsio', item: `${SITE}${ui.home}` },
      { '@type': 'ListItem', position: 2, name: p.short, item: url },
    ] },
  ];
  const fields = (p.fields || []).map(([name, label, def, step, opts]) => opts
    ? `<label><span>${esc(label)}</span><select name="${name}">${opts.map(([val, t], i) => `<option value="${val}"${i === opts.findIndex((o) => o[0] === def) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`
    : `<label><span>${esc(label)}</span><input name="${name}" type="number" inputmode="decimal" min="0" step="${step}" value="${def}"></label>`).join('');
  const kind = CALC[p.slug];
  const script = kind ? calcScript(kind, p.lang, p.out) : `document.getElementById('print').addEventListener('click',function(){window.print();});`;
  const ref = `?ref=seo-${p.slug.replace(/\//g, '-')}`;
  return `<!DOCTYPE html>
<html lang="${p.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(p.title)}</title>
<meta name="description" content="${attr(p.desc)}">
<link rel="canonical" href="${url}">
${hreflang}
<meta name="theme-color" content="#24211e">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:title" content="${attr(p.title)}">
<meta property="og:description" content="${attr(p.desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/img/og-${p.lang}.jpg">
<script type="application/ld+json">
${JSON.stringify(ld)}
</script>
<style>
:root { --beton:#24211e; --wylewka:#2e2a26; --szew:#3d3833; --kreda:#f2ede4; --kreda-2:#bdb4a8; --pom:#e0742b; --miara:#2f7de1;
  --display:"Bahnschrift","Roboto Condensed","sans-serif-condensed","Arial Narrow",system-ui,sans-serif; --body:system-ui,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif; }
* { box-sizing:border-box; }
html { -webkit-text-size-adjust:100%; }
body { margin:0; background:var(--beton); color:var(--kreda); font:17px/1.6 var(--body); }
a { color:#8fb8f0; }
:focus-visible { outline:3px solid var(--miara); outline-offset:3px; border-radius:6px; }
.wrap { width:min(860px, 100% - 40px); margin:0 auto; }
.top { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:18px 0; }
.brand { display:flex; align-items:center; gap:10px; color:var(--kreda); text-decoration:none; font:700 22px/1 var(--display); }
.brand svg { width:36px; height:36px; }
.top a.go { color:var(--kreda); font-weight:700; text-decoration:none; padding:9px 14px; border-radius:10px; border:2px solid var(--szew); font-size:15px; }
nav.crumbs { font-size:14px; color:var(--kreda-2); }
nav.crumbs a { color:var(--kreda-2); }
h1, h2 { font-family:var(--display); font-stretch:condensed; line-height:1.05; }
h1 { font-size:clamp(40px, 7vw, 64px); margin:10px 0 0; }
h2 { font-size:30px; margin:40px 0 10px; }
.lead { color:var(--kreda-2); font-size:19px; margin:14px 0 26px; max-width:60ch; }
.card { background:var(--wylewka); border:1px solid var(--szew); border-radius:18px; padding:22px; display:grid; gap:22px; }
@media (min-width:760px) { .card { grid-template-columns:1.1fr 1fr; } }
form#calc { display:grid; gap:12px; }
form#calc label, .pf { display:grid; gap:4px; font-size:15px; color:var(--kreda-2); }
input, select, textarea { font:inherit; color:var(--kreda); background:var(--beton); border:2px solid var(--szew); border-radius:10px; padding:10px 12px; width:100%; }
input:focus, select:focus, textarea:focus { border-color:var(--miara); outline:none; }
dl#res { margin:0; display:grid; grid-template-columns:1fr auto; gap:8px 14px; align-content:start; }
dl#res dt { color:var(--kreda-2); }
dl#res dd { margin:0; text-align:right; font-weight:700; font-variant-numeric:tabular-nums; }
dl#res dd.big { font:700 30px/1 var(--display); color:var(--pom); }
.note { font-size:14px; color:var(--kreda-2); margin:10px 0 0; }
.tbl { overflow-x:auto; }
table { border-collapse:collapse; width:100%; font-variant-numeric:tabular-nums; }
th, td { border-bottom:1px solid var(--szew); padding:8px 10px; text-align:right; }
th:first-child { text-align:left; }
thead th { color:var(--kreda-2); font-weight:600; font-size:15px; }
details { border-bottom:1px solid var(--szew); padding:12px 0; }
summary { cursor:pointer; font-weight:700; }
.cta { margin:44px 0; padding:26px; border-radius:18px; background:linear-gradient(135deg, rgba(224,116,43,.16), rgba(47,125,225,.08)); border:1px solid var(--szew); }
.cta h2 { margin-top:0; }
.btn { display:inline-block; background:var(--pom); color:#fff; font-weight:700; text-decoration:none; border:0; border-radius:12px; padding:13px 20px; font-size:17px; cursor:pointer; }
.more ul { padding-left:20px; }
footer { border-top:1px solid var(--szew); padding:22px 0 40px; color:var(--kreda-2); font-size:14px; }
footer nav { display:flex; flex-wrap:wrap; gap:6px 16px; }
footer a { color:var(--kreda-2); }
.proto { background:#fff; color:#111; border-radius:14px; padding:26px; display:grid; gap:14px; }
.proto .pf { color:#444; }
.proto input, .proto textarea { background:#fff; color:#111; border:1px solid #bbb; }
.proto-h { font:700 24px/1.1 var(--display); text-align:center; margin:0 0 6px; letter-spacing:.02em; }
.two { display:grid; gap:14px; }
@media (min-width:640px) { .two { grid-template-columns:1fr 1fr; } }
.sig div { display:grid; gap:4px; font-size:14px; color:#444; text-align:center; }
.sig span { display:block; height:60px; border-bottom:1px solid #555; }
.pf-decl { margin:4px 0; }
.nowrap { white-space:nowrap; }
@media print {
  body { background:#fff; color:#000; }
  .top, nav.crumbs, h1, .lead, .no-print, .after, .cta, footer { display:none !important; }
  .proto { padding:0; border-radius:0; }
  .proto input, .proto textarea { border:0; border-bottom:1px dotted #888; border-radius:0; resize:none; }
}
</style>
</head>
<body>
<header class="wrap top">
  <a class="brand" href="${ui.home}" aria-label="Floorsio">${LOGO}<span>Floorsio</span></a>
  <a class="go" href="${ui.home}${ref}">${esc(ui.homeName)}</a>
</header>
<main class="wrap">
  <nav class="crumbs" aria-label="breadcrumb"><a href="${ui.home}">Floorsio</a> › ${esc(p.short)}</nav>
  <h1>${esc(p.h1)}</h1>
  <p class="lead">${esc(p.lead)}</p>
  ${p.form ? protocolForm() : `<section class="card" aria-label="${attr(p.short)}">
    <form id="calc">${fields}</form>
    <div><dl id="res" aria-live="polite"></dl><p class="note">${esc(ui.note)}</p></div>
  </section>`}
  <div class="after">
  ${p.body()}
  <h2>${esc(ui.faqH)}</h2>
  ${p.faq.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n  ')}
  </div>
  <section class="cta">
    <h2>${esc(ui.ctaH)}</h2>
    <p>${esc(ui.ctaP)}</p>
    <a class="btn" href="${ui.home}${ref}">${esc(ui.ctaBtn)}</a>
  </section>
  ${others.length ? `<section class="more after"><h2>${esc(ui.calcs)}</h2><ul>${others.map((o) => `<li><a href="/${o.slug}/">${esc(o.h1)}</a></li>`).join('')}</ul></section>` : ''}
</main>
<footer>
  <div class="wrap">
    <nav><a href="${ui.home}">Floorsio</a><a href="/poradnik.html">${esc(ui.guide)}</a><a href="/regulamin.html">${esc(ui.terms)}</a><a href="/prywatnosc.html">${esc(ui.priv)}</a></nav>
  </div>
</footer>
<script>
${script}
</script>
<script src="/stat.js" defer></script>
</body>
</html>
`;
}

// Buduje strony do katalogu out. Zwraca: listę plików (do CSP i licznika), wpisy mapy strony i linki do stopki strony głównej.
export function buildSeoPages(out, lastmod) {
  const files = [];
  for (const p of PAGES) {
    mkdirSync(`${out}/${p.slug}`, { recursive: true });
    const file = `${out}/${p.slug}/index.html`;
    writeFileSync(file, page(p, PAGES));
    files.push(file);
  }
  const sitemap = PAGES.map((p) => {
    const alts = { [p.lang]: p.slug, ...p.alt };
    const x = Object.keys(alts).length > 1 ? Object.entries(alts).map(([l, s]) => `<xhtml:link rel="alternate" hreflang="${l}" href="${SITE}/${s}/"/>`).join('') : '';
    return `<url><loc>${SITE}/${p.slug}/</loc><lastmod>${lastmod}</lastmod>${x}</url>`;
  });
  const links = {};
  for (const l of ['pl', 'uk', 'en']) links[l] = PAGES.filter((p) => p.lang === l).map((p) => `<a href="/${p.slug}/">${esc(p.short)}</a>`).join('\n      ');
  return { files, sitemap, links };
}
