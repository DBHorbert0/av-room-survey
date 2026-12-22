// Keeps photo files on this device (IndexedDB) and the open survey's photos in memory,
// so drawing and saving never have to wait. Bytes are JPEG.
const KEEP = 30 * 86400e3; // photos no open survey uses are cleared after this long

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('av-survey-photos', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('photos');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); r.onblocked = () => no(new Error('blocked'));
});
let db;
/** Runs fn on the store and resolves with its request's result once the change is safely written. */
async function run(mode, fn) {
  const d = await (db ??= open().catch(e => { db = null; throw e; }));
  return new Promise((ok, no) => {
    const t = d.transaction('photos', mode), req = fn(t.objectStore('photos'));
    t.oncomplete = () => ok(req?.result); t.onerror = t.onabort = () => no(t.error ?? new Error('stopped'));
  });
}

const held = new Map(); // id -> { bytes, url }
const hold = (id, bytes) => { if (!held.has(id)) held.set(id, { bytes, url: URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })) }); };

export const photoStore = {
  bytes: id => held.get(id)?.bytes,
  url: id => held.get(id)?.url,
  /** Resolves true when the device kept them, false when they are only in memory. */
  async put(entries) {
    for (const [id, bytes] of entries) hold(id, bytes);
    try {
      await run('readwrite', s => { for (const [id, bytes] of entries) s.put({ bytes, saved: Date.now() }, id); });
      navigator.storage?.persist?.().catch(() => {});
      return true;
    } catch { return false; }
  },
  /** Brings a survey's photos into memory. Ones this device does not have stay missing. */
  async load(ids) {
    for (const id of ids) if (!held.has(id)) try { const r = await run('readonly', s => s.get(id)); if (r) hold(id, r.bytes); } catch { return; }
  },
  /** Clears old photos the open survey does not use, and marks the ones it does use as current. */
  async tidy(ids) {
    const use = new Set(ids);
    try {
      await run('readwrite', s => {
        const c = s.openCursor();
        c.onsuccess = () => {
          const at = c.result; if (!at) return;
          if (use.has(at.key)) { if (Date.now() - at.value.saved > 86400e3) at.update({ ...at.value, saved: Date.now() }); } else if (Date.now() - at.value.saved > KEEP) at.delete();
          at.continue();
        };
      });
    } catch { /* nothing to tidy */ }
  },
};

/** A picked picture as a JPEG no larger than needed for print. Redrawing also drops the location stored in the original. */
export async function shrink(file, longest = 1800) {
  const url = URL.createObjectURL(file), img = new Image();
  try {
    img.src = url;
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error(`${file.name || 'That file'} is not a picture this device can read.`)); });
    const k = Math.min(1, longest / Math.max(img.naturalWidth, img.naturalHeight));
    const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(img.naturalWidth * k)), height: Math.max(1, Math.round(img.naturalHeight * k)) });
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(ok => { c.toBlob(ok, 'image/jpeg', 0.8); });
    if (!blob) throw new Error('This device ran out of room to read the picture. Try fewer at once.');
    const out = { bytes: new Uint8Array(await blob.arrayBuffer()), width: c.width, height: c.height };
    c.width = c.height = 0; // frees the memory at once on iPhone
    return out;
  } finally { URL.revokeObjectURL(url); }
}
