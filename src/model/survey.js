// The survey file: creation, validation, and edits. No interface code.
// See DATA-MODEL.md for the full description.
import { scanned, entered, valueOf } from './dimension.js';
import { sub, len, cross, follow, insideWalls, cluster, traceOutline } from './geometry.js';
import { PIN_KINDS, PIN_PLACES } from './pin-kinds.js';
import { calcProblem } from './calc-inputs.js';

export const SCHEMA = 'avsurvey.survey';
export const SCHEMA_VERSION = 1;
export const STUB = 0.3; // a dead-end piece shorter than this says nothing about missing walls
export const DEFAULT_THICKNESS = 0.12; // drawn only; scans do not measure it

let counter = 0;
export const newId = p => `${p}-${Date.now().toString(36)}${(counter++).toString(36)}`;
const now = () => new Date().toISOString();

/**
 * Every importer ends here. Input is plain meters in the RoomPlan frame
 * (y up, x right, z toward the viewer):
 *   walls:    { id?, center:[x,y,z], axis:[x,z], width, height, thickness?, confidence?, curved?, topProfile? }
 *             topProfile: outline of an uneven wall, [along axis, up] from its center
 *   openings: { id?, kind, center:[x,y,z], width, height, wallId?, confidence? }
 *   objects:  { id?, kind, center:[x,y,z], axis:[x,z], width, height, depth, confidence? }
 * makeDim wraps each number (scanned by default).
 * oriented: the walls already run left to right as seen from inside.
 */
