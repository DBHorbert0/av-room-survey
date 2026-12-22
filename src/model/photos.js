// Which photos a survey has and what they show. The pictures themselves are separate
// JPEG files (see src/files/bundle.js). No interface code.
import { edit } from './survey.js';
import { resolvePins } from './pins.js';

/** Where a photo's file sits beside survey.json. */
export const photoFile = p => `photos/${p.id}.jpg`;

/** list: [{ id, width, height, takenAt }] in pixels. pinId null: a photo of the room in general. */
export const addPhotos = (survey, pinId, list) => edit(survey, s => {
  s.photos.push(...list.map(({ id, width, height, takenAt = null }) => ({ id, pinId, caption: '', width, height, takenAt })));
});
export const setPhoto = (survey, id, { caption, pinId }) => edit(survey, s => Object.assign(s.photos.find(p => p.id === id), { caption, pinId }));
export const removePhoto = (survey, id) => edit(survey, s => { s.photos = s.photos.filter(p => p.id !== id); });

/** Photos numbered in report order: the room first, then item by item. Adds `n` and `pin`. */
export function numberPhotos(survey, room) {
  const pins = resolvePins(survey, room), at = p => pins.findIndex(x => x.id === p.pinId);
  return [...survey.photos].sort((p, q) => at(p) - at(q)).map((p, i) => ({ ...p, n: i + 1, pin: pins[at(p)] ?? null }));
}
