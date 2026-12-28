// Pomoc: przewodnik po aplikacji (dymki krok po kroku), „Poleć aplikację”, ocena w Sklepie Play.
import { h, icon, icLabel } from './ui.js';
import { IS_APK, SITE, appStore } from './account.js';
import { shareText, openExternal } from './bridge.js';
import { feedbackSheet } from './feedback.js';
import { t, uiLang } from './i18n.js';

const TOUR_KEY = 'floorsio-tour'; // przewodnik już pokazany (albo pominięty) na tym urządzeniu
const REVIEW_KEY = 'floorsio-review'; // kiedy ostatnio poprosiliśmy sklep o okno oceny
const REVIEW_EVERY = 120 * 864e5;
const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch { /* brak pamięci */ } };

// ---------- przewodnik ----------
let cur = null;
/** Zamyka przewodnik (przycisk „wstecz”). false = nie był otwarty. */
export function closeTour() { if (!cur) return false; cur.end(); return true; }

/**
 * Kroki: { target: () => element | null, title, text, before?: () => void }. Brak elementu = dymek na środku.
 * action: { label, run } – dodatkowy przycisk na ostatnim kroku.
 */
export function tour(steps, { action = null } = {}) {
  closeTour();
  let i = 0, timer = 0;
  const hole = h('div', { class: 'tour-hole' });
  const tip = h('div', { class: 'tour-tip', role: 'dialog', 'aria-modal': 'true', tabindex: '-1' });
  const el = h('div', { class: 'tour' }, hole, tip);
  const focusBack = document.activeElement;
  const end = () => {
    clearTimeout(timer); window.removeEventListener('resize', place); el.remove(); cur = null;
    try { focusBack?.focus?.({ preventScroll: true }); } catch { /* element zniknął */ }
  };
  function place() {
    const s = steps[i];
    const r = s.target?.()?.getBoundingClientRect();
    const seen = r && r.width > 0 && r.height > 0;
    el.classList.toggle('no-target', !seen);
    const W = innerWidth, H = innerHeight, m = 12;
    const w = tip.offsetWidth, th = tip.offsetHeight;
    if (!seen) { tip.style.left = `${(W - w) / 2}px`; tip.style.top = `${Math.max(m, (H - th) / 2)}px`; return; }
    const pad = 6;
    Object.assign(hole.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    const below = r.bottom + pad + m;
    const y = below + th <= H - m ? below : r.top - pad - m - th;
    tip.style.top = `${Math.min(Math.max(m, y), Math.max(m, H - th - m))}px`;
    tip.style.left = `${Math.min(Math.max(m, r.left + r.width / 2 - w / 2), W - w - m)}px`;
  }
  function draw() {
    const s = steps[i], last = i === steps.length - 1;
    s.before?.();
    tip.setAttribute('aria-label', s.title);
    tip.replaceChildren(
      h('small', { class: 'muted' }, t("Krok {0} z {1}", i + 1, steps.length)),
      h('b', {}, s.title), h('p', {}, s.text),
      h('div', { class: 'tour-acts' },
        last ? null : h('button', { class: 'btn small', onclick: end }, t("Pomiń")),
        i ? h('button', { class: 'btn small', onclick: () => { i--; draw(); } }, t("Wstecz")) : null,
        last && action ? h('button', { class: 'btn small', onclick: end }, t("Zamknij")) : null,
        h('button', { class: 'btn small primary', onclick: () => { if (!last) { i++; draw(); return; } end(); action?.run(); } }, last ? (action ? action.label : t("Gotowe")) : t("Dalej"))));
    s.target?.()?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    place();
    clearTimeout(timer); timer = setTimeout(place, 350); // po animacji ekranu
    tip.focus({ preventScroll: true });
  }
  document.body.append(el);
  cur = { end };
  window.addEventListener('resize', place);
  draw();
}

const q = (sel) => () => document.querySelector(sel);
/** Przewodnik po ekranie startowym; na końcu proponuje przykładowe mieszkanie. */
export function homeTour(openDemo) {
  set(TOUR_KEY, '1');
  tour([
    { title: t("Witaj w Floorsio"), text: t("Pokażemy w minutę, co gdzie jest. Możesz pominąć – przewodnik czeka w Ustawieniach.") },
    { target: q('.home .fab'), title: t("Nowe zlecenie"), text: t("Tu zaczynasz: nazwa zlecenia, wymiary pokoju, podłoga, materiały i wycena.") },
    { target: q('.home [data-tour=tools]'), title: t("Narzędzia"), text: t("Szybkie kalkulatory i lista kontrolna na budowę, bez zakładania zlecenia.") },
    { target: q('.home [data-tour=settings]'), title: t("Ustawienia"), text: t("Logo i dane firmy na wycenach, Twoje stawki, waluta i język.") },
    { target: q('.home .fb-fab'), title: t("Masz uwagę?"), text: t("Napisz tu, co poprawić albo czego brakuje – czytamy każde zgłoszenie.") },
    { title: t("Zobacz na przykładzie"), text: t("Otworzymy gotowe mieszkanie i przejdziemy przez wszystkie zakładki zlecenia.") },
  ], { action: { label: t("Otwórz przykład"), run: openDemo } });
}
/** Pierwsze uruchomienie: tylko gdy nie ma jeszcze zleceń i nic nie zasłania ekranu. */
export function maybeHomeTour(isFree, openDemo) {
  if (get(TOUR_KEY)) return;
  setTimeout(() => { if (!get(TOUR_KEY) && isFree() && !document.querySelector('.sheet-backdrop')) homeTour(openDemo); }, 900);
}
/** Przewodnik po zakładkach zlecenia. setTab przełącza zakładkę, tabBtn zwraca jej przycisk. */
export function projectTour(setTab, tabBtn) {
  const step = (k, title, text) => ({ before: () => setTab(k), target: () => tabBtn(k), title, text });
  tour([
    step('plan', t("Plan"), t("Stuknij wymiar na planie i wpisz długość ściany. Dodaj drzwi, okna i wnęki.")),
    step('floor', t("Podłoga"), t("Wybierz panel, kolor i wzór. Aplikacja podpowie najlepsze ułożenie i pokaże plan cięć.")),
    step('3d', '3D', t("Pokaż klientowi podłogę w jego pokoju, zanim ją położysz.")),
    step('mat', t("Materiały"), t("Ile paczek, podkładu i listew kupić – z gotową listą zakupów.")),
    step('quote', t("Wycena"), t("Wpisz ceny i wyślij klientowi wycenę w PDF.")),
    step('job', t("Zlecenie"), t("Klient, terminy, zdjęcia, umowa i protokół odbioru z podpisem.")),
  ]);
}

// ---------- poleć i oceń ----------
const isPlay = () => IS_APK && appStore() === 'play';
export function shareApp() {
  const path = { uk: 'uk/', en: 'en/', de: 'en/' }[uiLang()] || '';
  return shareText(t("Floorsio – aplikacja dla montażystów podłóg i drzwi"),
    t("Używam Floorsio do pomiarów, układania paneli i wycen podłóg i drzwi. Darmowa aplikacja: {0}", `https://floorsio.pl/${path}?ref=polecam`));
}
export function rateApp() {
  if (typeof window.AndroidBridge?.openStorePage === 'function') window.AndroidBridge.openStorePage();
  else openExternal('https://play.google.com/store/apps/details?id=pl.floorsio.app');
}
/** Po zakończeniu zlecenia: okno oceny Google Play. Czy się pokaże, decyduje sklep; my prosimy najwyżej raz na 120 dni. */
export function askReview() {
  if (!isPlay() || typeof window.AndroidBridge?.askReview !== 'function') return;
  if (Date.now() - (+get(REVIEW_KEY) || 0) < REVIEW_EVERY) return;
  set(REVIEW_KEY, String(Date.now()));
  setTimeout(() => window.AndroidBridge.askReview(), 1500);
}

/** Karta „Pomoc i opinie” w Ustawieniach. */
export function helpCard(startTour) {
  const guide = `${SITE}/poradnik.html${{ uk: '?lang=uk', en: '?lang=en', de: '?lang=en' }[uiLang()] || ''}`;
  return h('div', { class: 'card', id: 'help' }, h('h3', {}, t("Pomoc i opinie")),
    h('div', { class: 'help-list' },
      h('button', { class: 'btn block', onclick: startTour }, ...icLabel('magic', t("Pokaż przewodnik"))),
      h('button', { class: 'btn block', onclick: () => openExternal(guide) }, ...icLabel('list', t("Poradnik ze zdjęciami"))),
      h('button', { class: 'btn block', onclick: () => feedbackSheet('ustawienia') }, ...icLabel('chat', t("Zgłoś uwagę"))),
      h('button', { class: 'btn block', onclick: () => shareApp() }, ...icLabel('share', t("Poleć aplikację"))),
      isPlay() ? h('button', { class: 'btn block', onclick: () => rateApp() }, ...icLabel('star', t("Oceń w Sklepie Play"))) : null));
}
