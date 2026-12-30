// Runs the calculators on a survey: fills in what the room knows, then what someone entered.
// No interface code. room is the result of resolveRoom.
import { CALC_INPUTS } from '../model/calc-inputs.js';
import { insideWalls, sub, len } from '../model/geometry.js';
import { sizeDisplay, checkSeats, METHODS } from './display.js';
import { viewArea } from './camera.js';
import { tableMics } from './microphones.js';
import { sampleArea, speakersInArea, arraysInArea } from './area.js';

/**
 * -> { kind, values, from, area, result } or { ..., error } when an input is missing or cannot work.
 * from[key]: 'entered' | 'survey' | 'default'. why[key]: where a survey value came from, in words.
 */
export function runCalc(survey, room, kind) {
  const own = survey.calcs?.[kind] ?? {}, values = {}, from = {}, why = {}, out = { kind, values, from, why, area: null };
  for (const i of CALC_INPUTS[kind]) {
    values[i.key] = own[i.key] ?? i.default ?? null;
    from[i.key] = own[i.key] != null ? 'entered' : i.auto ? 'survey' : 'default';
  }
  const fill = (key, value, text) => { if (values[key] == null && value != null) values[key] = value; if (from[key] === 'survey') why[key] = text; };
  try {
    if (!room.walls.length) throw new RangeError('Add walls to the room first');
    if (kind !== 'table') out.area = areaOf(room, values.whole);
    out.result = RUN[kind](survey, room, values, fill, out);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    out.error = `${e.message}.`;
  }
  return out;
}

const along = (a, b, n = 12) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);

/** drawn: whether it is the area someone drew. boxed: the outline is open, so the overall rectangle stands in for it. */
export function areaOf(room, whole = false) {
  const poly = whole ? null : room.listeningArea, b = room.bounds, boxed = !room.closed;
  const inRoom = p => (boxed ? p[0] >= b.minX && p[0] <= b.maxX && p[1] >= b.minZ && p[1] <= b.maxZ : insideWalls(p, room.edges));
  const corners = [[b.minX, b.minZ], [b.maxX, b.minZ], [b.maxX, b.maxZ], [b.minX, b.maxZ]];
  const loop = pts => pts.map((a, i) => ({ a, b: pts[(i + 1) % pts.length] }));
  const edges = boxed ? loop(corners) : room.edges, drawn = poly && loop(poly), rim = edges.flatMap(e => along(e.a, e.b));
  const inside = poly ? p => insideWalls(p, drawn) && inRoom(p) : inRoom;
  const cut = (k, lo, hi) => { const v = poly.map(p => p[k]); return [Math.max(lo, Math.min(...v)), Math.min(hi, Math.max(...v))]; };
  let box = b;
  if (poly) { const [minX, maxX] = cut(0, b.minX, b.maxX), [minZ, maxZ] = cut(1, b.minZ, b.maxZ); box = { minX, maxX, minZ, maxZ }; }
  if (box.maxX <= box.minX || box.maxZ <= box.minZ) throw new RangeError('The listening area is outside the room. Draw it again');
  const area = sampleArea(box, inside, poly ? [...poly.filter(inRoom), ...rim.filter(p => insideWalls(p, drawn))] : rim);
  return Object.assign(area, { drawn: !!poly, boxed, outline: poly ?? null });
}

const nearestWall = (room, p) => room.walls.map(w => {
  const t = Math.max(0, Math.min(w.length, (p[0] - w.a[0]) * w.u[0] + (p[1] - w.a[1]) * w.u[1]));
  return { w, t, d: len(sub(p, [w.a[0] + w.u[0] * t, w.a[1] + w.u[1] * t])) };
}).sort((x, y) => x.d - y.d)[0];

/** The wall and spot to assume for the display: an existing display, a display site item, or the longest wall. */
function displaySpot(survey, room, wallId) {
  const tv = room.objects.find(o => o.kind === 'television'), at = tv && nearestWall(room, tv.center);
  const pin = survey.pins.find(p => p.kind === 'display' && room.walls.some(w => w.id === p.wallId));
  if (at && (!wallId || wallId === at.w.id)) return { wall: at.w, along: at.t, why: 'where the existing display is' };
  if (pin && (!wallId || wallId === pin.wallId)) {
    const wall = room.walls.find(w => w.id === pin.wallId);
    return { wall, along: pin.along.override ?? pin.along.scanned ?? wall.length / 2, why: 'where the display site item is' };
  }
  const wall = room.walls.find(w => w.id === wallId) ?? [...room.walls].filter(w => !w.divider).sort((p, q) => q.length - p.length)[0] ?? room.walls[0];
  return { wall, along: wall.length / 2, why: wallId ? 'middle of the wall' : 'the longest wall, a guess' };
}

