// Edytor planu 2D na canvasie: pomieszczenie, wymiary, otwory, meble, podgląd ułożenia.
import {
  sub, add, mul, norm, dist, dot, bbox, centroid, area, projectToSegment, inwardNormal, insetPolygon,
  pointInPolygon, rot, fmt,
} from './geom.js';
import { renderFloorCanvas } from './textures.js';
import { furnitureDef, furnElev } from './catalog.js';
import { wallLen } from './roomops.js';
import { planColors, onTheme, withLight, textScale } from './theme.js';
import { roomArea, drawObstacles, obstacleRect, pipeCenters, drillDia, OBSTACLE_TYPES } from './obstacles.js';
import { t, T } from './i18n.js';

// kolory zależne od motywu (jasny/ciemny)
const COLORS = new Proxy({}, { get: (_, k) => planColors()[k] });

export class PlanEditor {
  constructor(canvas, opts) {
    this.c = canvas;
    this.ctx = canvas.getContext('2d');
    this.o = opts; // {getRoom, getLayout, getDecor, onSelect, onChange, onBeforeChange, onEditWall}
    this.sc = 1; this.ox = 0; this.oy = 0;
    this.padBottom = opts.padBottom || 0; this.padRight = opts.padRight || 46;
    this.sel = null;
    this.showFloor = true;
    this.showFurniture = true;
    this.showDims = true;
    this.highlightCuts = false;
    this.snap = true;
    this.drawMode = null; // {pts:[]}
    this.pointers = new Map();
    this.floorImg = null; this.floorKey = null;
    this.dirty = true;
    this._bind();
    this.resize();
    this._offTheme = onTheme(() => { this.dirty = true; });
    const loop = () => { if (this.dirty) { this.dirty = false; this.render(); } this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  destroy() { cancelAnimationFrame(this.raf); this.ro && this.ro.disconnect(); this._offTheme && this._offTheme(); }
  redraw() { this.dirty = true; }
  invalidateFloor() { this.floorKey = null; this.dirty = true; }

  resize() {
    const r = this.c.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    this.dpr = dpr;
    this.c.width = Math.max(1, Math.round(r.width * dpr));
    this.c.height = Math.max(1, Math.round(r.height * dpr));
    this.W = r.width; this.H = r.height;
    if (!this._fitted && r.width > 10) { this.fit(); this._fitted = true; }
    this.dirty = true;
  }
  fit() {
    const room = this.o.getRoom();
    if (!room || !room.pts.length) return;
    const bb = bbox(room.pts);
    const pad = 58;
    // dolny margines = faktyczna wysokość panelu narzędzi (większy tekst / tryb na budowę = wyższy panel)
    const pb = (this.o.getPadBottom ? this.o.getPadBottom() : 0) || this.padBottom || 0, pr = this.padRight || 0;
    const sc = Math.min((this.W - pad * 2 - pr) / Math.max(bb.w, 50), (this.H - pad * 2 - pb) / Math.max(bb.h, 50));
    this.sc = Math.max(0.05, Math.min(sc, 8));
    this.ox = (this.W - pr) / 2 - bb.center.x * this.sc;
    this.oy = (this.H - pb) / 2 - bb.center.y * this.sc;
    this.dirty = true;
  }
  toScreen(p) { return { x: this.ox + p.x * this.sc, y: this.oy + p.y * this.sc }; }
  toWorld(s) { return { x: (s.x - this.ox) / this.sc, y: (s.y - this.oy) / this.sc }; }

  _bind() {
    const c = this.c;
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(c);
    c.addEventListener('pointerdown', (e) => this._down(e));
    c.addEventListener('pointermove', (e) => this._move(e));
    c.addEventListener('pointerup', (e) => this._up(e));
    c.addEventListener('pointercancel', (e) => this._up(e));
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const k = Math.exp(-e.deltaY * 0.0015);
      this._zoomAt({ x: e.offsetX, y: e.offsetY }, k);
    }, { passive: false });
  }
  _pos(e) { const r = this.c.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  _zoomAt(s, k) {
    const w = this.toWorld(s);
    this.sc = Math.max(0.05, Math.min(20, this.sc * k));
    this.ox = s.x - w.x * this.sc; this.oy = s.y - w.y * this.sc;
    this.dirty = true;
  }

  // ------- trafienia -------
  hit(s) {
    const room = this.o.getRoom();
    const w = this.toWorld(s);
    const tol = 16 / this.sc;
    const pts = room.pts, n = pts.length;
    if (this.drawMode) return null;
    // wierzchołki
    for (let i = 0; i < n; i++) if (dist(w, pts[i]) < tol * 1.1) return { kind: 'vertex', i };
    // etykiety wymiarów
    if (this.showDims && this._labels) {
      for (const lb of this._labels) if (Math.abs(s.x - lb.x) < lb.w / 2 + 8 && Math.abs(s.y - lb.y) < (lb.r || 9) + 7) return { kind: 'dim', i: lb.i };
    }
    // otwory
    for (const o of room.openings) {
      const a = pts[o.wall % n], b = pts[(o.wall + 1) % n];
      const d = norm(sub(b, a));
      const p0 = add(a, mul(d, o.at)), p1 = add(a, mul(d, o.at + o.width));
      const pr = projectToSegment(w, p0, p1);
      const t = (room.wallThickness || 12);
      if (pr.d < Math.max(tol, t)) return { kind: 'opening', id: o.id };
    }
    // przeszkody (rury, słupy)
    const obs = room.obstacles || [];
    for (let i = obs.length - 1; i >= 0; i--) {
      const o = obs[i];
      if (o.type === 'pipe') {
        const r = Math.max(drillDia(o.dia) / 20, 12 / this.sc);
        if (pipeCenters(o).some((c) => dist(c, w) < r)) return { kind: 'obstacle', id: o.id };
      } else {
        const lp = rot(sub(w, o), (-(o.rot || 0) * Math.PI) / 180);
        if (Math.abs(lp.x) <= o.w / 2 + 3 / this.sc && Math.abs(lp.y) <= o.d / 2 + 3 / this.sc) return { kind: 'obstacle', id: o.id };
      }
    }
    // meble (od góry)
    if (this.showFurniture) {
      for (let i = room.furniture.length - 1; i >= 0; i--) {
        const f = room.furniture[i];
        const lp = rot(sub(w, f), (-(f.rot || 0) * Math.PI) / 180);
        if (Math.abs(lp.x) <= f.w / 2 + 2 / this.sc && Math.abs(lp.y) <= f.d / 2 + 2 / this.sc) return { kind: 'furniture', id: f.id };
      }
    }
    // ściany
    let best = null;
    for (let i = 0; i < n; i++) {
      const pr = projectToSegment(w, pts[i], pts[(i + 1) % n]);
      const wt = room.wallThickness || 12;
      const out = dot(sub(w, pr.p), inwardNormal(pts, i)) < 0;
      const lim = out ? Math.max(tol, wt + 4 / this.sc) : tol;
      if (pr.d < lim && (!best || pr.d < best.d)) best = { kind: 'wall', i, d: pr.d, t: pr.t };
    }
    return best;
  }

  _down(e) {
    this.c.setPointerCapture(e.pointerId);
    const s = this._pos(e);
    this.pointers.set(e.pointerId, s);
    if (this.pointers.size === 2) {
      const [p1, p2] = [...this.pointers.values()];
      this.pinch = { d: dist(p1, p2), c: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 }, sc: this.sc, ox: this.ox, oy: this.oy };
      if (this.drag && this.drag.changed) this.o.onChange && this.o.onChange('geometry');
      this.drag = null;
      return;
    }
    const now = Date.now();
    if (this._lastTap && now - this._lastTap.t < 320 && dist(this._lastTap.s, s) < 20) { this._dbl(s); this._lastTap = null; return; }
    this._lastTap = { t: now, s };

    if (this.drawMode) { this.drag = { type: 'drawtap', start: s, last: s, moved: false }; return; }
    const hit = this.hit(s);
    const room = this.o.getRoom();
    const w = this.toWorld(s);
    if (this.readonly) {
      let wh = null;
      if (hit && hit.kind === 'wall') wh = hit;
      else if (hit && hit.kind === 'dim') wh = { kind: 'wall', i: hit.i };
      this.drag = { type: 'pan', start: s, ox: this.ox, oy: this.oy, moved: false, hit: wh };
      return;
    }
    if (hit && hit.kind === 'vertex') {
      this.drag = { type: 'vertex', i: hit.i, start: s, orig: { ...room.pts[hit.i] }, moved: false };
    } else if (hit && hit.kind === 'opening') {
      const o = room.openings.find((x) => x.id === hit.id);
      this.drag = { type: 'opening', id: hit.id, start: s, startAt: o.at, moved: false, w0: w };
    } else if (hit && hit.kind === 'furniture') {
      const f = room.furniture.find((x) => x.id === hit.id);
      this.drag = { type: 'furniture', id: hit.id, start: s, orig: { x: f.x, y: f.y }, w0: w, moved: false };
    } else if (hit && hit.kind === 'obstacle') {
      const o = room.obstacles.find((x) => x.id === hit.id);
      this.drag = { type: 'obstacle', id: hit.id, start: s, orig: { x: o.x, y: o.y }, w0: w, moved: false };
    } else {
      this.drag = { type: 'pan', start: s, ox: this.ox, oy: this.oy, moved: false, hit };
    }
  }

