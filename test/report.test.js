import test from 'node:test';
import assert from 'node:assert/strict';
import { sampleSurvey } from '../src/sample/sample-room.js';
import { surveyFromSegments, readSurvey, setDim } from '../src/model/survey.js';
import { savePin, removePin, setNoneFound, kindStatus, resolvePins } from '../src/model/pins.js';
import { resolveRoom } from '../src/model/resolve.js';
import { reportSet, wrap } from '../src/report/report.js';
import { textWidth } from '../src/drawing/sheet.js';

const FT = 0.3048, close = (a, b, e = 0.003) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const rect = () => surveyFromSegments([20, 15, 20, 15].map(f => ({ length: f * FT })), 9 * FT);
const texts = s => reportSet(s).sheets.flatMap(p => p.items.filter(i => i.t === 'text').map(i => i.s));
const add = (s, o) => savePin(s, null, { kind: 'power', place: 'wall', wallId: s.room.walls[0].id, ...o });

test('a pin keeps its distance from the corner when walls are corrected', () => {
  let s = rect(); const [a, b] = s.room.walls;
  s = savePin(s, null, { kind: 'floorbox', place: 'floor', wallId: b.id, along: 4 * FT, away: 3 * FT });
  for (const t of [s, setDim(s, `walls/${a.id}/width`, { override: 24 * FT, verified: true })]) {
    const r = resolveRoom(t), [p] = resolvePins(t, r), w = r.walls[1], d = [p.point[0] - w.a[0], p.point[1] - w.a[1]];
    close(d[0] * w.u[0] + d[1] * w.u[1], 4 * FT); close(d[0] * w.out[0] + d[1] * w.out[1], -3 * FT);
  }
});

test('tags stay put when another item is removed or edited', () => {
  let s = add(add(add(rect(), {}), {}), {});
  s = add(removePin(s, s.pins[0].id), {});
  assert.deepEqual(s.pins.map(p => p.label), ['P2', 'P3', 'P4']);
  s = savePin(s, s.pins[0].id, { kind: 'power', place: 'wall', wallId: s.room.walls[1].id, details: 'x' });
  assert.equal(s.pins[0].label, 'P2');
  assert.equal(savePin(s, s.pins[0].id, { kind: 'data', place: 'room' }).pins[0].label, 'N1');
});

test('none found is not the same as not recorded, and adding an item clears it', () => {
  let s = setNoneFound(rect(), 'power', true);
  assert.equal(kindStatus(s, 'power'), 'none'); assert.equal(kindStatus(s, 'rack'), 'unchecked');
  assert.ok(texts(s).some(t => /Looked for, none found: power\./.test(t)));
  assert.equal(kindStatus(add(s, {}), 'power'), 'recorded');
  assert.deepEqual(add(s, {}).noneFound, []);
});

test('impossible positions are reported; unmeasured ones are kept but not placed', () => {
  const s = add(add(add(rect(), { along: 25 * FT }), { along: 2 * FT, height: 12 * FT }), {}), p = resolvePins(s, resolveRoom(s));
  assert.match(p[0].problem, /only 20'-0" long/); assert.match(p[1].problem, /above the 9'-0" wall/);
  assert.equal(p[2].point, null); assert.equal(p[2].problem, null);
});

test('survey files: old ones without site items still open, damaged items are refused', () => {
  const old = rect(); assert.deepEqual(readSurvey(old), old);
  const s = sampleSurvey(); assert.deepEqual(readSurvey(JSON.parse(JSON.stringify(s))), s);
  for (const [k, v] of [['kind', 'toString'], ['wallId', 'gone'], ['along', 3]]) {
    const bad = structuredClone(s); bad.pins[0][k] = v; assert.throws(() => readSurvey(bad), /damaged/);
  }
});

test('report: every item appears, everything stays on the page', () => {
  let s = sampleSurvey();
  s = add(s, { details: 'word '.repeat(1500) + 'x'.repeat(400), followUp: true });
  s.info.notes = 'A long note. '.repeat(200);
  const { sheets, pins } = reportSet(s), all = sheets.flatMap(p => p.items.filter(i => i.t === 'text'));
  for (const p of pins) assert.ok(all.some(i => i.s === p.label), p.label);
  for (const i of all) {
    const w = textWidth(i.s, i.size, i.bold), x = i.anchor === 'start' ? i.x : i.anchor === 'end' ? i.x - w : i.x - w / 2;
    assert.ok(x > 20 && x + w < 592 && i.y > 20 && i.y < 772, `off the page: ${i.s} at ${i.x}, ${i.y}`);
  }
});

test('report works for a partial room and an empty one', () => {
  const s = rect(); s.room.walls.splice(2, 1);
  assert.ok(texts(s).some(t => /outline is not closed/.test(t)));
  s.room.walls = []; reportSet(s);
});

test('wrapping breaks words wider than the column', () => {
  for (const l of wrap(`one ${'x'.repeat(80)} two`, 9, 100)) assert.ok(textWidth(l, 9) <= 100);
});
