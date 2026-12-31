// The room as a camera in it would see it: walls, openings, furniture, displays and a person or two.
// Built from the resolved room and the calculator results. No interface code.
// ASSUMPTIONS: furniture is plain shapes at its scanned or entered size and place, people are 6 ft tall, and lenses
// do not distort. It shows angle, framing and what is in the way, not light, color or picture quality.
import { createMesh, frame, lens } from './mesh.js';
import { insideWalls, sub, len } from '../model/geometry.js';
import { viewMiddle, shotFrame } from '../calculators/shots.js';

const SKIN = '#d29a76', HAIR = '#3a281d', SUIT = '#1f3b63', DARK = '#2b3036', FROM_WALL = 0.25;
const onEdge = (p, a, b) => { const d = sub(b, a), t = Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1e-9))); return [a[0] + d[0] * t, a[1] + d[1] * t]; };
const local = (o, p) => { const d = sub(p, o.center); return [d[0] * o.axis[0] + d[1] * o.axis[1], -d[0] * o.axis[1] + d[1] * o.axis[0]]; };

/** Someone cannot sit in a table or in a wall: the nearest spot beside it instead. */
export function seatNear(room, spot) {
  let p = spot;
  for (const o of room.objects) if (['table', 'storage'].includes(o.kind)) {
    const [x, z] = local(o, p), a = o.width / 2 + 0.2, b = o.depth / 2 + 0.2;
    if (Math.abs(x) >= a || Math.abs(z) >= b) continue;
    const side = a - Math.abs(x) < b - Math.abs(z), nx = side ? a * (x < 0 ? -1 : 1) : x, nz = side ? z : b * (z < 0 ? -1 : 1), [u, v] = o.axis;
    p = [o.center[0] + u * nx - v * nz, o.center[1] + v * nx + u * nz];
  }
  for (const w of room.walls) {
    const q = onEdge(p, w.a, w.b), d = sub(p, q), l = len(d);
    if (l < FROM_WALL) p = [q[0] - w.out[0] * FROM_WALL, q[1] - w.out[1] * FROM_WALL];
  }
  return room.closed && !insideWalls(p, room.edges) ? spot : p;
}

