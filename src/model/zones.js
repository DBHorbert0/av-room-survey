// Areas drawn on the plan: what each kind means, and turning a shape into an outline. No interface code.
// A zone is { id, type, shape, points, radius?, name? }. points: the center for a circle, else the corners.
import { insideWalls, sub, len } from './geometry.js';
import { planFrame } from './snap.js';

export const ZONE_TYPES = {
  attendee: { name: 'Attendee', about: 'People who listen, talk and watch.', fill: '#fff3b8', color: '#a07800' },
  presenter: { name: 'Presenter', about: 'Talkers only: counted for ceiling microphones, not for speakers, display or camera.', fill: '#ece6fa', color: '#6a4bb5' },
  vip: { name: 'VIP', about: 'Like attendee, and checked on its own: a speaker close by, a nearer microphone, and enough camera detail.', fill: '#ffe0c2', color: '#b45309' },
  exclude: { name: 'Exclusion', about: 'Left out of every calculation.', fill: '#f3d6d3', color: '#b3261b' },
};
export const SHAPES = { rect: 'Rectangle', square: 'Square', center: 'Circle from center', across: 'Circle across', free: 'Free draw' };

const ROUND = 48;
export const zoneOutline = z => (z.shape === 'circle' ? Array.from({ length: ROUND }, (_, i) => { const a = i / ROUND * 2 * Math.PI; return [z.points[0][0] + z.radius * Math.cos(a), z.points[0][1] + z.radius * Math.sin(a)]; }) : z.points);
export const loopEdges = pts => pts.map((a, i) => ({ a, b: pts[(i + 1) % pts.length] }));
export const inZone = (p, z) => (z.shape === 'circle' ? len(sub(p, z.points[0])) <= z.radius + 1e-9 : insideWalls(p, loopEdges(z.outline ?? z.points)));
export const outlineSize = pts => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
export const zoneSize = z => (z.shape === 'circle' ? Math.PI * z.radius ** 2 : outlineSize(z.points));

/** A rectangle square to the room between two opposite corners. */
export function rectBetween(p, q, walls, { square = false } = {}) {
  const f = planFrame(walls), a = f.to(p), b = f.to(q);
  if (square) { const s = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])); for (const k of [0, 1]) b[k] = a[k] + (b[k] < a[k] ? -s : s); }
  const [x0, x1] = [Math.min(a[0], b[0]), Math.max(a[0], b[0])], [y0, y1] = [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(f.from);
}

/** What a drag from p to q draws. tool: a key of SHAPES. step: round a circle's size to this. -> a zone without type, or null if too small */
export function shapeFrom(tool, p, q, walls, { step = 0, line = [] } = {}) {
  if (tool === 'free') return line.length > 2 && outlineSize(line) > 0.2 ? { shape: 'free', points: line } : null;
  if (tool === 'rect' || tool === 'square') {
    const points = rectBetween(p, q, walls, { square: tool === 'square' });
    return Math.min(len(sub(points[1], points[0])), len(sub(points[2], points[1]))) > 0.2 ? { shape: tool, points } : null;
  }
  const d = sub(q, p), L = len(d);
  let r = tool === 'across' ? L / 2 : L;
  if (step) r = Math.round(r / step) * step;
  if (r < 0.15) return null;
  return { shape: 'circle', radius: r, points: [tool === 'across' ? [p[0] + d[0] / L * r, p[1] + d[1] / L * r] : p] };
}

/** The two sides of a rectangle, or the diameter of a circle. null for a free shape. */
export const zoneDims = z => (z.shape === 'circle' ? [2 * z.radius] : z.shape === 'free' ? null : [len(sub(z.points[1], z.points[0])), len(sub(z.points[2], z.points[1]))]);

/** The same zone at another size, about its middle. dims as from zoneDims. */
export function resizeZone(z, dims) {
  if (z.shape === 'circle') return { radius: dims[0] / 2 };
  const [a, b, c, d] = z.points, mid = [0, 1].map(k => (a[k] + b[k] + c[k] + d[k]) / 4), [w, h] = zoneDims(z);
  const u = sub(b, a).map(x => x / w), v = sub(c, b).map(x => x / h), at = (s, t) => [0, 1].map(k => mid[k] + u[k] * s * dims[0] / 2 + v[k] * t * dims[1] / 2);
  return { shape: Math.abs(dims[0] - dims[1]) < 0.001 && z.shape === 'square' ? 'square' : 'rect', points: [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)] };
}

/** Says what is wrong with zones from a file, or null. */
export function zoneProblem(list) {
  const num = x => typeof x === 'number' && Number.isFinite(x), ids = new Set();
  if (!Array.isArray(list)) return 'areas';
  for (const z of list) {
    if (!z || typeof z !== 'object' || typeof z.id !== 'string' || ids.has(z.id) || !ZONE_TYPES[z.type] || !['rect', 'square', 'circle', 'free'].includes(z.shape) || (z.name != null && typeof z.name !== 'string')) return 'areas';
    ids.add(z.id);
    if (!Array.isArray(z.points) || !z.points.every(p => Array.isArray(p) && p.length === 2 && p.every(num))) return 'areas';
    if (z.shape === 'circle' ? !(z.points.length === 1 && num(z.radius) && z.radius > 0) : z.shape === 'free' ? z.points.length < 3 : z.points.length !== 4) return 'areas';
  }
  return null;
}
