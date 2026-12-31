// Displays and cameras away from the walls, rows, groups, hiding, the shared viewing model and the wall buffer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { surveyFromSegments, readSurvey } from '../src/model/survey.js';
import { resolveRoom } from '../src/model/resolve.js';
import { setCalc, setPlaced, addItem, removeItem, addGroup, dropGroup, addZone, setZone, setHidden, setBuffer, keepShowing, setShown } from '../src/model/calcs.js';
import { runCalc, runAll, sideBySide } from '../src/calculators/survey-calcs.js';
import { calcText } from '../src/calculators/calc-text.js';
import { angleOf, facingOf, stand } from '../src/model/mounts.js';
import { viewBand, inView } from '../src/calculators/display.js';
import { stretchAt } from '../src/calculators/together.js';
import { drawPlan, planKey } from '../src/drawing/coverage.js';
import { Sheet } from '../src/drawing/sheet.js';
import { toSvg } from '../src/drawing/render.js';

const FT = 0.3048, near = (a, b, t = 0.01) => assert.ok(Math.abs(a - b) <= t, `${a} is not within ${t} of ${b}`);
const box = (w, l, h = 9) => surveyFromSegments([w, l, w, l].map(x => ({ length: x * FT })), h * FT);
const mid = r => [(r.bounds.minX + r.bounds.maxX) / 2, (r.bounds.minZ + r.bounds.maxZ) / 2];

