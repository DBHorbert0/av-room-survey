import test from 'node:test';
import assert from 'node:assert/strict';
import { alignPoints, spacePoints, boxTakes } from '../src/model/arrange.js';
import { ceilingGrid, tileSpots, tileSplits, offTile, apart, landAll, tileStep } from '../src/model/ceiling.js';
import { addZone, setCeiling, setPlaced, setCalc, setExtra, setShown, setInReport } from '../src/model/calcs.js';
import { rectBetween } from '../src/model/zones.js';
import { surveyFromSegments, readSurvey } from '../src/model/survey.js';
import { resolveRoom } from '../src/model/resolve.js';
import { runCalc, runAll, kindsOf } from '../src/calculators/survey-calcs.js';
import { calcText } from '../src/calculators/calc-text.js';
import { reportSet } from '../src/report/report.js';
const FT = 0.3048, near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const box = (w, l, h = 9) => surveyFromSegments([w, l, w, l].map(x => ({ length: x * FT })), h * FT);
const at = (r, x, y) => [r.bounds.minX + x * FT, r.bounds.minZ + y * FT], feet = (r, p) => [(p[0] - r.bounds.minX) / FT, (p[1] - r.bounds.minZ) / FT];
const put = (s, type, x, y, w, d) => { const r = resolveRoom(s); return addZone(s, r, { type, shape: 'rect', points: rectBetween(at(r, x, y), at(r, x + w, y + d), r.walls) }); };
const same = (a, b, tol = 1e-6) => a.forEach((p, i) => p.forEach((x, k) => near(x, b[i][k], tol)));
const W = resolveRoom(box(20, 14)).walls;

