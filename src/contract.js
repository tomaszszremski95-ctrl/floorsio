// Umowa z klientem: monter sam wybiera punkty, zmienia ich treść i dopisuje własne. Podpisy na ekranie, PDF, własne szablony.
// Wzór według prawa polskiego: Kodeks cywilny (Dz.U. 2026 poz. 795) i ustawa o prawach konsumenta (Dz.U. 2026 poz. 1244).
import { store } from './store.js';
import { h, icon, sheet, toast, field, textInput, numInput, selectInput, segmented, toggle, esc, confirmDlg, textDlg, plural } from './ui.js';
import { projectQuote, lineName, money } from './materials.js';
import { DOC_CSS, logoImg, madeWith, quoteNumber } from './docs.js';
import { printHtml } from './bridge.js';
import { signatureDlg } from './protocol.js';
import { fmt, uid } from './geom.js';
import { t, LOC, curLang, withDoc, withLang } from './i18n.js';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dateTxt = (s) => (s ? new Date(`${s.slice(0, 10)}T12:00`).toLocaleDateString(LOC()) : '……………………');
const gap = (s) => (String(s ?? '').trim() || '……………………');
const num = (n, d = 0) => fmt(+n || 0, d);
const days = (n) => plural(Math.max(1, Math.round(+n || 1)), 'dnia', 'dni', 'dni'); // „w ciągu 1 dnia / 3 dni”
const months = (n) => plural(Math.max(1, Math.round(+n || 24)), 'miesiąc', 'miesiące', 'miesięcy');

/** Ustawienia punktów (liczby, wybory). Zapisują się w umowie i w szablonie. */
const DEF_VALS = {
  reg: 'ceidg', regNo: '', mat: 'auto', acclim: 48, moveDays: 3, price: 'fixed', dep: 'advance', depUnit: 'pct', depVal: 30, depDays: 3,
  stages: '', payDays: 7, payHow: 'transfer', temp: 18, waste: 'take', oc: '', acceptDays: 3, warMonths: null, warDays: 14,
  penDay: 0.2, penMax: 10, penQuit: 10, changes: 'doc', copy: 'paper', photoOk: 'ask',
};
// dotyczą konkretnego klienta – nie przechodzą do szablonu
const PER_CLIENT_VALS = ['photoOk'];
const PER_CLIENT_POINTS = ['early'];

const F = (k, type, label, o = {}) => ({ k, type, label, ...o });

/**
 * Punkty umowy. k – klucz, name – nazwa na liście, text(x) – treść w dokumencie, in – szablony, w których punkt jest włączony
 * (s = krótka, p = pełna, f = dla firmy), when(x) – kiedy punkt w ogóle ma sens, f – pola do ustawienia, hint – podpowiedź.
 * Nazwy i treści są funkcjami, bo lista jest w języku aplikacji, a dokument w języku dokumentów.
 */
