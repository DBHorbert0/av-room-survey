// Runs the calculators on a survey: fills in what the room knows, then what someone entered.
// No interface code. room is the result of resolveRoom.
import { CALC_INPUTS, EXTRA_CAMERAS } from '../model/calc-inputs.js';
import { formatFtIn } from '../model/units.js';
import { insideWalls, sub, len } from '../model/geometry.js';
import { inZone, loopEdges } from '../model/zones.js';
import { tileSpot, apart } from '../model/ceiling.js';
import { sizeDisplay, checkSeats, heightPerDistance, METHODS } from './display.js';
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
  let had = done.get(room);
  if (had?.survey !== survey) done.set(room, had = { survey, calcs: {} });
  return had.calcs[kind] ??= calculate(survey, room, kind);
}
const done = new WeakMap();
function calculate(survey, room, kind) {
  const own = survey.calcs?.[kind] ?? {}, values = {}, from = {}, why = {}, out = { kind, values, from, why, area: null };
  for (const i of CALC_INPUTS[kind]) {
    values[i.key] = own[i.key] ?? i.default ?? null;
    from[i.key] = own[i.key] != null ? 'entered' : i.auto ? 'survey' : 'default';
  }
  const fill = (key, value, text) => { if (values[key] == null && value != null) values[key] = value; if (from[key] === 'survey') why[key] = text; };
  try {
    if (!room.walls.length) throw new RangeError('Add walls to the room first');
    if (kind !== 'table') out.area = areaOf(room, values.whole, kind === 'arrays' || kind === 'prescam' ? 'talk' : 'listen');
    out.result = RUN[kind](survey, room, values, fill, out);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    out.error = `${e.message}.`;
  }
  return out;
}

const middle = pts => [0, 1].map(k => (Math.min(...pts.map(p => p[k])) + Math.max(...pts.map(p => p[k]))) / 2);
const gapTo = (p, list) => Math.min(...list.map(q => len(sub(p, q))));
const farthestFrom = (pts, list) => (list.length ? Math.max(...pts.map(p => gapTo(p, list))) : null);
const shareWithin = (pts, list, r) => pts.filter(p => list.length && gapTo(p, list) <= r + 1e-6).length / pts.length;
const along = (a, b, n = 12) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]);

/**
 * The part of the room one calculator counts. use: 'listen' (attendees and VIPs) or 'talk' (presenters too).
 * Without attendee areas the whole room counts as seating, less presenter and exclusion areas.
 * drawn: whether attendee areas were drawn. boxed: the outline is open, so the overall rectangle stands in for it.
 * vips, presenters: [{ zone, points }], sampled on their own.
 */
