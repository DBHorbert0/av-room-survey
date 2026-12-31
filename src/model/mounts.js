// Where a display or camera is held. On a wall it has a wall and a distance along it. On the ceiling, a table or a
// cart it has a point on the plan and a direction it faces. No interface code.
import { isDisplay, isCamera } from './kinds.js';

export const FREE = ['ceiling', 'table', 'cart'];
/** The choices away from the walls: [key, name]. */
export const STANDS = { display: [['ceiling', 'Hung from the ceiling'], ['cart', 'On a cart or stand']], camera: [['ceiling', 'On the ceiling'], ['table', 'On a table'], ['cart', 'On a cart or tripod']] };
export const MOUNT_NAMES = { ceiling: 'Ceiling', table: 'Table', cart: 'Cart or stand' };

export const mountOf = (survey, kind) => survey.calcs?.[kind]?.mount ?? (isDisplay(kind) ? 'wall' : kind.startsWith('camera') ? 'above' : 'wall');
export const isFree = (survey, kind) => (isDisplay(kind) || isCamera(kind)) && FREE.includes(mountOf(survey, kind));

/** Degrees clockwise from the top of the plan, for a direction on it, and back. */
export const angleOf = d => (Math.atan2(d[0], -d[1]) * 180 / Math.PI + 360) % 360;
export const facingOf = angle => { const a = angle * Math.PI / 180; return [Math.sin(a), -Math.cos(a)]; };
/** A stand-in for the wall behind something that stands free: one point and the direction it faces. All the sums for walls work on it. */
export function stand(p, angle, mount) {
  const f = facingOf(angle);
  return { id: null, label: null, mount, a: p, b: p, u: [f[1], -f[0]], out: [-f[0], -f[1]], length: 0, openings: [] };
}
