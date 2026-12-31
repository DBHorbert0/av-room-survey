// Speaker and microphone layouts for a listening area of any shape. Meters. No interface code.
// An area is { points, flags?, grid, inside, bounds, size }: `points` samples it, edges included, so distances
// and coverage are measured on the shape itself and not on a rectangle around it. Coverage is judged on `flags`, the
// points left after a buffer along the walls. Layouts are worked out for all of it.
// This is design-intent geometry, not acoustic prediction.
import { coverageDiameter, maxSpacing, LEVEL_TABLE, DEFAULTS as SPK } from './speakers.js';
import { DEFAULTS as MIC } from './microphones.js';
import { requirePositive } from './units.js';

const LIMIT = 1500; // layouts larger than this are a typing error, not a room

/** inside([x, z]) says whether a point counts. rim: points along its edge, already known to count. */
export function sampleArea(bounds, inside, rim = []) {
  const { minX, maxX, minZ, maxZ } = bounds, w = maxX - minX, d = maxZ - minZ, step = Math.max(w, d, 0.5) / 60, grid = [];
  const nx = Math.max(1, Math.round(w / step)), nz = Math.max(1, Math.round(d / step));
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const p = [minX + (i + 0.5) * w / nx, minZ + (j + 0.5) * d / nz];
    if (inside(p)) grid.push(p);
  }
  if (!grid.length) throw new RangeError('No part of the area is inside the room. Move or draw it again');
  const points = [...grid, ...rim], xs = points.map((p) => p[0]), zs = points.map((p) => p[1]);
  return { points, grid, inside, size: grid.length * (w / nx) * (d / nz), bounds: { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) } };
}
const dist2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
const nearest = (p, list) => { let n = 0, best = Infinity; list.forEach((q, i) => { const v = dist2(p, q); if (v < best) { best = v; n = i; } }); return [n, best]; };

/** A regular grid over the area's bounds, less the places that serve none of it. A place outside the area moves in. */
function place(area, nx, nz, hex) {
  const { minX, maxX, minZ, maxZ } = area.bounds, sx = (maxX - minX) / nx, sz = (maxZ - minZ) / nz, all = [];
  for (let j = 0; j < nz; j++) {
    const start = hex && nz > 1 ? (j % 2 ? 0.75 : 0.25) : 0.5;
    for (let i = 0; i < nx; i++) all.push([minX + (i + start) * sx, minZ + (j + 0.5) * sz]);
  }
  const own = all.map(() => []);
  for (const p of area.grid) own[nearest(p, all)[0]].push(p);
  return all.flatMap((q, i) => {
    if (!own[i].length) return [];
    if (area.inside(q)) return [q];
    const c = [0, 1].map((k) => own[i].reduce((s, p) => s + p[k], 0) / own[i].length);
    return [own[i][nearest(c, own[i])[0]]];
  });
}
/** Moves places to where the ceiling allows them, clear of each other. Two that land together become one. */
function land(list, align, have = []) {
  if (!align) return list;
  const out = [], all = () => [...have, ...out], twin = (p) => all().some((q) => dist2(p, q) < 0.01);
  for (const p of list) if (!twin(align(p, []))) { const at = align(p, all()); if (!twin(at)) out.push(at); }
  return out;
}
/** Takes out places the rest can do without, so a slanted or round edge does not add extras. */
function prune(list, ok, keep = []) {
  for (let i = list.length - 1; i >= 0 && list.length > 1; i--) {
    if (keep.includes(list[i])) continue;
    const rest = list.filter((_, k) => k !== i);
    if (ok(rest)) list = rest;
  }
  return list;
}
const covered = (points, list, r) => points.filter((p) => nearest(p, list)[1] <= (r + 1e-6) ** 2).length / points.length;
const n = (len, max) => Math.max(1, Math.ceil(len / max - 1e-6));

export function speakersInArea(area, { speakerHeight, earHeight = SPK.earHeight, coverageAngle = SPK.coverageAngle, pattern = SPK.pattern, density = SPK.density, focus = [], align = null }) {
  const diameter = coverageDiameter({ speakerHeight, earHeight, coverageAngle }), s = maxSpacing(diameter, pattern, density), r = diameter / 2;
  const { minX, maxX, minZ, maxZ } = area.bounds, hex = pattern === 'hex';
  const nx0 = n(maxX - minX, s), nz0 = n(maxZ - minZ, hex ? s * Math.sqrt(3) / 2 : s);
  if (nx0 * nz0 > LIMIT) throw new RangeError('This needs too many speakers to lay out. Check the heights and the angle');
  const tries = [];
  for (let a = 0; a <= 3; a++) for (let b = 0; b <= 3; b++) tries.push([nx0 + a, nz0 + b]);
  tries.sort((p, q) => p[0] * p[1] - q[0] * q[1]);
  let best = null;
  for (const [nx, nz] of tries) {
    const positions = land(place(area, nx, nz, hex), align), share = covered(area.points, positions, r);
    if (!best || share > best.covered + 1e-9) best = { positions, covered: share, spacingX: (maxX - minX) / nx, spacingZ: (maxZ - minZ) / nz, columns: nx, rows: nz };
    if (density === 'edge' || share >= 0.99) break;
  }
  // Someone important sits near the middle of a speaker's coverage, where it is most even.
  const kept = land(focus.filter((p) => area.inside(p) && nearest(p, best.positions)[1] > (r / 2) ** 2), align, best.positions);
  best.positions = [...best.positions, ...kept];
  if (density === 'minimum' && best.covered >= 0.99 && best.positions.length < 150) {
    best.positions = prune(best.positions, (list) => covered(area.points, list, r) >= best.covered - 0.001, kept);
    best.covered = covered(area.points, best.positions, r);
  }
  best.covered = covered(area.flags ?? area.points, best.positions, r);
  const warnings = [], [levelGainDb, levelVariationDb] = LEVEL_TABLE[pattern][density];
  if (coverageAngle > 120) warnings.push('Above 120 degrees the level at the edge of each circle drops by more than 6 dB. Use the listening-plane angle from the data sheet.');
  if (density === 'edge') warnings.push('Edge to edge leaves gaps between circles by design.');
  else if (best.covered < 0.99) warnings.push('Part of the area is outside every coverage circle.');
  return { ...best, count: best.positions.length, diameter, maxSpacing: s, levelGainDb, levelVariationDb, warnings };
}

