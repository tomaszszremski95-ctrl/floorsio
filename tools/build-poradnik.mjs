// Poradnik Floorsio (PL / UK / EN) → site/poradnik.html. Treść poprawiaj tutaj, potem: node tools/build-poradnik.mjs
// Zapis w tekstach: [[Przycisk]] – nazwa przycisku z aplikacji (dokładnie jak w tłumaczeniach aplikacji), **pogrubienie**.
import { writeFileSync } from 'node:fs';

const LANGS = ['pl', 'uk', 'en'];
const UI = {
  pl: { title: 'Poradnik Floorsio', desc: 'Jak korzystać z Floorsio krok po kroku: pomiar pomieszczenia, ułożenie podłogi, materiały, wycena, drzwi i protokół odbioru.',
    h1: 'Poradnik', lead: 'Od pierwszego pomiaru do podpisanego protokołu. Każdy rozdział to kilka kroków – z nazwami przycisków dokładnie takimi, jak w aplikacji.',
    toc: 'Spis treści', open: 'Otwórz aplikację', tip: 'Wskazówka', home: 'Strona główna', terms: 'Regulamin', priv: 'Polityka prywatności', del: 'Usuwanie konta',
    endH: 'Nie ma tu odpowiedzi?', endP: 'Napisz do nas – czytamy każdą wiadomość.', top: 'Do góry', shotAlt: 'Ekran aplikacji Floorsio' },
  uk: { title: 'Порадник Floorsio', desc: 'Як користуватися Floorsio крок за кроком: замір приміщення, розкладка підлоги, матеріали, кошторис, двері та акт приймання.',
    h1: 'Порадник', lead: 'Від першого заміру до підписаного акта. Кожен розділ – кілька кроків із назвами кнопок саме такими, як у застосунку.',
    toc: 'Зміст', open: 'Відкрити застосунок', tip: 'Порада', home: 'Головна', terms: 'Регламент (PL)', priv: 'Політика конфіденційності (PL)', del: 'Видалення облікового запису (PL)',
    endH: 'Не знайшли відповіді?', endP: 'Напишіть нам – ми читаємо кожен лист.', top: 'Вгору', shotAlt: 'Екран застосунку Floorsio' },
  en: { title: 'Floorsio guide', desc: 'How to use Floorsio step by step: measuring a room, floor layout, materials, quotes, doors and the handover report.',
    h1: 'Guide', lead: 'From the first measurement to a signed handover report. Each chapter is a few steps, with button names exactly as they appear in the app.',
    toc: 'Contents', open: 'Open the app', tip: 'Tip', home: 'Home', terms: 'Terms (PL)', priv: 'Privacy policy (PL)', del: 'Account deletion (PL)',
    endH: 'Can’t find the answer?', endP: 'Write to us – we read every message.', top: 'Back to top', shotAlt: 'Floorsio app screen' },
};

