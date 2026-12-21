// Wizytówka montażysty w internecie: floorsio.pl/m/nazwa-firmy/.
// Publiczna strona z danymi firmy (nazwa, adres, telefon, e-mail), logo i najwyżej 5 zdjęciami realizacji.
// To jedyne dane, które trafiają na serwer jawnie – i tylko wtedy, gdy monter sam je opublikuje.
// Zlecenia i dane klientów zostają zaszyfrowane jak dotąd; wizytówkę można w każdej chwili usunąć.
import { h, icon, sheet, toast, confirmDlg, field, textInput, toggle } from './ui.js';
import { store } from './store.js';
import { api, currentUser, SITE, isGuest, guestAuth } from './account.js';
import { shareText, openExternal } from './bridge.js';
import { t, T, curLang } from './i18n.js';
import { currency, curSym } from './currency.js';

const MAX_PHOTOS = 5;
const MAX_SERVICES = 12, MAX_ABOUT = 800;
// jednostki cen na wizytówce (te same kody sprawdza serwer)
const SVC_UNITS = [['m2', T("zł/m²")], ['mb', T("zł/mb")], ['szt', T("zł/szt.")], ['kpl', T("zł/usługa")]];
// w innej walucie niż PLN: „£/m²”, „€/mb”…
const SVC_SUFFIX = { m2: 'm²', mb: T("mb"), szt: T("szt."), kpl: T("usługa") };
const svcUnitLabel = (k, l) => (currency() === 'PLN' ? t(l) : `${curSym()}/${t(SVC_SUFFIX[k])}`);
const PHOTO_MAX_SIDE = 1600;
const PHOTO_MAX_B64 = 1150 * 1024; // ~850 KB po zdekodowaniu – serwer przyjmie do 900 KB

const TRANSLIT = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z',
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia', ы: 'y', э: 'e', ё: 'e', ъ: '' };
/** „Usługi Podłogowe Kowalski” → „uslugi-podlogowe-kowalski” (adres wizytówki). */
export function slugify(s) {
  const out = String(s || '').toLowerCase().split('').map((c) => TRANSLIT[c] ?? c).join('')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/g, '');
  return out.length >= 3 ? out : '';
}
const validSlug = (s) => /^[a-z0-9](?:[a-z0-9-]{1,38})[a-z0-9]$/.test(s) && !s.includes('--');
const profileUrl = (slug) => `https://floorsio.pl/m/${slug}/`;

/** Zdjęcie z telefonu → JPEG do 1600 px (bez metadanych – canvas ich nie przenosi). */
function photoToJpeg(file) {
  return new Promise((ok, bad) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let side = PHOTO_MAX_SIDE, q = 0.84, data = '';
      for (let i = 0; i < 6; i++) {
        const k = Math.min(1, side / Math.max(img.width, img.height));
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(img.width * k)); cv.height = Math.max(1, Math.round(img.height * k));
        const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
        data = cv.toDataURL('image/jpeg', q);
        if (data.length <= PHOTO_MAX_B64) return ok(data);
        if (q > 0.7) q -= 0.08; else side = Math.round(side * 0.8);
      }
      ok(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); bad(new Error(t("Nie udało się wczytać obrazka"))); };
    img.src = url;
  });
}
/** Obrazek z serwera jako blob: (aplikacja z Androida nie wczytuje obrazków z innego adresu wprost). */
async function remoteImg(slug, file) {
  try {
    const r = await fetch(`${SITE === location.origin ? '' : 'https://floorsio.pl'}/m/${slug}/${file}`, { cache: 'force-cache' });
    if (!r.ok) return null;
    return URL.createObjectURL(await r.blob());
  } catch { return null; }
}

