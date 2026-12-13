// Zgłoszenie uwagi / błędu (trafia do skrzynki contact@floorsio.pl), dzwonek nowości dla administratora
// i podpowiedź „zainstaluj ze strony” dla wersji w przeglądarce (bez pliku APK).
import { h, icon, sheet, toast } from './ui.js';
import { api, currentUser, IS_APK, SITE } from './account.js';
import { openExternal } from './bridge.js';
import { t, APP_VERSION } from './i18n.js';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Okno „Zgłoś uwagę”. where = 'app'; page = gdzie użytkownik był (bez danych klientów). */
export function feedbackSheet(page = '') {
  const text = h('textarea', { class: 'input', rows: 6, maxlength: 4000, placeholder: t("Np. „Na ekranie wyceny nie da się…”") });
  const u = currentUser();
  const mail = h('input', { class: 'input', type: 'email', autocomplete: 'email', maxlength: 200, value: u?.email || (EMAIL_RE.test(u?.login || '') ? u.login : '') });
  const err = h('p', { class: 'small', style: 'color:var(--bad);margin:0', role: 'alert' });
  const s = sheet(t("Zgłoś uwagę"), h('div', { class: 'form' },
    h('p', { class: 'muted small', style: 'margin:0' }, t("Coś nie działa albo przydałoby się coś nowego? Napisz – przeczytamy każde zgłoszenie.")),
    h('label', { class: 'field' }, h('span', {}, t("Co poprawić albo co nie działa?")), text),
    h('label', { class: 'field' }, h('span', {}, t("E-mail do odpowiedzi (nieobowiązkowo)")), mail),
    h('p', { class: 'muted small', style: 'margin:0' }, t("Nie dołączamy danych Twoich klientów ani zleceń – tylko to, co tu wpiszesz, wersję aplikacji i rodzaj telefonu.")),
    err), {
    actions: [
      { label: t("Anuluj") },
      { label: t("Wyślij"), primary: true, onClick: async () => {
        err.textContent = '';
        const v = text.value.trim(), m = mail.value.trim();
        if (v.length < 3) { err.textContent = t("Napisz, co chcesz zgłosić."); text.focus(); return false; }
        if (m && !EMAIL_RE.test(m)) { err.textContent = t("Niepoprawny adres e-mail."); mail.focus(); return false; }
        try {
          await api('/feedback', { method: 'POST', body: { text: v, email: m, where: 'app', page, ver: `${APP_VERSION}${IS_APK ? ' apk' : ' www'}` } });
          toast(t("Dziękujemy! Zgłoszenie wysłane."));
          return true;
        } catch (e) { err.textContent = e.offline ? t("Brak internetu – zgłoszenie nie zostało wysłane. Spróbuj, gdy wróci zasięg.") : e.message; return false; }
      } },
    ],
  });
  setTimeout(() => text.focus(), 250);
  return s;
}

/** Mały dymek w rogu ekranu startowego – otwiera zgłoszenie. */
export function feedbackFab() {
  return h('button', { class: 'fb-fab', type: 'button', 'aria-label': t("Zgłoś uwagę lub błąd"), title: t("Zgłoś uwagę lub błąd"), onclick: () => feedbackSheet('start') }, icon('chat'));
}