const SECTIONS = [
  { k: 'subject', name: () => t("Przedmiot umowy"), points: [
    { k: 'scope', in: 'spf', req: true, name: () => t("Zakres prac i adres"), list: (x) => x.scope,
      text: (x) => t("Zamawiający zleca, a Wykonawca zobowiązuje się wykonać prace pod adresem: {0}. Zakres prac:", gap(x.site)) },
    { k: 'annex', in: 'pf', name: () => t("Wycena jako załącznik"), hint: () => t("Wydrukuj też wycenę i dołącz ją do umowy."),
      text: (x) => t("Szczegółowe ilości i ceny zawiera wycena nr {0}, która jest załącznikiem do umowy.", x.quoteNo) },
    { k: 'extra', in: 'spf', name: () => t("Prace dodatkowe"),
      text: () => t("Prace, których nie ma w zakresie, Wykonawca wykona dopiero po uzgodnieniu z Zamawiającym ceny i terminu. Uzgodnienie wymaga potwierdzenia co najmniej w wiadomości SMS lub e-mail.") },
  ] },
  { k: 'mat', name: () => t("Materiały"), points: [
    { k: 'matWho', in: 'spf', name: () => t("Kto zapewnia materiały"),
      f: [F('mat', 'sel', () => t("Materiały zapewnia"), { opts: () => [['auto', t("Według wyceny")], ['me', t("Wykonawca")], ['client', t("Zamawiający")], ['both', t("Każdy część")]] })],
      text: (x) => (x.mat === 'me' ? t("Materiały zapewnia Wykonawca. Ich koszt jest zawarty w wynagrodzeniu.")
        : x.mat === 'client' ? t("Materiały zapewnia Zamawiający. Powinny być na miejscu najpóźniej w dniu rozpoczęcia prac.")
          : t("Materiały wymienione w wycenie zapewnia Wykonawca, a pozostałe Zamawiający. Materiały Zamawiającego powinny być na miejscu najpóźniej w dniu rozpoczęcia prac.")) },
    { k: 'matCheck', in: 'pf', when: (x) => x.mat !== 'me', name: () => t("Kontrola materiału klienta"),
      text: () => t("Jeśli materiał dostarczony przez Zamawiającego nie nadaje się do prawidłowego wykonania prac, Wykonawca niezwłocznie go o tym zawiadomi. Wykonawca nie odpowiada za wady, które powstały z przyczyny tkwiącej w tym materiale.") },
    { k: 'matLeft', in: 'p', when: (x) => x.mat !== 'me', name: () => t("Zwrot resztek materiału"),
      text: () => t("Niezużyty materiał Zamawiającego Wykonawca zostawia na miejscu prac.") },
    { k: 'acclim', in: 'p', name: () => t("Leżakowanie paneli"), f: [F('acclim', 'num', () => t("Co najmniej"), { unit: () => t("godz.") })],
      text: (x) => t("Przed montażem panele leżakują w zamkniętych opakowaniach w pomieszczeniu, w którym będą ułożone, co najmniej {0} godz., chyba że instrukcja producenta mówi inaczej.", num(x.v.acclim)) },
  ] },
  { k: 'time', name: () => t("Termin"), points: [
    { k: 'dates', in: 'spf', name: () => t("Rozpoczęcie i zakończenie"), f: [F('start', 'pdate', () => t("Początek")), F('end', 'pdate', () => t("Koniec"))],
      text: (x) => t("Wykonawca rozpocznie prace {0} i zakończy je do {1}.", dateTxt(x.start), dateTxt(x.end)) },
    { k: 'delay', in: 'pf', name: () => t("Przesunięcie z przyczyn niezależnych"),
      text: () => t("Termin przesuwa się o czas trwania przeszkody, za którą Wykonawca nie odpowiada, np. zbyt wilgotnego podłoża, braku dostępu do pomieszczeń albo braku materiału, który miał zapewnić Zamawiający. O przeszkodzie Wykonawca zawiadamia Zamawiającego niezwłocznie.") },
    { k: 'move', in: 'p', name: () => t("Zmiana terminu za zgodą stron"), f: [F('moveDays', 'num', () => t("Zgłoszenie wcześniej o"), { unit: () => t("dni") })],
      text: (x) => t("Każda ze stron może zaproponować inny termin, zgłaszając to najpóźniej {0} dni przed rozpoczęciem prac. Nowy termin wymaga zgody obu stron.", num(x.v.moveDays)) },
  ] },
  { k: 'pay', name: () => t("Wynagrodzenie i płatność"), points: [
    { k: 'price', in: 'spf', req: true, name: () => t("Cena"), hint: () => t("Kwota pochodzi z zakładki Wycena."),
      f: [F('price', 'sel', () => t("Rodzaj ceny"), { opts: () => [['fixed', t("Ryczałt – stała kwota")], ['real', t("Według rzeczywistej ilości")]] })],
      text: (x) => {
        const vat = x.q.vat === 'zw' ? t("Wykonawca korzysta ze zwolnienia z VAT.") : t("Kwota obejmuje VAT {0}%.", x.q.vat);
        return `${x.v.price === 'real' ? t("Wynagrodzenie zależy od rzeczywistej ilości wykonanych prac i cen jednostkowych z wyceny nr {0}. Szacunkowo wyniesie {1} brutto.", x.quoteNo, money(x.q.gross))
          : t("Za wykonanie prac Zamawiający zapłaci wynagrodzenie ryczałtowe {0} brutto.", money(x.q.gross))} ${vat}`;
      } },
    { k: 'dep', in: 'pf', name: () => t("Zaliczka lub zadatek"),
      hint: (x) => (x.v.dep === 'deposit' ? t("Zadatek: gdy klient zrezygnuje bez powodu, możesz go zatrzymać. Gdy zawiedziesz Ty, klient może żądać podwójnej kwoty.") : t("Zaliczka: zwykła przedpłata. Jeśli prac nie będzie, trzeba ją rozliczyć.")),
      f: [F('dep', 'sel', () => t("Rodzaj"), { opts: () => [['advance', t("Zaliczka")], ['deposit', t("Zadatek")]] }), F('depVal', 'num', () => t("Ile")), F('depUnit', 'sel', () => t("Liczona jako"), { opts: () => [['pct', t("% ceny brutto")], ['sum', t("kwota")]] }), F('depDays', 'num', () => t("Wpłata w ciągu"), { unit: () => t("dni") })],
      text: (x) => (x.v.dep === 'deposit'
        ? t("W ciągu {0} od podpisania umowy Zamawiający wpłaci zadatek {1}. Jeżeli umowy nie wykona Zamawiający, Wykonawca może od niej odstąpić i zadatek zachować. Jeżeli nie wykona jej Wykonawca, Zamawiający może odstąpić i żądać sumy dwukrotnie wyższej. Po wykonaniu umowy zadatek zalicza się na poczet wynagrodzenia.", days(x.v.depDays), money(x.deposit))
        : t("W ciągu {0} od podpisania umowy Zamawiający wpłaci zaliczkę {1}. Zaliczka jest częścią wynagrodzenia. Jeżeli umowa nie zostanie wykonana, strony ją rozliczą.", days(x.v.depDays), money(x.deposit))) },
    { k: 'stages', in: '', name: () => t("Płatność w etapach"), f: [F('stages', 'area', () => t("Etapy"), { ph: () => t("np. 40% po dostawie materiału, 60% po odbiorze") })],
      text: (x) => t("Wynagrodzenie jest płatne w etapach: {0}", gap(x.v.stages)) },
    { k: 'final', in: 'spf', name: () => t("Termin i sposób zapłaty"),
      f: [F('payDays', 'num', () => t("Dni od odbioru"), { unit: () => t("dni") }), F('payHow', 'sel', () => t("Sposób"), { opts: () => [['transfer', t("Przelew")], ['cash', t("Gotówka")], ['any', t("Przelew albo gotówka")]] })],
      text: (x) => {
        const how = x.v.payHow === 'cash' ? t("gotówką") : x.v.payHow === 'any' ? t("przelewem na konto {0} albo gotówką", gap(x.co.account)) : t("przelewem na konto {0}", gap(x.co.account));
        return +x.v.payDays > 0 ? t("Pozostałą do zapłaty kwotę Zamawiający zapłaci w ciągu {0} od odbioru prac, {1}.", days(x.v.payDays), how) : t("Pozostałą do zapłaty kwotę Zamawiający zapłaci w dniu odbioru prac, {0}.", how);
      } },
    { k: 'interest', in: 'pf', name: () => t("Odsetki za spóźnioną zapłatę"),
      text: () => t("Za opóźnienie w zapłacie Wykonawca może żądać odsetek ustawowych za opóźnienie.") },
    { k: 'vat8', in: 'pf', when: (x) => +x.q.vat === 8 && x.q.vat !== 'zw', name: () => t("Oświadczenie do VAT 8%"), hint: () => t("Czy do tych prac pasuje 8%, potwierdź z księgową."),
      text: () => t("Zamawiający oświadcza, że prace dotyczą lokalu mieszkalnego o powierzchni użytkowej do 150 m² albo domu jednorodzinnego o powierzchni użytkowej do 300 m².") },
  ] },
  { k: 'client', name: () => t("Obowiązki Zamawiającego"), points: [
    { k: 'access', in: 'spf', name: () => t("Dostęp, prąd i woda"),
      text: () => t("Zamawiający zapewnia dostęp do pomieszczeń w uzgodnionych godzinach oraz prąd, wodę i oświetlenie.") },
    { k: 'empty', in: 'pf', name: () => t("Puste pomieszczenia"),
      text: () => t("Przed rozpoczęciem prac Zamawiający opróżnia pomieszczenia z mebli i rzeczy, chyba że ich przeniesienie jest w zakresie prac.") },
    { k: 'pipes', in: 'p', name: () => t("Ukryte instalacje"),
      text: () => t("Zamawiający informuje Wykonawcę o znanych mu instalacjach w podłodze i ścianach, w szczególności o ogrzewaniu podłogowym, rurach i przewodach.") },
    { k: 'climate', in: 'p', name: () => t("Temperatura w pomieszczeniach"), f: [F('temp', 'num', () => t("Co najmniej"), { unit: () => '°C' })],
      text: (x) => t("W czasie montażu i przed nim Zamawiający utrzymuje w pomieszczeniach temperaturę co najmniej {0}°C.", num(x.v.temp)) },
  ] },
  { k: 'work', name: () => t("Obowiązki Wykonawcy"), points: [
    { k: 'craft', in: 'spf', name: () => t("Staranność i instrukcje producenta"),
      text: () => t("Wykonawca wykonuje prace starannie, zgodnie z zasadami sztuki i instrukcjami producentów materiałów.") },
    { k: 'base', in: 'pf', name: () => t("Sprawdzenie podłoża"),
      text: () => t("Przed montażem Wykonawca sprawdza równość i wilgotność podłoża. Jeśli podłoże wymaga przygotowania, którego nie ma w zakresie, strony uzgadniają je jako prace dodatkowe.") },
    { k: 'clean', in: 'pf', name: () => t("Sprzątanie i odpady"), f: [F('waste', 'sel', () => t("Odpady"), { opts: () => [['take', t("Wywozi Wykonawca")], ['leave', t("Zostają u Zamawiającego")]] })],
      text: (x) => (x.v.waste === 'leave' ? t("Po zakończeniu prac Wykonawca porządkuje miejsce pracy, a odpady zostawia w workach w miejscu wskazanym przez Zamawiającego.") : t("Po zakończeniu prac Wykonawca porządkuje miejsce pracy i wywozi odpady.")) },
    { k: 'sub', in: 'f', name: () => t("Podwykonawcy"),
      text: () => t("Wykonawca może powierzyć prace podwykonawcom. Za ich działania odpowiada jak za własne.") },
    { k: 'oc', in: '', name: () => t("Ubezpieczenie OC"), f: [F('oc', 'text', () => t("Ubezpieczyciel i nr polisy"))],
      text: (x) => t("Wykonawca ma ubezpieczenie odpowiedzialności cywilnej: {0}.", gap(x.v.oc)) },
  ] },
  { k: 'accept', name: () => t("Odbiór prac"), points: [
    { k: 'proto', in: 'spf', name: () => t("Protokół odbioru"), f: [F('acceptDays', 'num', () => t("Odbiór w ciągu"), { unit: () => t("dni") })],
      text: (x) => t("Strony dokonują odbioru w ciągu {0} od zgłoszenia zakończenia prac i podpisują protokół. Zauważone usterki oraz termin ich usunięcia wpisują do protokołu.", days(x.v.acceptDays)) },
    { k: 'oneSide', in: 'f', when: (x) => !x.consumer, name: () => t("Odbiór jednostronny"),
      text: () => t("Jeżeli Zamawiający bez uzasadnionej przyczyny nie przystąpi do odbioru mimo ponownego wezwania z co najmniej 3-dniowym terminem, Wykonawca może sporządzić protokół jednostronnie.") },
  ] },
  { k: 'war', name: () => t("Wady i gwarancja"), points: [
    { k: 'law', in: 'spf', when: (x) => !x.on('noLaw') || x.consumer, name: () => t("Odpowiedzialność za wady (rękojmia)"), hint: (x) => (x.consumer ? t("Wobec osoby prywatnej ta odpowiedzialność obowiązuje z ustawy, nawet gdy wyłączysz ten punkt.") : ''),
      text: () => t("Wykonawca odpowiada za wady wykonanych prac na zasadach określonych w przepisach prawa.") },
    { k: 'noLaw', in: '', when: (x) => !x.consumer, name: () => t("Wyłączenie rękojmi (tylko firmy)"),
      text: () => t("Strony wyłączają odpowiedzialność Wykonawcy z tytułu rękojmi za wady.") },
    { k: 'war', in: 'pf', name: () => t("Gwarancja na wykonane prace"), f: [F('warMonths', 'num', () => t("Okres"), { unit: () => t("mies.") }), F('warDays', 'num', () => t("Usunięcie wady w ciągu"), { unit: () => t("dni") })],
      text: (x) => t("Wykonawca udziela gwarancji na wykonane prace na {0} od dnia odbioru. Wady objęte gwarancją usunie bezpłatnie w ciągu {1} od zgłoszenia. Gwarancja nie ogranicza uprawnień Zamawiającego wynikających z przepisów prawa.", months(x.v.warMonths ?? store.settings.warrantyMonths), days(x.v.warDays)) },
    { k: 'warNot', in: 'pf', when: (x) => x.on('war'), name: () => t("Czego gwarancja nie obejmuje"),
      text: () => t("Gwarancja nie obejmuje uszkodzeń, które powstały po odbiorze z powodu zalania, niewłaściwego użytkowania albo pielęgnacji niezgodnej z instrukcją producenta.") },
    { k: 'claims', in: 'spf', name: () => t("Gdzie zgłaszać reklamacje"),
      text: (x) => t("Reklamacje Zamawiający może zgłaszać na adres, telefon lub e-mail Wykonawcy podany na początku umowy.") },
  ] },
  { k: 'end', name: () => t("Kary umowne i rezygnacja"), points: [
    { k: 'penDelay', in: '', name: () => t("Kara za zwłokę Wykonawcy"), hint: () => t("Kara działa na Twoją niekorzyść. Włącz ją, gdy klient tego oczekuje."), f: [F('penDay', 'num', () => t("Za każdy dzień"), { unit: () => '%', step: 0.1 }), F('penMax', 'num', () => t("Najwyżej"), { unit: () => '%' })],
      text: (x) => t("Za każdy dzień zwłoki w zakończeniu prac Wykonawca zapłaci karę umowną {0}% wynagrodzenia brutto, łącznie nie więcej niż {1}%.", num(x.v.penDay, 1), num(x.v.penMax, 1)) },
    { k: 'penQuit', in: 'f', name: () => t("Kara za zerwanie umowy – taka sama dla obu stron"), f: [F('penQuit', 'num', () => t("Ile"), { unit: () => '%' })],
      hint: (x) => (x.consumer ? t("Nie dotyczy odstąpienia w ciągu 14 lub 30 dni – wtedy kary być nie może.") : ''),
      text: (x) => `${t("Strona, z której winy umowa nie zostanie wykonana, zapłaci drugiej stronie karę umowną {0}% wynagrodzenia brutto.", num(x.v.penQuit, 1))}${x.consumer ? ` ${t("Nie dotyczy to odstąpienia, do którego Zamawiający ma prawo jako konsument.")}` : ''}` },
    { k: 'quit', in: 'p', name: () => t("Rezygnacja klienta w trakcie prac"),
      text: () => t("Dopóki prace nie są ukończone, Zamawiający może w każdej chwili odstąpić od umowy, płacąc umówione wynagrodzenie pomniejszone o to, co Wykonawca oszczędził z powodu niewykonania prac.") },
  ] },
  { k: 'data', name: () => t("Dane osobowe"), points: [
    { k: 'rodo', in: 'spf', name: () => t("Informacja RODO"),
      text: () => t("Administratorem danych osobowych Zamawiającego jest Wykonawca. Przetwarza je, aby zawrzeć i wykonać umowę, rozliczyć podatki oraz ustalić lub dochodzić roszczeń (art. 6 ust. 1 lit. b, c i f RODO), przez czas trwania umowy, a potem do upływu terminów przedawnienia i terminów wymaganych przepisami podatkowymi. Dane mogą otrzymać podmioty obsługujące Wykonawcę, np. biuro rachunkowe. Zamawiający ma prawo dostępu do danych, ich sprostowania, usunięcia, ograniczenia przetwarzania i przeniesienia, prawo sprzeciwu oraz skargi do Prezesa UODO. Podanie danych jest dobrowolne, ale potrzebne do zawarcia umowy.") },
  ] },
  { k: 'last', name: () => t("Postanowienia końcowe"), points: [
    { k: 'changes', in: 'spf', name: () => t("Zmiany umowy"), f: [F('changes', 'sel', () => t("Forma zmian"), { opts: () => [['doc', t("SMS lub e-mail wystarczy")], ['paper', t("Tylko na piśmie")]] })],
      text: (x) => (x.v.changes === 'paper' ? t("Zmiany umowy wymagają formy pisemnej.") : t("Zmiany umowy wymagają zgody obu stron, wyrażonej co najmniej w wiadomości SMS lub e-mail.")) },
    { k: 'lawRef', in: 'spf', name: () => t("Przepisy prawa"),
      text: (x) => (x.consumer ? t("W sprawach nieuregulowanych w umowie stosuje się prawo polskie, w szczególności Kodeks cywilny i ustawę o prawach konsumenta.") : t("W sprawach nieuregulowanych w umowie stosuje się prawo polskie, w szczególności Kodeks cywilny.")) },
    { k: 'copies', in: 'spf', name: () => t("Egzemplarze umowy"), hint: (x) => (x.consumer && x.away ? t("Klient musi dostać umowę na papierze. PDF e-mailem wystarczy tylko za jego zgodą.") : ''),
      f: [F('copy', 'sel', () => t("Klient dostaje"), { opts: () => [['paper', t("Wydruk")], ['mail', t("PDF e-mailem")]] })],
      text: (x) => (x.v.copy === 'mail' ? t("Zamawiający zgadza się otrzymać podpisaną umowę w pliku PDF na adres e-mail: {0}.", gap(x.client.email)) : t("Umowę sporządzono w dwóch jednakowych egzemplarzach, po jednym dla każdej ze stron.")) },
  ] },
];
/** Osobne części pod umową: oświadczenia klienta i pouczenie o odstąpieniu. */
const EXTRAS = { k: 'extras', name: () => t("Oświadczenia i pouczenia"), points: [
  { k: 'withdraw', in: 'sp', when: (x) => x.consumer && x.away, name: () => t("Pouczenie o prawie odstąpienia + formularz"),
    hint: (x) => t("Przy umowie podpisanej poza Twoją siedzibą albo na odległość osoba prywatna może odstąpić w ciągu {0} dni. Bez pouczenia ten czas wydłuża się nawet o 12 miesięcy.", x.wDays), text: () => '' },
  { k: 'early', in: '', when: (x) => x.consumer && x.away, name: () => t("Klient chce, żeby zacząć przed końcem tego terminu"),
    hint: () => t("Włącz tylko wtedy, gdy klient naprawdę o to prosi. Dzięki temu zapłaci za wykonaną część, jeśli odstąpi w trakcie."),
    text: (x) => t("Żądam rozpoczęcia prac przed upływem {0}-dniowego terminu do odstąpienia od umowy. Przyjmuję do wiadomości, że po pełnym wykonaniu usługi przez Wykonawcę stracę prawo do odstąpienia od umowy, a jeśli odstąpię wcześniej, zapłacę za prace wykonane do tego czasu.", x.wDays) },
  { k: 'photo', in: '', name: () => t("Zgoda na zdjęcia do portfolio"), f: [F('photoOk', 'sel', () => t("Odpowiedź klienta"), { opts: () => [['ask', t("Zaznaczy na wydruku")], ['yes', t("Zgadza się")], ['no', t("Nie zgadza się")]] })],
    text: () => t("Zgoda na wykonanie i publikację zdjęć wykonanych prac, bez danych osobowych i adresu, w materiałach reklamowych Wykonawcy. Zgoda jest dobrowolna i można ją wycofać w każdej chwili.") },
] };
const ALL = [...SECTIONS, EXTRAS];
const POINTS = ALL.flatMap((s) => s.points);

