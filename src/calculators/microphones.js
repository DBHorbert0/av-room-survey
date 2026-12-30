// Microphone count. Meters in, meters out. No interface code.
//
// SOURCES
//  [A] Shure MXA920 guide: default coverage area 30 x 30 ft; for most rooms, talker to microphone
//      up to 16 ft and mounting height up to 12 ft; coverage areas of several mics should not overlap.
//  [B] Table mic spacing 5 to 8 ft (Biamp Parle TTM-X guide); talker 3 to 10 ft away (TTM-XEX, Biamp support).
//  [F] Table mic pickup range 1.5 m radius: Cisco microphone data sheet (Table Microphone and Table Microphone Pro).
//  [G] Ceiling array to talker, measured mouth to mic. Longest allowed: 16 ft Shure MXA920 and Sennheiser TCC2.
//      Preferred: about 13 ft Sennheiser TCC2; 3.5 m Cisco Ceiling Mic Pro; 3 to 3.5 m Sennheiser TCC Medium;
//      Biamp TCM-XEX by room sound: 6.5 poor, 8 fair, 10 good, 13 great, 16.5 perfect; 10 ft for Q-SYS camera tracking.
//      13 ft is therefore the default, and 16 ft the limit for a well-treated room.
//  [C] Critical distance Dc = 0.057 x sqrt(Q V / RT60), metric: Arup Strutt help.
//  [D] Distance factors (omni 1, cardioid 1.7 ...): Shure tech tip via geartechs.com.
//  [E] Omni within about 30% of Dc, unidirectional within about 50%: ProSoundWeb.
// There is no published standard for microphone count. The ceiling method tiles one vendor's coverage
// area, used here as a generic default. Limits in [F] and [G] are makers' figures for their own products.
// This is design-intent geometry, not acoustic prediction.
import { requirePositive } from './units.js';

const FT = 0.3048;
export const DEFAULTS = Object.freeze({
  coverageSide: 30 * FT, // [A]
  maxTalkerDistance: 13 * FT, // [G]
  maxMountHeight: 12 * FT, // [A]
  mouthHeight: 4 * FT, // Assumption: seated talker
  tablePickupRadius: 1.5, // [F]
  seatSetback: 1 * FT, // Assumption: mouth to table edge
  minTableSpacing: 5 * FT, maxTableSpacing: 8 * FT, // [B]
});
export const DISTANCE_FACTOR = Object.freeze({ omni: 1, cardioid: 1.7, supercardioid: 1.9, hypercardioid: 2, shotgun: 3 });

const tiles = (len, side) => Math.max(1, Math.ceil(len / side - 1e-6));
function grid(length, width, side) {
  const columns = tiles(length, side), rows = tiles(width, side), positions = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    positions.push({ x: ((i + 0.5) * length) / columns, y: ((j + 0.5) * width) / rows });
  }
  const zoneX = length / columns, zoneY = width / rows;
  return { count: columns * rows, columns, rows, positions, zoneX, zoneY };
}

/** Ceiling array count over the talker area (which may be only part of the room). */
export function ceilingArrays({
  length, width, micHeight, mouthHeight = DEFAULTS.mouthHeight, coverageSide = DEFAULTS.coverageSide,
  maxTalkerDistance = DEFAULTS.maxTalkerDistance,
}) {
  requirePositive({ length, width, micHeight, mouthHeight, coverageSide, maxTalkerDistance });
  if (micHeight <= mouthHeight) throw new RangeError('micHeight must be above mouthHeight');
  const drop = micHeight - mouthHeight;
  const far = (g) => Math.hypot(g.zoneX / 2, g.zoneY / 2, drop);
  const byArea = { ...grid(length, width, coverageSide) };
  byArea.farthestTalker = far(byArea);
  // Fewest mics that also keep the corner talker of every zone within the distance limit.
  let byDistance = null;
  if (drop < maxTalkerDistance) {
    const r = Math.sqrt(maxTalkerDistance ** 2 - drop ** 2);
    const cx = tiles(length, coverageSide), cy = tiles(width, coverageSide);
    const limX = Math.max(cx, Math.ceil(length / r) + 1), limY = Math.max(cy, Math.ceil(width / r) + 1);
    for (let a = cx; a <= limX; a++) for (let b = cy; b <= limY; b++) {
      if (byDistance && a * b >= byDistance.count) continue;
      if (Math.hypot(length / a, width / b) / 2 > r + 1e-9) continue;
      const g = { count: a * b, columns: a, rows: b, zoneX: length / a, zoneY: width / b, positions: [] };
      for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) g.positions.push({ x: (i + 0.5) * g.zoneX, y: (j + 0.5) * g.zoneY });
      byDistance = { ...g, farthestTalker: far(g) };
    }
  }
  const warnings = [];
  if (micHeight > DEFAULTS.maxMountHeight + 1e-9) warnings.push('Mounted above 12 ft, the height Shure recommends for most rooms.');
  if (!byDistance) warnings.push('The ceiling alone puts talkers beyond the distance limit. Consider suspended or table microphones.');
  return { byArea, byDistance, warnings };
}

/** Microphones in a line along a table. The pickup radius reaches to the talker, who sits back from the edge. */
export function tableMics({ tableLength, tableWidth, pickupRadius = DEFAULTS.tablePickupRadius, seatSetback = DEFAULTS.seatSetback }) {
  requirePositive({ tableLength, tableWidth, pickupRadius });
  const half = tableWidth / 2 + seatSetback;
  if (pickupRadius <= half) throw new RangeError('This table is too wide for one row of microphones at this pickup radius. Plan two rows, or a ceiling microphone');
  // One mic on the center line covers this stretch of the talkers along each side.
  const chord = 2 * Math.sqrt(pickupRadius ** 2 - half ** 2);
  const count = tiles(tableLength, Math.min(chord, DEFAULTS.maxTableSpacing));
  const spacing = tableLength / count, close = count > 1 && spacing < DEFAULTS.minTableSpacing - 1e-9;
  return {
    count, spacing,
    positions: Array.from({ length: count }, (_, i) => ({ x: (i + 0.5) * spacing, y: tableWidth / 2 })),
    warnings: close ? ['Microphones are closer than the 5 to 8 ft spacing Biamp gives. Plan on a gated automixer.'] : [],
  };
}

export function criticalDistance({ volume, rt60, q = 1 }) {
  requirePositive({ volume, rt60, q });
  return 0.057 * Math.sqrt((q * volume) / rt60);
}

/** Conventional guide distance for one open microphone. Omni 30% of Dc, scaled by distance factor. */
export function guideMicDistance({ volume, rt60, q = 1, micPattern = 'cardioid' }) {
  const f = DISTANCE_FACTOR[micPattern];
  if (!f) throw new RangeError('unknown micPattern');
  return 0.3 * f * criticalDistance({ volume, rt60, q });
}
