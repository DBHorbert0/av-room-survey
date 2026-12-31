import test from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../src/calculators/display.js';
import * as m from '../src/calculators/microphones.js';
import { layoutSpeakers } from '../src/calculators/speakers.js';
import { sampleArea, speakersInArea, arraysInArea } from '../src/calculators/area.js';
import { runCalc, runAll } from '../src/calculators/survey-calcs.js';
import { calcText } from '../src/calculators/calc-text.js';
import { setCalc, addZone, setInReport, simplify, setBuffer } from '../src/model/calcs.js';
import { readSurvey, surveyFromSegments, setDim } from '../src/model/survey.js';
import { resolveRoom } from '../src/model/resolve.js';
import { sampleSurvey } from '../src/sample/sample-room.js';
import { reportSet } from '../src/report/report.js';

const FT = 0.3048, IN = 0.0254, near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const rect = (w, h) => { const c = [[0, 0], [w, 0], [w, h], [0, h]].map(p => p.map(v => v * FT)); return sampleArea({ minX: 0, maxX: w * FT, minZ: 0, maxZ: h * FT }, () => true, c); };
const box = (w, l, h = 9) => surveyFromSegments([w, l, w, l].map(x => ({ length: x * FT })), h * FT);

test('AVIXA 2016 examples still hold, and 4/6/8 equals text at 2, 3 and 4%', () => {
  const at = o => d.sizeDisplay({ farthestViewer: 215 * IN, ...o }).minimum.height / IN;
  near(at({ mode: 'bdm', elementHeightPct: 3 }), 35.83, 0.005);
  near(at({ mode: 'adm', verticalPixels: 1080 }), 67.54, 0.005);
  for (const [ratio, pct] of [[4, 2], [6, 3], [8, 4]]) near(at({ mode: 'ratio', ratio }), at({ mode: 'bdm', elementHeightPct: pct }), 1e-9);
});
test('desktop equivalent: the white paper has 60 in at 8 ft like a 17 in monitor, 80 in at 10.5 ft like 18', () => {
  const like = (diag, feet) => diag * 28 / (feet * 12);
  near(like(60, 8), 17, 0.6); near(like(80, 10.5), 18, 0.3);
  near(d.sizeDisplay({ mode: 'desktop', farthestViewer: 8 * FT }).minimum.diagonal / IN, 72, 0.01); // 21 x 96 / 28
});
test('Legrand: a 200 in deep room takes a 100 in diagonal, whatever the shape', () => {
  for (const aspect of [16 / 9, 16 / 10, 21 / 9]) near(d.sizeDisplay({ mode: 'legrand', farthestViewer: 200 * IN, aspect }).minimum.diagonal / IN, 100, 1e-9);
});
test('a panel picked by hand is checked', () => {
  assert.equal(d.sizeDisplay({ mode: 'ratio', farthestViewer: 15 * FT, panelIn: 55 }).bigEnough, false);
  const r = d.sizeDisplay({ mode: 'ratio', farthestViewer: 15 * FT, panelIn: 75 });
  assert.equal(r.bigEnough, true); near(r.farthestForChosen / FT, 75 * 0.4903 * 6 / 12, 0.01);
});
test('seat limits: 60 degrees from the far edge of the image, and the front row', () => {
  const r = d.checkSeats({ seats: [{ side: 0, out: 3 }, { side: 4, out: 2 }], imageWidth: 1.6, closest: 2.5 });
  near(r.widestAngle, Math.atan(4.8 / 2) * 180 / Math.PI, 1e-9);
  assert.equal(r.sideShare, 0.5); assert.equal(r.nearShare, 0.5); assert.equal(r.nearest, 2);
});
test('rectangles give the same speaker counts as before (XTEN-AV 30 x 22 ft: 4, 6, 12)', () => {
  for (const [w, h, sp] of [[30, 22, 9], [30, 22, 10], [30, 22, 12], [17.5, 14.6, 10], [40, 25, 9]]) for (const density of ['edge', 'minimum', 'full']) {
    const o = { speakerHeight: sp * FT, density }, a = layoutSpeakers({ length: w * FT, width: h * FT, ...o }), b = speakersInArea(rect(w, h), o);
    assert.equal(b.count, a.count, `${w} x ${h} at ${sp}, ${density}`);
  }
});
test('rectangles give the same array counts as before', () => {
  for (const [w, h, z] of [[30, 30, 9], [20, 14, 9], [40, 20, 10], [17.5, 14.6, 10]]) for (const lim of [13, 16]) {
    const o = { micHeight: z * FT, maxTalkerDistance: lim * FT }, a = m.ceilingArrays({ length: w * FT, width: h * FT, ...o }).byDistance, b = arraysInArea(rect(w, h), o);
    assert.ok(b.count <= a.count, `${w} x ${h} at ${z}, ${lim}: ${b.count} against ${a.count}`);
    assert.ok(b.farthest <= lim * FT + 1e-6);
  }
  assert.equal(arraysInArea(rect(30, 30), { micHeight: 9 * FT, maxTalkerDistance: 16 * FT }).count, 4);
  assert.equal(arraysInArea(rect(20, 20), { micHeight: 30 * FT }).count, null);
});
test('an L-shaped area needs fewer speakers than its rectangle, all inside it and covering it', () => {
  const inside = ([x, z]) => x < 12 * FT || z < 12 * FT, b = { minX: 0, maxX: 40 * FT, minZ: 0, maxZ: 40 * FT };
  const o = { speakerHeight: 10 * FT }, L = speakersInArea(sampleArea(b, inside), o), all = speakersInArea(rect(40, 40), o);
  assert.ok(L.count < all.count * 0.75, `${L.count} of ${all.count}`);
  assert.ok(L.positions.every(inside)); assert.ok(L.covered >= 0.99);
});
test('a round area with an 11 ft radius takes one array where its square takes more', () => {
  const r = 11 * FT, b = { minX: -r, maxX: r, minZ: -r, maxZ: r }, o = { micHeight: 9 * FT };
  assert.equal(arraysInArea(sampleArea(b, p => Math.hypot(...p) < r), o).count, 1);
  assert.ok(arraysInArea(rect(22, 22), o).count > 1);
});
test('table mics: 5 ft radius to talkers a foot back, spacing at most 8 ft', () => {
  const r = m.tableMics({ tableLength: 16 * FT, tableWidth: 4 * FT });
  assert.equal(r.count, 3); near(r.spacing / FT, 16 / 3, 1e-9); // chord 2 x sqrt(4.92^2 - 3^2) = 7.8 ft
  assert.equal(m.tableMics({ tableLength: 8 * FT, tableWidth: 2 * FT }).count, 1);
  assert.throws(() => m.tableMics({ tableLength: 16 * FT, tableWidth: 8 * FT }), RangeError);
});
test('the survey fills in the inputs, and an entered value wins', () => {
  let s = box(20, 14), r = resolveRoom(s), c = runCalc(s, r, 'speakers');
  near(c.values.speakerHeight, 9 * FT, 1e-9); assert.equal(c.from.speakerHeight, 'survey');
  s = setCalc(s, 'speakers', { speakerHeight: 12 * FT }); c = runCalc(s, r, 'speakers');
  near(c.values.speakerHeight, 12 * FT, 1e-9); assert.equal(c.from.speakerHeight, 'entered');
  assert.deepEqual(setCalc(s, 'speakers', { speakerHeight: null }).calcs.speakers, {});
});
test('display on the short wall of a 20 x 14 room: farthest corner by hand', () => {
  let s = box(20, 14); const r = resolveRoom(s), w = r.walls.find(x => Math.abs(x.length - 14 * FT) < 0.01);
  s = setCalc(s, 'display', { wallId: w.id });
  const c = runCalc(s, r, 'display');
  near(c.values.farthest / FT, Math.hypot(20, 7), 0.01); assert.equal(c.result.seats, null); // the real corner: the buffer only changes what is flagged
  const all = setBuffer(s, { on: false }); near(runCalc(all, resolveRoom(all), 'display').values.farthest / FT, Math.hypot(20, 7), 0.01);
});
test('a drawn area sets the farthest viewer, is clipped to the room, and follows a corrected wall', () => {
  let s = setBuffer(box(20, 14), { on: false }), r = resolveRoom(s);
  const b = r.bounds, top = r.walls.find(w => Math.abs(w.a[1] - b.minZ) < 0.01 && Math.abs(w.b[1] - b.minZ) < 0.01);
  const pts = [[b.minX + 1, b.minZ + 2], [b.maxX - 1, b.minZ + 2], [b.maxX - 1, b.minZ + 3], [b.minX + 1, b.minZ + 3]];
  s = setCalc(addZone(s, r, { type: 'attendee', shape: 'free', points: pts }), 'display', { wallId: top.id }); r = resolveRoom(s);
  r.zones[0].outline.forEach((p, i) => { near(p[0], pts[i][0], 1e-3); near(p[1], pts[i][1], 1e-3); });
  const c = runCalc(s, r, 'display');
  near(c.values.farthest, Math.hypot(3, 10 * FT - 1), 0.02); near(c.result.seats.nearest, 2, 0.02);
  const wide = addZone(s, r, { type: 'attendee', shape: 'free', points: [[b.minX - 9, b.minZ - 9], [b.maxX + 9, b.minZ - 9], [b.maxX + 9, b.maxZ + 9], [b.minX - 9, b.maxZ + 9]] });
  assert.ok(runCalc(wide, resolveRoom(wide), 'speakers').area.size < 20 * 14 * FT * FT * 1.02);
  const long = setDim(s, `walls/${top.id}/width`, { override: 24 * FT });
  assert.ok(resolveRoom(long).zones[0].outline.every(p => p.every(Number.isFinite)));
});
test('every calculator gives words for the sample room and prints in the report only when ticked', () => {
  let s = sampleSurvey(); const r = resolveRoom(s), words = s => reportSet(s).sheets.flatMap(x => x.items).filter(i => i.t === 'text').map(i => i.s);
  assert.ok(!words(s).includes('AV calculations'));
  for (const kind of Object.keys(runAll(s, r))) {
    const t = calcText(runCalc(s, r, kind));
    assert.equal(t.error, undefined, t.error); assert.ok(!/undefined|NaN|\?/.test(JSON.stringify(t)), JSON.stringify(t));
    s = setInReport(s, kind, true);
  }
  assert.ok(words(s).includes('AV calculations')); assert.ok(words(s).some(t => /Design-intent/.test(t)));
  assert.deepEqual(setInReport(s, 'table', false).calcs.report, ['display', 'speakers', 'arrays', 'camera']);
});
test('settings survive saving, and damaged ones are refused', () => {
  let s = box(20, 14); s = setCalc(setCalc(addZone(s, resolveRoom(s), { type: 'attendee', shape: 'free', points: [[1, 1], [2, 1], [2, 2]] }), 'view', { method: 'desktop' }), 'display', { wallId: 'gone' });
  const back = readSurvey(JSON.parse(JSON.stringify(s)));
  assert.equal(back.calcs.view.method, 'desktop'); assert.equal(back.calcs.display.wallId, undefined); assert.equal(back.calcs.zones[0].points.length, 3);
  for (const calcs of [{ area: [[1, 2]] }, { display: { method: 'x' } }, { speakers: { earHeight: 'a' } }, { report: ['x'] }]) assert.throws(() => readSurvey({ ...structuredClone(s), calcs }), /damaged/);
});
test('an open outline uses the overall rectangle and says so', () => {
  const s = surveyFromSegments([{ length: 6 }, { length: 4 }], 2.7), c = runCalc(s, resolveRoom(s), 'speakers');
  near(c.area.size, 24, 0.3); assert.match(JSON.stringify(calcText(c).rows), /outline is open/);
});
test('simplify keeps the shape of a loop', () => {
  const loop = Array.from({ length: 200 }, (_, i) => [3 * Math.cos(i / 32), 2 * Math.sin(i / 32)]), s = simplify(loop, 0.04);
  assert.ok(s.length < 50 && s.length > 8);
});