const PRESETS = [['s', () => t("Krótka – najważniejsze punkty")], ['p', () => t("Pełna – klient prywatny")], ['f', () => t("Dla firmy")]];
const presetOn = (id) => Object.fromEntries(POINTS.map((p) => [p.k, p.in.includes(id)]));
const ownTemplates = () => (Array.isArray(store.settings.contractTemplates) ? store.settings.contractTemplates : []);

function applyTemplate(c, id) {
  const own = ownTemplates().find((x) => x.id === id);
  if (own) {
    c.who = own.who || 'person'; c.on = { ...presetOn('p'), ...own.on }; c.vals = { ...DEF_VALS, ...own.vals }; c.texts = { ...own.texts }; c.own = (own.own || []).map((o) => ({ ...o }));
  } else {
    const p = PRESETS.some(([k]) => k === id) ? id : 'p';
    c.who = p === 'f' ? 'firm' : 'person'; c.on = presetOn(p); c.vals = { ...DEF_VALS }; c.texts = {}; c.own = [];
    id = p;
  }
  for (const k of PER_CLIENT_POINTS) c.on[k] = false;
  c.tpl = id;
}

function ensureContract(p) {
  if (!p.contract) {
    const c = { date: today(), city: '', where: 'home', party: { name: p.client?.name || '', address: '', nip: '' }, contractorName: store.settings.company.person || store.settings.company.name || '', clientName: p.client?.name || '', sigClient: null, sigContractor: null, signedAt: null, frozen: null };
    applyTemplate(c, store.settings.contractDefault || 'p');
    p.contract = c;
  }
  return p.contract;
}

