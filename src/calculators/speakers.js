// Ceiling speaker count and spacing. Meters in, meters out. No interface code.
//
// SOURCES
//  [A] Coverage diameter = 2 x (speaker height - ear height) x tan(angle / 2): xtenav.com/ceiling-speaker-layout
//  [B] Definitions of edge-to-edge, minimum and full overlap, level variation figures (Table 3),
//      seated ear height 3.5 ft, standing 5 ft: JBL ceiling loudspeaker design guide.
// DERIVED HERE from the definitions in [B], for coverage radius R and diameter D = 2R:
//  Edge to edge     circles touch                          spacing D
//  Minimum overlap  no point outside every circle          square D/sqrt2, hexagonal D x sqrt3/2
//  Full overlap     edge reaches the neighbor's axis       spacing D/2
// This is design-intent geometry, not acoustic prediction.
import { rad, requirePositive } from './units.js';

export const DEFAULTS = Object.freeze({
  earHeight: 3.5 * 0.3048, // [B] seated
  coverageAngle: 90, // Assumption. [B] puts typical real listening-plane coverage near 90 to 110.
  pattern: 'square', // [B] usual starting point
  density: 'minimum',
});
// [B] Table 3: on-axis gain from neighbors, and worst variation, in dB
export const LEVEL_TABLE = Object.freeze({
  square: { edge: [0.7, 4.4], minimum: [2.0, 2.0], full: [5.2, 1.4] },
  hex: { edge: [1.0, 5.4], minimum: [1.4, 2.6], full: [5.4, 1.2] },
});
const SPACING = {
  square: { edge: 1, minimum: Math.SQRT1_2, full: 0.5 },
  hex: { edge: 1, minimum: Math.sqrt(3) / 2, full: 0.5 },
};

export function coverageDiameter({ speakerHeight, earHeight = DEFAULTS.earHeight, coverageAngle = DEFAULTS.coverageAngle }) {
  requirePositive({ speakerHeight, earHeight, coverageAngle });
  if (speakerHeight <= earHeight) throw new RangeError('speakerHeight must be above earHeight');
  if (coverageAngle >= 180) throw new RangeError('coverageAngle must be below 180');
  return 2 * (speakerHeight - earHeight) * Math.tan(rad(coverageAngle / 2));
}

export function maxSpacing(diameter, pattern = DEFAULTS.pattern, density = DEFAULTS.density) {
  const f = SPACING[pattern]?.[density];
  if (!f) throw new RangeError('unknown pattern or density');
  return diameter * f;
}

function place(length, width, nx, ny, pattern) {
  const sx = length / nx, sy = width / ny, out = [];
  for (let j = 0; j < ny; j++) {
    // Hexagonal rows are shifted a quarter spacing each way, so neighbors sit half a spacing apart.
    const start = pattern === 'hex' && ny > 1 ? (j % 2 ? 0.75 : 0.25) : 0.5;
    for (let i = 0; i < nx; i++) out.push({ x: (i + start) * sx, y: (j + 0.5) * sy });
  }
  return out;
}

/** Share of the listening area inside at least one coverage circle, sampled on a grid. */
export function coveredFraction(positions, radius, length, width, samples = 80) {
  let hit = 0;
  for (let i = 0; i <= samples; i++) for (let j = 0; j <= samples; j++) {
    const x = (i / samples) * length, y = (j / samples) * width;
    if (positions.some((p) => Math.hypot(p.x - x, p.y - y) <= radius + 1e-9)) hit++;
  }
  return hit / (samples + 1) ** 2;
}

/** length and width describe the listening area, which may be part of a room or a partial scan. */
export function layoutSpeakers({
  length, width, speakerHeight, earHeight = DEFAULTS.earHeight, coverageAngle = DEFAULTS.coverageAngle,
  pattern = DEFAULTS.pattern, density = DEFAULTS.density,
}) {
  requirePositive({ length, width });
  const diameter = coverageDiameter({ speakerHeight, earHeight, coverageAngle });
  const s = maxSpacing(diameter, pattern, density);
  const rowMax = pattern === 'hex' ? (s * Math.sqrt(3)) / 2 : s;
  const n = (len, max) => Math.max(1, Math.ceil(len / max - 1e-6));
  const nx0 = n(length, s), ny0 = n(width, rowMax);
  let best = null;
  // Hexagonal rows leave notches at the walls, so add speakers until the area is covered.
  const extra = pattern === 'hex' && density !== 'edge' ? 3 : 0;
  for (let a = 0; a <= extra; a++) for (let b = 0; b <= extra; b++) {
    const nx = nx0 + a, ny = ny0 + b;
    if (best && nx * ny >= best.count) continue;
    const positions = place(length, width, nx, ny, pattern);
    const covered = coveredFraction(positions, diameter / 2, length, width);
    if (!extra || covered >= 0.999) best = { count: nx * ny, columns: nx, rows: ny, positions, covered };
  }
  if (!best) {
    const positions = place(length, width, nx0 + extra, ny0 + extra, pattern);
    best = { count: positions.length, columns: nx0 + extra, rows: ny0 + extra, positions, covered: coveredFraction(positions, diameter / 2, length, width) };
  }
  const [gain, variation] = LEVEL_TABLE[pattern][density];
  const warnings = [];
  if (coverageAngle > 120) warnings.push('Above 120 degrees, distance loss alone exceeds 6 dB at the edge. Use the listening-plane angle, not the polar angle.');
  if (density === 'edge') warnings.push('Edge to edge leaves gaps between circles by design.');
  if (best.covered < 0.999 && density !== 'edge') warnings.push('Part of the area is outside every coverage circle.');
  return {
    ...best, diameter, maxSpacing: s,
    spacingX: length / best.columns, spacingY: width / best.rows,
    levelGainDb: gain, levelVariationDb: variation, warnings,
  };
}
