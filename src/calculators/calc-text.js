// Words for calculator results, shared by the screen and the report. No interface code.
import { formatFtIn, formatArea } from '../model/units.js';
import { METHODS } from './display.js';
import { ZONE_TYPES } from '../model/zones.js';

export const CALC_NAMES = { display: 'Display size', speakers: 'Ceiling speakers', arrays: 'Ceiling microphone arrays', table: 'Table microphones', camera: 'Camera view', vipcam: 'VIP camera', prescam: 'Presenter camera' };
export const INTENT = 'Design-intent geometry only. This does not predict loudness, speech clarity or room acoustics.';
const ft = m => formatFtIn(m), inches = m => `${Math.round(m / 0.0254)}"`, pct = v => `${Math.floor(v * 100 + 0.01)}%`, many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const panel = r => (r.tech === 'panel' ? (r.usedIn ? `${r.usedIn}" panel` : `Image ${inches(r.chosen.diagonal)} diagonal`) : `${r.usedIn}" ${r.tech === 'dvled' ? 'LED wall' : 'projected image'}`);
const zoneName = z => `${z.name || ZONE_TYPES[z.type].name}${z.name ? ` (${ZONE_TYPES[z.type].name})` : ' area'}`;
const round = (n, step) => (Math.ceil(n / step - 0.01) * step).toLocaleString('en-US'), HAND = ['Layout', 'Placed by hand'];

/** -> { title, headline, rows: [[name, value]], warnings, notes } or { title, error } */
export function calcText(c) {
  const title = CALC_NAMES[c.kind];
  if (c.error) return { title, error: c.error };
  const { result: r, values: v, area } = c, base = TEXT[c.kind](r, v, c);
  const where = area && ['Area used', `${area.drawn ? `Drawn on the plan${area.vips.length ? ', VIP included' : ''}` : area.boxed ? 'Overall rectangle, because the room outline is open' : 'Whole room'}, about ${formatArea(area.size)}${area.less ? ', less exclusion areas' : ''}`];
  return { title, ...base, rows: [...base.rows, ...(where ? [where] : [])], warnings: r.warnings };
}

const aimWords = a => (Math.abs(a) < 0.5 ? 'Straight out' : `${Math.round(Math.abs(a))} degrees toward the ${a > 0 ? 'right' : 'left'} corner`);
const tiltWords = t => (Math.abs(t) < 0.05 ? 'level' : `${Math.abs(t)} degree${Math.abs(t) === 1 ? '' : 's'} ${t > 0 ? 'up' : 'down'}`);
const extraCamera = (r, v, c) => ({
  headline: r.seen >= 0.995 ? 'Whole area in view' : `${pct(r.seen)} of the area in view`,
  rows: [
    ['Field of view', `${r.hfov} degrees wide, ${Math.round(r.verticalFov)} high${v.hfov === 'auto' ? ', to fit the area' : ''}`],
    ...(r.room && r.room > r.hfov * 1.05 ? [['Zoom', `${(Math.tan(r.room * Math.PI / 360) / Math.tan(r.hfov * Math.PI / 360)).toFixed(1)}x closer than the room camera's ${r.room} degrees`]] : []),
    ['Detail at the far side', r.density == null ? '-' : `${Math.round(r.density * 0.3048)} pixels per foot`],
    ['Camera', `Wall ${r.wall.label}, ${ft(v.along)} from left corner${c.why.along ? `, ${c.why.along}` : ''}`],
    ['Lens height', `${ft(v.height)}${c.why.height ? `, ${c.why.height}` : ''}`], ['Aim and tilt', `${aimWords(r.pan)}, ${tiltWords(r.tilt)}`],
  ],
  notes: [`Shows each person from ${ft(v.low)} to ${ft(v.headTop)}. The view fits the area with a tenth to spare.`, 'Check that the camera can zoom this far, and that its data sheet gives the horizontal field of view.', 'People blocking each other and lens distortion are not checked. The picture is 16:9.'],
});

