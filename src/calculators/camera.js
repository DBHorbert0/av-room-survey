// Camera view of an area. Meters and degrees. No interface code.
//
// SOURCES
//  [A] AFOV = 2 atan(FOV / (2 WD)); 50 mm at 200 mm gives 14.25 deg: Edmund Optics.
//  [B] Pixel density levels from IEC 62676-4:2014 (125 px/m to recognize someone) and 16 cm face width: Axis.
// ASSUMPTIONS
//  Ideal lens without distortion; very wide lenses differ near the edges. [B] is a video surveillance
//  scale. No conferencing standard was found, so it is a reference point, not a requirement.
//  People and furniture blocking the view are not considered.
import { rad, deg, requirePositive } from './units.js';

export const FACE_WIDTH = 0.16; // [B]
export const RECOGNIZE = 125; // [B] pixels per meter

export const verticalFov = (hfov, aspect = 16 / 9) => deg(2 * Math.atan(Math.tan(rad(hfov / 2)) / aspect));

/**
 * Where a point falls in the picture: x and y are 1 at the edges, z is the distance along the lens axis.
 * point: { side, out, up } from the lens: along the wall, out from it, and above it.
 * pan turns toward +side, tilt turns up.
 */
export function project({ side, out, up }, { hfov, pan = 0, tilt = 0, aspect = 16 / 9 }) {
  const p = rad(pan), t = rad(tilt), h = Math.tan(rad(hfov / 2));
  const flat = out * Math.cos(p) + side * Math.sin(p), z = flat * Math.cos(t) + up * Math.sin(t);
  if (z < 0.01) return { x: Infinity, y: Infinity, z };
  return { x: (side * Math.cos(p) - out * Math.sin(p)) / z / h, y: (up * Math.cos(t) - flat * Math.sin(t)) / z / h * aspect, z };
}

/** The same sums as project(), kept flat because a drag repeats them for every seat at every tilt. */
function bestTilt(seats, { ua, ub, hfov, pan }) {
  const p = rad(pan), h = Math.tan(rad(hfov / 2)), v = h / (16 / 9), most = 1 + 1e-6;
  const flat = seats.map((s) => s.out * Math.cos(p) + s.side * Math.sin(p)), across = seats.map((s) => Math.abs(s.side * Math.cos(p) - s.out * Math.sin(p)));
  let best = null;
  for (let t = 15; t >= -60; t--) {
    const c = Math.cos(rad(t)), n = Math.sin(rad(t));
    let seen = 0, worst = 0;
    for (let i = 0; i < flat.length; i++) {
      const za = flat[i] * c + ua * n, zb = flat[i] * c + ub * n, near = Math.min(za, zb);
      const tall = near < 0.01 ? Infinity : Math.max(Math.abs(ua * c - flat[i] * n) / za, Math.abs(ub * c - flat[i] * n) / zb) / v;
      if (tall <= most && across[i] / near / h <= most) seen++;
      worst = Math.max(worst, Math.min(tall, 1e6));
    }
    if (!best || seen > best.seen || (seen === best.seen && worst < best.worst - 1e-9)) best = { t, seen, worst };
  }
  return best.t;
}

/**
 * seats: [{ side, out }]. A seat is in view when the whole span from `low` to `headTop` is in the picture.
 * tilt 'auto' picks the whole degree that shows the most seats, then the one that centers them best.
 */
export function viewArea({ seats, height, headTop, low, hfov, pan = 0, tilt = 'auto', pixels = 1920 }) {
  requirePositive({ height, headTop, hfov, pixels });
  if (!(hfov < 170)) throw new RangeError('The field of view is too wide for this calculation');
  if (!(low < headTop)) throw new RangeError('The top of the head must be above the lowest point to show');
  const at = (t) => {
    const lens = { hfov, pan, tilt: t };
    const each = seats.map((s) => {
      const a = project({ ...s, up: headTop - height }, lens), b = project({ ...s, up: low - height }, lens);
      return { s, z: Math.max(a.z, b.z), wide: Math.max(Math.abs(a.x), Math.abs(b.x)), tall: Math.max(Math.abs(a.y), Math.abs(b.y)) };
    });
    const ok = (v) => v <= 1 + 1e-6;
    return { tilt: t, each, seen: each.filter((e) => ok(e.wide) && ok(e.tall)).length, across: each.filter((e) => ok(e.wide)).length, upDown: each.filter((e) => ok(e.tall)).length, worst: Math.max(...each.map((e) => Math.min(e.tall, 1e6))) };
  };
  const best = at(tilt === 'auto' ? bestTilt(seats, { ua: headTop - height, ub: low - height, hfov, pan }) : tilt);
  const { each } = best, n = seats.length, widest = Math.max(...each.map((e) => e.wide)), far = Math.max(...each.map((e) => e.z));
  const density = far > 0.01 ? pixels / (2 * far * Math.tan(rad(hfov / 2))) : null;
  return {
    tilt: best.tilt, seen: best.seen / n, across: best.across / n, upDown: best.upDown / n,
    neededHfov: Number.isFinite(widest) ? deg(2 * Math.atan(widest * Math.tan(rad(hfov / 2)))) : null,
    verticalFov: verticalFov(hfov), density, facePixels: density && density * FACE_WIDTH,
    missed: each.filter((e) => e.wide > 1 + 1e-6 || e.tall > 1 + 1e-6).map((e) => e.s),
  };
}