  _move(e) {
    const s = this._pos(e);
    if (!this.pointers.has(e.pointerId)) { this.hover = s; return; }
    this.pointers.set(e.pointerId, s);
    if (this.pinch && this.pointers.size >= 2) {
      const [p1, p2] = [...this.pointers.values()];
      const d = dist(p1, p2);
      const c = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const k = d / this.pinch.d;
      const sc = Math.max(0.05, Math.min(20, this.pinch.sc * k));
      const wc = { x: (this.pinch.c.x - this.pinch.ox) / this.pinch.sc, y: (this.pinch.c.y - this.pinch.oy) / this.pinch.sc };
      this.sc = sc;
      this.ox = c.x - wc.x * sc; this.oy = c.y - wc.y * sc;
      this.dirty = true;
      return;
    }
    const dr = this.drag;
    if (!dr) return;
    const moved = dist(s, dr.start) > 6;
    if (!dr.moved && !moved) return;
    const room = this.o.getRoom();
    if (!dr.moved) {
      dr.moved = true;
      if (dr.type !== 'pan' && dr.type !== 'drawtap') this.o.onBeforeChange && this.o.onBeforeChange();
    }
    const w = this.toWorld(s);
    if (dr.type === 'pan') {
      this.ox = dr.ox + (s.x - dr.start.x); this.oy = dr.oy + (s.y - dr.start.y);
    } else if (dr.type === 'vertex') {
      const p = this._snapVertex(room, dr.i, w);
      room.pts[dr.i].x = p.x; room.pts[dr.i].y = p.y;
      this.sel = { kind: 'vertex', i: dr.i };
      dr.changed = true;
      this.invalidateFloor();
    } else if (dr.type === 'opening') {
      const o = room.openings.find((x) => x.id === dr.id);
      const n = room.pts.length;
      // możliwość przeniesienia na inną ścianę
      let best = { i: o.wall, d: Infinity, t: 0 };
      for (let i = 0; i < n; i++) {
        const pr = projectToSegment(w, room.pts[i], room.pts[(i + 1) % n]);
        if (pr.d < best.d) best = { i, d: pr.d, t: pr.t };
      }
      const L = wallLen(room, best.i);
      o.wall = best.i;
      let at = best.t * L - o.width / 2;
      at = this.snap ? Math.round(at) : at;
      o.at = Math.max(0, Math.min(L - o.width, at));
      this.sel = { kind: 'opening', id: o.id };
      dr.changed = true;
      this.invalidateFloor();
    } else if (dr.type === 'furniture') {
      const f = room.furniture.find((x) => x.id === dr.id);
      let nx = dr.orig.x + (w.x - dr.w0.x), ny = dr.orig.y + (w.y - dr.w0.y);
      if (this.snap) { const g = this.sc > 1.5 ? 1 : 5; nx = Math.round(nx / g) * g; ny = Math.round(ny / g) * g; }
      const sn = this._snapFurniture(room, f, nx, ny);
      f.x = sn.x; f.y = sn.y;
      this.sel = { kind: 'furniture', id: f.id };
      dr.changed = true;
    } else if (dr.type === 'obstacle') {
      const o = room.obstacles.find((x) => x.id === dr.id);
      let nx = dr.orig.x + (w.x - dr.w0.x), ny = dr.orig.y + (w.y - dr.w0.y);
      if (this.snap) { const g = this.sc > 1.5 ? 0.5 : 1; nx = Math.round(nx / g) * g; ny = Math.round(ny / g) * g; }
      const sn = o.type === 'pipe' ? { x: nx, y: ny } : this._snapFurniture(room, o, nx, ny);
      o.x = sn.x; o.y = sn.y;
      this.sel = { kind: 'obstacle', id: o.id };
      dr.changed = true;
    } else if (dr.type === 'drawtap') {
      // przesuwanie widoku w trybie rysowania
      this.ox += s.x - dr.last.x; this.oy += s.y - dr.last.y;
      dr.last = s;
    }
    this.dirty = true;
  }