export function buildSurvey({ walls, openings = [], objects = [], source, info = {}, importNotes = [], oriented = false }, makeDim = scanned) {
  const notes = [...importNotes];
  const ws = walls.map((w, i) => ({ id: w.id ?? `wall-${i + 1}`, ...w }));

  // Turn the room so its walls run square to the page.
  let sx = 0, sy = 0;
  for (const w of ws) {
    const a = 4 * Math.atan2(w.axis[1], w.axis[0]);
    sx += w.width * Math.cos(a); sy += w.width * Math.sin(a);
  }
  const turn = ws.length ? -Math.atan2(sy, sx) / 4 : 0;
  const c = Math.cos(turn), s = Math.sin(turn);
  const rot = ([x, z]) => [x * c - z * s, x * s + z * c];
  const floorY = ws.length ? Math.min(...ws.map(w => w.center[1] - w.height / 2)) : 0;
  const place = ([x, y, z]) => { const [a, b] = rot([x, z]); return [a, y - floorY, b]; };
  const unit = v => { const l = len(v) || 1; return [v[0] / l, v[1] / l]; };

  const built = ws.map(w => {
    const p = place(w.center), u = unit(rot(w.axis)), h = w.width / 2;
    return { w, p, u, a: [p[0] - u[0] * h, p[2] - u[1] * h], b: [p[0] + u[0] * h, p[2] + u[1] * h] };
  });
  // Orient each wall so it runs left to right as seen from inside the room.
  const mid = built.reduce((m, x) => [m[0] + x.p[0] / built.length, m[1] + x.p[2] / built.length], [0, 0]);
  const raw = built.map(({ w, a, b }) => ({ id: w.id, a, b }));
  const { inward: known, dividers } = traceOutline(raw, cluster(raw));
  const edge = built.filter(x => !dividers.has(x.w.id)).map(({ a, b }) => ({ a, b }));
  if (!oriented) for (const x of built) {
    const m = [x.p[0], x.p[2]], n = [-x.u[1], x.u[0]], e = 0.05;
    const plus = insideWalls([m[0] + n[0] * e, m[1] + n[1] * e], edge);
    const minus = insideWalls([m[0] - n[0] * e, m[1] - n[1] * e], edge);
    const inward = known.get(x.w.id) ?? (plus !== minus ? plus : cross(x.u, sub(mid, m)) >= 0);
    if (!inward) { x.flipped = true; x.u = [-x.u[0], -x.u[1]]; [x.a, x.b] = [x.b, x.a]; }
  }

  const survey = {
    schema: SCHEMA, schemaVersion: SCHEMA_VERSION, id: newId('survey'),
    createdAt: now(), updatedAt: now(),
    info: { roomName: 'Untitled room', client: '', site: '', floor: '', surveyedBy: '', surveyDate: '', notes: '', ...info },
    source: { kind: 'import', label: '', ...source, turnedBy: turn, importNotes: notes },
    room: {
      ceilingHeight: makeDim(ws.length ? Math.max(...ws.map(w => w.height)) : null),
      walls: built.map(x => ({
        id: x.w.id, label: '',
        position: x.p, axis: x.u,
        width: makeDim(x.w.width), height: makeDim(x.w.height),
        thickness: x.w.thickness > 0.03 ? x.w.thickness : DEFAULT_THICKNESS,
        confidence: x.w.confidence ?? null, curved: !!x.w.curved,
        // stored from the wall's left corner and base, as seen from inside
        topProfile: x.w.topProfile?.map(([a, y]) => [x.w.width / 2 + (x.flipped ? -a : a), y + x.w.height / 2]) ?? null,
      })),
      openings: [], objects: [], measurements: [],
    },
    pins: [], // site items, see pins.js
    photos: [], // see photos.js; the pictures are separate files
  };
  labelWalls(survey.room);

  for (const [i, o] of openings.entries()) {
    const p = place(o.center), q = [p[0], p[2]];
    let best = built.find(x => x.w.id === o.wallId), gap = 0;
    if (!best) {
      gap = Infinity;
      for (const x of built) {
        const t = dot(sub(q, x.a), x.u), over = Math.max(0, -t, t - x.w.width);
        const d = Math.hypot(over, cross(x.u, sub(q, x.a)));
        if (d < gap) { gap = d; best = x; }
      }
    }
    if (!best || gap > 0.5) { notes.push(`A ${o.kind} was not near any wall and was left out.`); continue; }
    survey.room.openings.push({
      id: o.id ?? `opening-${i + 1}`, kind: o.kind, label: '', wallId: best.w.id,
      offset: makeDim(dot(sub(q, best.a), best.u) - o.width / 2),
      sill: makeDim(Math.max(0, p[1] - o.height / 2 - (best.p[1] - best.w.height / 2))),
      width: makeDim(o.width), height: makeDim(o.height), confidence: o.confidence ?? null,
    });
  }
  labelOpenings(survey.room);

  survey.room.objects = objects.map((o, i) => ({
    id: o.id ?? `object-${i + 1}`, kind: o.kind, label: o.label ?? titleCase(o.kind),
    position: place(o.center), axis: unit(rot(o.axis)),
    width: makeDim(o.width), depth: makeDim(o.depth), height: makeDim(o.height), confidence: o.confidence ?? null,
  }));
  return survey;
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const titleCase = s => String(s).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, x => x.toUpperCase()).toLowerCase().replace(/^./, x => x.toUpperCase());

/**
 * Adds furniture from a second file of the same scan to a room that is already open.
 * scan: { walls, objects } in the scan's own frame. The two files name their walls alike, so
 * the shared walls prove that both sit in the same place. Entered dimensions are not touched.
 * -> { survey, added }
 */
