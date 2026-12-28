// Protokół odbioru robót z podpisami na ekranie telefonu.
import { store } from './store.js';
import { h, icon, sheet, toast, field, textInput, toggle, esc, confirmDlg, plural } from './ui.js';
import { projectQuote, lineName } from './materials.js';
import { DOC_CSS, companyBlock, clientBlock, madeWith } from './docs.js';
import { printHtml, vibrate } from './bridge.js';
import { listPhotos, docImage, PHOTO_TAGS } from './photos.js';
import { fmt } from './geom.js';
import { askReview } from './help.js';
import { t, T, LOC, curLang, withDoc } from './i18n.js';

const CHECKS = [
  ['scope', T("Prace wykonano zgodnie ze zleceniem / wyceną")],
  ['gap', T("Zachowano szczeliny dylatacyjne przy ścianach, rurach i progach")],
  ['skirt', T("Listwy przypodłogowe i progi zamontowane")],
  ['doors', T("Drzwi wyregulowane, zamki i klamki działają prawidłowo"), (p) => p.rooms.some((r) => r.openings.some((o) => o.type === 'door' && o.install))],
  ['care', T("Przekazano zasady pielęgnacji i informacje o gwarancji producenta")],
  ['spare', T("Przekazano pozostały materiał (zapas na naprawy)")],
  ['clean', T("Miejsce pracy uporządkowane, odpady wywiezione / zebrane")],
];

function monthsPl(n) {
  return plural(Math.max(1, Math.round(+n || 24)), 'miesiąc', 'miesiące', 'miesięcy');
}

export function protoNumber(p) {
  const d = new Date(p.protocol?.date || Date.now());
  return t("PO/{0}/{1}/{2}", d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), p.id.slice(0, 4).toUpperCase());
}

function ensureProtocol(p) {
  if (!p.protocol) {
    const today = new Date().toISOString().slice(0, 10);
    p.protocol = {
      date: today, place: p.client?.address || '', checks: Object.fromEntries(CHECKS.map(([k]) => [k, true])),
      result: 'ok', defects: '', fixBy: '', spare: '', clientNotes: '', clientName: p.client?.name || '',
      contractorName: store.settings.company.person || store.settings.company.name || '',
      sigClient: null, sigContractor: null, photoTags: ['po', 'usterka'], signedAt: null,
    };
  }
  return p.protocol;
}

/** Arkusz do podpisu palcem. Zwraca PNG (dataURL) lub null. */
export function signatureDlg(title, who) {
  return new Promise((res) => {
    const cv = h('canvas', { class: 'sig-canvas' });
    let strokes = [], cur = null, drawn = false;
    const g = () => cv.getContext('2d');
    const fit = () => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
      redraw();
    };
    const redraw = () => {
      const c = g(); const dpr = cv.width / (cv.getBoundingClientRect().width || 1);
      c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
      c.strokeStyle = '#c9c3b8'; c.lineWidth = 1 * dpr; c.setLineDash([6 * dpr, 6 * dpr]);
      c.beginPath(); c.moveTo(20 * dpr, cv.height - 40 * dpr); c.lineTo(cv.width - 20 * dpr, cv.height - 40 * dpr); c.stroke(); c.setLineDash([]);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.strokeStyle = '#10204a'; c.lineCap = 'round'; c.lineJoin = 'round';
      for (const s of strokes) {
        for (let i = 1; i < s.length; i++) {
          const a = s[i - 1], b = s[i];
          c.lineWidth = Math.max(1.4, 3.2 - Math.min(2, Math.hypot(b.x - a.x, b.y - a.y) / 12));
          c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke();
        }
        if (s.length === 1) { c.fillStyle = '#10204a'; c.beginPath(); c.arc(s[0].x, s[0].y, 1.6, 0, 7); c.fill(); }
      }
    };
    const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); cur = [pt(e)]; strokes.push(cur); drawn = true; redraw(); e.preventDefault(); });
    cv.addEventListener('pointermove', (e) => { if (!cur) return; const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e]; for (const x of evs) cur.push(pt(x)); redraw(); });
    const up = () => { cur = null; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    let result = null;
    const body = h('div', { class: 'sig-wrap' }, h('p', { class: 'muted small' }, t("{0} – podpisz palcem w ramce", who)), cv);
    sheet(title, body, {
      wide: true,
      onClose: () => res(result),
      actions: [
        { label: t("Wyczyść"), onClick: () => { strokes = []; drawn = false; redraw(); return false; } },
        { label: t("Anuluj") },
        {
          label: t("Zapisz podpis"), primary: true, onClick: () => {
            if (!drawn) { toast(t("Najpierw złóż podpis")); return false; }
            // przycięcie do obszaru podpisu
            const dpr = cv.width / cv.getBoundingClientRect().width;
            let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
            for (const s of strokes) for (const p of s) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
            const pad = 10;
            x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 += pad; y1 += pad;
            const out = document.createElement('canvas');
            out.width = Math.max(10, Math.round((x1 - x0) * dpr)); out.height = Math.max(10, Math.round((y1 - y0) * dpr));
            const oc = out.getContext('2d');
            oc.fillStyle = '#fff'; oc.fillRect(0, 0, out.width, out.height);
            oc.setTransform(dpr, 0, 0, dpr, -x0 * dpr, -y0 * dpr);
            oc.strokeStyle = '#10204a'; oc.lineCap = 'round'; oc.lineJoin = 'round';
            for (const s of strokes) for (let i = 1; i < s.length; i++) {
              const a = s[i - 1], b = s[i];
              oc.lineWidth = Math.max(1.4, 3.2 - Math.min(2, Math.hypot(b.x - a.x, b.y - a.y) / 12));
              oc.beginPath(); oc.moveTo(a.x, a.y); oc.lineTo(b.x, b.y); oc.stroke();
            }
            result = out.toDataURL('image/png');
            vibrate(25);
          },
        },
      ],
    });
    requestAnimationFrame(() => requestAnimationFrame(fit));
  });
}

