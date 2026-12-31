import test from 'node:test';
import assert from 'node:assert/strict';
import { shapeFrom, rectBetween, resizeZone, zoneDims, zoneSize, inZone, zoneOutline, zoneProblem } from '../src/model/zones.js';
import { ceilingGrid, tileLines, tileSpot, ceilingProblem } from '../src/model/ceiling.js';
import { snapCorner } from '../src/model/snap.js';
import { addZone, setZone, removeZones, setPlaced, setCalc, setCeiling, setShown, setInReport } from '../src/model/calcs.js';
import { LAYERS } from '../src/model/calc-inputs.js';
import { readSurvey, surveyFromSegments, setDim, addObject } from '../src/model/survey.js';
import { resolveRoom } from '../src/model/resolve.js';
import { runCalc } from '../src/calculators/survey-calcs.js';
import { calcText } from '../src/calculators/calc-text.js';
import { reportSet } from '../src/report/report.js';
const FT = 0.3048, near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const box = (w, l, h = 9) => surveyFromSegments([w, l, w, l].map(x => ({ length: x * FT })), h * FT);
const plain = t => assert.ok(!/undefined|NaN|Infinity|\?/.test(JSON.stringify(t)), JSON.stringify(t));
/** A rectangle in feet from the top left of the room. */
const rect = (r, x, y, w, d) => rectBetween([r.bounds.minX + x * FT, r.bounds.minZ + y * FT], [r.bounds.minX + (x + w) * FT, r.bounds.minZ + (y + d) * FT], r.walls);
const at = (r, x, y) => [r.bounds.minX + x * FT, r.bounds.minZ + y * FT];
const put = (s, type, ...a) => { const r = resolveRoom(s); return addZone(s, r, { type, shape: 'rect', points: rect(r, ...a) }); };
const run = (s, kind) => runCalc(s, resolveRoom(s), kind);
const room = resolveRoom(box(20, 14));

