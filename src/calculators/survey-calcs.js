// Runs the calculators on a survey: fills in what the room knows, then what someone entered.
// No interface code. room is the result of resolveRoom.
import { inputsOf } from '../model/calc-inputs.js';
import { baseOf, siblings, itemName, contentOf } from '../model/kinds.js';
import { formatFtIn } from '../model/units.js';
import { mountOf, isFree, stand, angleOf } from '../model/mounts.js';
import { insideWalls, sub, len } from '../model/geometry.js';
import { inZone, loopEdges } from '../model/zones.js';
import { spotZone, audience } from '../model/people.js';
import { tileSpot, apart } from '../model/ceiling.js';
import { sizeDisplay, imageFromDiagonal, checkSeats, heightPerDistance, METHODS } from './display.js';
import { viewArea } from './camera.js';
import { zoomRange, zoomAngle, angleZoom, realPixels, checkShot, OUTPUT } from './shots.js';
import { tableMics } from './microphones.js';
import { projectorLight, ledPitch } from './screens.js';
import { sampleArea, speakersInArea, arraysInArea, speakersAt, arraysAt } from './area.js';

/**
 * -> { kind, values, from, area, result } or { ..., error } when an input is missing or cannot work.
 * from[key]: 'entered' | 'survey' | 'default'. why[key]: where a survey value came from, in words.
 */
export function runCalc(survey, room, kind) {
  // Several results lean on the same display or camera. Surveys and rooms are never changed in place, so each is worked out once.
  return once(survey, room, kind, () => calculate(survey, room, kind));
}
const done = new WeakMap();
function once(survey, room, key, work) {
  let had = done.get(room);
  if (had?.survey !== survey) done.set(room, had = { survey, calcs: {} });
  return had.calcs[key] ??= work();
}
function calculate(survey, room, kind) {
  const own = survey.calcs?.[kind] ?? {}, values = {}, from = {}, why = {}, out = { kind, name: siblings(survey, baseOf(kind)).length > 1 ? itemName(survey, kind) : null, values, from, why, area: null };
  if (baseOf(kind) === 'display') Object.assign(values, viewModel(survey));
  for (const i of inputsOf(kind)) {
    values[i.key] = own[i.key] ?? i.default ?? null;
    from[i.key] = own[i.key] != null ? 'entered' : i.auto ? 'survey' : 'default';
  }
  const fill = (key, value, text) => { if (values[key] == null && value != null) values[key] = value; if (from[key] === 'survey') why[key] = text; };
  try {
    if (!room.walls.length) throw new RangeError('Add walls to the room first');
    if (kind !== 'table') out.area = areaOf(room, values.whole, kind === 'arrays' || baseOf(kind) === 'prescam' ? 'talk' : 'listen');
    out.result = RUN[baseOf(kind)](survey, room, values, fill, out, kind);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    out.error = `${e.message}.`;
  }
  return out;
}

/** How displays are judged: the same method for all of them. */
export const viewModel = survey => Object.fromEntries(inputsOf('view').map(i => [i.key, survey.calcs?.view?.[i.key] ?? i.default]));

const middle = pts => [0, 1].map(k => (Math.min(...pts.map(p => p[k])) + Math.max(...pts.map(p => p[k]))) / 2);
const gapTo = (p, list) => Math.min(...list.map(q => len(sub(p, q))));
const farthestFrom = (pts, list) => (list.length ? Math.max(...pts.map(p => gapTo(p, list))) : null);
const shareWithin = (pts, list, r) => pts.filter(p => list.length && gapTo(p, list) <= r + 1e-6).length / pts.length;
const along = (a, b, n = 12) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);

/**
 * The part of the room one calculator counts. use: 'listen' (attendees and VIPs) or 'talk' (presenters too).
 * Without attendee areas the whole room counts as seating, less presenter and exclusion areas.
 * drawn: whether attendee areas were drawn. boxed: the outline is open, so the overall rectangle stands in for it.
 * points: all of it. flags: those of them that count when coverage is judged, see judged().
 * vips, presenters: [{ zone, points, flags }], sampled on their own.
 */
export function areaOf(room, whole = false, use = 'listen') {
  let had = areas.get(room);
  if (!had) areas.set(room, had = {});
  return had[`${whole} ${use}`] ??= findArea(room, whole, use);
}
const areas = new WeakMap();
/** How close to a wall a gap in coverage is let go, for one area. VIP areas start without. */
export const bufferOf = (room, zone) => zone.buffer ?? (zone.type === 'vip' ? 0 : room.buffer);
/**
 * The points that count when coverage is judged: all but those near a wall.
 * Everything that sets a size or a distance uses every point. An area that is nothing but such a strip keeps them all.
 */