  _up(e) {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    const dr = this.drag;
    this.drag = null;
    if (!dr) return;
    const s = this._pos(e);
    if (dr.type === 'drawtap' && !dr.moved) { this._drawTap(s); return; }
    if (dr.moved) {
      if (dr.changed) this.o.onChange && this.o.onChange(dr.type === 'furniture' ? 'furniture' : dr.type === 'obstacle' ? 'obstacles' : 'geometry');
      return;
    }
    // kliknięcie (bez przesunięcia)
    const hit = dr.type === 'pan' ? dr.hit : this.hit(dr.start);
    if (hit && hit.kind === 'dim') { this.o.onEditWall && this.o.onEditWall(hit.i); return; }
    this.sel = hit ? (hit.kind === 'wall' ? { kind: 'wall', i: hit.i, t: hit.t } : hit) : null;
    this.o.onSelect && this.o.onSelect(this.sel);
    this.dirty = true;
  }

  _dbl(s) {
    if (this.readonly) { this.fit(); return; }
    const hit = this.hit(s);
    if (hit && hit.kind === 'wall') this.o.onWallDouble && this.o.onWallDouble(hit.i, hit.t);
    else if (!hit) this.fit();
  }

  _snapVertex(room, i, w) {
    const n = room.pts.length;
    const g = this.sc > 2 ? 0.5 : this.sc > 0.8 ? 1 : 5;
    let x = this.snap ? Math.round(w.x / g) * g : w.x;
    let y = this.snap ? Math.round(w.y / g) * g : w.y;
    if (this.snap) {
      const tol = 10 / this.sc;
      for (const j of [(i - 1 + n) % n, (i + 1) % n]) {
        const q = room.pts[j];
        if (Math.abs(x - q.x) < tol) x = q.x;
        if (Math.abs(y - q.y) < tol) y = q.y;
      }
    }
    return { x, y };
  }

