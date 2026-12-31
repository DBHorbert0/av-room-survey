// What a survey keeps for the calculators: the areas drawn, the inputs someone changed, and
// which results go in the report. Results are worked out again each time, so they always match
// the room. No interface code.
import { edit } from './survey.js';
import { toRaw } from './furniture.js';
import { REPORT_KEYS, BUFFER } from './calc-inputs.js';
import { FREE } from './mounts.js';
import { baseOf, isDisplay, isCamera, siblings, suffix } from './kinds.js';
import { partsOf } from './zones.js';
import { landAll } from './ceiling.js';

/** changes: { field: value }; null goes back to the default or to the survey's own value. */
export const setCalc = (survey, kind, changes) => edit(survey, s => {
  const c = s.calcs ??= {}, own = { ...c[kind], ...changes }, was = c[kind] ?? {};
  // With the camera below the display one height sets the other, so the last one entered wins.
  if (['display', 'camera'].includes(baseOf(kind))) for (const other of siblings(survey, isDisplay(kind) ? 'camera' : 'display')) {
    const [dk, ck] = isDisplay(kind) ? [kind, other] : [other, kind], d = dk === kind ? own : c[dk], cam = ck === kind ? own : c[ck];
    if (!d || !cam || cam.mount !== 'below' || (FREE.includes(d.mount) && cam.wallId) || !(dk === 'display' && ck === 'camera' ? !cam.wallId || !d.wallId || cam.wallId === d.wallId : d.wallId && cam.wallId === d.wallId && Math.abs((cam.along ?? d.along) - d.along) < 0.75)) continue;
    if (kind === ck && own.height != null && own.height !== was.height) delete d.imageBottom;
    if (kind === dk && own.imageBottom != null && own.imageBottom !== was.imageBottom) delete cam.height;
  }
  for (const [k, v] of Object.entries(own)) if (v == null) delete own[k];
  c[kind] = own;
});

export const setInReport = (survey, kind, on) => edit(survey, s => {
  const c = s.calcs ??= {};
  c.report = REPORT_KEYS.filter(k => (k === kind ? on : c.report?.includes(k)));
});

/**
 * Areas are drawn on the final plan. Like furniture they are stored against the walls as scanned,
 * so they move with them when a length is corrected.
 */
export const addZone = (survey, room, zone) => edit(survey, s => {
  const list = (s.calcs ??= {}).zones ??= [], id = `z${Math.max(0, ...list.map(z => +z.id.slice(1) || 0)) + 1}`;
  list.push({ ...zone, id, points: toRaw(s, room, zone.shape === 'free' ? simplify(zone.points, 0.04) : zone.points) });
});
/** changes: any of type, name, shape, points, radius, buffer (null: the same as every area). points are on the final plan. */
export const setZone = (survey, room, id, changes) => edit(survey, s => {
  const z = s.calcs.zones.find(x => x.id === id);
  Object.assign(z, changes, changes.points ? { points: toRaw(s, room, changes.points) } : {});
  if (!z.name) delete z.name;
  if (z.buffer == null) delete z.buffer; // back to the setting for every area
});
export const removeZones = (survey, ids) => edit(survey, s => { s.calcs.zones = s.calcs.zones.filter(z => !ids.includes(z.id)); });
/** changes: tile, turned or edge; null takes the grid out. Ceiling items placed by hand move to the nearest tile middle. */
export function setCeiling(survey, room, changes) {
  let next = edit(survey, s => { const c = s.calcs ??= {}; if (changes) c.ceiling = { tile: '2x2', ...c.ceiling, ...changes }; else delete c.ceiling; });
  if (changes) { const at = { ...room, ceiling: next.calcs.ceiling }, used = []; for (const kind of CEILING_ITEMS) if (room.placed[kind]?.length) { const to = landAll(at, room.placed[kind], used); used.push(...to); next = setPlaced(next, room, kind, to); } }
  return next;
}
export const CEILING_ITEMS = ['arrays', 'speakers'];
/** Adds a display or camera by its name from nextItem. */
export const addItem = (survey, kind, inputs = {}) => edit(survey, s => { const c = s.calcs ??= {}; c.extra = [...(c.extra ?? []).filter(k => k !== kind), kind]; if (Object.keys(inputs).length) c[kind] = inputs; });
/**
 * Takes out a display or camera with its settings. The first one of a kind keeps its name, so the next takes its place.
 * at: { kind: { wallId, along } } where each display and camera is now, so the ones that stay do not move.
 */
