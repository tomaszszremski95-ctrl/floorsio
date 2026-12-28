// Most do Androida (WebView) z zamiennikami dla przeglądarki.
import { toast } from './ui.js';
import { t, T, curLang } from './i18n.js';

const A = () => window.AndroidBridge;
export const isAndroid = () => !!A();

export async function shareText(title, text) {
  if (A()) { A().shareText(title, text); return; }
  if (navigator.share) { try { await navigator.share({ title, text }); return; } catch (e) { /* anulowano */ } }
  try { await navigator.clipboard.writeText(text); toast(t("Skopiowano do schowka")); } catch (e) { toast(t("Nie udało się udostępnić")); }
}

function b64FromBlob(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1]);
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}

export async function saveFile(name, mime, data, { share = false } = {}) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  if (A()) {
    const b64 = await b64FromBlob(blob);
    const res = share ? A().shareFile(name, mime, b64) : A().saveFile(name, mime, b64);
    if (!share) toast(res ? t("Zapisano: {0}", res) : t("Nie udało się zapisać pliku"));
    return res;
  }
  if (share && navigator.canShare) {
    const file = new File([blob], name, { type: mime });
    if (navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: name }); return true; } catch (e) { /* anulowano */ } }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

/**
 * Plik na Dysk Google użytkownika. Android: okno „Prześlij na Dysk” (bez Dysku – lista „Udostępnij”).
 * Telefon w przeglądarce: systemowe „Udostępnij” (wybierasz Dysk). Komputer: plik do Pobranych.
 * Wynik: 'drive' | 'chooser' | 'shared' | 'downloaded' | '' (anulowano / błąd).
 */
export async function saveToDrive(name, mime, data) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  if (A()) {
    const b64 = await b64FromBlob(blob);
    if (A().saveToDrive) return A().saveToDrive(name, mime, b64) || '';
    return A().shareFile(name, mime, b64) ? 'chooser' : ''; // starsza wersja APK
  }
  const file = new File([blob], name, { type: mime });
  if (navigator.canShare && matchMedia('(pointer: coarse)').matches && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return 'shared'; } catch (e) { if (e.name === 'AbortError') return ''; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return 'downloaded';
}

export function canvasToBlob(canvas, type = 'image/png', q = 0.92) {
  return new Promise((res) => canvas.toBlob(res, type, q));
}

/** Stopka „Przygotowano w Floorsio” – na każdym dokumencie PDF, bez wyłącznika (styl w linii: działa też w dokumentach bez DOC_CSS). */
export function madeLine() {
  const path = { uk: 'uk/', en: 'en/', de: 'en/' }[curLang()] || '';
  const st = 'margin-top:28px;padding-top:6px;border-top:1px solid #eee;color:#999;font-size:9px;text-align:center';
  return `<div class="made" style="${st}">${t("Przygotowano w Floorsio – darmowej aplikacji dla montażystów podłóg i drzwi")} · <a href="https://floorsio.pl/${path}?ref=pdf" style="color:#999;text-decoration:none">floorsio.pl</a></div>`;
}
const withMade = (html) => (/class="made"/.test(html) ? html : /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${madeLine()}</body>`) : html + madeLine());

/** Drukowanie / zapis PDF przez systemowe okno drukowania. Każdy dokument dostaje stopkę Floorsio. */
export function printHtml(html, jobName = t("Dokument")) {
  html = withMade(html);
  if (A() && A().printHtml) { A().printHtml(html, jobName); return; }
  const ifr = document.createElement('iframe');
  Object.assign(ifr.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' });
  document.body.append(ifr);
  ifr.contentDocument.open(); ifr.contentDocument.write(html); ifr.contentDocument.close();
  setTimeout(() => { ifr.contentWindow.focus(); ifr.contentWindow.print(); setTimeout(() => ifr.remove(), 2000); }, 400);
}

export function pickFile(accept = '.json,application/json') {
  return new Promise((res) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept;
    inp.onchange = () => {
      const f = inp.files[0]; if (!f) return res(null);
      const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsText(f);
    };
    inp.click();
  });
}

/** Otwiera link systemowy (tel:, sms:, geo:, mailto:). */
export function openExternal(url) {
  const a = document.createElement('a');
  a.href = url; a.target = '_blank'; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
}

/** Wydarzenie w kalendarzu telefonu (Android) albo plik .ics (przeglądarka). */
export function addCalendarEvent({ title, location = '', desc = '', begin, end, allDay = false }) {
  if (A() && A().addCalendarEvent) { A().addCalendarEvent(title, location, desc, begin.getTime(), end.getTime(), !!allDay); return; }
  const p2 = (n) => String(n).padStart(2, '0');
  const dt = (d) => allDay ? `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}`
    : `${d.getUTCFullYear()}${p2(d.getUTCMonth() + 1)}${p2(d.getUTCDate())}T${p2(d.getUTCHours())}${p2(d.getUTCMinutes())}00Z`;
  const escI = (s) => String(s).replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Floorsio//PL', 'BEGIN:VEVENT',
    `UID:${Date.now()}@monter-podlog`, `DTSTAMP:${dt(new Date())}`,
    allDay ? `DTSTART;VALUE=DATE:${dt(begin)}` : `DTSTART:${dt(begin)}`, allDay ? `DTEND;VALUE=DATE:${dt(end)}` : `DTEND:${dt(end)}`,
    `SUMMARY:${escI(title)}`, `LOCATION:${escI(location)}`, `DESCRIPTION:${escI(desc)}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  saveFile('termin.ics', 'text/calendar', ics);
}

export function vibrate(ms = 12) { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* brak */ } }

/** Krótkie „kliknięcie” pod palcem: w APK systemowa haptyka (szanuje ustawienia telefonu), w przeglądarce krótka wibracja. */
let lastHaptic = 0;
export function haptic(kind = 'tap') {
  const now = Date.now(); if (now - lastHaptic < 40) return; lastHaptic = now;
  try { if (A() && A().haptic) { A().haptic(kind); return; } } catch (e) { /* starsza wersja APK */ }
  if (A()) return; // stara wersja APK – bez wibracji
  try { navigator.vibrate && matchMedia('(pointer: coarse)').matches && navigator.vibrate(kind === 'heavy' ? 18 : 8); } catch (e) { /* brak */ }
}
