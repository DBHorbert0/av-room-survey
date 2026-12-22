// Invented items in the layout of a RoomPlan USDZ. No real scan data belongs here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openSurvey } from '../src/files/bundle.js';
import { writeZip } from '../src/files/zip.js';
import { resolveRoom } from '../src/model/resolve.js';
import { setDim } from '../src/model/survey.js';
import { valueOf } from '../src/model/dimension.js';
import { drawingSet } from '../src/drawing/drawings.js';
import { reportSet } from '../src/report/report.js';

const bytes = s => new TextEncoder().encode(s), close = (a, b, e = 0.005) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
const T = 0.61, c = Math.cos(T), s = Math.sin(T), P = (x, z) => [x * c - z * s, x * s + z * c], FLOOR = -1.2;
// A 6 x 4 m room turned by an odd angle, with the scan's own zero 1.2 m above the floor.
const W = [['n', 0, 0, 6, 0], ['e', 6, 0, 6, 4], ['s', 6, 4, 0, 4], ['w', 0, 0, 0, 4]];
const json = () => {
  const at = (x, z) => { const p = P(x, z); return { x: p[0], y: p[1] }; };
  return { units: { length: 'm' }, rooms: [{ name: 'Test', walls: W.map(([id, a, b, d, e]) => ({ id, startPoint: at(a, b), endPoint: at(d, e), length: Math.hypot(d - a, e - b), height: 3 })) }] };
};
const usda = (id, category, [x, z], [ux, uz], y, w, h, d) => {
  const p = P(x, z), u = P(ux, uz);
  return bytes(`#usda 1.0\n( metersPerUnit = 1\n upAxis = "Y" )\ndef Xform "a" ( customData = {\n string Category = "${category}"\n string UUID = "${id}"\n } )\n{ double3 xformOp:scale = (${w}, ${h}, ${d})
 matrix4d xformOp:transform = ( (${u[0]}, 0, ${u[1]}, 0), (0, 1, 0, 0), (${-u[1]}, 0, ${u[0]}, 0), (${p[0]}, ${FLOOR + y}, ${p[1]}, 1) )\n}`);
};
function usdz({ shift = 0, prefix = '' } = {}) {
  // walls listed backward and running the other way
  const walls = [...W].reverse().map(([id, a, b, d, e], i) => ({ name: `assets/Parametric/Walls/Wall${i}/Wall${i}.usda`, bytes: usda(prefix + id, 'Wall', [(a + d) / 2 + shift, (b + e) / 2], [Math.sign(a - d), Math.sign(b - e)], 1.5, Math.hypot(d - a, e - b), 3, 0.0001) }));
  const items = [['c1', 'Chair', [3, 1], [1, 0], 0.45, 0.5, 0.9, 0.5], ['t1', 'Table', [3, 2], [1, 0], 0.375, 2, 0.75, 1], ['tv', 'Television', [0.05, 2], [0, 1], 1.5, 1.2, 0.7, 0.08], ['d1', 'Door(Isopen: True)', [1, 0], [1, 0], 1, 0.9, 2, 0]]
    .map(([id, ...r]) => ({ name: `assets/Parametric/X/${id}.usda`, bytes: usda(id, ...r) }));
  const out = writeZip([{ name: 'root.usda', bytes: bytes('#usda 1.0\n') }, ...walls, ...items]), all = new Uint8Array(out.reduce((n, b) => n + b.length, 0));
  out.reduce((n, b) => { all.set(b, n); return n + b.length; }, 0);
  return { name: 'x.usdz', bytes: all };
}
const jsonFile = () => ({ name: 'x.json', bytes: bytes(JSON.stringify(json())) });

function check(survey) {
  const r = resolveRoom(survey), wall = r.walls.find(w => w.id === 'w'), get = k => r.objects.find(o => o.kind === k);
  assert.deepEqual(r.objects.map(o => o.kind), ['television', 'table', 'chair']);
  const from = (o, w) => { const d = [o.center[0] - w.a[0], o.center[1] - w.a[1]]; return [d[0] * w.u[0] + d[1] * w.u[1], -(d[0] * w.out[0] + d[1] * w.out[1])]; };
  const [along, away] = from(get('television'), wall);
  close(along, 2); close(away, 0.05); close(Math.abs(get('television').axis[0] * wall.u[0] + get('television').axis[1] * wall.u[1]), 1);
  close(get('television').bottom, 1.15); close(get('chair').bottom, 0);
  close(from(get('table'), r.walls.find(w => w.id === 'n'))[1], 2);
}

test('USDZ: furniture lands in the right place, with the JSON or after it', async () => {
  check((await openSurvey([usdz(), jsonFile()])).survey);
  const room = (await openSurvey([jsonFile()])).survey, got = await openSurvey([usdz()], room);
  assert.equal(got.added, 3); assert.equal(room.room.objects.length, 0); check(got.survey);
});

test('USDZ: entered lengths stay, and a second opening does not duplicate', async () => {
  let { survey } = await openSurvey([jsonFile()]);
  survey = setDim(survey, 'walls/n/width', { override: 6.3, verified: true });
  survey = (await openSurvey([usdz()], survey)).survey;
  survey = setDim(survey, 'objects/tv/width', { override: 1.33, verified: true });
  await assert.rejects(openSurvey([usdz()], survey), /already in the room/);
  survey.room.objects = survey.room.objects.filter(o => o.id !== 't1');
  const again = (await openSurvey([usdz()], survey)).survey;
  assert.equal(again.room.objects.length, 3);
  close(valueOf(again.room.objects.find(o => o.id === 'tv').width), 1.33); close(resolveRoom(again).walls.find(w => w.id === 'n').length, 6.3);
});

test('USDZ: another scan, a shifted one or an unreadable one adds nothing', async () => {
  const { survey } = await openSurvey([jsonFile()]);
  await assert.rejects(openSurvey([usdz({ prefix: 'other-' })], survey), /JSON export of the same scan first/);
  await assert.rejects(openSurvey([usdz({ shift: 0.4 })], survey), /does not line up/);
  await assert.rejects(openSurvey([{ name: 'a.usdc', bytes: bytes('PXR-USDC') }], survey), /cannot read this 3D file/);
});

test('chairs are drawn but not listed in the schedule or counted', async () => {
  const { survey } = await openSurvey([usdz(), jsonFile()]);
  const text = sheets => sheets.flatMap(x => x.items).filter(i => i.t === 'text').map(i => i.s);
  const drawn = drawingSet(survey).sheets, schedule = text(drawn.filter(x => x.title === 'Dimension schedule'));
  assert.ok(text(drawn).includes('Chair')); assert.ok(schedule.some(t => /^Table/.test(t))); assert.ok(!schedule.some(t => /^Chair/.test(t)));
  assert.ok(text(reportSet(survey, () => false).sheets).includes('Chairs: 1'));
});
