// Plans with calculator results on them, for the screen and the report. No interface code.
import { insideWalls } from '../model/geometry.js';
import { formatFtIn } from '../model/units.js';
import { Sheet, INK, GREY, LIGHT, RED, WHITE } from './sheet.js';

const WASH = '#fff3b8';
export const COLORS = {
  area: '#a07800', display: '#1f2a44', speakers: '#1a5fb4', arrays: '#0b7a55', table: '#8a3ab9', camera: '#c2570c',
  ratio4: '#b3261b', ratio6: '#c2570c', ratio8: '#a07800', bdm: '#0b7a55', adm: '#5b6065', desktop: '#8a3ab9', legrand: '#00838f',
};
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What each layer on an overall plan stands for: [{ key, color, text }]. */
export function planKey(all, layers) {
  const r = Object.fromEntries(Object.entries(all).map(([k, c]) => [k, c.result])), out = [];
  const add = (key, text) => { if (layers.includes(key) && text) out.push({ key, color: COLORS[key], text }); };
  add('area', all.speakers.area?.drawn && 'Listening area');
  add('display', r.display && `Display, ${Math.round(r.display.chosen.diagonal / 0.0254)}" diagonal, and farthest viewer`);
  add('speakers', r.speakers && count(r.speakers.count, 'ceiling speaker'));
  add('arrays', r.arrays?.count != null && count(r.arrays.count, 'ceiling microphone array'));
  add('table', r.table?.spots && count(r.table.count, 'table microphone'));
  add('camera', r.camera && `Camera, ${all.camera.values.hfov} degree view. Red dots are out of view`);
  for (const m of r.display?.reaches ?? []) add(m.key, `${m.label}: this display reaches ${formatFtIn(m.reach)}${m.depth ? ' of room depth' : ''}`);
  return out;
}

/** What to draw on top of the room for each kind of result, and how far from it circles reach. */
const spotsOf = (kind, c) => {
  const r = c?.result;
  if (!r) return { spots: [], reach: 0 };
  if (kind === 'speakers') return { spots: r.positions, reach: r.diameter / 2 };
  if (kind === 'arrays') return { spots: r.positions, reach: r.reach };
  if (kind === 'table') return { spots: r.spots ?? [], reach: c.values.pickupRadius };
  return { spots: [], reach: 0 };
};

/**
 * Draws the room and the chosen layers inside the box x, y, w, h.
 * calcs: { kind: result of runCalc }. fixed: keep the scale of the room alone, so it holds still while items move.
 * -> { P: plan meters to points, k: points for each meter }
 */