function judged(room, points, zones, whole) {
  const walls = room.closed ? room.edges : room.walls, clear = (list, r) => p => !list.some(e => away(p, e).d < r - 1e-6);
  const tests = zones.map(z => { const r = bufferOf(room, z), ok = r ? clear(walls, r) : () => true, own = points.filter(p => inZone(p, z)); return { z, ok: own.some(ok) ? ok : () => true }; });
  const rest = whole && room.buffer ? clear(walls, room.buffer) : () => whole, kept = points.filter(p => rest(p) || tests.some(t => inZone(p, t.z) && t.ok(p)));
  return kept.length ? kept : points;
}
const away = (p, { a, b }) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1e-9))), at = [a[0] + t * dx, a[1] + t * dz];
  return { d: Math.hypot(p[0] - at[0], p[1] - at[1]), at };
};
function findArea(room, whole, use) {
  const b = room.bounds, boxed = !room.closed, areasOf = type => room.zones.filter(z => z.type === type);
  // A VIP or presenter placed on the plan counts like a small area, unless one was drawn around them.
  const zones = type => { const list = areasOf(type); return [...list, ...room.people.filter(p => p.type === type && ['vip', 'presenter'].includes(type) && !list.some(z => inZone(p.point, z))).map(spotZone)]; };
  const inRoom = p => (boxed ? p[0] >= b.minX && p[0] <= b.maxX && p[1] >= b.minZ && p[1] <= b.maxZ : insideWalls(p, room.edges));
  const out = zones('exclude'), seated = whole ? [] : zones('attendee'), drawn = seated.length > 0, vip = zones('vip'), presenter = zones('presenter');
  const counted = [...(drawn ? [...seated, ...vip] : []), ...(use === 'talk' ? presenter : [])], notSeats = p => !drawn && use !== 'talk' && presenter.some(z => inZone(p, z)) && !vip.some(z => inZone(p, z));
  const free = p => inRoom(p) && !out.some(z => inZone(p, z));
  const inside = drawn ? p => free(p) && counted.some(z => inZone(p, z)) : p => free(p) && !notSeats(p);
  const corners = [[b.minX, b.minZ], [b.maxX, b.minZ], [b.maxX, b.maxZ], [b.minX, b.maxZ]];
  const rim = (boxed ? loopEdges(corners) : room.edges).flatMap(e => along(e.a, e.b)), clear = p => !out.some(z => inZone(p, z));
  const sample = (list, within) => {
    const pts = list.flatMap(z => z.outline), cut = (k, lo, hi) => { const v = pts.map(p => p[k]); return [Math.max(lo, Math.min(...v)), Math.min(hi, Math.max(...v))]; };
    const [minX, maxX] = cut(0, b.minX, b.maxX), [minZ, maxZ] = cut(1, b.minZ, b.maxZ);
    if (maxX <= minX || maxZ <= minZ) throw new RangeError('The areas drawn are outside the room. Move or draw them again');
    return sampleArea({ minX, maxX, minZ, maxZ }, within, [...pts.filter(free), ...rim.filter(p => clear(p) && list.some(z => inZone(p, z)))]);
  };
  const area = drawn ? sample(counted, inside) : sampleArea(b, inside, rim.filter(p => clear(p) && !notSeats(p)));
  const each = list => list.flatMap(zone => { try { return [{ zone, ...((pts) => ({ points: pts, flags: judged(room, pts, [zone], false) }))(sample([zone], p => free(p) && inZone(p, zone)).points) }]; } catch (e) { if (e instanceof RangeError) return []; throw e; } });
  return Object.assign(area, { flags: judged(room, area.points, drawn ? counted : vip, !drawn), drawn, boxed, less: out.length > 0, vips: each(vip), presenters: each(presenter) });
}