export const removeItem = (survey, kind, at = {}) => edit(survey, s => {
  const c = s.calcs ??= {}, base = baseOf(kind), list = siblings(s, base), next = list.find(k => k !== kind), rename = !suffix(kind) && ['display', 'camera'].includes(kind);
  if (rename && !next) return;
  for (const k of list) if (k !== kind && at[k]) c[k] = { ...at[k], ...c[k] };
  const swap = (from, to) => { if (c[from]) c[to] = c[from]; else delete c[to]; delete c[from]; };
  const far = k => `far${suffix(k)}`, placed = c.placed ?? {}, gone = rename ? next : kind;
  if (rename) swap(next, kind); else delete c[kind];
  if (base === 'display') {
    if (rename && placed[far(next)]) placed[far(kind)] = placed[far(next)]; else if (rename) delete placed[far(kind)];
    delete placed[far(gone)];
  }
  if (rename && placed[next]) placed[kind] = placed[next]; else delete placed[kind];
  delete placed[gone];
  c.extra = c.extra.filter(k => k !== gone);
  const to = k => { const own = k.replace(/^(fov|cover):/, ''), pre = k.slice(0, k.length - own.length); return own === kind ? null : rename && own === next ? pre + kind : k; };
  if (c.hidden) c.hidden = c.hidden.map(to).filter(Boolean);
  for (const p of c.people ?? []) if (isDisplay(p.look ?? '') || isCamera(p.look ?? '')) { const k = to(p.look); if (k) p.look = k; else delete p.look; }
  if (c.groups) c.groups = c.groups.map(g => ({ ...g, kinds: g.kinds.map(to).filter(Boolean) })).filter(g => g.kinds.length > 1);
});

/** Undo changes the room and equipment, not what is showing: this carries that over. */
export const keepShowing = (survey, from) => edit(survey, s => { const c = s.calcs ??= {}; for (const k of ['shown', 'hidden']) if (from.calcs?.[k]) c[k] = from.calcs[k]; else delete c[k]; });
export const setHidden = (survey, keys, hide) => edit(survey, s => {
  const c = s.calcs ??= {}, rest = (c.hidden ?? []).filter(k => !keys.includes(k));
  c.hidden = hide ? [...rest, ...keys] : rest;
});
/** Puts displays and cameras in one group. They leave any group they were in. */
export const addGroup = (survey, kinds) => edit(survey, s => {
  const c = s.calcs ??= {}, id = `g${Math.max(0, ...(c.groups ?? []).map(g => +g.id.slice(1) || 0)) + 1}`;
  c.groups = [...(c.groups ?? []).map(g => ({ ...g, kinds: g.kinds.filter(k => !kinds.includes(k)) })).filter(g => g.kinds.length > 1), { id, kinds: [...kinds] }];
});
export const dropGroup = (survey, id) => edit(survey, s => { s.calcs.groups = s.calcs.groups.filter(g => g.id !== id); });
/** changes: { on, size }. */
export const setBuffer = (survey, changes) => edit(survey, s => { const c = s.calcs ??= {}; c.buffer = { on: BUFFER.on, size: BUFFER.size, ...c.buffer, ...changes }; });

