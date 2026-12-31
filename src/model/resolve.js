// Turns a survey into final geometry with every entered dimension applied.
// Drawings, calculators, the 3D view and AR should all read this result, never
// the raw survey. No interface code.
import { valueOf } from './dimension.js';
import { BUFFER } from './calc-inputs.js';
import { wallEnds, findGap, STUB } from './survey.js';
import { sub, len, follow, solveCorners, traceOutline } from './geometry.js';
import { formatFtIn } from './units.js';
import { named } from './people.js';
import { zoneOutline, ZONE_TYPES } from './zones.js';

/**
 * -> { walls, objects, people (each with a name), zones (areas drawn, each with an outline), loops, closed, edges, floorArea, ceilingHeight, bounds, warnings }
 * Each wall runs a -> b, left to right as seen from inside; `out` points away
 * from the room (from its larger side, for a wall with floor on both sides).
 * `edges` are the outline and columns only: use them to ask if a point is in the room.
 * Opening x0/x1 are meters from the wall's left corner.
 */
export function resolveRoom(survey) {
  const { room } = survey, warnings = [...(survey.source.importNotes ?? [])];
  const ends = wallEnds(room), byId = new Map(room.walls.map(w => [w.id, w]));
  const { points, nodeOf } = solveCorners(ends.map(e => {
    const w = byId.get(e.id);
    return { ...e, u: w.axis, target: valueOf(w.width), fixed: w.width.override != null || w.width.verified };
  }));

  const ceiling = valueOf(room.ceilingHeight);
  const ceilingScan = room.ceilingHeight.scanned ?? ceiling;
  // Walls that reached the scanned ceiling follow the ceiling height, entered or not,
  // unless they have a height of their own.
  const follows = w => w.height.override == null && !w.height.verified
    && (w.height.scanned == null || Math.abs(w.height.scanned - ceilingScan) <= 0.15);

  const walls = room.walls.map(w => {
    const a = points[nodeOf(w.id, 'a')], b = points[nodeOf(w.id, 'b')];
    const d = sub(b, a), length = len(d), u = length > 1e-6 ? [d[0] / length, d[1] / length] : w.axis;
    const name = `Wall ${w.label}`, target = valueOf(w.width);
    if ((w.width.override != null || w.width.verified) && Math.abs(length - target) > 0.006)
      warnings.push(`${name}: the entered length ${formatFtIn(target, 8)} does not fit the other walls. It is drawn at ${formatFtIn(length, 8)}.`);
    const off = Math.asin(Math.max(-1, Math.min(1, w.axis[0] * u[1] - w.axis[1] * u[0]))) * 180 / Math.PI;
    if (Math.abs(off) > 1.5) warnings.push(`${name} had to turn ${Math.abs(off).toFixed(1)} degrees to fit the entered lengths. Check them, or the room may be out of square.`);
    if (w.curved) warnings.push(`${name} was scanned as curved. It is drawn straight, corner to corner.`);
    if (w.topProfile) warnings.push(`${name} does not have a level top. Its shape is from the scan, and its height is the highest point.`);
    if (w.assumed) warnings.push(`${name} was added to close a gap in the scan. Its length is a guess until entered.`);
    const followsCeiling = follows(w), height = followsCeiling ? ceiling : valueOf(w.height), base = w.position[1] - (w.height.scanned ?? valueOf(w.height) ?? ceiling) / 2;
    if (base > 0.15) warnings.push(`${name} starts ${formatFtIn(base)} above the lowest floor. Its heights are measured from its own base.`);
    const openings = room.openings.filter(o => o.wallId === w.id).map(o => {
      const x0 = valueOf(o.offset), sill = valueOf(o.sill), width = valueOf(o.width), h = valueOf(o.height);
      if (x0 < -0.02 || x0 + width > length + 0.02) warnings.push(`${o.label} runs past the end of ${name}.`);
      if (sill + h > height + 0.02) warnings.push(`${o.label} is taller than ${name}.`);
      return { id: o.id, kind: o.kind, label: o.label, x0, x1: x0 + width, width, sill, height: h, head: sill + h, dims: o };
    }).sort((p, q) => p.x0 - q.x0);
    openings.forEach((o, i) => { if (i && o.x0 < openings[i - 1].x1 - 0.02) warnings.push(`${openings[i - 1].label} and ${o.label} overlap on ${name}.`); });
    // Uneven top edge as [meters from left corner, height], stretched to the final size.
    const w0 = w.width.scanned ?? target, h0 = w.height.scanned ?? height;
    const profile = w.topProfile?.map(([x, y]) => [x / w0 * length, y / h0 * height]) ?? null;
    return { id: w.id, label: w.label, a, b, u, out: [u[1], -u[0]], length, height, base, thickness: w.thickness, openings, followsCeiling, profile, dims: w };
  });

  // Furniture moves with the wall it stands near.
  const objects = room.objects.map(o => {
    return {
      id: o.id, kind: o.kind, label: o.label, axis: o.axis, dims: o, placed: !!o.placed, moved: !!o.from, faced: !!(o.placed || o.turned), // faced: its front is known
      center: follow([o.position[0], o.position[2]], ends, walls),
      bottom: Math.max(0, o.position[1] - (o.height.scanned ?? valueOf(o.height)) / 2),
      width: valueOf(o.width), depth: valueOf(o.depth), height: valueOf(o.height),
    };
  });

  const { loops, dividers, outside } = traceOutline(walls, { nodes: points, nodeOf }, { tees: !room.chain });
  for (const w of walls) w.divider = dividers.has(w.id); // floor on both sides, like the wall of a closet
  const inLoop = new Set(loops.flatMap(l => l.walls));
  const loose = walls.filter(w => !inLoop.has(w.id) && !dividers.has(w.id));
  // A closet can close on its own while the room around it lacks a wall. Then the room's
  // other walls are left over outside the closed part.
  const stray = [...new Set(outside.filter(o => o.length > STUB).map(o => walls.find(w => w.id === o.id).label))];
  const outline = loops.filter(l => l.area > 0), closed = outline.length > 0 && !stray.length;
  const gap = closed ? null : findGap(room);
  if (!closed && survey.source.kind === 'manual') warnings.push(`The room outline is not closed${gap ? `. The last wall ends ${formatFtIn(gap.length)} from where the first one starts` : ''}. Check that each length is on the right wall, or add the missing wall.`);
  else if (!closed && outline.length) warnings.push(`The room outline is not closed. Part of it is, but wall ${stray.join(', ')} ${stray.length > 1 ? 'lead' : 'leads'} outside that part, so a wall may be missing from the scan.`);
  else if (!closed) warnings.push('The room outline is not closed. Some walls are missing from the scan.');
  else if (loose.length) warnings.push(`Not part of the room outline: wall ${loose.map(w => w.label).join(', ')}.`);
  const xs = walls.flatMap(w => [w.a[0], w.b[0]]), zs = walls.flatMap(w => [w.a[1], w.b[1]]);
  return {
    walls, objects, loops, closed, zones: tagged(survey.calcs?.zones ?? []).map(z => { const at = { ...z, points: z.points.map(p => follow(p, ends, walls)) }; return { ...at, outline: zoneOutline(at) }; }), ceiling: survey.calcs?.ceiling ?? null,
    people: named((survey.calcs?.people ?? []).map(p => ({ ...p, point: follow(p.point, ends, walls) }))),
    buffer: (b => (b.on ? b.size : 0))(survey.calcs?.buffer ?? BUFFER), // gaps in coverage this close to a wall are not flagged
    placed: Object.fromEntries(Object.entries(survey.calcs?.placed ?? {}).map(([k, list]) => [k, list.map(p => follow(p, ends, walls))])), edges: loops.flatMap(l => l.edges), ceilingHeight: ceiling, warnings,
    floorArea: closed ? loops.reduce((s, l) => s + l.area, 0) : null,
    bounds: walls.length ? { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) } : null,
  };
}

/** Numbers areas of one kind that have no name, when there are several: VIP 1, VIP 2. */
function tagged(zones) {
  const plain = type => zones.filter(z => z.type === type && !z.name);
  return zones.map(z => (z.name || plain(z.type).length < 2 ? z : { ...z, tag: `${ZONE_TYPES[z.type].name} ${plain(z.type).indexOf(z) + 1}` }));
}