test('shapes: circle from the center or across, rectangle, square, free, and nothing for a tap', () => {
  const w = room.walls, c = shapeFrom('center', [0, 0], [3, 4], w); assert.equal(c.radius, 5); assert.deepEqual(c.points, [[0, 0]]);
  const a = shapeFrom('across', [0, 0], [6, 8], w); assert.equal(a.radius, 5); near(a.points[0][0], 3); near(a.points[0][1], 4);
  assert.deepEqual(zoneDims(shapeFrom('rect', [0, 0], [-3, 2], w)).map(x => +x.toFixed(9)), [3, 2]);
  assert.deepEqual(zoneDims(shapeFrom('square', [0, 0], [3, -2], w)).map(x => +x.toFixed(9)), [3, 3]);
  assert.equal(shapeFrom('rect', [0, 0], [0.01, 2], w), null); assert.equal(shapeFrom('free', [0, 0], [1, 1], w, { line: [[0, 0], [1, 1]] }), null);
  near(shapeFrom('center', [0, 0], [1.03, 0], w, { step: 0.25 }).radius, 1);
});
test('size and inside agree for a circle, and resizing keeps the middle', () => {
  const c = { shape: 'circle', points: [[1, 1]], radius: 2 }; near(zoneSize(c), 4 * Math.PI); assert.ok(inZone([2.9, 1], c) && !inZone([3.1, 1], c)); assert.equal(zoneOutline(c).length, 48);
  const z = { shape: 'rect', points: rectBetween([0, 0], [4, 2], room.walls) }, r = resizeZone(z, [6, 1]); assert.deepEqual(zoneDims({ ...z, ...r }).map(x => +x.toFixed(9)), [6, 1]);
  near(r.points.reduce((s, p) => s + p[0], 0) / 4, 2);
});
test('a corner lands on a close wall, else a round distance from the opposite corner', () => {
  const p = snapCorner(at(room, 0.3, 5.1), { walls: room.walls, from: at(room, 7, 1.3) }); near(p[0], room.bounds.minX); near((p[1] - room.bounds.minZ) / FT, 5.3, 1e-6);
});
test('attendee areas add up, exclusions come out, and a presenter counts for microphones only', () => {
  let s = put(put(box(40, 30), 'attendee', 2, 10, 10, 10), 'attendee', 25, 10, 10, 10);
  near(run(s, 'speakers').area.size / FT / FT, 200, 8); assert.equal(run(s, 'speakers').area.drawn, true);
  const cut = put(s, 'exclude', 2, 10, 5, 10); near(run(cut, 'speakers').area.size / FT / FT, 150, 8);
  s = put(s, 'presenter', 15, 1, 6, 4); near(run(s, 'speakers').area.size / FT / FT, 200, 8); near(run(s, 'arrays').area.size / FT / FT, 224, 10);
  assert.equal(run(s, 'arrays').result.presenters.length, 1); for (const k of ['display', 'speakers', 'arrays', 'camera']) plain(calcText(run(s, k)));
});
test('without an attendee area the whole room is seating, less presenter and exclusion', () => {
  const s = put(put(box(20, 20), 'presenter', 0, 0, 20, 5), 'exclude', 0, 15, 20, 5), c = run(s, 'speakers');
  assert.equal(c.area.drawn, false); near(c.area.size / FT / FT, 200, 8); near(run(s, 'arrays').area.size / FT / FT, 300, 8);
  const all = put(box(20, 20), 'exclude', -1, -1, 22, 22); assert.match(run(all, 'speakers').error, /inside the room/);
});
test('a VIP has a speaker within half a coverage radius, and a far microphone is called out', () => {
  for (const [x, y] of [[1, 1], [14, 4], [22, 15], [9, 9]]) {
    const s = put(put(box(30, 22), 'attendee', 1, 1, 28, 20), 'vip', x, y, 4, 4), v = run(s, 'speakers').result;
    assert.ok(v.vips[0].nearest <= v.diameter / 4 + 1e-6, `${v.vips[0].nearest}`); assert.equal(v.vips[0].covered, 1); assert.ok(v.covered >= 0.985);
  }
  let s = put(put(box(24, 14), 'attendee', 1, 1, 22, 12), 'vip', 1, 5, 4, 4); s = setPlaced(s, resolveRoom(s), 'arrays', [at(resolveRoom(s), 16, 7)]);
  const far = run(s, 'arrays'); assert.match(far.result.warnings.join(), /VIP seat is more than 10'-0"/); plain(calcText(far));
  s = setPlaced(s, resolveRoom(s), 'arrays', [at(resolveRoom(s), 16, 7), at(resolveRoom(s), 4, 7)]); assert.ok(!/VIP/.test(run(s, 'arrays').result.warnings.join()));
});
test('camera detail for a VIP: zoom is what brings the far side to 125 pixels a meter', () => {
  const s = setCalc(put(put(box(40, 14), 'attendee', 4, 1, 35, 12), 'vip', 34, 5, 4, 4), 'display', { wallId: null }), v = run(s, 'camera').result.vips[0];
  near(v.zoom * v.density, 125, 1e-6); assert.ok(calcText(run(s, 'camera')).rows.some(([k]) => k === 'VIP area'));
});
test('no table microphones on a table in an exclusion area', () => {
  let s = box(20, 14); s = addObject(s, s.room.walls[0].id, 'table', 'Table', { along: 1, away: 1, width: 2, depth: 1, height: 0.74 });
  assert.equal(run(s, 'table').result.count, 1); assert.ok(run(put(s, 'exclude', -1, -1, 22, 16), 'table').error);
});
test('areas survive saving, follow a corrected wall, can change and go', () => {
  let s = put(box(20, 14), 'vip', 2, 2, 5, 5); const r = resolveRoom(s); s = addZone(s, r, { type: 'attendee', shape: 'circle', points: [at(r, 10, 7)], radius: 1.5 });
  assert.deepEqual(s.calcs.zones.map(z => z.id), ['z1', 'z2']);
  s = readSurvey(JSON.parse(JSON.stringify(s))); const long = resolveRoom(setDim(s, `walls/${s.room.walls[0].id}/width`, { override: 26 * FT }));
  assert.ok(long.zones.every(z => z.outline.flat().every(Number.isFinite))); assert.equal(long.zones[1].radius, 1.5);
  s = setZone(s, r, 'z1', { type: 'exclude', name: 'Rack' }); assert.equal(s.calcs.zones[0].name, 'Rack'); s = removeZones(s, ['z1']); assert.equal(s.calcs.zones.length, 1);
  assert.equal(addZone(s, r, { type: 'vip', shape: 'circle', points: [[0, 0]], radius: 1 }).calcs.zones[1].id, 'z3');
});
test('a survey from before kinds of area keeps its listening area, and starts hidden', () => {
  const s = box(20, 14); s.calcs = { area: [[1, 1], [3, 1], [3, 3]], layers: ['speakers'] };
  const b = readSurvey(structuredClone(s)); assert.deepEqual(b.calcs.zones, [{ id: 'z1', type: 'attendee', shape: 'free', points: [[1, 1], [3, 1], [3, 3]] }]); assert.equal(b.calcs.shown, undefined); assert.equal(b.calcs.area, undefined);
  const bad = z => assert.equal(zoneProblem([z]), 'areas'); bad({ id: 'a', type: 'x', shape: 'free', points: [[1, 1], [2, 2], [3, 1]] }); bad({ id: 'a', type: 'vip', shape: 'circle', points: [[1, 1]] }); bad({ id: 'a', type: 'vip', shape: 'rect', points: [[1, 1]] });
});
test('ceiling: centered with the widest edge tiles', () => {
  const g = (w, l, c) => ceilingGrid(resolveRoom(box(w, l)), c).edge.map(x => +(x / FT).toFixed(6));
  assert.deepEqual(g(21, 14, { tile: '2x2' }), [1.5, 2]); // 21 ft: 1' 6" each side beats 0' 6"; 14 ft: seven whole tiles
  assert.deepEqual(g(22, 13, { tile: '2x4' }), [3, 1.5]); assert.deepEqual(g(22, 13, { tile: '2x4', turned: true }), [2, 2.5]);
});
test('ceiling: entered edge tiles set the grid, lines stay in the room, items land mid-tile', () => {
  let s = setCeiling(box(20, 14), { edge: [1 * FT, 0.5 * FT] }); const r = resolveRoom(s), lines = tileLines(r, r.ceiling), b = r.bounds;
  assert.equal(lines.length, 10 + 7); assert.ok(lines.flat().every(p => p[0] > b.minX - 0.01 && p[0] < b.maxX + 0.01 && p[1] > b.minZ - 0.01 && p[1] < b.maxZ + 0.01));
  const p = tileSpot(r, r.ceiling, at(r, 4.3, 3)); near((p[0] - b.minX) / FT, 4); near((p[1] - b.minZ) / FT, 3.5);
  const q = tileSpot(r, { tile: '2x4', edge: [1 * FT, 0.5 * FT] }, at(r, 4.2, 3)); near((q[0] - b.minX) / FT, 4); near((q[1] - b.minZ) / FT, 3.5);
  assert.equal(ceilingProblem({ tile: '3x3' }), 'ceiling tiles'); assert.equal(ceilingProblem({ tile: '2x4', turned: true, edge: null }), null);
  s = setShown(setInReport(put(s, 'vip', 2, 2, 5, 5), 'plan', true), LAYERS); const words = reportSet(readSurvey(JSON.parse(JSON.stringify(s)))).sheets.flatMap(x => x.items).filter(i => i.t === 'text').map(i => i.s);
  assert.ok(words.some(t => /^Ceiling tiles, 2 x 2 ft/.test(t))); assert.ok(words.some(t => /^VIP, 25 sq ft/.test(t)));
});
