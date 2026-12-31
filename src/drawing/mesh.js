// Solid shapes in meters and a plain renderer for them. Points are [x, up, z], with x and z as on the plan.
// No interface code and no libraries: a picture is an array of bytes, so it can be checked without a screen.
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => { const l = Math.hypot(...v); return l > 1e-12 ? v.map(x => x / l) : [0, 0, 0]; };
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));

/** eye: where the light comes from, a little above the lens, so every side in view has some light. */
export function createMesh(eye) {
  const tris = [], lamp = [eye[0], eye[1] + 1.2, eye[2]];
  const lit = (p, n) => 0.6 + 0.4 * Math.abs(dot(n, unit(sub(lamp, p))));
  const tri = (a, b, c, color, na, nb = na, nc = na) => { const n = na ?? unit(cross(sub(b, a), sub(c, a))); tris.push({ p: [a, b, c], s: [lit(a, n), lit(b, nb ?? n), lit(c, nc ?? n)], color }); };
  const m = {
    tris,
    /** corners in order around it. It must bulge outward everywhere. */
    flat(points, color) { const c = rgb(color); for (let i = 2; i < points.length; i++) tri(points[0], points[i - 1], points[i], c); },
    /** f(i, j) gives the points of a grid of nu by nv cells, lit as one smooth surface. */
    surface(f, nu, nv, color) {
      const c = rgb(color), P = Array.from({ length: nu + 1 }, (_, i) => Array.from({ length: nv + 1 }, (_, j) => f(i, j)));
      const N = P.map((row, i) => row.map((_, j) => unit(cross(sub(f(i + 0.5, j), f(i - 0.5, j)), sub(f(i, j + 0.5), f(i, j - 0.5))))));
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        tri(P[i][j], P[i + 1][j], P[i + 1][j + 1], c, N[i][j], N[i + 1][j], N[i + 1][j + 1]); tri(P[i][j], P[i + 1][j + 1], P[i][j + 1], c, N[i][j], N[i + 1][j + 1], N[i][j + 1]);
      }
    },
  };
  return m;
}
/** Shapes in a frame of their own: x to the right of what is drawn as it sees it, y up, z ahead. at: its spot on the floor. ahead: a direction on the plan. */
export function frame(mesh, at, ahead) {
  const l = Math.hypot(...ahead) || 1, f = [ahead[0] / l, ahead[1] / l], r = [-f[1], f[0]], to = ([x, y, z]) => [at[0] + r[0] * x + f[0] * z, y, at[1] + r[1] * x + f[1] * z];
  const g = {
    to, flat: (pts, color) => mesh.flat(pts.map(to), color),
    /** x0 to x1, y0 to y1, z0 to z1 */
    box([x0, x1], [y0, y1], [z0, z1], color) {
      const v = (i, j, k) => [i ? x1 : x0, j ? y1 : y0, k ? z1 : z0];
      for (const k of [0, 1]) { g.flat([v(0, 0, k), v(1, 0, k), v(1, 1, k), v(0, 1, k)], color); g.flat([v(k, 0, 0), v(k, 1, 0), v(k, 1, 1), v(k, 0, 1)], color); g.flat([v(0, k, 0), v(1, k, 0), v(1, k, 1), v(0, k, 1)], color); }
    },
    ball: ([x, y, z], [a, b, c], color, n = 12) => mesh.surface((i, j) => { const t = Math.PI * i / n, q = Math.PI * j / n; return to([x + a * Math.sin(t) * Math.cos(q), y + b * Math.cos(t), z + c * Math.sin(t) * Math.sin(q)]); }, n, 2 * n, color),
    /** rings: [y, half width, half depth, z] from one end to the other */
    stack: (rings, color, n = 24) => mesh.surface((i, j) => { const k = Math.max(0, Math.min(rings.length - 1.001, i)), t = k - Math.floor(k), [y, a, b, z] = rings[Math.floor(k)].map((v, q) => v + (rings[Math.floor(k) + 1][q] - v) * t), w = 2 * Math.PI * j / n; return to([a * Math.cos(w), y, z + b * Math.sin(w)]); }, rings.length - 1, n, color),
    /** A round bar from a to b, with a round end at each. */
    bar(a, b, ra, rb, color, n = 10) {
      const d = unit(sub(b, a)), u = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(d, u);
      mesh.surface((i, j) => { const t = i, w = 2 * Math.PI * j / n, rad = ra + (rb - ra) * t; return to(a.map((q, k) => q + (b[k] - q) * t + rad * (u[k] * Math.cos(w) + v[k] * Math.sin(w)))); }, 1, n, color);
      if (ra > 0.02) { g.ball(a, [ra, ra, ra], color, 6); g.ball(b, [rb, rb, rb], color, 6); }
    },
  };
  return g;
}