/** Faces along z, with the top of the head at T. */
function person(g, T, standing) {
  const shoulder = T - 0.32, hip = T - 0.9;
  const body = [[hip - 0.04, 0.155, 0.11, 0], [hip + 0.12, 0.15, 0.105, 0], [shoulder - 0.2, 0.175, 0.12, 0], [shoulder - 0.07, 0.185, 0.11, 0], [shoulder - 0.03, 0.165, 0.095, 0], [shoulder + 0.01, 0.1, 0.075, -0.005], [shoulder + 0.05, 0.062, 0.06, -0.005]];
  g.stack(body, SUIT);
  // Shirt and tie lie on the chest, in strips that follow its curve.
  const chest = (x, y) => { const i = Math.max(1, body.findIndex(r => r[0] >= y)), t = (y - body[i - 1][0]) / (body[i][0] - body[i - 1][0]), [, a, b, z] = body[i - 1].map((v, k) => v + (body[i][k] - v) * t); return z + b * Math.sqrt(Math.max(0, 1 - (x / a) ** 2)); };
  const strip = (y0, y1, w0, w1, up, color) => { const v = (x, y) => [x, y, chest(x, y) + up]; for (let i = -2; i < 2; i++) g.flat([v(i / 2 * w0, y0), v((i + 1) / 2 * w0, y0), v((i + 1) / 2 * w1, y1), v(i / 2 * w1, y1)], color); };
  const top = shoulder + 0.03, low = shoulder - 0.2, wide = y => 0.004 + 0.05 * (y - low) / (top - low);
  for (let i = 0; i < 12; i++) { const y0 = low + (top - low) * i / 12, y1 = low + (top - low) * (i + 1) / 12; strip(y0, y1, wide(y0), wide(y1), 0.004, '#f4f4f0'); }
  for (let i = 0, y = low; y < top - 0.02; i++, y += 0.008) strip(y, y + 0.008, Math.min(0.018, wide(y)), Math.min(0.018, wide(y + 0.008)), 0.008, i % 2 ? '#b3261b' : '#7c1510');
  g.bar([0, shoulder, 0], [0, T - 0.18, 0.005], 0.052, 0.05, '#b97f5c');
  g.ball([0, T - 0.118, 0.005], [0.077, 0.114, 0.095], SKIN, 20); g.ball([0, T - 0.09, -0.008], [0.083, 0.093, 0.1], HAIR, 20);
  g.ball([0, T - 0.137, 0.1], [0.013, 0.02, 0.016], '#c98f6b', 8);
  g.ball([0, T - 0.178, 0.078], [0.026, 0.0055, 0.012], '#a04f45', 8);
  for (const s of [-1, 1]) {
    g.ball([s * 0.078, T - 0.125, 0], [0.012, 0.03, 0.018], '#c98f6b', 6);
    g.ball([s * 0.031, T - 0.112, 0.0835], [0.014, 0.0075, 0.009], '#ffffff', 10); g.ball([s * 0.031, T - 0.112, 0.0895], [0.0058, 0.0058, 0.0045], '#24382a', 8);
    g.bar([s * 0.015, T - 0.092, 0.095], [s * 0.048, T - 0.093, 0.08], 0.0035, 0.0025, HAIR, 6);
    const rim = [[0.012, -0.097, 0.104], [0.054, -0.097, 0.092], [0.052, -0.13, 0.092], [0.014, -0.13, 0.104]].map(([x, y, z]) => [s * x, T + y, z]); // glasses
    rim.forEach((p, i) => g.bar(p, rim[(i + 1) % 4], 0.0014, 0.0014, '#16181a', 5)); g.bar(rim[1], [s * 0.08, T - 0.105, 0], 0.0014, 0.0014, '#16181a', 5);
  }
  g.bar([-0.013, T - 0.108, 0.104], [0.013, T - 0.108, 0.104], 0.0014, 0.0014, '#16181a', 5);
  for (const s of [-1, 1]) {
    const elbow = standing ? [s * 0.235, shoulder - 0.32, -0.02] : [s * 0.24, shoulder - 0.27, 0.07], hand = standing ? [s * 0.22, shoulder - 0.56, 0.05] : [s * 0.1, shoulder - 0.3, 0.32];
    g.bar([s * 0.165, shoulder - 0.085, 0], elbow, 0.055, 0.042, SUIT); g.bar(elbow, hand, 0.042, 0.032, SUIT); g.ball(hand.map((v, i) => v + (standing ? [0, -0.06, 0.005] : [-s * 0.03, 0, 0.05])[i]), standing ? [0.03, 0.055, 0.035] : [0.035, 0.022, 0.055], SKIN, 8);
    if (standing) { g.bar([s * 0.085, hip, 0], [s * 0.095, 0.09, -0.01], 0.085, 0.052, DARK); g.box(s < 0 ? [-0.145, -0.05] : [0.05, 0.145], [0, 0.075], [-0.08, 0.19], '#16181a'); }
    else { const seat = Math.max(0.3, hip + 0.02); g.bar([s * 0.09, seat, 0.02], [s * 0.1, seat, 0.42], 0.078, 0.06, DARK); g.bar([s * 0.1, seat - 0.03, 0.43], [s * 0.1, 0.08, 0.4], 0.055, 0.045, DARK); g.box(s < 0 ? [-0.145, -0.055] : [0.055, 0.145], [0, 0.075], [0.33, 0.58], '#16181a'); }
  }
  if (!standing) chair(g, 0.5, 0.5, Math.max(0.8, T - 0.45), Math.max(0.24, hip - 0.06), -0.13);
}
/** seat: its height. back: how far forward the front of the backrest is. */
function chair(g, w, d, h, seat = Math.min(0.46, h * 0.52), back = -d / 2 + 0.06) {
  const c = '#4a525a'; g.box([-w / 2, w / 2], [seat - 0.07, seat], [back - 0.02, back + d - 0.06], c); g.box([-w / 2 + 0.03, w / 2 - 0.03], [seat + 0.08, h], [back - 0.06, back], c);
  g.box([-0.03, 0.03], [0.06, seat - 0.07], [back + d / 2 - 0.06, back + d / 2], '#30363b'); g.box([-w / 2, w / 2], [0.02, 0.06], [back + d / 2 - 0.06, back + d / 2], '#30363b'); g.box([-0.03, 0.03], [0.02, 0.06], [back, back + d - 0.06], '#30363b');
}
function furniture(mesh, room, o) {
  const [u, v] = o.axis, g = frame(mesh, o.center, [-v, u]), x = [-o.width / 2, o.width / 2], z = [-o.depth / 2, o.depth / 2], y0 = o.bottom, y1 = o.bottom + o.height;
  if (o.kind === 'table') {
    const inset = Math.min(0.3, o.width / 5), leg = Math.min(0.12, o.depth / 5);
    g.box(x, [y1 - 0.04, y1], z, '#94704f');
    for (const s of [-1, 1]) { const m = s * (o.width / 2 - inset); g.box([m - 0.04, m + 0.04], [y0, y1 - 0.04], [z[0] + leg, z[1] - leg], '#6d4f36'); }
  } else if (o.kind === 'chair') {
    // The scan says which way a chair lies, not reliably which end is the front. It faces the nearest table.
    const t = room.objects.filter(q => q.kind === 'table').map(q => { const [a, b] = local(q, o.center), k = [Math.max(-q.width / 2, Math.min(q.width / 2, a)), Math.max(-q.depth / 2, Math.min(q.depth / 2, b))]; return [q.center[0] + q.axis[0] * k[0] - q.axis[1] * k[1] - o.center[0], q.center[1] + q.axis[1] * k[0] + q.axis[0] * k[1] - o.center[1]]; }).sort((a, b) => len(a) - len(b))[0];
    const flip = !o.faced && t && len(t) < 2 && t[0] * -v + t[1] * u < 0; chair(flip ? frame(mesh, o.center, [v, -u]) : g, o.width, o.depth, y1);
  } else if (o.kind === 'sofa') { g.box(x, [y0, y0 + o.height * 0.5], z, '#66707a'); g.box(x, [y0 + o.height * 0.5, y1], [z[0], z[0] + o.depth * 0.3], '#66707a'); }
  else if (o.kind === 'television') g.box(x, [y0, y1], z, '#1c2126');
  else if (o.kind === 'lectern') { g.box(x.map(v => v * 0.8), [y0, y1 - 0.06], z.map(v => v * 0.7), '#7a5a3e'); g.box(x, [y1 - 0.06, y1], z, '#94704f'); }
  else g.box(x, [y0, y1], z, { storage: '#a08a6c', refrigerator: '#d8dcde', sink: '#d8dcde', toilet: '#e8eaea', bathtub: '#e8eaea', bed: '#9aa7b5', fireplace: '#8b6f5c', stairs: '#a39a8c' }[o.kind] ?? '#9c958a');
}

