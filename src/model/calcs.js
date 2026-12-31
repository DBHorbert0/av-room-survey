// What a survey keeps for the calculators: the areas drawn, the inputs someone changed, and
// which results go in the report. Results are worked out again each time, so they always match
// the room. No interface code.
import { edit, wallEnds } from './survey.js';
import { follow } from './geometry.js';
import { REPORT_KEYS } from './calc-inputs.js';
import { landAll } from './ceiling.js';

/** changes: { field: value }; null goes back to the default or to the survey's own value. */
export const setCalc = (survey, kind, changes) => edit(survey, s => {
  const c = s.calcs ??= {}, own = { ...c[kind], ...changes }, was = c[kind] ?? {};
  // With the camera below the display one height sets the other, so the last one entered wins.
  const d = kind === 'display' ? own : c.display, cam = kind === 'camera' ? own : c.camera;
  if (cam?.mount === 'below' && d && (!cam.wallId || !d.wallId || cam.wallId === d.wallId)) {
    if (kind === 'camera' && own.height != null && own.height !== was.height) delete d.imageBottom;
    if (kind === 'display' && own.imageBottom != null && own.imageBottom !== was.imageBottom) delete cam.height;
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
/** changes: any of type, name, shape, points, radius. points are on the final plan. */
export const setZone = (survey, room, id, changes) => edit(survey, s => {
  const z = s.calcs.zones.find(x => x.id === id);
  Object.assign(z, changes, changes.points ? { points: toRaw(s, room, changes.points) } : {});
  if (!z.name) delete z.name;
});
export const removeZones = (survey, ids) => edit(survey, s => { s.calcs.zones = s.calcs.zones.filter(z => !ids.includes(z.id)); });
/** changes: tile, turned or edge; null takes the grid out. Ceiling items placed by hand move to the nearest tile middle. */
export function setCeiling(survey, room, changes) {
  let next = edit(survey, s => { const c = s.calcs ??= {}; if (changes) c.ceiling = { tile: '2x2', ...c.ceiling, ...changes }; else delete c.ceiling; });
  if (changes) { const at = { ...room, ceiling: next.calcs.ceiling }, used = []; for (const kind of CEILING_ITEMS) if (room.placed[kind]?.length) { const to = landAll(at, room.placed[kind], used); used.push(...to); next = setPlaced(next, room, kind, to); } }
  return next;
}
export const CEILING_ITEMS = ['arrays', 'speakers'];
/** Adds one of EXTRA_CAMERAS, or takes it out with its settings. */
export const setExtra = (survey, kind, on) => edit(survey, s => { const c = s.calcs ??= {}; c.extra = [...(c.extra ?? []).filter(k => k !== kind), ...(on ? [kind] : [])]; if (!on) delete c[kind]; });

/** Points on the resolved plan -> stored points, against the walls as scanned. */
function toRaw(s, room, points) {
  const raw = wallEnds(s.room);
  return points.map(p => {
    let q = follow(p, room.walls, raw);
    for (let i = 0; i < 6; i++) { const at = follow(q, raw, room.walls); q = [q[0] + p[0] - at[0], q[1] + p[1] - at[1]]; }
    return q;
  });
}

/** Keeps the places someone chose for one kind of item (see PLACED). null goes back to the automatic layout. */
export const setPlaced = (survey, room, kind, points) => edit(survey, s => {
  const c = s.calcs ??= {}, placed = c.placed ??= {};
  if (points) placed[kind] = toRaw(s, room, points); else delete placed[kind];
  if (kind === 'far' && points && c.display) delete c.display.farthest; // the point now says how far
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