/** Karta w Ustawieniach: stan wizytówki i przycisk do edycji. */
export function profileCard() {
  const card = h('div', { class: 'card', id: 'profile' });
  const draw = (p) => {
    card.replaceChildren(h('h3', {}, t("Wizytówka w internecie")));
    if (!currentUser()) {
      card.append(h('p', { class: 'muted small' }, t("Darmowa strona Twojej firmy pod adresem floorsio.pl/m/… – dane kontaktowe, logo i do 5 zdjęć realizacji. Zaloguj się, żeby ją utworzyć.")),
        isGuest() ? h('button', { class: 'btn block', onclick: () => guestAuth('register') }, t("Załóż darmowe konto")) : null);
      return;
    }
    if (p === undefined) { card.append(h('p', { class: 'muted small' }, t("Wczytywanie…"))); return; }
    if (!p) {
      card.append(h('p', { class: 'muted small' }, t("Darmowa strona Twojej firmy pod adresem floorsio.pl/m/… – dane kontaktowe, logo i do 5 zdjęć realizacji. Link wyślesz klientowi albo wkleisz w ogłoszeniu.")),
        h('button', { class: 'btn primary block', onclick: () => profileSheet(null, draw) }, icon('user'), h('span', {}, t("Utwórz wizytówkę"))));
      return;
    }
    card.append(
      h('p', { class: 'small' }, h('b', {}, p.name), h('br'), p.hidden ? h('span', { class: 'bad' }, t("Ukryta przez administratora – napisz na contact@floorsio.pl")) : h('span', { class: 'muted' }, p.url)),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', onclick: () => profileSheet(p, draw) }, t("Edytuj")),
        p.hidden ? null : h('button', { class: 'btn', onclick: () => openExternal(p.url) }, t("Otwórz")),
        p.hidden ? null : h('button', { class: 'btn', onclick: () => shareText(p.name, `${p.name} – ${p.url}`) }, icon('share'), h('span', {}, t("Udostępnij")))));
  };
  draw(currentUser() ? undefined : null);
  if (currentUser()) api('/me/profile').then((r) => draw(r.profile), (e) => { card.replaceChildren(h('h3', {}, t("Wizytówka w internecie")), h('p', { class: 'muted small' }, e.message)); });
  return card;
}