// Rozdziały: id (kotwica), shot (zrzut z site/img/<lang>-<shot>.webp), list: 'ol' (kolejne kroki) albo 'ul' (osobne sprawy)
const S = [
  { id: 'start', shot: 'home', list: 'ol',
    pl: { h: 'Pierwsze kroki', p: 'Na Androidzie Floorsio działa jako aplikacja, a na iPhonie i komputerze w przeglądarce – wszędzie na tym samym koncie.',
      s: ['**Android:** na stronie głównej dotknij „Zainstaluj na telefonie” i wybierz instalację prosto ze strony (polecane – aktualizuje się sama) albo plik APK.',
        '**iPhone i komputer:** otwórz floorsio.pl/app w Safari lub Chrome. Na iPhonie dodasz ikonę przez Udostępnij → „Do ekranu początkowego”.',
        'Dotknij [[Załóż konto]] i wpisz login, hasło (co najmniej 8 znaków) oraz e-mail.',
        'Kliknij link w e-mailu powitalnym, żeby potwierdzić adres. Nie widzisz go? Zajrzyj do spamu. Do tego czasu zlecenia zostają tylko w telefonie, a konto niepotwierdzone w ciągu 3 dni znika.',
        'Zapisz **klucz odzyskiwania** – aplikacja pokaże go raz, zaraz po założeniu konta. Kartka albo menedżer haseł wystarczą.'],
      tip: 'Zanim wyślesz pierwszą wycenę, wejdź w [[Ustawienia]] → [[Dane firmy (na wycenach)]] i dodaj [[Logo firmy]]. Nazwa, NIP, telefon i numer konta trafią na każdą wycenę i protokół.' },
    uk: { h: 'Перші кроки', p: 'На Android Floorsio працює як застосунок, а на iPhone і комп’ютері – у браузері. Усюди той самий обліковий запис.',
      s: ['**Android:** на головній сторінці натисніть «Встановити на телефон» і виберіть встановлення просто зі сторінки (рекомендуємо – оновлюється сама) або файл APK.',
        '**iPhone і комп’ютер:** відкрийте floorsio.pl/app у Safari або Chrome. На iPhone іконку додасте через Поділитися → «На початковий екран».',
        'Натисніть [[Створити обліковий запис]] і введіть логін, пароль (щонайменше 8 символів) та e-mail.',
        'Натисніть посилання у вітальному листі, щоб підтвердити адресу. Не бачите листа? Перевірте спам. До того часу замовлення зберігаються лише в телефоні, а непідтверджений обліковий запис зникає через 3 дні.',
        'Збережіть **ключ відновлення** – застосунок покаже його один раз, одразу після створення облікового запису. Підійде аркуш паперу або менеджер паролів.'],
      tip: 'Перш ніж надіслати перший кошторис, відкрийте [[Налаштування]] → [[Дані фірми (у кошторисах)]] і додайте [[Логотип фірми]]. Назва, податковий номер, телефон і рахунок з’являться в кожному кошторисі та акті.' },
    en: { h: 'Getting started', p: 'On Android, Floorsio is an app; on iPhone and computers it runs in the browser. It’s the same account everywhere.',
      s: ['**Android:** on the home page tap “Install on your phone” and choose installing straight from the website (recommended – it updates itself) or the APK file.',
        '**iPhone and computer:** open floorsio.pl/app in Safari or Chrome. On iPhone, add the icon with Share → “Add to Home Screen”.',
        'Tap [[Create account]] and enter a login, a password (at least 8 characters) and your email.',
        'Click the link in the welcome email to confirm your address. Can’t see it? Check your spam folder. Until then your jobs stay only on your phone, and an unconfirmed account is deleted after 3 days.',
        'Save your **recovery key** – the app shows it once, right after you create the account. A piece of paper or a password manager is fine.'],
      tip: 'Before your first quote, go to [[Settings]] → [[Company details (on quotes)]] and add your [[Company logo]]. Your name, tax ID, phone and bank account will appear on every quote and report.' } },

  { id: 'zlecenie', list: 'ol',
    pl: { h: 'Nowe zlecenie', p: 'Jedno zlecenie to jeden klient i jedno miejsce: mieszkanie, dom albo lokal.',
      s: ['Na ekranie głównym dotknij [[+ Nowe zlecenie]].',
        'Wybierz [[Puste zlecenie]], [[Z szablonu]] albo [[Skopiuj układ z innego zlecenia…]] – przydaje się na osiedlu z powtarzalnymi mieszkaniami.',
        'Nazwij je tak, żeby łatwo je znaleźć, np. „Kowalski – Wrocław, Długa 5”.',
        'W zakładce [[Zlecenie]] dotknij [[Edytuj]] i wpisz telefon, adres i e-mail klienta.'],
      tip: 'Chcesz najpierw wszystko wypróbować? Dopóki nie masz zleceń, na ekranie głównym jest przycisk [[Otwórz przykładowe mieszkanie]].' },
    uk: { h: 'Нове замовлення', p: 'Одне замовлення – це один клієнт і одне місце: квартира, будинок чи приміщення.',
      s: ['На головному екрані натисніть [[+ Нове замовлення]].',
        'Виберіть [[Порожнє замовлення]], [[Із шаблону]] або [[Скопіювати планування з іншого замовлення…]] – зручно в новобудовах з однаковими квартирами.',
        'Назвіть його так, щоб легко знайти, напр. «Коваленко – Вроцлав, Długa 5».',
        'На вкладці [[Замовлення]] натисніть [[Редагувати]] і введіть телефон, адресу та e-mail клієнта.'],
      tip: 'Хочете спершу все спробувати? Поки немає замовлень, на головному екрані є кнопка [[Відкрити приклад квартири]].' },
    en: { h: 'A new job', p: 'One job is one client and one place: a flat, a house or a commercial unit.',
      s: ['On the home screen tap [[+ New job]].',
        'Choose [[Empty job]], [[From a template]] or [[Copy the layout from another job…]] – handy on estates with identical flats.',
        'Give it a name you’ll find easily, e.g. “Smith – Wrocław, Długa 5”.',
        'On the [[Job]] tab tap [[Edit]] and enter the client’s phone, address and email.'],
      tip: 'Want to try everything first? Until you have jobs, the home screen shows [[Open a sample flat]].' } },

  { id: 'plan', shot: 'plan', list: 'ol',
    pl: { h: 'Pomiar pomieszczenia', p: 'W zakładce [[Plan]] rysujesz pomieszczenie. Wpisujesz wymiary wewnętrzne, w centymetrach.',
      s: ['Wybierz [[Kształt]]: gotowe [[Szablony]], [[Ściana po ścianie]] (kolejne ściany i skręty w prawo lub w lewo) albo [[Rysuj palcem]] – stukasz narożniki na siatce.',
        'Stuknij wymiar ściany na planie i wpisz długość. Ściany mają numery Ś1, Ś2, Ś3…',
        'Mierzysz dalmierzem? Połącz go w [[Dalmierz Bluetooth]], zaznacz ścianę i zmierz – wynik sam trafi na plan. Możesz też dotknąć [[Powiedz]] i podyktować wymiar, np. „trzy metry dwadzieścia”.',
        'Dodaj [[Drzwi]], [[Okno]] i [[Przejście]] – stuknij ścianę, na której są. [[Mebel]] i [[Rury itp.]] (rury grzewcze, słup, komin, zabudowa) przeciągasz na miejsce.',
        'Kolejne pokoje dodasz przyciskiem [[+ Pomieszczenie]]. W widoku [[Całe mieszkanie]] ustawiasz je obok siebie i łączysz ([[Połącz drzwiami]]).'],
      tip: 'Dodaj okna, nawet jeśli przy nich nic nie robisz – propozycja ułożenia bierze pod uwagę, skąd pada światło.' },
    uk: { h: 'Замір приміщення', p: 'На вкладці [[План]] ви малюєте приміщення. Розміри вводите внутрішні, у сантиметрах.',
      s: ['Виберіть [[Форма]]: готові [[Шаблони]], [[Стіна за стіною]] (стіни по черзі й повороти праворуч чи ліворуч) або [[Малювати пальцем]] – торкаєтеся кутів на сітці.',
        'Торкніться розміру стіни на плані й введіть довжину. Стіни пронумеровані: С1, С2, С3…',
        'Міряєте далекоміром? Під’єднайте його в [[Далекомір Bluetooth]], позначте стіну й виміряйте – результат сам потрапить на план. Можна також натиснути [[Сказати]] й продиктувати розмір.',
        'Додайте [[Двері]], [[Вікно]] і [[Прохід]] – торкніться стіни, де вони є. [[Меблі]] та [[Труби тощо]] (труби опалення, колона, камін, забудова) перетягуєте на місце.',
        'Наступні кімнати додасте кнопкою [[+ Приміщення]]. У вигляді [[Уся квартира]] розставляєте їх поруч і з’єднуєте ([[З’єднати дверима]]).'],
      tip: 'Додайте вікна, навіть якщо біля них нічого не робите, – пропозиція розкладки враховує, звідки падає світло.' },
    en: { h: 'Measuring a room', p: 'On the [[Plan]] tab you draw the room. Enter inside dimensions, in centimetres.',
      s: ['Choose [[Shape]]: ready-made [[Templates]], [[Wall by wall]] (one wall after another, turning left or right) or [[Draw with finger]] – tap the corners on the grid.',
        'Tap a wall’s dimension on the plan and type its length. Walls are numbered W1, W2, W3…',
        'Using a laser meter? Connect it in [[Bluetooth laser meter]], select a wall and measure – the result goes straight onto the plan. You can also tap [[Speak]] and say the dimension.',
        'Add a [[Door]], [[Window]] or [[Passage]] by tapping the wall it’s on. Drag [[Furniture]] and [[Pipes etc.]] (heating pipes, a pillar, a chimney, built-in units) into place.',
        'Add more rooms with [[+ Room]]. In [[Whole flat]] you put them side by side and join them ([[Connect by doors]]).'],
      tip: 'Add the windows even if you don’t work near them – the layout suggestion takes the direction of daylight into account.' } },

  { id: 'podloga', shot: 'floor', list: 'ol',
    pl: { h: 'Ułożenie podłogi', p: 'Zakładka [[Podłoga]] liczy ułożenie: kierunek, skrajne rzędy, paczki i odpad.',
      s: ['Dotknij [[Zmień]] i wybierz produkt z katalogu – szukaj po marce albo serii. Nie ma go? [[+ Własne wymiary (dowolny format)]].',
        'Dotknij [[Zaproponuj najlepsze ułożenie]]. Floorsio porówna kierunki, wybierze ten z równymi skrajnymi rzędami i małym odpadem, i napisze dlaczego.',
        'Chcesz po swojemu? Zmień [[Wzór układania]] (panel, jodełka, jodełka francuska), [[Kierunek i start]] (ściana startowa, narożnik, ukos 45°) i [[Pierwszy rząd]]: [[Symetrycznie]], [[Pełny]] albo [[Ręcznie]].',
        'W [[Parametry montażu]] ustawisz dylatację i zapas do zamówienia.',
        'Gotowe? [[Karta montażu (PDF) – plan rozkroju dla ekipy]] daje ekipie plan cięć rząd po rzędzie.'],
      tip: 'Przesunięcie łączeń i najkrótszy kawałek to wartości typowe. Gdy instrukcja w paczce mówi inaczej, wpisz jej wartości – aplikacja ostrzeże, jeśli łączenia wypadną za blisko.' },
    uk: { h: 'Розкладка підлоги', p: 'Вкладка [[Підлога]] рахує розкладку: напрямок, крайні ряди, пачки й відходи.',
      s: ['Натисніть [[Змінити]] і виберіть продукт із каталогу – шукайте за маркою чи серією. Немає його? [[+ Власні розміри (будь-який формат)]].',
        'Натисніть [[Запропонувати найкращу розкладку]]. Floorsio порівняє напрямки, вибере той, де крайні ряди рівні, а відходів мало, і пояснить чому.',
        'Хочете по-своєму? Змініть [[Малюнок укладання]] (панель, ялинка, французька ялинка), [[Напрямок і старт]] (стартова стіна, кут, діагональ 45°) і [[Перший ряд]]: [[Симетрично]], [[Повний]] або [[Вручну]].',
        'У [[Параметри монтажу]] задасте компенсаційний зазор і запас для замовлення.',
        'Готово? [[Монтажна карта (PDF) – план розкрою для бригади]] дає бригаді план різання ряд за рядом.'],
      tip: 'Зміщення стиків і найкоротший шматок – типові значення. Якщо інструкція в пачці каже інакше, введіть її значення – застосунок попередить, коли стики будуть надто близько.' },
    en: { h: 'Floor layout', p: 'The [[Floor]] tab works out the layout: direction, edge rows, packs and waste.',
      s: ['Tap [[Change]] and pick a product from the catalogue – search by brand or series. Not there? [[+ Custom dimensions (any format)]].',
        'Tap [[Suggest the best layout]]. Floorsio compares directions, picks the one with even edge rows and little waste, and tells you why.',
        'Prefer your own way? Change the [[Laying pattern]] (panel, herringbone, chevron), [[Direction and start]] (starting wall, corner, 45° diagonal) and the [[First row]]: [[Symmetrical]], [[Full]] or [[Manual]].',
        'In [[Installation settings]] you set the expansion gap and the order spare.',
        'Done? [[Installation sheet (PDF) – cutting plan for the crew]] gives your crew a row-by-row cutting plan.'],
      tip: 'Joint offset and the shortest piece are typical values. If the instructions in the pack say otherwise, enter those – the app warns you when joints end up too close.' } },

  { id: '3d', shot: '3d', list: 'ol',
    pl: { h: 'Widok 3D i kolory', p: 'Klientowi łatwiej zdecydować, gdy widzi swoje mieszkanie.',
      s: ['Otwórz zakładkę [[3D]]. Obracasz palcem, dwoma palcami przybliżasz. Do wyboru: [[Orbita]], [[Z góry]] i [[Spacer]] po pokoju.',
        'W [[Kolory i wykończenie]] wybierz dekor podłogi, [[Listwy]], [[Ściany]] i kolor drzwi. [[Zastosuj w całym zleceniu]] ustawi to samo we wszystkich pokojach.',
        '[[Dzień / wieczór]] pokaże, jak podłoga wygląda przy lampach.'],
      tip: 'Na słabszym telefonie ustaw w [[Ustawienia]] → [[Widok 3D]] jakość [[Oszczędna (słabsze telefony)]].' },
    uk: { h: '3D-вигляд і кольори', p: 'Клієнтові легше вирішити, коли він бачить свою квартиру.',
      s: ['Відкрийте вкладку [[3D]]. Обертаєте пальцем, двома пальцями наближаєте. На вибір: [[Орбіта]], [[Згори]] і [[Прогулянка]] кімнатою.',
        'У [[Кольори й оздоблення]] виберіть декор підлоги, [[Плінтуси]], [[Стіни]] й колір дверей. [[Застосувати в усьому замовленні]] встановить те саме в усіх кімнатах.',
        '[[День / вечір]] покаже, як підлога виглядає при штучному світлі.'],
      tip: 'На слабшому телефоні виберіть у [[Налаштування]] → [[3D-вигляд]] якість [[Економна (слабші телефони)]].' },
    en: { h: '3D view and colours', p: 'Clients decide faster when they can see their own flat.',
      s: ['Open the [[3D]] tab. Rotate with one finger, zoom with two. Choose [[Orbit]], [[Top]] or [[Walk]] through the room.',
        'In [[Colours and finishes]] choose the floor decor, [[Skirting]], [[Walls]] and the door colour. [[Apply to the whole job]] sets the same in every room.',
        '[[Day / evening]] shows how the floor looks under lamps.'],
      tip: 'On a weaker phone, set [[Settings]] → [[3D view]] quality to [[Economy (weaker phones)]].' } },

  { id: 'materialy', shot: 'mat', list: 'ol',
    pl: { h: 'Materiały i zakupy', p: 'Zakładka [[Materiały]] to lista zakupów dla całego zlecenia i dla każdego pokoju.',
      s: ['Sprawdź paczki paneli, podkład, folię, listwy, narożniki i progi, a przy wylewce także masę, grunt i klej.',
        'W [[Ustawienia materiałów i podłoża]] wybierz podłoże (wylewka, anhydryt, OSB, stara podłoga), ogrzewanie podłogowe, folię i prace dodatkowe – lista przeliczy się sama.',
        'W sklepie odhaczaj to, co już kupione.',
        '[[Wyślij listę zakupów]] do hurtowni, ekipy albo klienta, który sam kupuje materiał.'],
      tip: 'Przy wybranym podłożu aplikacja przypomina dopuszczalną wilgotność CM. Zmierz ją przed montażem – kalkulator jest w [[Narzędzia]].' },
    uk: { h: 'Матеріали й покупки', p: 'Вкладка [[Матеріали]] – це список покупок для всього замовлення й для кожної кімнати.',
      s: ['Перевірте пачки панелей, підкладку, плівку, плінтуси, кути й пороги, а з вирівнюванням – ще суміш, ґрунт і клей.',
        'У [[Налаштування матеріалів і основи]] виберіть основу (стяжка, ангідрит, OSB, старе покриття), теплу підлогу, плівку й додаткові роботи – список перерахується сам.',
        'У магазині відмічайте те, що вже куплено.',
        '[[Надіслати список покупок]] – на склад, бригаді або клієнтові, який купує матеріал сам.'],
      tip: 'Для вибраної основи застосунок нагадує допустиму вологість CM. Виміряйте її перед монтажем – калькулятор є в [[Інструменти]].' },
    en: { h: 'Materials and shopping', p: 'The [[Materials]] tab is the shopping list for the whole job and for each room.',
      s: ['Check the packs of panels, underlay, membrane, skirting, corners and thresholds – and, if you level the floor, compound, primer and adhesive.',
        'In [[Materials and subfloor settings]] choose the subfloor (screed, anhydrite, OSB, old flooring), underfloor heating, the membrane and extra work – the list updates itself.',
        'Tick off what you’ve already bought in the shop.',
        '[[Send the shopping list]] to the wholesaler, your crew or a client who buys the materials.'],
      tip: 'For the chosen subfloor the app shows the allowed CM moisture. Measure it before you start – the calculator is in [[Tools]].' } },

  { id: 'wycena', shot: 'quote', list: 'ol',
    pl: { h: 'Wycena dla klienta', p: 'W zakładce [[Wycena]] składasz ofertę z robocizny i materiałów.',
      s: ['Wybierz [[Robocizna + materiał]] albo [[Sama robocizna]], gdy materiał kupuje klient.',
        'Wpisz cenę paneli za m² netto – bez ceny materiał nie trafi do wyceny.',
        'Ustaw VAT (8% w lokalu mieszkalnym, 23% albo zwolniony), [[Rabat]] i [[Dojazd / transport]].',
        'Dodaj prace spoza podłogi: [[+ Pozycja]] albo [[Szybko dodaj…]] – skucie płytek, szlifowanie, wywóz gruzu, podcięcie drzwi.',
        'Sprawdź [[Podgląd wyceny]], a potem wyślij klientowi PDF albo [[Wyślij tekst wyceny]], np. SMS-em.'],
      tip: 'Stawki robocizny i ceny akcesoriów ustawiasz raz w [[Ustawienia]]. Tam też wybierzesz [[Język dokumentów dla klienta]] – wycena może być po ukraińsku albo angielsku, nawet gdy aplikację masz po polsku.' },
    uk: { h: 'Кошторис для клієнта', p: 'На вкладці [[Кошторис]] ви складаєте пропозицію з роботи й матеріалів.',
      s: ['Виберіть [[Робота + матеріал]] або [[Лише робота]], якщо матеріал купує клієнт.',
        'Введіть ціну панелей за м² нетто – без ціни матеріал не потрапить до кошторису.',
        'Задайте ПДВ (8% для житла, 23% або звільнено), [[Знижка]] і [[Доїзд / транспорт]].',
        'Додайте роботи поза підлогою: [[+ Позиція]] або [[Швидко додати…]] – демонтаж плитки, шліфування, вивіз сміття, підрізання дверей.',
        'Перегляньте [[Перегляд кошторису]], а потім надішліть клієнтові PDF або [[Надіслати текст кошторису]], напр. SMS.'],
      tip: 'Ставки за роботу й ціни аксесуарів задаєте один раз у [[Налаштування]]. Там же виберете [[Мова документів для клієнта]] – кошторис може бути польською чи англійською, навіть коли застосунок українською.' },
    en: { h: 'Quote for the client', p: 'On the [[Quote]] tab you put together an offer for labour and materials.',
      s: ['Choose [[Labour + materials]], or [[Labour only]] when the client buys the materials.',
        'Enter the net panel price per m² – without a price the material isn’t included in the quote.',
        'Set VAT (8% for residential premises, 23% or exempt), a [[Discount]] and [[Travel / transport]].',
        'Add work beyond the floor with [[+ Item]] or [[Quick add…]] – removing tiles, sanding, rubble removal, undercutting doors.',
        'Check the [[Quote preview]], then send the client a PDF or use [[Send the quote as text]], e.g. by SMS.'],
      tip: 'You set labour rates and accessory prices once in [[Settings]]. That’s also where you choose the [[Language of client documents]] – a quote can be in Polish or Ukrainian even when your app is in English.' } },

  { id: 'terminy', list: 'ol',
    pl: { h: 'Klient, terminy i zdjęcia', p: 'Zakładka [[Zlecenie]] trzyma wszystko o kliencie i terminach.',
      s: ['Gdy wpiszesz telefon i adres, [[Zadzwoń]], SMS i [[Nawiguj]] działają jednym dotknięciem.',
        'Ustaw [[Status]] i daty: pomiar, początek i koniec montażu. [[Dodaj do kalendarza telefonu]] wpisze termin z adresem i telefonem klienta.',
        '[[Terminarz]] na ekranie głównym pokazuje cały miesiąc: pomiary, montaże, metraż i wartość.',
        'W [[Zdjęcia]] dotknij [[Zrób / dodaj zdjęcie]], wybierz rodzaj i dopisz opis, np. „wilgotność 1,6% CM”.'],
      tip: 'Zdjęcia zostają w telefonie – nie trafiają na serwer. Do kopii na Dysku Google dodasz je opcją [[Dołącz zdjęcia ze zleceń]].' },
    uk: { h: 'Клієнт, терміни й фото', p: 'Вкладка [[Замовлення]] зберігає все про клієнта й терміни.',
      s: ['Коли введете телефон і адресу, [[Зателефонувати]], SMS і [[Навігація]] працюють одним дотиком.',
        'Задайте [[Статус]] і дати: замір, початок і кінець монтажу. [[Додати в календар телефона]] запише термін з адресою й телефоном клієнта.',
        '[[Розклад]] на головному екрані показує весь місяць: заміри, монтажі, метраж і вартість.',
        'У [[Фото]] натисніть [[Зробити / додати фото]], виберіть тип і додайте опис, напр. «вологість 1,6% CM».'],
      tip: 'Фото залишаються в телефоні – на сервер вони не потрапляють. До копії на Google Диску додасте їх опцією [[Додати фото із замовлень]].' },
    en: { h: 'Client, dates and photos', p: 'The [[Job]] tab keeps everything about the client and the dates.',
      s: ['Once you enter the phone number and address, [[Call]], SMS and [[Navigate]] work with one tap.',
        'Set the [[Status]] and dates: measuring visit, installation start and end. [[Add to phone calendar]] saves the date with the client’s address and phone.',
        '[[Schedule]] on the home screen shows the whole month: visits, installations, square metres and value.',
        'In [[Photos]] tap [[Take / add a photo]], choose the type and add a note, e.g. “moisture 1.6% CM”.'],
      tip: 'Photos stay on your phone – they never go to the server. To include them in your Google Drive backup, tick [[Include job photos]].' } },

  { id: 'odbior', list: 'ol',
    pl: { h: 'Montaż i protokół odbioru', p: 'W dniu montażu i przy odbiorze prac.',
      s: ['W [[Zlecenie]] → [[Montaż – plan cięć i postęp]] odhaczasz ułożone rzędy, a [[Checklista]] przypomina o reszcie.',
        'Po pracy otwórz [[Protokół odbioru]]. Zakres prac wypełni się sam z wyceny.',
        'Zaznacz wynik: [[Bez zastrzeżeń]] albo [[Z uwagami]] – wtedy wpisz usterki i termin ich usunięcia. Dopisz przekazany zapas materiału i dołącz zdjęcia.',
        'Ty i klient podpisujecie się palcem na ekranie.',
        '[[Drukuj protokół]] albo [[Zapisz PDF]] i wyślij klientowi. Na koniec [[✓ Oznacz zlecenie jako zakończone]].'],
      tip: 'Okres gwarancji, który trafia na protokół, ustawisz w [[Ustawienia]].' },
    uk: { h: 'Монтаж і акт приймання', p: 'У день монтажу та під час приймання робіт.',
      s: ['У [[Замовлення]] → [[Монтаж – план різання й прогрес]] відмічаєте укладені ряди, а [[Чек-лист]] нагадує про решту.',
        'Після роботи відкрийте [[Акт приймання]]. Обсяг робіт заповниться сам із кошторису.',
        'Позначте результат: [[Без зауважень]] або [[Із зауваженнями]] – тоді впишіть недоліки й термін їх усунення. Додайте переданий запас матеріалу й фото.',
        'Ви й клієнт підписуєтеся пальцем на екрані.',
        '[[Надрукувати акт]] або [[Зберегти PDF]] і надішліть клієнтові. Насамкінець [[✓ Позначити замовлення як завершене]].'],
      tip: 'Гарантійний термін, що з’являється в акті, задаєте в [[Налаштування]].' },
    en: { h: 'Installation and handover', p: 'On installation day and when you hand the work over.',
      s: ['In [[Job]] → [[Installation – cutting plan and progress]] you tick off the rows you’ve laid, and the [[Checklist]] reminds you of the rest.',
        'When you finish, open the [[Handover report]]. The scope of work fills in from the quote.',
        'Mark the result: [[No reservations]] or [[With remarks]] – then list the defects and a date to fix them. Add the spare material handed over and attach photos.',
        'You and the client sign with a finger on the screen.',
        '[[Print the report]] or [[Save PDF]] and send it to the client. Finally, tap [[✓ Mark the job as completed]].'],
      tip: 'The warranty period shown on the report is set in [[Settings]].' } },

  { id: 'drzwi', list: 'ol',
    pl: { h: 'Drzwi', p: 'Od pomiaru otworu do zamówienia w hurtowni.',
      s: ['Na planie stuknij drzwi i zaznacz [[Montuję te drzwi (lista do zamówienia)]].',
        'Wpisz rozmiar skrzydła, stronę zawiasów, grubość muru ([[Mur – najcieńsze miejsce]], [[Mur – najgrubsze miejsce]]) i zmierzony otwór. Przy łazience zaznacz tuleje wentylacyjne.',
        'Aplikacja dobierze ościeżnicę regulowaną i policzy podcięcie skrzydła pod nową podłogę oraz piankę.',
        'W [[Materiały]] → [[Zamówienie drzwi]] ustaw raz producenta, model, kolor i klamkę ([[Wspólne dla wszystkich drzwi]]) i wyślij PDF do hurtowni.'],
      tip: 'Szybkie przeliczenie bez zlecenia: [[Narzędzia]] → [[Kalkulator ościeżnicy i podcięcia]].' },
    uk: { h: 'Двері', p: 'Від заміру прорізу до замовлення на складі.',
      s: ['На плані торкніться дверей і позначте [[Монтую ці двері (список для замовлення)]].',
        'Введіть розмір полотна, бік завісів, товщину стіни ([[Стіна – найтонше місце]], [[Стіна – найтовше місце]]) і виміряний проріз. Для ванної позначте вентиляційні втулки.',
        'Застосунок підбере регульовану коробку й порахує підрізання полотна під нову підлогу та піну.',
        'У [[Матеріали]] → [[Замовлення дверей]] один раз задайте виробника, модель, колір і ручку ([[Спільне для всіх дверей]]) та надішліть PDF на склад.'],
      tip: 'Швидкий розрахунок без замовлення: [[Інструменти]] → [[Калькулятор коробки й підрізання]].' },
    en: { h: 'Doors', p: 'From measuring the opening to the order for the wholesaler.',
      s: ['On the plan tap a door and tick [[I’m installing this door (order list)]].',
        'Enter the leaf size, hinge side, wall thickness ([[Wall – thinnest point]], [[Wall – thickest point]]) and the measured opening. For a bathroom, tick the ventilation sleeves.',
        'The app picks an adjustable frame and works out the leaf undercut for the new floor and the foam you need.',
        'In [[Materials]] → [[Door order]] set the manufacturer, model, colour and handle once ([[Shared for all doors]]) and send the PDF to the wholesaler.'],
      tip: 'Quick calculation without a job: [[Tools]] → [[Frame and undercut calculator]].' } },

  { id: 'narzedzia', list: 'ul',
    pl: { h: 'Narzędzia montera', p: 'Ikona [[Narzędzia]] na ekranie głównym to podręczne kalkulatory – działają bez zlecenia.',
      s: ['[[Ile paczek?]] – z powierzchni i odpadu.', '[[Masa samopoziomująca]] – worki i grunt.', '[[Wilgotność podłoża (CM)]] – czy można już układać.',
        '[[Listwy przypodłogowe]] – sztuki i klipsy z obwodu.', '[[Paczka: sztuki ↔ m²]], [[Checklista montera]] i [[Poradnik – jak dobrać kierunek układania]].'],
      tip: 'Pracujesz w słońcu albo w rękawicach? Włącz w [[Ustawienia]] [[Tryb na budowę]]: jasny ekran, mocny kontrast i większe przyciski.' },
    uk: { h: 'Інструменти монтажника', p: 'Іконка [[Інструменти]] на головному екрані – це зручні калькулятори, що працюють без замовлення.',
      s: ['[[Скільки пачок?]] – за площею та відходами.', '[[Самовирівнювальна суміш]] – мішки й ґрунт.', '[[Вологість основи (CM)]] – чи вже можна укладати.',
        '[[Плінтуси]] – штуки й кліпси за периметром.', '[[Пачка: штуки ↔ м²]], [[Чек-лист монтажника]] і [[Порадник – як вибрати напрямок укладання]].'],
      tip: 'Працюєте на сонці або в рукавицях? Увімкніть у [[Налаштування]] [[Режим для будмайданчика]]: світлий екран, висока контрастність і більші кнопки.' },
    en: { h: 'Installer tools', p: 'The [[Tools]] icon on the home screen opens handy calculators that work without a job.',
      s: ['[[How many packs?]] – from area and waste.', '[[Self-levelling compound]] – bags and primer.', '[[Subfloor moisture (CM)]] – is it dry enough to lay.',
        '[[Skirting boards]] – pieces and clips from the perimeter.', '[[Pack: pieces ↔ m²]], [[Installer checklist]] and [[Guide – how to choose the laying direction]].'],
      tip: 'Working in sunlight or with gloves on? Turn on [[On-site mode]] in [[Settings]]: a bright screen, strong contrast and bigger buttons.' } },

  { id: 'konto', list: 'ul',
    pl: { h: 'Konto, kopia i bezpieczeństwo', p: 'Zlecenia są szyfrowane w telefonie Twoim hasłem. Serwer przechowuje tylko szyfr – nie odczytamy go nawet my.',
      s: ['**Bez internetu** pracujesz normalnie. Kropka obok tytułu pokazuje stan zapisu, a zmiany wyślą się same, gdy wróci zasięg.',
        '**Nowy telefon:** zaloguj się tym samym loginem i hasłem – zlecenia pobiorą się z konta. Zdjęcia przeniesiesz kopią z Dysku Google.',
        '**Kopia:** [[Ustawienia]] → [[Kopia zapasowa na Dysku Google]] → [[Zapisz kopię na Dysku Google]]. Odtworzysz ją przyciskiem [[Przywróć z kopii]].',
        '**W przeglądarce** przy logowaniu zaznacz [[Zapamiętaj mnie na 30 dni]] na swoim komputerze. Bez tego po zamknięciu przeglądarki trzeba zalogować się od nowa, a zlecenia znikają z tego komputera – dobre na cudzym sprzęcie.',
        '**Zapomniane hasło:** na ekranie logowania [[Nie pamiętam hasła]] i klucz odzyskiwania. Bez hasła i bez klucza danych nie odczyta nikt.',
        '**Zgubiony telefon:** na innym urządzeniu otwórz menu konta i wybierz [[Wyloguj na wszystkich urządzeniach]].',
        '**Usunięcie konta:** [[Konto i bezpieczeństwo]] → [[Usuń konto]].',
        '**Aktualizacje:** wersja z Google Play pobiera nową wersję w tle i pyta, czy [[Uruchom ponownie]]. Zlecenia zostają na miejscu.'] },
    uk: { h: 'Обліковий запис, копія й безпека', p: 'Замовлення шифруються в телефоні вашим паролем. Сервер зберігає лише шифр – його не прочитаємо навіть ми.',
      s: ['**Без інтернету** працюєте як завжди. Крапка біля заголовка показує стан збереження, а зміни надішлються самі, коли з’явиться зв’язок.',
        '**Новий телефон:** увійдіть тим самим логіном і паролем – замовлення завантажаться з облікового запису. Фото перенесете копією з Google Диска.',
        '**Копія:** [[Налаштування]] → [[Резервна копія на Google Диску]] → [[Зберегти копію на Google Диску]]. Відновите її кнопкою [[Відновити з копії]].',
        '**У браузері** під час входу на своєму комп’ютері позначте [[Запам’ятати мене на 30 днів]]. Без цього після закриття браузера доведеться входити знову, а замовлення зникнуть із цього комп’ютера – зручно на чужому пристрої.',
        '**Забули пароль:** на екрані входу [[Не пам’ятаю пароль]] і ключ відновлення. Без пароля й без ключа дані не прочитає ніхто.',
        '**Загубили телефон:** на іншому пристрої відкрийте меню облікового запису й виберіть [[Вийти на всіх пристроях]].',
        '**Видалення облікового запису:** [[Обліковий запис і безпека]] → [[Видалити обліковий запис]].',
        '**Оновлення:** версія з Google Play завантажує нову версію у фоні й пропонує [[Перезапустити]]. Замовлення залишаються на місці.'] },
    en: { h: 'Account, backup and security', p: 'Your jobs are encrypted on your phone with your password. The server stores only the cipher – not even we can read it.',
      s: ['**Without internet** you work as usual. The dot next to the title shows the save status, and changes upload by themselves when you’re back online.',
        '**New phone:** sign in with the same login and password – your jobs download from the account. Move photos with a Google Drive backup.',
        '**Backup:** [[Settings]] → [[Backup to Google Drive]] → [[Save backup to Google Drive]]. Restore it with [[Restore from backup]].',
        '**In a browser,** tick [[Keep me signed in for 30 days]] when signing in on your own computer. Without it you’ll need to sign in again after closing the browser, and your jobs are removed from that computer – handy on someone else’s device.',
        '**Forgotten password:** on the sign-in screen tap [[I forgot my password]] and use your recovery key. Without the password and the key, no one can read the data.',
        '**Lost phone:** on another device open the account menu and choose [[Sign out on all devices]].',
        '**Deleting the account:** [[Account and security]] → [[Delete account]].',
        '**Updates:** the Google Play version downloads new versions in the background and offers to [[Restart]]. Your jobs stay where they are.'] } },

  { id: 'weryfikacja', list: 'ol',
    pl: { h: 'Weryfikacja dwuetapowa', p: 'Dodatkowa ochrona konta: do zalogowania na nowym urządzeniu potrzebne jest hasło i 6-cyfrowy kod z telefonu. Ktoś, kto pozna hasło, i tak się nie zaloguje.',
      s: ['Zainstaluj aplikację uwierzytelniającą, np. Google Authenticator, Microsoft Authenticator albo Aegis.',
        'W Floorsio otwórz [[Konto i bezpieczeństwo]] i przy [[Weryfikacja dwuetapowa]] dotknij [[Włącz]]. Wpisz hasło.',
        'Na tym samym telefonie dotknij przycisku, który otworzy aplikację uwierzytelniającą. Na komputerze zeskanuj kod QR telefonem.',
        'Wpisz 6-cyfrowy kod z aplikacji uwierzytelniającej. Inne urządzenia zostaną wylogowane.',
        'Zapisz **kody zapasowe** (na kartce albo w menedżerze haseł) i dotknij [[Zapisałem kody]]. Każdy kod działa jeden raz zamiast kodu z telefonu.',
        'Przy następnym logowaniu podajesz hasło, a potem kod z aplikacji albo jeden z kodów zapasowych. Na swoim telefonie zostaw zaznaczone [[Zapamiętaj to urządzenie na 30 dni]] – przez 30 dni wystarczy tam samo hasło.'],
      tip: '**Zgubiony telefon i brak kodów?** Przy logowaniu wybierz [[Nie mam telefonu ani kodów zapasowych]] i wpisz klucz odzyskiwania. Weryfikacja się wyłączy, a włączysz ją znowu na nowym telefonie. Administrator nie może jej wyłączyć za Ciebie. Nowe kody i wyłączenie znajdziesz pod [[Zarządzaj]].' },
    uk: { h: 'Двоетапна перевірка', p: 'Додатковий захист облікового запису: для входу на новому пристрої потрібні пароль і 6-значний код із телефона. Хтось, хто дізнається пароль, однаково не увійде.',
      s: ['Встановіть застосунок автентифікації, наприклад Google Authenticator, Microsoft Authenticator або Aegis.',
        'У Floorsio відкрийте [[Обліковий запис і безпека]] і біля [[Двоетапна перевірка]] натисніть [[Увімкнути]]. Введіть пароль.',
        'На цьому ж телефоні натисніть кнопку, яка відкриє застосунок автентифікації. На комп’ютері відскануйте QR-код телефоном.',
        'Введіть 6-значний код із застосунку автентифікації. Інші пристрої буде виведено з облікового запису.',
        'Збережіть **резервні коди** (на аркуші або в менеджері паролів) і натисніть [[Я зберіг коди]]. Кожен код діє один раз замість коду з телефона.',
        'Під час наступного входу введіть пароль, а потім код із застосунку або один із резервних кодів. На своєму телефоні залиште позначку [[Запам’ятати цей пристрій на 30 днів]] – протягом 30 днів там достатньо пароля.'],
      tip: '**Загубили телефон і немає кодів?** Під час входу виберіть [[У мене немає ні телефона, ні резервних кодів]] і введіть ключ відновлення. Перевірку буде вимкнено, а знову ввімкнете її на новому телефоні. Адміністратор не може вимкнути її за вас. Нові коди й вимкнення – у розділі [[Керувати]].' },
    en: { h: 'Two-step verification', p: 'Extra protection for your account: signing in on a new device needs your password and a 6-digit code from your phone. Someone who learns your password still can’t sign in.',
      s: ['Install an authenticator app, such as Google Authenticator, Microsoft Authenticator or Aegis.',
        'In Floorsio open [[Account and security]] and next to [[Two-step verification]] tap [[Turn on]]. Enter your password.',
        'On the same phone, tap the button that opens the authenticator app. On a computer, scan the QR code with your phone.',
        'Enter the 6-digit code from the authenticator app. Other devices will be signed out.',
        'Save the **backup codes** (on paper or in a password manager) and tap [[I\'ve saved the codes]]. Each code works once in place of the code from your phone.',
        'Next time you sign in, enter your password, then the code from the app or one of the backup codes. On your own phone, leave [[Remember this device for 30 days]] ticked – for 30 days your password alone will do there.'],
      tip: '**Lost your phone and the codes?** When signing in, choose [[I have neither my phone nor backup codes]] and enter your recovery key. Verification turns off, and you can turn it back on with your new phone. An administrator can’t turn it off for you. New codes and turning it off are under [[Manage]].' } },

  { id: 'pomoc', list: 'ul',
    pl: { h: 'Gdy coś nie działa', p: 'Najczęstsze sprawy i co z nimi zrobić.',
      s: ['**Dalmierz się nie łączy:** włącz Bluetooth w dalmierzu (zwykle przytrzymaj przycisk z jego symbolem) i dotknij [[Szukaj dalmierza]]. Do Boscha jest instrukcja [[Bosch – jak połączyć?]]. W przeglądarce dalmierz działa tylko w Chrome – na iPhonie wpisuj wymiary ręcznie.',
        '**Nie przyszedł e-mail:** zajrzyj do spamu, a potem w menu konta dotknij [[Wyślij link ponownie]].',
        '**Zmiany się nie wysyłają:** sprawdź internet i dotknij [[Synchronizuj]] w [[Konto i bezpieczeństwo]].',
        '**Coś działa nie tak albo czegoś brakuje:** dotknij dymka [[Zgłoś uwagę lub błąd]] albo napisz na contact@floorsio.pl.'] },
    uk: { h: 'Якщо щось не працює', p: 'Найчастіші ситуації та що з ними робити.',
      s: ['**Далекомір не під’єднується:** увімкніть Bluetooth у далекомірі (зазвичай утримуйте кнопку з його символом) і натисніть [[Шукати далекомір]]. Для Bosch є інструкція [[Bosch – як з’єднати?]]. У браузері далекомір працює лише в Chrome – на iPhone вводьте розміри вручну.',
        '**Не прийшов лист:** перевірте спам, а потім у меню облікового запису натисніть [[Надіслати посилання ще раз]].',
        '**Зміни не надсилаються:** перевірте інтернет і натисніть [[Синхронізувати]] в [[Обліковий запис і безпека]].',
        '**Щось працює не так або чогось бракує:** натисніть бульбашку [[Повідомити про зауваження чи помилку]] або напишіть на contact@floorsio.pl.'] },
    en: { h: 'When something doesn’t work', p: 'The most common issues and what to do about them.',
      s: ['**The laser meter won’t connect:** turn on Bluetooth on the meter (usually hold the button with the Bluetooth symbol) and tap [[Find a laser meter]]. For Bosch there’s a guide: [[Bosch – how to connect?]]. In a browser the meter works only in Chrome – on iPhone, type the dimensions in.',
        '**No email arrived:** check your spam folder, then tap [[Send the link again]] in the account menu.',
        '**Changes aren’t uploading:** check your internet connection and tap [[Sync]] in [[Account and security]].',
        '**Something’s wrong or missing:** tap the [[Report an issue or suggestion]] bubble or write to contact@floorsio.pl.'] } },
];

