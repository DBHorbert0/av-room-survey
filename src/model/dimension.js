// One measurable value. The scanned number is never overwritten:
//   { scanned: meters|null, override: meters|null, verified: bool }
export const scanned = m => ({ scanned: m, override: null, verified: false });
export const entered = (m, verified = false) => ({ scanned: null, override: m, verified });

/** The value to use everywhere: the entered one if there is one, else the scan. */
export const valueOf = d => d?.override ?? d?.scanned ?? null;

/** 'verified' | 'entered' | 'scanned' | 'missing' */
export function statusOf(d) {
  if (valueOf(d) == null) return 'missing';
  if (d.verified) return 'verified';
  return d.override != null ? 'entered' : 'scanned';
}
