// People at an exact spot on the plan: who they are, how they are held up, and what they look at. No interface code.
// calcs.people: [{ id, type, point, look?, standing? }]. look is left out for the usual one, or is 'camera' (whichever
// camera is being previewed), the name of a display or camera, or the id of another person.
import { baseOf, isDisplay, isCamera } from './kinds.js';

export const PEOPLE = {
  vip: { name: 'VIP', color: '#b45309', about: 'Seated. Checked like a small VIP area.' },
  presenter: { name: 'Presenter', color: '#6a4bb5', about: 'Standing. Checked like a small presenter area.' },
  attendee: { name: 'Attendee', color: '#5b6065', about: 'Seated. Only shown on the plan and in camera previews.' },
};
const FT = 0.3048, AROUND = 0.3; // someone counts as an area this far around them
export const isStanding = p => p.standing ?? p.type === 'presenter';
/** Top of the head: 6 ft standing, 4 ft 9 in seated, like the cameras assume. */
export const headOf = p => (isStanding(p) ? 6 : 4.75) * FT;

/** Adds a name to each: VIP, or VIP 1 when there are several. */
export const named = list => list.map(p => { const same = list.filter(q => q.type === p.type); return { ...p, name: PEOPLE[p.type].name + (same.length > 1 ? ` ${same.indexOf(p) + 1}` : '') }; });
/** Stands in for an area around one person, for the calculators. */
export function spotZone(p) {
  const outline = Array.from({ length: 24 }, (_, i) => [p.point[0] + AROUND * Math.cos(i * Math.PI / 12), p.point[1] + AROUND * Math.sin(i * Math.PI / 12)]);
  return { id: p.id, type: p.type, tag: p.name, shape: 'circle', radius: AROUND, points: [p.point], outline, buffer: 0, person: true };
}

const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const middle = pts => [0, 1].map(k => (Math.min(...pts.map(p => p[k])) + Math.max(...pts.map(p => p[k]))) / 2);
/** The middle of whoever a presenter talks to: attendee and VIP areas, else the people placed, else the room. */
export function audience(room) {
  const areas = room.zones.filter(z => z.type === 'attendee' || z.type === 'vip').flatMap(z => z.outline), seats = room.people.filter(p => p.type !== 'presenter').map(p => p.point), b = room.bounds;
  return middle(areas.length ? areas : seats.length ? seats : [[b.minX, b.minZ], [b.maxX, b.maxZ]]);
}
/**
 * The point on the plan someone looks at. all: calculator results. eye: the camera being previewed, as a plan point, or null.
 * What was picked can be gone by now. Then the usual one holds: the audience for a presenter, the nearest display for the rest.
 */
export function lookPoint(p, room, all, eye = null) {
  const at = k => all[k]?.result?.center, near = test => Object.keys(all).filter(k => test(k) && at(k)).map(at).sort((a, b) => gap(a, p.point) - gap(b, p.point))[0];
  if (p.look === 'camera') return eye ?? near(k => baseOf(k) === { vip: 'vipcam', presenter: 'prescam' }[p.type]) ?? near(isCamera) ?? audience(room);
  const other = room.people.find(q => q.id === p.look && q.id !== p.id)?.point ?? (p.look && at(p.look));
  return other ?? (p.type === 'presenter' ? audience(room) : near(isDisplay) ?? audience(room));
}
/** Says what is wrong with the people in a file, or null. */
export function peopleProblem(list) {
  const ok = p => p && /^p\d+$/.test(p.id) && Object.hasOwn(PEOPLE, p.type) && Array.isArray(p.point) && p.point.length === 2 && p.point.every(Number.isFinite) && (p.look == null || typeof p.look === 'string') && (p.standing == null || typeof p.standing === 'boolean');
  return Array.isArray(list) && list.every(ok) && new Set(list.map(p => p.id)).size === list.length ? null : 'people';
}
