// Zdjęcia w zleceniu: przechowywanie w IndexedDB (telefon), galeria, podgląd.
import { h, icon, sheet, toast, confirmDlg, selectInput, textInput, field } from './ui.js';
import { saveFile } from './bridge.js';
import { t, T, LOC } from './i18n.js';

export const PHOTO_TAGS = { przed: T("Przed"), trakcie: T("W trakcie"), po: T("Po montażu"), wilgotnosc: T("Pomiar wilgotności"), usterka: T("Usterka"), dokument: T("Dokument / paragon"), inne: T("Inne") };

const DB = 'monter-podlog-photos', ST = 'photos';
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const rq = indexedDB.open(DB, 1);
    rq.onupgradeneeded = () => { const s = rq.result.createObjectStore(ST, { keyPath: 'id' }); s.createIndex('project', 'project'); };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const tv = d.transaction(ST, mode);
    const st = tv.objectStore(ST);
    let out;
    Promise.resolve(fn(st)).then((v) => { out = v; });
    tv.oncomplete = () => res(out);
    tv.onerror = () => rej(tv.error);
  });
}
const reqP = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });

export async function listPhotos(projectId) {
  const d = await db();
  const tv = d.transaction(ST, 'readonly');
  const all = await reqP(tv.objectStore(ST).index('project').getAll(projectId));
  return all.sort((a, b) => (a.date < b.date ? 1 : -1));
}
export async function getPhoto(id) { const d = await db(); return reqP(d.transaction(ST, 'readonly').objectStore(ST).get(id)); }
export async function putPhoto(rec) { return tx('readwrite', (st) => reqP(st.put(rec))); }
export async function deletePhoto(id) { return tx('readwrite', (st) => reqP(st.delete(id))); }
export async function deleteProjectPhotos(projectId) {
  const list = await listPhotos(projectId);
  await tx('readwrite', (st) => Promise.all(list.map((p) => reqP(st.delete(p.id)))));
}
export async function allPhotos() { const d = await db(); return reqP(d.transaction(ST, 'readonly').objectStore(ST).getAll()); }

// ---- przetwarzanie obrazów
async function loadBitmap(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* zapasowo przez <img> */ }
  }
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { res(img); setTimeout(() => URL.revokeObjectURL(url), 1000); };
    img.onerror = rej;
    img.src = url;
  });
}
function scaled(bmp, max, q = 0.85) {
  const w0 = bmp.width, h0 = bmp.height;
  const k = Math.min(1, max / Math.max(w0, h0));
  const c = document.createElement('canvas');
  c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((b) => res({ blob: b, w: c.width, h: c.height }), 'image/jpeg', q));
}
export async function processImage(file) {
  const bmp = await loadBitmap(file);
  const big = await scaled(bmp, 1800, 0.84);
  const th = await scaled(bmp, 360, 0.75);
  if (bmp.close) bmp.close();
  return { blob: big.blob, thumb: th.blob, w: big.w, h: big.h };
}

/** Zmniejszone zdjęcie do dokumentu PDF (dataURL). */
export async function docImage(blob, max = 1000) {
  const bmp = await loadBitmap(blob);
  const s = await scaled(bmp, max, 0.8);
  if (bmp.close) bmp.close();
  return blobToDataURL(s.blob);
}

/** Okno wyboru: aparat lub galeria (Android pokaże oba). */
export function pickImages() {
  return new Promise((res) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
    inp.onchange = () => res([...(inp.files || [])]);
    inp.click();
  });
}

