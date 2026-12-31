// Shot sizes and zoom for one camera. Meters and degrees. No interface code.
// Sources:
//  [A] Shot names and framing: StudioBinder, "Types of camera shots" (medium close-up: chest up; full shot: head to toe).
//      The heights in feet are choices made with the user, not published figures.
//  [B] Zoom is a ratio of picture widths, so angle = 2 atan(tan(widest / 2) / zoom). Checked against the
//      Q-SYS PTZ-12x72 (72.5 degrees, 12x, 6.9 degrees) and PTZ-20x60 (60.7 degrees, 20x, 3.36 degrees).
//  [C] Digital zoom crops the sensor. A sensor twice as wide as the output can crop to 2x and still fill it with
//      real pixels, although it has 4x the pixels in all.
import { M_PER_FT as FT, requirePositive } from './units.js';

const half = a => Math.tan(a * Math.PI / 360), angle = t => Math.atan(t) * 360 / Math.PI;
export const OUTPUT = 1920, FLOOR = 960; // pixels across: a 1080p picture, and the softest one worth showing
export const SHOTS = {
  medium: { name: 'Medium close-up', about: 'chest up' },
  full: { name: 'Full shot', about: 'head to toe' },
};
/** The picture a shot asks for, for someone whose head tops out at headTop. -> { top, bottom, width } heights above floor */
export function shotFrame(shot, headTop) {
  const top = headTop + (shot === 'full' ? 0.5 : 0.25) * FT, bottom = shot === 'full' ? -0.5 * FT : top - 2.25 * FT;
  return { top, bottom, width: (top - bottom) * 16 / 9 };
}

/** Where an operator would point: headroom of a medium close-up when tight, the middle of a full shot when wide. height: of the picture. */
export function viewMiddle(height, headTop) {
  const m = shotFrame('medium', headTop), f = shotFrame('full', headTop), a = m.top - m.bottom, b = f.top - f.bottom, t = Math.max(0, Math.min(1, (height - a) / (b - a)));
  const tight = headTop + 0.25 * FT * Math.min(1, height / a) - Math.min(height, a) / 2;
  return tight + ((f.top + f.bottom) / 2 - tight) * t;
}

/**
 * wide: widest horizontal view. optical: zoom from the data sheet. tele: narrowest view, when the sheet gives it.
 * sensor: pixels across. -> steps from 1x: optical, then digital while the picture keeps 1080p, then most, where it goes soft.
 */
export function zoomRange({ wide, optical, tele = null, sensor = OUTPUT }) {
  requirePositive({ wide, optical, sensor });
  if (!(wide < 170) || optical < 1) throw new RangeError('Check the camera\'s widest view and optical zoom');
  if (tele != null && tele > wide) throw new RangeError('The narrowest view must be smaller than the widest');
  const o = tele ? half(wide) / half(tele) : optical, crop = Math.max(1, sensor / OUTPUT);
  return { wide, sensor, optical: o, digital: crop, clean: o * crop, most: o * Math.max(crop, sensor / FLOOR) };
}
export const zoomAngle = (range, zoom) => angle(half(range.wide) / zoom);
export const angleZoom = (range, hfov) => half(range.wide) / half(hfov);
/** Real sensor pixels across the picture, before it is scaled to the output. */
export const realPixels = (range, zoom) => range.sensor / Math.max(1, zoom / range.optical);
/** optical | digital (still 1080p) | soft */
export const zoomKind = (range, zoom) => (zoom <= range.optical * 1.001 ? 'optical' : zoom <= range.clean * 1.001 ? 'digital' : 'soft');
export const zoomFor = (range, width, distance) => 2 * distance * half(range.wide) / width;

/**
 * Can the camera frame this shot anywhere between the nearest and farthest person?
 * -> { zoom: needed at the far one, how: optical | digital | soft, fits: the near one is not too close, ok, reach, closest }
 */
export function checkShot(range, shot, headTop, { near, far, lens }) {
  const f = shotFrame(shot, headTop), up = (f.top + f.bottom) / 2 - lens, line = d => Math.hypot(d, up);
  const zoom = zoomFor(range, f.width, line(far)), at = z => f.width * z / (2 * half(range.wide)), fits = zoomFor(range, f.width, line(near)) >= 0.999, how = zoomKind(range, zoom);
  return { shot, zoom, how, fits, ok: how !== 'soft' && fits, reach: at(range.clean), opticalReach: at(range.optical), closest: at(1) };
}
