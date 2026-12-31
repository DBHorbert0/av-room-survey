// The inputs each calculator takes: how they are asked for, checked and defaulted. No interface code.
// advanced: shown under Advanced in the form.
// auto: used when empty, read from the survey. default: a starting value, in meters for lengths. type 'number' keeps its own unit.
import { zoneProblem } from './zones.js';
import { ceilingProblem } from './ceiling.js';
import { baseOf, validItem, CONTENTS } from './kinds.js';
import { FREE, STANDS } from './mounts.js';
import { peopleProblem } from './people.js';
const FT = 0.3048;
const area = { key: 'whole', type: 'choice', label: 'Area to use', options: [[false, 'The areas drawn on the plan'], [true, 'The whole room']], default: false };
const only = (key, value) => v => v[key] === value, fixed = v => !FREE.includes(v.mount), loose = v => FREE.includes(v.mount);
const FACING = { key: 'facing', type: 'number', label: 'Direction it faces, clockwise from the top of the plan', unit: 'degrees', min: 0, max: 360, auto: true, when: loose };

// Items that can be placed on the plan by hand. far is the farthest viewer, a single point.
// Each further display has its own: far2, far3.
// A display or camera away from the walls has a point of its own too.
const placeable = k => /^(speakers|arrays|table|(far|display|camera|vipcam|prescam)([2-9]|1[0-2])?)$/.test(k);
// What the overall plan can show. The methods are drawn as how far the display in use reaches.
export const LAYERS = ['area', 'people', 'display', 'camera', 'speakers', 'arrays', 'table', 'furniture', 'tiles'];
export const METHOD_LAYERS = ['ratio4', 'ratio6', 'ratio8', 'bdm', 'adm', 'desktop', 'legrand'];
export const REPORT_KEYS = ['plan', 'display', 'speakers', 'arrays', 'table', 'camera'];

const PIXELS = { key: 'pixels', type: 'choice', label: 'Picture sent to the far end', default: 1920, options: [[1280, '720p'], [1920, '1080p'], [3840, '4K']] };
const TILT = { key: 'tilt', type: 'choice', label: 'Tilt', default: 'auto', advanced: true, options: [['auto', 'Best tilt, worked out for me'], ...Array.from({ length: 23 }, (_, i) => 10 - i * 2.5).map(t => [t, t ? `${Math.abs(t)} degrees ${t > 0 ? 'up' : 'down'}` : 'Level'])] };
const pan = start => ({ key: 'pan', type: 'choice', label: 'Aim', default: start, advanced: true, options: [['auto', 'At the middle of the area'], [0, 'Straight out from the wall'], ...[10, 20, 30, 40, 50, 60].flatMap(p => [[-p, `${p} degrees toward the left corner`], [p, `${p} degrees toward the right corner`]])] });
const extraCamera = (headTop, low) => [
  { key: 'aim', type: 'text', hidden: true }, // the id of the area to aim at, 'all', or empty to share the areas out
  { key: 'wide', type: 'number', label: 'Widest horizontal view', unit: 'degrees', min: 10, max: 160, default: 72.5 },
  { key: 'optical', type: 'number', label: 'Optical zoom, 1 for a fixed lens', unit: 'x', min: 1, max: 60, default: 12 },
  { key: 'sensor', type: 'choice', label: 'Camera sensor', default: 1920, options: [[1920, '1080p'], [3840, '4K']] },
  { key: 'mount', type: 'choice', label: 'Camera position', default: 'wall', options: [['wall', 'On a wall'], ...STANDS.camera] },
  { key: 'wallId', type: 'wall', label: 'Camera wall', auto: true, when: fixed },
  { key: 'along', type: 'length', label: 'Left corner of that wall to the camera', auto: true, when: fixed },
  FACING,
  { key: 'height', type: 'length', label: 'Lens height above floor', auto: true },
  { key: 'tele', type: 'number', label: 'Narrowest horizontal view, if the data sheet gives it', unit: 'degrees', min: 0.5, max: 160, default: null, advanced: true },
  { key: 'hfov', type: 'number', label: 'View shown on the plan', unit: 'degrees', min: 0.2, max: 160, auto: true, advanced: true },
  TILT, pan('auto'),
  { key: 'headTop', type: 'length', label: 'Highest point to show, top of head', default: headTop * FT, advanced: true },
  { key: 'low', type: 'length', label: 'Lowest point to show', default: low * FT, advanced: true },
];