// ---------- dzwonek dla administratora ----------
let notify = null, notifyAt = 0, notifyP = null;
const bells = new Set();
async function loadNotify(force = false) {
  if (!force && Date.now() - notifyAt < 60e3) return notify;
  if (notifyP) return notifyP;
  notifyP = api('/admin/notify').then((n) => { notify = n; notifyAt = Date.now(); return n; }, () => notify).finally(() => { notifyP = null; });
  return notifyP;
}
const openPanel = (hash) => { const url = `${SITE}/admin/#/${hash}`; if (IS_APK) openExternal(url); else window.open(url, '_blank', 'noopener'); };
function drawBell(b) {
  const n = notify || {};
  const total = (n.feedback || 0) + (n.mail || 0);
  b.querySelector('.bell-n').textContent = total > 99 ? '99+' : String(total);
  b.classList.toggle('has', total > 0);
  b.setAttribute('aria-label', total ? t("Powiadomienia administratora: {0} nowych", total) : t("Powiadomienia administratora: nic nowego"));
}
function bellMenu() {
  const n = notify || {};
  const row = (ic, label, count, hash, hint) => h('button', { class: 'btn block bell-row', onclick: () => { s.close(); openPanel(hash); } },
    icon(ic), h('span', { class: 'bell-l' }, h('b', {}, label), hint ? h('small', { class: 'muted' }, hint) : null), count ? h('span', { class: 'bell-c' }, count) : h('span', { class: 'muted small' }, t("nic nowego")));
  const s = sheet(t("Nowości"), h('div', { class: 'form' },
    row('chat', t("Zgłoszenia od użytkowników"), n.feedback, 'zgloszenia'),
    row('mail', t("Poczta contact@floorsio.pl"), n.mail, 'skrzynka', n.mailbox === false ? t("Skrzynka nie jest jeszcze połączona w panelu") : null),
    h('p', { class: 'muted small', style: 'margin:0' }, t("Otwiera panel administratora w przeglądarce."))));
}
/** Dzwonek do paska ekranu startowego. Dla zwykłych kont nic (null). */
export function adminBell() {
  if (currentUser()?.role !== 'admin') return null;
  const b = h('button', { class: 'icon-btn admin-bell', type: 'button', title: t("Nowości dla administratora"), onclick: async () => { await loadNotify(true); bells.forEach(drawBell); bellMenu(); } },
    icon('bell'), h('span', { class: 'bell-n', 'aria-hidden': 'true' }));
  bells.add(b);
  drawBell(b);
  refreshBell();
  return b;
}
export async function refreshBell(force = false) {
  for (const b of bells) if (!b.isConnected && notifyAt) bells.delete(b);
  if (!bells.size || currentUser()?.role !== 'admin' || !navigator.onLine) return;
  await loadNotify(force);
  bells.forEach(drawBell);
}
setInterval(() => { if (document.visibilityState === 'visible') refreshBell(true); }, 5 * 60e3);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshBell(); });

// ---------- instalacja ze strony (Chrome / Safari), bez pliku APK ----------
let deferred = null;
const standalone = () => { try { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; } catch { return false; } };
if (!IS_APK) {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; document.dispatchEvent(new Event('floorsio-installable')); });
  window.addEventListener('appinstalled', () => { deferred = null; toast(t("Floorsio jest już na ekranie telefonu.")); });
}
/** Po wejściu z przycisku „zainstaluj ze strony” (/app/?instaluj=1) – pokazuje, jak dodać aplikację do ekranu. */
export function maybeInstallHint() {
  if (IS_APK) return;
  const q = new URLSearchParams(location.search);
  if (!q.has('instaluj')) return;
  q.delete('instaluj');
  history.replaceState(null, '', location.pathname + (q.size ? `?${q}` : '') + location.hash);
  if (standalone()) return;
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const btn = h('button', { class: 'btn primary block', style: deferred ? '' : 'display:none', onclick: async () => {
    const e = deferred; if (!e) return;
    deferred = null; s.close();
    try { await e.prompt(); } catch { /* przeglądarka nie pozwoliła */ }
  } }, icon('download'), ' ', t("Zainstaluj"));
  const onReady = () => { btn.style.display = ''; };
  document.addEventListener('floorsio-installable', onReady);
  const steps = ios
    ? [t("Dotknij Udostępnij (kwadrat ze strzałką) na dole Safari."), t("Wybierz „Do ekranu początkowego” i potwierdź.")]
    : [t("Dotknij menu ⋮ w prawym górnym rogu Chrome."), t("Wybierz „Zainstaluj aplikację” albo „Dodaj do ekranu głównego”.")];
  const s = sheet(t("Zainstaluj Floorsio na telefonie"), h('div', { class: 'form' },
    h('p', { class: 'muted', style: 'margin:0' }, t("Bez pliku APK: ikona pojawi się na ekranie telefonu jak zwykła aplikacja, a aktualizacje przyjdą same.")),
    btn,
    h('p', { class: 'small', style: 'margin:0' }, h('b', {}, deferred ? t("Albo ręcznie:") : t("Jak to zrobić:"))),
    h('ol', { class: 'small', style: 'margin:0;padding-left:20px' }, steps.map((x) => h('li', {}, x)))), {
    onClose: () => document.removeEventListener('floorsio-installable', onReady),
  });
}
