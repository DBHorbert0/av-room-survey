import test from 'node:test';
import assert from 'node:assert/strict';
import { alignPoints, spacePoints, boxTakes } from '../src/model/arrange.js';
import { ceilingGrid, tileSpots, tileSplits, offTile, apart, landAll, tileStep } from '../src/model/ceiling.js';
import { addZone, setCeiling, setPlaced, setCalc, addItem, removeItem, combineZones, separateZone, setShown, setInReport } from '../src/model/calcs.js';
import { rectBetween, zoneSize, zoneBorder, inZone } from '../src/model/zones.js';
import { nextItem } from '../src/model/kinds.js';
import { displaysTogether, camerasTogether } from '../src/calculators/together.js';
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

test('align puts points in line with the anchor and refuses to stack them', () => {
  same(alignPoints([[1, 2], [3, 5]], 'vertical', W, [0, 0]), [[0, 2], [0, 5]]);
  same(alignPoints([[1, 2], [0, 0]], 'horizontal', W, [3, 5]), [[1, 5], [0, 5]]);
  assert.equal(alignPoints([[2, 1]], 'vertical', W, [0, 1]), null); same(alignPoints([[2, 1]], 'vertical', W, [0, 1], false), [[0, 1]]);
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
  s = addItem(addItem(s, 'vipcam'), 'prescam'); let r = resolveRoom(s);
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
  assert.ok(!('prescam' in removeItem(setCalc(s, 'prescam', { hfov: 20.5 }), 'prescam').calcs));
});