export const CALC_INPUTS = {
  view: [ // how size and coverage are judged, for every display
    { key: 'method', type: 'choice', label: 'Viewing model', default: 'ratio', options: [['ratio', '4/6/8 rule (by use)'], ['bdm', 'DISCAS basic (text height)'], ['adm', 'DISCAS analytical (pixel detail)'], ['desktop', 'Desktop equivalent'], ['legrand', 'Legrand (half the room depth)']] },
    { key: 'ratio', type: 'choice', label: 'What it is used for', default: 6, options: [[8, 'Passive: video, large slides (8x)'], [6, 'Basic: meetings, presentations (6x)'], [4, 'Analytical: drawings, spreadsheets (4x)']], when: only('method', 'ratio') },
    { key: 'elementHeightPct', type: 'choice', label: 'Text height, share of image height', default: 3, options: [[2, '2%'], [2.5, '2.5%'], [3, '3%'], [3.5, '3.5%'], [4, '4%']], when: only('method', 'bdm') },
    { key: 'verticalPixels', type: 'choice', label: 'Display resolution', default: 2160, options: [[1080, '1080p'], [2160, '4K']], when: only('method', 'adm') },
    { key: 'desktopIn', type: 'choice', label: 'Should look at least as large as', default: 21, options: [[21, 'A 21" monitor at 28"'], [18, 'An 18" monitor at 28" (bare minimum)']], when: only('method', 'desktop') },
    { key: 'gap', type: 'length', label: 'Gap between displays side by side', default: 0 },
  ],
  display: [
    { key: 'content', type: 'choice', hidden: true, default: 'A', options: CONTENTS.map(x => [x, `Content ${x}`]) }, // displays with the same letter mirror each other
    { key: 'tech', type: 'choice', label: 'Display type', default: 'panel', options: [['panel', 'Flat panel'], ['projector', 'Projector and screen'], ['dvled', 'Direct view LED (dvLED)']] },
    { key: 'panelIn', type: 'choice', label: 'Panel to check', default: null, options: [[null, 'Smallest that works'], ...[43, 50, 55, 65, 75, 86, 98, 110].map(n => [n, `${n}"`])], when: only('tech', 'panel') },
    { key: 'diagonalIn', type: 'number', label: 'Image diagonal to use', unit: 'inches', min: 20, max: 2000, auto: true, when: v => v.tech !== 'panel' },
    { key: 'aspect', type: 'choice', label: 'Image shape', default: 16 / 9, options: [[16 / 9, '16:9'], [16 / 10, '16:10'], [21 / 9, '21:9']], when: v => v.tech !== 'panel' },
    { key: 'ambientFc', type: 'number', label: 'Room light on the screen, projector off', unit: 'foot-candles', min: 0, max: 1000, default: 5, when: only('tech', 'projector') },
    { key: 'contrast', type: 'choice', label: 'Contrast needed', default: 15, options: [[7, 'Passive viewing (7:1)'], [15, 'Basic: meetings, presentations (15:1)'], [50, 'Analytical: critical detail (50:1)'], [80, 'Full-motion video (80:1)']], when: only('tech', 'projector') },
    { key: 'gain', type: 'number', label: 'Screen gain', min: 0.1, max: 5, default: 1, when: only('tech', 'projector') },
    { key: 'derate', type: 'choice', label: 'Light left after aging and setup', default: 0.75, options: [[0.75, '75% of rated lumens'], [1, 'All of it (Legrand does this for laser)']], when: only('tech', 'projector') },
    { key: 'lumens', type: 'number', label: 'Projector to check, if you have one', unit: 'rated lumens', min: 100, max: 200000, default: null, when: only('tech', 'projector') },
    { key: 'throwRatio', type: 'number', label: 'Lens throw ratio, if known', min: 0.1, max: 20, default: null, when: only('tech', 'projector') },
    { key: 'nearest', type: 'length', label: 'Nearest viewer', auto: true, when: only('tech', 'dvled') },
    { key: 'pitchRule', type: 'choice', label: 'Pixel pitch rule', default: 'comfort', options: [['comfort', 'Comfortable viewing (Planar, AVIXA)'], ['acuity', 'Pixels disappear (20/20 vision)'], ['tenx', '10x rule (10 ft for each mm)']], when: only('tech', 'dvled') },
    { key: 'columns', type: 'choice', label: 'Show at least', default: 1920, options: [[1920, '1080p, every pixel'], [3840, '4K, every pixel'], [0, 'Any resolution']], when: only('tech', 'dvled') },
    area,
    { key: 'mount', type: 'choice', label: 'Mounting', default: 'wall', options: [['wall', 'On a wall'], ...STANDS.display] },
    { key: 'wallId', type: 'wall', label: 'Display wall', auto: true, when: fixed },
    { key: 'along', type: 'length', label: 'Left corner of that wall to the middle of the display', auto: true, when: fixed },
    FACING,
    { key: 'farthest', type: 'length', label: 'Farthest viewer', auto: true },
    { key: 'roomDepth', type: 'length', label: 'Room depth from the display wall', auto: true, when: v => v.method === 'legrand' },
    { key: 'imageBottom', type: 'length', label: 'Floor to bottom of image', auto: true },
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
    { key: 'vipDistance', type: 'length', label: 'Farthest VIP talker wanted, mouth to microphone', default: 10 * FT },
  ],
  table: [
    { key: 'which', type: 'choice', label: 'Tables', default: 'all', options: [['all', 'Every table in the survey'], ['largest', 'The largest table only'], ['own', 'A table size I enter']] },
    { key: 'tableLength', type: 'length', label: 'Table length', auto: true, when: only('which', 'own') },
    { key: 'tableWidth', type: 'length', label: 'Table width', auto: true, when: only('which', 'own') },
    { key: 'pickupRadius', type: 'length', label: 'Pickup radius, microphone to talker', default: 1.5 },
    { key: 'seatSetback', type: 'length', label: 'Table edge to talker', default: 1 * FT },
  ],
  camera: [
    { key: 'hfov', type: 'choice', label: 'Horizontal field of view', default: 80, options: Array.from({ length: 23 }, (_, i) => [30 + i * 5, `${30 + i * 5} degrees`]) },
    PIXELS,
    area,
    { key: 'mount', type: 'choice', label: 'Camera position', default: 'above', options: [['above', 'Above the display'], ['below', 'Below the display'], ['wall', 'On a wall, at its own height'], ...STANDS.camera] },
    { key: 'wallId', type: 'wall', label: 'Camera wall', auto: true, when: fixed },
    { key: 'along', type: 'length', label: 'Left corner of that wall to the camera', auto: true, when: fixed },
    FACING,
    { key: 'height', type: 'length', label: 'Lens height above floor', auto: true },
    { key: 'gap', type: 'length', label: 'Middle of the lens to the edge of the image', default: 4 * 0.0254, when: v => ['above', 'below'].includes(v.mount) },
    TILT, pan(0),
    { key: 'headTop', type: 'length', label: 'Highest point to show, top of head', default: 4.75 * FT, advanced: true },
    { key: 'low', type: 'length', label: 'Lowest point to show, table top', default: 2.5 * FT, advanced: true },
  ],
  vipcam: extraCamera(4.75, 2.5), // seated
  prescam: extraCamera(6, 3), // standing, waist up
};

