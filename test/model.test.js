import test from 'node:test';
import assert from 'node:assert/strict';
import { formatFtIn, parseNumber, fromFtIn, toFtIn } from '../src/model/units.js';
import { sampleSurvey } from '../src/sample/sample-room.js';
import { resolveRoom } from '../src/model/resolve.js';
import { setDim, getDim, surveyFromSegments, readSurvey, addOpening, addObject, findGap, fillGap, buildSurvey } from '../src/model/survey.js';
import { valueOf } from '../src/model/dimension.js';
import { importJson } from '../src/import/index.js';
import { drawingSet } from '../src/drawing/drawings.js';

const FT = 0.3048, close = (a, b, e = 0.003) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const rect = (w = 20, d = 15) => surveyFromSegments([w, d, w, d].map(f => ({ length: f * FT })), 9 * FT);
const wall = (r, l) => r.walls.find(w => w.label === l);

test('feet and inches', () => {
  assert.equal(formatFtIn(12.5 * FT), `12'-6"`);
  assert.equal(formatFtIn(11.99 * FT + 0.003), `12'-0"`);
  assert.equal(formatFtIn(fromFtIn('9', '5 1/2'), 8), `9'-5 1/2"`);
  assert.equal(formatFtIn(fromFtIn('', '30.125'), 8), `2'-6 1/8"`);
  assert.equal(formatFtIn(-0.5 * FT), `-0'-6"`);
  assert.equal(parseNumber('6 1/2'), 6.5);
  assert.ok(Number.isNaN(parseNumber('6"')));
  assert.deepEqual(toFtIn(fromFtIn('11', '11.99')), { ft: 12, inches: 0 });
});

test('sample room: letters run clockwise, outline closes, area is right', () => {
  const r = resolveRoom(sampleSurvey());
  assert.deepEqual(r.walls.map(w => w.label), ['A', 'B', 'C', 'D', 'E', 'F']);
  assert.ok(r.closed);
  close(r.floorArea / FT ** 2, 28 * 22 - 60, 8);
  close(wall(r, 'A').length, 28 * FT + 1.5 * 0.0254, 0.002);
});

test('entering one length moves the unmeasured wall opposite and keeps corners square', () => {
  let s = rect(); delete s.room.chain; // as if scanned
  s.room.walls.forEach(w => { w.width.scanned = w.width.override; w.width.override = null; });
  s = setDim(s, `walls/${s.room.walls[0].id}/width`, { override: 21 * FT, verified: true });
  const r = resolveRoom(s);
  close(wall(r, 'A').length, 21 * FT); close(wall(r, 'C').length, 21 * FT); close(wall(r, 'B').length, 15 * FT);
  close(wall(r, 'A').u[0] * wall(r, 'B').u[0] + wall(r, 'A').u[1] * wall(r, 'B').u[1], 0);
  assert.deepEqual(r.warnings, []);
});

test('entered lengths that disagree are reported', () => {
  let s = rect(); delete s.room.chain; // as if scanned
  s = setDim(s, `walls/${s.room.walls[0].id}/width`, { override: 21 * FT });
  assert.ok(resolveRoom(s).warnings.some(w => /turn|does not fit/.test(w)));
});

test('scan value is kept, and clearing the entry restores it', () => {
  const s = sampleSurvey(), ref = 'walls/sample-north/width', before = getDim(s, ref).scanned;
  assert.equal(valueOf(getDim(setDim(s, ref, { override: null, verified: false }), ref)), before);
});

test('entered ceiling carries to full-height walls only', () => {
  const s = rect();
  s.room.walls.forEach((w, i) => { w.height = { scanned: (i ? 9 : 5) * FT, override: null, verified: false }; });
  s.room.ceilingHeight = { scanned: 9 * FT, override: 10 * FT, verified: true };
  const r = resolveRoom(s);
  close(wall(r, 'A').height, 5 * FT); close(wall(r, 'B').height, 10 * FT);
});

