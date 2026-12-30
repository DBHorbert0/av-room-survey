// Projector light and direct view LED pixel pitch. Meters unless a name says otherwise. No interface code.
//
// SOURCES
//  [A] Lumens = (L x C x A / Sg) / Dr. L ambient light on the screen (foot-candles), C contrast ratio,
//      A area (sq ft), Sg screen gain, Dr derating. AVIXA AV math course notes; its worked example is
//      6 fc, 15:1, 96 x 60 in, gain 1, derating 0.75 = 4,800 lumens.
//  [B] Contrast by use: 7 passive, 15 basic decisions, 50 critical decisions, 80 full-motion video:
//      ANSI/INFOCOMM 3M-2011, as listed by av-info.eu.
//  [C] At least 15 foot-lamberts in any room; lamp projectors derated to 75%, laser not: legrandscreencalculator.com.
//  [D] Pitch: visual acuity distance = pitch x 3438; comfortable distance is half of that in the published
//      tables; 10x rule = 10 ft for each mm. Planar and AVIXA.
// ASSUMPTION
//  COMMON_PITCHES are typical indoor products, not from a standard.
import { requirePositive } from './units.js';

const SQFT = 0.3048 ** 2, FT = 0.3048;
export const MIN_FOOTLAMBERTS = 15; // [C]
export const COMMON_PITCHES = Object.freeze([0.6, 0.7, 0.9, 1.2, 1.5, 1.8, 2.5, 3.1, 3.9, 4.8]); // mm
/** Meters of viewing distance for each mm of pitch. [D] */
export const PITCH_RULES = Object.freeze({ comfort: 1.719, acuity: 3.438, tenx: 10 * FT });

/** -> lumens needed, and what sets them. lumens: a projector to check, or null. */
export function projectorLight({ width, height, ambientFc, contrast = 15, gain = 1, derate = 0.75, lumens = null }) {
  requirePositive({ width, height, contrast, gain, derate });
  if (!(ambientFc >= 0)) throw new RangeError('Ambient light must be zero or more');
  const area = width * height / SQFT, forContrast = ambientFc * contrast * area / gain / derate, forBrightness = MIN_FOOTLAMBERTS * area / gain / derate;
  const needed = Math.max(forContrast, forBrightness), used = lumens ?? needed, light = used * derate / area; // foot-candles from the projector
  return { areaSqFt: area, needed, limit: forContrast >= forBrightness ? 'contrast' : 'brightness', footLamberts: light * gain, contrast: ambientFc > 0 ? light * gain / ambientFc : null, enough: used >= needed * 0.999 };
}

/** The coarsest pitch, in mm, that suits the nearest viewer and still shows `columns` pixels across (0: any). */
export function ledPitch({ width, height, nearest, rule = 'comfort', columns = 1920 }) {
  requirePositive({ width, height, nearest });
  const forViewer = nearest / PITCH_RULES[rule], forPixels = columns ? width * 1000 / columns : Infinity, most = Math.min(forViewer, forPixels);
  const pitch = COMMON_PITCHES.filter((p) => p <= most + 1e-6).at(-1) ?? null, used = pitch ?? most;
  return { forViewer, forPixels, pitch, limit: forViewer <= forPixels ? 'viewer' : 'pixels', columns: Math.round(width * 1000 / used), rows: Math.round(height * 1000 / used), acuity: used * PITCH_RULES.acuity, comfort: used * PITCH_RULES.comfort };
}