export function addScanObjects(survey, scan) {
  const turn = survey.source.turnedBy ?? 0, c = Math.cos(turn), s = Math.sin(turn);
  const rot = ([x, z]) => [x * c - z * s, x * s + z * c];
  const pairs = scan.walls.flatMap(w => { const own = survey.room.walls.find(x => x.id === w.id); return own ? [[w, own]] : []; });
  if (pairs.length < 2) throw new Error('This 3D file is not from the scan that is open. Open the JSON export of the same scan first, or choose both files together.');
  const floorY = Math.min(...pairs.map(([w, own]) => w.center[1] - own.position[1]));
  for (const [w, own] of pairs) {
    const [x, z] = rot([w.center[0], w.center[2]]);
    if (Math.hypot(x - own.position[0], z - own.position[2]) > 0.05) throw new Error('This 3D file does not line up with the room that is open, so nothing was added.');
  }
  const rank = o => ({ television: 0, chair: 2 }[o.kind] ?? 1); // displays first, chairs last
  const fresh = scan.objects.filter(o => !survey.room.objects.some(x => x.id === o.id)).sort((p, q) => rank(p) - rank(q));
  return { added: fresh.length, survey: edit(survey, next => next.room.objects.push(...fresh.map(o => {
    const [x, z] = rot([o.center[0], o.center[2]]), u = rot(o.axis), l = len(u) || 1;
    return {
      id: o.id, kind: o.kind, label: titleCase(o.kind), position: [x, o.center[1] - floorY, z], axis: [u[0] / l, u[1] / l],
      width: scanned(o.width), depth: scanned(o.depth), height: scanned(o.height), confidence: null,
    };
  }))) };
}

