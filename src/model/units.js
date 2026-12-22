// Meters inside, feet and inches for people. No interface code.
export const M_PER_IN = 0.0254;
export const M_PER_FT = 0.3048;

/** Meters to 12'-6 1/2". denom 2 = nearest half inch, 8 = nearest eighth. */
export function formatFtIn(m, denom = 2) {
  if (m == null || !Number.isFinite(m)) return '?';
  const total = Math.round((Math.abs(m) / M_PER_IN) * denom);
  const ft = Math.floor(total / (12 * denom));
  const rest = total - ft * 12 * denom;
  const inch = Math.floor(rest / denom);
  let n = rest - inch * denom, d = denom;
  while (n && n % 2 === 0) { n /= 2; d /= 2; }
  return `${m < 0 && total ? '-' : ''}${ft}'-${inch}${n ? ` ${n}/${d}` : ''}"`;
}

/** "6", "6.5", "1/2" or "6 1/2" to a number. Empty is 0; anything else is NaN. */
export function parseNumber(text) {
  const s = String(text ?? '').trim().replace(',', '.');
  if (!s) return 0;
  const f = s.match(/^(?:(\d+)[\s-]+)?(\d+)\/(\d+)$/);
  if (f) return +f[3] ? (+f[1] || 0) + f[2] / f[3] : NaN;
  return /^(\d+\.?\d*|\.\d+)$/.test(s) ? +s : NaN;
}

/** Feet box plus inches box (either may be empty) to meters, or NaN. */
export const fromFtIn = (ft, inches) => parseNumber(ft) * M_PER_FT + parseNumber(inches) * M_PER_IN;

/** Meters to { ft, inches } for filling the two boxes, to the nearest 1/8 inch. */
export function toFtIn(m) {
  const eighths = Math.round(m / M_PER_IN * 8);
  const ft = Math.floor(eighths / 96);
  return { ft, inches: (eighths - ft * 96) / 8 };
}

export const formatArea = m2 => `${Math.round(m2 / (M_PER_FT * M_PER_FT)).toLocaleString('en-US')} sq ft`;
