// Rooms whose walls are not one simple ring. Invented numbers only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSurvey, surveyFromSegments, findGap, fillGap } from '../src/model/survey.js';
import { resolveRoom } from '../src/model/resolve.js';
import { resolvePins, savePin } from '../src/model/pins.js';
import { valueOf } from '../src/model/dimension.js';
import { importJson } from '../src/import/index.js';
import { drawingSet } from '../src/drawing/drawings.js';

const close = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
// A 5 x 4 m room with a 1 x 2 m closet on its right side. `split`: the right side is scanned as three walls.
const lines = {
  top: [0, 0, 5, 0], upper: [5, 0, 5, 1], shared: [5, 1, 5, 3], lower: [5, 3, 5, 4], bottom: [5, 4, 0, 4], left: [0, 4, 0, 0],
  cTop: [5, 1, 6, 1], cBack: [6, 1, 6, 3], cBottom: [6, 3, 5, 3],
};
function room({ without = [], extra = {}, turn = 0.3, flip = () => false, whole = false, openings = [] } = {}) {
  const c = Math.cos(turn), s = Math.sin(turn), rot = (x, z) => [x * c - z * s, x * s + z * c];
  const all = { ...lines, ...extra };
  if (whole) { delete all.upper; delete all.lower; all.shared = [5, 0, 5, 4]; }
  const walls = Object.entries(all).filter(([id]) => !without.includes(id)).map(([id, l], i) => {
    const [x0, z0, x1, z1] = flip(i) ? [l[2], l[3], l[0], l[1]] : l, p = rot(x0, z0), q = rot(x1, z1), L = Math.hypot(x1 - x0, z1 - z0);
    return { id, center: [(p[0] + q[0]) / 2, 1.25, (p[1] + q[1]) / 2], axis: [(q[0] - p[0]) / L, (q[1] - p[1]) / L], width: L, height: 2.5 };
  });
  return buildSurvey({ walls, openings: openings.map(o => { const [x, z] = rot(o.x, o.z); return { kind: o.kind, wallId: o.wallId, center: [x, 1, z], width: 1, height: 2 }; }), source: { kind: 'import' } });
}
const partial = r => { assert.equal(r.closed, false); assert.equal(r.floorArea, null); assert.match(r.warnings.join(), /outline is not closed/); };

test('a room with a closet is closed, whichever way and order the scan lists its walls', () => {
  for (const turn of [0, 0.3, 2, -1.7]) for (const flip of [() => false, () => true, i => i % 2, i => i % 3 === 1]) for (const whole of [false, true]) {
    const s = room({ turn, flip, whole }), r = resolveRoom(s);
    assert.ok(r.closed); assert.deepEqual(r.warnings, []); close(r.floorArea, 22);
    // every wall faces the room: a step in from the outline is inside, left end to right end runs clockwise
    const at = id => r.walls.find(w => w.id === id);
    const chain = whole ? ['top', 'shared', 'bottom', 'left'] : ['top', 'upper', 'shared', 'lower', 'bottom', 'left'];
    chain.forEach((id, i) => { const n = at(chain[(i + 1) % chain.length]); close(Math.hypot(at(id).b[0] - n.a[0], at(id).b[1] - n.a[1]), 0); });
    close(Math.hypot(at('cTop').b[0] - at('cBack').a[0], at('cTop').b[1] - at('cBack').a[1]), 0);
    drawingSet(s);
  }
});

test('letters run around the outline, then the wall inside it', () => {
  const s = room({ turn: 0, flip: i => i % 2 });
  assert.deepEqual(s.room.walls.map(w => w.id), ['top', 'upper', 'cTop', 'cBack', 'cBottom', 'lower', 'bottom', 'left', 'shared']);
  assert.equal(s.room.walls.map(w => w.label).join(''), 'ABCDEFGHI');
});

test('an opening into the closet is placed as seen from the room', () => {
  const s = room({ flip: () => true, openings: [{ kind: 'opening', wallId: 'shared', x: 5, z: 1.7 }] });
  close(valueOf(s.room.openings[0].offset), 0.2);
});

test('a closed closet does not hide a wall missing from the room, or the other way round', () => {
  for (const id of ['top', 'left', 'bottom', 'cTop', 'cBack', 'cBottom']) partial(resolveRoom(room({ without: [id] })));
  for (const two of [['top', 'left'], ['bottom', 'upper'], ['left', 'bottom']]) partial(resolveRoom(room({ without: two })));
  assert.ok(resolveRoom(room({ without: ['shared'] })).closed); // an open niche: the outline is still whole
});

test('the missing wall can still be added beside a short dead-end piece', () => {
  const s = room({ without: ['left'], extra: { stub: [5, 0, 4.9, 0.12] } });
  close(findGap(s.room).length, 4);
  const r = resolveRoom(fillGap(s));
  assert.ok(r.closed); close(r.floorArea, 22);
});

test('a partition inside the room does not make it partial', () => {
  const r = resolveRoom(room({ extra: { part: [2, 0, 2, 2] } }));
  assert.ok(r.closed); close(r.floorArea, 22); assert.match(r.warnings.join(), /Not part of the room outline: wall/);
});

test('floor items in the room and in the closet are inside, one beyond the wall is not', () => {
  let s = room();
  for (const away of [2, 5.5]) s = savePin(s, null, { kind: 'floorbox', place: 'floor', wallId: 'left', along: 2, away });
  const ask = () => resolvePins(s, resolveRoom(s)).map(p => p.problem);
  assert.deepEqual(ask(), [null, null]);
  s.pins[1].away.override = 6.5; assert.match(ask().join(), /outside the room outline/);
});

test('a typed-in room that crosses itself is still reported', () => {
  partial(resolveRoom(surveyFromSegments([8, 12, 8, 16].map(l => ({ length: l * 0.3048 })), 2.7)));
});

test('RoomTrace: a short piece doubling a longer wall is left out, one at an angle is kept', () => {
  const P = (x, y) => ({ x, y }), w = (id, a, b) => ({ id, startPoint: P(...a), endPoint: P(...b), length: Math.hypot(b[0] - a[0], b[1] - a[1]), height: 100 });
  const c = [[0, 0], [200, 0], [200, 120], [0, 120]];
  const file = end => ({ units: { length: 'in' }, rooms: [{ id: 'r', height: 100, floorPolygon: { points: c.map(p => P(...p)) }, walls: [...c.map((p, i) => w(`w${i}`, p, c[(i + 1) % 4])), w('x', [0, 0], end)] }] });
  const s = importJson(file([7, 0.8])), r = resolveRoom(s);
  assert.equal(s.room.walls.length, 4); assert.ok(r.closed); assert.match(r.warnings.join(), /short wall piece \(0'-7"\) lying along a longer wall/);
  assert.equal(importJson(file([5, 5])).room.walls.length, 5);
});
