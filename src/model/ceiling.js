// Drop ceiling tiles over the plan. Meters. No interface code.
// ceiling: { tile: '2x2' | '2x4', turned, edge: [left, top] or null }. edge is the width of the cut tile at the
// left and top of the plan; without it the grid is centered with the widest edge tiles that allows.
import { planFrame } from './snap.js';
import { insideWalls } from './geometry.js';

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

const spotsOf = new WeakMap(), frames = new WeakMap();
const toFrame = room => { if (!frames.has(room)) frames.set(room, planFrame(room.walls).to); return frames.get(room); };
/**
 * Every place a ceiling item can go: the middle of a whole 2 x 2 tile, or on a 2 x 4 its middle or the
 * middle of either half, for when it is changed to two 2 x 2s. Cut tiles at the walls are left out.
 */
export function tileSpots(room) {
  if (spotsOf.has(room)) return spotsOf.get(room);
  const g = ceilingGrid(room, room.ceiling), out = [], edges = room.edges, [su, sv] = g.size, free = q => !room.closed || insideWalls(g.frame.from(q), edges);
  const fits = (c, w, d) => c[0] - w / 2 > g.lo[0] - 0.02 && c[0] + w / 2 < g.hi[0] + 0.02 && c[1] - d / 2 > g.lo[1] - 0.02 && c[1] + d / 2 < g.hi[1] + 0.02
    && [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([x, y]) => free([c[0] + x * (w / 2 - 0.03), c[1] + y * (d / 2 - 0.03)]));
  for (let u = g.origin[0] - su; u < g.hi[0]; u += su) for (let v = g.origin[1] - sv; v < g.hi[1]; v += sv) {
    const mid = [u + su / 2, v + sv / 2], half = [su > 3 * FT ? FT : 0, sv > 3 * FT ? FT : 0];
    if (fits(mid, su, sv)) out.push(mid);
    if (room.ceiling.tile === '2x4') for (const k of [-1, 1]) { const c = [mid[0] + k * half[0], mid[1] + k * half[1]]; if (fits(c, 2 * FT, 2 * FT)) out.push(c); }
  }
  const spots = out.map(g.frame.from);
  spotsOf.set(room, spots);
  return spots;
}
/** The nearest of those places to p, or p itself when there is none. */
export function tileSpot(room, p, allowed = () => true) {
  let best = p, d = Infinity;
  for (const q of tileSpots(room)) { const e = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; if (e < d && allowed(q)) { d = e; best = q; } }
  return best;
}
/** Two items need a tile, or half of a 2 x 4, each. */
export function apart(room, p, others) {
  const to = toFrame(room), a = to(p);
  return others.every(o => { const b = to(o); return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) > 2 * FT - 0.02; });
}
/** Moves points to the nearest places, one after another, so no two share a tile. taken: places already in use. */
export function landAll(room, points, taken = []) {
  const used = [...taken];
  return points.map(p => { const q = tileSpot(room, p, c => apart(room, c, used)); used.push(q); return q; });
}
/** The next place in a direction on the page, [1, 0] being right and [0, 1] down. p itself at the last tile. */
export function tileStep(room, p, dir) {
  const to = toFrame(room), a = to(p), k = dir[0] ? 0 : 1;
  let best = p, d = Infinity;
  for (const q of tileSpots(room)) {
    const b = to(q), on = (b[k] - a[k]) * dir[k], off = Math.abs(b[1 - k] - a[1 - k]);
    if (on > 0.05 && off < 0.35 && on + 3 * off < d) { d = on + 3 * off; best = q; }
  }
  return best;
}
export const offTile = (room, p) => { const q = tileSpot(room, p); return Math.hypot(q[0] - p[0], q[1] - p[1]) > 0.02; };

/** The extra grid line across each 2 x 4 that holds an item in one half, as pairs of plan points. */
export function tileSplits(room, points) {
  if (room.ceiling?.tile !== '2x4') return [];
  const g = ceilingGrid(room, room.ceiling), k = g.size[0] > g.size[1] ? 0 : 1, o = 1 - k;
  return points.flatMap(p => {
    const q = g.frame.to(p), n = [0, 1].map(i => Math.floor((q[i] - g.origin[i]) / g.size[i])), t = q[k] - g.origin[k] - n[k] * g.size[k];
    if (offTile(room, p) || Math.abs(t - 2 * FT) < 0.1) return [];
    const c = g.origin[k] + n[k] * g.size[k] + 2 * FT, from = g.origin[o] + n[o] * g.size[o];
    return [[from, from + g.size[o]].map(x => g.frame.from(k ? [x, c] : [c, x]))];
  });
}

export function ceilingProblem(c) {
  if (c == null) return null;
  const ok = typeof c === 'object' && TILES[c.tile] && (c.turned == null || typeof c.turned === 'boolean') && (c.edge == null || (Array.isArray(c.edge) && c.edge.length === 2 && c.edge.every(x => typeof x === 'number' && x >= 0 && x < 400)));
  return ok ? null : 'ceiling tiles';
}