/** Ekran protokołu odbioru. */
export function protocolScreen(app, project) {
  const pr = ensureProtocol(project);
  const save = () => store.touch(project);
  const q = projectQuote(project);
  const scopeRows = q.labor.filter((r) => r.qty > 0);
  const sigBox = (key, label, nameKey) => {
    const img = h('div', { class: 'sig-box' });
    const paint = () => {
      img.innerHTML = '';
      if (pr[key]) img.append(h('img', { src: pr[key], alt: 'podpis' }));
      else img.append(h('span', { class: 'muted sig-ph' }, icon('sign'), t("Dotknij, aby podpisać")));
    };
    paint();
    img.addEventListener('click', async () => {
      const s = await signatureDlg(t("Podpis – {0}", label), pr[nameKey] || label);
      if (s) { pr[key] = s; pr.signedAt = new Date().toISOString(); save(); paint(); }
    });
    return h('div', { class: 'sig-col' }, h('div', { class: 'label' }, label),
      textInput(pr[nameKey], (v) => { pr[nameKey] = v; save(); }, t("imię i nazwisko")), img,
      h('button', { class: 'btn small ghost', onclick: () => { pr[key] = null; save(); paint(); } }, t("Usuń podpis")));
  };
  const defectsWrap = h('div', { class: 'form' },
    field(t("Usterki / uwagi do usunięcia"), h('textarea', { rows: 3, value: pr.defects, placeholder: t("np. listwa przy oknie do docięcia, rysa na panelu w przedpokoju"), onchange: (e) => { pr.defects = e.target.value; save(); } })),
    field(t("Termin usunięcia"), textInput(pr.fixBy, (v) => { pr.fixBy = v; save(); }, '', 'date')));
  const showDef = () => { defectsWrap.style.display = pr.result === 'ok' ? 'none' : ''; };
  const resultSeg = h('div', { class: 'segmented' }, [['ok', t("Bez zastrzeżeń")], ['uwagi', t("Z uwagami")]].map(([v, l]) => {
    const b = h('button', { class: pr.result === v ? 'on' : '', onclick: () => { pr.result = v; save(); resultSeg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); showDef(); } }, l);
    return b;
  }));
  showDef();
  const photoInfo = h('span', { class: 'muted small' }, '');
  listPhotos(project.id).then((l) => {
    const n = l.filter((p) => (pr.photoTags || []).includes(p.tag)).length;
    photoInfo.textContent = l.length ? t("Do protokołu trafi zdjęć: {0} ({1})", Math.min(n, 8), (pr.photoTags || []).map((tv) => PHOTO_TAGS[tv]).join(', ')) : t("Brak zdjęć w zleceniu – możesz je dodać w zakładce Zlecenie.");
  }).catch(() => {});

  // drukarka albo PDF: systemowe okno drukowania (w Androidzie wybór drukarki lub „Zapisz jako PDF”)
  const print = async () => { toast(t("Przygotowuję wydruk…"), 1200); printHtml(await protocolHtml(project), t("Protokół {0}", protoNumber(project))); };
  const el = h('div', { class: 'screen' },
    h('header', { class: 'appbar' },
      h('button', { class: 'icon-btn', 'aria-label': t("Wstecz"), onclick: () => app.back() }, icon('back')),
      h('div', { class: 'title-wrap' }, h('div', { class: 'title' }, t("Protokół odbioru")), h('div', { class: 'subtitle' }, `${project.name} · ${protoNumber(project)}`)),
      h('button', { class: 'icon-btn', 'aria-label': t("Drukuj protokół"), title: t("Drukuj protokół"), onclick: print }, icon('print'))),
    h('main', { class: 'content' }, h('div', { class: 'scroll pad' },
      h('div', { class: 'card form' },
        h('div', { class: 'row2' },
          field(t("Data odbioru"), textInput(pr.date, (v) => { pr.date = v; save(); }, '', 'date')),
          field(t("Miejsce"), textInput(pr.place, (v) => { pr.place = v; save(); }, t("adres")))),
        h('div', { class: 'label' }, t("Zakres wykonanych prac")),
        scopeRows.length ? h('ul', { class: 'scope-list' }, scopeRows.map((r) => h('li', {}, `${lineName(r)} – ${fmt(r.qty, r.qty % 1 ? 2 : 0)} ${t(r.unit)}`)))
          : h('p', { class: 'muted small' }, t("Brak pozycji robocizny w wycenie."))),
      h('div', { class: 'card' }, h('div', { class: 'label' }, t("Stwierdzenia")),
        CHECKS.filter(([, , cond]) => !cond || cond(project)).map(([k, l]) => toggle(l, pr.checks[k] !== false, (v) => { pr.checks[k] = v; save(); }))),
      h('div', { class: 'card form' },
        h('div', { class: 'label' }, t("Wynik odbioru")), resultSeg, defectsWrap,
        field(t("Przekazany zapas materiału"), textInput(pr.spare, (v) => { pr.spare = v; save(); }, t("np. 1 op. paneli, 2 listwy"))),
        field(t("Uwagi zamawiającego"), h('textarea', { rows: 2, value: pr.clientNotes, onchange: (e) => { pr.clientNotes = e.target.value; save(); } })),
        toggle(t("Dołącz zdjęcia „Po montażu” i „Usterka”"), (pr.photoTags || []).length > 0, (v) => { pr.photoTags = v ? ['po', 'usterka'] : []; save(); }), photoInfo),
      h('div', { class: 'card' }, h('div', { class: 'sig-grid' },
        sigBox('sigContractor', t("Wykonawca"), 'contractorName'), sigBox('sigClient', t("Zamawiający"), 'clientName'))),
      h('div', { class: 'btn-row wrap' },
        h('button', { class: 'btn primary', onclick: print }, icon('print'), t(" Drukuj")),
        h('button', { class: 'btn', onclick: print }, icon('list'), t(" Zapisz PDF")),
        project.status !== 'zakonczone' ? h('button', {
          class: 'btn', onclick: async (e) => {
            if (!pr.sigClient) { if (!(await confirmDlg(t("Brak podpisu zamawiającego. Mimo to oznaczyć zlecenie jako zakończone?")))) return; }
            project.status = 'zakonczone'; save(); toast(t("Zlecenie oznaczone jako zakończone")); e.target.remove(); askReview();
          },
        }, t("✓ Oznacz zlecenie jako zakończone")) : null),
      h('p', { class: 'muted small' }, t("Drukuj i Zapisz PDF otwierają systemowe okno drukowania – wybierz drukarkę albo „Zapisz jako PDF”.")))));
  return { el };
}

