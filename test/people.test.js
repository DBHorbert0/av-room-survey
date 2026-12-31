// People and furniture placed on the plan: where they stand, what they look at, and what the calculators make of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { surveyFromSegments, readSurvey } from '../src/model/survey.js';
import { resolveRoom } from '../src/model/resolve.js';
import { addPerson, setPerson, removePeople, addItem, removeItem, setCalc, addZone } from '../src/model/calcs.js';
import { addFurniture, moveFurniture, setFurniture, dropFurniture, restoreFurniture, axisFor, aheadOf } from '../src/model/furniture.js';
import { runAll as every } from '../src/calculators/survey-calcs.js';
import { lookPoint } from '../src/model/people.js';
import { subjectOf, previewScene } from '../src/ui/shot-preview.js';

const FT = 0.3048, near = (a, b, t = 0.01) => assert.ok(Math.abs(a - b) <= t, `${a} is not within ${t} of ${b}`);
const box = () => surveyFromSegments([24, 18, 24, 18].map(x => ({ length: x * FT })), 9 * FT);
const spot = (r, x, z) => [r.bounds.minX + x * FT, r.bounds.minZ + z * FT];
const runAll = s => every(s, resolveRoom(s));
const cam = s => addItem(s, 'vipcam');
const put = (s, type, x, z, more = {}) => { const r = resolveRoom(s); return addPerson(s, r, { type, point: spot(r, x, z), ...more }); };

test('people keep their spot, their look and their names, through a save', () => {
  let s = put(put(box(), 'vip', 12, 12), 'vip', 16, 12, { look: 'p1' });
  s = setPerson(s, resolveRoom(s), 'p1', { look: 'p2' });
  const r = resolveRoom(readSurvey(JSON.parse(JSON.stringify(s)))), [a, b] = r.people;
  assert.deepEqual([a.name, b.name], ['VIP 1', 'VIP 2']);
  near(a.point[0], spot(r, 12, 12)[0]);
  assert.deepEqual(lookPoint(a, r, runAll(s)), b.point); assert.deepEqual(lookPoint(b, r, runAll(s)), a.point);
  const after = removePeople(s, ['p2']); assert.equal(after.calcs.people.length, 1); assert.equal(after.calcs.people[0].look, undefined);
});
test('a display that is removed is no longer looked at', () => {
  let s = addItem(box(), 'display2');
  s = put(s, 'attendee', 12, 12, { look: 'display2' });
  assert.equal(resolveRoom(s).people[0].look, 'display2');
  assert.equal(removeItem(s, 'display2').calcs.people[0].look, undefined);
});
test('a placed VIP is enough for the VIP camera, and is who its preview shows', () => {
  assert.ok(runAll(cam(box())).vipcam.error);
  const s = put(cam(box()), 'vip', 12, 14), r = resolveRoom(s), all = runAll(s), c = all.vipcam;
  assert.ok(!c.error, c.error); assert.equal(subjectOf(r, 'vipcam', null), 'p1');
  const { person } = previewScene(r, all, 'vipcam', { spot: 'p1' }); near(person.at[0], r.people[0].point[0], 0.05); near(person.at[1], r.people[0].point[1], 0.05);
  const two = put(s, 'vip', 5, 14), aimed = setCalc(two, 'vipcam', { aim: 'p2' }), r2 = resolveRoom(aimed); near(runAll(aimed).vipcam.result.far, Math.hypot(...[0, 1].map(k => r2.people[1].point[k] - runAll(aimed).vipcam.result.center[k])), 1.5);
});
test('a camera aimed at a person who is removed goes back to choosing', () => {
  let s = setCalc(put(put(cam(box()), 'vip', 12, 14), 'vip', 5, 14), 'vipcam', { aim: 'p2' });
  assert.ok(!runAll(removePeople(s, ['p2'])).vipcam.error);
});
test('placed furniture is ordinary furniture: moved, turned, sized, removed', () => {
  const s0 = box(), r = resolveRoom(s0), { survey, ids: [id] } = addFurniture(s0, r, [{ kind: 'table', center: spot(r, 12, 9), axis: axisFor([0, -1]) }]);
  let o = resolveRoom(survey).objects[0]; near(o.width, 8 * FT); near(o.bottom, 0); assert.ok(o.placed);
  let s = moveFurniture(survey, r, id, { center: spot(r, 10, 9), axis: axisFor([1, 0]) }); s = setFurniture(s, id, { label: 'Head table', size: [10 * FT, 4 * FT, 3 * FT] });
  o = resolveRoom(readSurvey(JSON.parse(JSON.stringify(s)))).objects[0];
  near(o.center[0], spot(r, 10, 9)[0]); near(aheadOf(o.axis)[0], 1); near(o.width, 10 * FT); near(o.bottom, 0); assert.equal(o.label, 'Head table');
  assert.equal(resolveRoom(dropFurniture(s, [id])).objects.length, 0);
});
test('scanned furniture that was moved can go back', () => {
  const s0 = box(), r = resolveRoom(s0); let { survey: s, ids: [id] } = addFurniture(s0, r, [{ kind: 'table', center: spot(r, 12, 9) }]);
  delete s.room.objects[0].placed; const was = JSON.stringify(s.room.objects[0]);
  const m = moveFurniture(s, resolveRoom(s), id, { center: spot(r, 6, 9), axis: [0, 1] }); assert.ok(resolveRoom(m).objects[0].moved);
  assert.equal(JSON.stringify(restoreFurniture(m, id).room.objects[0]), was);
});
test('a placed table gets table microphones', () => {
  const s = box(), r = resolveRoom(s), n = x => runAll(x).table.result?.count ?? 0;
  assert.equal(n(s), 0); assert.ok(n(addFurniture(s, r, [{ kind: 'table', center: spot(r, 12, 9) }]).survey) > 0);
});