test('the stand-in wall faces the way it says', () => {
  for (const a of [0, 45, 90, 200, 359]) near(angleOf(facingOf(a)), a, 1e-9);
  const w = stand([1, 2], 90, 'cart'); near(w.out[0], -1, 1e-9); near(w.out[1], 0, 1e-9); near(w.u[0] * w.out[0] + w.u[1] * w.out[1], 0, 1e-9);
  const s = box(20, 14), real = resolveRoom(s).walls[0], same = stand(real.a, angleOf(real.out.map(x => -x)), 'cart'); near(same.u[0], real.u[0], 1e-9); near(same.u[1], real.u[1], 1e-9); // same handedness as a wall
});
test('a display on a cart or the ceiling stands where it is put, faces where it is turned, and keeps after a save', () => {
  let s = setCalc(box(30, 20), 'display', { mount: 'ceiling' }), r = resolveRoom(s), c = runCalc(s, r, 'display');
  assert.ok(c.result.wall.mount === 'ceiling' && c.result.top <= r.ceilingHeight, JSON.stringify(c.error));
  s = setCalc(setPlaced(s, r, 'display', [mid(r)]), 'display', { facing: 90, imageBottom: 1 }); s = readSurvey(JSON.parse(JSON.stringify(s))); r = resolveRoom(s); c = runCalc(s, r, 'display');
  near(c.result.center[0], mid(r)[0]); near(c.values.farthest / FT, Math.hypot(15, 10), 0.02); // 15 ft ahead, 10 ft to the side
  assert.ok(!c.result.warnings.some(w => /wider than the wall|overlaps/.test(w)));
  const t = calcText(c); assert.match(JSON.stringify(t.rows), /Ceiling, facing 90 degrees/); assert.ok(!/undefined|null|NaN/.test(JSON.stringify(t.rows)));
});
test('the camera above a display goes along on its cart', () => {
  let s = setCalc(box(30, 20), 'display', { mount: 'cart' }), r = resolveRoom(s); s = setPlaced(s, r, 'display', [mid(r)]); r = resolveRoom(s);
  const d = runCalc(s, r, 'display').result, c = runCalc(s, r, 'camera'); assert.equal(c.result.link, 'above'); near(c.result.center[0], d.center[0]); near(c.values.height, d.top + 4 * 0.0254);
});
test('cameras stand on the ceiling, a table or a tripod at their own height', () => {
  for (const [mount, height] of [['ceiling', 9 * FT - 0.2], ['table', 1.05], ['cart', 1.524]]) for (const kind of ['camera', 'vipcam', 'prescam']) {
    let s = setCalc(kind === 'camera' ? box(30, 20) : addItem(box(30, 20), kind), kind, { mount }); let r = resolveRoom(s); const at = mid(r);
    s.calcs.zones = [['z1', 'vip'], ['z2', 'presenter']].map(([id, type]) => ({ id, type, shape: 'rect', points: [[0.5, 0.5], [2, 0.5], [2, 2], [0.5, 2]].map(p => [r.bounds.minX + p[0], r.bounds.minZ + p[1]]) }));
    s = setPlaced(s, r, kind, [at]); r = resolveRoom(s); const c = runCalc(s, r, kind), t = calcText(c);
    near(c.values.height, height); near(c.result.center[0], at[0]); assert.ok(!c.result.link && !c.error); assert.ok(!/undefined|null|NaN/.test(JSON.stringify(t.rows)));
    if (kind !== 'camera') assert.ok(c.result.holds && c.result.seen > 0.99, `${kind} ${mount} ${c.result.seen}`); // aimed at its area by itself
  }
});
test('a camera on a wall at its own height lets go of the display', () => {
  const s = setCalc(box(30, 20), 'camera', { mount: 'wall', height: 2.2 }), r = resolveRoom(s), c = runCalc(s, r, 'camera'); assert.equal(c.result.link, null); near(c.values.height, 2.2); near(runCalc(s, r, 'display').result.imageBottom, 40 * 0.0254);
});
test('side by side leaves the gap someone set, none at first, and says when they cannot fit', () => {
  let s = addItem(setCalc(box(40, 20), 'display', { panelIn: 98, along: 3 }), 'display2', { panelIn: 75, along: 3.2 }), r = resolveRoom(s); s.calcs.display.wallId = s.calcs.display2.wallId = r.walls[0].id; r = resolveRoom(s);
  const out = sideBySide(s, r, ['display', 'display2']); for (const [k, along] of Object.entries(out.places)) s = setCalc(s, k, { along });
  r = resolveRoom(s); const [a, b] = ['display', 'display2'].map(k => runCalc(s, r, k)); near(Math.abs(a.values.along - b.values.along), (a.result.chosen.width + b.result.chosen.width) / 2, 1e-6); assert.ok(![a, b].some(x => x.result.warnings.some(w => /overlaps/.test(w))));
  { const wide = setCalc(s, 'view', { gap: 0.1 }), p = sideBySide(wide, resolveRoom(wide), ['display', 'display2']).places; near(Math.abs(p.display - p.display2), (a.result.chosen.width + b.result.chosen.width) / 2 + 0.1, 1e-6); }
  s.calcs.display.wallId = s.calcs.display2.wallId = r.walls[1].id; assert.ok(sideBySide(s, resolveRoom(s), ['display', 'display2']).places); // 98 and 75 on a 20 ft wall
  const small = box(12, 10); let t = addItem(setCalc(small, 'display', { panelIn: 98 }), 'display2', { panelIn: 98 }); t = setCalc(t, 'display2', { wallId: resolveRoom(t).walls[0].id }); assert.match(sideBySide(t, resolveRoom(t), ['display', 'display2']).error, /Pick smaller sizes/);
});
test('groups and hidden items follow when a first one is removed, and undo keeps what is showing', () => {
  let s = addItem(addItem(box(30, 20), 'display2'), 'display3'); s = setHidden(addGroup(s, ['display2', 'display3']), ['display2', 'cover'], true);
  const t = removeItem(s, 'display'); assert.deepEqual(t.calcs.groups[0].kinds, ['display', 'display3']); assert.deepEqual(t.calcs.hidden, ['display', 'cover']);
  assert.equal(removeItem(s, 'display3').calcs.groups.length, 0); assert.equal(dropGroup(s, 'g1').calcs.groups.length, 0);
  assert.deepEqual(addGroup(s, ['display', 'display2']).calcs.groups.map(g => g.kinds), [['display', 'display2']]);
  assert.deepEqual(keepShowing(box(3, 3), setShown(s, ['display'])).calcs.hidden, ['display2', 'cover']);
});
test('one viewing model serves every display, and older files bring theirs along', () => {
  let s = addItem(box(30, 20), 'display2', { ratio: 4 }); s.calcs.display = { method: 'bdm', elementHeightPct: 4 }; s.calcs.shown = ['display', 'cover:display2', 'ratio6:display2'];
  s = readSurvey(JSON.parse(JSON.stringify(s))); assert.deepEqual(s.calcs.view, { method: 'bdm', elementHeightPct: 4 }); assert.deepEqual(s.calcs.shown, ['display', 'ratio6']);
  const r = resolveRoom(s); for (const k of ['display', 'display2']) assert.equal(runCalc(s, r, k).result.mode, 'bdm');
});
test('coverage draws three bands at 25%, and hidden parts stay off', () => {
  const s = addItem(box(30, 20), 'display2'), r = resolveRoom(s), all = runAll(s, r), draw = hidden => { const p = new Sheet({ w: 400, h: 300 }, 'x'); drawPlan(p, { x: 0, y: 0, w: 400, h: 300 }, r, all, ['display', 'camera'], { hidden }); return p; };
  const faint = p => p.items.filter(i => i.alpha === 0.25).length; assert.equal(faint(draw([])), 6); assert.equal(faint(draw(['display2'])), 3); assert.equal(faint(draw(['cover'])), 0); assert.match(toSvg(draw([])), /fill-opacity="0.25"/);
  const c = '#c2570c', lines = p => p.items.filter(i => i.t === 'line' && i.stroke === c).length; assert.equal(lines(draw(['cover'])), 2); assert.equal(lines(draw(['cover', 'fov:camera'])), 0);
  assert.ok(planKey(all, ['display'], r, ['cover']).length === 2 && planKey(all, ['display'], r).length === 6);
  const d = all.display.result, ring = viewBand(d, 0, 4 * d.chosen.height, () => 99); near(Math.max(...ring.map(p => Math.hypot(p[0] - d.center[0], p[1] - d.center[1]))), 4 * d.chosen.height, 1e-6);
});
test('the buffer leaves the strip along the walls out of coverage, and can be turned off', () => {
  let s = box(20, 14); s = setPlaced(s, resolveRoom(s), 'speakers', [mid(resolveRoom(s))]); const at = x => { const q = setBuffer(s, x); return runCalc(q, resolveRoom(q), 'speakers').result.covered; };
  assert.ok(at({ on: false }) < at({}) && at({}) < at({ size: 3 * FT })); assert.equal(runCalc(s, resolveRoom(s), 'speakers').result.covered, at({}));
const q = setBuffer(s, {}), r = resolveRoom(q), a = runCalc(q, r, 'speakers').area; assert.ok(a.flags.every(p => p[0] > r.bounds.minX + FT - 1e-3 && p[1] < r.bounds.maxZ - FT + 1e-3)); assert.ok(a.points.some(p => p[0] < r.bounds.minX + 0.05));
  assert.throws(() => readSurvey({ ...JSON.parse(JSON.stringify(s)), calcs: { buffer: { on: true, size: 'x' } } }), /damaged/);
});
test('the buffer never changes a size or a distance', () => {
  const zones = s => addZone(addZone(s, resolveRoom(s), { type: 'attendee', shape: 'rect', points: [[1, 1], [6, 1], [6, 3.5], [1, 3.5]] }), resolveRoom(s), { type: 'vip', shape: 'rect', points: [[4, 2], [6, 2], [6, 3.5], [4, 3.5]] });
  for (const base of [box(24, 16), zones(box(24, 16))]) {
    const at = x => { const s = setBuffer(base, x), a = runAll(s, resolveRoom(s)); return [a.display.values.farthest, a.display.result.chosen.diagonal, a.speakers.result.count, a.arrays.result.count, a.arrays.result.farthest, a.camera.result.tilt, a.camera.result.neededHfov]; };
    assert.deepEqual(at({ on: false }), at({ size: 3 * FT }));
  }
});
test('each area can have a buffer of its own, and VIP areas start with none', () => {
  const inner = [[1, 1], [6, 1], [6, 3.5], [1, 3.5]], pts = [[0, 1], [6, 1], [6, 3.5], [0, 3.5]], area = points => { const s = box(24, 16); return addZone(s, resolveRoom(s), { type: 'attendee', shape: 'rect', points }); };
  const least = q => { const r = resolveRoom(q); return Math.min(...runCalc(q, r, 'speakers').area.flags.map(p => p[0])); }, z = q => q.calcs.zones[0].id, s = area(pts);
  near(least(area(inner)), 1, 0.01); // an edge away from the walls has no buffer
  near(least(s), FT, 0.1); assert.ok(least(s) >= FT - 1e-6); near(least(setZone(s, resolveRoom(s), z(s), { buffer: 0 })), 0, 0.01); assert.ok(least(setZone(s, resolveRoom(s), z(s), { buffer: 0.6 })) >= 0.6 - 1e-6);
  { const q = setZone(s, resolveRoom(s), z(s), { type: 'vip' }), v = runCalc(q, resolveRoom(q), 'speakers').area.vips[0]; assert.ok(v.flags.length > 0.99 * v.points.length); } near(least(setBuffer(s, { on: false })), 0, 0.01);
  const own = setZone(setBuffer(s, { on: false }), resolveRoom(s), z(s), { buffer: 0.6 }); assert.ok(least(own) >= 0.6 - 1e-6); assert.equal(readSurvey(JSON.parse(JSON.stringify(own))).calcs.zones[0].buffer, 0.6);
  assert.equal('buffer' in setZone(own, resolveRoom(own), z(own), { buffer: null }).calcs.zones[0], false);
  const both = addZone(s, resolveRoom(s), { type: 'vip', shape: 'rect', points: [[0, 1], [1, 1], [1, 2], [0, 2]] }); near(least(both), 0, 0.01); // a VIP area against a wall counts up to it
});
test('a heatmap for each content, and coverage switched per display', () => {
  let s = addItem(box(40, 20), 'display2', { content: 'B' }); const r = resolveRoom(s), all = runAll(s, r), [a, b] = [all.display.result, all.display2.result], ahead = (d, x) => [0, 1].map(k => d.center[k] - d.wall.out[k] * x);
  near(stretchAt([a, b], 'A', ahead(a, a.farthestForChosen)), 1, 1e-9); assert.equal(stretchAt([a, b], 'A', ahead(a, -1)), Infinity); assert.ok(inView(a, ahead(a, a.farthestForChosen)));
  const p = mid(r); assert.equal(stretchAt([a, b], 'all', p), Math.max(stretchAt([a, b], 'A', p), stretchAt([a, b], 'B', p))); assert.equal(stretchAt([a, { ...b, content: 'A' }], 'A', p), Math.min(stretchAt([a], 'A', p), stretchAt([b], 'B', p)));
  const draw = (layers, hidden = []) => { const q = new Sheet({ w: 400, h: 300 }, 'x'); drawPlan(q, { x: 0, y: 0, w: 400, h: 300 }, r, all, ['display', ...layers], { hidden }); return n => q.items.filter(i => i.alpha === n).length; };
  assert.ok(draw(['heat:A'])(0.5) > 20 && draw(['heat:A'])(0.25) === 0); assert.equal(draw([], ['cover:display2'])(0.25), 3); assert.equal(planKey(all, ['display', 'heat:B'], r).filter(k => /^heat/.test(k.key)).length, 6);
  s = readSurvey(JSON.parse(JSON.stringify(setHidden(s, ['cover:display2'], true)))); assert.deepEqual(s.calcs.hidden, ['cover:display2']); assert.equal(removeItem(s, 'display2').calcs.hidden.length, 0);
});
