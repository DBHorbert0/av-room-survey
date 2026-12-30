// RoomTrace's own JSON (schemaVersion 3, seen in one real export from app version 2.0).
// Plan points are the RoomPlan frame seen from above: x is x, y is z. Lengths are in the
// unit the file declares. It holds no furniture, no wall thickness, no sloped wall tops and
// no floor level per wall, so every wall is taken to stand on the floor.
import { insideWalls } from '../model/geometry.js';
import { M_PER_IN, M_PER_FT, formatFtIn } from '../model/units.js';

const UNITS = { in: M_PER_IN, ft: M_PER_FT, m: 1, cm: 0.01, mm: 0.001 };
const LEFTOVER = 0.3; // a dead-end wall shorter than this, outside the room, is a scan leftover
const TOUCH = 0.03;

const isPoint = p => Number.isFinite(p?.x) && Number.isFinite(p?.y);
const list = v => (Array.isArray(v) ? v : []);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export const roomtrace = {
  name: 'RoomTrace',
  find(json) {
    const ok = Array.isArray(json?.rooms) && json.units && json.rooms.some(r => list(r?.walls).some(w => isPoint(w?.startPoint) && isPoint(w?.endPoint)));
    return ok ? json : null;
  },
  read(json) {
    const k = UNITS[json.units.length], notes = [];
    if (!k) throw new Error(`This RoomTrace file uses a length unit the app does not know (${json.units.length}).`);
    const rooms = json.rooms.filter(r => list(r?.walls).length), room = rooms[0];
    if (rooms.length > 1) notes.push(`This file holds ${rooms.length} rooms. Only the first, ${room.name || 'unnamed'}, was opened.`);
    const m = v => (Number.isFinite(v) ? v * k : null), pt = p => [p.x * k, p.y * k];

    let walls = [], unread = 0;
    for (const w of room.walls) {
      const height = m(w?.height) ?? m(room.height);
      if (!isPoint(w?.startPoint) || !isPoint(w?.endPoint) || !(height > 0)) { unread++; continue; }
      const a = pt(w.startPoint), b = pt(w.endPoint), span = dist(a, b);
      if (!(span > 0)) { unread++; continue; }
      walls.push({ id: w.id, a, b, center: [(a[0] + b[0]) / 2, height / 2, (a[1] + b[1]) / 2], axis: [(b[0] - a[0]) / span, (b[1] - a[1]) / span], width: m(w.length) || span, height, thickness: m(w.thickness) ?? undefined });
    }
    if (unread) notes.push(`${unread} walls could not be read and were left out.`);

    // Short stubs that start at a corner and run out of the room.
    const floor = list(room.floorPolygon?.points).filter(isPoint).map(pt);
    const edges = floor.map((a, i) => ({ a, b: floor[(i + 1) % floor.length] }));
    const deadEnd = (w, p) => !walls.some(x => x !== w && (dist(x.a, p) < TOUCH || dist(x.b, p) < TOUCH));
    const used = new Set([...list(room.doors), ...list(room.windows), ...list(room.openings)].map(o => o?.wallID));
    const stubs = edges.length < 3 ? [] : walls.filter(w => w.width < LEFTOVER && !used.has(w.id)
      && [w.a, w.b].some(p => deadEnd(w, p) && !insideWalls(p, edges)));
    if (stubs.length) {
      walls = walls.filter(w => !stubs.includes(w));
      notes.push(`Left out ${stubs.length === 1 ? 'a short wall piece' : `${stubs.length} short wall pieces`} outside the room (${stubs.map(w => formatFtIn(w.width)).join(', ')}). Check that corner on site.`);
    }
    // The same stretch of wall reported twice: a short piece lying along a longer wall.
    const along = (p, x) => { const d = [p[0] - x.a[0], p[1] - x.a[1]], t = d[0] * x.axis[0] + d[1] * x.axis[1]; return t > -TOUCH && t < dist(x.a, x.b) + TOUCH && Math.abs(d[0] * x.axis[1] - d[1] * x.axis[0]) < TOUCH; };
    const twice = walls.filter(w => w.width < LEFTOVER && !used.has(w.id) && [w.a, w.b].some(p => deadEnd(w, p))
      && walls.some(x => x.width > w.width * 2 && along(w.a, x) && along(w.b, x)));
    if (twice.length) {
      walls = walls.filter(w => !twice.includes(w));
      notes.push(`Left out ${twice.length === 1 ? 'a short wall piece' : `${twice.length} short wall pieces`} (${twice.map(w => formatFtIn(w.width)).join(', ')}) lying along a longer wall. The scan listed that stretch twice.`);
    }

    const openings = [['door', room.doors], ['window', room.windows], ['opening', room.openings]].flatMap(([kind, items]) => list(items).flatMap(o => {
      const width = m(o?.width), height = m(o?.height), wall = walls.find(w => w.id === o?.wallID), along = m(o?.offsetFromWallStart);
      const at = isPoint(o?.centerPoint) ? pt(o.centerPoint) : wall && along != null ? [wall.a[0] + wall.axis[0] * along, wall.a[1] + wall.axis[1] * along] : null;
      if (!(width > 0) || !(height > 0) || !at) { notes.push(`A ${kind} has no size or position in the scan and was left out.`); return []; }
      const sill = m(o.sillHeight);
      if (sill == null && kind === 'window') notes.push('A window has no sill height in the scan. It is drawn at the floor until you enter one.');
      return [{ id: o.id, kind, wallId: wall?.id, center: [at[0], (sill ?? 0) + height / 2, at[1]], width, height }];
    }));
    if (openings.some(o => o.kind === 'opening')) notes.push('Scans can report floor-to-ceiling glass as an open passage. Check each opening on site.');

    // Pictures RoomTrace took while scanning. It says when it was unsure which wall one shows.
    const photos = list(json.wallPhotos).filter(p => p?.jpeg && (p.photo?.roomID == null || p.photo.roomID === room.id)).map(({ jpeg, photo = {} }) => {
      const sure = photo.wallID && photo.isAssignmentConfirmed !== false;
      return { id: photo.id, jpeg, wallId: sure ? photo.wallID : null, caption: sure ? '' : 'Wall not identified in the scan', takenAt: typeof photo.takenAt === 'string' ? photo.takenAt : null };
    });

    const day = new Date(json.createdAt ?? NaN), two = n => String(n).padStart(2, '0');
    const info = {};
    if (room.name || json.title) info.roomName = room.name || json.title;
    if (!Number.isNaN(day.getTime())) info.surveyDate = `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
    return { walls: walls.map(({ a, b, ...w }) => w), openings, objects: [], photos, info, importNotes: notes };
  },
};
