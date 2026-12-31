// Furniture placed or moved on the plan. It lives with the scanned furniture in room.objects, so the drawings, the
// table microphones and the camera previews all use it. placed: added by hand. from: where the scan had it. No interface code.
import { edit, wallEnds } from './survey.js';
import { entered } from './dimension.js';
import { follow } from './geometry.js';

const FT = 0.3048;
/** Starting sizes: width, depth, height. Usual ones, to be changed. */
export const FURNITURE = {
  table: { name: 'Table', size: [8 * FT, 4 * FT, 2.42 * FT] }, chair: { name: 'Chair', size: [2 * FT, 2 * FT, 3 * FT] }, lectern: { name: 'Lectern', size: [2 * FT, 1.5 * FT, 3.75 * FT] },
  storage: { name: 'Credenza', size: [6 * FT, 1.67 * FT, 2.5 * FT] }, sofa: { name: 'Sofa', size: [6 * FT, 3 * FT, 2.75 * FT] },
};
/** A direction an item faces on the plan -> its axis, and back. */
export const axisFor = d => { const l = Math.hypot(...d) || 1; return [d[1] / l, -d[0] / l]; };
export const aheadOf = ([u, v]) => [-v, u];

/** Points on the resolved plan -> stored points, against the walls as scanned. */
export function toRaw(s, room, points) {
  const raw = wallEnds(s.room);
  return points.map(p => {
    let q = follow(p, room.walls, raw);
    for (let i = 0; i < 6; i++) { const at = follow(q, raw, room.walls); q = [q[0] + p[0] - at[0], q[1] + p[1] - at[1]]; }
    return q;
  });
}
/** items: [{ kind, center, axis?, size?, label? }] on the final plan. -> { survey, ids } */
export function addFurniture(survey, room, items) {
  let n = Math.max(0, ...survey.room.objects.map(o => +/^placed-(\d+)$/.exec(o.id)?.[1] || 0));
  const ids = items.map(() => `placed-${++n}`);
  return { ids, survey: edit(survey, s => items.forEach(({ kind, center, axis = [1, 0], size = FURNITURE[kind].size, label, bottom = 0 }, i) => {
    const [x, z] = toRaw(s, room, [center])[0], [width, depth, height] = size.map(m => entered(m));
    s.room.objects.push({ id: ids[i], kind, label: label ?? FURNITURE[kind].name, position: [x, bottom + size[2] / 2, z], axis, width, depth, height, confidence: null, placed: true });
  })) };
}
/** changes: center, axis. Remembers where the scan had it. */
export const moveFurniture = (survey, room, id, { center, axis }) => edit(survey, s => {
  const o = s.room.objects.find(x => x.id === id);
  if (!o.placed) o.from ??= { position: [...o.position], axis: [...o.axis] };
  if (center) { const [x, z] = toRaw(s, room, [center])[0]; o.position = [x, o.position[1], z]; }
  if (axis) { o.axis = axis; if (!o.placed) o.turned = true; }
});
export const restoreFurniture = (survey, id) => edit(survey, s => { const o = s.room.objects.find(x => x.id === id); if (o.from) { Object.assign(o, o.from); delete o.from; delete o.turned; } });
/** size: [width, depth, height]. Entered values, like any other dimension. */
export const setFurniture = (survey, id, { label, size }) => edit(survey, s => {
  const o = s.room.objects.find(x => x.id === id);
  if (label) o.label = label;
  ['width', 'depth', 'height'].forEach((f, i) => { const d = o[f]; if (size && Math.abs(size[i] - (d.override ?? d.scanned)) > 0.0017) { if (f === 'height' && o.placed) o.position[1] += (size[i] - (d.override ?? d.scanned)) / 2; o[f] = { ...d, override: size[i], verified: false }; } });
});
export const dropFurniture = (survey, ids) => edit(survey, s => { s.room.objects = s.room.objects.filter(o => !ids.includes(o.id)); });
