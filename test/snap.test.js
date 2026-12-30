import test from 'node:test';
import assert from 'node:assert/strict';
import { snapPoint, snapAlong, distances, SNAP_STEP } from '../src/model/snap.js';
import { runCalc } from '../src/calculators/survey-calcs.js';
import { calcText } from '../src/calculators/calc-text.js';
import { setCalc } from '../src/model/calcs.js';
import { readSurvey, surveyFromSegments } from '../src/model/survey.js';
import { resolveRoom } from '../src/model/resolve.js';
const IN = 0.0254, near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const wall = (a, b) => { const length = Math.hypot(b[0] - a[0], b[1] - a[1]); return { a, b, length, u: [(b[0] - a[0]) / length, (b[1] - a[1]) / length] }; };
const box = (turn = 0) => { const r = ([x, z]) => [x * Math.cos(turn) - z * Math.sin(turn), x * Math.sin(turn) + z * Math.cos(turn)], c = [[0, 0], [8, 0], [8, 5], [0, 5]].map(r); return { r, walls: c.map((p, i) => wall(p, c[(i + 1) % 4])) }; };

const whole = d => near(d / SNAP_STEP, Math.round(d / SNAP_STEP));

test('lines up with another item, and sits a round distance from the wall the other way', () => {
  const { walls } = box(), s = snapPoint([2.08, 3.9], { walls, items: [[2, 1]] });
  near(s.p[0], 2); assert.deepEqual(s.why, ['item', 'wall']); whole(5 - s.p[1]);
  assert.ok(s.guides.some(g => g.kind === 'item'));
});
test('a third item in a row keeps the spacing of the first two, or lands halfway', () => {
  const { walls } = box(), items = [[1, 1.1], [2.7, 1.1]];
  const s = snapPoint([4.47, 1.05], { walls, items }); near(s.p[0], 4.4); near(s.p[1], 1.1); assert.equal(s.why[0], 'spacing');
  near(snapPoint([1.8, 1.15], { walls, items }).p[0], 1.85);
});
test('centers between walls, and works the same in a room at an angle', () => {
  for (const turn of [0, 0.4, 2]) { const { r, walls } = box(turn), s = snapPoint(r([4.1, 2.4]), { walls }), c = r([4, 2.5]); near(s.p[0], c[0]); near(s.p[1], c[1]); assert.deepEqual(s.why, ['center', 'center']); }
});
test('nothing to snap to leaves the item where it was dropped', () => assert.deepEqual(snapPoint([1.234, 2.345], { walls: [] }).p, [1.234, 2.345]));
test('along a wall: middle, in line with an item, or a round distance from the nearer corner', () => {
  const w = box().walls[0];
  near(snapAlong(4.1, { wall: w }).along, 4); near(snapAlong(2.55, { wall: w, points: [[2.5, 3]] }).along, 2.5);
  whole(8 - snapAlong(7.3, { wall: w }).along); assert.equal(snapAlong(-1, { wall: w }).along, 0);
});
test('distances reach the nearest wall each way', () => assert.deepEqual(distances([1, 4], box().walls).map(g => +Math.hypot(g.a[0] - g.b[0], g.a[1] - g.b[1]).toFixed(6)), [1, 1]));

const survey = () => surveyFromSegments([20, 14, 20, 14].map(x => ({ length: x * 0.3048 })), 9 * 0.3048);
const both = s => { const r = resolveRoom(s); return { d: runCalc(s, r, 'display'), c: runCalc(s, r, 'camera') }; };
test('camera above: the display height sets the lens height', () => {
  const s = survey(), a = both(s), b = both(setCalc(s, 'display', { imageBottom: 30 * IN }));
  near(a.d.result.imageBottom, 40 * IN); near(a.c.values.height, a.d.result.top + 4 * IN); near(a.c.values.height - b.c.values.height, 10 * IN);
});
test('camera below: the lens height sets the display height, and seats are checked at the new height', () => {
  const s = setCalc(survey(), 'camera', { mount: 'below' }), a = both(s), b = both(setCalc(s, 'camera', { height: 50 * IN }));
  near(a.d.result.imageBottom, 46 * IN); near(b.d.result.imageBottom, 54 * IN); assert.ok(b.d.result.closestViewer > a.d.result.closestViewer);
  assert.equal(b.c.result.link, 'below'); for (const c of [b.d, b.c]) assert.ok(!/undefined|NaN/.test(JSON.stringify(calcText(c))));
  near(both(setCalc(b.d && s, 'camera', { gap: 0 })).d.result.imageBottom, 42 * IN);
});
test('camera below: the last height entered wins, and the lens never lands in the image', () => {
  let s = setCalc(setCalc(survey(), 'camera', { mount: 'below' }), 'display', { imageBottom: 60 * IN });
  near(both(s).c.values.height, 56 * IN);
  s = setCalc(s, 'camera', { height: 36 * IN }); near(both(s).d.result.imageBottom, 40 * IN);
  s = setCalc(s, 'display', { imageBottom: 50 * IN }); near(both(s).c.values.height, 46 * IN); assert.equal(s.calcs.camera.height, undefined);
  s = structuredClone(s); s.calcs.camera.height = 60 * IN; s = readSurvey(s); // both in one file
  near(both(s).d.result.imageBottom, 64 * IN); assert.match(both(s).d.result.warnings.join(), /raised to/);
});
test('a camera on another wall, or beside the display, leaves the display alone', () => {
  const s = survey(), w = both(s).d.result.wall, other = s.room.walls.find(x => x.id !== w.id);
  near(both(setCalc(s, 'camera', { mount: 'below', height: 60 * IN, wallId: other.id })).d.result.imageBottom, 40 * IN);
  near(both(setCalc(s, 'camera', { mount: 'below', height: 60 * IN, wallId: w.id, along: 0.1 })).d.result.imageBottom, 40 * IN);
});
test('no room between the display and the ceiling is called out', () => {
  assert.match(both(setCalc(survey(), 'display', { imageBottom: 66 * IN, panelIn: 98 })).c.result.warnings.join(), /in front of the image/);
  assert.match(both(setCalc(survey(), 'camera', { mount: 'below', height: 80 * IN })).c.result.warnings.join(), /past the ceiling/);
});
