// Plan cięć rząd po rzędzie – tryb montażu na budowie.
import { store } from './store.js';
import { h, icon, toast, sheet } from './ui.js';
import { fmt, bbox, pointInPolygon } from './geom.js';
import { roomLayout } from './materials.js';
import { renderFloorCanvas } from './textures.js';
import { decorById } from './catalog.js';
import { shareText, printHtml, vibrate } from './bridge.js';
import { planColors } from './theme.js';
import { t, T, curLang } from './i18n.js';

const f1 = (x) => fmt(x, 1);
const KIND = { start: T("Początek rzędu"), end: T("Koniec rzędu"), single: T("Cały odcinek jednym kawałkiem"), full: T("Całe panele") };

/** Opis źródła kawałka dla montera. */
export function itemSource(it) {
  if (it.kind === 'full') return t("{0} × cały panel {1} cm", it.n, f1(it.len));
  if (it.src === 'full') return t("cały panel – bez cięcia");
  if (it.src === 'reuse') {
    const w = it.waste || 0;
    return t("weź odpad #{0} ({1} cm z rz. {2}){3}", it.from.id, f1(it.from.len), it.from.row, w > 0.5 ? t(" · zostaje {0} cm odpadu", f1(w)) : t(" · pasuje bez cięcia"));
  }
  if (it.rest) return t("utnij z nowego panela · odłóż resztę #{0} ({1} cm)", it.rest.id, f1(it.rest.len));
  return t("utnij z nowego panela · reszta {0} cm – odpad", f1(it.waste || 0));
}

/** Otwory na rury w kawałku – wymiary do trasowania na panelu. */
export function holeText(hl) {
  return t("otwór Ø{0} mm (rura Ø{1}): {2} cm od końca bliżej S, {3} cm od krawędzi od strony ściany startowej", hl.drill, hl.dia, f1(hl.du), f1(hl.dv));
}

/** Odpady odłożone przed rozpoczęciem rzędu nr `num` (jeszcze niewykorzystane). */
export function offcutsBefore(cutRows, num) {
  const have = new Map();
  for (const r of cutRows) {
    if (r.num >= num) break;
    for (const s of r.segs) for (const it of s.items) {
      if (it.from) have.delete(it.from.id);
      if (it.rest) have.set(it.rest.id, it.rest);
    }
  }
  return [...have.values()].sort((a, b) => b.len - a.len);
}

export function cutListText(project, room) {
  const { layout, product } = roomLayout(room);
  if (!layout || !layout.cutRows) return '';
  const lines = [t("PLAN CIĘĆ – {0}", room.name), `${t(product.brand)} ${t(product.series)} · ${t(decorById(room.floor.decorId).name)}`,
    t("Panel {0} × {1} cm · dylatacja {2} mm · start od ściany Ś{3}, {4} narożnik", f1(layout.L), f1(layout.W), room.floor.gap, room.floor.startWall + 1, room.floor.startCorner === 'L' ? t("lewy") : t("prawy")),
    t("Długości kawałków już z odjętą dylatacją. Odpady numeruj ołówkiem (#)."), ''];
  for (const r of layout.cutRows) {
    lines.push(t("Rząd {0}{1}", r.num, r.rip ? t(" – przytnij wzdłuż na {0} cm", f1(r.width)) : ''));
    r.segs.forEach((s, i) => {
      if (r.segs.length > 1) lines.push(t("  odcinek {0} ({1} cm):", i + 1, f1(s.len)));
      for (const it of s.items) {
        lines.push(`  • ${it.kind === 'full' ? itemSource(it) : t("{0}: {1} cm – {2}", KIND[it.kind], f1(it.len), itemSource(it))}${it.notch ? t(" ✂ wycięcie") : ''}`);
        for (const hl of it.holes || []) lines.push(`      ⊙ ${holeText(hl)}`);
      }
    });
  }
  return lines.join('\n');
}

