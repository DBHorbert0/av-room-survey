// Invented numbers in the layout of a RoomTrace export. No real scan data belongs here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { importJson } from '../src/import/index.js';
import { resolveRoom } from '../src/model/resolve.js';
import { valueOf } from '../src/model/dimension.js';

const IN = 0.0254, close = (a, b, e = 0.001) => assert.ok(Math.abs(a - b) <= e, `${a} is not ${b}`);
// A 240 x 144 in room, turned 10 degrees, height 108 in. k scales inches to the file's unit.
function file(unit = 'in', k = 1) {
  const c = Math.cos(0.1745), s = Math.sin(0.1745), P = (x, y) => ({ x: (x * c - y * s) * k, y: (x * s + y * c) * k });
  const wall = (id, p, q) => ({ id, startPoint: P(...p), endPoint: P(...q), length: Math.hypot(q[0] - p[0], q[1] - p[1]) * k, height: 108 * k, thickness: null });
  return {
    schemaVersion: 3, title: 'File title', createdAt: '2026-01-15T17:00:00Z', units: { length: unit },
    rooms: [{
      id: 'r', name: 'Test room', height: 108 * k, floorPolygon: { points: [P(0, 0), P(240, 0), P(240, 144), P(0, 144)] },
      walls: [wall('n', [0, 0], [240, 0]), wall('e', [240, 0], [240, 144]), wall('s', [240, 144], [0, 144]), wall('w', [0, 0], [0, 144])],
      doors: [{ id: 'd', wallID: 's', centerPoint: P(210, 144), offsetFromWallStart: 30 * k, width: 36 * k, height: 84 * k, sillHeight: 0 }],
      openings: [], windows: [{ id: 'win', wallID: 'n', centerPoint: P(60, 0), offsetFromWallStart: 60 * k, width: 48 * k, height: 40 * k, sillHeight: 30 * k }],
    }],
  };
}

test('RoomTrace: sizes, sides and heights in any declared unit', () => {
  for (const [unit, k] of [['in', 1], ['ft', 1 / 12], ['m', IN], ['cm', 2.54]]) {
    const s = importJson(file(unit, k), 'x.json'), r = resolveRoom(s);
    assert.ok(r.closed); assert.deepEqual(r.warnings, []);
    close(r.floorArea, 240 * 144 * IN * IN, 0.01); close(r.ceilingHeight, 108 * IN);
    const door = s.room.openings.find(o => o.kind === 'door'), win = s.room.openings.find(o => o.kind === 'window');
    assert.equal(door.wallId, 's'); close(valueOf(door.offset), 12 * IN); close(valueOf(door.height), 84 * IN); // left edge, facing the south wall
    close(valueOf(win.offset), 36 * IN); close(valueOf(win.sill), 30 * IN);
    assert.equal(s.info.roomName, 'Test room'); assert.match(s.info.surveyDate, /^2026-01-1[456]$/);
  }
});

test('RoomTrace: stubs outside a corner are left out and reported, a stub inside is kept', () => {
  const f = file(), [n] = f.rooms[0].walls, at = (dx, dy) => ({ x: n.startPoint.x + dx, y: n.startPoint.y + dy });
  const add = (id, end) => f.rooms[0].walls.push({ id, startPoint: { ...n.startPoint }, endPoint: end, length: 5, height: 108, thickness: null });
  add('out', at(-4, -3));
  let s = importJson(f), r = resolveRoom(s);
  assert.equal(s.room.walls.length, 4); assert.ok(r.closed); assert.match(r.warnings.join(), /short wall piece outside the room \(0'-5"\)/);
  f.rooms[0].walls.pop(); add('in', at(3, 4));
  assert.equal(importJson(f).room.walls.length, 5);
});

test('RoomTrace: missing positions, unknown units and more rooms are reported', () => {
  const f = file(), room = f.rooms[0];
  delete room.doors[0].centerPoint;
  close(valueOf(importJson(f).room.openings.find(o => o.kind === 'door').offset), 12 * IN);
  delete room.doors[0].offsetFromWallStart; room.windows[0].sillHeight = null;
  f.rooms.push(structuredClone(room));
  assert.match(resolveRoom(importJson(f)).warnings.join(), /2 rooms.*door has no size or position.*no sill height/);
  f.units.length = 'furlong';
  assert.throws(() => importJson(f), /unit/);
});
