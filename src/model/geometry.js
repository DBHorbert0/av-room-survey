// Plan geometry in meters on the floor plane, points as [x, z]. No interface code.
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const len = a => Math.hypot(a[0], a[1]);
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0];

/** Even-odd test against loose wall lines [{a,b}]. Works for columns inside a room. */
export function insideWalls([x, y], walls) {
  let inside = false;
  for (const { a, b } of walls)
    if ((a[1] > y) !== (b[1] > y) && x < a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) inside = !inside;
  return inside;
}

/** Joins wall ends that nearly meet. A wall's own two ends are never joined. */
export function cluster(ends, tolerance = 0.25) {
  const pts = ends.flatMap(e => [{ key: `${e.id}|a`, wall: e.id, p: e.a }, { key: `${e.id}|b`, wall: e.id, p: e.b }]);
  const group = pts.map(p => [p]);
  const pairs = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    const d = len(sub(pts[i].p, pts[j].p));
    if (d <= tolerance && pts[i].wall !== pts[j].wall) pairs.push([d, i, j]);
  }
  pairs.sort((a, b) => a[0] - b[0]);
  for (const [, i, j] of pairs) {
    const A = group[i], B = group[j];
    if (A === B || A.some(p => B.some(q => q.wall === p.wall))) continue;
    A.push(...B);
    for (const p of B) group[pts.indexOf(p)] = A;
  }
  const sets = [...new Set(group)], index = new Map();
  sets.forEach((g, i) => g.forEach(p => index.set(p.key, i)));
  const nodes = sets.map(g => [0, 1].map(k => g.reduce((s, p) => s + p.p[k], 0) / g.length));
  return { nodes, nodeOf: (id, end) => index.get(`${id}|${end}`) };
}