/** A, B, C ... clockwise around the outline from the top-left of the plan, then columns, then walls inside the room. */
export function labelWalls(room) {
  const ends = wallEnds(room), { loops } = traceOutline(ends, cluster(ends), { tees: !room.chain });
  loops.sort((p, q) => (q.area > 0) - (p.area > 0) || Math.abs(q.area) - Math.abs(p.area));
  const order = [...new Set(loops.flatMap(l => l.walls))];
  for (const w of room.walls) if (!order.includes(w.id)) order.push(w.id);
  order.forEach((id, i) => { room.walls.find(w => w.id === id).label = letters(i); });
  room.walls.sort((p, q) => order.indexOf(p.id) - order.indexOf(q.id));
}
const letters = i => (i >= 26 ? letters(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + i % 26);

export function labelOpenings(room) {
  const n = {}, prefix = { door: 'D', window: 'W', opening: 'O' };
  const at = o => room.walls.findIndex(w => w.id === o.wallId);
  room.openings.sort((p, q) => at(p) - at(q) || valueOf(p.offset) - valueOf(q.offset));
  for (const o of room.openings) o.label = prefix[o.kind] + (n[o.kind] = (n[o.kind] || 0) + 1);
}

/** Wall end points as scanned, before any entered length is applied. */
export function wallEnds(room) {
  return room.walls.map(w => {
    const h = (w.span ?? w.width.scanned ?? w.width.override) / 2, [x, , z] = w.position, u = w.axis;
    return { id: w.id, a: [x - u[0] * h, z - u[1] * h], b: [x + u[0] * h, z + u[1] * h] };
  });
}

/**
 * A room typed in by hand: walls in clockwise order seen from above, each with
 * a length and the turn (degrees, right positive) at its far corner.
 */
export function surveyFromSegments(segments, height, { verified = false, info = {} } = {}) {
  let p = [0, 0], dir = 0;
  const walls = segments.map(({ length, turn = 90 }, i) => {
    const u = [Math.cos(dir), Math.sin(dir)];
    const center = [p[0] + u[0] * length / 2, height / 2, p[1] + u[1] * length / 2];
    p = [p[0] + u[0] * length, p[1] + u[1] * length];
    dir += turn * Math.PI / 180;
    return { id: `wall-${i + 1}`, center, axis: u, width: length, height };
  });
  // Someone who went around to the left typed every wall right to left: turn them all over.
  const wentLeft = segments.slice(0, -1).reduce((t, { turn = 90 }) => t + turn, 0) < 0;
  if (wentLeft) for (const w of walls) w.axis = w.axis.map(v => -v);
  const survey = buildSurvey({ walls, info, oriented: true, source: { kind: 'manual', label: 'Typed in by hand' } }, m => entered(m, verified));
  survey.room.chain = walls.map(w => w.id);
  if (wentLeft) survey.room.chain.reverse();
  for (const w of survey.room.walls) w.height = entered(null); // empty: follow the ceiling
  return survey;
}

/**
 * Puts the walls of a typed-in room end to end again, in order, after a length
 * changes. room.chain lists them left to right, seen from inside. Positions in a
 * typed-in room come only from the lengths and turns, so none is kept as measured.
 */
function relay(room, calcs) {
  if (!room.chain) return;
  const before = wallEnds(room), byId = id => room.walls.find(w => w.id === id);
  const start = before.find(e => e.id === room.chain[0]).a;
  let p = start;
  for (const id of room.chain) {
    const w = byId(id);
    if (w.assumed) { // still a guess: it spans whatever gap is left
      const d = sub(start, p), L = len(d);
      if (L < 0.05) {
        if (room.openings.some(o => o.wallId === id)) w.assumed = false;
        else { room.walls = room.walls.filter(x => x !== w); room.chain = room.chain.filter(x => x !== id); continue; }
      } else { w.width.override = L; w.axis = [d[0] / L, d[1] / L]; }
    }
    const L = valueOf(w.width), q = [p[0] + w.axis[0] * L, p[1] + w.axis[1] * L];
    w.position = [(p[0] + q[0]) / 2, w.position[1], (p[1] + q[1]) / 2];
    p = q;
  }
  const after = wallEnds(room), kept = before.filter(e => byId(e.id));
  const moved = kept.map(e => after.find(x => x.id === e.id));
  for (const o of room.objects) {
    const [x, z] = follow([o.position[0], o.position[2]], kept, moved);
    o.position = [x, o.position[1], z];
    if (o.from) { const [a, b] = follow([o.from.position[0], o.from.position[2]], kept, moved); o.from.position = [a, o.from.position[1], b]; }
  }
  const shift = list => list.map(p => follow(p, kept, moved));
  for (const z of calcs?.zones ?? []) z.points = shift(z.points);
  for (const p of calcs?.people ?? []) [p.point] = shift([p.point]);
  for (const k of Object.keys(calcs?.placed ?? {})) calcs.placed[k] = shift(calcs.placed[k]);
}

/**
 * Typed-in rooms saved before room.chain existed: work out the order, and which way
 * each wall runs, from the wall centers. Those never moved when a length was edited.
 */
function addChain(room) {
  const typed = room.walls.filter(w => /^wall-\d{1,3}$/.test(w.id)).sort((p, q) => p.id.slice(5) - q.id.slice(5));
  const rest = room.walls.filter(w => !typed.includes(w));
  if (!typed.length || rest.length > 1) return;
  const at = w => [w.position[0], w.position[2]];
  let turned = 0;
  const axes = typed.map((w, i) => {
    const d = typed.length < 2 ? w.axis : i < typed.length - 1 ? sub(at(typed[i + 1]), at(w)) : sub(at(w), at(typed[i - 1]));
    return d[0] * w.axis[0] + d[1] * w.axis[1] < 0 ? [-w.axis[0], -w.axis[1]] : w.axis;
  });
  for (let i = 1; i < axes.length; i++) turned += cross(axes[i - 1], axes[i]);
  const flip = turned < 0;
  typed.forEach((w, i) => { w.axis = flip ? axes[i].map(v => -v) : axes[i]; });
  room.chain = typed.map(w => w.id);
  if (flip) room.chain.reverse();
  room.chain.push(...rest.map(w => w.id));
  relay(room);
}

// ---- Edits. Each returns a new survey; the one passed in is not changed. ----
export const edit = (survey, fn) => { const s = structuredClone(survey); fn(s); s.updatedAt = now(); return s; };

/** A dimension's address: "room/ceilingHeight", "walls/<id>/width", "openings/<id>/sill", "measurements/<id>/value". */
export function getDim(survey, ref) {
  const [group, id, field] = splitRef(ref);
  return group === 'room' ? survey.room[id] : survey.room[group]?.find(x => x.id === id)?.[field];
}
// ids come from scan files and may hold a slash, so cut at the first and last one
const splitRef = ref => {
  const i = ref.indexOf('/'), j = ref.lastIndexOf('/');
  return i === j ? [ref.slice(0, i), ref.slice(i + 1)] : [ref.slice(0, i), ref.slice(i + 1, j), ref.slice(j + 1)];
};

export const setDim = (survey, ref, { override, verified }) => edit(survey, s => {
  const d = getDim(s, ref);
  if (!d) throw new Error(`No dimension at ${ref}`);
  if (override !== undefined) d.override = override;
  if (verified !== undefined) d.verified = verified;
  const [group, id, field] = splitRef(ref);
  if (group === 'walls' && field === 'width') {
    s.room.walls.find(w => w.id === id).assumed = false; // someone has now said how long it is
    relay(s.room, s.calcs);
    unhook(s);
  }
});

/** Site items and photos on a wall that no longer exists (a guessed wall whose gap closed) stay, without a wall. */
function unhook(s) {
  for (const p of [...s.pins, ...s.photos]) if (p.wallId != null && !s.room.walls.some(w => w.id === p.wallId)) p.wallId = null;
}

export const setInfo = (survey, info) => edit(survey, s => Object.assign(s.info, info));

export const addOpening = (survey, wallId, kind, { offset, width, height, sill = 0, verified = false }) => edit(survey, s => {
  const d = m => entered(m, verified);
  s.room.openings.push({ id: newId('opening'), kind, label: '', wallId, offset: d(offset), sill: d(sill), width: d(width), height: d(height), confidence: null });
  labelOpenings(s.room);
});
/**
 * An object typed in against a wall, such as a column a scan left out.
 * along: wall's left corner to the object's left side. away: wall face to its near side.
 */
export const addObject = (survey, wallId, kind, label, { along, away = 0, width, depth, height, verified = false }) => edit(survey, s => {
  const w = s.room.walls.find(x => x.id === wallId), a = wallEnds(s.room).find(e => e.id === wallId).a, [x, z] = w.axis;
  const t = along + width / 2, n = away + depth / 2, d = m => entered(m, verified);
  s.room.objects.push({
    id: newId('object'), kind, label, position: [a[0] + x * t - z * n, height / 2, a[1] + z * t + x * n], axis: [x, z],
    width: d(width), depth: d(depth), height: d(height), confidence: null,
  });
});
export const addMeasurement = (survey, label, m, verified = false) => edit(survey, s =>
  s.room.measurements.push({ id: newId('measurement'), label, value: entered(m, verified) }));

export const removeItem = (survey, group, id) => edit(survey, s => {
  s.room[group] = s.room[group].filter(x => x.id !== id);
  if (group === 'openings') labelOpenings(s.room);
});

/** The two loose ends of a partial scan, or null when there are not exactly two. */
export function findGap(room) {
  const ends = wallEnds(room), { nodes, nodeOf } = cluster(ends);
  const uses = nodes.map(() => 0);
  for (const e of ends) { uses[nodeOf(e.id, 'a')]++; uses[nodeOf(e.id, 'b')]++; }
  let loose = uses.flatMap((n, i) => (n === 1 ? [i] : []));
  // A short dead-end piece is no sign of a gap when longer walls end loose as well.
  const short = i => ends.some(e => len(sub(e.b, e.a)) < STUB && (nodeOf(e.id, 'a') === i || nodeOf(e.id, 'b') === i));
  if (loose.length > 2) loose = loose.filter(i => !short(i));
  if (loose.length !== 2) return null;
  // From the loose right-hand end of one wall to the loose left-hand end of another.
  const from = loose.find(i => ends.some(e => nodeOf(e.id, 'b') === i));
  const to = loose.find(i => i !== from);
  if (from == null) return null;
  return { from: nodes[from], to: nodes[to], length: len(sub(nodes[to], nodes[from])) };
}

export const fillGap = survey => edit(survey, s => {
  const g = findGap(s.room);
  if (!g) return;
  const h = valueOf(s.room.ceilingHeight), d = sub(g.to, g.from);
  const id = newId('wall');
  s.room.chain?.push(id);
  s.room.walls.push({
    id, span: s.room.chain ? null : g.length, // where it was drawn, so its ends stay joined when its length is entered
    label: '', position: [(g.from[0] + g.to[0]) / 2, h / 2, (g.from[1] + g.to[1]) / 2],
    axis: [d[0] / g.length, d[1] / g.length], width: entered(g.length), height: entered(null),
    thickness: DEFAULT_THICKNESS, confidence: null, curved: false, topProfile: null, assumed: true,
  });
  labelWalls(s.room); labelOpenings(s.room);
});

/** Checks a parsed file. Returns the survey or throws with a message fit to show. */
export function readSurvey(data) {
  if (!data || data.schema !== SCHEMA) throw new Error('This is not a survey file saved by this app.');
  if (!(data.schemaVersion <= SCHEMA_VERSION)) throw new Error('This survey was saved by a newer version of the app.');
  const bad = what => { throw new Error(`The survey file is damaged: ${what}.`); };
  const num = x => typeof x === 'number' && Number.isFinite(x);
  const dimOk = d => d && [d.scanned, d.override].every(x => x === null || num(x)) && typeof d.verified === 'boolean';
  const vec = (v, n) => Array.isArray(v) && v.length === n && v.every(num);
  const r = data.room ?? bad('no room');
  if (!dimOk(r.ceilingHeight) || valueOf(r.ceilingHeight) == null) bad('ceiling height');
  const fields = { walls: ['width', 'height'], openings: ['offset', 'sill', 'width', 'height'], objects: ['width', 'depth', 'height'], measurements: ['value'] };
  for (const [g, names] of Object.entries(fields)) {
    if (!Array.isArray(r[g])) bad(`no ${g}`);
    for (const x of r[g]) {
      if (typeof x?.id !== 'string' || typeof x.label !== 'string') bad(`${g} entry`);
      for (const n of names) if (!dimOk(x[n]) || (g !== 'measurements' && !(g === 'walls' && n === 'height') && valueOf(x[n]) == null)) bad(`${g} ${n}`);
      if ((g === 'walls' || g === 'objects') && !(vec(x.position, 3) && vec(x.axis, 2) && (x.from == null || (vec(x.from.position, 3) && vec(x.from.axis, 2))))) bad(`${g} position`);
      if (g === 'walls' && x.span != null && !num(x.span)) bad('wall span');
      if (g === 'walls' && !num(x.thickness)) bad('wall thickness');
      if (g === 'walls' && x.topProfile != null && !(Array.isArray(x.topProfile) && x.topProfile.every(p => vec(p, 2)))) bad('wall top');
      if (g === 'openings' && (!['door', 'window', 'opening'].includes(x.kind) || !r.walls.some(w => w.id === x.wallId))) bad('opening');
    }
  }
  if (!data.info || !data.source) bad('no survey details');
  if (r.chain && !(Array.isArray(r.chain) && r.chain.length === r.walls.length && r.walls.every(w => r.chain.includes(w.id)))) bad('wall order');
  if (data.source.kind === 'manual' && !r.chain) addChain(r);
  if (!Array.isArray(data.pins)) bad('no site items');
  for (const p of data.pins) {
    if (typeof p?.id !== 'string' || typeof p.label !== 'string' || typeof p.details !== 'string') bad('site item');
    if (!Object.hasOwn(PIN_KINDS, p.kind) || !Object.hasOwn(PIN_PLACES, p.place)) bad('site item kind');
    for (const n of ['along', 'away', 'height']) if (!dimOk(p[n])) bad(`site item ${n}`);
  }
  if (!Array.isArray(data.photos)) bad('no photo list');
  for (const p of data.photos) {
    // The id is also the file name, so keep it to plain characters.
    if (typeof p?.id !== 'string' || !/^[\w-]{1,80}$/.test(p.id) || typeof p.caption !== 'string' || !(p.width > 0 && p.height > 0)) bad('photo');
    if (p.pinId != null && !data.pins.some(x => x.id === p.pinId)) bad('photo item');
  }
  unhook(data);
  if (data.noneFound != null && !Array.isArray(data.noneFound)) bad('site item list');
  const wrong = calcProblem(data.calcs, r.walls);
  if (wrong) bad(wrong);
  return data;
}