test('orientation holds whichever way the scan listed each wall, at any rotation', () => {
  for (const turn of [0, 0.7, 2.2, -1.9]) for (const flip of [1, -1]) {
    const c = Math.cos(turn), s = Math.sin(turn), rot = (x, z) => [x * c - z * s, x * s + z * c];
    const W = [[0, -2, 1, 0, 6], [3, 0, 0, 1, 4], [0, 2, 1, 0, 6], [-3, 0, 0, 1, 4]].map(([x, z, ux, uz, L]) => {
      const p = rot(x, z), u = rot(ux * flip, uz * flip); return { center: [p[0], 1.5, p[1]], axis: u, width: L, height: 3 };
    });
    const d = rot(-2, -2); // door near the left end of the wall at the back (z = -2), seen from inside
    const sv = buildSurvey({ walls: W, openings: [{ kind: 'door', center: [d[0], 1, d[1]], width: 1, height: 2 }], source: { kind: 'import' } });
    close(valueOf(sv.room.openings[0].offset), 0.5);
    const r = resolveRoom(sv);
    assert.ok(r.closed); close(r.floorArea, 24, 0.01);
  }
});

test('partial scan: draws, warns, and the gap can be filled', () => {
  const s = rect(); delete s.room.chain; s.source.kind = 'import'; s.room.walls.splice(2, 1);
  const r = resolveRoom(s);
  assert.equal(r.closed, false); assert.equal(r.floorArea, null);
  drawingSet(s);
  close(findGap(s.room).length, 20 * FT);
  assert.ok(resolveRoom(fillGap(s)).closed);
});

test('a column scanned as four short walls is not merged or counted as floor', () => {
  const s = rect(), T = 0.3;
  const more = [[3, 2, 1, 0], [3.15, 2.15, 0, 1], [3, 2.3, 1, 0], [2.85, 2.15, 0, 1]].map(([x, z, a, b]) => ({ center: [x, 1.4, z], axis: [a, b], width: T, height: 2.8 }));
  const base = s.room.walls.map(w => ({ center: w.position, axis: w.axis, width: valueOf(w.width), height: 9 * FT }));
  const r = resolveRoom(buildSurvey({ walls: [...base, ...more], source: { kind: 'import' } }));
  close(r.floorArea, 300 * FT ** 2 - 0.09, 0.02);
});

test('typed-in openings and columns', () => {
  let s = rect(); const id = s.room.walls[0].id;
  s = addOpening(s, id, 'door', { offset: 2 * FT, width: 3 * FT, height: 7 * FT });
  s = addObject(s, id, 'column', 'Column', { along: 8 * FT, away: 0, width: FT, depth: 2 * FT, height: 9 * FT });
  const r = resolveRoom(s);
  close(r.objects[0].center[1] - r.walls[0].a[1], FT);
  assert.equal(r.walls[0].openings[0].label, 'D1');
});

test('survey file round trip and damaged files', () => {
  const s = sampleSurvey();
  assert.deepEqual(readSurvey(JSON.parse(JSON.stringify(s))), s);
  assert.throws(() => readSurvey({}), /not a survey/);
  const bad = structuredClone(s); bad.room.walls[0].width = { scanned: 'x', override: null, verified: false };
  assert.throws(() => readSurvey(bad), /damaged/);
});

test('Apple layout, nested; unknown layout gives an outline without values', () => {
  const m = (x, z, a, b) => [a, 0, b, 0, 0, 1, 0, 0, -b, 0, a, 0, x, 1, z, 1];
  const w = (x, z, a, b, L) => ({ identifier: `${x},${z}`, dimensions: [L, 3, 0], transform: m(x, z, a, b), confidence: { high: {} }, polygonCorners: [] });
  const s = importJson({ scan: { data: { walls: [w(0, -2, 1, 0, 6), w(3, 0, 0, 1, 4), w(0, 2, 1, 0, 6), w(-3, 0, 0, 1, 4)], doors: [], objects: [] } } }, 'x.json');
  assert.ok(resolveRoom(s).closed);
  assert.throws(() => importJson({ secret: 'Boardroom' }), e => /secret: string/.test(e.outline) && !/Boardroom/.test(e.outline));
});

test('uneven wall tops keep their left-to-right shape when a wall is turned around', () => {
  const mk = flip => buildSurvey({ source: { kind: 'import' }, walls: [[0, -2, 1, 0, 6], [3, 0, 0, 1, 4], [0, 2, -1, 0, 6], [-3, 0, 0, -1, 4]].map(([x, z, a, b, L], i) => ({
    center: [x, 1.5, z], axis: [a * flip, b * flip], width: L, height: 3,
    topProfile: i ? null : [[-3 * flip, -1.5], [3 * flip, -1.5], [3 * flip, 1], [-3 * flip, 1.5]] })) });
  for (const f of [1, -1]) assert.deepEqual(resolveRoom(mk(f)).walls[0].profile.map(p => p.map(v => +v.toFixed(3))), [[0, 0], [6, 0], [6, 2.5], [0, 3]]);
});

