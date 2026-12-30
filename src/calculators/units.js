// Units: the calculators work in meters and degrees. Feet and inches exist only here.
export const M_PER_FT = 0.3048;
export const M_PER_IN = 0.0254;
export const ft = (v) => v * M_PER_FT;
export const inch = (v) => v * M_PER_IN;
export const toFt = (m) => m / M_PER_FT;
export const toIn = (m) => m / M_PER_IN;
export const rad = (deg) => (deg * Math.PI) / 180;
export const deg = (r) => (r * 180) / Math.PI;

/** Meters to a string such as 12' 6". Rounds to the nearest inch. */
export function formatFeetInches(m) {
  if (!Number.isFinite(m)) return '';
  const total = Math.round(Math.abs(toIn(m)));
  const sign = m < 0 && total > 0 ? '-' : '';
  return `${sign}${Math.floor(total / 12)}' ${total % 12}"`;
}

/** "12' 6\"", "12 6", "12-6", "12.5" (feet) or "150\"" to meters. NaN if unreadable. */
export function parseFeetInches(text) {
  const s = String(text).trim().replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201c\u201d\u2033]|''/g, '"');
  const n = '(\\d+(?:\\.\\d+)?|\\.\\d+)';
  let m;
  if ((m = s.match(new RegExp(`^${n}\\s*(?:"|in)$`, 'i')))) return inch(+m[1]);
  if ((m = s.match(new RegExp(`^${n}\\s*(?:'|ft)?$`, 'i')))) return ft(+m[1]);
  if ((m = s.match(new RegExp(`^${n}\\s*(?:'|ft|-|\\s)\\s*${n}\\s*(?:"|in)?$`, 'i')))) return ft(+m[1]) + inch(+m[2]);
  return NaN;
}

/** Throws a RangeError that names the bad input. */
export function requirePositive(values) {
  for (const [name, v] of Object.entries(values)) {
    if (!Number.isFinite(v) || v <= 0) throw new RangeError(`${name} must be a number above zero`);
  }
}