/** Makes one area out of several of the same kind. It keeps the first one's place in the list and the first name given. */
export const combineZones = (survey, ids) => edit(survey, s => {
  const list = s.calcs.zones, some = ids.map(id => list.find(z => z.id === id)).filter(Boolean), [first] = some;
  if (some.length < 2 || some.some(z => z.type !== first.type)) return;
  const parts = some.flatMap(partsOf), name = some.find(z => z.name)?.name;
  const one = { id: first.id, type: first.type, shape: 'group', points: parts.flatMap(p => p.points), parts: parts.map(p => ({ shape: p.shape, n: p.points.length, ...(p.radius ? { radius: p.radius } : {}) })), ...(name ? { name } : {}), ...(first.buffer != null ? { buffer: first.buffer } : {}) };
  s.calcs.zones = list.filter(z => z === first || !some.includes(z)).map(z => (z === first ? one : z));
});
/** The areas it was made of, as separate areas again. The first keeps the id and the name. */
export const separateZone = (survey, id) => edit(survey, s => {
  const list = s.calcs.zones, z = list.find(x => x.id === id);
  let n = Math.max(0, ...list.map(x => +x.id.slice(1) || 0));
  s.calcs.zones = list.flatMap(x => (x !== z ? [x] : partsOf(z).map((p, i) => ({ id: i ? `z${++n}` : id, type: z.type, shape: p.shape, points: p.points, ...(p.radius ? { radius: p.radius } : {}), ...(z.name && !i ? { name: z.name } : {}), ...(z.buffer != null ? { buffer: z.buffer } : {}) }))));
});

/** People on the plan, see people.js. person: { type, point, look?, standing? }, point on the final plan. */
export const addPerson = (survey, room, person) => edit(survey, s => {
  const list = (s.calcs ??= {}).people ??= [];
  list.push({ ...person, id: `p${Math.max(0, ...list.map(p => +p.id.slice(1))) + 1}`, point: toRaw(s, room, [person.point])[0] });
});
/** changes: type, point, look, standing. null goes back to the usual. */
export const setPerson = (survey, room, id, changes) => edit(survey, s => {
  const p = s.calcs.people.find(x => x.id === id);
  Object.assign(p, changes, changes.point ? { point: toRaw(s, room, [changes.point])[0] } : {});
  for (const k of ['look', 'standing']) if (p[k] == null) delete p[k];
});
/** Whoever looked at someone who goes looks at the usual thing again, as does a camera that aimed at them. */
export const removePeople = (survey, ids) => edit(survey, s => {
  const c = s.calcs; c.people = c.people.filter(p => !ids.includes(p.id));
  for (const p of c.people) if (ids.includes(p.look)) delete p.look;
  for (const k of c.extra ?? []) if (ids.includes(c[k]?.aim)) delete c[k].aim;
});

/** Keeps the places someone chose for one kind of item (see PLACED). null goes back to the automatic layout. */
export const setPlaced = (survey, room, kind, points) => edit(survey, s => {
  const c = s.calcs ??= {}, placed = c.placed ??= {};
  if (points) placed[kind] = toRaw(s, room, points); else delete placed[kind];
  if (/^far/.test(kind) && points) delete c[`display${kind.slice(3)}`]?.farthest; // the point now says how far
});
export const setShown = (survey, shown) => edit(survey, s => { (s.calcs ??= {}).shown = shown; });

/** Drops points of a hand-drawn line that sit within `tolerance` of the line without them. */
export function simplify(pts, tolerance) {
  const keep = (a, b) => {
    let worst = tolerance, at = -1;
    const d = [pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]], L = Math.hypot(...d);
    for (let i = a + 1; i < b; i++) {
      const v = [pts[i][0] - pts[a][0], pts[i][1] - pts[a][1]], off = L < 0.01 ? Math.hypot(...v) : Math.abs(d[0] * v[1] - d[1] * v[0]) / L;
      if (off > worst) { worst = off; at = i; }
    }
    return at < 0 ? [] : [...keep(a, at), at, ...keep(at, b)];
  };
  return [0, ...keep(0, pts.length - 1), pts.length - 1].map(i => pts[i]);
}