export const inputsOf = kind => CALC_INPUTS[baseOf(kind)];

/** Coverage gaps this close to a wall are not flagged. An area can have its own distance. */
export const BUFFER = { on: true, size: FT, most: 6 * FT };

/** Says what is wrong with a file's calculator settings, or null. */
export function calcProblem(c, walls) {
  if (c == null) return null;
  if (typeof c !== 'object' || Array.isArray(c)) return 'calculator settings';
  const num = x => typeof x === 'number' && Number.isFinite(x);
  if (c.area != null) { // one area, from before there were kinds of area
    if (!(Array.isArray(c.area) && c.area.length > 2)) return 'listening area';
    c.zones ??= [{ id: 'z1', type: 'attendee', shape: 'free', points: c.area }];
    delete c.area;
  }
  delete c.layers; // every plan starts empty since av-survey-14
  if (c.shown?.includes?.('tiles')) c.ceiling ??= { tile: '2x2' }; // shown before a grid had to be added
  if (c.extra != null && !(Array.isArray(c.extra) && c.extra.every(validItem) && new Set(c.extra).size === c.extra.length)) return 'displays and cameras';
  const known = k => k === 'display' || k === 'camera' || (c.extra ?? []).includes(k);
  if (c.hidden != null && !(Array.isArray(c.hidden) && c.hidden.every(k => typeof k === 'string'))) return 'hidden items';
  c.hidden = c.hidden?.filter(k => k === 'cover' || known(k.replace(/^(fov|cover):/, ''))); if (!c.hidden?.length) delete c.hidden;
  if (c.groups != null && !(Array.isArray(c.groups) && c.groups.every(g => typeof g?.id === 'string' && Array.isArray(g.kinds) && g.kinds.every(k => typeof k === 'string')))) return 'groups';
  if (c.groups) { const had = new Set(); c.groups = c.groups.map(g => ({ ...g, kinds: g.kinds.filter(k => known(k) && !had.has(k) && had.add(k)) })).filter(g => g.kinds.length > 1); }
  if (!c.groups?.length) delete c.groups;
  if (c.buffer != null && !(typeof c.buffer === 'object' && num(c.buffer.size) && c.buffer.size > 0 && c.buffer.size <= BUFFER.most && typeof c.buffer.on === 'boolean')) return 'wall buffer';
  // Until av-survey-18 each display had its own viewing model, and its own coverage switch.
  if (!c.view) for (const k of ['display', ...(c.extra ?? [])]) { const own = c[k]; if (baseOf(k) !== 'display' || !own || typeof own !== 'object') continue; const mine = Object.fromEntries(CALC_INPUTS.view.filter(i => own[i.key] != null).map(i => [i.key, own[i.key]])); for (const i of CALC_INPUTS.view) delete own[i.key]; if (Object.keys(mine).length) c.view ??= mine; }
  if (Array.isArray(c.shown)) c.shown = [...new Set(c.shown.filter(k => !/^cover:/.test(k)).map(k => `${k}`.replace(/:display\d*$/, '')))];
  const wrong = (c.zones != null && zoneProblem(c.zones)) || ceilingProblem(c.ceiling) || (c.people != null && peopleProblem(c.people));
  if (wrong) return wrong;
  if (c.report != null && !(Array.isArray(c.report) && c.report.every(k => REPORT_KEYS.includes(k)))) return 'calculator list';
  if (c.shown != null && !(Array.isArray(c.shown) && c.shown.every(k => typeof k === 'string'))) return 'plan layers';
  if (c.placed != null) {
    if (typeof c.placed !== 'object' || Array.isArray(c.placed)) return 'placed items';
    for (const [k, list] of Object.entries(c.placed)) if (!placeable(k) || !Array.isArray(list) || !list.every(p => Array.isArray(p) && p.length === 2 && p.every(num))) return 'placed items';
  }
  if (c.view?.method === 'angle') delete c.view.method; // the 30 degree view, taken out in av-survey-12
  if (c.table && c.table.which == null && c.table.tableLength != null && c.table.tableWidth != null) c.table.which = 'own'; // files from before every table was used
  for (const [kind, inputs] of [...Object.entries(CALC_INPUTS), ...(c.extra ?? []).filter(k => !CALC_INPUTS[k]).map(k => [k, inputsOf(k)])]) {
    const own = c[kind];
    if (own == null) continue;
    if (typeof own !== 'object') return `${kind} calculator`;
    for (const i of inputs) {
      const v = own[i.key];
      if (v == null) continue;
      if (i.type === 'length' ? !(num(v) && v >= 0 && v < 400) : i.type === 'number' ? !(num(v) && v >= i.min && v <= i.max) : i.type === 'choice' ? !i.options.some(o => o[0] === v) : typeof v !== 'string') return `${kind} calculator, ${i.key}`;
      if (i.type === 'wall' && !walls.some(w => w.id === v)) delete own[i.key]; // that wall is gone
    }
  }
  return null;
}
