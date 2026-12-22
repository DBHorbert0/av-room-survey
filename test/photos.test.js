import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { surveyFromSegments, fillGap, setDim } from '../src/model/survey.js';
import { savePin } from '../src/model/pins.js';
import { importJson } from '../src/import/index.js';
import { sampleSurvey } from '../src/sample/sample-room.js';
import { readSurvey } from '../src/model/survey.js';
import { addPhotos, setPhoto, numberPhotos, photoFile } from '../src/model/photos.js';
import { removePin } from '../src/model/pins.js';
import { resolveRoom } from '../src/model/resolve.js';
import { reportSet } from '../src/report/report.js';
import { writeZip, readZip, crc32 } from '../src/files/zip.js';
import { packSurvey, openSurvey } from '../src/files/bundle.js';

const text = s => new TextEncoder().encode(s), join = parts => Buffer.concat(parts.map(p => (typeof p === 'string' ? text(p) : p)));
const jpeg = n => Uint8Array.from([0xff, 0xd8, ...Array.from({ length: 500 }, (_, i) => (i * n) & 255)]);
const pic = id => ({ id, width: 1200, height: 900 });
function withPhotos() {
  const s = sampleSurvey(), [a, b] = s.pins;
  return addPhotos(addPhotos(addPhotos(s, { pinId: b.id }, [pic('p-b')]), null, [pic('p-room')]), { pinId: a.id }, [pic('p-a1'), pic('p-a2')]);
}
const bytes = new Map([['p-b', jpeg(3)], ['p-room', jpeg(5)], ['p-a1', jpeg(7)], ['p-a2', jpeg(11)]]);

test('a survey with photos comes back from its zip the same', async () => {
  const s = withPhotos(), pack = packSurvey(s, id => bytes.get(id));
  assert.equal(pack.ext, 'zip');
  const got = await openSurvey([{ name: 'room-survey.zip', bytes: new Uint8Array(join(pack.parts)) }]);
  assert.deepEqual(got.survey, s); assert.equal(got.name, 'room-survey.zip');
  for (const [id, b] of bytes) assert.deepEqual(Buffer.from(got.photos.get(id)), Buffer.from(b));
});

test('without photos the survey file is plain JSON, and opens', async () => {
  const s = sampleSurvey(), pack = packSurvey(s, () => undefined);
  assert.equal(pack.ext, 'json');
  assert.deepEqual((await openSurvey([{ name: 'a.json', bytes: new Uint8Array(join(pack.parts)) }])).survey, s);
});

test('unpacked files and a missing photo', async () => {
  const s = withPhotos();
  const got = await openSurvey([{ name: 'p-b.jpg', bytes: bytes.get('p-b') }, { name: 'survey.json', bytes: text(JSON.stringify(s)) }, { name: 'p-a1.jpg', bytes: text('<svg>') }]);
  assert.equal(got.survey.photos.length, 4); assert.deepEqual([...got.photos.keys()], ['p-b']);
});

test('zips repacked by a computer: compressed, in a folder, with Mac extras', async () => {
  // Same layout as writeZip, with the data deflated and the method and sizes changed to match.
  const s = withPhotos(), src = [{ name: 'room/survey.json', bytes: text(JSON.stringify(s)) }, { name: `room/${photoFile(s.photos[0])}`, bytes: bytes.get('p-b') }, { name: '__MACOSX/room/._survey.json', bytes: text('junk') }];
  const packed = src.map(f => ({ ...f, bytes: new Uint8Array(deflateRawSync(f.bytes)) })), z = new Uint8Array(join(writeZip(packed))), v = new DataView(z.buffer);
  let at = v.getUint32(z.length - 6, true);
  for (const f of src) {
    v.setUint16(at + 10, 8, true); v.setUint32(at + 16, crc32(f.bytes), true); v.setUint32(at + 24, f.bytes.length, true);
    at += 46 + v.getUint16(at + 28, true);
  }
  const got = await openSurvey([{ name: 'room.zip', bytes: z }]);
  assert.deepEqual(got.survey, s); assert.ok(got.photos.has('p-b'));
});

test('damaged zips and wrong files are refused with a plain message', async () => {
  const z = new Uint8Array(join(packSurvey(withPhotos(), id => bytes.get(id)).parts));
  const flipped = z.slice(); flipped[200] ^= 1;
  await assert.rejects(readZip(flipped), /damaged/); await assert.rejects(readZip(z.slice(0, 900)), /damaged/);
  await assert.rejects(openSurvey([{ name: 'x.jpg', bytes: jpeg(3) }]), /not a survey/);
  await assert.rejects(openSurvey([{ name: 'x.zip', bytes: new Uint8Array(join(writeZip([]))) }]), /not a survey/);
});

test('removing an item keeps its photos; numbers follow the report order', () => {
  const s = withPhotos(), n = numberPhotos(s, resolveRoom(s));
  assert.deepEqual(n.map(p => p.id), ['p-room', 'p-a1', 'p-a2', 'p-b']);
  const t = removePin(s, s.pins[0].id);
  assert.equal(t.photos.length, 4); assert.equal(t.photos.find(p => p.id === 'p-a1').pinId, null); readSurvey(t);
});

test('photo entries that could point elsewhere are refused', () => {
  for (const [k, v] of [['id', '../x'], ['id', 'a/b'], ['pinId', 'gone'], ['width', 0], ['caption', 5]]) {
    const s = withPhotos(); s.photos[0][k] = v; assert.throws(() => readSurvey(s), /damaged/);
  }
});

