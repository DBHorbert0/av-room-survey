// Displays and cameras can be there more than once. The first of a kind keeps the plain name, the others get a
// number: display, display2, display3. calcs.extra lists the ones someone added. No interface code.
export const NAMES = { display: 'Display', camera: 'Room camera', vipcam: 'VIP camera', prescam: 'Presenter camera' };
export const CAMERAS = ['camera', 'vipcam', 'prescam'];
const ALWAYS = ['display', 'camera']; // there from the start, the other kinds are added
const MOST = 12;

export const baseOf = kind => kind.replace(/\d+$/, '');
export const isDisplay = kind => baseOf(kind) === 'display';
export const isCamera = kind => CAMERAS.includes(baseOf(kind));
export const suffix = kind => kind.slice(baseOf(kind).length);
const number = kind => +suffix(kind) || 1;
export const validItem = kind => typeof kind === 'string' && /^(display|camera|vipcam|prescam)([2-9]|1[0-2])?$/.test(kind) && !ALWAYS.includes(kind);

/** All of one kind, in order. */
export const siblings = (survey, base) => [...(ALWAYS.includes(base) ? [base] : []), ...(survey.calcs?.extra ?? []).filter(k => baseOf(k) === base).sort((a, b) => number(a) - number(b))];
/** The name for one more, or null when there are enough. */
export function nextItem(survey, base) {
  const have = siblings(survey, base);
  return Array.from({ length: MOST }, (_, i) => (i ? `${base}${i + 1}` : base)).find(k => !have.includes(k)) ?? null;
}
/** Display, or Display 2 when there are several. */
export function itemName(survey, kind) {
  const base = baseOf(kind), list = siblings(survey, base);
  return list.length > 1 ? `${NAMES[base]} ${list.indexOf(kind) + 1}` : NAMES[base];
}
/** What a display shows. Displays with the same letter mirror each other. */
export const CONTENTS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const contentOf = (survey, kind) => survey.calcs?.[kind]?.content ?? 'A';

/** Each display and camera can be hidden on the plan, as can a camera's view (fov:camera) and the display coverage (cover). */
export const isHidden = (survey, key) => !!survey.calcs?.hidden?.includes(key);
/** Displays and cameras that are selected and moved together. */
export const groupOf = (survey, kind) => survey.calcs?.groups?.find(g => g.kinds.includes(kind)) ?? null;
