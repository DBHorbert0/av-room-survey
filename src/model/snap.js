// Snapping for items moved on the plan. Meters on the resolved plan. No interface code.
// An item lines up with other items first, then keeps their spacing, then sits a round distance from a wall.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const SNAP_STEP = 6 * 0.0254; // from walls

/** The room's main direction: along its longest wall. */
export const planAxis = walls => [...walls].sort((a, b) => b.length - a.length)[0]?.u ?? [1, 0];

/** Changes between plan points and distances along and across the main direction. */
const frame = u => { const v = [-u[1], u[0]]; return { to: p => [dot(p, u), dot(p, v)], from: q => [u[0] * q[0] + v[0] * q[1], u[1] * q[0] + v[1] * q[1]] }; };

/** Directions for drawing on the plan: across the page, then down it, square to the longest wall. */
export function planFrame(walls) {
  let u = planAxis(walls);
  if (Math.abs(u[0]) < Math.abs(u[1])) u = [-u[1], u[0]];
  return { u: u[0] < 0 ? [-u[0], -u[1]] : u, ...frame(u[0] < 0 ? [-u[0], -u[1]] : u) };
}

/** Nearest wall each way from q in direction k, counting only walls square to it. -> [low, high], null where there is none */
function sides(q, k, walls) {
  const out = [null, null], o = 1 - k;
  for (const [a, b] of walls) {
    if (Math.abs(a[k] - b[k]) > 0.035 * Math.abs(a[o] - b[o])) continue; // more than about 2 degrees off square
    if (q[o] < Math.min(a[o], b[o]) - 0.01 || q[o] > Math.max(a[o], b[o]) + 0.01) continue;
    const at = a[k] + (b[k] - a[k]) * (q[o] - a[o]) / (b[o] - a[o]);
    if (at <= q[k] && (out[0] == null || at > out[0])) out[0] = at;
    if (at >= q[k] && (out[1] == null || at < out[1])) out[1] = at;
  }
  return out;
}
const nearestSide = (s, x) => (s[0] == null ? s[1] : s[1] == null ? s[0] : x - s[0] <= s[1] - x ? s[0] : s[1]);
const closest = (list, x, tolerance) => list.filter(c => Math.abs(c.at - x) <= tolerance).sort((a, b) => Math.abs(a.at - x) - Math.abs(b.at - x))[0];

/** Puts the corner of an area on a wall that is close, else a round distance from the nearest one, or from the opposite corner. */
export function snapCorner(p, { walls, from = null, tolerance = 0.15, step = SNAP_STEP }) {
  const f = frame(planAxis(walls)), W = walls.map(w => [f.to(w.a), f.to(w.b)]), q = f.to(p), base = from && f.to(from), out = [...q];
  for (const k of [0, 1]) {
    const w = nearestSide(sides(q, k, W), q[k]);
    if (w != null && Math.abs(q[k] - w) <= tolerance) out[k] = w;
    else if (base || w != null) { const o = base ? base[k] : w; out[k] = o + Math.round((q[k] - o) / step) * step; }
  }
  return f.from(out);
}

/**
 * p: where the item was dragged to. items: other equipment. marks: points to line up with only, such as table centers.
 * -> { p, why: [along, across] each 'item' | 'center' | 'spacing' | 'wall' | null, guides: [{ a, b, kind }] }
 */
