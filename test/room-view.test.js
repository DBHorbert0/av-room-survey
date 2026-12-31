// The camera preview: what the lens sees from where it is, with the furniture in the way. The picture is checked without a screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { surveyFromSegments } from '../src/model/survey.js';
import { resolveRoom } from '../src/model/resolve.js';
import { setCalc, addZone } from '../src/model/calcs.js';
import { runCalc } from '../src/calculators/survey-calcs.js';
import { project } from '../src/calculators/camera.js';
import { shotFrame, zoomRange, zoomFor, zoomAngle } from '../src/calculators/shots.js';
import { lens, render, createMesh } from '../src/drawing/mesh.js';
import { roomScene, seatNear, lensOf, aimAt, lookDown, shotCorners, pictureOf } from '../src/drawing/room-view.js';

const FT = 0.3048, near = (a, b, t = 0.01) => assert.ok(Math.abs(a - b) <= t, `${a} is not within ${t} of ${b}`);
const room = resolveRoom(surveyFromSegments([20, 14, 20, 14].map(x => ({ length: x * FT })), 9 * FT));
const c = [(room.bounds.minX + room.bounds.maxX) / 2, (room.bounds.minZ + room.bounds.maxZ) / 2];
const table = (at, axis = [1, 0]) => ({ kind: 'table', center: at, axis, width: 2, depth: 1, height: 0.75, bottom: 0 });

test('left and right in the picture are left and right in the room', () => {
  const { see } = lens({ eye: [0, 1, 0], dir: [0, -1], tilt: 0, hfov: 90 }); // looking to the top of the plan
  near(see([1, 1, -1]).x, 1, 1e-9); near(see([0, 2, -1]).y, 1, 1e-9); near(see([-1, 0, -2]).x, -0.5, 1e-9); assert.equal(see([0, 1, 1]), null);
});
test('agrees with the camera calculator, for a camera on a wall', () => {
  const s = surveyFromSegments([20, 14, 20, 14].map(x => ({ length: x * FT })), 9 * FT), rm = resolveRoom(s), k = runCalc(s, rm, 'camera'), r = k.result, h = k.values.height, cam = { ...lensOf(r, h), hfov: r.hfov };
  for (const p of [c, r.farAt, r.nearAt]) {
    const d = [p[0] - r.center[0], p[1] - r.center[1]], side = d[0] * r.wall.u[0] + d[1] * r.wall.u[1], out = -(d[0] * r.wall.out[0] + d[1] * r.wall.out[1]);
    const a = project({ side, out, up: 1.2 - h }, { hfov: r.hfov, pan: r.pan, tilt: r.tilt }), b = lens(cam).see([p[0], 1.2, p[1]]);
    near(Math.abs(b.x), Math.abs(a.x), 1e-9); near(b.y * 16 / 9, a.y, 1e-9); // the calculator counts the height of the picture as 1
  }
  near(Math.hypot(r.farAt[0] - r.center[0], r.farAt[1] - r.center[1]), r.far, 1e-9);
});
test('a high lens looks down, a low one up, and the shot fills the picture', () => {
  const T = 4.75 * FT, spot = [c[0], c[1] + 1];
  assert.ok(lookDown([c[0], 2.6, c[1] - 1], spot, T) > 25); assert.ok(lookDown([c[0], 0.8, c[1] - 1], spot, T) < -10); near(lookDown([c[0], T - 0.112, c[1]], spot, T), 0, 1e-9);
  const eye = [c[0], T - 0.3, c[1] - 2], f = shotFrame('medium', T), range = zoomRange({ wide: 80, optical: 12 }), hfov = zoomAngle(range, zoomFor(range, f.width, Math.hypot(3, (f.top + f.bottom) / 2 - eye[1])));
  for (const p of pictureOf(aimAt(eye, spot, hfov, T), shotCorners('medium', eye, spot, T))) { near(Math.abs(p.x), 1, 0.01); near(Math.abs(p.y) * 16 / 9, 1, 0.02); }
});
test('nobody sits in a table or a wall', () => {
  const r = { ...room, objects: [table(c)] }, p = seatNear(r, [c[0] + 0.1, c[1] + 0.3]); near(p[1], c[1] + 0.7, 1e-9); near(p[0], c[0] + 0.1, 1e-9);
  const q = seatNear(room, [room.bounds.minX, c[1]]); near(q[0], room.bounds.minX + 0.25, 1e-6); assert.deepEqual(seatNear(room, c), c);
  const turned = seatNear({ ...room, objects: [table(c, [0, 1])] }, [c[0] + 0.3, c[1]]); near(turned[0], c[0] + 0.7, 1e-9);
});
test('what is nearer hides what is behind it', () => {
  const eye = [0, 1, 0], m = createMesh(eye), wall = (z, color) => m.flat([[-1, 0, z], [1, 0, z], [1, 2, z], [-1, 2, z]], color);
  wall(-2, '#ff0000'); wall(-3, '#0000ff'); const px = render(m.tris, { eye, dir: [0, -1], tilt: 0, hfov: 90 }, 32, 18), mid = (9 * 32 + 16) * 4;
  assert.ok(px[mid] > 100 && px[mid + 2] === 0); assert.ok(px[3] === 255);
  const close = createMesh(eye); close.flat([[-1, 0.5, 1], [1, 0.5, 1], [1, 0.5, -4], [-1, 0.5, -4]], '#00ff00'); // runs from behind the lens to ahead of it
  const low = render(close.tris, { eye, dir: [0, -1], tilt: 0, hfov: 90 }, 32, 18); assert.ok(low[(17 * 32 + 16) * 4] === 0 && low[(17 * 32 + 16) * 4 + 1] > 100);
});
test('furniture between the lens and a person covers them, and the display behind the lens is left out', () => {
  const T = 4.75 * FT, spot = [c[0], c[1] + 1.5], eye = [c[0], 1.2, c[1] - 1.8], cam = aimAt(eye, spot, 40, T), people = [{ at: spot, headTop: T, standing: false, toward: [c[0], c[1] - 3] }];
  const blue = objects => { const px = render(roomScene({ ...room, objects }, { eye, people }), cam, 320, 180); let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i + 2] > px[i] * 2 && px[i + 2] > 40) n++; return n; };
  const open = blue([]); assert.ok(open > 500, String(open)); assert.equal(blue([{ ...table(c), kind: 'storage', height: 2.2 }]), 0); assert.ok(blue([table([c[0], c[1] - 3])]) === open);
  const s = setCalc(surveyFromSegments([20, 14, 20, 14].map(x => ({ length: x * FT })), 9 * FT), 'display', {}), rm = resolveRoom(s), d = runCalc(s, rm, 'display').result, k = runCalc(s, rm, 'camera'), at = lensOf(k.result, k.values.height).eye;
  assert.equal(roomScene(rm, { eye: at, displays: [d] }).length, roomScene(rm, { eye: at }).length);
  assert.ok(roomScene(rm, { eye: [c[0], 1.2, c[1]], displays: [d] }).length > roomScene(rm, { eye: [c[0], 1.2, c[1]] }).length);
});
