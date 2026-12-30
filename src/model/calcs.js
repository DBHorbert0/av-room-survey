// What a survey keeps for the calculators: the listening area, the inputs someone changed, and
// which results go in the report. Results are worked out again each time, so they always match
// the room. No interface code.
import { edit, wallEnds } from './survey.js';
import { follow } from './geometry.js';
import { CALC_INPUTS } from './calc-inputs.js';

/** changes: { field: value }; null goes back to the default or to the survey's own value. */
export const setCalc = (survey, kind, changes) => edit(survey, s => {
  const c = s.calcs ??= {}, own = { ...c[kind], ...changes };
  for (const [k, v] of Object.entries(own)) if (v == null) delete own[k];
  c[kind] = own;
});

export const setInReport = (survey, kind, on) => edit(survey, s => {
  const c = s.calcs ??= {};
  c.report = Object.keys(CALC_INPUTS).filter(k => (k === kind ? on : c.report?.includes(k)));
});

/**
 * Keeps an area drawn on the final plan. Like furniture it is stored against the walls as scanned,
 * so it moves with them when a length is corrected. points: [x, z] on the resolved plan, or null.
 */
export const setArea = (survey, room, points) => edit(survey, s => {
  const c = s.calcs ??= {};
  if (!points) { delete c.area; return; }
  const raw = wallEnds(s.room);
  c.area = simplify(points, 0.04).map(p => {
    let q = follow(p, room.walls, raw);
    for (let i = 0; i < 6; i++) { const at = follow(q, raw, room.walls); q = [q[0] + p[0] - at[0], q[1] + p[1] - at[1]]; }
    return q;
  });
});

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

export const areaSize = pts => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
