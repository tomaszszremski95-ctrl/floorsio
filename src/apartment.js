// Plan całego mieszkania: wszystkie pomieszczenia razem, przeciąganie, obracanie, łączenie drzwiami.
import { roomArea } from './obstacles.js';
import { bbox, centroid, pointInPolygon, area, fmt, add, mul } from './geom.js';
import { worldPts, toWorld, ensurePlaced, connectRooms, snapRoom, openingWorld } from './place.js';
import { roomLayout } from './materials.js';
import { renderFloorCanvas } from './textures.js';
import { planColors, onTheme, withLight } from './theme.js';

const rad = (d) => ((d || 0) * Math.PI) / 180;

/** Układa pomieszczenia: najpierw wg połączeń drzwiami, resztę obok. */
export function autoArrange(project) {
  const rooms = project.rooms;
  for (const r of rooms) delete r.pos;
  const links = (project.links || []).filter((l) => rooms.some((r) => r.id === l.a.r) && rooms.some((r) => r.id === l.b.r));
  const byId = Object.fromEntries(rooms.map((r) => [r.id, r]));
  const opening = (r, oid) => r.openings.find((o) => o.id === oid);
  const placed = new Set();
  for (const start of rooms) {
    if (placed.has(start.id) || !links.some((l) => l.a.r === start.id || l.b.r === start.id)) continue;
    if (!placed.size) start.pos = { x: 0, y: 0, rot: 0 };
    else {
      // kolejna grupa: obok dotychczasowych
      const bb = bbox(rooms.filter((r) => placed.has(r.id)).flatMap(worldPts));
      const b0 = bbox(start.pts);
      start.pos = { x: bb.maxX + 80 - b0.minX, y: bb.minY - b0.minY, rot: 0 };
    }
    placed.add(start.id);
    const queue = [start];
    while (queue.length) {
      const A = queue.shift();
      for (const l of links) {
        let a = null, b = null;
        if (l.a.r === A.id && !placed.has(l.b.r)) { a = l.a; b = l.b; } else if (l.b.r === A.id && !placed.has(l.a.r)) { a = l.b; b = l.a; }
        if (!a) continue;
        const B = byId[b.r]; const oa = opening(A, a.o), ob = opening(B, b.o);
        if (!oa || !ob) continue;
        connectRooms(A, oa, B, ob);
        placed.add(B.id); queue.push(B);
      }
    }
  }
  ensurePlaced(project);
}

export function linkOpenings(project, A, oa, B, ob) {
  project.links = (project.links || []).filter((l) => !((l.a.r === A.id && l.a.o === oa.id) || (l.b.r === A.id && l.b.o === oa.id) || (l.a.r === B.id && l.a.o === ob.id) || (l.b.r === B.id && l.b.o === ob.id)));
  project.links.push({ a: { r: A.id, o: oa.id }, b: { r: B.id, o: ob.id } });
  connectRooms(A, oa, B, ob);
}