export async function protocolHtml(project) {
  const pr = ensureProtocol(project);
  const s = store.settings;
  const q = projectQuote(project);
  let photos = [];
  try {
    const all = await listPhotos(project.id);
    const sel = all.filter((p) => (pr.photoTags || []).includes(p.tag)).slice(0, 8);
    photos = await Promise.all(sel.map(async (p) => ({ src: await docImage(p.blob), tag: p.tag, note: p.note, room: project.rooms.find((r) => r.id === p.room)?.name })));
  } catch (e) { photos = []; }
  const d = pr.date ? new Date(pr.date) : new Date();
  const checks = CHECKS.filter(([, , cond]) => !cond || cond(project));
  return withDoc(() => `<!DOCTYPE html><html lang="${curLang()}"><head><meta charset="utf-8"><title>${t("Protokół {0}", esc(protoNumber(project)))}</title><style>${DOC_CSS}
  .chk td:first-child{width:26px;font-size:14px} .sigimg{height:70px;display:block;margin:0 auto 4px;max-width:100%}
  .sigs{display:flex;justify-content:space-between;gap:30px;margin-top:26px}.sigs>div{flex:1;text-align:center}
  .sigs .line{border-top:1px solid #999;padding-top:4px;color:#666}
  .ph{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px}.ph figure{margin:0;page-break-inside:avoid}
  .ph img{width:100%;height:190px;object-fit:cover;border-radius:4px}.ph figcaption{font-size:10px;color:#555}
  .res{font-size:14px;font-weight:bold;padding:6px 10px;border-radius:6px;display:inline-block}
  .res.ok{background:#e6f4ea;color:#1e6b34}.res.uw{background:#fdf0e6;color:#b4531a}</style></head><body>
  <div class="top"><div><h1>${t("Protokół odbioru robót")}</h1><div class="muted">${t("Nr {0}", esc(protoNumber(project)))}<br>${t("Data: {0}", d.toLocaleDateString(LOC()))}${pr.place ? `<br>${t("Miejsce: {0}", esc(pr.place))}` : ''}</div></div>
  <div class="box"><div class="muted">${t("Wykonawca")}</div>${companyBlock(s)}</div></div>
  <div class="top" style="margin-top:12px"><div class="box"><div class="muted">${t("Zamawiający")}</div>${clientBlock(project)}</div>
  <div class="box"><div class="muted">${t("Zlecenie")}</div><b>${esc(project.name)}</b><br>${t("Pomieszczenia: {0}", esc(project.rooms.map((r) => r.name).join(', ') || '—'))}</div></div>
  <h2>${t("Zakres wykonanych prac")}</h2><table><tr><th>#</th><th>${t("Pozycja")}</th><th class="n">${t("Ilość")}</th></tr>
  ${q.labor.filter((r) => r.qty > 0).map((r, i) => `<tr><td>${i + 1}</td><td>${esc(lineName(r))}</td><td class="n">${fmt(r.qty, r.qty % 1 ? 2 : 0)} ${esc(t(r.unit))}</td></tr>`).join('')}</table>
  <h2>${t("Stwierdzenia")}</h2><table class="chk">${checks.map(([k, l]) => `<tr><td>${pr.checks[k] !== false ? '☑' : '☐'}</td><td>${esc(t(l))}</td></tr>`).join('')}</table>
  <h2>${t("Wynik odbioru")}</h2>
  <p><span class="res ${pr.result === 'ok' ? 'ok' : 'uw'}">${pr.result === 'ok' ? t("Roboty odebrano bez zastrzeżeń") : t("Roboty odebrano z uwagami")}</span></p>
  ${pr.result !== 'ok' && pr.defects ? `<p><b>${t("Usterki do usunięcia:")}</b><br>${esc(pr.defects).replace(/\n/g, '<br>')}${pr.fixBy ? `<br><b>${t("Termin usunięcia:")}</b> ${new Date(pr.fixBy).toLocaleDateString(LOC())}` : ''}</p>` : ''}
  ${pr.spare ? `<p><b>${t("Przekazany zapas materiału:")}</b> ${esc(pr.spare)}</p>` : ''}
  ${pr.clientNotes ? `<p><b>${t("Uwagi zamawiającego:")}</b><br>${esc(pr.clientNotes).replace(/\n/g, '<br>')}</p>` : ''}
  <p class="muted">${t("Gwarancja na materiał zgodnie z warunkami producenta. Gwarancja na wykonane prace: {0} od daty odbioru.", monthsPl(s.warrantyMonths || 24))}</p>
  <div class="sigs">
    <div>${pr.sigContractor ? `<img class="sigimg" src="${pr.sigContractor}">` : '<div style="height:74px"></div>'}<div class="line">${t("Wykonawca")}${pr.contractorName ? `: ${esc(pr.contractorName)}` : ''}</div></div>
    <div>${pr.sigClient ? `<img class="sigimg" src="${pr.sigClient}">` : '<div style="height:74px"></div>'}<div class="line">${t("Zamawiający")}${pr.clientName ? `: ${esc(pr.clientName)}` : ''}</div></div>
  </div>
  ${photos.length ? `<h2 style="page-break-before:auto">${t("Dokumentacja zdjęciowa")}</h2><div class="ph">${photos.map((p) => `<figure><img src="${p.src}"><figcaption>${esc(t(PHOTO_TAGS[p.tag] || ''))}${p.room ? ` · ${esc(p.room)}` : ''}${p.note ? ` – ${esc(p.note)}` : ''}</figcaption></figure>`).join('')}</div>` : ''}
  ${madeWith(s)}
  </body></html>`);
}