export function cutListHtml(room) {
  const { layout } = roomLayout(room);
  if (!layout || !layout.cutRows) return '';
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const rows = layout.cutRows.map((r) => {
    const parts = r.segs.map((s) => s.items.map((it) => it.kind === 'full' ? t("{0}× cały", it.n) : `<b>${f1(it.len)}</b> <small>${esc(it.src === 'reuse' ? `#${it.from.id}` : it.rest ? `→#${it.rest.id}` : it.src === 'full' ? t("cały") : t("nowy"))}</small>${it.notch ? ' ✂' : ''}`
      + (it.holes || []).map((hl) => ` <small>⊙Ø${hl.drill}: ${f1(hl.du)}/${f1(hl.dv)}</small>`).join('')).join(' + ')).join(' | ');
    return `<tr><td>${r.num}</td><td>${r.rip ? `<b>${f1(r.width)}</b>` : t("pełny")}</td><td>${parts}</td></tr>`;
  }).join('');
  return `<table class="cuts"><thead><tr><th>${t("Rząd")}</th><th>${t("Szer. [cm]")}</th><th>${t("Kawałki od narożnika startowego [cm] (#odpad, →#odłóż)")}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** Ekran trybu montażu. */
export function cutPlanScreen(app, project, room) {
  const { layout, product } = roomLayout(room);
  const rows = layout?.cutRows || [];
  const prog = room.install || (room.install = { done: [], current: 1 });
  prog.done = prog.done || [];
  let cur = Math.min(Math.max(1, prog.current || 1), Math.max(1, rows.length));

  const canvas = h('canvas', { class: 'cut-canvas' });
  const planWrap = h('div', { class: 'cut-plan' }, canvas);
  const info = h('div', { class: 'cut-info' });
  const navPrev = h('button', { class: 'btn', onclick: () => go(cur - 1) }, t("◀ Poprzedni"));
  const navDone = h('button', { class: 'btn primary', onclick: () => markDone() }, t("✓ Ułożony – dalej"));
  const navBar = h('div', { class: 'cut-nav' }, navPrev, navDone);
  const el = h('div', { class: 'screen cutplan' },
    h('header', { class: 'appbar' },
      h('button', { class: 'icon-btn', 'aria-label': t("Wstecz"), onclick: () => app.back() }, icon('back')),
      h('div', { class: 'title-wrap' }, h('div', { class: 'title' }, t("Plan cięć – {0}", room.name)),
        h('div', { class: 'subtitle' }, t("{0} {1} · {2}×{3} cm · dylatacja {4} mm", product.brand, product.series, f1(layout?.L || 0), f1(layout?.W || 0), room.floor.gap))),
      h('button', { class: 'icon-btn', 'aria-label': t("Udostępnij"), onclick: () => menu() }, icon('more'))),
    h('main', { class: 'content cut-body' }, planWrap, h('div', { class: 'cut-side' }, info, navBar)));

  if (!layout) {
    info.append(h('p', { class: 'muted pad' }, t("Brak ułożenia dla tego pomieszczenia.")));
    return { el };
  }
  if (!rows.length) {
    info.append(h('div', { class: 'card' }, h('h3', {}, t("Jodełka / chevron")),
      h('p', {}, t("Klepki A: {0} szt., B: {1} szt. (z docinkami: {2}).", layout.A, layout.B, layout.cuts)),
      h('p', { class: 'muted small' }, t("Przy jodełce docinki przy ścianach mierzy się na miejscu – plan pokazuje układ i oś startową. Odcięte końcówki z jednej ściany zwykle pasują pod ścianę naprzeciwko."))));
    navBar.remove();
  }

  // ---- mini plan
  let sc = 1, ox = 0, oy = 0, floorImg = null, dpr = 1;
  const pieceRows = layout.pieces;
  const draw = () => {
    const r = canvas.getBoundingClientRect();
    if (r.width < 4) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    const g = canvas.getContext('2d');
    const C = planColors();
    const bb = bbox(room.pts);
    sc = Math.min((r.width - 40) / bb.w, (r.height - 40) / bb.h);
    ox = r.width / 2 - bb.center.x * sc; oy = r.height / 2 - bb.center.y * sc;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = C.bg; g.fillRect(0, 0, r.width, r.height);
    g.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * ox, dpr * oy);
    if (!floorImg) floorImg = renderFloorCanvas(room, layout, room.floor.decorId, 1600, { obstacles: true });
    g.drawImage(floorImg.canvas, floorImg.bb.minX, floorImg.bb.minY, floorImg.canvas.width / floorImg.scale, floorImg.canvas.height / floorImg.scale);
    const curK = rows[cur - 1]?.k;
    const doneK = new Set(rows.filter((x) => prog.done.includes(x.num)).map((x) => x.k));
    for (const pc of pieceRows) {
      g.beginPath(); pc.poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
      if (rows.length && pc.row === curK) { g.fillStyle = 'rgba(224,116,43,.55)'; g.fill(); g.lineWidth = 2 / sc; g.strokeStyle = '#e0742b'; g.stroke(); }
      else if (doneK.has(pc.row)) { g.fillStyle = 'rgba(46,125,79,.32)'; g.fill(); }
      else if (rows.length) { g.fillStyle = 'rgba(255,255,255,.45)'; g.fill(); }
    }
    // ściany
    g.strokeStyle = C.wall; g.lineJoin = 'miter';
    g.beginPath(); room.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
    g.lineWidth = 3 / sc; g.stroke();
    // znacznik startu
    const fr = layout.frame;
    const S = { x: fr.C.x + fr.v.x * 6 + fr.u.x * 6, y: fr.C.y + fr.v.y * 6 + fr.u.y * 6 };
    g.fillStyle = '#e0742b'; g.beginPath(); g.arc(S.x, S.y, 9 / sc, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = `bold ${11 / sc}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('S', S.x, S.y);
  };
  const ro = new ResizeObserver(() => draw());
  ro.observe(canvas);
  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    const w = { x: (e.clientX - r.left - ox) / sc, y: (e.clientY - r.top - oy) / sc };
    const pc = pieceRows.find((p) => pointInPolygon(w, p.poly));
    if (!pc) return;
    const row = rows.find((x) => x.k === pc.row);
    if (row) go(row.num);
  });

  function go(n) {
    if (!rows.length) return;
    cur = Math.max(1, Math.min(rows.length, n));
    prog.current = cur; store.touch(project);
    render();
  }
  function markDone() {
    if (!prog.done.includes(cur)) prog.done.push(cur);
    store.touch(project); vibrate(20);
    if (cur < rows.length) go(cur + 1);
    else { render(); toast(t("Wszystkie rzędy ułożone 👍")); }
  }

  function render() {
    draw();
    if (!rows.length) return;
    const r = rows[cur - 1];
    const done = prog.done.length;
    info.innerHTML = '';
    const isDone = prog.done.includes(cur);
    const first = cur === 1, last = cur === rows.length;
    info.append(
      h('div', { class: 'cut-progress' },
        h('div', { class: 'row-between' }, h('span', { class: 'muted small' }, t("Ułożone: {0} z {1} rzędów", done, rows.length)), h('span', { class: 'muted small' }, `${Math.round((done / rows.length) * 100)}%`)),
        h('div', { class: 'progress' }, h('div', { class: 'bar', style: { width: `${(done / rows.length) * 100}%` } }))),
      h('div', { class: `card cut-row ${isDone ? 'done' : ''}` },
        h('div', { class: 'row-between' },
          h('div', { class: 'cut-num' }, h('small', {}, t("RZĄD")), h('b', {}, String(cur)), h('span', {}, `z ${rows.length}`)),
          h('div', { class: 'cut-width' }, r.rip
            ? [h('small', {}, t("PRZYTNIJ WZDŁUŻ NA")), h('b', { class: 'warnc' }, t("{0} cm", f1(r.width)))]
            : [h('small', {}, t("SZEROKOŚĆ")), h('b', {}, t("pełna {0}", f1(layout.W)))])),
        r.rip ? h('div', { class: 'tip' }, first ? t("Pierwszy rząd: odetnij pióro od strony ściany, kliny dystansowe co ~50 cm.") : last ? t("Ostatni rząd: zmierz szerokość w kilku miejscach – ściany rzadko są proste.") : t("Rząd przy występie ściany – zmierz na miejscu.")) : null,
        ...r.segs.map((s, i) => h('div', { class: 'cut-seg' },
          r.segs.length > 1 ? h('div', { class: 'label' }, t("Odcinek {0} · {1} cm", i + 1, f1(s.len))) : null,
          ...s.items.map((it) => h('div', { class: `cut-item k-${it.kind}` },
            h('div', { class: 'cut-len' }, it.kind === 'full' ? h('b', {}, `${it.n} ×`) : h('b', {}, f1(it.len)), h('small', {}, it.kind === 'full' ? t("cały") : 'cm')),
            h('div', { class: 'cut-desc' }, h('b', {}, KIND[it.kind]), h('span', {}, itemSource(it)), it.notch ? h('span', { class: 'warnc' }, t("✂ z wycięciem – odrysuj kształt ściany/występu")) : null,
              ...(it.holes || []).map((hl) => h('span', { class: 'holec' }, `⊙ ${holeText(hl)}`))))))),
        r.segs.some((s) => s.items.some((it) => (it.holes || []).length)) ? h('div', { class: 'tip' }, t("Rury: wywierć otwór otwornicą, potem przetnij panel przez środek otworu (lekko ukośnie). Ułóż panel, odcięty klin wsuń za rurę i sklej klejem D3. Na koniec rozeta.")) : null,
        h('div', { class: 'muted small' }, t("Kolejność od narożnika startowego (S). Długości już z odjętą dylatacją – cięta krawędź zawsze do ściany."))),
    );
    const offs = offcutsBefore(rows, cur);
    if (offs.length) info.append(h('div', { class: 'card' }, h('div', { class: 'label' }, t("Odłożone odpady przed tym rzędem ({0})", offs.length)),
      h('div', { class: 'chips-wrap' }, offs.map((o) => h('span', { class: 'chip' }, t("#{0} · {1} cm", o.id, f1(o.len)))))));
    navPrev.disabled = first;
    navDone.textContent = isDone ? (last ? t("✓ Ułożony") : t("Dalej ▶")) : last ? t("✓ Ułożony – koniec") : t("✓ Ułożony – dalej");
  }

  function menu() {
    const s = sheet(t("Plan cięć"), h('div', { class: 'menu-list' },
      h('button', { onclick: () => { s.close(); shareText(t("Plan cięć – {0}", room.name), cutListText(project, room)); } }, icon('share'), t("Wyślij listę cięć (tekst)")),
      h('button', { onclick: () => { s.close(); printHtml(cutPrintHtml(project, room), t("Plan cięć {0}", room.name)); } }, icon('list'), t("Drukuj / PDF")),
      h('button', { onclick: () => { s.close(); prog.done = []; prog.current = 1; store.touch(project); go(1); toast(t("Wyzerowano postęp")); } }, icon('undo'), t("Zacznij od nowa (wyzeruj postęp)"))));
  }

  requestAnimationFrame(render);
  return { el, destroy() { ro.disconnect(); }, onShow() { requestAnimationFrame(render); } };
}

