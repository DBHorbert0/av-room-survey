// Furniture and displays from the USDZ that RoomPlan writes, seen in one RoomTrace export:
// a zip of readable .usda files, one per item, each with its category, id, size and position.
// Only the items are read. Walls serve to line the file up with the room it belongs to.
const ROOM_PARTS = ['wall', 'door', 'window', 'opening', 'floor', 'ceiling'];
const NUM = '[-+]?[\\d.]+(?:e[-+]?\\d+)?';
const numbers = s => (s.match(new RegExp(NUM, 'gi')) ?? []).map(Number);

/** files: the unpacked zip, [{ name, bytes }] -> { walls, objects }, each { id, kind, center:[x,y,z], axis:[x,z], width, height, depth }, or null */
export function readUsdz(files) {
  const all = files.filter(f => /\.usda$/i.test(f.name)).map(f => ({ name: f.name, text: new TextDecoder().decode(f.bytes) }));
  const items = new Map();
  // The same item can be present in several styles; the box style is exact and comes first.
  for (const f of all.sort((a, b) => /Parametric\//.test(b.name) - /Parametric\//.test(a.name))) {
    const it = readItem(f.text);
    if (it && !items.has(it.id)) items.set(it.id, it);
  }
  const list = [...items.values()];
  return list.length ? { walls: list.filter(i => i.kind === 'wall'), objects: list.filter(i => !ROOM_PARTS.includes(i.kind)) } : null;
}

function readItem(text) {
  const category = text.match(/string Category = "([A-Za-z ]+)/)?.[1], id = text.match(/string UUID = "([^"]+)"/)?.[1];
  const m = numbers(text.match(/matrix4d xformOp:transform = \(([^\n]+)\)/)?.[1] ?? '');
  const unit = Number(text.match(/metersPerUnit = ([\d.]+)/)?.[1] ?? 0.01); // the format's own default is centimeters
  if (!category || !id || m.length !== 16 || /upAxis = "Z"/.test(text)) return null;
  let size = numbers(text.match(/xformOp:scale = \(([^)]+)\)/)?.[1] ?? '');
  if (size.length !== 3) { // no box: measure the shape itself, which is drawn around its center
    const p = numbers(text.match(/point3f\[\] points = \[([^\]]+)\]/)?.[1] ?? '');
    size = [0, 1, 2].map(k => { let lo = Infinity, hi = -Infinity; for (let i = k; i < p.length; i += 3) { lo = Math.min(lo, p[i]); hi = Math.max(hi, p[i]); } return hi - lo; });
  }
  const [width, height, depth] = size.map(v => v * unit);
  if (![...m, width, height, depth].every(Number.isFinite) || !(width > 0 && height > 0)) return null;
  const kind = category.trim().replace(/ (.)/g, (_, c) => c.toUpperCase()).replace(/^./, c => c.toLowerCase());
  return { id, kind, center: [m[12] * unit, m[13] * unit, m[14] * unit], axis: [m[0], m[2]], width, height, depth };
}