// ---------- składanie strony ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rich = (s) => esc(s)
  .replace(/\[\[(.+?)\]\]/g, (m, x) => `<span class="ui${x.trim().length <= 24 ? ' nw' : ''}">${x.trim()}</span>`)
  .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
  .replace(/contact@floorsio\.pl/g, '<a href="mailto:contact@floorsio.pl">contact@floorsio.pl</a>');
const sid = (lang, id) => (lang === 'pl' ? id : `${lang}-${id}`);
const LOGO = '<svg viewBox="0 0 108 108" aria-hidden="true"><rect width="108" height="108" rx="26" fill="#e0742b"/><path fill="#fff" d="M33,44 L53.2,30.53 L53.2,38.53 L33,52 Z M54.8,30.53 L75,44 L75,52 L54.8,38.53 Z M33,56 L53.2,42.53 L53.2,50.53 L33,64 Z M54.8,42.53 L75,56 L75,64 L54.8,50.53 Z M33,68 L53.2,54.53 L53.2,62.53 L33,76 Z M54.8,54.53 L75,68 L75,76 L54.8,62.53 Z"/></svg>';

function article(lang) {
  const U = UI[lang];
  const toc = S.map((x, i) => `<li><a href="#${sid(lang, x.id)}"><span class="n">${i + 1}</span>${esc(x[lang].h)}</a></li>`).join('');
  const secs = S.map((x, i) => {
    const c = x[lang];
    const items = c.s.map((t) => `<li>${rich(t)}</li>`).join('');
    const shot = x.shot ? `<figure class="shot"><img src="img/${lang}-${x.shot}.webp" width="390" height="844" loading="lazy" alt="${esc(U.shotAlt)}: ${esc(c.h)}"></figure>` : '';
    return `<section class="ch${x.shot ? ' has-shot' : ''}" id="${sid(lang, x.id)}" aria-labelledby="${sid(lang, x.id)}-h">
<div class="ch-text"><h2 id="${sid(lang, x.id)}-h"><span class="n">${i + 1}</span>${esc(c.h)}</h2>
<p class="intro">${rich(c.p)}</p>
<${x.list} class="${x.list === 'ol' ? 'steps' : 'points'}">${items}</${x.list}>
${c.tip ? `<p class="tip"><b>${esc(U.tip)}.</b> ${rich(c.tip)}</p>` : ''}</div>${shot}</section>`;
  }).join('\n');
  return `<article class="guide" lang="${lang}" data-lang="${lang}"${lang === 'pl' ? '' : ' hidden'}>
<div class="intro-block"><h1>${esc(U.h1)}</h1><p class="lead">${esc(U.lead)}</p></div>
<div class="layout">
<nav class="toc" aria-label="${esc(U.toc)}"><details open><summary>${esc(U.toc)}</summary><ol>${toc}</ol></details></nav>
<div class="chapters">
${secs}
<section class="end"><h2>${esc(U.endH)}</h2><p>${esc(U.endP)}</p><p><a class="btn" href="mailto:contact@floorsio.pl">contact@floorsio.pl</a></p></section>
</div></div></article>`;
}