const urlCache = new Map();
export function blobURL(id, blob) {
  if (!blob) return '';
  const hit = urlCache.get(id);
  if (hit && hit.blob === blob) return hit.url;
  if (hit) URL.revokeObjectURL(hit.url);
  const url = URL.createObjectURL(blob);
  urlCache.set(id, { blob, url });
  return url;
}
export function blobToDataURL(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(blob); });
}
export function dataURLToBlob(du) {
  const [head, b64] = du.split(',');
  const mime = (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
  const bin = atob(b64); const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

/** Dodawanie zdjęć: wybór, opis, zapis. */
export async function addPhotosFlow(project, { room = null, tag = 'przed', onDone } = {}) {
  const files = await pickImages();
  if (!files.length) return;
  let meta = { tag, room: room || '', note: '' };
  const body = h('div', { class: 'form' },
    h('p', { class: 'muted small' }, t("Wybrano zdjęć: {0}", files.length)),
    field(t("Rodzaj"), selectInput(Object.entries(PHOTO_TAGS), meta.tag, (v) => { meta.tag = v; })),
    field(t("Pomieszczenie"), selectInput([['', t("— całe zlecenie —")], ...project.rooms.map((r) => [r.id, r.name])], meta.room, (v) => { meta.room = v; })),
    field(t("Opis (opcjonalnie)"), textInput('', (v) => { meta.note = v; }, t("np. wilgotność 1,6% CM, rysa przy oknie"))));
  sheet(t("Zapisz zdjęcia"), body, {
    actions: [{ label: t("Anuluj") }, {
      label: t("Zapisz"), primary: true, onClick: async () => {
        toast(t("Zapisywanie zdjęć…"), 1500);
        let n = 0;
        for (const f of files) {
          try {
            const img = await processImage(f);
            await putPhoto({ id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36), project: project.id, room: meta.room || null, tag: meta.tag, note: meta.note, date: new Date().toISOString(), ...img });
            n++;
          } catch (e) { console.warn(e); }
        }
        toast(n ? t("Zapisano zdjęć: {0}", n) : t("Nie udało się wczytać zdjęć"));
        onDone && onDone();
      },
    }],
  });
}

/** Galeria zdjęć zlecenia (element do wstawienia w kartę). */
export function photoGallery(project, { onChange } = {}) {
  const wrap = h('div', { class: 'gallery-wrap' });
  let filter = 'all';
  const chips = h('div', { class: 'chips-wrap' });
  const grid = h('div', { class: 'photo-grid' });
  const empty = h('p', { class: 'muted small' }, t("Brak zdjęć. Zrób zdjęcia przed montażem (stan podłoża, pomiar wilgotności) i po montażu – przydadzą się przy odbiorze i reklamacjach."));
  const addBtn = h('button', { class: 'btn primary', onclick: () => addPhotosFlow(project, { onDone: refresh }) }, icon('camera'), t(" Zrób / dodaj zdjęcie"));
  wrap.append(chips, grid, empty, h('div', { class: 'btn-row' }, addBtn));
  let list = [];
  async function refresh() {
    try { list = await listPhotos(project.id); } catch (e) { list = []; }
    chips.innerHTML = '';
    const counts = {};
    for (const p of list) counts[p.tag] = (counts[p.tag] || 0) + 1;
    const opts = [['all', t("Wszystkie ({0})", list.length)], ...Object.entries(PHOTO_TAGS).filter(([k]) => counts[k]).map(([k, l]) => [k, `${l} (${counts[k]})`])];
    if (list.length) for (const [k, l] of opts) chips.append(h('button', { class: `chip ${k === filter ? 'on' : ''}`, onclick: () => { filter = k; refresh(); } }, l));
    grid.innerHTML = '';
    const shown = list.filter((p) => filter === 'all' || p.tag === filter);
    for (const p of shown) {
      const rn = project.rooms.find((r) => r.id === p.room)?.name;
      grid.append(h('button', { class: 'photo', onclick: () => viewer(p) },
        h('img', { src: blobURL(`t${p.id}`, p.thumb || p.blob), alt: PHOTO_TAGS[p.tag] || '', loading: 'lazy' }),
        h('span', { class: `ptag t-${p.tag}` }, PHOTO_TAGS[p.tag] || p.tag),
        rn ? h('span', { class: 'proom' }, rn) : null));
    }
    empty.style.display = list.length ? 'none' : '';
    onChange && onChange(list);
  }
  function viewer(p) {
    const img = h('img', { class: 'photo-big', src: blobURL(`b${p.id}`, p.blob) });
    const body = h('div', { class: 'form' }, img,
      h('div', { class: 'muted small' }, new Date(p.date).toLocaleString(LOC())),
      h('div', { class: 'row2' },
        field(t("Rodzaj"), selectInput(Object.entries(PHOTO_TAGS), p.tag, async (v) => { p.tag = v; await putPhoto(p); refresh(); })),
        field(t("Pomieszczenie"), selectInput([['', t("— całe zlecenie —")], ...project.rooms.map((r) => [r.id, r.name])], p.room || '', async (v) => { p.room = v || null; await putPhoto(p); refresh(); }))),
      field(t("Opis"), textInput(p.note, async (v) => { p.note = v; await putPhoto(p); }, t("opis zdjęcia"))));
    const s = sheet(t("Zdjęcie"), body, {
      wide: true,
      actions: [
        { label: t("Usuń"), danger: true, onClick: async () => { if (!(await confirmDlg(t("Usunąć zdjęcie?"), { ok: t("Usuń"), danger: true }))) return false; await deletePhoto(p.id); refresh(); } },
        { label: t("Udostępnij"), onClick: () => { saveFile(`zdjecie-${p.date.slice(0, 10)}.jpg`, 'image/jpeg', p.blob, { share: true }); return false; } },
        { label: t("Zamknij"), primary: true },
      ],
    });
    return s;
  }
  refresh();
  return { el: wrap, refresh };
}
