// Lining up and spacing out several items on the plan. Points on the final plan, meters. No interface code.
import { planFrame } from './snap.js';

const SAME = 0.15; // closer than this counts as one row or column

/**
 * Puts the points on one line with the anchor, which stays: 'vertical' runs down the page, 'horizontal' across it.
 * solid: whether the anchor takes up a place on that line itself. null when two would land together.
 */
export function alignPoints(points, direction, walls, anchor, solid = true) {
  const f = planFrame(walls), k = direction === 'vertical' ? 0 : 1, line = f.to(anchor)[k], q = points.map(f.to), rest = [...q, ...(solid ? [f.to(anchor)] : [])].map(p => p[1 - k]).sort((a, b) => a - b);
  if (rest.some((x, i) => i && x - rest[i - 1] < SAME)) return null;
  return q.map(p => f.from(k ? [p[0], line] : [line, p[1]]));
}

/** Groups values that sit on the same row or column. -> group number for each value, and each group's place */
function groups(values) {
  const order = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]), at = [], of = [];
  let last = -Infinity;
  for (const [v, i] of order) { if (v - last > SAME) at.push([]); at.at(-1).push(v); of[i] = at.length - 1; last = v; }
  return { of, at: at.map(g => g.reduce((a, b) => a + b, 0) / g.length) };
}
/**
 * Spaces points evenly between the two outermost, which stay put. A full grid of rows and columns is spaced
 * both ways, anything else along its longer direction. null when there is nothing between the ends.
 */
export function spacePoints(points, walls) {
  const f = planFrame(walls), q = points.map(f.to), g = [0, 1].map(k => groups(q.map(p => p[k]))), n = g.map(x => x.at.length), span = g.map(x => x.at.at(-1) - x.at[0]);
  const grid = n[0] > 1 && n[1] > 1 && n[0] * n[1] === points.length, axes = grid ? [0, 1] : [span[0] >= span[1] ? 0 : 1];
  if (!axes.some(k => n[k] > 2)) return null;
  for (const k of axes) if (n[k] > 2) q.forEach((p, i) => { const j = g[k].of[i]; if (j && j < n[k] - 1) p[k] = g[k].at[0] + span[k] * j / (n[k] - 1); });
  return q.map(f.from);
}

/** Does the box from p to q take in this shape? Dragged left to right it must be fully inside; right to left, touching is enough. */
export function boxTakes(p, q, shape) {
  const lo = [0, 1].map(i => Math.min(p[i], q[i])), hi = [0, 1].map(i => Math.max(p[i], q[i])), inside = a => [0, 1].every(i => a[i] >= lo[i] && a[i] <= hi[i]);
  if (q[0] >= p[0]) return shape.every(inside);
  if (shape.some(inside)) return true;
  const corners = [lo, [hi[0], lo[1]], hi, [lo[0], hi[1]]], side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  const cross = (a, b, c, d) => side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
  const edges = shape.map((a, i) => [a, shape[(i + 1) % shape.length]]);
  return edges.some(([a, b]) => corners.some((c, i) => cross(a, b, c, corners[(i + 1) % 4]))); // drawn inside a big area, the box leaves that area out
}
