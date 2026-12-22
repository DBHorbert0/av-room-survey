// Which photos a survey has and what they show. The pictures themselves are separate
// JPEG files (see src/files/bundle.js). No interface code.
import { edit } from './survey.js';
import { resolvePins } from './pins.js';

/** Where a photo's file sits beside survey.json. */
export const photoFile = p => `photos/${p.id}.jpg`;

/** list: [{ id, width, height, takenAt }] in pixels. of is what they show: { pinId } or { wallId }, or null for the room in general. */
export const addPhotos = (survey, of, list) => edit(survey, s => {
  s.photos.push(...list.map(({ id, width, height, takenAt = null }) => ({ id, pinId: of?.pinId ?? null, wallId: of?.wallId ?? null, caption: '', width, height, takenAt })));
});
export const setPhoto = (survey, id, { caption, of }) => edit(survey, s => Object.assign(s.photos.find(p => p.id === id), { caption, pinId: of?.pinId ?? null, wallId: of?.wallId ?? null }));
export const removePhoto = (survey, id) => edit(survey, s => { s.photos = s.photos.filter(p => p.id !== id); });

/** Photos numbered in report order: the room, then each wall, then each item. Adds `n`, `pin` and `wall`. */
export function numberPhotos(survey, room) {
  const pins = resolvePins(survey, room), walls = room.walls;
  const wall = p => walls.findIndex(w => w.id === p.wallId), item = p => pins.findIndex(x => x.id === p.pinId);
  const at = p => (item(p) >= 0 ? walls.length + item(p) : wall(p));
  return [...survey.photos].sort((p, q) => at(p) - at(q)).map((p, i) => ({ ...p, n: i + 1, pin: pins[item(p)] ?? null, wall: walls[wall(p)] ?? null }));
}
