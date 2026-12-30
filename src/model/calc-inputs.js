// The inputs each calculator takes: how they are asked for, checked and defaulted. No interface code.
// advanced: shown under Advanced in the form.
// auto: used when empty, read from the survey. default: a starting value, in meters for lengths.
const FT = 0.3048;
const area = { key: 'whole', type: 'choice', label: 'Area to use', options: [[false, 'The area drawn on the plan'], [true, 'The whole room']], default: false };
const only = (key, value) => v => v[key] === value;

export const CALC_INPUTS = {
  display: [
    { key: 'method', type: 'choice', label: 'Sizing method', default: 'ratio', options: [['ratio', '4/6/8 rule (by use)'], ['bdm', 'DISCAS basic (text height)'], ['adm', 'DISCAS analytical (pixel detail)'], ['desktop', 'Desktop equivalent'], ['angle', '30 degree video view']] },
    { key: 'ratio', type: 'choice', label: 'What it is used for', default: 6, options: [[8, 'Passive: video, large slides (8x)'], [6, 'Basic: meetings, presentations (6x)'], [4, 'Analytical: drawings, spreadsheets (4x)']], when: only('method', 'ratio') },
    { key: 'elementHeightPct', type: 'choice', label: 'Text height, share of image height', default: 3, options: [[2, '2%'], [2.5, '2.5%'], [3, '3%'], [3.5, '3.5%'], [4, '4%']], when: only('method', 'bdm') },
    { key: 'verticalPixels', type: 'choice', label: 'Display resolution', default: 2160, options: [[1080, '1080p'], [2160, '4K']], when: only('method', 'adm') },
    { key: 'desktopIn', type: 'choice', label: 'Should look at least as large as', default: 21, options: [[21, 'A 21" monitor at 28"'], [18, 'An 18" monitor at 28" (bare minimum)']], when: only('method', 'desktop') },
    { key: 'panelIn', type: 'choice', label: 'Panel to check', default: null, options: [[null, 'Smallest that works'], ...[43, 50, 55, 65, 75, 86, 98, 110].map(n => [n, `${n}"`])] },
    area,
    { key: 'wallId', type: 'wall', label: 'Display wall', auto: true },
    { key: 'along', type: 'length', label: 'Left corner of that wall to the middle of the display', auto: true },
    { key: 'farthest', type: 'length', label: 'Farthest viewer', auto: true },
    { key: 'imageBottom', type: 'length', label: 'Floor to bottom of image', default: 40 * 0.0254 },
    { key: 'eyeHeight', type: 'length', label: 'Seated eye height', default: 4 * FT },
  ],
  speakers: [
    area,
    { key: 'speakerHeight', type: 'length', label: 'Speaker height above floor', auto: true },
    { key: 'earHeight', type: 'length', label: 'Listener ear height', default: 3.5 * FT },
    { key: 'coverageAngle', type: 'choice', label: 'Speaker coverage angle', default: 90, options: [60, 70, 80, 90, 100, 110, 120, 130, 140, 150].map(n => [n, `${n} degrees`]) },
    { key: 'density', type: 'choice', label: 'Overlap', default: 'minimum', options: [['edge', 'Edge to edge'], ['minimum', 'Minimum overlap'], ['full', 'Full overlap']] },
    { key: 'pattern', type: 'choice', label: 'Layout', default: 'square', options: [['square', 'Square'], ['hex', 'Hexagonal']] },
  ],
  arrays: [
    area,
    { key: 'micHeight', type: 'length', label: 'Microphone height above floor', auto: true },
    { key: 'mouthHeight', type: 'length', label: 'Talker mouth height', default: 4 * FT },
    { key: 'maxTalkerDistance', type: 'length', label: 'Farthest talker allowed, mouth to microphone', default: 13 * FT },
  ],
  table: [
    { key: 'tableLength', type: 'length', label: 'Table length', auto: true },
    { key: 'tableWidth', type: 'length', label: 'Table width', auto: true },
    { key: 'pickupRadius', type: 'length', label: 'Pickup radius, microphone to talker', default: 1.5 },
    { key: 'seatSetback', type: 'length', label: 'Table edge to talker', default: 1 * FT },
  ],
  camera: [
    { key: 'hfov', type: 'choice', label: 'Horizontal field of view', default: 80, options: Array.from({ length: 23 }, (_, i) => [30 + i * 5, `${30 + i * 5} degrees`]) },
    { key: 'pixels', type: 'choice', label: 'Picture sent to the far end', default: 1920, options: [[1280, '720p'], [1920, '1080p'], [3840, '4K']] },
    area,
    { key: 'wallId', type: 'wall', label: 'Camera wall', auto: true },
    { key: 'along', type: 'length', label: 'Left corner of that wall to the camera', auto: true },
    { key: 'height', type: 'length', label: 'Lens height above floor', auto: true, advanced: true },
    { key: 'tilt', type: 'choice', label: 'Tilt', default: 'auto', advanced: true, options: [['auto', 'Best tilt, worked out for me'], ...Array.from({ length: 23 }, (_, i) => 10 - i * 2.5).map(t => [t, t ? `${Math.abs(t)} degrees ${t > 0 ? 'up' : 'down'}` : 'Level'])] },
    { key: 'pan', type: 'choice', label: 'Aim', default: 0, advanced: true, options: [['auto', 'At the middle of the area'], [0, 'Straight out from the wall'], ...[10, 20, 30, 40, 50, 60].flatMap(p => [[-p, `${p} degrees toward the left corner`], [p, `${p} degrees toward the right corner`]])] },
    { key: 'headTop', type: 'length', label: 'Highest point to show, top of head', default: 4.75 * FT, advanced: true },
    { key: 'low', type: 'length', label: 'Lowest point to show, table top', default: 2.5 * FT, advanced: true },
  ],
};

/** Says what is wrong with a file's calculator settings, or null. */
export function calcProblem(c, walls) {
  if (c == null) return null;
  if (typeof c !== 'object' || Array.isArray(c)) return 'calculator settings';
  const num = x => typeof x === 'number' && Number.isFinite(x);
  if (c.area != null && !(Array.isArray(c.area) && c.area.length > 2 && c.area.every(p => Array.isArray(p) && p.length === 2 && p.every(num)))) return 'listening area';
  if (c.report != null && !(Array.isArray(c.report) && c.report.every(k => Object.hasOwn(CALC_INPUTS, k)))) return 'calculator list';
  for (const [kind, inputs] of Object.entries(CALC_INPUTS)) {
    const own = c[kind];
    if (own == null) continue;
    if (typeof own !== 'object') return `${kind} calculator`;
    for (const i of inputs) {
      const v = own[i.key];
      if (v == null) continue;
      if (i.type === 'length' ? !(num(v) && v >= 0 && v < 400) : i.type === 'choice' ? !i.options.some(o => o[0] === v) : typeof v !== 'string') return `${kind} calculator, ${i.key}`;
      if (i.type === 'wall' && !walls.some(w => w.id === v)) delete own[i.key]; // that wall is gone
    }
  }
  return null;
}
