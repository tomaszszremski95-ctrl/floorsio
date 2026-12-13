// Proste wykresy SVG (jedna seria, kolor akcentu) z podpowiedzią po dotknięciu / najechaniu.
import { h } from './ui.js';

import { LOC } from './i18n.js';
const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
const nice = (v) => { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)); const m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; };
const num = (v, d = 0) => v.toLocaleString(LOC(), { maximumFractionDigits: d });

/** Słupki pionowe zakotwiczone w osi. data: [{ label, value, tip }] */
export function columnChart(data, { height = 150, unit = '', labelEvery = 1, digits = 0 } = {}) {
  const W = 320, H = height, padL = 34, padB = 20, padT = 14;
  const max = Math.max(2, nice(Math.max(1, ...data.map((d) => d.value))));
  const plotW = W - padL - 4, plotH = H - padB - padT;
  const step = plotW / data.length, bw = Math.max(3, step - 2); // 2 px odstępu między słupkami
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg', role: 'img' });
  // siatka: 0, połowa, maks.
  for (const f of [0, 0.5, 1]) {
    const y = padT + plotH * (1 - f);
    svg.append(s('line', { x1: padL, x2: W - 4, y1: y, y2: y, class: f === 0 ? 'ch-axis' : 'ch-grid' }));
    const t = s('text', { x: padL - 5, y: y + 3.5, class: 'ch-tick', 'text-anchor': 'end' }); t.textContent = num(max * f); svg.append(t);
  }
  const tip = h('div', { class: 'ch-tip' });
  const wrap = h('div', { class: 'chart' }, svg, tip);
  let active = null;
  const show = (i, bar) => {
    if (active) active.classList.remove('on');
    active = bar; bar.classList.add('on');
    tip.textContent = data[i].tip || `${data[i].label}: ${num(data[i].value, digits)} ${unit}`;
    const x = ((padL + step * i + step / 2) / W) * 100;
    tip.style.left = `${Math.min(80, Math.max(20, x))}%`;
    tip.classList.add('show');
  };
  data.forEach((d, i) => {
    const x = padL + step * i + (step - bw) / 2;
    const bh = d.value > 0 ? Math.max(2, (d.value / max) * plotH) : 0;
    const y = padT + plotH - bh;
    const r = Math.min(4, bw / 2, bh);
    // zaokrąglony tylko koniec słupka (góra), podstawa płaska przy osi
    const path = bh ? `M${x},${padT + plotH}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${padT + plotH}Z` : '';
    const bar = s('path', { d: path || `M${x},${padT + plotH}h${bw}`, class: 'ch-bar' });
    svg.append(bar);
    // pole dotyku większe niż słupek
    const hit = s('rect', { x: padL + step * i, y: padT, width: step, height: plotH + padB, class: 'ch-hit' });
    hit.addEventListener('pointerenter', () => show(i, bar));
    hit.addEventListener('click', () => show(i, bar));
    svg.append(hit);
    if (i % labelEvery === 0 || i === data.length - 1) {
      const t = s('text', { x: padL + step * i + step / 2, y: H - 5, class: 'ch-tick', 'text-anchor': 'middle' }); t.textContent = d.label; svg.append(t);
    }
  });
  wrap.addEventListener('pointerleave', () => { tip.classList.remove('show'); if (active) active.classList.remove('on'); active = null; });
  return wrap;
}

/** Słupki poziome z nazwą i wartością (ranking). data: [{ label, value, note }] */
export function barList(data, { unit = '', digits = 1 } = {}) {
  const max = Math.max(1e-9, ...data.map((d) => d.value));
  return h('div', { class: 'bar-list' }, data.map((d) => h('div', { class: 'bar-row' },
    h('div', { class: 'bar-head' }, h('span', {}, d.label), h('b', {}, `${num(d.value, digits)} ${unit}`), d.note ? h('small', {}, d.note) : null),
    h('div', { class: 'bar-track' }, h('div', { class: 'bar-fill', style: { width: `${d.value > 0 ? Math.max(1.5, (d.value / max) * 100) : 0}%` } })))));
}