const html = `<!DOCTYPE html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${UI.pl.title}</title>
<link rel="canonical" href="https://floorsio.pl/poradnik.html">
<meta name="description" content="${esc(UI.pl.desc)}">
<meta name="theme-color" content="#24211e">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="alternate" hreflang="pl" href="https://floorsio.pl/poradnik.html">
<link rel="alternate" hreflang="uk" href="https://floorsio.pl/poradnik.html?lang=uk">
<link rel="alternate" hreflang="en" href="https://floorsio.pl/poradnik.html?lang=en">
<meta property="og:title" content="${UI.pl.title}">
<meta property="og:description" content="${esc(UI.pl.desc)}">
<meta property="og:image" content="img/pl-plan.webp">
<style>
:root {
  --beton: #24211e; --wylewka: #2e2a26; --szew: #3d3833; --kreda: #f2ede4; --kreda-2: #bdb4a8; --dab: #c9a074;
  --pomaranczowy: #e0742b; --miara: #2f7de1;
  --display: "Bahnschrift", "Roboto Condensed", "sans-serif-condensed", "Arial Narrow", system-ui, sans-serif;
  --body: system-ui, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; scroll-behavior: smooth; scroll-padding-top: 20px; }
@media (prefers-reduced-motion: reduce) { html { scroll-behavior: auto; } }
body { margin: 0; background: var(--beton); color: var(--kreda); font: 17px/1.6 var(--body); }
a { color: #8fb8f0; }
img { display: block; max-width: 100%; height: auto; }
:focus-visible { outline: 3px solid var(--miara); outline-offset: 3px; border-radius: 6px; }
.wrap { width: min(1120px, 100% - 40px); margin: 0 auto; }
.top { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 18px 0; }
.brand { display: flex; align-items: center; gap: 10px; color: var(--kreda); text-decoration: none; font: 700 22px/1 var(--display); }
.brand svg { width: 36px; height: 36px; }
.top-right { display: flex; align-items: center; gap: 12px; }
.login { color: var(--kreda); font-weight: 700; text-decoration: none; padding: 9px 14px; border-radius: 10px; border: 2px solid var(--szew); font-size: 15px; white-space: nowrap; }
.login:hover { border-color: var(--kreda-2); }
.langs { display: flex; gap: 2px; background: var(--wylewka); border-radius: 10px; padding: 3px; }
.langs button { border: 0; background: none; color: var(--kreda-2); font: 600 14px/1 var(--body); padding: 8px 10px; border-radius: 8px; cursor: pointer; }
.langs button[aria-pressed="true"] { background: var(--kreda); color: var(--beton); }
@media (max-width: 440px) { .brand-name { display: none; } .login { padding: 8px 10px; } .langs button { padding: 7px 6px; } }

h1, h2 { font-family: var(--display); font-stretch: condensed; line-height: 1.05; margin: 0; }
.intro-block { padding: 24px 0 36px; max-width: 760px; }
h1 { font-size: clamp(44px, 7vw, 76px); }
.lead { color: var(--kreda-2); font-size: 19px; max-width: 46ch; margin: 16px 0 0; }

.layout { display: grid; gap: 28px; padding-bottom: 40px; }
@media (min-width: 960px) { .layout { grid-template-columns: 250px 1fr; gap: 56px; } .toc { position: sticky; top: 16px; align-self: start; max-height: calc(100vh - 32px); overflow: auto; } }
.toc details { background: var(--wylewka); border: 1px solid var(--szew); border-radius: 14px; padding: 6px 10px 10px; }
.toc summary { cursor: pointer; font: 700 18px/1 var(--display); font-stretch: condensed; padding: 10px 6px; color: var(--kreda); }
.toc ol { list-style: none; margin: 0; padding: 0; }
.toc a { display: flex; gap: 10px; align-items: center; padding: 7px 8px; border-radius: 9px; color: var(--kreda-2); text-decoration: none; font-size: 15px; line-height: 1.25; border-left: 3px solid transparent; }
.toc a:hover { color: var(--kreda); background: rgba(242, 237, 228, .05); }
.toc a.on { color: var(--kreda); border-left-color: var(--pomaranczowy); background: rgba(224, 116, 43, .08); }
.toc .n { flex: none; min-width: 24px; text-align: center; font: 700 12px/1 var(--body); font-variant-numeric: tabular-nums; color: var(--kreda-2); }

/* rozdział: numer jak wymiar na planie (niebieska pigułka), zrzut ekranu w ramce telefonu */
.ch { padding: 34px 0; border-top: 1px solid var(--szew); display: grid; gap: 26px; }
.ch:first-child { border-top: 0; padding-top: 0; }
@media (min-width: 760px) { .ch.has-shot { grid-template-columns: 1fr 210px; gap: 40px; align-items: start; } }
.ch h2 { font-size: clamp(30px, 4vw, 40px); display: flex; align-items: center; gap: 14px; }
.ch h2 .n, .end h2 .n { flex: none; background: var(--miara); color: #fff; font: 700 16px/1 var(--body); font-variant-numeric: tabular-nums; padding: 7px 12px; border-radius: 99px; }
.intro { color: var(--kreda-2); margin: 12px 0 18px; max-width: 60ch; }
.steps, .points { margin: 0; padding: 0; list-style: none; max-width: 64ch; }
.steps { counter-reset: k; }
.steps li, .points li { position: relative; padding: 0 0 14px 42px; }
.steps li::before { counter-increment: k; content: counter(k); position: absolute; left: 0; top: 1px; width: 28px; height: 28px; border-radius: 8px; border: 1px solid var(--szew); display: grid; place-items: center; font: 700 14px/1 var(--body); color: var(--dab); font-variant-numeric: tabular-nums; }
.points li::before { content: ""; position: absolute; left: 8px; top: .55em; width: 12px; height: 7px; border-left: 3px solid var(--dab); border-bottom: 3px solid var(--dab); transform: rotate(-45deg); }
.steps b, .points b { color: var(--kreda); }
/* nazwy przycisków z aplikacji – wyglądają jak przyciski, żeby łatwo je znaleźć na ekranie */
.ui { display: inline; padding: 1px 7px; border-radius: 7px; background: #3a342e; border: 1px solid #4a433c; color: #fff; font-weight: 600; font-size: .94em; white-space: normal; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.ui.nw { white-space: nowrap; }
.tip { margin: 8px 0 0; padding: 14px 18px; border-radius: 12px; background: var(--wylewka); border-left: 3px solid var(--pomaranczowy); max-width: 64ch; color: #e4ddd2; }
.tip b { color: var(--kreda); }
.shot { margin: 0; border-radius: 26px; background: #141210; padding: 6px; width: min(210px, 62vw); justify-self: center; box-shadow: 0 20px 40px rgba(0, 0, 0, .35); }
.shot img { border-radius: 21px; aspect-ratio: 390 / 844; object-fit: cover; object-position: top; width: 100%; }
@media (min-width: 760px) { .shot { position: sticky; top: 20px; } }
.end { padding: 40px 0 10px; border-top: 1px solid var(--szew); }
.end h2 { font-size: clamp(28px, 4vw, 36px); }
.end p { color: var(--kreda-2); margin: 10px 0 0; }
.btn { display: inline-block; margin-top: 8px; background: var(--pomaranczowy); color: #fff; text-decoration: none; font-weight: 700; padding: 13px 22px; border-radius: 12px; }
.btn:hover { background: #ec8240; }
footer { border-top: 1px solid var(--szew); padding: 26px 0 40px; color: var(--kreda-2); font-size: 15px; }
footer .wrap { display: flex; flex-wrap: wrap; gap: 10px 24px; justify-content: space-between; }
footer nav { display: flex; flex-wrap: wrap; gap: 8px 22px; }
footer a { color: var(--kreda-2); }
footer a:hover { color: var(--kreda); }
</style>
</head>
<body>
<header class="wrap top">
  <a class="brand" href="./" aria-label="Floorsio">${LOGO}<span class="brand-name">Floorsio</span></a>
  <div class="top-right">
    <a class="login" href="/app/" data-ui="open">${UI.pl.open}</a>
    <div class="langs" role="group" aria-label="Język / Мова / Language">
      <button type="button" data-lang="pl" aria-pressed="true">PL</button>
      <button type="button" data-lang="uk" aria-pressed="false">UK</button>
      <button type="button" data-lang="en" aria-pressed="false">EN</button>
    </div>
  </div>
</header>
<main class="wrap">
${LANGS.map(article).join('\n')}
</main>
<footer>
  <div class="wrap">
    <span>© 2026 Floorsio</span>
    <nav>
      <a href="./" data-ui="home">${UI.pl.home}</a>
      <a href="regulamin.html" data-ui="terms">${UI.pl.terms}</a>
      <a href="prywatnosc.html" data-ui="priv">${UI.pl.priv}</a>
      <a href="usun-konto.html" data-ui="del">${UI.pl.del}</a>
    </nav>
  </div>
</footer>
<script>
(function () {
  var UI = ${JSON.stringify(Object.fromEntries(LANGS.map((l) => [l, { title: UI[l].title, desc: UI[l].desc, open: UI[l].open, home: UI[l].home, terms: UI[l].terms, priv: UI[l].priv, del: UI[l].del }])))};
  var IDS = ${JSON.stringify(S.map((x) => x.id))};
  var cur = 'pl', obs = null;
  function setLang(l, keepHash) {
    if (!UI[l]) l = 'pl';
    var prevId = (location.hash || '').slice(1).replace(/^(uk|en)-/, '');
    cur = l;
    document.documentElement.lang = l;
    document.title = UI[l].title;
    var md = document.querySelector('meta[name=description]'); if (md) md.content = UI[l].desc;
    document.querySelectorAll('article.guide').forEach(function (a) { a.hidden = a.dataset.lang !== l; });
    document.querySelectorAll('[data-ui]').forEach(function (el) { el.textContent = UI[l][el.dataset.ui]; });
    document.querySelectorAll('.langs button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.lang === l)); });
    try { localStorage.setItem('floorio-lang', l); } catch (e) { /* brak */ }
    try { var u = new URL(location.href); if (l === 'pl') u.searchParams.delete('lang'); else u.searchParams.set('lang', l); if (keepHash && IDS.indexOf(prevId) >= 0) u.hash = (l === 'pl' ? '' : l + '-') + prevId; history.replaceState(null, '', u); } catch (e) { /* brak */ }
    watch();
  }
  // podświetlenie bieżącego rozdziału w spisie treści
  function watch() {
    if (obs) obs.disconnect();
    if (!('IntersectionObserver' in window)) return;
    var art = document.querySelector('article.guide[data-lang="' + cur + '"]');
    var links = {}; art.querySelectorAll('.toc a').forEach(function (a) { links[a.getAttribute('href').slice(1)] = a; });
    obs = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        Object.keys(links).forEach(function (k) { links[k].classList.toggle('on', k === e.target.id); });
      });
    }, { rootMargin: '-20% 0px -70% 0px' });
    art.querySelectorAll('section.ch').forEach(function (s) { obs.observe(s); });
  }
  // na telefonie spis treści zwinięty, po wyborze rozdziału zwija się z powrotem
  var narrow = window.matchMedia('(max-width: 959px)');
  document.querySelectorAll('.toc details').forEach(function (d) {
    if (narrow.matches) d.open = false;
    d.addEventListener('click', function (e) { if (e.target.closest('a') && narrow.matches) d.open = false; });
  });
  document.querySelectorAll('.langs button').forEach(function (b) { b.addEventListener('click', function () { setLang(b.dataset.lang, true); }); });
  var q = null; try { q = new URLSearchParams(location.search).get('lang'); } catch (e) { /* brak */ }
  var hl = (location.hash.match(/^#(uk|en)-/) || [])[1];
  var saved = null; try { saved = localStorage.getItem('floorio-lang'); } catch (e) { /* brak */ }
  var nav = (navigator.language || '').slice(0, 2);
  setLang(q || hl || saved || (nav === 'uk' ? 'uk' : nav === 'pl' ? 'pl' : nav ? 'en' : 'pl'), true);
  if (location.hash) { var t = document.getElementById(location.hash.slice(1)); if (t) t.scrollIntoView(); }
})();
</script>
</body>
</html>
`;
writeFileSync(new URL('../site/poradnik.html', import.meta.url), html);
console.log(`OK: site/poradnik.html (${(html.length / 1024).toFixed(0)} KB, ${S.length} rozdziałów × ${LANGS.length} języki)`);