const TEXT = {
  vipcam: extraCamera, prescam: extraCamera,
  display(r, v, c) {
    const s = r.seats, L = r.light, D = r.led, guess = c.from.wallId === 'survey' ? `, ${c.why.wallId}` : '';
    const how = { ratio: `, ${v.ratio}x image height`, bdm: `, text at ${v.elementHeightPct}%`, adm: `, ${v.verticalPixels} rows`, desktop: `, ${v.desktopIn}" monitor`, legrand: '' }[v.method];
    return {
      headline: r.bigEnough ? panel(r) : `${panel(r)} is too small`,
      rows: [
        ['Method', METHODS[v.method].name + how],
        ['Smallest image', `${inches(r.minimum.diagonal)} diagonal, ${inches(r.minimum.height)} high`],
        ...(r.tech === 'panel' ? [] : [['Image', `${ft(r.chosen.width)} wide x ${ft(r.chosen.height)} high`]]),
        ...(L ? [
          ['Lumens needed', `${round(L.needed, 100)}, set by ${L.limit === 'contrast' ? `${v.contrast}:1 contrast` : 'the 15 foot-lambert minimum'}`],
          [v.lumens ? `With ${v.lumens.toLocaleString('en-US')} lumens` : 'That gives', `${Math.round(L.footLamberts)} foot-lamberts${L.contrast ? `, ${L.contrast.toFixed(L.contrast < 10 ? 1 : 0)}:1 contrast` : ''}`],
          ...(L.throw ? [['Throw distance', `${ft(L.throw)}, lens to screen`]] : []),
        ] : []),
        ...(D ? [
          ['Pixel pitch', D.pitch ? `${D.pitch} mm or finer` : `${D.forViewer < D.forPixels ? D.forViewer.toFixed(2) : D.forPixels.toFixed(2)} mm, finer than usual products`],
          ['Pitch limits', `${D.forViewer.toFixed(1)} mm for the nearest viewer at ${ft(v.nearest)}${Number.isFinite(D.forPixels) ? `, ${D.forPixels.toFixed(1)} mm to show ${v.columns === 3840 ? '4K' : '1080p'}` : ''}`],
          ['Pixels on the wall', `${D.columns.toLocaleString('en-US')} x ${D.rows.toLocaleString('en-US')}`],
          ['Pixels disappear at', ft(D.acuity)],
        ] : []),
        ...(v.method === 'legrand' ? [['Room depth', `${ft(v.roomDepth)}${c.why.roomDepth ? '' : ', entered'}`]] : []),
        ['Farthest viewer', `${ft(v.farthest)}${c.why.farthest ? `, ${c.why.farthest}` : ', entered'}`],
        ['This size reaches', `${ft(r.farthestForChosen)}${v.method === 'legrand' ? ' of room depth' : ''}`],
        ['Display wall', `Wall ${r.wall.label}, center ${ft(v.along)} from left corner${guess}`],
        ['Closest seat allowed', `${ft(r.closestViewer)}, for a top edge at ${ft(r.top)}`],
        ['Image height on the wall', `${ft(r.imageBottom)} to ${ft(r.top)} above floor${r.shared.link === 'below' ? ', set by the camera below it' : ''}`],
        ...(s ? [
          ['Front seats', s.nearShare >= 0.995 ? `OK, nearest is ${ft(s.nearest)}` : `Too close: nearest is ${ft(s.nearest)}`],
          ['Side seats', s.sideShare >= 0.995 ? `OK, widest angle ${Math.round(s.widestAngle)} degrees` : `${pct(s.sideShare)} of the area is within 60 degrees`],
        ] : [['Front and side seats', 'Not checked. Draw an attendee area first']]),
      ],
      notes: [
        `${METHODS[v.method].name}: ${METHODS[v.method].basis}.`,
        `Seated eye height ${ft(v.eyeHeight)}, image bottom ${ft(r.imageBottom)}. Limits: 30 degrees up to the top of the image, 60 degrees to the side (AVIXA 2016).`,
        ...(L ? [`Lumens = room light x contrast x area / gain / ${v.derate} (AVIXA). Room light ${v.ambientFc} foot-candles on the screen, gain ${v.gain}. Measure the room light at the screen with the projector off: it changes the answer most.`] : []),
        ...(D ? ['Pitch rules are from Planar and AVIXA. Round the size to whole LED cabinets. LED brightness is not calculated.'] : []),
        ...(r.tech === 'panel' ? ['Image shape is 16:9.'] : []),
      ],
    };
  },
  camera(r, v, c) {
    const all = r.seen >= 0.995;
    return {
      headline: all ? 'Everyone in view' : `${pct(r.seen)} of the area in view`,
      rows: [
        ['Side to side', r.across >= 0.995 ? 'Fits' : `${pct(r.across)} fits`], ['Up and down', r.upDown >= 0.995 ? 'Fits' : `${pct(r.upDown)} fits`],
        ['Field of view', `${v.hfov} degrees wide, ${Math.round(r.verticalFov)} high`],
        ['Width needed here', r.neededHfov == null ? 'No lens can do it: part of the area is beside or behind the camera' : `${Math.ceil(r.neededHfov - 0.01)} degrees`],
        ['Camera', `Wall ${r.wall.label}, ${ft(v.along)} from left corner${c.why.along ? `, ${c.why.along}` : ''}`],
        ['Lens height', `${ft(v.height)}${c.why.height ? `, ${c.why.height}` : ''}`],
        ...(r.display ? [['Display', `${ft(r.display.bottom)} to ${ft(r.display.top)} above floor${r.link === 'below' ? ', set by the camera' : ''}`]] : []), ['Aim and tilt', `${aimWords(r.pan)}, ${tiltWords(r.tilt)}${v.tilt === 'auto' ? ' (best tilt)' : ''}`],
        ['Detail at the back', r.density == null ? '-' : `${Math.round(r.density * 0.3048)} pixels per foot, a face about ${Math.round(r.facePixels)} pixels wide`],
        ...r.vips.map(z => [zoneName(z.zone), `${pct(z.seen)} in view${z.density == null ? '' : `, ${Math.round(z.density * 0.3048)} pixels per foot at its far side`}`]),
      ],
      notes: [
        `Shows each person from ${ft(v.low)} to ${ft(v.headTop)}. ${c.area.drawn ? '' : 'The whole room counts as seating until you draw an attendee area. '}Red dots on the plan are out of view.`,
        'For detail, 38 pixels per foot is a video surveillance figure for recognizing someone (IEC 62676-4). No conferencing standard was found.',
        'Data sheets often give the diagonal field of view, which is wider than the horizontal. People blocking each other and lens distortion are not checked. The picture is 16:9.',
      ],
    };
  },
  speakers(r, v) {
    return {
      headline: many(r.count, 'speaker'),
      rows: [r.placed ? HAND : ['Spacing', `${r.count > 1 ? `Up to ${ft(r.maxSpacing)}` : 'One speaker'}${r.tiled ? ', centered in tiles' : ''}`], ['Coverage circle', `${ft(r.diameter)} across at ear height`], ['Area covered', pct(r.covered)], ['Speaker height', ft(v.speakerHeight)],
        ...r.vips.map(z => [zoneName(z.zone), `${pct(z.covered)} covered${z.nearest == null ? '' : `, nearest speaker ${ft(z.nearest)} from the middle`}`])],
      notes: [`${v.coverageAngle} degree coverage, ears at ${ft(v.earHeight)}.`, ...(r.placed ? [] : [`${{ edge: 'Edge to edge', minimum: 'Minimum overlap', full: 'Full overlap' }[v.density]}, ${v.pattern === 'hex' ? 'hexagonal' : 'square'} layout.`]), 'Move positions to suit tiles, lights and ducts.', INTENT],
    };
  },
  arrays(r, v) {
    return {
      headline: r.count == null ? 'No ceiling layout works' : many(r.count, 'ceiling array'),
      rows: [...(r.placed ? [HAND] : r.tiled ? [['Layout', 'Centered in tiles']] : []), ['Farthest talker', r.farthest == null ? '-' : `${ft(r.farthest)}, mouth to microphone`], ['Limit used', ft(v.maxTalkerDistance)], ['Microphone height', ft(v.micHeight)],
        ...[...r.vips, ...r.presenters].map(z => [zoneName(z.zone), z.farthest == null ? '-' : `Farthest talker ${ft(z.farthest)}${z.zone.type === 'vip' ? `, ${ft(v.vipDistance)} wanted` : ''}`])],
      notes: ['Makers prefer 10 to 13 ft and allow about 16 ft in a well-treated room. Use 10 ft or less in a hard, echoing room.', `Mouth height ${ft(v.mouthHeight)}. No published standard sets a microphone count.`, INTENT],
    };
  },
  table(r, v) {
    return {
      headline: many(r.count, 'table microphone'),
      rows: [...(r.placed ? [HAND] : r.tables.map((t, i) => [r.tables.length > 1 ? `Table ${i + 1}` : 'Table', `${ft(t.tableLength)} x ${ft(t.tableWidth)}: ${many(t.count, 'microphone')}${t.count > 1 ? `, ${ft(t.spacing)} apart` : ''}`])), ['Pickup radius', ft(v.pickupRadius)]],
      notes: [`One row along the middle, talkers ${ft(v.seatSetback)} back from the edge. The 1.5 m radius is Cisco's figure for its table microphones.`, 'People at the ends of the table are not checked separately.', INTENT],
    };
  },
};
