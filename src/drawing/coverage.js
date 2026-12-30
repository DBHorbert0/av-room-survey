// A small plan with one calculator's result on it, for the screen and the report. No interface code.
import { Sheet, INK, GREY, LIGHT, WHITE } from './sheet.js';

const BLUE = '#1a5fb4', WASH = '#fff3b8';

/** Draws inside the box x, y, w, h. Returns the map from plan meters to points. */
export function drawCoverage(s, box, room, calc) {
  const list = calc?.result?.positions && calc.kind !== 'table' ? calc.result.positions : calc?.result?.spots ?? [];
  const reach = calc?.kind === 'speakers' ? calc.result?.diameter / 2 : calc?.kind === 'arrays' ? calc.result?.reach : calc?.values.pickupRadius;
  const b = { ...room.bounds }; // widened so no coverage circle runs into the text around the plan
  for (const p of list) { b.minX = Math.min(b.minX, p[0] - reach); b.maxX = Math.max(b.maxX, p[0] + reach); b.minZ = Math.min(b.minZ, p[1] - reach); b.maxZ = Math.max(b.maxZ, p[1] + reach); }
  const pad = 16, k = Math.min((box.w - 2 * pad) / Math.max(b.maxX - b.minX, 0.5), (box.h - 2 * pad) / Math.max(b.maxZ - b.minZ, 0.5));
  const P = ([x, z]) => [box.x + box.w / 2 + (x - (b.minX + b.maxX) / 2) * k, box.y + box.h / 2 + (z - (b.minZ + b.maxZ) / 2) * k];
  const area = calc?.area?.outline ?? (calc ? null : room.listeningArea);
  if (area) s.poly(area.map(P), { fill: WASH, stroke: '#a07800', w: 0.9, dash: [4, 2] });
  for (const o of room.objects) {
    const [ax, az] = o.axis, c = P(o.center), w = o.width * k / 2, d = o.depth * k / 2;
    s.poly([[-w, -d], [w, -d], [w, d], [-w, d]].map(([p, q]) => [c[0] + p * ax - q * az, c[1] + p * az + q * ax]), { stroke: GREY, w: 0.5, fill: o.kind === 'column' ? LIGHT : null });
  }
  const r = calc?.result;
  const dot = (p, reach) => { const c = P(p); if (reach) s.circle(...c, +(reach * k).toFixed(2), { stroke: BLUE, w: 0.8, fill: null }); return c; };
  if (calc?.kind === 'speakers' && r) for (const p of r.positions) s.circle(...dot(p, r.diameter / 2), 3, { fill: BLUE, stroke: null });
  if (calc?.kind === 'arrays' && r) for (const p of r.positions) { const [x, y] = dot(p, r.reach); s.rect(x - 4, y - 4, 8, 8, { fill: BLUE, stroke: null }); }
  if (calc?.kind === 'table' && r?.spots) for (const p of r.spots) s.circle(...dot(p, calc.values.pickupRadius), 3, { fill: BLUE, stroke: null });
  for (const w of room.walls) {
    const T = 4, a = P(w.a), e = P(w.b), at = (x, t) => [a[0] + w.u[0] * x * k + w.out[0] * t, a[1] + w.u[1] * x * k + w.out[1] * t];
    s.poly([a, e, at(w.length, T), at(0, T)], { fill: '#3a3e42', stroke: '#3a3e42', w: 0.5 });
    for (const o of w.openings) s.poly([at(o.x0, 0), at(o.x1, 0), at(o.x1, T), at(o.x0, T)], { fill: WHITE, stroke: INK, w: 0.4 });
    s.text(...at(w.length / 2, T + 7), w.label, { size: 7.5, bold: true });
  }
  if (calc?.kind === 'display' && r) {
    const w = r.wall, half = r.chosen.width / 2, at = (x, t) => P([r.center[0] + w.u[0] * x - w.out[0] * t, r.center[1] + w.u[1] * x - w.out[1] * t]);
    if (r.far) { s.line(...P(r.center), ...P(r.far), { stroke: BLUE, w: 0.8, dash: [3, 2] }); s.circle(...P(r.far), 3, { fill: BLUE, stroke: null }); }
    s.poly([at(-half, 0), at(half, 0), at(half, 3 / k), at(-half, 3 / k)], { fill: BLUE, stroke: null });
  }
  return { P, k };
}

export function coverageSheet(room, calc, size = { w: 340, h: 260 }) {
  const s = new Sheet(size, 'Plan of the result');
  drawCoverage(s, { x: 0, y: 0, ...size }, room, calc);
  return s;
}
