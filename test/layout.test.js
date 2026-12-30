import test from 'node:test';
import assert from 'node:assert/strict';
import { projectorLight, ledPitch } from '../src/calculators/screens.js';
import { runCalc, runAll } from '../src/calculators/survey-calcs.js';
import { calcText } from '../src/calculators/calc-text.js';
import { setCalc, setPlaced, setArea, setInReport, setLayers } from '../src/model/calcs.js';
import { LAYERS, METHOD_LAYERS } from '../src/model/calc-inputs.js';
import { readSurvey, surveyFromSegments, setDim, addObject } from '../src/model/survey.js';
import { resolveRoom } from '../src/model/resolve.js';
import { sampleSurvey } from '../src/sample/sample-room.js';
import { reportSet } from '../src/report/report.js';
import { planKey } from '../src/drawing/coverage.js';
const FT = 0.3048, IN = 0.0254, near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const box = (w, l, h = 9) => surveyFromSegments([w, l, w, l].map(x => ({ length: x * FT })), h * FT);
const plain = t => assert.ok(!/undefined|NaN|Infinity|\?/.test(JSON.stringify(t)), JSON.stringify(t));

test('AVIXA example: 6 fc, 15:1, 96 x 60 in, gain 1, derating 0.75 needs 4,800 lumens', () => {
  const r = projectorLight({ width: 96 * IN, height: 60 * IN, ambientFc: 6 });
  near(r.needed, 4800, 1e-6); assert.equal(r.limit, 'contrast'); near(r.contrast, 15, 1e-9); near(r.footLamberts, 90, 1e-9);
});
test('a dark room still needs 15 foot-lamberts, and a weak projector is caught', () => {
  const o = { width: 96 * IN, height: 60 * IN, ambientFc: 0 }, r = projectorLight(o);
  near(r.needed, 800, 1e-6); assert.equal(r.limit, 'brightness'); assert.equal(r.contrast, null);
  assert.equal(projectorLight({ ...o, ambientFc: 6, lumens: 3000 }).enough, false);
});
test('Planar table: 2.00 mm is comfortable at 3.44 m and disappears at 6.88 m; 2.5 mm by the 10x rule is 25 ft', () => {
  const o = { width: 20, height: 11.25, columns: 0 };
  near(ledPitch({ ...o, nearest: 3.438 }).forViewer, 2, 1e-9); near(ledPitch({ ...o, nearest: 6.876, rule: 'acuity' }).forViewer, 2, 1e-9);
  near(ledPitch({ ...o, nearest: 25 * FT, rule: 'tenx' }).forViewer, 2.5, 1e-9);
});
test('pitch is limited by 1080p on a small wall, and by the viewer on a large one', () => {
  const small = ledPitch({ width: 2.4, height: 1.35, nearest: 4 }); near(small.forPixels, 1.25); assert.equal(small.limit, 'pixels'); assert.equal(small.pitch, 1.2); assert.equal(small.columns, 2000);
  assert.equal(ledPitch({ width: 6, height: 3.375, nearest: 2 }).limit, 'viewer');
  assert.equal(ledPitch({ width: 1, height: 0.6, nearest: 4, columns: 3840 }).pitch, null);
});
test('projector and LED in a survey give clean words, and a chosen size is checked', () => {
  let s = box(24, 18); const r = resolveRoom(s);
  for (const change of [{ tech: 'projector', throwRatio: 1.2, lumens: 5000 }, { tech: 'dvled' }, { tech: 'dvled', columns: 3840, pitchRule: 'tenx' }, { tech: 'panel', method: 'legrand' }]) plain(calcText(runCalc(setCalc(s, 'display', change), r, 'display')));
  const p = runCalc(setCalc(s, 'display', { tech: 'projector', diagonalIn: 60 }), r, 'display').result;
  assert.equal(p.usedIn, 60); assert.equal(p.bigEnough, false);
});
test('Legrand uses the room depth from the display wall, not the farthest viewer', () => {
  let s = box(20, 14); const r = resolveRoom(s), w = r.walls.find(x => Math.abs(x.length - 14 * FT) < 0.01);
  s = setCalc(s, 'display', { method: 'legrand', wallId: w.id });
  const c = runCalc(s, r, 'display'); near(c.values.roomDepth / FT, 20, 0.01); near(c.result.minimum.diagonal / IN, 120, 0.1);
});
test('mics go on every table, and coffee tables are left out', () => {
  const s = sampleSurvey(), all = runCalc(s, resolveRoom(s), 'table').result, one = runCalc(setCalc(s, 'table', { which: 'largest' }), resolveRoom(s), 'table').result;
  assert.equal(all.tables.length, 3); assert.equal(all.count, one.count * 3); assert.equal(all.spots.length, all.count);
  let b = box(20, 14); const wall = b.room.walls[0].id, t = height => addObject(b, wall, 'table', 'Table', { along: 1, away: 1, width: 2, depth: 1, height });
  assert.ok(runCalc(t(0.4), resolveRoom(t(0.4)), 'table').error); assert.equal(runCalc(t(0.74), resolveRoom(t(0.74)), 'table').result.count, 1);
});
test('camera below the display sits lower than above it', () => {
  const s = box(20, 14), r = resolveRoom(s), up = runCalc(s, r, 'camera').values.height, down = runCalc(setCalc(s, 'camera', { mount: 'below' }), r, 'camera').values.height;
  assert.ok(down < 40 * IN && up > down + 0.5);
});
test('placed items replace the automatic layout, survive saving, follow walls, and can be reset', () => {
  let s = box(20, 14), r = resolveRoom(s); const b = r.bounds, mid = [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2];
  s = setPlaced(s, r, 'speakers', [mid]); r = resolveRoom(s);
  near(r.placed.speakers[0][0], mid[0], 1e-3);
  const c = runCalc(s, r, 'speakers').result; assert.equal(c.count, 1); assert.ok(c.placed && c.covered < 0.6); plain(calcText(runCalc(s, r, 'speakers')));
  const back = readSurvey(JSON.parse(JSON.stringify(s))); assert.equal(back.calcs.placed.speakers.length, 1);
  const long = setDim(s, `walls/${s.room.walls[0].id}/width`, { override: 26 * FT }); assert.ok(resolveRoom(long).placed.speakers[0].every(Number.isFinite));
  assert.ok(!runCalc(setPlaced(s, r, 'speakers', null), resolveRoom(setPlaced(s, r, 'speakers', null)), 'speakers').result.placed);
  for (const kind of ['speakers', 'arrays', 'table']) { const none = setPlaced(s, r, kind, []); plain(calcText(runCalc(none, resolveRoom(none), kind))); }
});
test('the farthest viewer set on the plan wins over a typed one, until one is typed again', () => {
  let s = box(20, 14); let r = resolveRoom(s); const w = r.walls[0];
  s = setCalc(s, 'display', { wallId: w.id, farthest: 9 });
  const c = runCalc(s, r, 'display').result.center, p = [c[0] - w.out[0] * 3, c[1] - w.out[1] * 3];
  s = setPlaced(s, r, 'far', [p]); r = resolveRoom(s); near(runCalc(s, r, 'display').values.farthest, 3, 1e-3);
  near(runCalc(setCalc(s, 'display', { farthest: 5 }), r, 'display').values.farthest, 5);
});
test('each method reaches as far as its own sizing says', () => {
  const s = setCalc(box(24, 18), 'display', { panelIn: 86 }), r = resolveRoom(s), all = runAll(s, r);
  const h = all.display.result.chosen.height; near(all.display.result.reaches.find(m => m.key === 'ratio8').reach, h * 8);
  near(all.display.result.reaches.find(m => m.key === 'legrand').reach / IN, 172, 0.01);
  assert.equal(planKey(all, [...LAYERS, ...METHOD_LAYERS]).filter(k => METHOD_LAYERS.includes(k.key)).length, 7);
});
test('a survey saved with the 30 degree view or one typed table still opens', () => {
  const s = box(20, 14); s.calcs = { display: { method: 'angle' }, table: { tableLength: 3, tableWidth: 1 } };
  const b = readSurvey(structuredClone(s)); assert.equal(b.calcs.display.method, undefined); assert.equal(runCalc(b, resolveRoom(b), 'table').result.tables[0].tableLength, 3);
  assert.throws(() => readSurvey({ ...structuredClone(s), calcs: { placed: { speakers: [[1]] } } }), /damaged/);
});
test('the equipment plan prints in the report, with its overlays', () => {
  const s = setLayers(setInReport(sampleSurvey(), 'plan', true), [...LAYERS, ...METHOD_LAYERS]);
  const words = reportSet(s).sheets.flatMap(x => x.items).filter(i => i.t === 'text').map(i => i.s);
  assert.ok(words.includes('Equipment plan')); assert.ok(words.some(t => /^6x: this display reaches/.test(t)));
});
