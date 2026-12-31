// Every editable dimension in reading order, for the on-screen list and the schedule.
// `minor` rows (scanned chairs, and furniture placed on the plan) can be edited, but are not counted or printed.
import { valueOf } from './dimension.js';

export function listDimensions(survey, resolved) {
  const { room } = survey, rows = [];
  const add = (group, name, ref, dim, value = valueOf(dim), item, follows = false, minor = false) => rows.push({ group, name, ref, dim, value, item, follows, minor });
  add('Room', 'Ceiling height', 'room/ceilingHeight', room.ceilingHeight);
  for (const w of resolved.walls) {
    const g = `Wall ${w.label}`;
    add(g, 'Length', `walls/${w.id}/width`, w.dims.width, w.length);
    add(g, 'Height', `walls/${w.id}/height`, w.dims.height, w.height, undefined, w.followsCeiling);
    for (const o of w.openings) {
      const kind = { door: 'Door', window: 'Window', opening: 'Opening' }[o.kind], item = { group: 'openings', id: o.id, name: `${kind} ${o.label}` };
      const each = (n, f) => add(g, `${kind} ${o.label} ${n}`, `openings/${o.id}/${f}`, o.dims[f], undefined, item);
      each('from left corner', 'offset'); each('width', 'width'); each('height', 'height');
      if (o.kind !== 'door') each('sill height', 'sill');
    }
  }
  for (const [i, o] of room.objects.entries()) {
    const item = { group: 'objects', id: o.id, name: o.label };
    for (const f of ['width', 'depth', 'height']) add(`${o.label} (item ${i + 1})`, f[0].toUpperCase() + f.slice(1), `objects/${o.id}/${f}`, o[f], undefined, item, false, o.kind === 'chair' || !!o.placed);
  }
  for (const x of room.measurements) add('Other measurements', x.label, `measurements/${x.id}/value`, x.value, undefined, { group: 'measurements', id: x.id, name: x.label });
  return rows;
}