export function snapPoint(p, { walls, items = [], marks = [], tolerance = 0.15, step = SNAP_STEP }) {
  const f = frame(planAxis(walls)), q = f.to(p), W = walls.map(w => [f.to(w.a), f.to(w.b)]), I = items.map(f.to), M = [...I, ...marks.map(f.to)], why = [null, null], ref = [null, null];
  const start = [...q];
  for (const k of [0, 1]) {
    const s = sides(start, k, W), mid = s[0] != null && s[1] != null ? [{ at: (s[0] + s[1]) / 2, why: 'center' }] : [];
    const hit = closest([...M.map(m => ({ at: m[k], why: 'item' })), ...mid], start[k], tolerance);
    if (hit) { q[k] = hit.at; why[k] = hit.why; }
  }
  for (const k of [0, 1]) if (!why[k] && why[1 - k]) {
    const row = I.filter(m => Math.abs(m[1 - k] - q[1 - k]) < 0.02).sort((a, b) => a[k] - b[k]);
    const next = row.slice(1).flatMap((b, i) => { const a = row[i], d = b[k] - a[k]; return d < 0.3 ? [] : [{ at: a[k] - d, ref: a }, { at: b[k] + d, ref: b }, ...(d > 0.6 ? [{ at: a[k] + d / 2, ref: a }] : [])]; });
    const hit = closest(next, q[k], tolerance);
    if (hit) { q[k] = hit.at; why[k] = 'spacing'; ref[k] = hit.ref; }
  }
  for (const k of [0, 1]) if (!why[k] && step) {
    const w = nearestSide(sides(q, k, W), q[k]);
    if (w == null) continue;
    const d = q[k] - w;
    q[k] = w + Math.sign(d || 1) * Math.max(1, Math.round(Math.abs(d) / step)) * step; why[k] = 'wall';
  }
  const guides = wallGuides(q, W, f);
  for (const k of [0, 1]) {
    if (why[k] === 'spacing') guides.push({ a: f.from(q), b: f.from(ref[k]), kind: 'spacing' });
    if (why[k] === 'center') { const s = sides(q, k, W); if (s[0] != null && s[1] != null) guides.push({ a: f.from(k ? [q[0], s[0]] : [s[0], q[1]]), b: f.from(k ? [q[0], s[1]] : [s[1], q[1]]), kind: 'center' }); }
    if (why[k] === 'item') {
      const m = M.filter(x => Math.abs(x[k] - q[k]) < 0.005).sort((a, b) => Math.abs(a[1 - k] - q[1 - k]) - Math.abs(b[1 - k] - q[1 - k]))[0];
      if (m && Math.abs(m[1 - k] - q[1 - k]) > 0.01) guides.push({ a: f.from(q), b: f.from(m), kind: 'item' });
    }
  }
  return { p: f.from(q), why, guides };
}
const wallGuides = (q, W, f) => [0, 1].flatMap(k => { const w = nearestSide(sides(q, k, W), q[k]); return w == null ? [] : [{ a: f.from(q), b: f.from(k ? [q[0], w] : [w, q[1]]), kind: 'wall' }]; });
/** How far a point is from the nearest wall each way, as lines to draw. */
export const distances = (p, walls) => { const f = frame(planAxis(walls)); return wallGuides(f.to(p), walls.map(w => [f.to(w.a), f.to(w.b)]), f); };

/** Snaps a spot along one wall: the middle, in line with a point in the room, or a round distance from the nearer corner. beside: spots next to something else on the wall, tried first. */
export function snapAlong(along, { wall, points = [], beside = [], tolerance = 0.15, step = SNAP_STEP }) {
  const L = wall.length, x = Math.max(0, Math.min(L, along));
  const list = [{ at: L / 2, why: 'center' }, ...points.map(p => ({ at: dot([p[0] - wall.a[0], p[1] - wall.a[1]], wall.u), why: 'item', p }))].filter(c => c.at >= 0 && c.at <= L);
  const hit = closest(beside.filter(t => t >= 0 && t <= L).map(at => ({ at, why: 'beside' })), x, tolerance * 1.5) ?? closest(list, x, tolerance), spot = t => [wall.a[0] + wall.u[0] * t, wall.a[1] + wall.u[1] * t];
  const near = x <= L / 2 ? 0 : L, round = Math.round(Math.abs(x - near) / step) * step;
  const at = hit ? hit.at : near ? L - round : round;
  return { along: at, why: hit?.why ?? 'wall', guides: [{ a: spot(at), b: spot(near), kind: 'wall' }, ...(hit?.p ? [{ a: spot(at), b: hit.p, kind: 'item' }] : [])] };
}