/** Where plan point p goes when walls [{a,b}] move from `before` to `after`: it follows the walls it is near. */
export function follow(p, before, after) {
  let W = 0, dx = 0, dz = 0;
  before.forEach((e, i) => {
    const d = sub(e.b, e.a), t = Math.max(0, Math.min(1, ((p[0] - e.a[0]) * d[0] + (p[1] - e.a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)));
    const q = [e.a[0] + d[0] * t, e.a[1] + d[1] * t], k = 1 / (len(sub(p, q)) ** 2 + 1e-4) ** 2, w = after[i];
    W += k;
    dx += k * ((w.a[0] - e.a[0]) * (1 - t) + (w.b[0] - e.b[0]) * t);
    dz += k * ((w.a[1] - e.a[1]) * (1 - t) + (w.b[1] - e.b[1]) * t);
  });
  return W ? [p[0] + dx / W, p[1] + dz / W] : p;
}

const shoelace = pts => pts.reduce((s, p, i) => s + cross(p, pts[(i + 1) % pts.length]), 0) / 2;
const inPolygon = (p, pts) => insideWalls(p, pts.map((a, i) => ({ a, b: pts[(i + 1) % pts.length] })));

/**
 * Finds the room outline among walls that may also divide it, stand free in it, or lead nowhere.
 * Walls may meet three at a corner (a closet) or end partway along another wall (not in a typed-in
 * room, where that means a wrong length). Which way each wall runs does not matter.
 * -> loops    [{ walls, area, edges }] outlines clockwise with positive area, columns negative
 *    inward   Map(wall id -> does the room lie on the right-hand side going a -> b, seen from above)
 *    dividers Set of wall ids with floor on both sides
 *    outside  [{ id, length }] dead-end stretches beyond every outline: a sign that walls are missing
 */
export function traceOutline(ends, { nodes, nodeOf }, { tees = true } = {}) {
  const pos = nodes.map(p => [...p]), uses = nodes.map(() => 0);
  for (const e of ends) { uses[nodeOf(e.id, 'a')]++; uses[nodeOf(e.id, 'b')]++; }
  // Cut a wall where a loose end of another meets it partway along.
  const cuts = new Map(ends.map(e => [e.id, []]));
  if (tees) uses.forEach((n, i) => {
    if (n !== 1) return;
    const own = ends.find(e => nodeOf(e.id, 'a') === i || nodeOf(e.id, 'b') === i);
    let best = null;
    for (const e of ends) {
      const a = nodeOf(e.id, 'a'), b = nodeOf(e.id, 'b');
      if (e === own || [a, b].some(k => k === nodeOf(own.id, 'a') || k === nodeOf(own.id, 'b'))) continue;
      const d = sub(nodes[b], nodes[a]), v = sub(nodes[i], nodes[a]), t = (v[0] * d[0] + v[1] * d[1]) / (d[0] ** 2 + d[1] ** 2), off = Math.abs(cross(d, v)) / len(d);
      if (t > 0 && t < 1 && off <= 0.25 && !(best?.off <= off)) best = { e, t, off, p: [nodes[a][0] + d[0] * t, nodes[a][1] + d[1] * t] };
    }
    if (best) { cuts.get(best.e.id).push({ t: best.t, i }); pos[i] = best.p; }
  });
  const pieces = ends.flatMap(e => {
    const stops = [nodeOf(e.id, 'a'), ...cuts.get(e.id).sort((p, q) => p.t - q.t).map(c => c.i), nodeOf(e.id, 'b')];
    return stops.slice(1).map((q, k) => ({ id: e.id, p: stops[k], q }));
  });
  // Set dead ends aside until only closed shapes are left.
  let live = pieces;
  for (;;) {
    const n = pos.map(() => 0);
    for (const s of live) { n[s.p]++; n[s.q]++; }
    const next = live.filter(s => n[s.p] > 1 && n[s.q] > 1);
    if (next.length === live.length) break;
    live = next;
  }
  // Walk around every area, always taking the next wall in turn at each corner.
  const half = live.flatMap((s, k) => [{ s, k, from: s.p, to: s.q, ahead: true }, { s, k, from: s.q, to: s.p, ahead: false }]);
  half.forEach((h, i) => { h.twin = half[i ^ 1]; const d = sub(pos[h.to], pos[h.from]); h.angle = Math.atan2(d[1], d[0]); });
  const around = pos.map((_, i) => half.filter(h => h.from === i).sort((x, y) => x.angle - y.angle || (x.k - y.k) * (x.from < x.to ? 1 : -1)));
  const faces = [];
  for (const first of half) {
    if (first.face) continue;
    const face = { path: [] };
    for (let h = first; !h.face; ) { h.face = face; face.path.push(h); const r = around[h.to]; h = r[(r.indexOf(h.twin) + r.length - 1) % r.length]; }
    face.pts = face.path.map(h => pos[h.from]);
    face.area = shoelace(face.pts);
    faces.push(face);
  }
  // The walk around the outside of each group of joined walls has negative area.
  const rims = faces.filter(f => f.area < -0.01);
  for (const r of rims) r.column = rims.some(o => o !== r && o.area < r.area && inPolygon(r.pts[0], o.pts));
  const roots = rims.filter(r => !r.column);

  const inward = new Map(), dividers = new Set(), seen = new Map();
  for (const h of half) {
    const f = h.face, size = f.column ? Infinity : f.area; // the room is outside a column, else the larger side
    if (size > 0.01 && !(seen.get(h.s.id) >= size)) { seen.set(h.s.id, size); inward.set(h.s.id, h.ahead); }
    if (h.ahead && f.area > 0.01 && h.twin.face.area > 0.01) dividers.add(h.s.id);
  }
  const loops = rims.map(r => {
    const path = r.column ? r.path : r.path.map(h => h.twin).reverse();
    const least = path.reduce((b, h, i) => { const k = pos[h.from][0] + pos[h.from][1]; return k < b.k - 1e-6 ? { k, i } : b; }, { k: Infinity, i: 0 }).i;
    const turned = [...path.slice(least), ...path.slice(0, least)];
    return { walls: [...new Set(turned.map(h => h.s.id))], area: r.column ? r.area : -r.area, edges: turned.map(h => ({ a: pos[h.from], b: pos[h.to] })) };
  });
  const outside = pieces.filter(s => !live.includes(s)).flatMap(s => {
    const a = pos[s.p], b = pos[s.q];
    return roots.some(r => inPolygon([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], r.pts)) ? [] : [{ id: s.id, length: len(sub(b, a)) }];
  });
  return { loops, inward, dividers, outside };
}

/**
 * Moves the corners so entered lengths hold exactly where they can, wall
 * directions stay as scanned, and the slack goes into the unmeasured walls.
 * walls: [{ id, a, b, u, target, fixed }] -> { points, nodeOf }
 */
export function solveCorners(walls) {
  const { nodes, nodeOf } = cluster(walls);
  const N = nodes.length * 2, M = Array.from({ length: N }, () => new Float64Array(N + 1));
  // One weighted equation: sum(coef * unknown) = rhs
  const add = (terms, rhs, w) => {
    for (const [i, ci] of terms) { for (const [j, cj] of terms) M[i][j] += w * ci * cj; M[i][N] += w * ci * rhs; }
  };
  nodes.forEach((p, i) => { add([[2 * i, 1]], p[0], 1e-4); add([[2 * i + 1, 1]], p[1], 1e-4); });
  for (const w of walls) {
    const a = nodeOf(w.id, 'a') * 2, b = nodeOf(w.id, 'b') * 2, [x, y] = w.u;
    add([[b, x], [b + 1, y], [a, -x], [a + 1, -y]], w.target, w.fixed ? 1e6 : 1 / Math.max(w.target, 0.5));
    add([[b, -y], [b + 1, x], [a, y], [a + 1, -x]], 0, 1e3);
  }
  // A partition that ends partway along another wall stays on that wall.
  nodes.forEach((p, i) => {
    if (walls.filter(w => nodeOf(w.id, 'a') === i || nodeOf(w.id, 'b') === i).length !== 1) return;
    for (const w of walls) {
      const a = nodeOf(w.id, 'a'), b = nodeOf(w.id, 'b');
      if (a === i || b === i) continue;
      const d = sub(p, nodes[a]), L = len(sub(nodes[b], nodes[a])), t = (d[0] * w.u[0] + d[1] * w.u[1]) / L, off = cross(w.u, d);
      if (t <= 0 || t >= 1 || Math.abs(off) > 0.25) continue;
      const [x, y] = w.u, row = (n, c) => [[2 * n, -y * c], [2 * n + 1, x * c]];
      add([...row(i, 1), ...row(a, t - 1), ...row(b, -t)], off, 1e3);
      break;
    }
  });
  for (let i = 0; i < N; i++) {
    let p = i;
    for (let r = i + 1; r < N; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = i + 1; r < N; r++) {
      const f = M[r][i] / M[i][i];
      if (f) for (let k = i; k <= N; k++) M[r][k] -= f * M[i][k];
    }
  }
  const v = new Float64Array(N);
  for (let i = N - 1; i >= 0; i--) {
    let s = M[i][N];
    for (let k = i + 1; k < N; k++) s -= M[i][k] * v[k];
    v[i] = s / M[i][i];
  }
  return { points: nodes.map((_, i) => [v[2 * i], v[2 * i + 1]]), nodeOf };
}
