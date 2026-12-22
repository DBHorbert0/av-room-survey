// Reads and writes plain .zip files, so a survey can travel as one file and still
// open as ordinary files anywhere. No interface code.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** files: [{ name, bytes }] -> list of Uint8Arrays, ready for new Blob(). Stored as is: photos do not shrink further. */
export function writeZip(files, when = new Date()) {
  const out = [], index = [];
  const time = when.getHours() << 11 | when.getMinutes() << 5 | when.getSeconds() >> 1;
  const date = when.getFullYear() - 1980 << 9 | when.getMonth() + 1 << 5 | when.getDate();
  let at = 0;
  for (const { name, bytes } of files) {
    const n = new TextEncoder().encode(name), crc = crc32(bytes);
    // Fields shared by the entry's own header and its line in the index.
    const common = v => { [[20, 2], [0x0800, 2], [0, 2], [time, 2], [date, 2], [crc, 4], [bytes.length, 4], [bytes.length, 4], [n.length, 2], [0, 2]].forEach(f => v.put(...f)); };
    const head = writer(30 + n.length); head.put(0x04034b50, 4); common(head); head.bytes.set(n, 30);
    const line = writer(46 + n.length); line.put(0x02014b50, 4); line.put(20, 2); common(line);
    line.put(0, 2); line.put(0, 2); line.put(0, 2); line.put(0, 4); line.put(at, 4); line.bytes.set(n, 46);
    out.push(head.bytes, bytes); index.push(line.bytes);
    at += head.bytes.length + bytes.length;
  }
  const size = index.reduce((s, b) => s + b.length, 0), end = writer(22);
  [[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [at, 4], [0, 2]].forEach(f => end.put(...f));
  return [...out, ...index, end.bytes];
}
function writer(size) {
  const bytes = new Uint8Array(size), v = new DataView(bytes.buffer);
  let at = 0;
  return { bytes, put(value, width) { if (width === 2) v.setUint16(at, value, true); else v.setUint32(at, value, true); at += width; } };
}

export const isZip = b => b.length > 21 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5);

/** -> [{ name, bytes }]. Also opens zips made by the Files app or a computer, which are compressed. */
export async function readZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), damaged = () => new Error('The zip file is damaged or incomplete.');
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw damaged();
  const files = [];
  let total = 0;
  try {
    let at = v.getUint32(end + 16, true);
    for (let i = v.getUint16(end + 10, true); i > 0; i--) {
      if (v.getUint32(at, true) !== 0x02014b50) throw damaged();
      const method = v.getUint16(at + 10, true), crc = v.getUint32(at + 16, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true);
      const n = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + n));
      at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      if (name.endsWith('/') || /(^|\/)(__MACOSX\/|\.)/.test(name)) continue;
      if ((total += size) > 1e9) throw new Error('The zip file is too large to open here.');
      const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      if (from + packed > bytes.length) throw damaged();
      let data = bytes.slice(from, from + packed);
      if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
      else if (method) throw damaged();
      if (data.length !== size || crc32(data) !== crc) throw damaged();
      files.push({ name, bytes: data });
    }
  } catch (e) { throw e instanceof RangeError || e instanceof TypeError ? damaged() : e; }
  return files;
}
