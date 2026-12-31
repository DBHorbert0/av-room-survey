// Drop ceiling tiles over the plan. Meters. No interface code.
// ceiling: { tile: '2x2' | '2x4', turned, edge: [left, top] or null }. edge is the width of the cut tile at the
// left and top of the plan; without it the grid is centered with the widest edge tiles that allows.
import { planFrame } from './snap.js';

const FT = 0.3048;
export const TILES = { '2x2': '2 x 2 ft', '2x4': '2 x 4 ft' };
export const tileSize = c => (c.tile === '2x4' ? (c.turned ? [2 * FT, 4 * FT] : [4 * FT, 2 * FT]) : [2 * FT, 2 * FT]);
const wrap = (x, s) => { const r = ((x % s) + s) % s; return r < 1e-6 ? s : r; };

/** -> { frame, size, lo, hi, origin, edge } in the plan's own directions: across the page, then down it */
export function ceilingGrid(room, ceiling) {
  const frame = planFrame(room.walls), size = tileSize(ceiling), pts = room.walls.flatMap(w => [w.a, w.b]).map(frame.to);
  const lo = [0, 1].map(k => Math.min(...pts.map(p => p[k]))), hi = [0, 1].map(k => Math.max(...pts.map(p => p[k])));
  const edge = size.map((s, k) => {
    if (ceiling.edge) return wrap(ceiling.edge[k], s);
    const half = (hi[k] - lo[k]) / 2;
    return Math.max(wrap(half, s), wrap(half + s / 2, s));
  });
  return { frame, size, lo, hi, edge, origin: edge.map((e, k) => lo[k] + e) };
}

/** The grid lines inside the room, as pairs of plan points. */
export function tileLines(room, ceiling) {
  const g = ceilingGrid(room, ceiling), edges = room.edges.map(e => [g.frame.to(e.a), g.frame.to(e.b)]), out = [];
  for (const k of [0, 1]) for (let c = g.origin[k]; c < g.hi[k] - 0.01; c += g.size[k]) {
    if (c < g.lo[k] + 0.01) continue;
    const o = 1 - k, at = room.closed ? edges.filter(([a, b]) => (a[k] > c) !== (b[k] > c)).map(([a, b]) => a[o] + (b[o] - a[o]) * (c - a[k]) / (b[k] - a[k])).sort((x, y) => x - y) : [g.lo[o], g.hi[o]];
    for (let i = 0; i + 1 < at.length; i += 2) out.push([at[i], at[i + 1]].map(t => g.frame.from(k ? [t, c] : [c, t])));
  }
  return out;
}

/** The nearest place for a ceiling item: a tile's middle, or on a 4 ft tile also the middle of either half. */
export function tileSpot(room, ceiling, p) {
  const g = ceilingGrid(room, ceiling), q = g.frame.to(p);
  return g.frame.from(q.map((x, k) => {
    const s = g.size[k], n = Math.floor((x - g.origin[k]) / s), t = x - g.origin[k] - n * s, places = s > 3 * FT ? [1 * FT, 2 * FT, 3 * FT] : [s / 2];
    return g.origin[k] + n * s + places.reduce((m, v) => (Math.abs(v - t) < Math.abs(m - t) ? v : m));
  }));
}

export function ceilingProblem(c) {
  if (c == null) return null;
  const ok = typeof c === 'object' && TILES[c.tile] && (c.turned == null || typeof c.turned === 'boolean') && (c.edge == null || (Array.isArray(c.edge) && c.edge.length === 2 && c.edge.every(x => typeof x === 'number' && x >= 0 && x < 400)));
  return ok ? null : 'ceiling tiles';
}