/** Edycja wizytówki. existing – to, co już jest na serwerze (albo null). */
function profileSheet(existing, onSaved) {
  const c = store.settings.company;
  const st = {
    name: existing?.name ?? c.name ?? '',
    address: existing?.address ?? c.address ?? '',
    phone: existing?.phone ?? c.phone ?? '',
    email: existing?.email ?? c.email ?? currentUser()?.email ?? '',
    slug: existing?.slug ?? slugify(c.name),
    // logo: keep – to z serwera; new – z Ustawień; none – bez logo
    logo: existing ? (existing.logo ? 'keep' : 'none') : (c.logo ? 'new' : 'none'),
    photos: (existing?.photos || []).map((f) => ({ keep: f, src: null })),
    about: existing?.about ?? '',
    area: existing?.area ?? '',
    hours: existing?.hours ?? '',
    services: (existing?.services || []).map((x) => ({ ...x })),
    agree: !!existing,
  };
  let slugTouched = !!existing;
  const body = h('div', { class: 'form' });
  const urlInfo = h('div', { class: 'muted small', style: { marginBottom: '12px', wordBreak: 'break-all' } });
  const updUrl = () => { urlInfo.textContent = validSlug(st.slug) ? profileUrl(st.slug) : t("3–40 znaków: małe litery bez polskich znaków, cyfry i myślniki"); };
  const slugInp = textInput(st.slug, (v) => { st.slug = slugify(v) || v.trim().toLowerCase(); slugInp.value = st.slug; slugTouched = true; updUrl(); }, 'firma-miasto');
  const nameInp = textInput(st.name, (v) => { st.name = v; if (!slugTouched && slugify(v)) { st.slug = slugify(v); slugInp.value = st.slug; updUrl(); } });

  const logoBox = h('div');
  const drawLogo = () => {
    logoBox.replaceChildren();
    const has = st.logo !== 'none';
    logoBox.append(toggle(t("Pokaż logo firmy"), has, (v) => {
      if (v && !c.logo && st.logo !== 'keep' && !existing?.logo) { toast(t("Najpierw dodaj logo w Ustawieniach → Dane firmy")); drawLogo(); return; }
      st.logo = v ? (existing?.logo ? 'keep' : 'new') : 'none'; drawLogo();
    }, t("logo z Ustawień → Dane firmy")));
    if (st.logo === 'new' && c.logo) logoBox.append(h('img', { src: c.logo, alt: '', class: 'prof-logo' }));
    if (st.logo === 'keep') {
      const im = h('img', { alt: '', class: 'prof-logo' });
      remoteImg(existing.slug, existing.logo).then((u) => { if (u) im.src = u; });
      logoBox.append(im, c.logo ? h('button', { class: 'btn small', onclick: (e) => { e.preventDefault(); st.logo = 'new'; drawLogo(); } }, t("Wstaw aktualne logo z Ustawień")) : null);
    }
  };

  const grid = h('div', { class: 'prof-photos' });
  const fileInp = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' } });
  const drawPhotos = () => {
    grid.replaceChildren(...st.photos.map((ph, i) => {
      const im = h('img', { alt: '' });
      if (ph.data) im.src = ph.data;
      else if (ph.src) im.src = ph.src;
      else remoteImg(existing.slug, ph.keep).then((u) => { ph.src = u; if (u) im.src = u; });
      return h('div', { class: 'prof-ph' }, im,
        h('button', { class: 'icon-btn', title: t("Usuń"), onclick: (e) => { e.preventDefault(); st.photos.splice(i, 1); drawPhotos(); } }, icon('trash')),
        i > 0 ? h('button', { class: 'icon-btn left', title: t("Przesuń wcześniej"), onclick: (e) => { e.preventDefault(); [st.photos[i - 1], st.photos[i]] = [st.photos[i], st.photos[i - 1]]; drawPhotos(); } }, '‹') : null);
    }), st.photos.length < MAX_PHOTOS ? h('button', { class: 'prof-add', onclick: (e) => { e.preventDefault(); fileInp.click(); } }, icon('camera'), h('span', {}, t("Dodaj zdjęcie"))) : null);
    count.textContent = t("{0} z {1} zdjęć", st.photos.length, MAX_PHOTOS);
  };
  const count = h('span', { class: 'muted small' });
  fileInp.addEventListener('change', async () => {
    const files = [...fileInp.files]; fileInp.value = '';
    const free = MAX_PHOTOS - st.photos.length;
    if (files.length > free) toast(t("Można dodać najwyżej {0} zdjęć – dodaję pierwsze {1}.", MAX_PHOTOS, free), 3500);
    for (const f of files.slice(0, free)) {
      try { st.photos.push({ data: await photoToJpeg(f) }); } catch (e) { toast(e.message); }
    }
    drawPhotos();
  });

  // usługi z cenami „od” (najwyżej MAX_SERVICES)
  const svcBox = h('div', { class: 'prof-svcs' });
  const svcCount = h('span', { class: 'muted small' });
  const drawSvcs = () => {
    svcBox.replaceChildren(...st.services.map((x, i) => {
      const nm = h('input', { class: 'input', type: 'text', maxlength: 60, value: x.name || '', placeholder: t("np. Układanie paneli"), 'aria-label': t("Usługa"), oninput: (e) => { x.name = e.target.value; } });
      const pr = h('input', { class: 'input', type: 'number', min: 0, step: 1, inputmode: 'decimal', value: x.price ?? '', placeholder: t("od"), 'aria-label': t("Cena od"), oninput: (e) => { x.price = e.target.value === '' ? null : +e.target.value; } });
      const un = h('select', { class: 'input', 'aria-label': t("Jednostka"), onchange: (e) => { x.unit = e.target.value; } },
        SVC_UNITS.map(([k, l]) => h('option', { value: k, selected: (x.unit || 'm2') === k }, svcUnitLabel(k, l))));
      return h('div', { class: 'prof-svc' }, nm, pr, un,
        h('button', { class: 'icon-btn', title: t("Usuń"), onclick: (e) => { e.preventDefault(); st.services.splice(i, 1); drawSvcs(); } }, icon('trash')));
    }));
    svcCount.textContent = t("{0} z {1}", st.services.length, MAX_SERVICES);
    // .btn ma własne display – atrybut hidden by nie zadziałał
    addSvc.style.display = st.services.length >= MAX_SERVICES ? 'none' : '';
    fromRates.style.display = st.services.length > 0 ? 'none' : '';
  };
  const addSvc = h('button', { class: 'btn small', onclick: (e) => { e.preventDefault(); st.services.push({ name: '', price: null, unit: 'm2' }); drawSvcs(); svcBox.querySelector('.prof-svc:last-child input')?.focus(); } }, t("+ Dodaj usługę"));
  const fromRates = h('button', { class: 'btn small', onclick: (e) => {
    e.preventDefault();
    const unitOf = (u) => ({ 'm²': 'm2', mb: 'mb', 'szt.': 'szt', 'kpl.': 'kpl' }[u] || 'kpl');
    st.services = Object.values(store.settings.rates || {}).filter((r) => r.price > 0).slice(0, MAX_SERVICES)
      .map((r) => ({ name: t(r.name).slice(0, 60), price: Math.round(r.price), unit: unitOf(r.unit) }));
    drawSvcs(); toast(t("Wstawiono stawki robocizny – popraw nazwy i ceny tak, jak podajesz klientom."), 3500);
  } }, t("Wstaw z moich stawek"));

  body.append(
    h('p', { class: 'muted small' }, t("Te dane będą publiczne – zobaczy je każdy, kto otworzy link (także Google). Zlecenia i dane klientów nie trafiają na wizytówkę.")),
    field(t("Nazwa firmy"), nameInp),
    field(t("Adres lub miasto"), textInput(st.address, (v) => { st.address = v; }, t("np. Kraków i okolice"))),
    h('div', { class: 'row2' },
      field(t("Telefon"), textInput(st.phone, (v) => { st.phone = v; }, '', 'tel')),
      field(t("E-mail"), textInput(st.email, (v) => { st.email = v; }, '', 'email'))),
    logoBox,
    field(t("Adres wizytówki"), slugInp), urlInfo,
    field(t("O firmie"), h('textarea', { class: 'input', rows: 4, maxlength: MAX_ABOUT, placeholder: t("np. Od 12 lat układam panele, deski i jodełkę. Pracuję sam, sprzątam po sobie, daję 2 lata gwarancji."), oninput: (e) => { st.about = e.target.value; } }, st.about)),
    h('div', { class: 'row2' },
      field(t("Obszar działania"), textInput(st.area, (v) => { st.area = v; }, t("np. Łódź i 50 km wokół"))),
      field(t("Godziny pracy"), textInput(st.hours, (v) => { st.hours = v; }, t("np. pn–pt 7–17, sob. 8–13")))),
    h('div', { class: 'row-between' }, h('b', {}, t("Usługi i ceny")), svcCount),
    svcBox,
    h('div', { class: 'btn-row' }, addSvc, fromRates),
    h('p', { class: 'muted small' }, t("Na stronie pokażą się jako „od … {0}”. Wpisz ceny, jakie podajesz klientom. Cennik możesz pominąć.", curSym())),
    h('div', { class: 'row-between' }, h('b', {}, t("Zdjęcia realizacji")), count),
    grid, fileInp,
    h('p', { class: 'muted small' }, t("Wybieraj zdjęcia bez twarzy, numerów mieszkań i dokumentów klienta. Aplikacja zmniejsza zdjęcia i usuwa z nich dane o miejscu wykonania.")),
    toggle(t("Rozumiem, że wizytówka będzie publiczna"), st.agree, (v) => { st.agree = v; }),
  );
  drawLogo(); drawPhotos(); drawSvcs(); updUrl();

  let busy = false;
  const save = async () => {
    if (busy) return false;
    if (!st.agree) { toast(t("Zaznacz, że rozumiesz, że wizytówka będzie publiczna.")); return false; }
    if (!validSlug(st.slug)) { toast(t("Popraw adres wizytówki.")); return false; }
    if (st.name.trim().length < 2) { toast(t("Podaj nazwę firmy.")); return false; }
    if (!st.phone.trim() && !st.email.trim()) { toast(t("Podaj telefon albo e-mail – klient musi mieć jak się skontaktować.")); return false; }
    busy = true; toast(t("Wysyłam wizytówkę…"), 8000);
    try {
      const r = await api('/me/profile', { method: 'PUT', body: {
        slug: st.slug, name: st.name, address: st.address, phone: st.phone, email: st.email, lang: curLang(), currency: currency(),
        logo: st.logo === 'keep' ? { keep: true } : st.logo === 'new' && c.logo ? { data: c.logo } : null,
        photos: st.photos.map((ph) => (ph.keep ? { keep: ph.keep } : { data: ph.data })),
        about: st.about, area: st.area, hours: st.hours,
        services: st.services.filter((x) => (x.name || '').trim()).map((x) => ({ name: x.name.trim(), price: Number.isFinite(x.price) && x.price > 0 ? x.price : null, unit: x.unit || 'm2' })),
      } });
      toast(existing ? t("Wizytówka zaktualizowana") : t("Wizytówka opublikowana: {0}", r.profile.url), 4000);
      onSaved(r.profile);
      return true;
    } catch (e) { toast(e.message, 4500); return false; } finally { busy = false; }
  };
  const actions = [];
  if (existing) actions.push({ label: t("Usuń wizytówkę"), danger: true, onClick: async () => {
    if (!(await confirmDlg(t("Usunąć wizytówkę? Strona {0} i jej zdjęcia znikną z serwera.", existing.url), { ok: t("Usuń"), danger: true }))) return false;
    try { await api('/me/profile', { method: 'DELETE' }); toast(t("Wizytówka usunięta")); onSaved(null); return true; } catch (e) { toast(e.message); return false; }
  } });
  actions.push({ label: existing ? t("Zapisz zmiany") : t("Opublikuj"), primary: true, onClick: save });
  sheet(t("Wizytówka w internecie"), body, { actions });
}