export const nearestWall = (room, p) => room.walls.map(w => {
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

// Starting heights when nothing is entered. Assumptions, not from a standard.
const IMAGE_BOTTOM = 40 * 0.0254, LENS_BELOW = 42 * 0.0254;

/** A point out from a wall, kept in the room. */
function inside(room, w, along, out) {
  const at = t => [w.a[0] + w.u[0] * Math.max(0, Math.min(w.length, along)) - w.out[0] * t, w.a[1] + w.u[1] * Math.max(0, Math.min(w.length, along)) - w.out[1] * t];
  for (let t = out; room.closed && t > 0.3; t -= 0.3) if (insideWalls(at(t), room.edges)) return at(t);
  return at(out);
}
const wallOf = (room, id) => room.walls.find(w => w.id === id);
const NEAR = 6 * 0.0254; // a camera this far past the end of a display still belongs to it
/** Between displays side by side, image to image. */
export const gapOf = survey => survey.calcs?.view?.gap ?? 0;

/** A width good enough to line displays up by: the size picked, or what the whole audience would need. */
const roughWidth = (survey, room, kind) => once(survey, room, `width ${kind}`, () => {
  const own = { ...survey.calcs?.view, ...survey.calcs?.[kind] }, inches = own.tech && own.tech !== 'panel' ? own.diagonalIn : own.panelIn, first = siblings(survey, 'display')[0];
  if (inches) return imageFromDiagonal(inches * 0.0254, own.tech && own.tech !== 'panel' ? own.aspect ?? 16 / 9 : 16 / 9).width;
  if (kind !== first) return roughWidth(survey, room, first);
  const { wall, along } = firstSpot(survey, room), c = [wall.a[0] + wall.u[0] * along, wall.a[1] + wall.u[1] * along], v = { ...viewModel(survey), ...Object.fromEntries(inputsOf(kind).map(i => [i.key, own[i.key] ?? i.default ?? null])) };
  const far = v.farthest ?? Math.max(1, ...areaOf(room, v.whole).points.map(p => len(sub(p, c))));
  return sizeDisplay({ ...v, mode: v.method, farthestViewer: far, panelIn: null, imageBottom: 0 }).chosen.width;
});
const firstSpot = (survey, room) => { const own = survey.calcs?.display ?? {}, spot = displaySpot(survey, room, wallOf(room, own.wallId)?.id); return { ...spot, along: own.along ?? spot.along, free: own.along == null && !/^where/.test(spot.why) }; };
/** Displays nobody has placed yet stand side by side in the middle of the first one's wall, as many as fit. -> { kind: along } */
const displayRow = (survey, room) => once(survey, room, 'display row', () => {
  const { wall, along, free } = firstSpot(survey, room), GAP = gapOf(survey), row = siblings(survey, 'display').filter(k => !isFree(survey, k)).filter(k => k === 'display' || (survey.calcs?.[k]?.wallId == null && survey.calcs?.[k]?.along == null)).map(k => ({ k, w: siblings(survey, 'display').length > 1 ? roughWidth(survey, room, k) : 0 }));
  const total = () => row.reduce((n, x) => n + x.w + GAP, -GAP);
  if (!free) return {};
  while (row.length > 1 && total() > wall.length) row.pop();
  let at = along - total() / 2;
  return row.length < 2 ? {} : Object.fromEntries(row.map(({ k, w }) => { const mid = at + w / 2; at += w + GAP; return [k, mid]; }));
});
/** Where a display is, before its size is known: { wall, along, why }. A further one starts beside the others. */
const displayPlace = (survey, room, kind) => once(survey, room, `place ${kind}`, () => {
  if (isFree(survey, kind)) { // it starts out from the first display's wall and faces the same way, as a repeater or a cart would
    const { wall, along } = firstSpot(survey, room), mount = mountOf(survey, kind), n = siblings(survey, 'display').filter(k => isFree(survey, k)).indexOf(kind);
    const depth = Math.max(...room.walls.flatMap(w => [w.a, w.b]).map(p => -((p[0] - wall.a[0]) * wall.out[0] + (p[1] - wall.a[1]) * wall.out[1])));
    const set = room.placed[kind]?.[0], p = set ?? inside(room, wall, along + (n % 2 ? -1 : 1) * Math.ceil(n / 2) * 2, mount === 'ceiling' ? depth / 2 : Math.min(1.2, depth / 2));
    return { wall: stand(p, survey.calcs[kind].facing ?? angleOf(wall.out.map(x => -x)), mount), along: 0, why: set ? 'placed on the plan' : 'a starting place. Drag it on the plan' };
  }
  const own = survey.calcs?.[kind] ?? {}, given = wallOf(room, own.wallId), before = siblings(survey, 'display').slice(0, siblings(survey, 'display').indexOf(kind)).filter(k => !isFree(survey, k));
  const at = place => ({ ...place, along: own.along ?? place.along });
  const row = displayRow(survey, room), first = firstSpot(survey, room);
  if (kind in row) return { wall: first.wall, along: row[kind], why: 'side by side in the middle of the wall' };
  if (!before.length) return kind === 'display' ? first : at(given && given !== first.wall ? { wall: given, along: given.length / 2, why: 'middle of the wall' } : { wall: first.wall, along: first.wall.length / 2, why: 'middle of the wall' });
  const places = before.map(k => ({ ...displayPlace(survey, room, k), k })), wall = given ?? places[0].wall, here = places.filter(p => p.wall === wall);
  if (own.along != null) return at({ wall, why: 'the wall of the first display' });
  if (!here.length) return at({ wall, along: wall.length / 2, why: 'middle of the wall' });
  const GAP = gapOf(survey), w = roughWidth(survey, room, kind), room4 = here.map(p => (p.w = roughWidth(survey, room, p.k), p)), spots = room4.flatMap(p => [1, -1].map(e => p.along + e * (p.w + w) / 2 + e * GAP));
  const free = spots.filter(t => t >= w / 2 && t <= wall.length - w / 2 && room4.every(p => Math.abs(p.along - t) >= (p.w + w) / 2)).sort((a, b) => Math.abs(a - here[0].along) - Math.abs(b - here[0].along) || b - a);
  if (free.length || given) return at({ wall, along: free[0] ?? wall.length / 2, why: free.length ? 'beside the other display' : 'middle of the wall' });
  const rest = room.walls.filter(x => !places.some(p => p.wall === x)), other = (rest.length ? rest : room.walls).reduce((m, x) => (x.length > m.length ? x : m));
  return at({ wall: other, along: other.length / 2, why: 'the longest wall without a display' });
});
/** Where a camera goes to line up with a display, or with the middle of a row of them. */
const lineUp = (survey, room, lead) => (lead in displayRow(survey, room) ? { wall: firstSpot(survey, room).wall, along: firstSpot(survey, room).along, why: 'in the middle of the displays' } : { ...displayPlace(survey, room, lead), why: 'in line with the display' });
/** The first display on a wall. A camera there lines up with it. */
const displayOn = (survey, room, wall) => siblings(survey, 'display').find(k => displayPlace(survey, room, k).wall === wall);

/**
 * A display and a room camera in line with it share the wall. Above: the display sets the lens height.
 * Below: the lens sets the bottom of the image, unless only the image height was entered.
 * -> { link: 'above' | 'below' | null, cam, bottom, lens (below only), why }
 */
function sharedWall(survey, room, wall, along, width, kind) {
  const typed = survey.calcs?.[kind]?.imageBottom ?? null, inputs = k => survey.calcs?.[k] ?? {};
  const linked = siblings(survey, 'camera').find(k => {
    if (!['above', 'below'].includes(mountOf(survey, k))) return false;
    const c = inputs(k), w = wallOf(room, c.wallId) ?? (k === 'camera' ? displayPlace(survey, room, 'display').wall : null), lead = w === wall && displayOn(survey, room, wall);
    return lead && Math.abs((c.along ?? lineUp(survey, room, lead).along) - along) <= width / 2 + NEAR;
  });
  const cam = linked ? inputs(linked) : {}, gap = cam.gap ?? 4 * 0.0254, link = !linked ? null : cam.mount === 'below' ? 'below' : 'above';
  if (link !== 'below') return { link, cam: linked, gap, bottom: typed ?? IMAGE_BOTTOM, why: 'a usual starting height' };
  const lens = cam.height ?? (typed != null ? Math.max(0.3, typed - gap) : LENS_BELOW);
  return { link, cam: linked, gap, lens, bottom: Math.max(typed ?? 0, lens + gap), why: 'just above the camera' };
}

/** For an automatic layout: puts a ceiling item in the middle of a tile, outside exclusion areas and clear of what is in the ceiling already. */
function onTiles(room, others) {
  if (!room.ceiling) return null;
  const out = room.zones.filter(z => z.type === 'exclude');
  return (p, used) => tileSpot(room, p, q => !out.some(z => inZone(q, z)) && apart(room, q, others) && apart(room, q, used));
}
/** Speakers and ceiling microphones make room for each other only when both are on the plan. */
const together = survey => { const on = survey.calcs?.shown ?? []; return !on.length || (on.includes('speakers') && on.includes('arrays')); };

/** Where a camera stands when it is not on a wall. It starts out from the wall it would have had and faces `toward`. */
function standing(survey, room, kind, wall, along, toward) {
  const mount = mountOf(survey, kind), set = room.placed[kind]?.[0], tables = room.objects.filter(o => o.kind === 'table').sort((p, q) => q.width * q.depth - p.width * p.depth);
  const p = set ?? (mount === 'table' && tables[0] ? tables[0].center : inside(room, wall, along, 1.2)), d = sub(toward, p);
  const angle = survey.calcs?.[kind]?.facing ?? angleOf(len(d) > 0.6 ? d : wall.out.map(x => -x));
  return { wall: stand(p, angle, mount), angle, why: set ? 'placed on the plan' : 'a starting place. Drag it on the plan' };
}
/** Lens heights to start from. Assumptions: 8 inches below the ceiling, a foot above a table top, 5 feet on a tripod. */
const standHeight = (room, mount) => ({ ceiling: Math.max(0.3, room.ceilingHeight - 0.2), table: 1.05, cart: 1.524 })[mount];

const BACK_LENS = 7 * 0.3048; // clear of heads on the wall behind them. An assumption
/** A camera of its own for the VIP or presenter areas. It starts beside the room camera, or facing the presenter. */
function aimedCamera(kind) {
  return (survey, room, v, fill, out, id) => {
    const vip = kind === 'vipcam', every = vip ? out.area.vips : out.area.presenters, team = siblings(survey, kind), turn0 = team.indexOf(id);
    // Several cameras share several areas out in order, until someone picks. With one area they all aim at it.
    const person = room.people.find(p => p.id === v.aim), mine = person && !every.some(z => z.zone.id === v.aim) ? [{ zone: spotZone(person), points: [person.point], flags: [person.point] }] : every.filter(z => z.zone.id === v.aim), shared = team.length > 1 && every.length > 1 && v.aim !== 'all' ? every.filter((_, i) => (every.length >= team.length ? i % team.length === turn0 : i === turn0 % every.length)) : every;
    const targets = mine.length ? mine : shared;
    out.area = null; // its own areas, not the seating
    if (!targets.length) throw new RangeError(`Place a ${vip ? 'VIP' : 'presenter'} or draw a ${vip ? 'VIP' : 'presenter'} area for this camera to aim at`);
    const pts = targets.flatMap(z => z.points), rim = targets.flatMap(z => z.zone.outline), mid = middle(pts), given = room.walls.find(w => w.id === v.wallId);
    const main = runCalc(survey, room, 'camera'), m = main.result?.wall.mount ? null : main.result, free = isFree(survey, id);
    let wall = given ?? m?.wall, at = wall && wall.length / 2, why = 'middle of the wall';
    // 2 ft from start, then on the other side, then 4 ft, for as many as there are.
    const beside = (start, len, n) => { const list = Array.from({ length: 24 }, (_, i) => start + (i % 2 ? -1 : 1) * 0.61 * (1 + (i >> 1))).filter(t => t >= 0 && t <= len); return list[n] ?? Math.max(0, Math.min(len, start)); };
    if (vip && m && wall === m.wall) { at = beside(main.values.along, wall.length, turn0); why = 'beside the room camera'; } else if (turn0 && given) at = beside(at, wall.length, turn0 - 1);
    if (!vip && !given) {
      const front = runCalc(survey, room, 'display').result?.wall ?? m?.wall ?? room.walls[0], d = front.out.map(x => -x), ahead = [];
      for (const w of room.walls) if (w !== front) { // the wall straight across from the presenter
        const den = d[0] * w.u[1] - d[1] * w.u[0], q = sub(w.a, mid);
        if (Math.abs(den) < 0.2) continue;
        const t = (q[0] * w.u[1] - q[1] * w.u[0]) / den, x = (q[0] * d[1] - q[1] * d[0]) / den;
        if (t > 0.3 && x >= 0 && x <= w.length) ahead.push({ w, t, x });
      }
      const hit = ahead.sort((p, q) => p.t - q.t)[0];
      wall = hit?.w ?? [...room.walls].sort((p, q) => gapTo(mid, [q.a, q.b]) - gapTo(mid, [p.a, p.b]))[0]; at = hit?.x ?? wall.length / 2; why = hit ? 'facing the presenter area' : 'a wall away from the presenter';
      const crowd = team.slice(0, turn0).map(k => runCalc(survey, room, k)).filter(x => x.result?.wall === wall && Math.abs(x.values.along - at) < 0.5);
      if (crowd.length) at = beside(at, wall.length, crowd.length - 1);
    }
    wall ??= room.walls.find(w => w.id === displaySpot(survey, room).wall.id); at ??= wall.length / 2;
    if (free) { const s = standing(survey, room, id, wall, at, mid); wall = s.wall; at = 0; v.along = 0; why = s.why; fill('facing', s.angle, 'toward the area'); }
    fill('wallId', wall.id, why); fill('along', at, why);
    const level = vip && m && wall === m.wall;
    fill('height', free ? standHeight(room, v.mount) : level ? main.values.height : Math.min(BACK_LENS, room.ceilingHeight - 0.05), level ? 'level with the room camera' : 'a starting height');
    const c = [wall.a[0] + wall.u[0] * v.along, wall.a[1] + wall.u[1] * v.along], local = p => { const q = sub(p, c); return { p, side: q[0] * wall.u[0] + q[1] * wall.u[1], out: -(q[0] * wall.out[0] + q[1] * wall.out[1]) }; };
    const turn = q => Math.atan2(q.side, q.out) * 180 / Math.PI, turns = rim.map(p => turn(local(p))), wide = Math.max(...turns) - Math.min(...turns) > 170; // the area reaches beside or behind the lens
    const pan = free && out.from.facing === 'entered' ? 0 : v.pan !== 'auto' && !free ? v.pan : wide ? turn(local(mid)) : (Math.max(...turns) + Math.min(...turns)) / 2;
    const see = (seats, hfov, tilt = v.tilt) => viewArea({ seats, height: v.height, headTop: v.headTop, low: v.low, hfov, pan, tilt, pixels: OUTPUT });
    const range = zoomRange(v), narrow = zoomAngle(range, range.most), hold = h => Math.max(narrow, Math.min(v.wide, h)), edge = rim.map(local);
    let lo = 0, hi = 165; // the narrowest view that holds the area, and a tenth more
    while (hi - lo > 1) { const h = (lo + hi) / 2; if (see(edge, h).seen >= 0.999) hi = h; else lo = h; }
    const fit = Math.ceil(hi * 1.1);
    fill('hfov', hold(fit), 'to fit the area');
    const hfov = hold(v.hfov), zoom = Math.max(1, angleZoom(range, hfov)), r = judge(see(pts.map(local), hfov), tilt => see(targets.flatMap(z => z.flags).map(local), hfov, tilt)), warnings = [];
    const ends = [...pts, ...rim], away = ends.map(p => len(sub(p, c))), near = Math.min(...away), far = Math.max(...away);
    const shots = (vip ? ['medium'] : ['full', 'medium']).map(k => checkShot(range, k, v.headTop, { near, far, lens: v.height }));
    for (const x of shots) {
      const name = x.shot === 'full' ? 'full shot' : 'medium close-up';
      if (!x.fits) warnings.push(`${x.shot === 'full' ? 'Fails: t' : 'T'}he nearest spot is too close for a ${name}. Keep people ${formatFtIn(x.closest)} from the lens, or use a wider lens.`);
      if (x.how === 'soft') warnings.push(`${vip || x.shot === 'full' ? 'Fails: a' : 'A'} ${name} at the far side needs ${x.zoom.toFixed(1)}x zoom. This camera reaches it up to ${formatFtIn(x.reach)} away${range.digital > 1 ? ', counting digital zoom' : ''}.`);
    }
    if (v.height > room.ceilingHeight) warnings.push('The camera is above the ceiling.');
    return { ...r, density: r.density && r.density * Math.min(1, realPixels(range, zoom) / OUTPUT), hfov, zoom, range, shots, near, far, nearAt: ends[away.indexOf(near)], farAt: ends[away.indexOf(far)], faces: vip ? null : audience(room), holds: fit <= v.wide, pan, warnings, wall, center: c, zones: targets.map(z => z.zone) };
  };
}

/** Aim and distances from everyone, what is in view from the points that count. */
const judge = (all, of) => { const { seen, across, upDown, missed } = of(all.tilt); return { ...all, seen, across, upDown, missed }; };
/** How far a viewer is, with anyone past 60 degrees to the side put last. */
const cost = (side, out) => (out < 0.01 ? Infinity : Math.hypot(side, out) + (Math.abs(side) > out * Math.tan(Math.PI / 3) ? 1e3 : 0));

const RUN = {
  vipcam: aimedCamera('vipcam'), prescam: aimedCamera('prescam'),
  display(survey, room, v, fill, out, kind) {
    const spot = displayPlace(survey, room, kind), content = contentOf(survey, kind), spotFar = `far${kind.slice(7)}`;
    fill('wallId', spot.wall.id, spot.why); fill('along', spot.along, spot.why); if (spot.wall.mount) { v.along = 0; fill('facing', angleOf(spot.wall.out.map(x => -x)), 'away from the display wall'); }
    const w = spot.wall, c = [w.a[0] + w.u[0] * v.along, w.a[1] + w.u[1] * v.along];
    const local = p => { const d = sub(p, c); return { p, side: d[0] * w.u[0] + d[1] * w.u[1], out: -(d[0] * w.out[0] + d[1] * w.out[1]) }; }, all = out.area.points.map(local);
    // Mirrored displays split the viewers: each one counts for the nearest display it can see from a fair angle.
    const mirrors = siblings(survey, 'display').filter(k => k !== kind && contentOf(survey, k) === content).map(k => displayPlace(survey, room, k)).map(({ wall: q, along: t }) => p => { const d = sub(p, [q.a[0] + q.u[0] * t, q.a[1] + q.u[1] * t]); return cost(d[0] * q.u[0] + d[1] * q.u[1], -(d[0] * q.out[0] + d[1] * q.out[1])); });
    const nearer = mirrors.length ? all.filter(s => s.out > 0.01 && mirrors.every(f => f(s.p) >= cost(s.side, s.out) - 1e-6)) : all, seats = nearer.length ? nearer : all;
    const front = seats.filter(s => s.out > 0.01);
    if (!front.length) throw new RangeError(spot.wall.mount ? 'No part of the area is in front of this display. Move or turn it' : 'No part of the area is in front of this wall. Choose another display wall');
    const spotted = room.placed[spotFar]?.[0] && local(room.placed[spotFar][0]);
    const far = spotted ?? front.reduce((m, s) => (Math.hypot(s.side, s.out) > Math.hypot(m.side, m.out) ? s : m));
    fill('farthest', Math.hypot(far.side, far.out), spotted ? 'set on the plan' : nearer.length && nearer.length < all.length ? 'of those nearest to this display' : out.area.drawn ? 'farthest point of the area drawn' : 'farthest spot in the room');
    const depth = Math.max(...room.walls.flatMap(x => [x.a, x.b]).map(p => local(p).out));
    fill('roomDepth', depth > 0.01 ? depth : v.farthest, 'the deepest point of the room, square to the display wall');
    const panel = v.tech === 'panel', aspect = panel ? 16 / 9 : v.aspect;
    const base = { ratio: v.ratio, elementHeightPct: v.elementHeightPct, verticalPixels: v.verticalPixels, desktopIn: v.desktopIn, imageBottom: 0, eyeHeight: v.eyeHeight, aspect };
    const sized = (mode, more) => sizeDisplay({ mode, farthestViewer: mode === 'legrand' ? v.roomDepth : v.farthest, ...base, ...more });
    if (!panel) fill('diagonalIn', Math.ceil(sized(v.method).minimum.diagonal / 0.0254 - 0.01), 'the smallest that works');
    const use = { panelIn: panel ? v.panelIn : v.diagonalIn }, rough = sized(v.method, use).chosen, shared = sharedWall(survey, room, w, v.along, rough.width, kind);
    // Hung from the ceiling it starts at 7 feet, clear of heads, or as high as the ceiling lets it. An assumption.
    if (w.mount === 'ceiling' && shared.link !== 'below' && v.imageBottom == null) Object.assign(shared, { bottom: Math.max(0.3, Math.min(7 * 0.3048, room.ceilingHeight - rough.height - 0.1)), why: 'a starting height under the ceiling' });
    const typed = v.imageBottom, bottom = shared.bottom;
    fill('imageBottom', bottom, shared.why);
    const size = sized(v.method, { ...use, imageBottom: bottom });
    const warnings = size.warnings.filter(t => (panel && v.panelIn == null) || !/Larger than/.test(t));
    if (!size.bigEnough) warnings.push('The size picked is smaller than this method asks for.');
    if (bottom + size.chosen.height > room.ceilingHeight) warnings.push('The image would run past the ceiling at this mounting height.');
    if (typed != null && bottom > typed + 0.003) warnings.push(`The image is raised to ${formatFtIn(bottom)} so the camera fits below it.`);
    for (const k of siblings(survey, 'display').filter(k => k !== kind)) { // the later one is the one to move
      const q = displayPlace(survey, room, k), theirs = siblings(survey, 'display').indexOf(k) < siblings(survey, 'display').indexOf(kind) && q.wall === w ? runCalc(survey, room, k).result?.chosen.width ?? roughWidth(survey, room, k) : 0;
      if (theirs && Math.abs(q.along - v.along) < (theirs + size.chosen.width) / 2 - 0.005) warnings.push(`It overlaps ${itemName(survey, k)}.`);
    }
    if (!w.mount && size.chosen.width > w.length) warnings.push('The image is wider than the wall.');
    const flags = new Set(out.area.flags), counted = seats.filter(s => flags.has(s.p)), judgedSeats = counted.length ? counted : seats;
    const seen = out.area.drawn ? checkSeats({ seats: judgedSeats, imageWidth: size.chosen.width, closest: size.closestViewer }) : null;
    let light = null, led = null;
    if (v.tech === 'projector') {
      light = projectorLight({ ...size.chosen, ambientFc: v.ambientFc, contrast: v.contrast, gain: v.gain, derate: v.derate, lumens: v.lumens });
      light.throw = v.throwRatio ? v.throwRatio * size.chosen.width : null;
      if (!light.enough) warnings.push('The projector to check is not bright enough.');
      if (light.throw > depth) warnings.push('The throw distance is longer than the room.');
    }
    if (v.tech === 'dvled') {
      fill('nearest', Math.max(0.3, seen ? Math.min(...front.map(q => q.out)) : size.closestViewer), seen ? 'nearest point of the area drawn' : 'the closest seat allowed. Draw an attendee area for the real one');
      led = ledPitch({ ...size.chosen, nearest: v.nearest, rule: v.pitchRule, columns: v.columns });
      if (led.pitch == null) warnings.push(`This needs a pitch finer than 0.6 mm. ${led.limit === 'pixels' ? 'Use a larger image or a lower resolution.' : 'Move the nearest viewers back.'}`);
    }
    return {
      ...size, content, viewers: out.area.flags, imageBottom: bottom, top: bottom + size.chosen.height, shared, tech: v.tech, warnings, light, led, wall: w, center: c, far: out.from.farthest === 'survey' ? far.p : null, seats: seen,
      others: Object.keys(METHODS).map(mode => { const r = sized(mode); return { mode, name: METHODS[mode].name, diagonal: r.minimum.diagonal, classIn: r.classIn }; }),
      // How far the image in use reaches by every method. depth: measured square to the wall, not from the center.
      reaches: [...[4, 6, 8].map(ratio => ({ key: `ratio${ratio}`, label: `${ratio}x`, reach: size.chosen.height * ratio })),
        ...['bdm', 'adm', 'desktop', 'legrand'].map(mode => ({ key: mode, label: { bdm: `Text ${v.elementHeightPct}%`, adm: v.verticalPixels === 2160 ? '4K pixels' : '1080p pixels', desktop: `${v.desktopIn}" desktop`, legrand: 'Legrand' }[mode], reach: size.chosen.height / heightPerDistance({ mode, ...base }), depth: mode === 'legrand' }))],
    };
  },
  camera(survey, room, v, fill, out, kind) {
    const free = isFree(survey, kind), given = free ? null : wallOf(room, v.wallId), team = siblings(survey, 'camera'), n = team.indexOf(kind), solo = v.mount === 'wall';
    let lead = given ? displayOn(survey, room, given) : n || (solo && isFree(survey, 'display')) ? null : 'display', spot;
    if (lead) spot = lineUp(survey, room, lead);
    else if (given) spot = displaySpot(survey, room, given.id);
    else { // a further camera starts on a wall that has none
      const used = team.slice(0, n).map(k => runCalc(survey, room, k).result?.wall), free = room.walls.filter(w => !used.includes(w) && !w.divider), wall = (free.length ? free : room.walls).reduce((m, w) => (w.length > m.length ? w : m));
      lead = displayOn(survey, room, wall); spot = lead ? lineUp(survey, room, lead) : { wall, along: wall.length / 2, why: 'the longest wall without a room camera' };
    }
    if (free) {
      const g = out.area.grid, mid = [0, 1].map(k => g.reduce((s, p) => s + p[k], 0) / g.length), from = spot.wall.mount ? displaySpot(survey, room) : spot, s = standing(survey, room, kind, from.wall, from.along, mid);
      spot = { wall: s.wall, along: 0, why: s.why }; v.along = 0; fill('facing', s.angle, 'toward the middle of the area');
    }
    if (free || solo) lead = null;
    fill('wallId', spot.wall.id, spot.why); fill('along', spot.along, spot.why);
    const holds = siblings(survey, 'display').find(k => runCalc(survey, room, k).result?.shared.cam === kind), own = (holds ?? lead) && runCalc(survey, room, holds ?? lead), d = own?.result, link = holds ? d.shared.link : null;
    const low = v.mount === 'below';
    if (free) fill('height', standHeight(room, v.mount), 'a starting height');
    else if (low) fill('height', holds ? d.shared.lens : LENS_BELOW, link && own.from.imageBottom === 'entered' ? 'just below the display' : 'a usual starting height');
    else fill('height', Math.max(0.3, Math.min(d ? d.top + v.gap : 6 * 0.3048, room.ceilingHeight - 0.05)), d ? 'just above the display' : 'a guess, 6 ft');
    const w = spot.wall, c = [w.a[0] + w.u[0] * v.along, w.a[1] + w.u[1] * v.along];
    const local = p => { const q = sub(p, c); return { p, side: q[0] * w.u[0] + q[1] * w.u[1], out: -(q[0] * w.out[0] + q[1] * w.out[1]) }; };
    const seats = out.area.points.map(local), counts = out.area.flags.map(local), mean = k => out.area.grid.reduce((s, p) => s + p[k], 0) / out.area.grid.length, mid = local([mean(0), mean(1)]);
    const pan = free ? 0 : v.pan === 'auto' ? Math.atan2(mid.side, mid.out) * 180 / Math.PI : v.pan;
    const see = (list, tilt) => viewArea({ seats: list, height: v.height, headTop: v.headTop, low: v.low, hfov: v.hfov, pan, tilt, pixels: v.pixels }), r = judge(see(seats, v.tilt), t => see(counts, t));
    const warnings = [];
    if (v.hfov > 100) warnings.push('Very wide lenses distort. Check the edge seats against the maker\'s own coverage drawing.');
    if (v.height > room.ceilingHeight) warnings.push('The camera is above the ceiling.');
    if (link === 'above' && v.height < d.top + 0.02) warnings.push(`The camera is in front of the image, which reaches ${formatFtIn(d.top)}. Lower the display, use a smaller one, or put the camera below it.`);
    if (link === 'below' && d.top > room.ceilingHeight) warnings.push('At this lens height the display above it runs past the ceiling.');
    const vips = out.area.vips.map(z => {
      const one = judge(see(z.points.map(local), r.tilt), t => see(z.flags.map(local), t));
      return { zone: z.zone, seen: one.seen, density: one.density };
    });
    const lost = new Set(r.missed), kept = lost.size < counts.length ? counts.filter(s => !lost.has(s)) : counts, dist = kept.map(s => Math.hypot(s.side, s.out)), near = Math.min(...dist), far = Math.max(...dist); // of the seats in view
    return { ...r, near, far, nearAt: kept[dist.indexOf(near)].p, farAt: kept[dist.indexOf(far)].p, people: counts.length, hfov: v.hfov, pan, vips, warnings, link, holds, display: link && { bottom: d.imageBottom, top: d.top }, wall: w, center: c, drawn: out.area.drawn };
  },
  speakers(survey, room, v, fill, out) {
    fill('speakerHeight', room.ceilingHeight, 'the ceiling height');
    if (v.speakerHeight <= v.earHeight) throw new RangeError('The speakers must be above the listeners');
    const mics = room.ceiling && !room.placed.speakers && together(survey) ? runCalc(survey, room, 'arrays').result?.positions ?? [] : [];
    const r = room.placed.speakers ? { ...speakersAt(out.area, room.placed.speakers, v), placed: true } : speakersInArea(out.area, { ...v, align: onTiles(room, mics), focus: out.area.vips.map(z => middle(z.points)) });
    return { ...r, tiled: !r.placed && !!room.ceiling, vips: out.area.vips.map(z => ({ zone: z.zone, covered: shareWithin(z.flags, r.positions, r.diameter / 2), nearest: farthestFrom([middle(z.points)], r.positions) })) };
  },
  arrays(survey, room, v, fill, out) {
    fill('micHeight', room.ceilingHeight, 'the ceiling height');
    const r = room.placed.arrays ? { ...arraysAt(out.area, room.placed.arrays, v), placed: true } : arraysInArea(out.area, { ...v, align: onTiles(room, together(survey) ? room.placed.speakers ?? [] : []) });
    const each = list => list.map(z => { const flat = farthestFrom(z.points, r.positions); const near = farthestFrom(z.flags, r.positions); return { zone: z.zone, farthest: flat == null ? null : Math.hypot(flat, r.drop), judged: near == null ? null : Math.hypot(near, r.drop) }; });
    const vips = each(out.area.vips), warnings = [...r.warnings];
    if (vips.some(z => !(z.judged <= v.vipDistance + 0.005))) warnings.push(`A VIP seat is more than ${formatFtIn(v.vipDistance)} from a ceiling microphone. Move one closer or add one.`);
    return { ...r, tiled: !r.placed && !!room.ceiling, warnings, vips, presenters: each(out.area.presenters) };
  },
  table(survey, room, v) {
    const placed = room.placed.table, warnings = new Set();
    // Anything under about 22 inches is a coffee or side table.
    let tables = room.objects.filter(o => o.kind === 'table' && o.height > 0.55 && !room.zones.some(z => z.type === 'exclude' && inZone(o.center, z))).map(o => ({ o, tableLength: Math.max(o.width, o.depth), tableWidth: Math.min(o.width, o.depth) })).sort((p, q) => q.tableLength * q.tableWidth - p.tableLength * p.tableWidth);
    if (v.which === 'largest') tables = tables.slice(0, 1);
    if (v.which === 'own') {
      if (!v.tableLength || !v.tableWidth) throw new RangeError('Enter the table length and width');
      tables = [{ o: null, tableLength: v.tableLength, tableWidth: v.tableWidth }];
    }
    if (placed) return { placed: true, count: placed.length, spots: placed, tables: [], warnings: [] };
    if (!tables.length) throw new RangeError('The survey has no table. Tap Change inputs to enter a size, or place microphones on the plan');
    const done = tables.map(t => {
      try {
        const r = tableMics({ ...v, tableLength: t.tableLength, tableWidth: t.tableWidth });
        r.warnings.forEach(x => warnings.add(x));
        if (!t.o) return { ...t, ...r, spots: [] };
        const { o } = t, u = o.width >= o.depth ? o.axis : [-o.axis[1], o.axis[0]];
        return { ...t, ...r, spots: r.positions.map(p => { const d = p.x - t.tableLength / 2; return [o.center[0] + u[0] * d, o.center[1] + u[1] * d]; }) };
      } catch (e) {
        if (!(e instanceof RangeError) || tables.length === 1) throw e;
        warnings.add(`A ${formatFtIn(t.tableLength)} x ${formatFtIn(t.tableWidth)} table is too wide for one row of microphones, so it has none here.`);
        return { ...t, count: 0, spots: [] };
      }
    });
    return { count: done.reduce((n, t) => n + t.count, 0), tables: done, spots: v.which === 'own' ? null : done.flatMap(t => t.spots), warnings: [...warnings] };
  },
};

/** The calculators in use, with every display and camera there is. */
export const kindsOf = survey => ['display', 'speakers', 'arrays', 'table', 'camera', 'vipcam', 'prescam'].flatMap(k => (k in MANY ? siblings(survey, k) : [k]));
const MANY = { display: 1, camera: 1, vipcam: 1, prescam: 1 };
/** Those on one plan: { display, speakers, arrays, table, camera, ... }. */
export const runAll = (survey, room, kinds = kindsOf(survey)) => Object.fromEntries(kinds.map(kind => [kind, runCalc(survey, room, kind)]));

/**
 * Puts displays in a row without overlap, the gap someone set apart, around where they are now. Those on walls go to the first one's wall.
 * -> { places: { kind: along or [x, z] }, wall } or { error }
 */
export function sideBySide(survey, room, kinds) {
  const list = kinds.map(k => ({ k, r: runCalc(survey, room, k).result })).filter(x => x.r);
  if (list.length < 2) return { error: 'Pick two or more displays.' };
  const GAP = gapOf(survey), { wall, center } = list[0].r, on = r => (r.center[0] - center[0]) * wall.u[0] + (r.center[1] - center[1]) * wall.u[1], same = r => (wall.mount ? true : r.wall === wall);
  if (list.some(x => !!x.r.wall.mount !== !!wall.mount)) return { error: 'Displays on a wall and displays standing free cannot share a row.' };
  // Left to right as they are now. Ones from other walls go to the end.
  list.sort((p, q) => (same(p.r) ? on(p.r) : 1e6) - (same(q.r) ? on(q.r) : 1e6));
  const widths = list.map(x => x.r.chosen.width), total = widths.reduce((a, b) => a + b, 0) + GAP * (list.length - 1), here = list.filter(x => same(x.r)).map(x => on(x.r));
  if (!wall.mount && total > wall.length + 0.005) return { error: `Together they are ${formatFtIn(total)} wide and wall ${wall.label} is ${formatFtIn(wall.length)}. Pick smaller sizes first.` };
  const base = wall.mount ? 0 : (center[0] - wall.a[0]) * wall.u[0] + (center[1] - wall.a[1]) * wall.u[1], mid = base + (Math.min(...here) + Math.max(...here)) / 2;
  let at = wall.mount ? mid - total / 2 : Math.max(0, Math.min(wall.length - total, mid - total / 2));
  const places = Object.fromEntries(list.map(({ k }, i) => { const t = at + widths[i] / 2; at += widths[i] + GAP; return [k, wall.mount ? [center[0] + wall.u[0] * t, center[1] + wall.u[1] * t] : t]; }));
  return { places, wall };
}