export class ApartmentEditor {
  constructor(canvas, o) {
    this.c = canvas; this.o = o; this.ctx = canvas.getContext('2d');
    this.sc = 0.5; this.ox = 0; this.oy = 0; this.sel = null;
    this.ptrs = new Map(); this.imgs = new Map();
    ensurePlaced(o.project);
    this._bind();
    this.ro = new ResizeObserver(() => { this.resize(); });
    this.ro.observe(canvas);
    this._offTheme = onTheme(() => this.redraw());
    this.resize(); this.fit();
  }
  destroy() { this.ro.disconnect(); this._offTheme && this._offTheme(); cancelAnimationFrame(this.raf); }
  get rooms() { return this.o.project.rooms; }
  resize() {
    const r = this.c.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.W = r.width; this.H = r.height;
    this.c.width = Math.max(1, Math.round(r.width * this.dpr)); this.c.height = Math.max(1, Math.round(r.height * this.dpr));
    this.redraw();
  }
  fit() {
    if (!this.W) return;
    const bb = bbox(this.rooms.flatMap(worldPts));
    const pb = this.o.padBottom || 0, pr = this.o.padRight || 0;
    this.sc = Math.min((this.W - pr - 60) / (bb.w + 40), (this.H - pb - 90) / (bb.h + 40));
    this.ox = (this.W - pr) / 2 - (bb.minX + bb.w / 2) * this.sc;
    this.oy = (this.H - pb + 30) / 2 - (bb.minY + bb.h / 2) * this.sc;
    this.redraw();
  }
  toWorld(e) { const r = this.c.getBoundingClientRect(); return { x: (e.clientX - r.left - this.ox) / this.sc, y: (e.clientY - r.top - this.oy) / this.sc }; }
  hit(w) {
    const list = [...this.rooms];
    if (this.sel) { list.splice(list.indexOf(this.sel), 1); list.push(this.sel); }
    for (let i = list.length - 1; i >= 0; i--) if (pointInPolygon(w, worldPts(list[i]))) return list[i];
    return null;
  }
  _bind() {
    const c = this.c;
    let drag = null, pinch = null, lastTap = 0, moved = false;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = false;
      if (this.ptrs.size === 2) {
        const [a, b] = [...this.ptrs.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), sc: this.sc, ox: this.ox, oy: this.oy, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
        if (drag && drag.room) this._undoDrag(drag);
        drag = null; return;
      }
      const w = this.toWorld(e);
      const room = this.o.readonly ? null : this.hit(w);
      drag = { room, start: w, sx: e.clientX, sy: e.clientY, pos0: room ? { ...room.pos } : null, ox: this.ox, oy: this.oy };
    });
    c.addEventListener('pointermove', (e) => {
      if (!this.ptrs.has(e.pointerId)) return;
      this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && this.ptrs.size >= 2) {
        const [a, b] = [...this.ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const k = Math.max(0.05, Math.min(6, pinch.sc * d / pinch.d)) / pinch.sc;
        const r = c.getBoundingClientRect();
        const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
        this.sc = pinch.sc * k;
        this.ox = cx - (pinch.cx - r.left - pinch.ox) * k;
        this.oy = cy - (pinch.cy - r.top - pinch.oy) * k;
        moved = true; this.redraw(); return;
      }
      if (!drag) return;
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 6) moved = true;
      if (!moved) return;
      if (drag.room) {
        const w = this.toWorld(e);
        const R = drag.room;
        R.pos.x = drag.pos0.x + (w.x - drag.start.x); R.pos.y = drag.pos0.y + (w.y - drag.start.y);
        const mv = snapRoom(R, this.rooms.filter((x) => x !== R), 18 / this.sc);
        if (mv) { R.pos.x += mv.x; R.pos.y += mv.y; }
        this.sel = R; drag.didMove = true;
      } else {
        this.ox = drag.ox + (e.clientX - drag.sx); this.oy = drag.oy + (e.clientY - drag.sy);
      }
      this.redraw();
    });
    const up = (e) => {
      this.ptrs.delete(e.pointerId);
      if (pinch) { if (this.ptrs.size < 2) pinch = null; return; }
      if (!drag) return;
      const d = drag; drag = null;
      if (d.room && d.didMove) { this.o.onChange && this.o.onChange('move'); return; }
      if (!moved) {
        const w = this.toWorld(e);
        const room = this.hit(w);
        const now = Date.now();
        if (room && room === this.sel && now - lastTap < 350) { this.o.onOpenRoom && this.o.onOpenRoom(room); lastTap = 0; return; }
        lastTap = now;
        this.sel = room; this.o.onSelect && this.o.onSelect(room); this.redraw();
      }
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = c.getBoundingClientRect();
      const k = Math.exp(-e.deltaY * 0.0015);
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      this.ox = mx - (mx - this.ox) * k; this.oy = my - (my - this.oy) * k; this.sc *= k;
      this.redraw();
    }, { passive: false });
  }
  _undoDrag(d) { d.room.pos = { ...d.pos0 }; }
  rotateSel(deg = 90) {
    const R = this.sel; if (!R) return;
    const cIn = centroid(R.pts);
    const before = toWorld(R, cIn);
    R.pos.rot = (((R.pos.rot || 0) + deg) % 360 + 360) % 360;
    const after = toWorld(R, cIn);
    R.pos.x += before.x - after.x; R.pos.y += before.y - after.y;
    this.redraw(); this.o.onChange && this.o.onChange('rotate');
  }
  redraw() { if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); }
  floorImg(room) {
    const { layout } = roomLayout(room);
    const key = JSON.stringify([room.pts, room.floor, layout?.planks, layout?.wastePct, room.floor.decorId, room.obstacles || []]);
    const hit = this.imgs.get(room.id);
    if (hit && hit.key === key) return hit.img;
    const img = layout ? renderFloorCanvas(room, layout, room.floor.decorId, 900, { obstacles: true }) : null;
    this.imgs.set(room.id, { key, img });
    return img;
  }
  render(target) {
    const g = target ? target.ctx : this.ctx;
    const dpr = target ? 1 : this.dpr;
    const W = target ? target.W : this.W, H = target ? target.H : this.H;
    const sc = target ? target.sc : this.sc, ox = target ? target.ox : this.ox, oy = target ? target.oy : this.oy;
    const C = planColors();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
    // siatka 1 m
    if (!target) {
      const step = 100 * sc;
      if (step > 12) {
        g.strokeStyle = C.grid; g.lineWidth = 1; g.beginPath();
        for (let x = ((ox % step) + step) % step; x < W; x += step) { g.moveTo(x, 0); g.lineTo(x, H); }
        for (let y = ((oy % step) + step) % step; y < H; y += step) { g.moveTo(0, y); g.lineTo(W, y); }
        g.stroke();
      }
    }
    g.setTransform(dpr * sc, 0, 0, dpr * sc, dpr * ox, dpr * oy);
    const order = [...this.rooms];
    // 1) ściany (gruby obrys – wewnętrzną połowę zakryje podłoga)
    for (const r of order) {
      const P = worldPts(r);
      g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
      g.lineJoin = 'miter'; g.lineWidth = (r.wallThickness || 12) * 2; g.strokeStyle = C.wall; g.stroke();
    }
    // 2) podłogi
    for (const r of order) {
      const s = r.pos;
      g.save();
      g.translate(s.x, s.y); g.rotate(rad(s.rot));
      g.beginPath(); r.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
      g.fillStyle = C.roomFill; g.fill();
      const img = this.floorImg(r);
      if (img) { g.save(); g.clip(); g.drawImage(img.canvas, img.bb.minX, img.bb.minY, img.canvas.width / img.scale, img.canvas.height / img.scale); g.restore(); }
      // otwory: przerwa w ścianie
      const n = r.pts.length;
      for (const o of r.openings) {
        const a = r.pts[o.wall % n], b = r.pts[(o.wall + 1) % n];
        const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const d = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
        const nin = { x: -d.y, y: d.x };
        const t = (r.wallThickness || 12);
        const p0 = add(a, mul(d, o.at)), p1 = add(a, mul(d, o.at + o.width));
        // kierunek normalnej do wnętrza (sprawdzenie)
        const mid = mul(add(p0, p1), 0.5);
        const sgn = pointInPolygon(add(mid, mul(nin, 2)), r.pts) ? 1 : -1;
        const out = mul(nin, -sgn * t * 1.02), inn = mul(nin, sgn * 0.5);
        g.beginPath(); g.moveTo(p0.x + inn.x, p0.y + inn.y); g.lineTo(p1.x + inn.x, p1.y + inn.y); g.lineTo(p1.x + out.x, p1.y + out.y); g.lineTo(p0.x + out.x, p0.y + out.y); g.closePath();
        g.fillStyle = o.type === 'window' ? C.openWin : C.openDoor; g.fill();
        if (o.type === 'window') { g.strokeStyle = C.window; g.lineWidth = 2 / sc; g.beginPath(); g.moveTo(p0.x + out.x / 2, p0.y + out.y / 2); g.lineTo(p1.x + out.x / 2, p1.y + out.y / 2); g.stroke(); }
        if (o.type === 'door') {
          const hingeStart = o.hinge !== 'end';
          const hp = hingeStart ? p0 : p1, other = hingeStart ? p1 : p0;
          const dirIn = mul(nin, sgn * (o.swing === 'out' ? -1 : 1));
          const base = o.swing === 'out' ? add(hp, mul(nin, -sgn * t)) : hp;
          const leafEnd = add(base, mul(dirIn, o.width));
          g.strokeStyle = C.door; g.lineWidth = 1.5 / sc;
          g.beginPath(); g.moveTo(base.x, base.y); g.lineTo(leafEnd.x, leafEnd.y); g.stroke();
          const a0 = Math.atan2(leafEnd.y - base.y, leafEnd.x - base.x);
          const oth = o.swing === 'out' ? add(other, mul(nin, -sgn * t)) : other;
          const a1 = Math.atan2(oth.y - base.y, oth.x - base.x);
          let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
          g.setLineDash([4 / sc, 4 / sc]); g.beginPath(); g.arc(base.x, base.y, o.width, a0, a0 + da, da < 0); g.stroke(); g.setLineDash([]);
        }
      }
      g.restore();
    }
    // 3) połączenia drzwiami
    for (const l of this.o.project.links || []) {
      const A = this.rooms.find((r) => r.id === l.a.r), B = this.rooms.find((r) => r.id === l.b.r);
      const oa = A?.openings.find((o) => o.id === l.a.o), ob = B?.openings.find((o) => o.id === l.b.o);
      if (!oa || !ob) continue;
      const wa = openingWorld(A, oa), wb = openingWorld(B, ob);
      const ok = Math.hypot(wa.c.x - wb.c.x, wa.c.y - wb.c.y) < Math.max(A.wallThickness || 12, B.wallThickness || 12) * 1.6;
      g.strokeStyle = ok ? '#2e7d4f' : '#c0392b'; g.lineWidth = 2.5 / sc; g.setLineDash(ok ? [] : [6 / sc, 4 / sc]);
      g.beginPath(); g.moveTo(wa.c.x, wa.c.y); g.lineTo(wb.c.x, wb.c.y); g.stroke(); g.setLineDash([]);
      g.fillStyle = ok ? '#2e7d4f' : '#c0392b';
      for (const p of [wa.c, wb.c]) { g.beginPath(); g.arc(p.x, p.y, 4 / sc, 0, 7); g.fill(); }
    }
    // 4) zaznaczenie + opisy
    for (const r of order) {
      const P = worldPts(r);
      if (r === this.sel && !target) {
        g.beginPath(); P.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
        g.strokeStyle = C.sel; g.lineWidth = 3 / sc; g.stroke();
      }
      const cw = toWorld(r, centroid(r.pts));
      const txt = r.name, sub2 = `${fmt(roomArea(r))} m²`;
      g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const sx = cw.x * sc + ox, sy = cw.y * sc + oy;
      g.font = '600 13px system-ui'; const tw = Math.max(g.measureText(txt).width, 60) + 16;
      g.fillStyle = C.label; g.beginPath();
      if (g.roundRect) g.roundRect(sx - tw / 2, sy - 18, tw, 36, 10); else g.rect(sx - tw / 2, sy - 18, tw, 36);
      g.fill();
      g.fillStyle = C.labelText; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(txt, sx, sy - 6); g.font = '12px system-ui'; g.globalAlpha = 0.7; g.fillText(sub2, sx, sy + 9); g.globalAlpha = 1;
      g.restore();
    }
  }
  /** Obraz całego mieszkania (do dokumentów). */
  exportCanvas(px = 2400) {
    const bb = bbox(this.rooms.flatMap(worldPts));
    const pad = 60;
    const sc = Math.min(3, (px - pad * 2) / Math.max(bb.w, bb.h));
    const W = Math.round(bb.w * sc + pad * 2), H = Math.round(bb.h * sc + pad * 2);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    withLight(() => this.render({ ctx: cv.getContext('2d'), W, H, sc, ox: pad - bb.minX * sc, oy: pad - bb.minY * sc }));
    return cv;
  }
}
