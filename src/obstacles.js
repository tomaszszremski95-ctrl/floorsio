// Przeszkody w pomieszczeniu: rury (CO / woda), słupy, kominy, zabudowa stała.
// Słupy, kominy i zabudowa są wycinane z podłogi i metrażu; rury dają otwory do wywiercenia w panelach.
import { area, clipPolygon, insetPolygon, rot, add, perimeter, uid } from './geom.js';
import { t, T } from './i18n.js';

export const OBSTACLE_TYPES = {
  pipe: { name: T("Rury (CO / woda)"), short: T("Rury"), hole: false, w: 6, d: 6, dia: 16, n: 2, pitch: 5 },
  column: { name: T("Słup / filar"), short: T("Słup"), hole: true, skirting: true, w: 30, d: 30 },
  chimney: { name: T("Komin / kominek"), short: T("Komin"), hole: true, skirting: true, w: 60, d: 40 },
  fixed: { name: T("Zabudowa stała (bez podłogi)"), short: T("Zabudowa"), hole: true, skirting: false, w: 120, d: 60 },
};

export function newObstacle(type, x, y) {
  const tv = OBSTACLE_TYPES[type] || OBSTACLE_TYPES.column;
  const o = { id: uid(), type, x: Math.round(x), y: Math.round(y), w: tv.w, d: tv.d, rot: 0, note: '' };
  if (type === 'pipe') Object.assign(o, { dia: tv.dia, n: tv.n, pitch: tv.pitch });
  return o;
}

export const isHole = (o) => !!(OBSTACLE_TYPES[o.type] || {}).hole;

/** Prostokąt przeszkody (w układzie pomieszczenia, cm). */
export function obstacleRect(o, grow = 0) {
  const a = ((o.rot || 0) * Math.PI) / 180;
  const hw = o.w / 2 + grow, hd = o.d / 2 + grow;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, y]) => add({ x: o.x, y: o.y }, rot({ x, y }, a)));
}

/** Środki rur (para rur leży wzdłuż osi obrotu, w odstępie „pitch”). */
export function pipeCenters(o) {
  const n = Math.max(1, Math.round(o.n || 1));
  const a = ((o.rot || 0) * Math.PI) / 180;
  const pitch = o.pitch || 5;
  const out = [];
  for (let i = 0; i < n; i++) {
    const off = (i - (n - 1) / 2) * pitch;
    out.push(add({ x: o.x, y: o.y }, rot({ x: off, y: 0 }, a)));
  }
  return out;
}

/** Średnica otworu w panelu: rura + 2 × ~10 mm dylatacji (zaokrąglone do typowego wiertła). */
export function drillDia(diaMm) {
  const need = (diaMm || 16) + 20;
  const bits = [25, 28, 30, 32, 35, 38, 40, 45, 50, 55, 60, 65, 68, 70, 75, 80, 90, 100, 110];
  return bits.find((b) => b >= need) || Math.ceil(need / 5) * 5;
}

/** Otwory w podłodze (wielokąty wypukłe), opcjonalnie powiększone o dylatację. */
export function obstacleHoles(room, gapCm = 0) {
  return (room.obstacles || []).filter(isHole).map((o) => (gapCm ? insetPolygon(obstacleRect(o), -gapCm) : obstacleRect(o)));
}

/** Powierzchnia podłogi w m² (bez słupów, kominów i zabudowy). */
export function roomArea(room) {
  let a = area(room.pts);
  // przeszkoda jest wypukła – przycinamy nią wielokąt pomieszczenia (część wystająca za ścianę się nie liczy)
  for (const o of room.obstacles || []) if (isHole(o)) a -= area(clipPolygon(room.pts, obstacleRect(o)));
  return Math.max(0, a) / 1e4;
}

/** Dodatkowa długość listew wokół słupów / kominów (cm) i liczba narożników zewnętrznych. */
export function obstacleSkirting(room) {
  let len = 0, corners = 0;
  for (const o of room.obstacles || []) {
    const tv = OBSTACLE_TYPES[o.type];
    if (!tv || !tv.skirting) continue;
    len += perimeter(obstacleRect(o));
    corners += 4;
  }
  return { len, corners };
}

/** Rysuje przeszkody na canvasie w układzie świata (cm). lw = grubość linii 1 px w cm. */
export function drawObstacles(g, room, lw, { wallColor = '#3a3a3a', hatch = 'rgba(255,255,255,.18)', labels = true } = {}) {
  for (const o of room.obstacles || []) {
    if (o.type === 'pipe') {
      const dd = drillDia(o.dia) / 10;
      for (const c of pipeCenters(o)) {
        g.save();
        g.setLineDash([3 * lw, 2 * lw]); g.strokeStyle = '#c0392b'; g.lineWidth = 1.2 * lw;
        g.beginPath(); g.arc(c.x, c.y, dd / 2, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]);
        g.fillStyle = '#b8862f'; g.strokeStyle = '#5c3d12'; g.lineWidth = lw;
        g.beginPath(); g.arc(c.x, c.y, Math.max((o.dia || 16) / 20, 1.5 * lw), 0, Math.PI * 2); g.fill(); g.stroke();
        g.restore();
      }
      continue;
    }
    const r = obstacleRect(o);
    g.save();
    g.beginPath(); r.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath();
    g.fillStyle = o.type === 'fixed' ? 'rgba(120,120,120,.55)' : wallColor; g.fill();
    g.clip();
    g.strokeStyle = hatch; g.lineWidth = 1.2 * lw;
    const big = Math.max(o.w, o.d) * 2;
    g.beginPath();
    for (let k = -big; k < big; k += 8) { g.moveTo(o.x + k - big, o.y - big); g.lineTo(o.x + k + big, o.y + big); }
    g.stroke();
    g.restore();
    if (labels && Math.min(o.w, o.d) / lw > 34) {
      g.save();
      g.fillStyle = '#fff'; g.font = `600 ${10 * lw}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(OBSTACLE_TYPES[o.type].short, o.x, o.y);
      g.restore();
    }
  }
}