function cutPrintHtml(project, room) {
  const { product } = roomLayout(room);
  const esc = (s) => String(s ?? '').replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[ch]));
  return `<!DOCTYPE html><html lang="${curLang()}"><head><meta charset="utf-8"><title>${t("Plan cięć")}</title><style>
  @page{size:A4;margin:12mm} body{font-family:system-ui,Roboto,sans-serif;font-size:11px;color:#111}
  h1{font-size:18px;margin:0 0 4px} table{border-collapse:collapse;width:100%;margin-top:8px}
  td,th{border:1px solid #bbb;padding:4px 6px;text-align:left;vertical-align:top} th{background:#f2efe9}
  small{color:#666} b{font-size:12px} tr{page-break-inside:avoid}</style></head><body>
  <h1>${t("Plan cięć – {0}", esc(room.name))}</h1>
  <div>${esc(project.name)} · ${esc(t(product.brand))} ${esc(t(product.series))} · ${t("dylatacja {0} mm · start: ściana Ś{1}, {2} narożnik", room.floor.gap, room.floor.startWall + 1, room.floor.startCorner === 'L' ? t("lewy") : t("prawy"))}</div>
  ${cutListHtml(room)}
  <p><small>${t("Długości kawałków z odjętą dylatacją. #n – użyj odpadu nr n, →#n – odłóż resztę i oznacz numerem. ✂ – kawałek z wycięciem. ⊙Øx: a/b – otwór na rurę: a cm od końca bliżej narożnika S, b cm od krawędzi od ściany startowej.")}</small></p>
  </body></html>`;
}
