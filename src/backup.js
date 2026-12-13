// Kopia zapasowa: plik z wszystkimi zleceniami (opcjonalnie ze zdjęciami) na Dysku Google użytkownika –
// na jego własnym koncie, nie na naszym serwerze. Przywracanie z pliku (Dysk widać w oknie wyboru pliku).
import { store } from './store.js';
import { h, icon, sheet, toast } from './ui.js';
import { saveToDrive, saveFile, pickFile } from './bridge.js';
import { allPhotos, putPhoto, blobToDataURL, dataURLToBlob } from './photos.js';
import { t, LOC } from './i18n.js';

const LAST = 'floorio-last-backup';
const SNOOZE = 'floorio-backup-snooze';
const DUE_DAYS = 14;
export const backupOpts = { photos: true };
const backupName = () => `floorsio-kopia-${new Date().toISOString().slice(0, 10)}.json`;

async function backupJSON() {
  if (!backupOpts.photos) return store.exportJSON();
  toast(t("Przygotowuję kopię ze zdjęciami…"), 1500);
  let photos = [];
  try {
    const ids = new Set(store.projects.map((p) => p.id));
    const list = (await allPhotos()).filter((p) => ids.has(p.project));
    photos = await Promise.all(list.map(async ({ blob, thumb, ...meta }) => ({ ...meta, blob: await blobToDataURL(blob), thumb: thumb ? await blobToDataURL(thumb) : null })));
  } catch (e) { photos = []; }
  return store.exportJSON({ photos });
}
async function importPhotos(text) {
  let data; try { data = JSON.parse(text); } catch (e) { return 0; }
  if (!Array.isArray(data.photos)) return 0;
  const pm = store.lastImportMap || {}, rm = store.lastRoomMap || {};
  let n = 0;
  for (const ph of data.photos) {
    const pid = pm[ph.project]; if (!pid) continue;
    try {
      await putPhoto({ ...ph, id: `${ph.id}${pid === ph.project ? '' : `_${pid.slice(0, 4)}`}`, project: pid, room: ph.room ? (rm[ph.room] || ph.room) : null, blob: dataURLToBlob(ph.blob), thumb: ph.thumb ? dataURLToBlob(ph.thumb) : null });
      n++;
    } catch (e) { /* pomiń uszkodzone */ }
  }
  return n;
}

export const lastBackup = () => localStorage.getItem(LAST);
const markDone = () => { localStorage.setItem(LAST, new Date().toISOString()); localStorage.removeItem(SNOOZE); };
/** „Ostatnia kopia: …” do wyświetlenia. */
export function lastBackupText() {
  const l = lastBackup();
  if (!l) return t("Nie zrobiono jeszcze kopii na tym urządzeniu.");
  const days = Math.floor((Date.now() - new Date(l)) / 864e5);
  return days < 1 ? t("Ostatnia kopia: dziś") : t("Ostatnia kopia: {0} ({1} dni temu)", new Date(l).toLocaleDateString(LOC(), { day: 'numeric', month: 'long' }), days);
}
/** Czy przypomnieć o kopii (są zlecenia, a kopii nie było od 2 tygodni). */
export function backupDue() {
  if (!store.projects.length) return false;
  if (Date.now() < (+localStorage.getItem(SNOOZE) || 0)) return false;
  const l = lastBackup();
  return !l || Date.now() - new Date(l) > DUE_DAYS * 864e5;
}
export const snoozeBackup = (days = 3) => localStorage.setItem(SNOOZE, String(Date.now() + days * 864e5));

/** Kopia na Dysk Google. */
export async function backupToDrive() {
  const res = await saveToDrive(backupName(), 'application/json', await backupJSON());
  if (!res) return false;
  markDone();
  if (res === 'chooser') toast(t("Nie widzę aplikacji Dysk Google – wybierz z listy „Dysk” albo inne bezpieczne miejsce."), 5000);
  if (res === 'downloaded') {
    sheet(t("Kopia zapisana w Pobranych"), h('div', {},
      h('p', {}, t("Otwórz Dysk Google i przeciągnij tam plik z kopią (albo użyj „Nowy → Prześlij plik”).")),
      h('a', { class: 'btn primary block', href: 'https://drive.google.com/drive/my-drive', target: '_blank', rel: 'noopener' }, icon('cloud'), h('span', {}, t("Otwórz Dysk Google")))), { actions: [{ label: t("Gotowe"), primary: true }] });
  }
  return true;
}
export async function backupToDownloads() {
  const r = await saveFile(backupName(), 'application/json', await backupJSON());
  if (r) markDone();
}
export async function restoreBackup() {
  const txt = await pickFile();
  if (!txt) return;
  try {
    const n = store.importJSON(txt, true);
    const ph = await importPhotos(txt);
    toast(t("Zaimportowano zleceń: {0}{1}", n, ph ? t(", zdjęć: {0}", ph) : ''));
  } catch (e) { toast(e.message || t("Błędny plik")); }
}
