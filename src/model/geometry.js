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

/** Closed loops of walls, following each wall from its left end to its right end. */
export function traceLoops(ends, nodeOf) {
  const loops = [], used = new Set();
  for (const first of ends) {
    if (used.has(first.id)) continue;
    const path = [];
    let e = first;
    while (e && !path.includes(e)) { path.push(e); const n = nodeOf(e.id, 'b'); e = ends.find(x => !used.has(x.id) && nodeOf(x.id, 'a') === n); }
    if (e !== first || path.length < 3) continue;
    path.forEach(x => used.add(x.id));
    const area = path.reduce((s, x) => s + cross(x.a, x.b), 0) / 2;
    loops.push({ walls: path.map(x => x.id), area }); // positive: room outline, negative: column
  }
  return loops;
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
