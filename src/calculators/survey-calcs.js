// Runs the calculators on a survey: fills in what the room knows, then what someone entered.
// No interface code. room is the result of resolveRoom.
import { CALC_INPUTS } from '../model/calc-inputs.js';
import { formatFtIn } from '../model/units.js';
import { insideWalls, sub, len } from '../model/geometry.js';
import { sizeDisplay, checkSeats, heightPerDistance, METHODS } from './display.js';
import { viewArea } from './camera.js';
import { tableMics } from './microphones.js';
import { projectorLight, ledPitch } from './screens.js';
import { sampleArea, speakersInArea, arraysInArea, speakersAt, arraysAt } from './area.js';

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

const RUN = {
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
      fill('nearest', Math.max(0.3, seen ? seen.nearest : size.closestViewer), seen ? 'nearest point of the area drawn' : 'the closest seat allowed. Draw the seating area for the real one');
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
    return { ...r, pan, warnings, link, display: link && { bottom: d.imageBottom, top: d.top }, wall: w, center: c, drawn: out.area.drawn };
  },
  speakers(survey, room, v, fill, out) {
    fill('speakerHeight', room.ceilingHeight, 'the ceiling height');
    if (v.speakerHeight <= v.earHeight) throw new RangeError('The speakers must be above the listeners');
    return room.placed.speakers ? { ...speakersAt(out.area, room.placed.speakers, v), placed: true } : speakersInArea(out.area, v);
  },
  arrays(survey, room, v, fill, out) {
    fill('micHeight', room.ceilingHeight, 'the ceiling height');
    return room.placed.arrays ? { ...arraysAt(out.area, room.placed.arrays, v), placed: true } : arraysInArea(out.area, v);
  },
  table(survey, room, v) {
    const placed = room.placed.table, warnings = new Set();
    // Anything under about 22 inches is a coffee or side table.
    let tables = room.objects.filter(o => o.kind === 'table' && o.height > 0.55).map(o => ({ o, tableLength: Math.max(o.width, o.depth), tableWidth: Math.min(o.width, o.depth) })).sort((p, q) => q.tableLength * q.tableWidth - p.tableLength * p.tableWidth);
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

/** Every calculator on one plan: { display, speakers, arrays, table, camera }. */
export const runAll = (survey, room) => Object.fromEntries(Object.keys(CALC_INPUTS).map(kind => [kind, runCalc(survey, room, kind)]));