export function drawPlan(s, box, room, calcs, layers, { fixed = false, pad = 16 } = {}) {
  const on = k => layers.includes(k), b = { ...room.bounds };
  if (!fixed) for (const kind of ['speakers', 'arrays', 'table']) if (on(kind)) {
    const { spots, reach } = spotsOf(kind, calcs[kind]); // widened so no circle runs into the text around the plan
    for (const p of spots) { b.minX = Math.min(b.minX, p[0] - reach); b.maxX = Math.max(b.maxX, p[0] + reach); b.minZ = Math.min(b.minZ, p[1] - reach); b.maxZ = Math.max(b.maxZ, p[1] + reach); }
  }
  const k = Math.min((box.w - 2 * pad) / Math.max(b.maxX - b.minX, 0.5), (box.h - 2 * pad) / Math.max(b.maxZ - b.minZ, 0.5));
  const P = ([x, z]) => [box.x + box.w / 2 + (x - (b.minX + b.maxX) / 2) * k, box.y + box.h / 2 + (z - (b.minZ + b.maxZ) / 2) * k];

  const area = on('area') && room.listeningArea;
  if (area) s.poly(area.map(P), { fill: WASH, stroke: COLORS.area, w: 0.9, dash: [4, 2] });
  for (const o of room.objects) {
    const [ax, az] = o.axis, c = P(o.center), w = o.width * k / 2, d = o.depth * k / 2;
    s.poly([[-w, -d], [w, -d], [w, d], [-w, d]].map(([p, q]) => [c[0] + p * ax - q * az, c[1] + p * az + q * ax]), { stroke: GREY, w: 0.5, fill: o.kind === 'column' ? LIGHT : null });
  }
  const cam = on('camera') && calcs.camera?.result;
  if (cam) {
    const step = Math.ceil(cam.missed.length / 250);
    cam.missed.forEach((m, i) => { if (i % step === 0) s.circle(...P(m.p), 1.1, { fill: RED, stroke: null }); });
  }
  for (const kind of ['arrays', 'speakers', 'table']) if (on(kind)) {
    const { spots, reach } = spotsOf(kind, calcs[kind]), color = COLORS[kind];
    for (const p of spots) if (reach) s.circle(...P(p), +(reach * k).toFixed(2), { stroke: color, w: 0.8, fill: null });
    for (const p of spots) {
      const [x, y] = P(p);
      if (kind === 'arrays') s.rect(x - 4.5, y - 4.5, 9, 9, { fill: color, stroke: null }); else s.circle(x, y, kind === 'table' ? 2.6 : 3.2, { fill: color, stroke: null });
    }
  }
  for (const w of room.walls) {
    const T = 4, a = P(w.a), e = P(w.b), at = (x, t) => [a[0] + w.u[0] * x * k + w.out[0] * t, a[1] + w.u[1] * x * k + w.out[1] * t];
    s.poly([a, e, at(w.length, T), at(0, T)], { fill: '#3a3e42', stroke: '#3a3e42', w: 0.5 });
    for (const o of w.openings) s.poly([at(o.x0, 0), at(o.x1, 0), at(o.x1, T), at(o.x0, T)], { fill: WHITE, stroke: INK, w: 0.4 });
    s.text(...at(w.length / 2, T + 7), w.label, { size: 7.5, bold: true });
  }
  if (cam) {
    const w = cam.wall, far = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ), edge = [box.x, box.y, box.x + box.w, box.y + box.h], c = P(cam.center);
    for (const e of [-1, 1]) { // the edges of the picture, cut off at the frame of the plan
      const a = (cam.pan + e * calcs.camera.values.hfov / 2) * Math.PI / 180, d = [0, 1].map(i => w.u[i] * Math.sin(a) - w.out[i] * Math.cos(a));
      const t = Math.min(far * k, ...[0, 1].map(i => (Math.abs(d[i]) < 1e-9 ? Infinity : (edge[d[i] > 0 ? i + 2 : i] - c[i]) / d[i])));
      s.line(...c, c[0] + d[0] * t, c[1] + d[1] * t, { stroke: COLORS.camera, w: 1 });
    }
    s.circle(...c, 4, { fill: COLORS.camera, stroke: null });
  }
  const r = calcs.display?.result;
  if (r) {
    const w = r.wall, half = r.chosen.width / 2, plan = (x, t) => [r.center[0] + w.u[0] * x - w.out[0] * t, r.center[1] + w.u[1] * x - w.out[1] * t], at = (x, t) => P(plan(x, t));
    const inRoom = p => (room.closed ? insideWalls(p, room.edges) : p[0] >= b.minX && p[0] <= b.maxX && p[1] >= b.minZ && p[1] <= b.maxZ), labels = [];
    for (const m of r.reaches) if (on(m.key)) {
      const N = 90, line = Array.from({ length: N + 1 }, (_, i) => {
        if (m.depth) { const x = (i / N - 0.5) * 2 * (Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ)); return plan(x, m.reach); }
        const t = (i / N - 0.5) * Math.PI; return plan(m.reach * Math.sin(t), m.reach * Math.cos(t));
      });
      const shown = line.slice(1).flatMap((q, i) => (inRoom([(q[0] + line[i][0]) / 2, (q[1] + line[i][1]) / 2]) ? [[line[i], q, i]] : []));
      for (const [p, q] of shown) s.line(...P(p), ...P(q), { stroke: COLORS[m.key], w: 1.3 });
      if (!shown.length) continue;
      const order = [...shown].sort((p, q) => Math.abs(p[2] - N / 2) - Math.abs(q[2] - N / 2)).map(e => P(e[0])); // labels stay near the middle and off each other
      const spot = order.find(p => labels.every(o => Math.abs(o[1] - p[1]) > 9 || Math.abs(o[0] - p[0]) > 60)) ?? order[0];
      labels.push(spot); s.text(...spot, m.label, { size: 7.5, bold: true, halo: true, color: COLORS[m.key] });
    }
    if (on('display')) {
      if (r.far) { s.line(...P(r.center), ...P(r.far), { stroke: COLORS.display, w: 0.8, dash: [3, 2] }); s.circle(...P(r.far), 3, { fill: COLORS.display, stroke: null }); }
      s.poly([at(-half, 0), at(half, 0), at(half, 4 / k), at(-half, 4 / k)], { fill: COLORS.display, stroke: null });
    }
  }
  return { P, k };
}

/** One calculator's result. calc null: the empty room, to draw on. */
export const drawCoverage = (s, box, room, calc) => drawPlan(s, box, room, calc ? { [calc.kind]: calc } : {}, calc ? [calc.kind, ...(calc.area?.drawn ? ['area'] : [])] : []);

export function coverageSheet(room, calc, size = { w: 340, h: 260 }) {
  const s = new Sheet(size, 'Plan of the result');
  drawCoverage(s, { x: 0, y: 0, ...size }, room, calc);
  return s;
}