test('typed-in room: changing the ceiling changes every wall', () => {
  const r = resolveRoom(setDim(rect(), 'room/ceilingHeight', { override: 12 * FT }));
  r.walls.forEach(w => close(w.height, 12 * FT));
});

// ---- Typed-in rooms: correcting lengths ----
const typed = (lengths, turn = 90) => surveyFromSegments(lengths.map(l => ({ length: l * FT, turn })), 9 * FT, { verified: true });
const fix = (s, n, l) => setDim(s, `walls/wall-${n}/width`, { override: l * FT, verified: true });
const is8x12 = s => {
  const r = resolveRoom(s);
  assert.ok(r.closed); assert.deepEqual(r.warnings, []); close(r.floorArea / FT ** 2, 96, 0.01);
  for (const w of r.walls) assert.ok(r.walls.some(x => Math.hypot(x.a[0] - w.b[0], x.a[1] - w.b[1]) < 1e-6), 'each wall ends where another starts');
  return r;
};

test('lengths put on the wrong walls, then corrected in any order, close the room', () => {
  for (const turn of [90, -90]) for (const order of [[[3, 8], [4, 12]], [[4, 12], [3, 8]]]) {
    let s = typed([8, 12, 12, 8], turn);
    assert.match(resolveRoom(s).warnings.join(), /last wall ends 5'-8"/);
    for (const [n, l] of order) s = fix(s, n, l);
    is8x12(s);
    is8x12(readSurvey(JSON.parse(JSON.stringify(s))));
  }
});

test('a typed-in room saved with misplaced walls by an earlier version is repaired on opening', () => {
  for (const turn of [90, -90]) {
    const s = typed([8, 12, 12, 8], turn);
    delete s.room.chain;
    if (turn > 0) { s.room.walls[1].axis = s.room.walls[1].axis.map(v => -v); } // the old version could turn a wall over
    s.room.walls.find(w => w.id === 'wall-3').width.override = 8 * FT;
    s.room.walls.find(w => w.id === 'wall-4').width.override = 12 * FT;
    is8x12(readSurvey(s));
  }
});

test('things along a wall move with it when a typed-in length changes', () => {
  let s = typed([8, 12, 8, 12]);
  s = addObject(s, 'wall-3', 'column', 'Column', { along: 2 * FT, width: FT, depth: FT, height: 9 * FT });
  s = fix(fix(s, 2, 15), 4, 15);
  const r = resolveRoom(s), w = r.walls.find(x => x.id === 'wall-3'), c = r.objects[0].center;
  close(-((c[0] - w.a[0]) * w.out[0] + (c[1] - w.a[1]) * w.out[1]), FT / 2, 0.02);
});

test('a guessed wall in a typed-in room spans the gap, and goes when the gap does', () => {
  let s = fillGap(typed([8, 12, 8]));
  assert.ok(resolveRoom(s).closed);
  s = fix(s, 2, 15);
  assert.ok(resolveRoom(s).closed); close(resolveRoom(s).floorArea / FT ** 2, 8 * 13.5, 8 * 1.5 + 0.1);
  s = fix(fillGap(typed([8, 12, 12, 8])), 3, 8); s = fix(s, 4, 12);
  assert.equal(is8x12(s).walls.length, 4);
});

test('a guessed wall in a scan stays joined when its length is entered', () => {
  let s = rect(); delete s.room.chain; s.source.kind = 'import';
  s.room.walls.forEach(w => { w.width.scanned = w.width.override; w.width.override = null; });
  s.room.walls.splice(2, 1);
  s = fillGap(s);
  s = setDim(s, `walls/${s.room.walls.find(w => w.assumed).id}/width`, { override: 21 * FT, verified: true });
  const r = resolveRoom(s);
  assert.ok(r.closed); assert.deepEqual(r.warnings, []); close(wall(r, 'A').length, 21 * FT);
});