  _snapFurniture(room, f, x, y) {
    // dosuwanie do ścian (gdy blisko)
    const tol = 12 / this.sc + 3;
    const pts = room.pts, n = pts.length;
    const ang = ((f.rot || 0) * Math.PI) / 180;
    let res = { x, y };
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const nin = inwardNormal(pts, i);
      // połowa wymiaru mebla w kierunku normalnej ściany
      const ax = { x: Math.cos(ang), y: Math.sin(ang) }, ay = { x: -Math.sin(ang), y: Math.cos(ang) };
      const half = Math.abs(dot(ax, nin)) * f.w / 2 + Math.abs(dot(ay, nin)) * f.d / 2;
      const pr = projectToSegment(res, a, b);
      if (pr.t <= 0 || pr.t >= 1) continue;
      const dperp = dot(sub(res, a), nin);
      if (Math.abs(dperp - half) < tol) res = add(res, mul(nin, half - dperp));
    }
    return res;
  }

  // ------- rysowanie nowego kształtu -------
  startDraw() { this.drawMode = { pts: [] }; this.sel = null; this.dirty = true; }
  cancelDraw() { this.drawMode = null; this.dirty = true; }
  _drawTap(s) {
    const dm = this.drawMode;
    let w = this.toWorld(s);
    const g = this.sc > 1 ? 1 : 5;
    w = { x: Math.round(w.x / g) * g, y: Math.round(w.y / g) * g };
    if (dm.pts.length) {
      const last = dm.pts[dm.pts.length - 1];
      // przyciąganie do kąta prostego względem poprzedniego punktu
      if (Math.abs(w.x - last.x) < 14 / this.sc) w.x = last.x;
      if (Math.abs(w.y - last.y) < 14 / this.sc) w.y = last.y;
      if (dm.pts.length >= 3 && dist(w, dm.pts[0]) < 20 / this.sc) { this.o.onDrawDone && this.o.onDrawDone(dm.pts); this.drawMode = null; this.dirty = true; return; }
      const first = dm.pts[0];
      if (Math.abs(w.x - first.x) < 10 / this.sc) w.x = first.x;
      if (Math.abs(w.y - first.y) < 10 / this.sc) w.y = first.y;
    }
    dm.pts.push(w);
    this.o.onDrawPoint && this.o.onDrawPoint(dm.pts);
    this.dirty = true;
  }

  // ------- render -------
  render() {
    const g = this.ctx, dpr = this.dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = COLORS.bg;
    g.fillRect(0, 0, this.W, this.H);
    this._grid(g);
    const room = this.o.getRoom();
    if (!room) return;
    g.setTransform(dpr * this.sc, 0, 0, dpr * this.sc, dpr * this.ox, dpr * this.oy);
    const pts = room.pts;
    if (this.drawMode) { this._renderDraw(g); return; }
    // podłoga
    g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
    g.fillStyle = COLORS.roomFill; g.fill();
    if (this.showFloor) {
      const lay = this.o.getLayout();
      if (lay) {
        const key = this.o.layoutKey();
        if (key !== this.floorKey) {
          const bb = bbox(pts);
          const maxPx = Math.min(3000, Math.max(800, Math.max(bb.w, bb.h) * 4));
          this.floorImg = renderFloorCanvas(room, lay, this.o.getDecor(), maxPx);
          this.floorKey = key;
        }
        const fi = this.floorImg;
        g.drawImage(fi.canvas, fi.bb.minX, fi.bb.minY, fi.canvas.width / fi.scale, fi.canvas.height / fi.scale);
        if (this.highlightCuts) this._cuts(g, lay);
        this._startMarker(g, room, lay);
      }
    }
    // dylatacja
    const gap = (room.floor.gap || 0) / 10;
    if (gap > 0 && this.sc > 1.2 && this.showFloor) {
      const inner = insetPolygon(pts, gap);
      g.save(); g.setLineDash([4 / this.sc, 3 / this.sc]); g.strokeStyle = 'rgba(200,0,0,.5)'; g.lineWidth = 1 / this.sc;
      g.beginPath(); inner.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.stroke(); g.restore();
    }
    drawObstacles(g, room, 1 / this.sc, { wallColor: COLORS.wall });
    if (this.showFurniture) this._furniture(g, room);
    this._walls(g, room);
    this._noSkirt(g, room);
    this._openings(g, room);
    this._selection(g, room);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.showDims) this._dims(g, room);
    if (this.showDims) this._openingDims(g, room);
    this._obstacleDims(g, room);
    this._areaLabel(g, room);
  }

  _grid(g) {
    const sc = this.sc;
    let step = 10; // cm
    while (step * sc < 12) step *= step === 10 ? 5 : 2;
    const major = step * (step === 10 ? 10 : 2);
    const w0 = this.toWorld({ x: 0, y: 0 }), w1 = this.toWorld({ x: this.W, y: this.H });
    g.lineWidth = 1;
    for (const [st, col] of [[step, COLORS.grid], [major, COLORS.gridMajor]]) {
      g.strokeStyle = col;
      g.beginPath();
      for (let x = Math.floor(w0.x / st) * st; x <= w1.x; x += st) { const sx = Math.round(this.ox + x * sc) + 0.5; g.moveTo(sx, 0); g.lineTo(sx, this.H); }
      for (let y = Math.floor(w0.y / st) * st; y <= w1.y; y += st) { const sy = Math.round(this.oy + y * sc) + 0.5; g.moveTo(0, sy); g.lineTo(this.W, sy); }
      g.stroke();
    }
  }

  _walls(g, room) {
    const pts = room.pts;
    const t = room.wallThickness || 12;
    const outer = insetPolygon(pts, -t);
    g.beginPath();
    outer.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
    pts.slice().reverse().forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
    g.fillStyle = COLORS.wall;
    g.fill('evenodd');
  }

  /** Ściany bez listwy przypodłogowej: czerwona przerywana linia przy ścianie (od strony pokoju). */
  _noSkirt(g, room) {
    const list = room.noSkirt || [];
    if (!list.length || (room.mat && !room.mat.skirting)) return;
    const pts = room.pts, n = pts.length, lw = 1 / this.sc;
    g.save();
    g.strokeStyle = 'rgba(192,57,43,.85)'; g.lineWidth = 3 * lw; g.setLineDash([7 * lw, 5 * lw]);
    for (const i of list) {
      if (i >= n) continue;
      const nin = inwardNormal(pts, i), a = add(pts[i], mul(nin, 4 * lw)), b = add(pts[(i + 1) % n], mul(nin, 4 * lw));
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    }
    g.restore();
  }

  /**
   * Wymiary od okien: na ścianie z oknem łańcuch wymiarów od narożnika do okna, szerokość okna i dalej do
   * drugiego narożnika (z drzwiami na tej samej ścianie jako punktami podziału). Dla zaznaczonego otworu
   * (także drzwi) – zawsze, na każdej ścianie.
   */
  _openingDims(g, room) {
    const pts = room.pts, n = pts.length;
    const selO = this.sel && this.sel.kind === 'opening' ? room.openings.find((x) => x.id === this.sel.id) : null;
    const walls = new Set(room.openings.filter((o) => o.type === 'window').map((o) => o.wall % n));
    if (selO) walls.add(selO.wall % n);
    if (!walls.size) return;
    const k = textScale();
    g.save();
    g.font = `700 ${Math.round(11.5 * k)}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const i of walls) {
      const a = pts[i], b = pts[(i + 1) % n], L = dist(a, b);
      const d = norm(sub(b, a)), nin = inwardNormal(pts, i);
      const ops = room.openings.filter((o) => o.wall % n === i).sort((p, q) => p.at - q.at);
      const marks = [0];
      for (const o of ops) marks.push(Math.max(0, o.at), Math.min(L, o.at + o.width));
      marks.push(L);
      const off = 20 / this.sc; // linia wymiarowa w pokoju, równolegle do ściany
      const P = (x) => this.toScreen(add(add(a, mul(d, x)), mul(nin, off)));
      const sa = P(0), sb = P(L);
      g.strokeStyle = 'rgba(29,127,176,.75)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(sa.x, sa.y); g.lineTo(sb.x, sb.y); g.stroke();
      for (const x of marks) {
        const s = P(x), q = this.toScreen(add(add(a, mul(d, x)), mul(nin, off - 6 / this.sc)));
        g.beginPath(); g.moveTo(s.x + (s.x - q.x), s.y + (s.y - q.y)); g.lineTo(q.x, q.y); g.stroke();
      }
      for (let j = 0; j + 1 < marks.length; j++) {
        const x0 = marks[j], x1 = marks[j + 1], len = x1 - x0;
        if (len < 0.5) continue;
        const s0 = P(x0), s1 = P(x1);
        const px = Math.hypot(s1.x - s0.x, s1.y - s0.y);
        const txt = fmt(len, len % 1 ? 1 : 0);
        const tw = g.measureText(txt).width + 8;
        if (px < tw * 0.8) continue; // za mało miejsca na napis
        const m = { x: (s0.x + s1.x) / 2, y: (s0.y + s1.y) / 2 };
        const isOpen = j % 2 === 1; // co drugi odcinek to szerokość otworu
        const r = Math.round(8.5 * k);
        g.fillStyle = isOpen ? '#1d7fb0' : '#fff';
        g.strokeStyle = '#1d7fb0';
        g.beginPath(); g.roundRect ? g.roundRect(m.x - tw / 2, m.y - r, tw, r * 2, r) : g.rect(m.x - tw / 2, m.y - r, tw, r * 2); g.fill(); g.stroke();
        g.fillStyle = isOpen ? '#fff' : '#1d7fb0'; g.fillText(txt, m.x, m.y + 0.5);
      }
    }
    g.restore();
  }

  _openingGeom(room, o) {
    const pts = room.pts, n = pts.length;
    const a = pts[o.wall % n], b = pts[(o.wall + 1) % n];
    const d = norm(sub(b, a));
    const nin = inwardNormal(pts, o.wall % n);
    const t = room.wallThickness || 12;
    const p0 = add(a, mul(d, o.at)), p1 = add(a, mul(d, o.at + o.width));
    return { d, nin, t, p0, p1, out0: add(p0, mul(nin, -t)), out1: add(p1, mul(nin, -t)) };
  }

  _openings(g, room) {
    const lw = 1 / this.sc;
    for (const o of room.openings) {
      const G = this._openingGeom(room, o);
      // wycięcie w ścianie
      g.beginPath();
      g.moveTo(G.p0.x, G.p0.y); g.lineTo(G.p1.x, G.p1.y); g.lineTo(G.out1.x, G.out1.y); g.lineTo(G.out0.x, G.out0.y); g.closePath();
      g.fillStyle = o.type === 'window' && !o.balcony ? COLORS.openWin : COLORS.openDoor;
      g.fill();
      g.lineWidth = 1.4 * lw; g.strokeStyle = COLORS.wall;
      g.beginPath(); g.moveTo(G.p0.x, G.p0.y); g.lineTo(G.out0.x, G.out0.y); g.moveTo(G.p1.x, G.p1.y); g.lineTo(G.out1.x, G.out1.y); g.stroke();
      if (o.type === 'window') {
        g.strokeStyle = COLORS.window; g.lineWidth = 2 * lw;
        const m0 = add(G.p0, mul(G.nin, -G.t / 2)), m1 = add(G.p1, mul(G.nin, -G.t / 2));
        g.beginPath(); g.moveTo(m0.x, m0.y); g.lineTo(m1.x, m1.y);
        g.moveTo(G.p0.x, G.p0.y); g.lineTo(G.p1.x, G.p1.y);
        g.moveTo(G.out0.x, G.out0.y); g.lineTo(G.out1.x, G.out1.y); g.stroke();
      } else if (o.type === 'door') {
        const hingeAtStart = o.hinge !== 'end';
        const hp = hingeAtStart ? G.p0 : G.p1;
        const other = hingeAtStart ? G.p1 : G.p0;
        const sideN = o.swing === 'out' ? mul(G.nin, -1) : G.nin;
        const base = o.swing === 'out' ? add(hp, mul(G.nin, -G.t)) : hp;
        const otherB = o.swing === 'out' ? add(other, mul(G.nin, -G.t)) : other;
        const leafEnd = add(base, mul(sideN, o.width));
        g.strokeStyle = COLORS.door; g.lineWidth = 2.5 * lw;
        g.beginPath(); g.moveTo(base.x, base.y); g.lineTo(leafEnd.x, leafEnd.y); g.stroke();
        g.lineWidth = 1 * lw; g.setLineDash([5 * lw, 4 * lw]);
        const a0 = Math.atan2(leafEnd.y - base.y, leafEnd.x - base.x);
        const a1 = Math.atan2(otherB.y - base.y, otherB.x - base.x);
        let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
        g.beginPath(); g.arc(base.x, base.y, o.width, a0, a0 + da, da < 0); g.stroke();
        g.setLineDash([]);
        if (o.install) {
          const c = add(add(G.p0, mul(G.d, o.width / 2)), mul(G.nin, -G.t / 2));
          g.fillStyle = '#e0742b';
          g.beginPath(); g.arc(c.x, c.y, Math.max(3, 6 * lw), 0, Math.PI * 2); g.fill();
        }
      } else {
        g.strokeStyle = COLORS.door; g.lineWidth = lw; g.setLineDash([3 * lw, 3 * lw]);
        g.beginPath(); g.moveTo(G.p0.x, G.p0.y); g.lineTo(G.p1.x, G.p1.y); g.stroke(); g.setLineDash([]);
      }
    }
  }

  _furniture(g, room) {
    const lw = 1 / this.sc;
    for (const f of room.furniture) {
      g.save();
      g.translate(f.x, f.y); g.rotate(((f.rot || 0) * Math.PI) / 180);
      const def = furnitureDef(f.type);
      const col = f.color || def.color;
      g.globalAlpha = f.type === 'rug' ? 0.55 : 0.92;
      g.fillStyle = col; g.strokeStyle = 'rgba(0,0,0,.55)'; g.lineWidth = lw;
      const W = f.w, D = f.d;
      const rr = (x, y, w, h, r = 3) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); g.fill(); g.stroke(); };
      const line = (...p) => { g.beginPath(); for (let i = 0; i < p.length; i += 4) { g.moveTo(p[i], p[i + 1]); g.lineTo(p[i + 2], p[i + 3]); } g.stroke(); };
      const sinkSym = (x, w) => { g.fillStyle = '#e3e7ea'; rr(x - w / 2, -D * 0.28, w, D * 0.6, 5); g.beginPath(); g.arc(x, 0, 2.5, 0, Math.PI * 2); g.stroke(); };
      const hobSym = (x, w) => { g.fillStyle = '#26282a'; rr(x - w / 2, -D * 0.4, w, D * 0.8, 3); g.strokeStyle = 'rgba(255,255,255,.75)'; for (const [a, b, r] of [[-0.24, -0.18, 0.15], [0.24, -0.18, 0.11], [-0.24, 0.2, 0.11], [0.24, 0.2, 0.15]]) { g.beginPath(); g.arc(x + a * w, b * D, r * w, 0, Math.PI * 2); g.stroke(); } g.strokeStyle = 'rgba(0,0,0,.55)'; };
      const elev = furnElev(f);
      if (elev >= 60 || f.type === 'curtains') { // wisi na ścianie: linia przerywana, pod spodem widać podłogę i szafki dolne
        g.globalAlpha = 0.45; g.setLineDash([6 * lw, 4 * lw]); g.lineWidth = 1.4 * lw;
        if (f.type === 'k_wall_corner') { const c = Math.min(35, W * 0.6); g.beginPath(); [[-W / 2, -D / 2], [W / 2, -D / 2], [W / 2, -D / 2 + c], [-W / 2 + c, -D / 2 + c], [-W / 2 + c, D / 2], [-W / 2, D / 2]].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke(); } else rr(-W / 2, -D / 2, W, D, 1);
        g.setLineDash([]);
        if (f.type === 'k_wall' || f.type === 'k_wall_glass' || f.type === 'k_hood') line(-W / 2, -D / 2, W / 2, D / 2, W / 2, -D / 2, -W / 2, D / 2);
      } else if (f.type === 'k_corner') {
        const c = Math.min(60, W * 0.7); g.beginPath(); [[-W / 2, -D / 2], [W / 2, -D / 2], [W / 2, -D / 2 + c], [-W / 2 + c, -D / 2 + c], [-W / 2 + c, D / 2], [-W / 2, D / 2]].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke();
      } else if (f.type === 'table_round' || f.type === 'side_table' || f.type === 'pouf') {
        g.beginPath(); g.ellipse(0, 0, W / 2, D / 2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      } else if (f.type === 'plant' || f.type === 'ficus') {
        g.beginPath(); g.arc(0, 0, W / 2, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = 'rgba(255,255,255,.2)'; for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(Math.cos(i) * W / 5, Math.sin(i) * W / 5, W / 5, W / 10, i, 0, Math.PI * 2); g.fill(); }
      } else if (f.type === 'table' || f.type === 'coffee' || f.type === 'desk' || f.type === 'island') {
        rr(-W / 2, -D / 2, W, D, 4);
      } else if (f.type === 'chair' || f.type === 'chair_uph' || f.type === 'bar_stool' || f.type === 'office_chair') {
        rr(-W / 2, -D / 2, W, D, 6); g.fillStyle = 'rgba(0,0,0,.25)'; rr(-W / 2, -D / 2, W, 8, 3);
      } else {
        rr(-W / 2, -D / 2, W, D, 3);
        g.fillStyle = 'rgba(255,255,255,.35)';
        if (f.type === 'bed' || f.type === 'bed_single') {
          const pw = f.type === 'bed' ? (W - 30) / 2 : W - 20;
          rr(-W / 2 + 10, -D / 2 + 12, pw, 30, 6);
          if (f.type === 'bed') rr(10 / 2, -D / 2 + 12, pw, 30, 6);
          g.fillStyle = 'rgba(0,0,0,.08)'; rr(-W / 2 + 4, -D / 2 + 55, W - 8, D - 60, 4);
        } else if (f.type === 'sofa' || f.type === 'armchair') {
          g.fillStyle = 'rgba(0,0,0,.18)'; rr(-W / 2, -D / 2, W, 20, 3); rr(-W / 2, -D / 2, 18, D, 3); rr(W / 2 - 18, -D / 2, 18, D, 3);
        } else if (f.type === 'corner') {
          g.fillStyle = 'rgba(0,0,0,.18)'; rr(-W / 2, -D / 2, W, 20, 3); rr(-W / 2, -D / 2, 22, D, 3);
          g.clearRect && null;
        } else if (f.type === 'wardrobe' || f.type === 'dresser' || f.type === 'shelf' || f.type === 'kitchen' || f.type === 'ward_slide' || f.type === 'sideboard' || f.type === 'office_shelf') {
          g.strokeStyle = 'rgba(0,0,0,.3)';
          const k = Math.max(1, Math.round(W / 60));
          g.beginPath(); for (let i = 1; i < k; i++) { g.moveTo(-W / 2 + (W / k) * i, -D / 2); g.lineTo(-W / 2 + (W / k) * i, D / 2); } g.stroke();
          if (f.type === 'kitchen') { if (W > 120) sinkSym(W / 2 - 45, 46); if (W >= 180) hobSym(-W / 2 + 45, 56); }
        } else if (f.type === 'k_sink') sinkSym(0, Math.min(56, W - 14));
        else if (f.type === 'k_oven' || f.type === 'stove') hobSym(0, Math.min(56, W - 6));
        else if (f.type === 'k_tall' || f.type === 'k_tall_oven' || f.type === 'k_fridge' || f.type === 'fridge' || f.type === 'fridge_sbs' || f.type === 'bath_tall') { g.strokeStyle = 'rgba(0,0,0,.3)'; line(-W / 2, -D / 2, W / 2, D / 2, W / 2, -D / 2, -W / 2, D / 2); } // wysoka zabudowa
        else if (f.type === 'vanity' || f.type === 'vanity2') { g.fillStyle = '#eef5f9'; for (const x of f.type === 'vanity2' ? [-W / 4, W / 4] : [0]) rr(x - Math.min(23, W * 0.3), -D * 0.24, Math.min(46, W * 0.6), D * 0.62, 7); }
        else if (f.type === 'washer' || f.type === 'laundry') { g.beginPath(); g.arc(0, 0, Math.min(W, D) * 0.3, 0, Math.PI * 2); g.stroke(); }
        else if (f.type === 'bunk' || f.type === 'crib') { const v = f.type === 'bunk'; if (v) rr(-W / 2 + 10, -D / 2 + 10, W - 20, 30, 6); else rr(-W / 2 + 8, -D / 2 + 10, 26, D - 20, 6); }
        else if (f.type === 'bathtub' || f.type === 'tub_free') {
          g.fillStyle = '#dff1fb'; rr(-W / 2 + 8, -D / 2 + 8, W - 16, D - 16, 20);
        } else if (f.type === 'wc' || f.type === 'bidet') {
          g.fillStyle = '#eee'; g.beginPath(); g.ellipse(0, 6, W / 2 - 3, D / 2 - 12, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        } else if (f.type === 'tv') {
          g.fillStyle = '#111'; rr(-W / 2 + 15, -D / 2 + 2, W - 30, 6, 1);
        }
      }
      g.globalAlpha = 1;
      // etykieta
      const fs = 11 / this.sc;
      // podpis tylko wtedy, gdy mieści się w meblu (wąskie szafki kuchenne obok siebie), nigdy do góry nogami
      if (Math.min(W, D) * this.sc > 26 && elev < 60) {
        g.fillStyle = 'rgba(0,0,0,.7)'; g.font = `${fs}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
        if (g.measureText(def.name).width < W * 0.96) { const a = ((f.rot || 0) % 360 + 360) % 360; if (a > 90 && a <= 270) g.rotate(Math.PI); g.fillText(def.name, 0, 0); }
      }
      g.restore();
    }
  }

  _cuts(g, lay) {
    g.save();
    g.fillStyle = 'rgba(255,120,0,.25)';
    for (const pc of lay.pieces) if (pc.cut) { g.beginPath(); pc.poly.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.fill(); }
    g.restore();
  }

  _startMarker(g, room, lay) {
    const fr = lay.frame;
    const lw = 1 / this.sc;
    const gap = (room.floor.gap || 0) / 10;
    const C = add(add(fr.C, mul(fr.v, gap + 4 * lw)), mul(fr.u, gap));
    const L = Math.min(120, fr.wallLen * 0.35);
    const E = add(C, mul(fr.u, L));
    g.save();
    g.strokeStyle = '#e0742b'; g.fillStyle = '#e0742b'; g.lineWidth = 4 * lw;
    g.beginPath(); g.moveTo(C.x, C.y); g.lineTo(E.x, E.y); g.stroke();
    const hd = 14 * lw;
    const back = sub(E, mul(fr.u, hd)), side = mul(fr.v, hd * 0.6);
    g.beginPath(); g.moveTo(E.x, E.y); g.lineTo(back.x + side.x, back.y + side.y); g.lineTo(back.x - side.x, back.y - side.y); g.closePath(); g.fill();
    g.beginPath(); g.arc(C.x, C.y, 7 * lw, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.font = `bold ${9 * lw}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('S', C.x, C.y);
    g.restore();
  }

  _selection(g, room) {
    const lw = 1 / this.sc;
    const pts = room.pts, n = pts.length;
    const sel = this.sel;
    if (sel && sel.kind === 'wall') {
      const a = pts[sel.i], b = pts[(sel.i + 1) % n];
      g.strokeStyle = COLORS.wallSel; g.lineWidth = 5 * lw;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    }
    if (sel && sel.kind === 'opening') {
      const o = room.openings.find((x) => x.id === sel.id);
      if (o) {
        const G = this._openingGeom(room, o);
        g.strokeStyle = COLORS.sel; g.lineWidth = 3 * lw;
        g.beginPath(); g.moveTo(G.p0.x, G.p0.y); g.lineTo(G.p1.x, G.p1.y); g.lineTo(G.out1.x, G.out1.y); g.lineTo(G.out0.x, G.out0.y); g.closePath(); g.stroke();
      }
    }
    if (sel && sel.kind === 'furniture') {
      const f = room.furniture.find((x) => x.id === sel.id);
      if (f) {
        g.save(); g.translate(f.x, f.y); g.rotate(((f.rot || 0) * Math.PI) / 180);
        g.strokeStyle = COLORS.sel; g.lineWidth = 2.5 * lw; g.setLineDash([6 * lw, 4 * lw]);
        g.strokeRect(-f.w / 2 - 3 * lw, -f.d / 2 - 3 * lw, f.w + 6 * lw, f.d + 6 * lw);
        g.restore();
      }
    }
    if (sel && sel.kind === 'obstacle') {
      const o = (room.obstacles || []).find((x) => x.id === sel.id);
      if (o) {
        g.save(); g.strokeStyle = COLORS.sel; g.lineWidth = 2.5 * lw; g.setLineDash([6 * lw, 4 * lw]);
        if (o.type === 'pipe') for (const c of pipeCenters(o)) { g.beginPath(); g.arc(c.x, c.y, drillDia(o.dia) / 20 + 4 * lw, 0, Math.PI * 2); g.stroke(); }
        else { const r = obstacleRect(o, 3 * lw); g.beginPath(); r.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); g.stroke(); }
        g.restore();
      }
    }
    // wierzchołki
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const on = sel && sel.kind === 'vertex' && sel.i === i;
      g.fillStyle = on ? COLORS.vertex : COLORS.vertexFill;
      g.strokeStyle = COLORS.vertex; g.lineWidth = 2 * lw;
      g.beginPath(); g.arc(p.x, p.y, (on ? 9 : 6.5) * lw, 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }

  _dims(g, room) {
    const pts = room.pts, n = pts.length;
    const t = room.wallThickness || 12;
    this._labels = [];
    const k = textScale();
    const dimFont = `700 ${Math.round(14 * k)}px system-ui, sans-serif`;
    g.font = dimFont;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const L = dist(a, b);
      if (L < 1) continue;
      const nin = inwardNormal(pts, i);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const txt = `${fmt(L, L % 1 ? 1 : 0)}`;
      const tw = g.measureText(txt).width + 16;
      // odsuń etykietę dalej od ściany, jeśli nachodzi na wcześniejszą (krótkie ściany w narożnikach)
      let off = t + 24 / this.sc, s = this.toScreen(add(mid, mul(nin, -off)));
      for (let j = 1; j < 5; j++) {
        const hit = this._labels.some((o) => Math.abs(o.x - s.x) < (o.w + tw) / 2 + 6 && Math.abs(o.y - s.y) < 28 * k);
        if (!hit) break;
        off = t + (24 + 28 * k * j) / this.sc;
        s = this.toScreen(add(mid, mul(nin, -off)));
      }
      // linia wymiarowa
      const sa = this.toScreen(add(a, mul(nin, -off))), sb = this.toScreen(add(b, mul(nin, -off)));
      g.strokeStyle = 'rgba(29,79,145,.55)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(sa.x, sa.y); g.lineTo(sb.x, sb.y); g.stroke();
      for (const e of [sa, sb]) { g.beginPath(); g.arc(e.x, e.y, 2, 0, Math.PI * 2); g.fillStyle = COLORS.dim; g.fill(); }
      const isSel = this.sel && this.sel.kind === 'wall' && this.sel.i === i;
      g.fillStyle = isSel ? COLORS.wallSel : COLORS.dim;
      const r = Math.round(11.5 * k);
      g.beginPath(); g.roundRect ? g.roundRect(s.x - tw / 2, s.y - r, tw, r * 2, r) : g.rect(s.x - tw / 2, s.y - r, tw, r * 2); g.fill();
      g.fillStyle = '#fff'; g.fillText(txt, s.x, s.y + 0.5);
      // numer ściany
      if (this.sc * L > 90) {
        const sn = this.toScreen(add(mid, mul(nin, 16 / this.sc)));
        g.fillStyle = COLORS.wallNum; g.font = `700 ${Math.round(11.5 * k)}px system-ui`; g.fillText(`Ś${i + 1}`, sn.x, sn.y);
        g.font = dimFont;
      }
      this._labels.push({ i, x: s.x, y: s.y, w: tw, r });
    }
  }

  /** Odległości zaznaczonej przeszkody od dwóch najbliższych (prostopadłych) ścian – do wymiarowania rur. */
  _obstacleDims(g, room) {
    const sel = this.sel;
    if (!sel || sel.kind !== 'obstacle') return;
    const o = (room.obstacles || []).find((x) => x.id === sel.id);
    if (!o) return;
    const pts = room.pts, n = pts.length;
    const cands = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const pr = projectToSegment(o, a, b);
      if (pr.t <= 0.001 || pr.t >= 0.999) continue;
      const nin = inwardNormal(pts, i);
      const d = dot(sub(o, a), nin);
      if (d <= 0) continue;
      // krawędź przeszkody najbliższa ścianie
      let edge = 0;
      if (o.type !== 'pipe') { const ang = ((o.rot || 0) * Math.PI) / 180; const ax = { x: Math.cos(ang), y: Math.sin(ang) }, ay = { x: -Math.sin(ang), y: Math.cos(ang) }; edge = Math.abs(dot(ax, nin)) * o.w / 2 + Math.abs(dot(ay, nin)) * o.d / 2; }
      cands.push({ i, d, edge, nin, foot: pr.p, dir: norm(sub(b, a)) });
    }
    cands.sort((p, q) => p.d - q.d);
    const pick = [];
    for (const c of cands) { if (!pick.length || Math.abs(dot(c.dir, pick[0].dir)) < 0.3) pick.push(c); if (pick.length === 2) break; }
    g.save();
    g.font = '700 12px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const c of pick) {
      const from = this.toScreen(add(c.foot, mul(c.nin, 0))), to = this.toScreen(add(c.foot, mul(c.nin, c.d - c.edge)));
      g.strokeStyle = '#c0392b'; g.lineWidth = 1.5; g.setLineDash([4, 3]);
      g.beginPath(); g.moveTo(from.x, from.y); g.lineTo(to.x, to.y); g.stroke(); g.setLineDash([]);
      const txt = t("{0} cm", fmt(c.d - c.edge, (c.d - c.edge) % 1 ? 1 : 0));
      const m = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      const tw = g.measureText(txt).width + 10;
      g.fillStyle = '#c0392b'; g.beginPath(); g.roundRect ? g.roundRect(m.x - tw / 2, m.y - 9, tw, 18, 9) : g.rect(m.x - tw / 2, m.y - 9, tw, 18); g.fill();
      g.fillStyle = '#fff'; g.fillText(txt, m.x, m.y + 0.5);
    }
    g.restore();
  }

  _areaLabel(g, room) {
    const c = this.toScreen(centroid(room.pts));
    const m2 = roomArea(room);
    const txt = `${room.name} · ${fmt(m2, 2)} m²`;
    const k = textScale();
    g.font = `700 ${Math.round(14 * k)}px system-ui, sans-serif`;
    const tw = g.measureText(txt).width + 20;
    const hh = Math.round(14 * k);
    g.fillStyle = COLORS.label;
    g.beginPath(); g.roundRect ? g.roundRect(c.x - tw / 2, c.y - hh, tw, hh * 2, hh) : g.rect(c.x - tw / 2, c.y - hh, tw, hh * 2); g.fill();
    g.fillStyle = COLORS.labelText; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(txt, c.x, c.y + 0.5);
  }

  _renderDraw(g) {
    const dm = this.drawMode;
    const lw = 1 / this.sc;
    g.strokeStyle = COLORS.sel; g.fillStyle = 'rgba(224,116,43,.12)'; g.lineWidth = 3 * lw;
    if (dm.pts.length) {
      g.beginPath(); dm.pts.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      if (dm.pts.length > 2) { g.fill(); }
      g.stroke();
      dm.pts.forEach((p, i) => { g.beginPath(); g.arc(p.x, p.y, (i === 0 ? 10 : 6) * lw, 0, Math.PI * 2); g.fillStyle = i === 0 ? COLORS.sel : '#fff'; g.fill(); g.stroke(); });
    }
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.font = `700 ${Math.round(14 * textScale())}px system-ui`; g.fillStyle = COLORS.dim; g.textAlign = 'center';
    for (let i = 1; i < dm.pts.length; i++) {
      const a = dm.pts[i - 1], b = dm.pts[i];
      const s = this.toScreen({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      g.fillText(t("{0} cm", Math.round(dist(a, b))), s.x, s.y - 10);
    }
  }

  /** Eksport planu do PNG (białe tło, dopasowane). */
  exportPNG(scalePx = 2400) {
    const room = this.o.getRoom();
    const bb = bbox(room.pts);
    const pad = 80;
    const sc = Math.min(4, (scalePx - pad * 2) / Math.max(bb.w, bb.h));
    const W = Math.round(bb.w * sc + pad * 2), H = Math.round(bb.h * sc + pad * 2 + 40);
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const saved = { c: this.c, ctx: this.ctx, sc: this.sc, ox: this.ox, oy: this.oy, W: this.W, H: this.H, dpr: this.dpr, sel: this.sel };
    this.ctx = cv.getContext('2d'); this.sc = sc; this.ox = pad - bb.minX * sc; this.oy = pad - bb.minY * sc; this.W = W; this.H = H; this.dpr = 1; this.sel = null;
    withLight(() => this.render()); // dokumenty i zdjęcia planu zawsze jasne
    Object.assign(this, saved);
    this.dirty = true;
    return cv;
  }
}

export function isInside(room, p) { return pointInPolygon(p, room.pts); }