const shot = (s, k) => runCalc(s, resolveRoom(s), k);
test('combined areas count as one, whatever they overlap, and come apart again', () => {
  let s = put(put(put(box(30, 16), 'attendee', 2, 2, 10, 6), 'attendee', 8, 4, 10, 6), 'vip', 22, 2, 4, 4);
  const ids = s.calcs.zones.map(z => z.id); assert.equal(combineZones(s, ids).calcs.zones.length, 3, 'different kinds stay apart');
  const one = combineZones(s, ids.slice(0, 2)), r = resolveRoom(one), z = r.zones[0]; assert.equal(r.zones.length, 2);
  near(zoneSize(z) / FT / FT, 60 + 60 - 16, 0.01); assert.ok(inZone(at(r, 3, 3), z) && inZone(at(r, 17, 9), z) && !inZone(at(r, 3, 9), z));
  near(zoneBorder(z).reduce((n, [p, q]) => n + Math.hypot(p[0] - q[0], p[1] - q[1]), 0) / FT, 2 * (16 + 8), 0.01);
  near(shot(one, 'speakers').area.size, shot(s, 'speakers').area.size, 0.02);
  const next = put(put(box(30, 16), 'vip', 2, 2, 5, 5), 'vip', 7, 2, 5, 5), side = resolveRoom(combineZones(next, ['z1', 'z2'])).zones[0]; near(zoneSize(side) / FT / FT, 50, 0.01); near(zoneBorder(side).reduce((n, [p, q]) => n + Math.hypot(p[0] - q[0], p[1] - q[1]), 0) / FT, 30, 0.01);
  assert.equal(readSurvey(JSON.parse(JSON.stringify(one))).calcs.zones[0].parts.length, 2); const bad = structuredClone(one); bad.calcs.zones[0].parts[0].n = 9; assert.throws(() => readSurvey(bad));
  const back = resolveRoom(separateZone(one, 'z1')).zones; assert.equal(back.length, 3); same(back[0].points, resolveRoom(s).zones[0].points); assert.equal(new Set(back.map(x => x.id)).size, 3);
});
test('several displays: beside each other, mirrored ones share viewers, each content must reach everyone', () => {
  let s = put(box(60, 20), 'attendee', 6, 4, 50, 12); const r0 = resolveRoom(s), left = r0.walls.find(w => w.out[0] < -0.9).id, right = r0.walls.find(w => w.out[0] > 0.9).id;
  s = setCalc(s, 'display', { wallId: left }); const alone = shot(s, 'display').result; assert.equal(shot(s, 'display').name, null);
  const pair = addItem(setCalc(s, 'display', { panelIn: 98 }), 'display2', { panelIn: 98 }), [a, b] = ['display', 'display2'].map(k => shot(pair, k)); assert.equal(b.result.wall.id, a.result.wall.id); assert.ok(!b.result.warnings.some(w => /overlap/.test(w)), b.result.warnings.join()); assert.equal(b.name, 'Display 2'); const c = shot(pair, 'camera'); near(c.values.along, 10 * FT, 1e-6); assert.equal(c.result.link, 'above');
  const ends = addItem(s, 'display2', { wallId: right }), e = ['display', 'display2'].map(k => shot(ends, k).result); assert.ok(e[0].far && e[0].minimum.height < alone.minimum.height * 0.65, 'a repeater halves the distance');
  assert.ok(displaysTogether(e).share > 0.9 && displaysTogether(e).groups.length === 1, String(displaysTogether(e).share));
  const split = setCalc(ends, 'display2', { content: 'B' }), d = ['display', 'display2'].map(k => shot(split, k).result); near(d[0].minimum.height, alone.minimum.height, 1e-9); assert.equal(displaysTogether(d).groups.length, 2);
  // Six displays, two contents three times each: a viewer needs one A and one B.
  const six = ['A', 'A', 'B', 'B', 'B'].reduce((x, content, i) => addItem(x, `display${i + 2}`, { content, panelIn: 98, wallId: i % 2 ? left : right }), setCalc(s, 'display', { panelIn: 98 })), all = Object.values(runAll(six, resolveRoom(six))).filter(c => /^display/.test(c.kind)).map(c => c.result), t = displaysTogether(all);
  assert.deepEqual(t.groups.map(g => g.content), ['A', 'B']); assert.ok(t.share <= Math.min(...t.groups.map(g => g.share)) + 1e-9); assert.equal(displaysTogether(all.filter(x => x.content === 'A')).share, t.groups[0].share);
  const words = JSON.stringify(reportSet(setInReport(setInReport(setShown(split, ['display', 'cover:display', 'ratio6:display2']), 'display', true), 'plan', true)).sheets.map(x => x.items)); assert.match(words, /Display 2/); assert.ok(!/undefined|NaN/.test(words));
});
test('removing the first display or camera moves the next one up without moving it', () => {
  let s = setCalc(addItem(box(40, 20), 'display2', { content: 'B' }), 'display', { panelIn: 86 }); s = addItem(s, 'camera2');
  const place = k => { const c = shot(s, k); return { wallId: c.result.wall.id, along: c.values.along }; }, was = place('display2'), gone = removeItem(s, 'display', { display2: was });
  assert.deepEqual(gone.calcs.extra, ['camera2']); const c = shot(gone, 'display'); assert.equal(c.values.wallId, was.wallId); near(c.values.along, was.along); assert.equal(c.result.content, 'B'); assert.equal(c.values.panelIn, null);
  assert.ok(removeItem(gone, 'display').calcs.display, 'the last one stays'); assert.equal(nextItem(s, 'display'), 'display3');
});
test('several cameras: on their own walls, sharing the areas out, together covering more', () => {
  let s = addItem(box(40, 24), 'camera2'), r = resolveRoom(s), all = runAll(s, r); assert.notEqual(all.camera.result.wall.id, all.camera2.result.wall.id);
  const t = camerasTogether([all.camera.result, all.camera2.result]); assert.ok(t.share > Math.max(all.camera.result.seen, all.camera2.result.seen) - 1e-9);
  s = put(put(s, 'vip', 30, 4, 4, 4), 'vip', 30, 16, 4, 4); s = addItem(addItem(s, 'vipcam'), 'vipcam2'); const v = ['vipcam', 'vipcam2'].map(k => shot(s, k));
  assert.deepEqual(v.map(c => c.result.zones.map(z => z.id)), [['z1'], ['z2']]); assert.notEqual(v[0].values.along, v[1].values.along);
  assert.deepEqual(shot(setCalc(s, 'vipcam2', { aim: 'z1' }), 'vipcam2').result.zones.map(z => z.id), ['z1']); assert.equal(shot(setCalc(s, 'vipcam2', { aim: 'all' }), 'vipcam2').result.zones.length, 2);
  s = put(s, 'presenter', 2, 8, 4, 6); s = addItem(addItem(s, 'prescam'), 'prescam2'); const p = ['prescam', 'prescam2'].map(k => shot(s, k)); assert.ok(p[0].result && p[1].result && Math.abs(p[0].values.along - p[1].values.along) > 0.5);
  assert.deepEqual(readSurvey(JSON.parse(JSON.stringify(s))).calcs.extra, s.calcs.extra); assert.throws(() => readSurvey({ ...structuredClone(s), calcs: { extra: ['display'] } }));
});