export function contractNumber(p) {
  const d = p.contract?.date ? new Date(`${p.contract.date}T12:00`) : new Date();
  return t("UM/{0}/{1}/{2}", d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), p.id.slice(0, 4).toUpperCase());
}
/** Stan umowy do karty w zakładce Zlecenie. */
export const contractState = (p) => (!p.contract ? 'none' : p.contract.sigClient && p.contract.sigContractor ? 'signed' : p.contract.frozen ? 'part' : 'draft');

/** Wszystko, z czego punkty biorą dane: wycena, strony, daty, ustawienia. */
function context(project) {
  const c = project.contract, q = projectQuote(project), v = { ...DEF_VALS, ...c.vals };
  const mat = v.mat === 'auto' ? (q.matNet > 0 ? 'me' : 'client') : v.mat;
  const x = {
    c, v, q, mat, project, co: store.settings.company, client: project.client || {},
    consumer: c.who !== 'firm', away: c.where !== 'office', wDays: c.where === 'visit' ? 30 : 14,
    site: project.client?.address, start: project.dates?.start || project.date || '', end: project.dates?.end || '',
    quoteNo: quoteNumber(project), scope: q.labor.filter((r) => r.qty > 0).map((r) => `${lineName(r)} – ${fmt(r.qty, r.qty % 1 ? 2 : 0)} ${t(r.unit)}`),
  };
  x.deposit = Math.round((v.depUnit === 'sum' ? +v.depVal || 0 : (q.gross * (+v.depVal || 0)) / 100) * 100) / 100;
  x.on = (k) => { const p = POINTS.find((y) => y.k === k); return !!(p && (p.req || c.on[k])); };
  return x;
}
const visible = (p, x) => !p.when || p.when(x);
const active = (p, x) => visible(p, x) && x.on(p.k);
const textOf = (p, x) => x.c.texts?.[p.k] || p.text(x);