export function areaOf(room, whole = false, use = 'listen') {
  const b = room.bounds, boxed = !room.closed, zones = type => room.zones.filter(z => z.type === type);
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
  const each = list => list.flatMap(zone => { try { return [{ zone, points: sample([zone], p => free(p) && inZone(p, zone)).points }]; } catch (e) { if (e instanceof RangeError) return []; throw e; } });
  return Object.assign(area, { drawn, boxed, less: out.length > 0, vips: each(vip), presenters: each(presenter) });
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

/**
 * The display and a camera in line with it share the wall. Above: the display sets the lens height.
 * Below: the lens sets the bottom of the image, unless only the image height was entered.
 * -> { link: 'above' | 'below' | null, bottom, lens (below only), why }
 */
function sharedWall(survey, room, wall, along, width) {
  const cam = survey.calcs?.camera ?? {}, typed = survey.calcs?.display?.imageBottom ?? null, gap = cam.gap ?? 4 * 0.0254;
  const other = room.walls.some(w => w.id === cam.wallId) && cam.wallId !== wall.id;
  const link = other || Math.abs((cam.along ?? along) - along) > width / 2 + 0.05 ? null : cam.mount === 'below' ? 'below' : 'above';
  if (link !== 'below') return { link, gap, bottom: typed ?? IMAGE_BOTTOM, why: 'a usual starting height' };
  const lens = cam.height ?? (typed != null ? Math.max(0.3, typed - gap) : LENS_BELOW);
  return { link, gap, lens, bottom: Math.max(typed ?? 0, lens + gap), why: 'just above the camera' };
}

/** For an automatic layout: puts a ceiling item in the middle of a tile, outside exclusion areas and clear of what is in the ceiling already. */
function onTiles(room, others) {
  if (!room.ceiling) return null;
  const out = room.zones.filter(z => z.type === 'exclude');
  return (p, used) => tileSpot(room, p, q => !out.some(z => inZone(q, z)) && apart(room, q, others) && apart(room, q, used));
}
/** Speakers and ceiling microphones make room for each other only when both are on the plan. */
const together = survey => { const on = survey.calcs?.shown ?? []; return !on.length || (on.includes('speakers') && on.includes('arrays')); };

const BACK_LENS = 7 * 0.3048; // clear of heads on the wall behind them. An assumption
/** A camera of its own for the VIP or presenter areas. It starts beside the room camera, or facing the presenter. */
function aimedCamera(kind) {
  return (survey, room, v, fill, out) => {
    const vip = kind === 'vipcam', targets = vip ? out.area.vips : out.area.presenters;
    out.area = null; // its own areas, not the seating
    if (!targets.length) throw new RangeError(`Draw a ${vip ? 'VIP' : 'presenter'} area for this camera to aim at`);
    const pts = targets.flatMap(z => z.points), rim = targets.flatMap(z => z.zone.outline), mid = middle(pts), given = room.walls.find(w => w.id === v.wallId);
    const main = runCalc(survey, room, 'camera'), m = main.result;
    let wall = given ?? m?.wall, at = wall && wall.length / 2, why = 'middle of the wall';
    if (vip && m && wall === m.wall) { const t = main.values.along; at = t + 0.61 <= wall.length ? t + 0.61 : Math.max(0, t - 0.61); why = '2 ft from the room camera'; }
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
    }
    wall ??= room.walls[0]; at ??= wall.length / 2;
    fill('wallId', wall.id, why); fill('along', at, why);
    const level = vip && m && wall === m.wall;
    fill('height', level ? main.values.height : Math.min(BACK_LENS, room.ceilingHeight - 0.05), level ? 'level with the room camera' : 'a starting height');
    const c = [wall.a[0] + wall.u[0] * v.along, wall.a[1] + wall.u[1] * v.along], local = p => { const q = sub(p, c); return { p, side: q[0] * wall.u[0] + q[1] * wall.u[1], out: -(q[0] * wall.out[0] + q[1] * wall.out[1]) }; };
    const turn = q => Math.atan2(q.side, q.out) * 180 / Math.PI, turns = rim.map(p => turn(local(p))), wide = Math.max(...turns) - Math.min(...turns) > 170; // the area reaches beside or behind the lens
    const pan = v.pan !== 'auto' ? v.pan : wide ? turn(local(mid)) : (Math.max(...turns) + Math.min(...turns)) / 2;
    const see = (seats, hfov) => viewArea({ seats, height: v.height, headTop: v.headTop, low: v.low, hfov, pan, tilt: v.tilt, pixels: OUTPUT });
    const range = zoomRange(v), narrow = zoomAngle(range, range.most), hold = h => Math.max(narrow, Math.min(v.wide, h)), edge = rim.map(local);
    let lo = 0, hi = 165; // the narrowest view that holds the area, and a tenth more
    while (hi - lo > 1) { const h = (lo + hi) / 2; if (see(edge, h).seen >= 0.999) hi = h; else lo = h; }
    const fit = Math.ceil(hi * 1.1);
    fill('hfov', hold(fit), 'to fit the area');
    const hfov = hold(v.hfov), zoom = Math.max(1, angleZoom(range, hfov)), r = see(pts.map(local), hfov), warnings = [];
    const away = [...pts, ...rim].map(p => len(sub(p, c))), near = Math.min(...away), far = Math.max(...away);
    const shots = (vip ? ['medium'] : ['full', 'medium']).map(k => checkShot(range, k, v.headTop, { near, far, lens: v.height }));
    for (const x of shots) {
      const name = x.shot === 'full' ? 'full shot' : 'medium close-up';
      if (!x.fits) warnings.push(`${x.shot === 'full' ? 'Fails: t' : 'T'}he nearest spot is too close for a ${name}. Keep people ${formatFtIn(x.closest)} from the lens, or use a wider lens.`);
      if (x.how === 'soft') warnings.push(`${vip || x.shot === 'full' ? 'Fails: a' : 'A'} ${name} at the far side needs ${x.zoom.toFixed(1)}x zoom. This camera reaches it up to ${formatFtIn(x.reach)} away${range.digital > 1 ? ', counting digital zoom' : ''}.`);
    }
    if (v.height > room.ceilingHeight) warnings.push('The camera is above the ceiling.');
    return { ...r, density: r.density && r.density * Math.min(1, realPixels(range, zoom) / OUTPUT), hfov, zoom, range, shots, near, far, holds: fit <= v.wide, pan, warnings, wall, center: c, zones: targets.map(z => z.zone) };
  };
}

