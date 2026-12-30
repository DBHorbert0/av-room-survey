// Words for calculator results, shared by the screen and the report. No interface code.
import { formatFtIn, formatArea } from '../model/units.js';
import { METHODS } from './display.js';

export const CALC_NAMES = { display: 'Display size', speakers: 'Ceiling speakers', arrays: 'Ceiling microphone arrays', table: 'Table microphones' };
export const INTENT = 'Design-intent geometry only. This does not predict loudness, speech clarity or room acoustics.';
const ft = m => formatFtIn(m), inches = m => `${Math.round(m / 0.0254)}"`, pct = v => `${Math.floor(v * 100 + 0.01)}%`, many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
const panel = r => (r.usedIn ? `${r.usedIn}" panel` : `Image ${inches(r.chosen.diagonal)} diagonal`);

/** -> { title, headline, rows: [[name, value]], warnings, notes } or { title, error } */
export function calcText(c) {
  const title = CALC_NAMES[c.kind];
  if (c.error) return { title, error: c.error };
  const { result: r, values: v, area } = c, base = TEXT[c.kind](r, v, c);
  const where = area && ['Area used', `${area.drawn ? 'Drawn on the plan' : area.boxed ? 'Overall rectangle, because the room outline is open' : 'Whole room'}, about ${formatArea(area.size)}`];
  return { title, ...base, rows: [...base.rows, ...(where ? [where] : [])], warnings: r.warnings };
}

const TEXT = {
  display(r, v, c) {
    const s = r.seats, guess = c.from.wallId === 'survey' ? `, ${c.why.wallId}` : '';
    const how = { ratio: `, ${v.ratio}x image height`, bdm: `, text at ${v.elementHeightPct}%`, adm: `, ${v.verticalPixels} rows`, desktop: `, ${v.desktopIn}" monitor`, angle: '' }[v.method];
    return {
      headline: r.bigEnough ? panel(r) : `${panel(r)} is too small`,
      rows: [
        ['Method', METHODS[v.method].name + how],
        ['Smallest image', `${inches(r.minimum.diagonal)} diagonal, ${inches(r.minimum.height)} high`],
        ['Farthest viewer', `${ft(v.farthest)}${c.why.farthest ? `, ${c.why.farthest}` : ', entered'}`],
        ['This size reaches', ft(r.farthestForChosen)],
        ['Display wall', `Wall ${r.wall.label}, center ${ft(v.along)} from left corner${guess}`],
        ['Closest seat allowed', `${ft(r.closestViewer)}, for a top edge at ${ft(v.imageBottom + r.chosen.height)}`],
        ...(s ? [
          ['Front seats', s.nearShare >= 0.995 ? `OK, nearest is ${ft(s.nearest)}` : `Too close: nearest is ${ft(s.nearest)}`],
          ['Side seats', s.sideShare >= 0.995 ? `OK, widest angle ${Math.round(s.widestAngle)} degrees` : `${pct(s.sideShare)} of the area is within 60 degrees`],
        ] : [['Front and side seats', 'Not checked. Draw the seating area first']]),
      ],
      notes: [
        `${METHODS[v.method].name}: ${METHODS[v.method].basis}.`,
        `Seated eye height ${ft(v.eyeHeight)}, image bottom ${ft(v.imageBottom)}. Limits: 30 degrees up to the top of the image, 60 degrees to the side (AVIXA 2016).`,
        'Image shape is 16:9.',
      ],
    };
  },
  speakers(r, v) {
    return {
      headline: many(r.count, 'speaker'),
      rows: [['Spacing', r.count > 1 ? `Up to ${ft(r.maxSpacing)}` : 'One speaker'], ['Coverage circle', `${ft(r.diameter)} across at ear height`], ['Area covered', pct(r.covered)], ['Speaker height', ft(v.speakerHeight)]],
      notes: [`${v.coverageAngle} degree coverage, ${{ edge: 'edge to edge', minimum: 'minimum overlap', full: 'full overlap' }[v.density]}, ${v.pattern === 'hex' ? 'hexagonal' : 'square'} layout, ears at ${ft(v.earHeight)}.`, 'Move positions to suit tiles, lights and ducts.', INTENT],
    };
  },
  arrays(r, v) {
    return {
      headline: r.count == null ? 'No ceiling layout works' : many(r.count, 'ceiling array'),
      rows: [['Farthest talker', r.farthest == null ? '-' : `${ft(r.farthest)}, mouth to microphone`], ['Limit used', ft(v.maxTalkerDistance)], ['Microphone height', ft(v.micHeight)]],
      notes: ['Makers prefer 10 to 13 ft and allow about 16 ft in a well-treated room. Use 10 ft or less in a hard, echoing room.', `Mouth height ${ft(v.mouthHeight)}. No published standard sets a microphone count.`, INTENT],
    };
  },
  table(r, v, c) {
    return {
      headline: many(r.count, 'table microphone'),
      rows: [['Spacing', r.count > 1 ? ft(r.spacing) : 'Middle of the table'], ['Table', `${ft(v.tableLength)} x ${ft(v.tableWidth)}${c.why.tableLength ? `, ${c.why.tableLength}` : ''}`], ['Pickup radius', ft(v.pickupRadius)]],
      notes: [`One row along the middle, talkers ${ft(v.seatSetback)} back from the edge. The 1.5 m radius is Cisco's figure for its table microphones.`, 'People at the ends of the table are not checked separately.', INTENT],
    };
  },
};