test('align puts points on one line and refuses to stack them', () => {
  same(alignPoints([[0, 0], [1, 2], [3, 5]], 'vertical', W), [[1.5, 0], [1.5, 2], [1.5, 5]]);
  same(alignPoints([[0, 0], [1, 2], [3, 5]], 'horizontal', W), [[0, 2.5], [1, 2.5], [3, 2.5]]);
  assert.equal(alignPoints([[0, 1], [2, 1]], 'vertical', W), null);
});
test('space evenly: a row, a grid both ways, and nothing for two', () => {
  same(spacePoints([[0, 0], [5, 0.1], [1, 0]], W), [[0, 0], [2.5, 0.1], [5 - 5 + 1, 0]].map((p, i) => (i === 1 ? [5, 0.1] : i === 2 ? [2.5, 0] : p)));
  const g = spacePoints([[0, 0], [1, 0], [4, 0], [0, 3], [1, 3], [4, 3]], W); same(g, [[0, 0], [2, 0], [4, 0], [0, 3], [2, 3], [4, 3]]);
  assert.equal(spacePoints([[0, 0], [4, 1]], W), null);
});
test('selection box: left to right needs all of it, right to left any part', () => {
  const sq = [[10, 10], [20, 10], [20, 20], [10, 20]];
  assert.ok(boxTakes([5, 5], [25, 25], sq)); assert.ok(!boxTakes([5, 5], [15, 25], sq)); assert.ok(boxTakes([15, 25], [5, 5], sq));
  assert.ok(boxTakes([25, 14], [5, 16], sq), 'crosses with no corner inside'); assert.ok(!boxTakes([18, 12], [12, 18], sq), 'wholly inside an area'); assert.ok(!boxTakes([9, 9], [1, 1], sq));
});
test('2x2 grid: whole tiles only, and one item to a tile', () => {
  let s = box(20, 14); s = setCeiling(s, resolveRoom(s), { edge: [1 * FT, 1 * FT] }); const r = resolveRoom(s), spots = tileSpots(r).map(p => feet(r, p));
  assert.equal(spots.length, 9 * 6); for (const [x, y] of spots) { near(x / 2, Math.round(x / 2)); near(y / 2, Math.round(y / 2)); assert.ok(x > 1.999 && x < 18.001 && y > 1.999 && y < 12.001); }
  const l = landAll(r, [at(r, 6, 6), at(r, 6.1, 6), at(r, 6, 6.1)]); assert.ok(apart(r, l[0], l.slice(1)) && apart(r, l[1], [l[2]]));
  same([feet(r, tileStep(r, at(r, 6, 6), [1, 0]))], [[8, 6]]); same([feet(r, tileStep(r, at(r, 18, 6), [1, 0]))], [[18, 6]]);
});
test('2x4 grid: tile middles and halves, with a line across a tile that is split', () => {
  let s = box(20, 14); s = setCeiling(s, resolveRoom(s), { tile: '2x4', edge: [2 * FT, 1 * FT] }); const r = resolveRoom(s), xs = [...new Set(tileSpots(r).map(p => Math.round(feet(r, p)[0] * 100) / 100))].sort((a, b) => a - b);
  // tiles run 2 to 6, 6 to 10, 10 to 14, 14 to 18: thirds are not allowed, only 1, 2 and 3 ft into each
  assert.deepEqual(xs.filter(x => x > 2 && x < 18), [3, 4, 5, 7, 8, 9, 11, 12, 13, 15, 16, 17]);
  assert.equal(tileSplits(r, [at(r, 4, 2)]).length, 0); assert.equal(tileSplits(r, [at(r, 3, 2)]).length, 1);
  const [[p, q]] = tileSplits(r, [at(r, 5, 2)]); near(feet(r, p)[0], 4, 1e-6); near(feet(r, q)[0], 4, 1e-6);
});
test('automatic layouts sit on the grid, clear of each other, and still cover the room', () => {
  for (const [w, l, tile] of [[20, 14, '2x2'], [32, 24, '2x4'], [47, 31, '2x2'], [13, 11, '2x4']]) {
    let s = box(w, l); s = setCeiling(s, resolveRoom(s), { tile }); s = setShown(s, ['speakers', 'arrays', 'tiles']); const r = resolveRoom(s), all = runAll(s, r), sp = all.speakers.result, mic = all.arrays.result;
    const every = [...sp.positions, ...mic.positions]; assert.ok(sp.tiled && mic.tiled);
    every.forEach((p, i) => { assert.ok(!offTile(r, p), `${w}x${l} off tile`); assert.ok(apart(r, p, every.filter((_, j) => j !== i)), `${w}x${l} shares a tile`); });
    assert.ok(sp.covered > 0.97, `${w}x${l} covers ${sp.covered}`); assert.ok(mic.positions.length > 0);
  }
});
test('adding a grid moves ceiling items placed by hand, and a saved file keeps both', () => {
  let s = box(20, 14), r = resolveRoom(s); assert.equal(r.ceiling, null);
  s = setPlaced(s, r, 'speakers', [at(r, 5.3, 5.2), at(r, 5.4, 5.3)]); s = setCeiling(s, resolveRoom(s), {}); r = resolveRoom(s);
  assert.ok(r.placed.speakers.every(p => !offTile(r, p)) && apart(r, r.placed.speakers[0], [r.placed.speakers[1]]));
  const old = structuredClone(box(20, 14)); old.calcs = { shown: ['tiles'] }; assert.deepEqual(readSurvey(old).calcs.ceiling, { tile: '2x2' });
  assert.equal(resolveRoom(setCeiling(s, r, null)).ceiling, null);
});
test('VIP and presenter cameras: added, aimed at their own areas, removed', () => {
  let s = box(30, 16); assert.ok(!kindsOf(s).includes('vipcam'));
  s = setExtra(setExtra(s, 'vipcam', true), 'prescam', true); let r = resolveRoom(s);
  assert.match(runCalc(s, r, 'vipcam').error, /VIP area/); assert.match(runCalc(s, r, 'prescam').error, /presenter area/);
  s = put(put(s, 'vip', 24, 6, 4, 4), 'presenter', 2, 12, 4, 3); s = setCalc(s, 'display', { wallId: r.walls.find(w => w.out[0] < -0.9).id }); r = resolveRoom(s);
  const all = runAll(s, r), v = all.vipcam.result, p = all.prescam.result, c = all.camera.result;
  assert.equal(v.wall.id, c.wall.id); near(all.vipcam.values.height, all.camera.values.height); assert.ok(v.seen > 0.995 && v.hfov < c.hfov && v.shots[0].ok, `${v.seen} ${v.hfov}`);
  assert.ok(p.wall.id !== c.wall.id && p.seen > 0.995, `${p.wall.label} ${p.seen}`); const back = Math.hypot(...[0, 1].map(k => p.center[k] - at(r, 4, 13.5)[k])); assert.ok(back > 20 * FT, 'faces the presenter from the back');
  for (const k of ['vipcam', 'prescam']) assert.ok(!/undefined|NaN|Infinity/.test(JSON.stringify(calcText(all[k]))));
  assert.equal(calcText(all.vipcam).headline, 'Medium close-up'); assert.equal(calcText(all.prescam).headline, 'Full shot and medium close-up');
  const fixed = runCalc(setCalc(s, 'prescam', { optical: 4 }), r, 'prescam'); assert.match(calcText(fixed).headline, /^Full shot$/); assert.ok(calcText(fixed).warnings.some(w => /^A medium/.test(w)));
  const none = calcText(runCalc(setCalc(s, 'vipcam', { optical: 1, sensor: 3840 }), r, 'vipcam')); assert.match(none.headline, /^Fails/); assert.match(none.warnings[0], /^Fails: a medium/);
  const copy = readSurvey(JSON.parse(JSON.stringify(s))); assert.deepEqual(copy.calcs.extra, ['vipcam', 'prescam']); assert.throws(() => readSurvey({ ...structuredClone(s), calcs: { extra: ['x'] } }));
  const words = JSON.stringify(reportSet(setInReport(setInReport(s, 'camera', true), 'plan', true)).sheets.map(x => x.items)); assert.match(words, /VIP camera/); assert.match(words, /Presenter camera/);
  assert.ok(!('prescam' in setExtra(setCalc(s, 'prescam', { hfov: 20.5 }), 'prescam', false).calcs));
});
