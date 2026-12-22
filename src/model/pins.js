// Site items recorded by hand: power, data, blocking and so on. No interface code.
// A pin is stored relative to a wall, so it moves when that wall is corrected.
import { entered, valueOf, statusOf } from './dimension.js';
import { formatFtIn } from './units.js';
import { insideWalls } from './geometry.js';
import { edit, newId } from './survey.js';
import { PIN_KINDS } from './pin-kinds.js';

/**
 * Adds a pin, or replaces the one with this id. Lengths are meters or null when not measured:
 *   along:  from the wall's left corner, seen from inside
 *   away:   from the wall's face into the room (floor and ceiling pins)
 *   height: above the floor
 */
export const savePin = (survey, id, { kind, place, wallId = null, along = null, away = null, height = null, details = '', followUp = false, verified = false }) => edit(survey, s => {
  const old = s.pins.find(p => p.id === id), d = m => entered(m, verified && m != null), onWall = place !== 'room';
  const pin = {
    id: old?.id ?? newId('pin'), kind, label: old?.kind === kind ? old.label : nextLabel(s.pins, kind), place,
    wallId: onWall ? wallId : null, along: d(onWall ? along : null),
    away: d(place === 'floor' || place === 'ceiling' ? away : null), height: d(place === 'floor' ? null : height),
    details, followUp,
  };
  if (old) s.pins[s.pins.indexOf(old)] = pin; else s.pins.push(pin);
  s.noneFound = (s.noneFound ?? []).filter(k => k !== kind);
});

// Tags are never reused or shifted while a higher one exists, so notes made on site stay right.
function nextLabel(pins, kind) {
  const { prefix } = PIN_KINDS[kind];
  return prefix + (Math.max(0, ...pins.filter(p => p.kind === kind).map(p => +p.label.slice(prefix.length) || 0)) + 1);
}

export const removePin = (survey, id) => edit(survey, s => {
  s.pins = s.pins.filter(p => p.id !== id);
  for (const p of s.photos) if (p.pinId === id) p.pinId = null; // its photos stay, as photos of the room
});

/** Records that someone looked for this kind and there was none, which is not the same as not looking. */
export const setNoneFound = (survey, kind, on) => edit(survey, s => {
  s.noneFound = (s.noneFound ?? []).filter(k => k !== kind);
  if (on) s.noneFound.push(kind);
});

/** 'recorded' | 'none' | 'unchecked' */
export const kindStatus = (survey, kind) =>
  survey.pins.some(p => p.kind === kind) ? 'recorded' : survey.noneFound?.includes(kind) ? 'none' : 'unchecked';

/**
 * Pins in report order against final walls: adds `wall`, `point` on the plan
 * ([x, z], or null when the position was not measured) and `problem` text or null.
 */
export function resolvePins(survey, room) {
  const order = Object.keys(PIN_KINDS);
  return [...survey.pins].sort((p, q) => order.indexOf(p.kind) - order.indexOf(q.kind)).map(p => {
    const wall = room.walls.find(w => w.id === p.wallId) ?? null;
    const along = valueOf(p.along), away = p.place === 'wall' ? 0 : valueOf(p.away), height = valueOf(p.height);
    const point = wall && along != null && away != null
      ? [0, 1].map(k => wall.a[k] + wall.u[k] * along - wall.out[k] * away) : null;
    const top = wall && p.place === 'wall' ? wall.height : room.ceilingHeight;
    let problem = null;
    if (wall && along > wall.length + 0.02) problem = `${p.label} is ${formatFtIn(along)} along wall ${wall.label}, which is only ${formatFtIn(wall.length)} long.`;
    else if (point && away > 0.02 && room.closed && !insideWalls(point, room.walls)) problem = `${p.label} is outside the room outline.`;
    // The ceiling itself may sit higher than the scan says, for example an open deck.
    else if (p.kind !== 'ceiling' && height > top + 0.02) problem = `${p.label} is ${formatFtIn(height)} up, above the ${formatFtIn(top)} ${p.place === 'wall' ? 'wall' : 'ceiling'}.`;
    return { ...p, wall, point, problem };
  });
}

/** Where a resolved pin is, in words. text(dimension) formats one length. */
export function pinLocation(p, text) {
  if (p.place === 'room') return 'Whole room';
  const on = { wall: '', floor: 'Floor, ', ceiling: 'Ceiling, ' }[p.place], name = p.wall ? `wall ${p.wall.label}` : 'no wall chosen';
  const cap = s => s[0].toUpperCase() + s.slice(1), has = d => statusOf(d) !== 'missing';
  if (p.place === 'wall') return cap(`${name}, ${has(p.along) ? `${text(p.along)} from left corner` : 'position not measured'}`);
  if (!has(p.along) && !has(p.away)) return `${on}near ${name}, position not measured`;
  return `${on}${has(p.away) ? text(p.away) : 'unmeasured distance'} out from ${name}, ${has(p.along) ? `${text(p.along)} from its left corner` : 'distance along it not measured'}`;
}