/** The same results for speakers someone placed by hand. */
export function speakersAt(area, positions, { speakerHeight, earHeight = SPK.earHeight, coverageAngle = SPK.coverageAngle }) {
  const diameter = coverageDiameter({ speakerHeight, earHeight, coverageAngle }), share = covered(area.flags ?? area.points, positions, diameter / 2);
  return { positions, count: positions.length, diameter, covered: share, warnings: share < 0.99 ? ['Part of the area is outside every coverage circle.'] : [] };
}

export function arraysAt(area, positions, { micHeight, mouthHeight = MIC.mouthHeight, maxTalkerDistance = MIC.maxTalkerDistance }) {
  requirePositive({ micHeight, mouthHeight, maxTalkerDistance });
  if (micHeight <= mouthHeight) throw new RangeError('The microphone must be above the talkers');
  const drop = micHeight - mouthHeight, reach = Math.sqrt(Math.max(0, maxTalkerDistance ** 2 - drop ** 2)), warnings = [];
  const farthest = positions.length ? Math.hypot(Math.sqrt(Math.max(...area.points.map((p) => nearest(p, positions)[1]))), drop) : null;
  if (farthest == null || covered(area.flags ?? area.points, positions, reach) < 1) warnings.push('Some talkers are beyond the distance limit.');
  if (micHeight > MIC.maxMountHeight + 0.01) warnings.push('Mounted above 12 ft, the height Shure gives for most rooms. Consider hanging the microphone lower.');
  return { positions, count: positions.length, farthest, reach, drop, warnings };
}

/** Fewest ceiling arrays that keep every talker in the area within maxTalkerDistance, mouth to microphone. */
export function arraysInArea(area, { micHeight, mouthHeight = MIC.mouthHeight, maxTalkerDistance = MIC.maxTalkerDistance, align = null }) {
  requirePositive({ micHeight, mouthHeight, maxTalkerDistance });
  if (micHeight <= mouthHeight) throw new RangeError('The microphone must be above the talkers');
  const drop = micHeight - mouthHeight, warnings = [];
  if (micHeight > MIC.maxMountHeight + 0.01) warnings.push('Mounted above 12 ft, the height Shure gives for most rooms. Consider hanging the microphone lower.');
  if (drop >= maxTalkerDistance * 0.98) return { count: null, positions: [], farthest: null, reach: 0, drop, warnings: [...warnings, 'At this height every talker is beyond the distance limit. Consider hung or table microphones.'] };
  const r = Math.sqrt(maxTalkerDistance ** 2 - drop ** 2), { minX, maxX, minZ, maxZ } = area.bounds, w = maxX - minX, d = maxZ - minZ;
  const kx = Math.ceil(w / r) + 1, kz = Math.ceil(d / r) + 1, least = area.size / (Math.PI * r * r);
  if (kx * kz > LIMIT) throw new RangeError('This needs too many microphones to lay out. Check the heights and the distance limit');
  const tries = [];
  for (let a = 1; a <= kx; a++) for (let b = 1; b <= kz; b++) if (a * b >= least - 1) tries.push([a, b, Math.hypot(w / a, d / b)]);
  tries.sort((p, q) => p[0] * p[1] - q[0] * q[1] || p[2] - q[2]);
  const reachOf = (list) => { let m = 0; for (const p of area.points) { m = Math.max(m, nearest(p, list)[1]); if (m > r * r + 1e-6) return Infinity; } return Math.sqrt(m); };
  for (const [a, b] of tries) {
    const positions = land(place(area, a, b, false), align), reach = reachOf(positions);
    if (reach === Infinity) continue;
    return { count: positions.length, positions, farthest: Math.hypot(reach, drop), reach: r, drop, warnings };
  }
  return { count: null, positions: [], farthest: null, reach: r, drop, warnings: [...warnings, 'No layout keeps every talker within the limit.'] };
}