/** Gotowa treść umowy (same teksty, bez HTML). Po pierwszym podpisie zostaje zapisana i już się nie zmienia. */
function buildModel(project) {
  return withDoc(() => {
    const x = context(project), { c, co } = x;
    const sections = SECTIONS.map((s) => ({ title: s.name(), points: s.points.filter((p) => active(p, x)).map((p) => ({ text: textOf(p, x), list: p.list ? p.list(x) : undefined })) })).filter((s) => s.points.length);
    const own = (c.own || []).map((o) => ({ text: String(o.text || '').trim() })).filter((o) => o.text);
    if (own.length) sections.splice(Math.max(0, sections.length - (active(POINTS.find((p) => p.k === 'lawRef'), x) || active(POINTS.find((p) => p.k === 'changes'), x) || active(POINTS.find((p) => p.k === 'copies'), x) ? 1 : 0)), 0, { title: t("Dodatkowe ustalenia"), points: own });
    const reg = x.v.reg === 'ceidg' ? t("wpis do CEIDG") : x.v.reg === 'krs' ? t("KRS: {0}", gap(x.v.regNo)) : '';
    const ex = (k) => active(EXTRAS.points.find((p) => p.k === k), x);
    const exText = (k) => textOf(EXTRAS.points.find((p) => p.k === k), x);
    const boxes = [];
    if (ex('early')) boxes.push({ title: t("Oświadczenie Zamawiającego"), text: exText('early') });
    if (ex('photo')) boxes.push({ title: t("Zdjęcia"), text: exText('photo'), choice: x.v.photoOk });
    const coName = co.name || co.person || '';
    let annex = null;
    if (ex('withdraw')) {
      const goods = x.mat !== 'client';
      annex = {
        info: [
          t("Mają Państwo prawo odstąpić od niniejszej umowy w terminie {0} dni bez podania jakiejkolwiek przyczyny.", x.wDays),
          goods ? t("Termin do odstąpienia od umowy wygasa po upływie {0} dni od dnia, w którym weszli Państwo w posiadanie ostatniego z towarów lub w którym osoba trzecia inna niż przewoźnik i wskazana przez Państwa weszła w posiadanie ostatniego z towarów.", x.wDays)
            : t("Termin do odstąpienia od umowy wygasa po upływie {0} dni od dnia zawarcia umowy.", x.wDays),
          t("Aby skorzystać z prawa odstąpienia od umowy, muszą Państwo poinformować nas ({0}) o swojej decyzji o odstąpieniu od niniejszej umowy w drodze jednoznacznego oświadczenia (na przykład pismo wysłane pocztą lub pocztą elektroniczną). Mogą Państwo skorzystać z wzoru formularza odstąpienia od umowy, jednak nie jest to obowiązkowe.", [coName, co.address, co.phone, co.email].filter(Boolean).join(', ') || gap('')),
          t("Aby zachować termin do odstąpienia od umowy, wystarczy, aby wysłali Państwo informację dotyczącą wykonania przysługującego Państwu prawa odstąpienia od umowy przed upływem terminu do odstąpienia od umowy."),
        ],
        effects: [
          t("W przypadku odstąpienia od niniejszej umowy zwracamy Państwu wszystkie otrzymane od Państwa płatności, w tym koszty dostarczenia towaru (z wyjątkiem dodatkowych kosztów wynikających z wybranego przez Państwa sposobu dostarczenia innego niż najtańszy zwykły sposób dostarczenia oferowany przez nas), niezwłocznie, a w każdym przypadku nie później niż 14 dni od dnia, w którym zostaliśmy poinformowani o Państwa decyzji o wykonaniu prawa odstąpienia od niniejszej umowy. Zwrotu płatności dokonamy przy użyciu takich samych sposobów płatności, jakie zostały przez Państwa użyte w pierwotnej transakcji, chyba że wyraźnie zgodziliście się Państwo na inne rozwiązanie; w każdym przypadku nie poniosą Państwo żadnych opłat w związku z tym zwrotem."),
          ...(goods ? [t("Odbierzemy towar. Ponosimy koszty zwrotu towarów. Odpowiadają Państwo tylko za zmniejszenie wartości towaru wynikające z korzystania z niego w sposób inny niż było to konieczne do stwierdzenia charakteru, cech i funkcjonowania towaru.")] : []),
          t("Jeżeli zażądali Państwo rozpoczęcia świadczenia usług przed upływem terminu do odstąpienia od umowy, zapłacą nam Państwo kwotę proporcjonalną do zakresu świadczeń spełnionych do chwili, w której poinformowali nas Państwo o odstąpieniu od niniejszej umowy."),
        ],
        to: [coName, co.address, co.email].filter(Boolean).join(', ') || gap(''),
      };
    }
    return {
      lang: curLang(), number: contractNumber(project), date: c.date, city: c.city || '',
      contractor: [gap(coName), co.name && co.person !== co.name ? co.person : '', co.address, co.nip ? t("NIP: ") + co.nip : '', reg, co.phone ? t("tel. ") + co.phone : '', co.email].filter(Boolean),
      client: [gap(c.party.name || x.client.name), c.party.address || x.client.address || '', !x.consumer && c.party.nip ? t("NIP: ") + c.party.nip : '', x.client.phone ? t("tel. ") + x.client.phone : '', x.client.email || ''].filter(Boolean),
      sections, boxes, annex,
    };
  });
}

/** Czego brakuje i na co uważać. */
function notices(project) {
  const x = context(project), { c, co } = x, miss = [], warn = [];
  if (!co.name && !co.person) miss.push(t("dane Twojej firmy (Ustawienia)"));
  else { if (!co.address) miss.push(t("adres Twojej firmy (Ustawienia)")); if (!co.phone && !co.email) miss.push(t("Twój telefon lub e-mail (Ustawienia)")); }
  if (!(c.party.name || x.client.name)) miss.push(t("nazwa klienta"));
  if (!x.client.address) miss.push(t("adres prac"));
  if (x.on('dates') && (!x.start || !x.end)) miss.push(t("terminy prac"));
  if (x.on('final') && x.v.payHow !== 'cash' && !co.account) miss.push(t("numer konta (Ustawienia)"));
  if (x.on('stages') && !x.v.stages) miss.push(t("opis etapów płatności"));
  if (x.on('oc') && !x.v.oc) miss.push(t("numer polisy OC"));
  if (x.on('copies') && x.v.copy === 'mail' && !x.client.email) miss.push(t("e-mail klienta"));
  if (!(x.q.gross > 0)) miss.push(t("ceny w wycenie"));
  if (x.consumer && x.away) {
    if (!x.on('withdraw')) warn.push(t("Bez pouczenia klient może odstąpić od umowy nawet przez 12 miesięcy dłużej."));
    const left = x.start && c.date ? (new Date(`${x.start.slice(0, 10)}T12:00`) - new Date(`${c.date}T12:00`)) / 864e5 : null;
    if (left != null && left < x.wDays && !x.on('early')) warn.push(t("Prace zaczynają się przed końcem terminu na odstąpienie. Jeśli klient tego chce, włącz jego oświadczenie na dole. Bez niego możesz nie dostać zapłaty za wykonaną część."));
  }
  if (x.on('stages') && x.on('dep')) warn.push(t("Masz włączoną zaliczkę i płatność w etapach – sprawdź, czy się nie wykluczają."));
  return { miss, warn };
}

const choiceMarks = (ch) => [[ch === 'yes' ? '☑' : '☐', t("Tak")], [ch === 'no' ? '☑' : '☐', t("Nie")]];

