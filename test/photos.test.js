import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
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
  return addPhotos(addPhotos(addPhotos(s, b.id, [pic('p-b')]), null, [pic('p-room')]), a.id, [pic('p-a1'), pic('p-a2')]);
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
  s = setPhoto(s, 'p-b', { caption: 'long words '.repeat(200), pinId: null });
  const { sheets } = reportSet(s, id => id !== 'p-room'), items = sheets.flatMap(p => p.items), images = items.filter(i => i.t === 'image');
  assert.equal(images.length, 5);
  for (const i of images) assert.ok(i.x >= 43 && i.x + i.w <= 569 && i.y > 40 && i.y + i.h < 740);
  const texts = items.filter(i => i.t === 'text');
  assert.ok(texts.every(i => i.y < 772)); assert.ok(texts.some(i => /^Photos \d+, \d+\.$/.test(i.s)));
  assert.ok(texts.some(i => i.s === 'Photo file missing')); assert.ok(texts.some(i => /1 photo not included/.test(i.s)));
});