/** Where a camera's lens is and where it points for its whole area. result: what a camera calculation returned. */
export const lensOf = (r, height) => {
  const p = r.pan * Math.PI / 180, { u, out } = r.wall;
  return { eye: [r.center[0], height, r.center[1]], dir: [0, 1].map(i => -out[i] * Math.cos(p) + u[i] * Math.sin(p)), tilt: r.tilt };
};
/** Turned to one person, with their head where an operator would put it. */
export function aimAt(eye, spot, hfov, headTop) {
  const dir = sub(spot, [eye[0], eye[2]]), flat = Math.max(0.05, len(dir)), high = 2 * Math.hypot(flat, headTop - 0.3 - eye[1]) * Math.tan(hfov * Math.PI / 360) * 9 / 16;
  return { eye, dir: len(dir) > 1e-6 ? dir : [0, -1], tilt: Math.atan2(viewMiddle(high, headTop) - eye[1], flat) * 180 / Math.PI, hfov };
}
/** Degrees the lens looks down on someone's eyes. Below zero, it looks up. */
export const lookDown = (eye, spot, headTop) => Math.atan2(eye[1] - (headTop - 0.112), Math.max(0.05, len(sub(spot, [eye[0], eye[2]])))) * 180 / Math.PI;

/** people: [{ at, headTop, standing, toward }]. displays: display results to draw. -> triangles for render() */
export function roomScene(room, { eye, people = [], displays = [] }) {
  const mesh = createMesh(eye), flatEye = [eye[0], eye[2]], b = room.bounds, H = room.ceilingHeight, close = (p, more) => len(sub(p, flatEye)) < more;
  const x0 = b.minX, x1 = b.maxX, z0 = b.minZ, z1 = b.maxZ, tile = Math.max(1.2, (x1 - x0) / 24, (z1 - z0) / 24);
  for (let x = x0, i = 0; x < x1 - 1e-6; x += tile, i++) for (let z = z0, j = 0; z < z1 - 1e-6; z += tile, j++) {
    const at = y => { const a = Math.min(x1, x + tile), c = Math.min(z1, z + tile); return [[x, y, z], [a, y, z], [a, y, c], [x, y, c]]; };
    mesh.flat(at(0), (i + j) % 2 ? '#8d8376' : '#857b6f'); mesh.flat(at(H), (i + j) % 2 ? '#eceeec' : '#e4e7e5');
  }
  for (const w of room.walls) {
    const side = (flatEye[0] - w.a[0]) * w.out[0] + (flatEye[1] - w.a[1]) * w.out[1]; // above zero, the lens is behind it
    if (side > -0.02 && (!w.divider || side < 0.02)) continue;
    const s = side > 0 ? 1 : -1, at = (t, y, off) => [w.a[0] + w.u[0] * t + w.out[0] * s * off, w.base + y, w.a[1] + w.u[1] * t + w.out[1] * s * off];
    const top = w.profile ?? [[0, w.height], [w.length, w.height]], color = Math.abs(w.u[0]) > 0.7 ? '#cfd6d8' : '#c3cbce';
    for (let i = 1; i < top.length; i++) if (top[i][0] - top[i - 1][0] > 1e-4) mesh.flat([at(top[i - 1][0], 0, 0), at(top[i][0], 0, 0), at(top[i][0], top[i][1], 0), at(top[i - 1][0], top[i - 1][1], 0)], color);
    const pane = (a, c, y, h, off, fill) => mesh.flat([at(a, y, off), at(c, y, off), at(c, h, off), at(a, h, off)], fill);
    pane(0, w.length, 0, 0.1, 0.004, '#eef0ee');
    for (const o of w.openings) {
      const f = 0.05; pane(o.x0 - f, o.x1 + f, Math.max(0, o.sill - (o.sill > 0.1 ? f : 0)), o.head + f, 0.008, '#f2f3f1');
      pane(o.x0, o.x1, o.sill, o.head, 0.012, { door: '#8a6446', window: '#a9cbe0' }[o.kind] ?? '#5d666b');
      if (o.kind === 'door') pane(o.x1 - 0.14, o.x1 - 0.05, o.sill + 0.95, o.sill + 1, 0.016, '#d8dcde');
    }
  }
  const screens = displays.map(r => ({ p: r.center, r })).filter(({ p, r }) => { const f = r.wall.u, d = sub(flatEye, p), t = Math.max(-r.chosen.width / 2, Math.min(r.chosen.width / 2, d[0] * f[0] + d[1] * f[1])); return !close([p[0] + f[0] * t, p[1] + f[1] * t], 0.3); }); // not the one the lens is mounted on
  for (const { p, r } of screens) {
    const g = frame(mesh, p, r.wall.out.map(v => -v)), w = r.chosen.width / 2, y = [r.imageBottom, r.top];
    g.box([-w - 0.015, w + 0.015], [y[0] - 0.015, y[1] + 0.015], r.wall.mount ? [-0.05, 0.03] : [0.01, 0.09], '#1c2126'); const z = r.wall.mount ? 0.034 : 0.094; g.flat([[-w, y[0], z], [w, y[0], z], [w, y[1], z], [-w, y[1], z]], '#3f6c93');
    if (r.wall.mount === 'ceiling') g.box([-0.03, 0.03], [y[1], H], [-0.03, 0], '#30363b');
    if (r.wall.mount === 'cart') { g.box([-0.05, 0.05], [0.05, y[0]], [-0.05, 0], '#30363b'); g.box([-w * 0.6, w * 0.6], [0, 0.05], [-0.35, 0.35], '#30363b'); }
  }
  for (const o of room.objects) {
    const [x, z] = local(o, flatEye), inside = Math.abs(x) < o.width / 2 + 0.12 && Math.abs(z) < o.depth / 2 + 0.12;
    if (o.kind === 'television' && (inside || displays.some(r => len(sub(r.center, o.center)) < 1))) continue;
    if (inside && eye[1] < o.bottom + o.height && eye[1] > o.bottom) continue; // the lens is in it
    if (o.kind === 'chair' && people.some(p => len(sub(p.at, o.center)) < 0.5)) continue; // someone brought their own
    furniture(mesh, room, o);
  }
  for (const p of people) { const ahead = sub(p.toward, p.at); person(frame(mesh, p.at, len(ahead) > 0.05 ? ahead : sub(flatEye, p.at)), p.headTop, p.standing); }
  return mesh.tris;
}
/** Corners of the framing a shot asks for, around one person and square to the lens. Heights only tilt with the picture. */
export function shotCorners(shot, eye, spot, headTop) {
  const f = shotFrame(shot, headTop), d = sub(spot, [eye[0], eye[2]]), l = len(d) || 1, r = [-d[1] / l * f.width / 2, d[0] / l * f.width / 2];
  return [[-1, f.top], [1, f.top], [1, f.bottom], [-1, f.bottom]].map(([s, y]) => [spot[0] + s * r[0], y, spot[1] + s * r[1]]);
}
export const pictureOf = (camera, points) => { const { see } = lens(camera); return points.map(see); };