/**
 * A lens at eye looking along dir ([x, z] on the plan) and tilted up by tilt degrees.
 * -> see(point) gives { x, y, z }: x to the right and y up, both 1 at the sides of the picture's width, z along the lens.
 */
export function lens({ eye, dir, tilt, hfov }) {
  const t = tilt * Math.PI / 180, l = Math.hypot(...dir), f = [dir[0] / l, dir[1] / l], h = Math.tan(hfov * Math.PI / 360);
  const F = [f[0] * Math.cos(t), Math.sin(t), f[1] * Math.cos(t)], R = [-f[1], 0, f[0]], U = [-f[0] * Math.sin(t), Math.cos(t), -f[1] * Math.sin(t)];
  const into = p => { const d = sub(p, eye); return [dot(d, R) / h, dot(d, U) / h, dot(d, F)]; };
  return { into, see: p => { const [x, y, z] = into(p); return z > 0.01 ? { x: x / z, y: y / z, z } : null; } };
}
const NEAR = 0.05;
/** Draws the shapes nearest first at every pixel. part: { x, y, zoom } to enlarge one spot of the picture. -> RGBA bytes */
export function render(tris, camera, width, height, { x: ox = 0, y: oy = 0, zoom = 1 } = {}, back = '#b9c2c5') {
  const out = new Uint8ClampedArray(width * height * 4), depth = new Float32Array(width * height), [br, bg, bb] = rgb(back), { into } = lens(camera), k = width / 2 * zoom;
  for (let i = 0; i < out.length; i += 4) { out[i] = br; out[i + 1] = bg; out[i + 2] = bb; out[i + 3] = 255; }
  const paint = (a, b, c, [cr, cg, cb]) => {
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(det) < 1e-9) return;
    const slope = i => { const p = b[i] - a[i], q = c[i] - a[i], gx = (p * (c[1] - a[1]) - q * (b[1] - a[1])) / det, gy = (q * (b[0] - a[0]) - p * (c[0] - a[0])) / det; return [gx, gy, a[i] - gx * a[0] - gy * a[1]]; };
    const [qx, qy, q0] = slope(2), [sx, sy, s0] = slope(3), edges = [[a, b], [b, c], [c, a]];
    const y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)), y1 = Math.min(height - 1, Math.ceil(Math.max(a[1], b[1], c[1]) - 0.5) - 1);
    for (let y = y0; y <= y1; y++) {
      const m = y + 0.5; let lo = Infinity, hi = -Infinity;
      for (const [p, q] of edges) if ((p[1] <= m) !== (q[1] <= m)) { const x = p[0] + (m - p[1]) / (q[1] - p[1]) * (q[0] - p[0]); if (x < lo) lo = x; if (x > hi) hi = x; }
      const x0 = Math.max(0, Math.ceil(lo - 0.5)), x1 = Math.min(width - 1, Math.ceil(hi - 0.5) - 1);
      let q = qx * (x0 + 0.5) + qy * m + q0, s = sx * (x0 + 0.5) + sy * m + s0, i = y * width + x0;
      for (let x = x0; x <= x1; x++, i++, q += qx, s += sx) if (q > depth[i]) { depth[i] = q; out[i * 4] = cr * s; out[i * 4 + 1] = cg * s; out[i * 4 + 2] = cb * s; }
    }
  };
  const flat = ([x, y, z, s]) => [width / 2 + (x / z - ox) * k, height / 2 - (y / z - oy) * k, 1 / z, s];
  for (const t of tris) {
    const v = t.p.map((p, i) => [...into(p), t.s[i]]);
    if (v.every(p => p[2] < NEAR)) continue;
    const cut = v.every(p => p[2] >= NEAR) ? v : v.flatMap((p, i) => { const q = v[(i + 1) % 3], on = p[2] >= NEAR, w = (NEAR - p[2]) / (q[2] - p[2]); return [...(on ? [p] : []), ...(on !== (q[2] >= NEAR) ? [p.map((a, j) => a + (q[j] - a) * w)] : [])]; });
    const s = cut.map(flat);
    for (let i = 2; i < s.length; i++) paint(s[0], s[i - 1], s[i], t.color);
  }
  return out;
}