const RUN = {
  vipcam: aimedCamera('vipcam'), prescam: aimedCamera('prescam'),
  display(survey, room, v, fill, out) {
    const spot = displaySpot(survey, room, room.walls.some(w => w.id === v.wallId) ? v.wallId : null);
    fill('wallId', spot.wall.id, spot.why); fill('along', spot.along, spot.why);
    const w = spot.wall, c = [w.a[0] + w.u[0] * v.along, w.a[1] + w.u[1] * v.along];
    const local = p => { const d = sub(p, c); return { p, side: d[0] * w.u[0] + d[1] * w.u[1], out: -(d[0] * w.out[0] + d[1] * w.out[1]) }; }, seats = out.area.points.map(local);
    const front = seats.filter(s => s.out > 0.01);
    if (!front.length) throw new RangeError('No part of the area is in front of this wall. Choose another display wall');
    const spotted = room.placed.far?.[0] && local(room.placed.far[0]);
    const far = spotted ?? front.reduce((m, s) => (Math.hypot(s.side, s.out) > Math.hypot(m.side, m.out) ? s : m));
    fill('farthest', Math.hypot(far.side, far.out), spotted ? 'set on the plan' : out.area.drawn ? 'farthest point of the area drawn' : 'farthest corner of the room');
    const depth = Math.max(...room.walls.flatMap(x => [x.a, x.b]).map(p => local(p).out));
    fill('roomDepth', depth > 0.01 ? depth : v.farthest, 'the deepest point of the room, square to the display wall');
    const panel = v.tech === 'panel', aspect = panel ? 16 / 9 : v.aspect;
    const base = { ratio: v.ratio, elementHeightPct: v.elementHeightPct, verticalPixels: v.verticalPixels, desktopIn: v.desktopIn, imageBottom: 0, eyeHeight: v.eyeHeight, aspect };
    const sized = (mode, more) => sizeDisplay({ mode, farthestViewer: mode === 'legrand' ? v.roomDepth : v.farthest, ...base, ...more });
    if (!panel) fill('diagonalIn', Math.ceil(sized(v.method).minimum.diagonal / 0.0254 - 0.01), 'the smallest that works');
    const use = { panelIn: panel ? v.panelIn : v.diagonalIn }, shared = sharedWall(survey, room, w, v.along, sized(v.method, use).chosen.width);
    const typed = v.imageBottom, bottom = shared.bottom;
    fill('imageBottom', bottom, shared.why);
    const size = sized(v.method, { ...use, imageBottom: bottom });
    const warnings = size.warnings.filter(t => (panel && v.panelIn == null) || !/Larger than/.test(t));
    if (!size.bigEnough) warnings.push('The size picked is smaller than this method asks for.');
    if (bottom + size.chosen.height > room.ceilingHeight) warnings.push('The image would run past the ceiling at this mounting height.');
    if (typed != null && bottom > typed + 0.003) warnings.push(`The image is raised to ${formatFtIn(bottom)} so the camera fits below it.`);
    if (size.chosen.width > w.length) warnings.push('The image is wider than the wall.');
    const seen = out.area.drawn ? checkSeats({ seats, imageWidth: size.chosen.width, closest: size.closestViewer }) : null;
    let light = null, led = null;
    if (v.tech === 'projector') {
      light = projectorLight({ ...size.chosen, ambientFc: v.ambientFc, contrast: v.contrast, gain: v.gain, derate: v.derate, lumens: v.lumens });
      light.throw = v.throwRatio ? v.throwRatio * size.chosen.width : null;
      if (!light.enough) warnings.push('The projector to check is not bright enough.');
      if (light.throw > depth) warnings.push('The throw distance is longer than the room.');
    }
    if (v.tech === 'dvled') {
      fill('nearest', Math.max(0.3, seen ? seen.nearest : size.closestViewer), seen ? 'nearest point of the area drawn' : 'the closest seat allowed. Draw an attendee area for the real one');
      led = ledPitch({ ...size.chosen, nearest: v.nearest, rule: v.pitchRule, columns: v.columns });
      if (led.pitch == null) warnings.push(`This needs a pitch finer than 0.6 mm. ${led.limit === 'pixels' ? 'Use a larger image or a lower resolution.' : 'Move the nearest viewers back.'}`);
    }
    return {
      ...size, imageBottom: bottom, top: bottom + size.chosen.height, shared, tech: v.tech, warnings, light, led, wall: w, center: c, far: out.from.farthest === 'survey' ? far.p : null, seats: seen,
      others: Object.keys(METHODS).map(mode => { const r = sized(mode); return { mode, name: METHODS[mode].name, diagonal: r.minimum.diagonal, classIn: r.classIn }; }),
      // How far the image in use reaches by every method. depth: measured square to the wall, not from the center.
      reaches: [...[4, 6, 8].map(ratio => ({ key: `ratio${ratio}`, label: `${ratio}x`, reach: size.chosen.height * ratio })),
        ...['bdm', 'adm', 'desktop', 'legrand'].map(mode => ({ key: mode, label: { bdm: `Text ${v.elementHeightPct}%`, adm: v.verticalPixels === 2160 ? '4K pixels' : '1080p pixels', desktop: `${v.desktopIn}" desktop`, legrand: 'Legrand' }[mode], reach: size.chosen.height / heightPerDistance({ mode, ...base }), depth: mode === 'legrand' }))],
    };
  },
  camera(survey, room, v, fill, out) {
    const own = runCalc(survey, room, 'display'), d = own.result, given = room.walls.find(w => w.id === v.wallId), same = d && (!given || given === d.wall);
    const spot = same ? { wall: d.wall, along: (d.center[0] - d.wall.a[0]) * d.wall.u[0] + (d.center[1] - d.wall.a[1]) * d.wall.u[1], why: 'in line with the display' } : displaySpot(survey, room, given?.id);
    fill('wallId', spot.wall.id, spot.why); fill('along', spot.along, spot.why);
    const low = v.mount === 'below', link = same ? d.shared.link : null;
    if (low) fill('height', d?.shared.lens ?? LENS_BELOW, link && own.from.imageBottom === 'entered' ? 'just below the display' : 'a usual starting height');
    else fill('height', Math.max(0.3, Math.min(same ? d.top + v.gap : 6 * 0.3048, room.ceilingHeight - 0.05)), same ? 'just above the display' : 'a guess, 6 ft');
    const w = spot.wall, c = [w.a[0] + w.u[0] * v.along, w.a[1] + w.u[1] * v.along];
    const local = p => { const q = sub(p, c); return { p, side: q[0] * w.u[0] + q[1] * w.u[1], out: -(q[0] * w.out[0] + q[1] * w.out[1]) }; };
    const seats = out.area.points.map(local), mean = k => out.area.grid.reduce((s, p) => s + p[k], 0) / out.area.grid.length, mid = local([mean(0), mean(1)]);
    const pan = v.pan === 'auto' ? Math.atan2(mid.side, mid.out) * 180 / Math.PI : v.pan;
    const r = viewArea({ seats, height: v.height, headTop: v.headTop, low: v.low, hfov: v.hfov, pan, tilt: v.tilt, pixels: v.pixels });
    const warnings = [];
    if (v.hfov > 100) warnings.push('Very wide lenses distort. Check the edge seats against the maker\'s own coverage drawing.');
    if (v.height > room.ceilingHeight) warnings.push('The camera is above the ceiling.');
    if (link === 'above' && v.height < d.top + 0.02) warnings.push(`The camera is in front of the image, which reaches ${formatFtIn(d.top)}. Lower the display, use a smaller one, or put the camera below it.`);
    if (link === 'below' && d.top > room.ceilingHeight) warnings.push('At this lens height the display above it runs past the ceiling.');
    const vips = out.area.vips.map(z => {
      const own = z.points.map(local), one = viewArea({ seats: own, height: v.height, headTop: v.headTop, low: v.low, hfov: v.hfov, pan, tilt: r.tilt, pixels: v.pixels });
      return { zone: z.zone, seen: one.seen, density: one.density };
    });
    return { ...r, hfov: v.hfov, pan, vips, warnings, link, display: link && { bottom: d.imageBottom, top: d.top }, wall: w, center: c, drawn: out.area.drawn };
  },
  speakers(survey, room, v, fill, out) {
    fill('speakerHeight', room.ceilingHeight, 'the ceiling height');
    if (v.speakerHeight <= v.earHeight) throw new RangeError('The speakers must be above the listeners');
    const mics = room.ceiling && !room.placed.speakers && together(survey) ? runCalc(survey, room, 'arrays').result?.positions ?? [] : [];
    const r = room.placed.speakers ? { ...speakersAt(out.area, room.placed.speakers, v), placed: true } : speakersInArea(out.area, { ...v, align: onTiles(room, mics), focus: out.area.vips.map(z => middle(z.points)) });
    return { ...r, tiled: !r.placed && !!room.ceiling, vips: out.area.vips.map(z => ({ zone: z.zone, covered: shareWithin(z.points, r.positions, r.diameter / 2), nearest: farthestFrom([middle(z.points)], r.positions) })) };
  },
  arrays(survey, room, v, fill, out) {
    fill('micHeight', room.ceilingHeight, 'the ceiling height');
    const r = room.placed.arrays ? { ...arraysAt(out.area, room.placed.arrays, v), placed: true } : arraysInArea(out.area, { ...v, align: onTiles(room, together(survey) ? room.placed.speakers ?? [] : []) });
    const each = list => list.map(z => { const flat = farthestFrom(z.points, r.positions); return { zone: z.zone, farthest: flat == null ? null : Math.hypot(flat, r.drop) }; });
    const vips = each(out.area.vips), warnings = [...r.warnings];
    if (vips.some(z => !(z.farthest <= v.vipDistance + 0.005))) warnings.push(`A VIP seat is more than ${formatFtIn(v.vipDistance)} from a ceiling microphone. Move one closer or add one.`);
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

/** The calculators in use: all but the cameras nobody added. */
export const kindsOf = survey => Object.keys(CALC_INPUTS).filter(k => !EXTRA_CAMERAS.includes(k) || survey.calcs?.extra?.includes(k));
/** Those on one plan: { display, speakers, arrays, table, camera, ... }. */
export const runAll = (survey, room, kinds = kindsOf(survey)) => Object.fromEntries(kinds.map(kind => [kind, runCalc(survey, room, kind)]));