test('report shows photos inside the page and says which files are missing', () => {
  let s = withPhotos();
  s = addPhotos(s, null, [{ id: 'tall', width: 300, height: 3000 }, { id: 'wide', width: 3000, height: 200 }]);
  s = setPhoto(s, 'p-b', { caption: 'long words '.repeat(200), of: null });
  const { sheets } = reportSet(s, id => id !== 'p-room'), items = sheets.flatMap(p => p.items), images = items.filter(i => i.t === 'image');
  assert.equal(images.length, 5);
  for (const i of images) assert.ok(i.x >= 43 && i.x + i.w <= 569 && i.y > 40 && i.y + i.h < 740);
  const texts = items.filter(i => i.t === 'text');
  assert.ok(texts.every(i => i.y < 772)); assert.ok(texts.some(i => /^Photos \d+, \d+\.$/.test(i.s)));
  assert.ok(texts.some(i => i.s === 'Photo file missing')); assert.ok(texts.some(i => /1 photo not included/.test(i.s)));
});

test('a wall photo is numbered between the room and the items, and can be moved to an item', () => {
  let s = withPhotos(); const w = s.room.walls[1].id;
  s = addPhotos(s, { wallId: w }, [pic('p-wall')]);
  assert.deepEqual(numberPhotos(s, resolveRoom(s)).map(p => p.id), ['p-room', 'p-wall', 'p-a1', 'p-a2', 'p-b']);
  assert.ok(reportSet(s, () => true).sheets.some(p => p.items.some(i => i.s === 'Photo 2. Wall B.')));
  s = setPhoto(s, 'p-wall', { caption: 'x', of: { pinId: s.pins[0].id } });
  const p = s.photos.find(x => x.id === 'p-wall'); assert.equal(p.wallId, null); assert.equal(p.pinId, s.pins[0].id);
});

test('when a guessed wall goes, what was on it stays and the file still opens', () => {
  const FT = 0.3048, ref = n => `walls/wall-${n}/width`;
  let s = fillGap(surveyFromSegments([8, 12, 12, 8].map(l => ({ length: l * FT })), 9 * FT));
  const wallId = s.room.walls.find(w => w.assumed).id;
  s = addPhotos(savePin(s, null, { kind: 'power', place: 'wall', wallId, along: FT }), { wallId }, [pic('p-gone')]);
  s = setDim(setDim(s, ref(3), { override: 8 * FT }), ref(4), { override: 12 * FT });
  assert.ok(!s.room.walls.some(w => w.id === wallId), 'the guessed wall is gone');
  assert.equal(s.pins[0].wallId, null); assert.equal(s.photos[0].wallId, null);
  assert.deepEqual(readSurvey(JSON.parse(JSON.stringify(s))), s); reportSet(s);
  s.pins[0].wallId = wallId; // as an earlier version saved it
  assert.equal(readSurvey(s).pins[0].wallId, null);
});

// ---- Photos inside a RoomTrace file. Invented pictures only: a JPEG header with a size and no image. ----
const fakeJpeg = (w, h) => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xd9]).toString('base64');
function scan(wallPhotos) {
  const wall = (id, a, b, c, d) => ({ id, startPoint: { x: a, y: b }, endPoint: { x: c, y: d }, length: Math.hypot(c - a, d - b), height: 3, thickness: null });
  return { schemaVersion: 3, units: { length: 'm' }, rooms: [{ id: 'r', name: 'Test', height: 3, walls: [wall('n', 0, 0, 6, 0), wall('e', 6, 0, 6, 4), wall('s', 6, 4, 0, 4), wall('w', 0, 4, 0, 0)], doors: [], windows: [], openings: [] }], wallPhotos };
}

test('RoomTrace photos: matched to confirmed walls, others kept for the room, bad ones reported', async () => {
  const shot = (id, more, jpeg = fakeJpeg(1440, 1920)) => ({ jpeg, thumbnailJPEG: 'x', photo: { id, roomID: 'r', takenAt: '2026-01-15T17:00:00Z', ...more } });
  const json = scan([shot('one', { wallID: 'e', isAssignmentConfirmed: true }), shot('two', { isAssignmentConfirmed: false }), shot('three', { wallID: 's', isAssignmentConfirmed: false }),
    shot('one', { wallID: 'gone', isAssignmentConfirmed: true }), shot('bad', { wallID: 'n' }, 'not a picture'), shot('other', { roomID: 'elsewhere' }), { photo: null }]);
  const { survey, photos } = await openSurvey([{ name: 'Room.json', bytes: text(JSON.stringify(json)) }]);
  assert.deepEqual(survey.photos.map(p => p.wallId), ['e', null, null, null]);
  assert.deepEqual([survey.photos[0].width, survey.photos[0].height], [1440, 1920]);
  assert.equal(survey.photos[1].caption, 'Wall not identified in the scan'); assert.equal(survey.photos[0].caption, '');
  assert.equal(new Set(survey.photos.map(p => p.id)).size, 4); assert.equal(photos.size, 4);
  assert.match(survey.source.importNotes.join(), /A photo in the scan could not be read/);
  const pack = packSurvey(survey, id => photos.get(id)), again = await openSurvey([{ name: 'a.zip', bytes: new Uint8Array(join(pack.parts)) }]);
  assert.deepEqual(again.survey, survey); assert.equal(again.photos.size, 4);
  assert.deepEqual(importJson(scan()).photos, []);
});