/** Umowa jako dokument do druku / PDF. */
export function contractHtml(project) {
  const c = ensureContract(project), m = c.frozen || buildModel(project), s = store.settings;
  const lines = (a) => a.map((l, i) => (i ? esc(l) : `<b>${esc(l)}</b>`)).join('<br>');
  const para = (p) => esc(p).replace(/\n/g, '<br>');
  const sig = (src, label, name) => `<div>${/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(src || '') ? `<img class="sigimg" src="${src}" alt="">` : '<div style="height:74px"></div>'}<div class="line">${label}${name ? `: ${esc(name)}` : ''}</div></div>`;
  return withLang(m.lang, () => `<!DOCTYPE html><html lang="${curLang()}"><head><meta charset="utf-8"><title>${t("Umowa {0}", esc(m.number))}</title><style>${DOC_CSS}
  body{line-height:1.45} .c-top{text-align:center;margin-bottom:14px} .c-top h1{margin-bottom:4px} .c-top .clogo{margin:0 auto 8px}
  .par{display:grid;grid-template-columns:1fr 1fr;gap:14px} .par .box{min-width:0}
  h2.s{border:0;text-align:center;font-size:13px;margin:16px 0 4px;page-break-after:avoid} ol{margin:0;padding-left:20px} ol>li{margin:0 0 5px} ol ul{margin:4px 0;padding-left:16px}
  .obox{border:1px solid #bbb;border-radius:6px;padding:8px 10px;margin-top:14px;page-break-inside:avoid} .obox b{display:block;margin-bottom:3px} .obox .ch{margin-top:6px;font-size:13px}
  .sigs{display:flex;justify-content:space-between;gap:30px;margin-top:30px;page-break-inside:avoid}.sigs>div{flex:1;text-align:center}
  .sigs .line{border-top:1px solid #999;padding-top:4px;color:#666} .sigimg{height:70px;display:block;margin:0 auto 4px;max-width:100%}
  .annex{page-break-before:always} .annex p{margin:0 0 7px} .fm{margin-top:18px;border:1px solid #bbb;border-radius:6px;padding:12px 14px;page-break-inside:avoid} .fm p{margin:0 0 12px}</style></head><body>
  <div class="c-top">${logoImg(s)}<h1>${t("Umowa o wykonanie prac")}</h1><div class="muted">${t("Nr {0}", esc(m.number))}</div>
  <div>${m.city ? t("zawarta {0}, {1}", dateTxt(m.date), esc(m.city)) : t("zawarta {0}", dateTxt(m.date))}</div></div>
  <div class="par"><div class="box"><div class="muted">${t("Wykonawca")}</div>${lines(m.contractor)}</div><div class="box"><div class="muted">${t("Zamawiający")}</div>${lines(m.client)}</div></div>
  ${m.sections.map((sec, i) => `<h2 class="s">§ ${i + 1}. ${esc(sec.title)}</h2><ol>${sec.points.map((p) => `<li>${para(p.text)}${p.list?.length ? `<ul>${p.list.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}</li>`).join('')}</ol>`).join('')}
  ${m.boxes.map((b) => `<div class="obox"><b>${esc(b.title)}</b>${para(b.text)}${b.choice ? `<div class="ch">${choiceMarks(b.choice).map(([a, l]) => `${a} ${l}`).join('&nbsp;&nbsp;&nbsp;&nbsp;')}</div>` : ''}</div>`).join('')}
  <div class="sigs">${sig(c.sigContractor, t("Wykonawca"), c.contractorName)}${sig(c.sigClient, t("Zamawiający"), c.clientName)}</div>
  ${m.annex ? `<div class="annex"><h2>${t("Pouczenie o odstąpieniu od umowy")}</h2><h3>${t("Prawo odstąpienia od umowy")}</h3>${m.annex.info.map((p) => `<p>${para(p)}</p>`).join('')}<h3>${t("Skutki odstąpienia od umowy")}</h3>${m.annex.effects.map((p) => `<p>${para(p)}</p>`).join('')}
  <div class="fm"><h3 style="margin-top:0">${t("Wzór formularza odstąpienia od umowy")}</h3><p class="muted">${t("(formularz ten należy wypełnić i odesłać tylko w przypadku chęci odstąpienia od umowy)")}</p>
  <p>${t("Adresat: {0}", esc(m.annex.to))}</p><p>${t("Ja/My(*) niniejszym informuję/informujemy(*) o moim/naszym odstąpieniu od umowy nr {0} o świadczenie następującej usługi / dostawę następujących towarów(*):", esc(m.number))} ……………………………………………</p>
  <p>${t("Data zawarcia umowy(*)/odbioru(*):")} ……………………</p><p>${t("Imię i nazwisko konsumenta(-ów):")} ……………………………………………</p><p>${t("Adres konsumenta(-ów):")} ……………………………………………</p>
  <p>${t("Podpis konsumenta(-ów) (tylko jeżeli formularz jest przesyłany w wersji papierowej):")} ……………………</p><p>${t("Data:")} ……………………</p><p class="muted" style="margin:0">${t("(*) Niepotrzebne skreślić.")}</p></div></div>` : ''}
  ${madeWith(s)}</body></html>`);
}

/** Podgląd na ekranie – ta sama treść co w PDF. */
function previewBody(m) {
  return withLang(m.lang, () => h('div', { class: 'ct-doc' },
    h('div', { class: 'ct-doc-top' }, h('b', {}, t("Umowa o wykonanie prac")), h('div', {}, `${m.number} · ${dateTxt(m.date)}${m.city ? ` · ${m.city}` : ''}`)),
    h('div', { class: 'ct-doc-par' }, h('div', {}, h('small', {}, t("Wykonawca")), ...m.contractor.map((l) => h('div', {}, l))), h('div', {}, h('small', {}, t("Zamawiający")), ...m.client.map((l) => h('div', {}, l)))),
    ...m.sections.map((s, i) => h('section', {}, h('h4', {}, `§ ${i + 1}. ${s.title}`), h('ol', {}, s.points.map((p) => h('li', {}, p.text, p.list?.length ? h('ul', {}, p.list.map((l) => h('li', {}, l))) : null))))),
    ...m.boxes.map((b) => h('div', { class: 'ct-doc-box' }, h('b', {}, b.title), h('div', {}, b.text), b.choice ? h('div', {}, choiceMarks(b.choice).map((a) => a.join(' ')).join('     ')) : null)),
    m.annex ? h('section', {}, h('h4', {}, t("Pouczenie o odstąpieniu od umowy")), ...[...m.annex.info, ...m.annex.effects].map((p) => h('p', {}, p)), h('p', {}, `+ ${t("Wzór formularza odstąpienia od umowy")}`)) : null));
}

/** Ekran umowy. */
export function contractScreen(app, project) {
  const c = ensureContract(project);
  const save = () => store.touch(project);
  const openSec = new Set(['subject']);
  const main = h('div', { class: 'scroll pad' });
  const sub = h('div', { class: 'subtitle' });

  const print = () => { toast(t("Przygotowuję wydruk…"), 1200); printHtml(contractHtml(project), t("Umowa {0}", contractNumber(project))); };
  const preview = () => sheet(t("Podgląd umowy"), previewBody(c.frozen || buildModel(project)), { wide: true, actions: [{ label: t("Zamknij") }, { label: t("Drukuj / PDF"), primary: true, onClick: print }] });

  const editText = (title, value, onSave, resetTo) => {
    const ta = h('textarea', { rows: 9, value });
    sheet(title, h('div', { class: 'form' }, ta, resetTo != null ? h('p', { class: 'muted small' }, t("Zmieniony tekst jest stały: daty, kwoty i liczby w nim nie zaktualizują się same.")) : null), {
      wide: true, actions: [
        resetTo != null ? { label: t("Przywróć wzór"), onClick: () => onSave('') } : { label: t("Anuluj") },
        { label: t("Zapisz"), primary: true, onClick: () => { const v = ta.value.trim(); if (!v) { toast(t("Wpisz treść punktu")); return false; } onSave(v === resetTo ? '' : v); } },
      ],
    });
    setTimeout(() => ta.focus(), 250);
  };

  const fieldEl = (f, x) => {
    const set = (v) => { c.vals[f.k] = v; save(); repaint(); };
    if (f.type === 'pdate') {
      const d = project.dates || (project.dates = { survey: '', start: project.date || '', end: '' });
      return field(f.label(), textInput(d[f.k] || '', (v) => { d[f.k] = v; if (f.k === 'start') { project.date = v; if (v && (!d.end || d.end < v)) d.end = v; } save(); repaint(); }, '', 'date'));
    }
    if (f.type === 'sel') return field(f.label(), selectInput(f.opts(), x.v[f.k], set));
    if (f.type === 'num') return field(f.label(), numInput(f.k === 'warMonths' ? x.v.warMonths ?? store.settings.warrantyMonths : x.v[f.k], (v) => set(v == null || v < 0 ? DEF_VALS[f.k] : v), { min: 0, step: f.step || 1, unit: f.unit ? f.unit() : f.k === 'depVal' && x.v.depUnit === 'pct' ? '%' : undefined }));
    if (f.type === 'area') return field(f.label(), h('textarea', { rows: 2, value: x.v[f.k] || '', placeholder: f.ph ? f.ph() : '', onchange: (e) => set(e.target.value.trim()) }));
    return field(f.label(), textInput(x.v[f.k], (v) => set(v.trim())));
  };
  const pointEl = (p, x) => {
    const on = x.on(p.k), body = on ? withDoc(() => textOf(p, context(project))) : '', hint = p.hint && p.hint(x);
    return h('div', { class: `ct-point ${on ? 'on' : ''}` },
      p.req ? h('b', { class: 'ct-req' }, p.name()) : toggle(p.name(), on, (v) => { c.on[p.k] = v; if (v && p.k === 'noLaw') c.on.law = false; save(); repaint(); }),
      hint ? h('p', { class: 'muted small ct-hint' }, hint) : null,
      on && p.f ? h('div', { class: 'ct-fields' }, p.f.map((f) => fieldEl(f, x))) : null,
      on && body ? h('div', { class: 'ct-text' }, h('span', {}, body, p.list ? ` ${p.list(x).join('; ')}` : ''),
        h('button', { class: 'btn small ghost', 'aria-label': t("Zmień treść: {0}", p.name()), onclick: () => editText(p.name(), body, (v) => { c.texts ||= {}; if (v) c.texts[p.k] = v; else delete c.texts[p.k]; save(); repaint(); }, withDoc(() => p.text(context(project)))) }, icon('pencil'), h('span', {}, c.texts?.[p.k] ? t("Zmienione") : t("Zmień treść")))) : null);
  };
  const secEl = (s, x) => {
    const pts = s.points.filter((p) => visible(p, x)); if (!pts.length) return null;
    const d = h('details', { class: 'card ct-sec', open: openSec.has(s.k) },
      h('summary', {}, h('b', {}, s.name()), h('span', { class: 'muted small' }, t("{0} z {1}", pts.filter((p) => x.on(p.k)).length, pts.length))), ...pts.map((p) => pointEl(p, x)));
    d.addEventListener('toggle', () => { if (d.open) openSec.add(s.k); else openSec.delete(s.k); });
    return d;
  };

  const sigBox = (key, label, nameKey) => {
    const box = h('button', { type: 'button', class: 'sig-box', 'aria-label': t("Podpis – {0}", label) }, c[key] ? h('img', { src: c[key], alt: t("Podpis – {0}", label) }) : h('span', { class: 'muted sig-ph' }, icon('sign'), t("Dotknij, aby podpisać")));
    box.addEventListener('click', async () => {
      if (c[key]) return;
      const { miss } = notices(project);
      if (!c.frozen && miss.length && !(await confirmDlg(t("W umowie brakuje: {0}. Podpisać mimo to?", miss.join(', '))))) return;
      const s = await signatureDlg(t("Podpis – {0}", label), c[nameKey] || label);
      if (!s) return;
      if (!c.frozen) c.frozen = buildModel(project); // od pierwszego podpisu treść się nie zmienia
      c[key] = s; c.signedAt = new Date().toISOString(); save(); repaint();
    });
    const nameIn = textInput(c[nameKey], (v) => { c[nameKey] = v; save(); }, t("imię i nazwisko"));
    if (c[key]) nameIn.disabled = true; // nazwiska pod złożonym podpisem nie można już zmienić
    return h('div', { class: 'sig-col' }, h('div', { class: 'label' }, label), nameIn, box);
  };

  const saveTpl = async () => {
    const cur = ownTemplates().find((x) => x.id === c.tpl);
    const name = await textDlg(t("Nazwa szablonu umowy"), cur?.name || '', t("np. Panele – klient prywatny"));
    if (!name) return;
    const same = ownTemplates().find((x) => x.name === name);
    if (same && !(await confirmDlg(t("Zastąpić szablon „{0}”?", name)))) return;
    const on = { ...c.on }, vals = { ...c.vals };
    for (const k of PER_CLIENT_POINTS) delete on[k];
    for (const k of PER_CLIENT_VALS) delete vals[k];
    const tpl = { id: same?.id || uid(), name, who: c.who, on, vals, texts: { ...c.texts }, own: (c.own || []).map((o) => ({ ...o })) };
    store.settings.contractTemplates = [...ownTemplates().filter((x) => x.id !== tpl.id), tpl];
    store.settings.contractDefault = tpl.id; c.tpl = tpl.id;
    store.save(true); save(); repaint(); toast(t("Szablon zapisany – użyjemy go w następnej umowie"), 3200);
  };
  const delTpl = async () => {
    const cur = ownTemplates().find((x) => x.id === c.tpl); if (!cur) return;
    if (!(await confirmDlg(t("Usunąć szablon „{0}”? Umowy, które już masz, zostaną.", cur.name), { ok: t("Usuń"), danger: true }))) return;
    store.settings.contractTemplates = ownTemplates().filter((x) => x.id !== cur.id);
    if (store.settings.contractDefault === cur.id) store.settings.contractDefault = 'p';
    c.tpl = 'p'; store.save(true); save(); repaint();
  };
  const pickTpl = async (id) => {
    if (!(await confirmDlg(t("Wczytać szablon? Zastąpi wybrane punkty, zmienione treści i własne punkty w tej umowie.")))) { repaint(); return; }
    applyTemplate(c, id); store.settings.contractDefault = id; store.save(true); save(); repaint();
  };

  const signedView = () => [
    h('div', { class: 'callout' }, c.sigClient && c.sigContractor ? t("Umowa podpisana przez obie strony. Treść jest zablokowana – późniejsze zmiany w wycenie jej nie zmienią.") : t("Treść jest zablokowana od pierwszego podpisu. Brakuje jeszcze drugiego.")),
    h('div', { class: 'card' }, previewBody(c.frozen)),
  ];
  const editView = (x) => {
    const { miss, warn } = notices(project), own = ownTemplates(), isOwn = own.some((o) => o.id === c.tpl);
    c.own ||= [];
    return [
      miss.length ? h('div', { class: 'callout small' }, t("Do uzupełnienia: {0}.", miss.join(', '))) : null,
      ...warn.map((w) => h('div', { class: 'callout small ct-warn' }, w)),
      h('div', { class: 'card form' },
        field(t("Szablon"), selectInput([...PRESETS.map(([k, n]) => [k, n()]), ...own.map((o) => [o.id, o.name])], c.tpl, pickTpl)),
        h('div', { class: 'btn-row wrap' }, h('button', { class: 'btn small', onclick: saveTpl }, t("Zapisz jako mój szablon")), isOwn ? h('button', { class: 'btn small ghost', onclick: delTpl }, t("Usuń szablon")) : null)),
      h('div', { class: 'card form' }, h('div', { class: 'label' }, t("Strony i podpisanie")),
        segmented([['person', t("Osoba prywatna")], ['firm', t("Firma")]], c.who, (v) => { c.who = v; save(); repaint(); }),
        c.who === 'firm' ? h('p', { class: 'muted small' }, t("Jednoosobowa firma, która zamawia prace niezwiązane z jej zawodem, ma podobne prawa jak osoba prywatna. Wtedy wybierz „Osoba prywatna”.")) : null,
        field(t("Klient"), textInput(c.party.name || x.client.name || '', (v) => { c.party.name = v.trim(); if (!c.clientName) c.clientName = v.trim(); save(); repaint(); }, t("Imię i nazwisko / firma"))),
        field(t("Adres klienta"), textInput(c.party.address, (v) => { c.party.address = v.trim(); save(); repaint(); }, x.client.address || t("adres")), t("Zostaw puste, jeśli jest taki sam jak adres prac.")),
        c.who === 'firm' ? field(t("NIP klienta"), textInput(c.party.nip, (v) => { c.party.nip = v.trim(); save(); })) : null,
        h('div', { class: 'row2' }, field(t("Data umowy"), textInput(c.date, (v) => { c.date = v || today(); save(); repaint(); }, '', 'date')), field(t("Miejscowość"), textInput(c.city, (v) => { c.city = v.trim(); save(); }))),
        field(t("Gdzie podpisujecie umowę"), selectInput([['home', t("U klienta, po umówieniu wizyty")], ['visit', t("U klienta, bez umówienia wizyty")], ['remote', t("Na odległość (e-mail, telefon)")], ['office', t("W siedzibie mojej firmy")]], c.where, (v) => { c.where = v; save(); repaint(); }), c.who === 'firm' ? null : t("Od tego zależy, czy klient może odstąpić od umowy bez podania przyczyny.")),
        h('div', { class: 'row2' }, field(t("Rejestr Twojej firmy"), selectInput([['ceidg', 'CEIDG'], ['krs', 'KRS'], ['none', t("brak wpisu")]], x.v.reg, (v) => { c.vals.reg = v; save(); repaint(); })),
          x.v.reg === 'krs' ? field(t("Numer KRS"), textInput(x.v.regNo, (v) => { c.vals.regNo = v.trim(); save(); })) : null)),
      h('p', { class: 'muted small' }, t("Rozwiń dział i włącz punkty, które mają być w umowie. Każdy możesz zmienić po swojemu.")),
      ...SECTIONS.map((s) => secEl(s, x)),
      h('div', { class: 'card form' }, h('div', { class: 'label' }, t("Własne punkty")),
        ...c.own.map((o, i) => h('div', { class: 'ct-own' }, h('span', {}, o.text),
          h('button', { class: 'icon-btn', 'aria-label': t("Zmień punkt {0}", i + 1), onclick: () => editText(t("Własny punkt"), o.text, (v) => { o.text = v; save(); repaint(); }) }, icon('pencil')),
          h('button', { class: 'icon-btn', 'aria-label': t("Usuń punkt {0}", i + 1), onclick: () => { c.own.splice(i, 1); save(); repaint(); } }, icon('trash')))),
        h('button', { class: 'btn', onclick: () => editText(t("Własny punkt"), '', (v) => { c.own.push({ text: v }); save(); repaint(); }) }, t("+ Dodaj własny punkt"))),
      secEl(EXTRAS, x),
    ];
  };
  function repaint() {
    const top = main.scrollTop, x = context(project), locked = !!c.frozen;
    sub.textContent = `${project.name} · ${contractNumber(project)}`;
    main.replaceChildren(...[
      ...(locked ? signedView() : editView(x)),
      h('div', { class: 'card' }, h('div', { class: 'sig-grid' }, sigBox('sigContractor', t("Wykonawca"), 'contractorName'), sigBox('sigClient', t("Zamawiający"), 'clientName')),
        locked ? h('button', {
          class: 'btn small ghost', onclick: async () => {
            if (!(await confirmDlg(t("Odblokować umowę? Podpisy obu stron zostaną usunięte i trzeba będzie podpisać ją od nowa."), { ok: t("Odblokuj"), danger: true }))) return;
            c.sigClient = c.sigContractor = c.signedAt = c.frozen = null; save(); repaint();
          },
        }, t("Zmień umowę (usuwa podpisy)")) : h('p', { class: 'muted small' }, t("Możesz też wydrukować umowę i podpisać ją długopisem."))),
      h('div', { class: 'btn-row wrap' }, h('button', { class: 'btn', onclick: preview }, icon('eye'), h('span', {}, t("Podgląd"))), h('button', { class: 'btn primary', onclick: print }, icon('print'), h('span', {}, t("Drukuj / PDF")))),
      h('p', { class: 'muted small' }, t("Wzór według prawa polskiego (stan na grudzień 2026). To pomoc, nie porada prawna – przy dużych zleceniach pokaż umowę prawnikowi.")),
    ].filter(Boolean));
    main.scrollTop = top;
  }
  save(); repaint();
  const el = h('div', { class: 'screen' },
    h('header', { class: 'appbar' },
      h('button', { class: 'icon-btn', 'aria-label': t("Wstecz"), onclick: () => app.back() }, icon('back')),
      h('div', { class: 'title-wrap' }, h('div', { class: 'title' }, t("Umowa z klientem")), sub),
      h('button', { class: 'icon-btn', 'aria-label': t("Podgląd umowy"), title: t("Podgląd umowy"), onclick: preview }, icon('eye')),
      h('button', { class: 'icon-btn', 'aria-label': t("Drukuj umowę"), title: t("Drukuj umowę"), onclick: print }, icon('print'))),
    h('main', { class: 'content' }, main));
  return { el };
}
