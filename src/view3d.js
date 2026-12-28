// Widok 3D (Three.js): pojedyncze pomieszczenie lub całe mieszkanie – podłoga z ułożeniem,
// ściany z otworami, drzwi, okna, listwy, meble, dzień / wieczór, sufit i lampy w trybie spaceru.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { bbox, centroid, dist, sub, norm, inwardNormal, interiorAngle, pointInPolygon, area } from './geom.js';
import { renderFloorCanvas } from './textures.js';
import { buildFurniture, contactShadow, doorMaterials, handleMat, projUV, mergeMeshes } from './furniture3d.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { obstacleHoles, pipeCenters } from './obstacles.js';
import { skirtingSegments } from './materials.js';
import { roomSkirting } from './finishes.js';
import { decorById, furnElev } from './catalog.js';
import { img } from './assets.js';

const M = 0.01; // cm → m
const rad = (d) => ((d || 0) * Math.PI) / 180;
/** Wysokość parapetu okna (okno balkonowe sięga do podłogi). */
const winSill = (o) => (o.balcony ? 0 : o.sill || 85);
const MAX_LAMPS = 8;

let aoTex = null, skyTex = {};
function aoTexture() {
  if (aoTex) return aoTex;
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(0,0,0,0.42)'); gr.addColorStop(0.35, 'rgba(0,0,0,0.16)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
  aoTex = new THREE.CanvasTexture(c);
  aoTex.userData.shared = true;
  return aoTex;
}
function skyTexture(kind) {
  if (skyTex[kind]) return skyTex[kind];
  if (kind === 'day' && img.view) { // panorama z Blendera (łąka i drzewa)
    const t = new THREE.Texture(img.view); t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; t.needsUpdate = true;
    return (skyTex[kind] = t);
  }
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  if (kind === 'night') { gr.addColorStop(0, '#0b1020'); gr.addColorStop(0.6, '#1b2540'); gr.addColorStop(1, '#2c2a35'); }
  else { gr.addColorStop(0, '#7fb2e5'); gr.addColorStop(0.55, '#cfe3f3'); gr.addColorStop(1, '#eef0ea'); }
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  skyTex[kind] = t;
  return t;
}
/** Widok w szybie, gdy oglądamy pokój z zewnątrz (z góry): wycinek panoramy; w spacerze szybę wypełnia prawdziwe tło. */
let paneTex = null;
function paneTexture() {
  if (paneTex || !img.view) return paneTex;
  paneTex = new THREE.Texture(img.view); paneTex.colorSpace = THREE.SRGBColorSpace;
  paneTex.repeat.set(0.16, 0.24); paneTex.offset.set(0.36, 0.42); paneTex.needsUpdate = true; paneTex.userData.shared = true;
  return paneTex;
}
/** Czworokąt leżący na podłodze (punkty w cm, układ pomieszczenia), UV v=0 przy pierwszej krawędzi. */
function floorQuad(a, b, c, d, y) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([a.x * M, y, a.y * M, b.x * M, y, b.y * M, c.x * M, y, c.y * M, d.x * M, y, d.y * M], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

export class View3D {
  constructor(container, { shadows = true, quality = 'high', dark = false } = {}) {
    this.el = container;
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 2 : 1.25));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false; // cienie liczymy tylko po zmianie sceny (_shadows), nie w każdej klatce obracania
    this.shadowDirty = true;
    container.append(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.bgColor = new THREE.Color(dark ? '#1c1b1a' : '#e9e6e1');
    this.scene.background = this.bgColor;
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 300);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.addEventListener('change', () => { this.needs = true; });
    this.root = new THREE.Group();
    this.scene.add(this.root);
    // światła
    this.hemi = new THREE.HemisphereLight('#ffffff', '#cfc4b6', 0.55);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff4e6', 1.45);
    this.sun.castShadow = shadows;
    this.sun.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
    // lampy (stała liczba świateł = brak przekompilowania shaderów)
    this.lamps = [];
    for (let i = 0; i < MAX_LAMPS; i++) {
      const l = new THREE.PointLight('#ffd6a3', 0, 0, 2);
      l.visible = false; this.scene.add(l); this.lamps.push(l);
    }
    this.paneMat = new THREE.MeshBasicMaterial({ color: '#ffffff', map: paneTexture(), toneMapped: false });
    this.lighting = 'day';
    this.mode = 'orbit';
    this.walls = []; this.floors = []; this.ceilings = []; this.pendants = [];
    this.maxTex = Math.min(4096, this.renderer.capabilities.maxTextureSize || 2048);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    this._tapHandler();
    // płynność: gdy telefon nie nadąża podczas obracania, rozdzielczość schodzi stopniami (min. 1×)
    this.pr = this.renderer.getPixelRatio();
    let last = 0, slow = 0, frames = 0;
    const loop = (now) => {
      this.raf = requestAnimationFrame(loop);
      const ch = this.controls.update();
      if ((this.needs || ch || this.anim) && !this.compiling) {
        this._fitNear(); this._cutaway(); this._shadows(); this.renderer.render(this.scene, this.camera); this.needs = false;
        const dt = now - last;
        if (last && dt < 250) {
          frames++; if (dt > 30) slow++;
          if (frames >= 40) {
            if (slow > 24 && this.pr > 1) { this.pr = Math.max(1, this.pr - 0.25); this.renderer.setPixelRatio(this.pr); this.resize(); }
            frames = 0; slow = 0;
          }
        }
        last = now;
      } else last = 0;
      if (this.anim) this.anim();
    };
    loop(performance.now());
  }

  /** Bliska płaszczyzna kamery rośnie z odległością oglądania – dokładniejsza głębia, bez migotania z daleka. */
  _fitNear() {
    const near = this.mode === 'walk' ? 0.05 : Math.min(1, Math.max(0.05, this.camera.position.distanceTo(this.controls.target) * 0.03));
    if (Math.abs(near - this.camera.near) > near * 0.1) { this.camera.near = near; this.camera.updateProjectionMatrix(); }
  }

  resize() {
    const r = this.el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    this.renderer.setSize(r.width, r.height, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = r.width / r.height;
    this.camera.updateProjectionMatrix();
    this.needs = true;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this._clear();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  setDark(dark) { this.bgColor.set(dark ? '#1c1b1a' : '#e9e6e1'); this._applyBackground(); }

  _clear() {
    const done = new Set();
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          if (!m.userData || !m.userData.own || done.has(m)) continue;
          done.add(m); if (m.map && !m.map.userData.shared) m.map.dispose(); m.dispose();
        }
      }
    });
    this.root.clear();
    this.walls = []; this.floors = []; this.ceilings = []; this.pendants = []; this.lampSpots = [];
  }

  /** Jedno pomieszczenie. */
  build(room, layout, decorId, opts = {}) {
    this.buildScene([{ room, layout, decorId }], { ...opts, focus: room });
  }

  /**
   * Scena z wielu pomieszczeń. items: [{room, layout, decorId, pos?, halfWalls?: Set, skipOpenings?: Set, thresholds?: [{o, color}]}]
   */
  buildScene(items, opts = {}) {
    this._clear();
    this.items = items;
    this.doorColor = opts.doorColor || null; // kolor drzwi z zamówienia (wspólny dla zlecenia)
    this.doorStyle = opts.doorStyle || null; // wygląd skrzydła z zamówienia (ryflowane, przeszklone…)
    let all = [];
    let maxH = 0;
    this.lampSpots = [];
    items.forEach((it, idx) => {
      const r = this._addRoom(it, opts, idx);
      all = all.concat(r.worldPts);
      maxH = Math.max(maxH, (it.room.height || 260) * M);
    });
    const bb = bbox(all);
    const c = { x: bb.minX + bb.w / 2, y: bb.minY + bb.h / 2 };
    const span = Math.max(bb.w, bb.h) * M;
    // słońce: od okna pomieszczenia głównego
    const focus = items.find((i) => i.room === opts.focus) || items[0];
    const win = (focus.room.openings || []).find((o) => o.type === 'window');
    let sunDir = new THREE.Vector3(-0.6, 1, -0.4);
    if (win) {
      const nin = inwardNormal(focus.room.pts, win.wall);
      const w = this._dirW(focus, nin);
      sunDir = new THREE.Vector3(-w.x * 1.2, 1.1, -w.y * 1.2);
    }
    sunDir.normalize();
    this.sun.position.set(c.x * M + sunDir.x * span * 1.5, sunDir.y * span * 1.5 + maxH, c.y * M + sunDir.z * span * 1.5);
    this.sun.target.position.set(c.x * M, 0, c.y * M);
    const sc = this.sun.shadow.camera;
    sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.near = 0.1; sc.far = span * 5 + 10;
    sc.updateProjectionMatrix();
    this.center = new THREE.Vector3(c.x * M, 0, c.y * M);
    this.span = span;
    this.H = maxH;
    // wejście w trybie spaceru: drzwi główne pomieszczenia głównego
    this.entry = null;
    const fr = focus.room, pts = fr.pts, n = pts.length;
    const doors = (fr.openings || []).filter((o) => o.type !== 'window');
    const md = doors.find((o) => o.main) || doors[0];
    if (md) {
      const a = pts[md.wall], b = pts[(md.wall + 1) % n];
      const d = norm(sub(b, a)), nin = inwardNormal(pts, md.wall);
      const px = a.x + d.x * (md.at + md.width / 2) + nin.x * 70, py = a.y + d.y * (md.at + md.width / 2) + nin.y * 70;
      if (pointInPolygon({ x: px, y: py }, pts)) {
        const pw = this._ptW(focus, { x: px, y: py }), nw = this._dirW(focus, nin);
        this.entry = { pos: new THREE.Vector3(pw.x * M, 1.6, pw.y * M), yaw: Math.atan2(nw.y, nw.x) };
      }
    }
    if (!this.entry) {
      const cc = this._ptW(focus, centroid(fr.pts));
      this.entry = { pos: new THREE.Vector3(cc.x * M, 1.6, cc.y * M), yaw: 0 };
    }
    const sceneKey = items.map((i) => i.room.id).join(',');
    if (this.lastSceneKey !== sceneKey) { this.walkPos = null; this.lastSceneKey = sceneKey; this._orbitInit = false; }
    this._applyLighting();
    if (!opts.keepCamera) this.setMode(this.mode, true);
    this.needs = true;
    // shadery kompilują się w tle (równolegle, gdy przeglądarka to umie) – pierwsze otwarcie 3D nie zamraża ekranu
    // Własna wersja renderer.compileAsync(): three.js w swojej pętli (setTimeout) rzuca błąd, gdy materiał zniknie
    // w trakcie (przebudowa sceny → brak currentProgram) – obietnica wtedy wisi i 3D przestaje się rysować.
    // Bez KHR_parallel_shader_compile czekanie nic nie daje (kompilacja i tak idzie od razu) – wtedy od razu rysujemy.
    if (!this._compiled) {
      this._compiled = true;
      const r = this.renderer;
      let mats = null;
      try { if (r.extensions?.has?.('KHR_parallel_shader_compile')) mats = r.compile(this.scene, this.camera); } catch { mats = null; }
      if (mats instanceof Set && mats.size) {
        this.compiling = true;
        const t0 = Date.now();
        const tick = () => {
          try { for (const m of mats) { const p = r.properties.get(m)?.currentProgram; if (!p || p.isReady()) mats.delete(m); } } catch { mats.clear(); }
          if (!mats.size || Date.now() - t0 > 4000) { this.compiling = false; this.needs = true; this.shadowDirty = true; } // bezpiecznik: najwyżej 4 s
          else setTimeout(tick, 10);
        };
        tick();
      }
    }
  }

  _ptW(it, p) { const s = it.pos || { x: 0, y: 0, rot: 0 }; const a = rad(s.rot), c = Math.cos(a), si = Math.sin(a); return { x: p.x * c - p.y * si + s.x, y: p.x * si + p.y * c + s.y }; }
  _dirW(it, p) { const s = it.pos || { rot: 0 }; const a = rad(s.rot), c = Math.cos(a), si = Math.sin(a); return { x: p.x * c - p.y * si, y: p.x * si + p.y * c }; }

  _addRoom(it, opts, idx) {
    const { room, layout, decorId } = it;
    const pts = room.pts;
    const bb = bbox(pts);
    const H = (room.height || 260) * M;
    const own = (m) => { m.userData.own = true; return m; };
    const grp = new THREE.Group();
    const pos = it.pos || { x: 0, y: 0, rot: 0 };
    grp.position.set(pos.x * M, 0, pos.y * M);
    grp.rotation.y = -rad(pos.rot);
    this.root.add(grp);
    grp.updateMatrixWorld(true);
    const yEps = idx * 0.0004; // drobne przesunięcie – brak migotania na styku pomieszczeń
    // ---- podłoga
    const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x * M, -p.y * M)));
    for (const hp of obstacleHoles(room)) shape.holes.push(new THREE.Path(hp.map((p) => new THREE.Vector2(p.x * M, -p.y * M))));
    const fg = new THREE.ShapeGeometry(shape);
    fg.rotateX(-Math.PI / 2);
    const P = fg.attributes.position;
    const uv = new Float32Array(P.count * 2);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i) / M, y = P.getZ(i) / M;
      uv[i * 2] = (x - bb.minX) / bb.w;
      uv[i * 2 + 1] = 1 - (y - bb.minY) / bb.h;
    }
    fg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    let floorMat;
    const dec = decorById(decorId);
    if (layout) {
      const fc = renderFloorCanvas(room, layout, decorId, this.items.length > 1 ? Math.min(this.maxTex, 2048) : this.maxTex, { light: false });
      const tex = new THREE.CanvasTexture(fc.canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
      tex.generateMipmaps = true;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      // fugi, fazy i słoje jako relief (bumpMap z tej samej tekstury); zwykły materiał – lakier (clearcoat)
      // na całej podłodze kosztował telefon za dużo; połysk daje niższa szorstkość i odbicie otoczenia
      floorMat = own(new THREE.MeshStandardMaterial({
        map: tex, bumpMap: tex, bumpScale: dec.stone ? 0.6 : 1.1, roughness: dec.stone ? 0.36 : 0.48, metalness: 0, envMapIntensity: 0.85,
      }));
    } else floorMat = own(new THREE.MeshStandardMaterial({ color: '#cccccc' }));
    const floor = new THREE.Mesh(fg, floorMat);
    floor.position.y = yEps;
    floor.receiveShadow = true;
    floor.userData.floor = true;
    grp.add(floor);
    this.floors.push(floor);
    // strop pod pomieszczeniem
    const slab = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.15, bevelEnabled: false }), own(new THREE.MeshStandardMaterial({ color: '#8f8a82' })));
    // płyta 6 mm pod podłogą: przy 0,1 mm z oddali przebijała szarymi łatami przez panele (za mała dokładność głębi)
    slab.rotation.x = -Math.PI / 2; slab.position.y = -0.156;
    grp.add(slab);
    // sufit (widoczny w trybie spaceru)
    const ceil = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), own(new THREE.MeshStandardMaterial({ color: '#f7f6f3', roughness: 0.95, side: THREE.BackSide })));
    ceil.position.y = H; ceil.visible = false;
    grp.add(ceil); this.ceilings.push(ceil);

    // ---- ściany
    const wallMat = own(new THREE.MeshStandardMaterial({ color: room.wallColor || '#efebe4', roughness: 0.92 }));
    const capMat = own(new THREE.MeshStandardMaterial({ color: '#5c5953', roughness: 0.9 }));
    const mats = [wallMat, wallMat, capMat, wallMat, wallMat, wallMat];
    // przesunięcie głębi zamiast odstępu w milimetrach – cień przy ścianie nie miga przy obracaniu
    const aoMat = own(new THREE.MeshBasicMaterial({ map: aoTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    const n = pts.length;
    const T = room.wallThickness || 12;
    const aoGrp = new THREE.Group();
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      const L = dist(a, b);
      if (L < 0.5) continue;
      const tw = it.halfWalls && it.halfWalls.has(i) ? T / 2 - 0.3 : T; // ściana działowa: połowa z każdej strony
      const d = norm(sub(b, a));
      const nin = inwardNormal(pts, i);
      const out = { x: -nin.x, y: -nin.y };
      const angA = interiorAngle(pts, i), angB = interiorAngle(pts, (i + 1) % n);
      const ext = (ang) => (ang < 179 ? Math.min(3, Math.tan((Math.PI - (ang * Math.PI) / 180) / 2)) * tw : 0);
      const e0 = ext(angA), e1 = ext(angB);
      const group = new THREE.Group();
      const ops = (room.openings || []).filter((o) => o.wall === i).sort((p, q) => p.at - q.at);
      const parts = [];
      let x = -e0;
      for (const o of ops) {
        const s = Math.max(0, o.at), e = Math.min(L, o.at + o.width);
        if (s - x > 0.1) parts.push([x, s, 0, room.height]);
        const top = o.type === 'window' ? winSill(o) + (o.height || 150) : (o.height || 205);
        if (room.height - top > 0.5) parts.push([s, e, top, room.height]);
        if (o.type === 'window' && winSill(o) > 0.5) parts.push([s, e, 0, winSill(o)]);
        x = Math.max(x, e);
      }
      if (L + e1 - x > 0.1) parts.push([x, L + e1, 0, room.height]);
      for (const [x0, x1, y0, y1] of parts) {
        const m = new THREE.Mesh(new THREE.BoxGeometry((x1 - x0) * M, (y1 - y0) * M, tw * M), mats);
        const cx = a.x + d.x * (x0 + x1) / 2 + out.x * tw / 2;
        const cy = a.y + d.y * (x0 + x1) / 2 + out.y * tw / 2;
        m.position.set(cx * M, ((y0 + y1) / 2) * M, cy * M);
        m.rotation.y = -Math.atan2(d.y, d.x);
        m.castShadow = true; m.receiveShadow = true;
        group.add(m);
      }
      for (const o of ops) this._opening(group, room, o, a, d, nin, tw, it.skipOpenings && it.skipOpenings.has(o.id));
      // przyciemnienie podłogi przy ścianie (ambient occlusion)
      if (this.quality !== 'low' || this.items.length < 4) {
        const w = 22;
        const ao = new THREE.Mesh(floorQuad(a, b, { x: b.x + nin.x * w, y: b.y + nin.y * w }, { x: a.x + nin.x * w, y: a.y + nin.y * w }, yEps + 0.0015), aoMat);
        ao.castShadow = false;
        aoGrp.add(ao);
      }
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const mw = this._ptW(it, mid), ow = this._dirW(it, out);
      // ściana z otworami, ościeżnicami i skrzydłami = kilka brył (po jednej na materiał) zamiast kilkudziesięciu
      const wg = mergeMeshes(group);
      wg.userData = { out: new THREE.Vector3(ow.x, 0, ow.y), center: new THREE.Vector3(mw.x * M, H / 2, mw.y * M) };
      grp.add(wg);
      this.walls.push(wg);
    }
    if (aoGrp.children.length) {
      const aoM = mergeMeshes(aoGrp);
      aoM.traverse((o) => { if (o.isMesh) { o.renderOrder = 1; o.receiveShadow = false; } });
      grp.add(aoM);
    }
    // progi w przejściach między pomieszczeniami
    for (const th of it.thresholds || []) {
      const o = th.o;
      const a = pts[o.wall % n], b = pts[(o.wall + 1) % n];
      const d = norm(sub(b, a)), nin = inwardNormal(pts, o.wall % n);
      const tw = (th.depth || T);
      const m = new THREE.Mesh(new THREE.BoxGeometry(o.width * M, th.continuous ? 0.004 : 0.008, (tw + 2) * M),
        own(new THREE.MeshStandardMaterial({ color: th.color, roughness: th.continuous ? 0.6 : 0.35, metalness: th.continuous ? 0 : 0.6 })));
      const cx = a.x + d.x * (o.at + o.width / 2) - nin.x * tw / 2, cy = a.y + d.y * (o.at + o.width / 2) - nin.y * tw / 2;
      m.position.set(cx * M, 0.002, cy * M);
      m.rotation.y = -Math.atan2(d.y, d.x);
      m.receiveShadow = true;
      grp.add(m);
    }
    // ---- listwy przypodłogowe
    if (opts.skirting !== false) {
      const sk = roomSkirting(room); // model i kolor listwy z okna Kolory i wykończenie
      const skH = sk.h / 1000;
      const skMat = own(new THREE.MeshStandardMaterial({ color: sk.hex, roughness: 0.6 }));
      const skGrp = new THREE.Group();
      for (const s of skirtingSegments(room)) {
        const a = pts[s.wall], b = pts[(s.wall + 1) % n];
        const d = norm(sub(b, a));
        const nin = inwardNormal(pts, s.wall);
        const len = s.len;
        const m = new THREE.Mesh(new THREE.BoxGeometry(len * M, skH, 0.015), skMat);
        const cx = a.x + d.x * (s.from + len / 2) + nin.x * 0.75;
        const cy = a.y + d.y * (s.from + len / 2) + nin.y * 0.75;
        m.position.set(cx * M, skH / 2, cy * M);
        m.rotation.y = -Math.atan2(d.y, d.x);
        m.castShadow = false; m.receiveShadow = true;
        skGrp.add(m);
      }
      if (skGrp.children.length) grp.add(mergeMeshes(skGrp));
    }
    // ---- przeszkody: słupy, kominy, zabudowa, rury
    for (const o of room.obstacles || []) {
      if (o.type === 'pipe') {
        const pipeMat = own(new THREE.MeshStandardMaterial({ color: '#c9ccd0', roughness: 0.35, metalness: 0.7 }));
        const rosMat = own(new THREE.MeshStandardMaterial({ color: '#f4f2ee', roughness: 0.5 }));
        for (const c of pipeCenters(o)) {
          const r = Math.max(0.6, (o.dia || 16) / 20);
          const p = new THREE.Mesh(new THREE.CylinderGeometry(r * M, r * M, 0.35, 12), pipeMat);
          p.position.set(c.x * M, 0.175 + yEps, c.y * M); p.castShadow = true;
          const ros = new THREE.Mesh(new THREE.CylinderGeometry(r * M * 2.6, r * M * 2.8, 0.006, 20), rosMat);
          ros.position.set(c.x * M, 0.003 + yEps, c.y * M);
          grp.add(p, ros);
        }
        continue;
      }
      const hgt = o.type === 'fixed' ? 88 : (room.height || 260);
      const box = new THREE.Mesh(new THREE.BoxGeometry(o.w * M, hgt * M, o.d * M), o.type === 'fixed' ? own(new THREE.MeshStandardMaterial({ color: '#e9e6e0', roughness: 0.7 })) : wallMat);
      box.position.set(o.x * M, (hgt / 2) * M, o.y * M);
      box.rotation.y = -((o.rot || 0) * Math.PI) / 180;
      box.castShadow = true; box.receiveShadow = true;
      grp.add(box);
    }
    // ---- meble
    if (opts.furniture !== false) {
      // wszystkie meble pokoju w jednej grupie: po scaleniu jedna bryła na materiał, a nie na każdy mebel
      const all = new THREE.Group(), soft = new THREE.Group(), softM = new Map();
      for (const f of room.furniture || []) {
        const g = buildFurniture(f);
        g.position.set(f.x * M, yEps + furnElev(f) * M, f.y * M);
        g.rotation.y = -((f.rot || 0) * Math.PI) / 180;
        const cs = contactShadow(f);
        if (cs) {
          const k = cs.material.opacity;
          if (softM.has(k)) { cs.material.dispose(); cs.material = softM.get(k); } else softM.set(k, cs.material);
          const h = new THREE.Group(); h.position.copy(g.position); h.rotation.copy(g.rotation); h.add(cs); soft.add(h);
        }
        all.add(g);
        if (g.userData.lamp) { const lp = this._ptW(it, f); this.lampSpots.push({ x: lp.x * M, y: g.userData.lamp.y, z: lp.y * M, power: 4 }); }
      }
      grp.add(mergeMeshes(all));
      const sm = mergeMeshes(soft);
      sm.children.forEach((m) => { m.renderOrder = 1; m.receiveShadow = false; });
      grp.add(sm);
    }
    // ---- lampa sufitowa (wisząca)
    const cc = centroid(pts);
    const pend = new THREE.Group();
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.55, 6), own(new THREE.MeshStandardMaterial({ color: '#222' })));
    cord.position.y = H - 0.275;
    const shadeM = own(new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }));
    const shadeMesh = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.16, 28, 1, true), shadeM);
    shadeMesh.position.y = H - 0.6;
    const bulbM = own(new THREE.MeshStandardMaterial({ color: '#fff4dd', emissive: '#ffd9a0', emissiveIntensity: 0.2 }));
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 16, 12), bulbM);
    bulb.position.y = H - 0.67;
    pend.add(cord, shadeMesh, bulb);
    pend.position.set(cc.x * M, 0, cc.y * M);
    pend.visible = false;
    pend.userData.bulb = bulbM;
    grp.add(pend); this.pendants.push(pend);
    const pw = this._ptW(it, cc);
    this.lampSpots.unshift({ x: pw.x * M, y: H - 0.72, z: pw.y * M, power: 2.5 + (area(pts) / 1e4) * 0.32 });
    return { worldPts: pts.map((p) => this._ptW(it, p)) };
  }

  _opening(group, room, o, a, d, nin, t, skip = false) {
    const rotY = -Math.atan2(d.y, d.x);
    const own = (m) => { m.userData.own = true; return m; };
    const frameMat = own(new THREE.MeshStandardMaterial({ color: o.type === 'window' ? '#f7f7f5' : (o.frameColor || '#f2efe8'), roughness: 0.5 }));
    const place = (mesh, along, up, inward) => {
      const px = a.x + d.x * along + nin.x * inward;
      const py = a.y + d.y * along + nin.y * inward;
      mesh.position.set(px * M, up * M, py * M);
      mesh.rotation.y = rotY;
      mesh.castShadow = true; mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    const B = (w, h, dd, mat) => { mat.userData.own = true; return new THREE.Mesh(new THREE.BoxGeometry(w * M, h * M, dd * M), mat); };
    const fw = 5;
    if (o.type === 'window') {
      const sill = winSill(o), hh = o.height || 150;
      place(B(o.width, fw, 7, frameMat), o.at + o.width / 2, sill + fw / 2, -t / 2);
      place(B(o.width, fw, 7, frameMat), o.at + o.width / 2, sill + hh - fw / 2, -t / 2);
      place(B(fw, hh, 7, frameMat), o.at + fw / 2, sill + hh / 2, -t / 2);
      place(B(fw, hh, 7, frameMat), o.at + o.width - fw / 2, sill + hh / 2, -t / 2);
      if (o.width > 90) place(B(fw * 0.8, hh, 7, frameMat), o.at + o.width / 2, sill + hh / 2, -t / 2);
      const glass = new THREE.MeshPhysicalMaterial({ color: '#cfe8f7', transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0, depthWrite: false });
      const gm = place(B(o.width - fw, hh - fw, 1, glass), o.at + o.width / 2, sill + hh / 2, -t / 2);
      gm.castShadow = false;
      const pane = place(new THREE.Mesh(new THREE.BoxGeometry((o.width - fw) * M, (hh - fw) * M, 0.004), this.paneMat), o.at + o.width / 2, sill + hh / 2, -t / 2 - 1.5);
      pane.castShadow = false;
      if (!o.balcony) place(B(o.width + 10, 2.5, t * 0.5 + 6, new THREE.MeshStandardMaterial({ color: '#ecebe8', roughness: 0.4 })), o.at + o.width / 2, sill - 1.25, (6 - t * 0.5) / 2 + 0.01);
    } else if (!skip) {
      const hh = o.height || 205;
      const col = o.frameColor || this.doorColor || '#f2efe8';
      const st = this.doorStyle || { style: 'flat', glass: 'none', handle: 'chrome', wood: false };
      const dm = doorMaterials(col, st.wood);
      // materiały ze wspólnej pamięci – bez oznaczania „own” (nie są zwalniane przy przebudowie)
      const S = (w, h, dd, mat) => { const geo = new THREE.BoxGeometry(w * M, h * M, dd * M); if (mat.userData.uvs) projUV(geo, mat.userData.uvs, mat.userData.vertical); return new THREE.Mesh(geo, mat); };
      // ościeżnica regulowana: węgarki w grubości muru + opaski po obu stronach ściany
      const jw = 3, op = 7, opT = 1.2;
      place(S(jw, hh, t + 1, dm.leaf), o.at - jw / 2 + 1, hh / 2, -t / 2);
      place(S(jw, hh, t + 1, dm.leaf), o.at + o.width + jw / 2 - 1, hh / 2, -t / 2);
      place(S(o.width + jw * 2 - 2, jw, t + 1, dm.leaf), o.at + o.width / 2, hh + jw / 2 - 1, -t / 2);
      for (const inw of [opT / 2 + 0.05, -t - opT / 2 - 0.05]) {
        place(S(op, hh + op - 2, opT, dm.leaf), o.at - op / 2 + 1 - jw + 2, (hh + op - 2) / 2, inw);
        place(S(op, hh + op - 2, opT, dm.leaf), o.at + o.width + op / 2 - 1 + jw - 2, (hh + op - 2) / 2, inw);
        place(S(o.width + 2 * op + 2 * jw - 6, op, opT, dm.leaf), o.at + o.width / 2, hh + op / 2 - 2 + jw - 1, inw);
      }
      if (o.type === 'door') {
        const leafW = o.width - 2, leafH = hh - 2;
        const leafCol = o.leafColor && o.leafColor !== col ? doorMaterials(o.leafColor, st.wood) : dm;
        const hingeEnd = o.hinge === 'end';
        const leaf = this._doorLeaf(leafW * M, leafH * M, 0.04, st, leafCol, hingeEnd);
        const pivot = new THREE.Group();
        const hingeAlong = hingeEnd ? o.at + o.width - 1 : o.at + 1;
        const side = o.swing === 'out' ? -1 : 1;
        const inward = side > 0 ? 2 : -t - 2;
        pivot.position.set((a.x + d.x * hingeAlong + nin.x * inward) * M, 0, (a.y + d.y * hingeAlong + nin.y * inward) * M);
        pivot.rotation.y = rotY;
        leaf.position.set((hingeEnd ? -leafW / 2 : leafW / 2) * M, (leafH / 2 + 0.5) * M, 0);
        const inner = new THREE.Group();
        inner.add(leaf);
        const sgn = (hingeEnd ? 1 : -1) * side;
        inner.rotation.y = sgn * (Math.PI / 180) * 30;
        pivot.add(inner);
        group.add(pivot);
      }
    }
  }

  /**
   * Skrzydło drzwi (metry, środek w (0,0,0), grubość wzdłuż Z): gładkie, ryflowane, ramiakowe albo przeszklone,
   * z klamką na rozecie, szyldem na klucz i zawiasami. hingeEnd – zawiasy po stronie −X (skrzydło od zawiasu w −X).
   */
  _doorLeaf(w, h, T, st, dm, hingeEnd) {
    const g = new THREE.Group();
    const bx = (bw, bh, bd, x, y, z, m) => {
      const geo = new THREE.BoxGeometry(bw, bh, bd);
      if (m.userData.uvs) projUV(geo, m.userData.uvs, m.userData.vertical);
      const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; g.add(mesh); return mesh;
    };
    if (st.glass === 'none') {
      bx(w, h, T, 0, 0, 0, dm.leaf);
      if (st.style === 'hgroove') {
        const n = Math.max(5, Math.round(h / 0.17));
        for (let i = 1; i < n; i++) bx(w + 0.0005, 0.0035, T + 0.0012, 0, -h / 2 + (h * i) / n, 0, dm.groove);
      } else if (st.style === 'vgroove') {
        const n = Math.max(3, Math.round(w / 0.16));
        for (let i = 1; i < n; i++) bx(0.0035, h - 0.24, T + 0.0012, -w / 2 + (w * i) / n, 0, 0, dm.groove);
      } else if (st.style === 'panels') {
        const m = 0.1, pw = w - 2 * m;
        const ph1 = h * 0.36, ph2 = h - 3 * m - ph1;
        for (const [ph, cy] of [[ph1, h / 2 - m - ph1 / 2], [ph2, -h / 2 + m + ph2 / 2]]) {
          bx(pw + 0.02, ph + 0.02, T + 0.002, 0, cy, 0, dm.groove);
          bx(pw, ph, T + 0.012, 0, cy, 0, dm.leaf);
        }
      }
    } else {
      // konstrukcja ramowa z szybą
      const sw = 0.11, rt = 0.12, rbH = st.glass === 'full' ? 0.18 : 0.12;
      for (const s of [-1, 1]) bx(sw, h, T, s * (w / 2 - sw / 2), 0, 0, dm.leaf);
      bx(w - 2 * sw, rt, T, 0, h / 2 - rt / 2, 0, dm.leaf);
      bx(w - 2 * sw, rbH, T, 0, -h / 2 + rbH / 2, 0, dm.leaf);
      const iw = w - 2 * sw, top = h / 2 - rt, bot = -h / 2 + rbH;
      let gTop = top, gBot = bot;
      if (st.glass === 'part') {
        const glassH = (top - bot) * 0.42, mid = 0.1;
        gBot = top - glassH;
        bx(iw, mid, T, 0, gBot - mid / 2, 0, dm.leaf);
        const pBot = bot, pTop = gBot - mid;
        bx(iw, pTop - pBot, T * 0.75, 0, (pTop + pBot) / 2, 0, dm.leaf);
        if (st.style === 'hgroove') for (let i = 1; i < 4; i++) bx(iw, 0.0035, T * 0.75 + 0.0012, 0, pBot + ((pTop - pBot) * i) / 4, 0, dm.groove);
      }
      bx(iw, gTop - gBot, 0.006, 0, (gTop + gBot) / 2, 0, dm.glass).castShadow = false;
      // listwy przyszybowe
      for (const zs of [-1, 1]) {
        for (const yy of [gTop - 0.006, gBot + 0.006]) bx(iw, 0.012, 0.012, 0, yy, zs * 0.009, dm.leaf);
        for (const s of [-1, 1]) bx(0.012, gTop - gBot, 0.012, s * (iw / 2 - 0.006), (gTop + gBot) / 2, zs * 0.009, dm.leaf);
      }
    }
    // klamka, szyld, zawiasy
    const hm = handleMat(st.handle);
    const hx = hingeEnd ? -(w / 2 - 0.065) : w / 2 - 0.065;
    const toHinge = hingeEnd ? 1 : -1;
    const hy = 1.02 - (h / 2 + 0.005);
    for (const zs of [-1, 1]) {
      const z0 = zs * T / 2;
      const ros = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.008, 28), hm); ros.rotation.x = Math.PI / 2; ros.position.set(hx, hy, z0 + zs * 0.004); g.add(ros);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.05, 14), hm); neck.rotation.x = Math.PI / 2; neck.position.set(hx, hy, z0 + zs * 0.03); g.add(neck);
      const lever = new THREE.Mesh(new RoundedBoxGeometry(0.135, 0.019, 0.022, 3, 0.008), hm); lever.position.set(hx + toHinge * 0.06, hy, z0 + zs * 0.055); lever.castShadow = true; g.add(lever);
      const key = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.006, 24), hm); key.rotation.x = Math.PI / 2; key.position.set(hx, hy - 0.09, z0 + zs * 0.003); g.add(key);
      const hole = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, 0.002), handleMat('black')); hole.position.set(hx, hy - 0.09, z0 + zs * 0.0065); g.add(hole);
    }
    const hingeX = hingeEnd ? w / 2 + 0.004 : -w / 2 - 0.004;
    for (const yy of [h / 2 - 0.22, -h / 2 + 0.22]) {
      const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.1, 12), hm); hg.position.set(hingeX, yy, 0); g.add(hg);
    }
    return mergeMeshes(g);
  }

  /** Dzień / wieczór. */
  setLighting(kind) { this.lighting = kind; this._applyLighting(); }
  _applyLighting() {
    const night = this.lighting === 'evening';
    this.hemi.intensity = night ? 0.06 : 0.55;
    this.hemi.color.set(night ? '#8ea2c8' : '#ffffff');
    this.sun.intensity = night ? 0 : 1.45;
    this.sun.visible = !night;
    this.scene.environmentIntensity = night ? 0.07 : 0.5;
    this.renderer.toneMappingExposure = night ? 1.15 : 1;
    const spots = (this.lampSpots || []).slice(0, MAX_LAMPS);
    this.lamps.forEach((l, i) => {
      const s = spots[i];
      l.visible = !!(night && s);
      if (s) { l.position.set(s.x, s.y, s.z); l.intensity = s.power; }
    });
    for (const p of this.pendants) p.userData.bulb.emissiveIntensity = night ? 3 : 0.2;
    this.shadowDirty = true;
    this._applyBackground();
    this.needs = true;
  }
  _applyBackground() {
    const night = this.lighting === 'evening';
    this.paneMat.visible = this.mode !== 'walk';
    this.paneMat.color.set(night ? '#16203a' : '#ffffff');
    if (this.mode === 'walk') this.scene.background = skyTexture(night ? 'night' : 'day');
    else this.scene.background = night ? new THREE.Color('#15171d') : this.bgColor;
    this.needs = true;
  }

  /** Chowa ściany zasłaniające widok (domek dla lalek); w spacerze pokazuje sufit i lampy. */
  _cutaway() {
    const inside = this.mode === 'walk';
    for (const c of this.ceilings) c.visible = inside;
    for (const p of this.pendants) p.visible = inside;
    if (!this.walls.length) return;
    const cam = this.camera.position;
    for (const w of this.walls) {
      if (inside) { w.visible = true; continue; }
      const toCam = cam.clone().sub(w.userData.center);
      toCam.y = 0;
      w.visible = toCam.dot(w.userData.out) < 0.2;
    }
  }

  /** Odświeża cienie, gdy zmieniła się scena, światło albo to, które ściany i lampy są widoczne. */
  _shadows() {
    let sig = '';
    for (const l of [this.walls, this.ceilings, this.pendants]) { for (const o of l) sig += o.visible ? 1 : 0; sig += '|'; }
    if (this.shadowDirty || sig !== this.shadowSig) { this.renderer.shadowMap.needsUpdate = true; this.shadowDirty = false; this.shadowSig = sig; }
  }

  setMode(mode, reset = false) {
    this.mode = mode;
    const c = this.center || new THREE.Vector3();
    const span = this.span || 5;
    const ctl = this.controls;
    ctl.enablePan = mode !== 'walk';
    ctl.enableZoom = mode !== 'walk';
    const fitDist = (fovDeg, margin) => {
      const fv = (fovDeg * Math.PI) / 180;
      const fh = 2 * Math.atan(Math.tan(fv / 2) * this.camera.aspect);
      return (span / 2) * margin / Math.tan(Math.min(fv, fh) / 2);
    };
    if (mode === 'top') {
      this.camera.fov = 45; this.camera.updateProjectionMatrix();
      this.camera.position.set(c.x, fitDist(45, 1.12) + (this.H || 2.6), c.z + 0.01);
      ctl.target.copy(c);
      ctl.maxPolarAngle = Math.PI * 0.49; ctl.minDistance = 0.5; ctl.maxDistance = 120;
    } else if (mode === 'walk') {
      this.camera.fov = 68; this.camera.updateProjectionMatrix();
      const p = this.walkPos || (this.entry && this.entry.pos) || c.clone();
      const yaw = this.walkPos ? (this.walkYaw || 0) : this.entry ? this.entry.yaw : 0;
      this.camera.position.set(p.x, 1.6, p.z);
      const look = new THREE.Vector3(p.x + Math.cos(yaw) * 0.5, 1.4, p.z + Math.sin(yaw) * 0.5);
      ctl.minDistance = 0.01; ctl.maxDistance = 1.5; ctl.maxPolarAngle = Math.PI * 0.85;
      const dir = look.clone().sub(this.camera.position).setLength(0.05);
      ctl.target.copy(this.camera.position.clone().add(dir));
      ctl.rotateSpeed = -0.45;
    } else {
      this.camera.fov = 50; this.camera.updateProjectionMatrix();
      if (reset || !this._orbitInit) {
        const dist2 = Math.max(span * 1.3, fitDist(50, this.camera.aspect < 0.8 ? 1.42 : 1.18)); // pion telefonu: rogi pokoju w kadrze
        const dir = new THREE.Vector3(0.5, 0.78, 0.75).normalize();
        this.camera.position.set(c.x + dir.x * dist2, dir.y * dist2 + 0.5, c.z + dir.z * dist2);
        ctl.target.set(c.x, 0.4, c.z);
        this._orbitInit = true;
      }
      ctl.maxPolarAngle = Math.PI * 0.49; ctl.minDistance = 0.5; ctl.maxDistance = 120; ctl.rotateSpeed = 1;
    }
    if (mode !== 'walk') ctl.rotateSpeed = 1;
    ctl.update();
    this._applyBackground();
    this.needs = true;
  }

  /** Spacer: stuknięcie w podłogę przenosi tam kamerę. */
  _tapHandler() {
    const el = this.renderer.domElement;
    let down = null;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: Date.now() }; });
    el.addEventListener('pointerup', (e) => {
      if (!down || this.mode !== 'walk') return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8 || Date.now() - down.t > 400) return;
      const r = el.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, this.camera);
      const hit = ray.intersectObjects(this.floors, false)[0];
      if (!hit) return;
      const p = hit.point;
      const from = this.camera.position.clone();
      const dirLook = this.controls.target.clone().sub(from);
      const to = new THREE.Vector3(p.x, 1.6, p.z);
      const start = performance.now();
      this.anim = () => {
        const k = Math.min(1, (performance.now() - start) / 450);
        const e2 = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        this.camera.position.lerpVectors(from, to, e2);
        this.controls.target.copy(this.camera.position.clone().add(dirLook));
        if (k >= 1) { this.anim = null; this.walkPos = to.clone(); this.walkYaw = Math.atan2(dirLook.z, dirLook.x); }
        this.needs = true;
      };
    });
  }

  screenshot() {
    this._cutaway(); this._shadows();
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement;
  }
}
