import test from 'node:test';
import assert from 'node:assert/strict';
import { project, viewArea, verticalFov } from '../src/calculators/camera.js';
import { runCalc } from '../src/calculators/survey-calcs.js';
import { calcText } from '../src/calculators/calc-text.js';
import { setCalc } from '../src/model/calcs.js';
import { surveyFromSegments } from '../src/model/survey.js';
import { resolveRoom } from '../src/model/resolve.js';
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const base = { height: 1.2, headTop: 1.4, low: 1, hfov: 90 };

test('Edmund Optics: a 50 mm field at 200 mm fills 14.25 degrees', () => near(project({ side: 0.025, out: 0.2, up: 0 }, { hfov: 14.25 }).x, 1, 0.001));
test('90 degrees wide is 58.7 high in 16:9', () => near(verticalFov(90), 58.716, 0.001));
test('pan and tilt put the point they aim at in the middle', () => {
  const p = project({ side: 3, out: 3, up: -Math.hypot(3, 3) * Math.tan(20 * Math.PI / 180) }, { hfov: 70, pan: 45, tilt: -20 });
  near(p.x, 0); near(p.y, 0); near(p.z, Math.hypot(3, 3) / Math.cos(20 * Math.PI / 180));
});
test('90 degrees just reaches 5 to each side at 5 away', () => {
  const r = viewArea({ ...base, tilt: 0, seats: [{ side: 5, out: 5 }, { side: 0, out: 6 }] });
  near(r.neededHfov, 90, 1e-6); assert.equal(r.seen, 1); near(r.density, 1920 / 12, 1e-6);
  assert.equal(viewArea({ ...base, tilt: 0, seats: [{ side: 5.1, out: 5 }, { side: 0, out: 6 }] }).across, 0.5);
});
test('a high camera needs tilt: level misses the front row, the best tilt points down and sees more', () => {
  const o = { ...base, height: 2.4, headTop: 1.45, low: 0.76, seats: [{ side: 0, out: 1.8 }, { side: 0, out: 6 }] };
  const level = viewArea({ ...o, tilt: 0 }), auto = viewArea(o);
  assert.equal(level.upDown, 0.5); assert.equal(auto.seen, 1); assert.ok(auto.tilt < 0);
});
test('seats behind the camera are never in view and no lens is suggested', () => {
  const r = viewArea({ ...base, tilt: 0, seats: [{ side: 0, out: -1 }, { side: 0, out: 3 }] });
  assert.equal(r.seen, 0.5); assert.equal(r.neededHfov, null); assert.equal(r.missed.length, 1);
});
test('in a survey: follows the display, and aim toward the right corner moves the view that way', () => {
  let s = surveyFromSegments([6, 4, 6, 4].map(length => ({ length })), 2.7);
  const r = resolveRoom(s), c = runCalc(s, r, 'camera'), t = calcText(c);
  assert.equal(c.result.wall.id, runCalc(s, r, 'display').result.wall.id); assert.equal(c.why.along, 'in line with the display');
  assert.ok(!/undefined|NaN|\?/.test(JSON.stringify(t)), JSON.stringify(t));
  s = setCalc(s, 'camera', { pan: 40, hfov: 60 });
  const mean = runCalc(s, r, 'camera').result.missed.reduce((a, m) => a + m.side, 0);
  assert.ok(mean < 0); // what is missed is on the left
});