const RUN = {
  display(survey, room, v, fill, out) {
    const spot = displaySpot(survey, room, room.walls.some(w => w.id === v.wallId) ? v.wallId : null);
    fill('wallId', spot.wall.id, spot.why); fill('along', spot.along, spot.why);
    const w = spot.wall, c = [w.a[0] + w.u[0] * v.along, w.a[1] + w.u[1] * v.along];
    const seats = out.area.points.map(p => { const d = sub(p, c); return { p, side: d[0] * w.u[0] + d[1] * w.u[1], out: -(d[0] * w.out[0] + d[1] * w.out[1]) }; });
    const front = seats.filter(s => s.out > 0.01);
    if (!front.length) throw new RangeError('No part of the area is in front of this wall. Choose another display wall');
    const far = front.reduce((m, s) => (Math.hypot(s.side, s.out) > Math.hypot(m.side, m.out) ? s : m));
    fill('farthest', Math.hypot(far.side, far.out), out.area.drawn ? 'farthest point of the area drawn' : 'farthest corner of the room');
    const base = { farthestViewer: v.farthest, ratio: v.ratio, elementHeightPct: v.elementHeightPct, verticalPixels: v.verticalPixels, desktopIn: v.desktopIn, imageBottom: v.imageBottom, eyeHeight: v.eyeHeight };
    const size = sizeDisplay({ mode: v.method, panelIn: v.panelIn, ...base });
    const warnings = size.warnings.filter(t => v.panelIn == null || !/Larger than/.test(t));
    if (!size.bigEnough) warnings.push('The panel picked is smaller than this method asks for.');
    if (v.imageBottom + size.chosen.height > room.ceilingHeight) warnings.push('The image would run past the ceiling at this mounting height.');
    if (size.chosen.width > w.length) warnings.push('The image is wider than the wall.');
    return {
      ...size, warnings, wall: w, center: c, far: from(out, 'farthest') ? far.p : null,
      seats: out.area.drawn ? checkSeats({ seats, imageWidth: size.chosen.width, closest: size.closestViewer }) : null,
      others: Object.keys(METHODS).map(mode => { const r = sizeDisplay({ mode, ...base }); return { mode, name: METHODS[mode].name, diagonal: r.minimum.diagonal, classIn: r.classIn }; }),
    };
  },
  camera(survey, room, v, fill, out) {
    const d = runCalc(survey, room, 'display').result, given = room.walls.find(w => w.id === v.wallId), same = d && (!given || given === d.wall);
    const spot = same ? { wall: d.wall, along: (d.center[0] - d.wall.a[0]) * d.wall.u[0] + (d.center[1] - d.wall.a[1]) * d.wall.u[1], why: 'in line with the display' } : displaySpot(survey, room, given?.id);
    fill('wallId', spot.wall.id, spot.why); fill('along', spot.along, spot.why);
    const top = same ? runCalc(survey, room, 'display').values.imageBottom + d.chosen.height + 0.1 : 6 * 0.3048;
    fill('height', Math.min(top, room.ceilingHeight - 0.1), same ? 'just above the display size result' : 'a guess, 6 ft');
    const w = spot.wall, c = [w.a[0] + w.u[0] * v.along, w.a[1] + w.u[1] * v.along];
    const local = p => { const q = sub(p, c); return { p, side: q[0] * w.u[0] + q[1] * w.u[1], out: -(q[0] * w.out[0] + q[1] * w.out[1]) }; };
    const seats = out.area.points.map(local), mean = k => out.area.grid.reduce((s, p) => s + p[k], 0) / out.area.grid.length, mid = local([mean(0), mean(1)]);
    const pan = v.pan === 'auto' ? Math.atan2(mid.side, mid.out) * 180 / Math.PI : v.pan;
    const r = viewArea({ seats, height: v.height, headTop: v.headTop, low: v.low, hfov: v.hfov, pan, tilt: v.tilt, pixels: v.pixels });
    const warnings = [];
    if (v.hfov > 100) warnings.push('Very wide lenses distort. Check the edge seats against the maker\'s own coverage drawing.');
    if (v.height > room.ceilingHeight) warnings.push('The camera is above the ceiling.');
    return { ...r, pan, warnings, wall: w, center: c, drawn: out.area.drawn };
  },
  speakers(survey, room, v, fill, out) {
    fill('speakerHeight', room.ceilingHeight, 'the ceiling height');
    if (v.speakerHeight <= v.earHeight) throw new RangeError('The speakers must be above the listeners');
    return speakersInArea(out.area, v);
  },
  arrays(survey, room, v, fill, out) {
    fill('micHeight', room.ceilingHeight, 'the ceiling height');
    return arraysInArea(out.area, v);
  },
  table(survey, room, v, fill, out) {
    const t = room.objects.filter(o => o.kind === 'table').sort((p, q) => q.width * q.depth - p.width * p.depth)[0];
    if (t) { fill('tableLength', Math.max(t.width, t.depth), 'the largest table in the survey'); fill('tableWidth', Math.min(t.width, t.depth), 'the largest table in the survey'); }
    if (!v.tableLength || !v.tableWidth) throw new RangeError('The survey has no table. Tap Change inputs and enter its size');
    const r = tableMics(v);
    if (t && out.from.tableLength === 'survey' && out.from.tableWidth === 'survey') {
      const u = t.width >= t.depth ? t.axis : [-t.axis[1], t.axis[0]];
      r.spots = r.positions.map(p => { const d = p.x - v.tableLength / 2; return [t.center[0] + u[0] * d, t.center[1] + u[1] * d]; });
    }
    return r;
  },
};
const from = (out, key) => out.from[key] === 'survey';
