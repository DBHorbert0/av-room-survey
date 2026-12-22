// Turns a survey into final geometry with every entered dimension applied.
// Drawings, calculators, the 3D view and AR should all read this result, never
// the raw survey. No interface code.
import { valueOf } from './dimension.js';
import { wallEnds } from './survey.js';
import { sub, len, solveCorners, traceLoops } from './geometry.js';
import { formatFtIn } from './units.js';

/**
 * -> { walls, objects, loops, closed, floorArea, ceilingHeight, bounds, warnings }
 * Each wall runs a -> b, left to right as seen from inside; `out` points away
 * from the room. Opening x0/x1 are meters from the wall's left corner.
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
    const p = [o.position[0], o.position[2]];
    let W = 0, dx = 0, dz = 0;
    ends.forEach((e, i) => {
      const d = sub(e.b, e.a), t = Math.max(0, Math.min(1, ((p[0] - e.a[0]) * d[0] + (p[1] - e.a[1]) * d[1]) / (d[0] ** 2 + d[1] ** 2)));
      const q = [e.a[0] + d[0] * t, e.a[1] + d[1] * t], k = 1 / (len(sub(p, q)) ** 2 + 1e-4), w = walls[i];
      W += k;
      dx += k * ((w.a[0] - e.a[0]) * (1 - t) + (w.b[0] - e.b[0]) * t);
      dz += k * ((w.a[1] - e.a[1]) * (1 - t) + (w.b[1] - e.b[1]) * t);
    });
    return {
      id: o.id, kind: o.kind, label: o.label, axis: o.axis, dims: o,
      center: W ? [p[0] + dx / W, p[1] + dz / W] : p,
      bottom: Math.max(0, o.position[1] - (o.height.scanned ?? valueOf(o.height)) / 2),
      width: valueOf(o.width), depth: valueOf(o.depth), height: valueOf(o.height),
    };
  });

  const loops = traceLoops(walls, nodeOf);
  const outline = loops.filter(l => l.area > 0), closed = outline.length > 0;
  const inLoop = new Set(loops.flatMap(l => l.walls));
  const loose = walls.filter(w => !inLoop.has(w.id));
  if (!closed) warnings.push('The room outline is not closed. Some walls are missing from the scan.');
  else if (loose.length) warnings.push(`Not part of the room outline: wall ${loose.map(w => w.label).join(', ')}.`);
  const xs = walls.flatMap(w => [w.a[0], w.b[0]]), zs = walls.flatMap(w => [w.a[1], w.b[1]]);
  return {
    walls, objects, loops, closed, ceilingHeight: ceiling, warnings,
    floorArea: closed ? loops.reduce((s, l) => s + l.area, 0) : null,
    bounds: walls.length ? { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) } : null,
  };
}
