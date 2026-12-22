// Pictures carried as text inside a scan file. No interface code.

/** base64 text -> { bytes, width, height } in pixels, or null when it is not a JPEG. */
export function readJpeg(text) {
  let bytes;
  try { bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0)); } catch { return null; }
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  // Walk the segments to the frame header, which holds the size.
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 0xff;) {
    const kind = bytes[i + 1];
    if (kind === 0xff) { i++; continue; }
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) {
      const height = bytes[i + 5] << 8 | bytes[i + 6], width = bytes[i + 7] << 8 | bytes[i + 8];
      return width && height ? { bytes, width, height } : null;
    }
    i += 2 + (bytes[i + 2] << 8 | bytes[i + 3]);
  }
  return null;
}
