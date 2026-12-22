// Apple RoomPlan CapturedRoom JSON, at the top level or nested inside another file.
// Based on Apple's documentation and one public sample. Meters, y up, 4x4 transform
// stored column by column, position is the center of the item.
const isSurface = s => Array.isArray(s?.dimensions) && s.dimensions.length === 3 && Array.isArray(s?.transform);

export const appleRoom = {
  name: 'Apple RoomPlan',
  find(json, depth = 0) {
    if (!json || typeof json !== 'object' || depth > 5) return null;
    if (Array.isArray(json.walls) && json.walls.some(isSurface)) return json;
    for (const v of Object.values(json)) {
      const hit = this.find(v, depth + 1);
      if (hit) return hit;
    }
    return null;
  },
  read(r) {
    const notes = [];
    const list = (name, items) => {
      const all = Array.isArray(items) ? items : [], ok = all.filter(s => isSurface(s) && base(s));
      if (ok.length < all.length) notes.push(`${all.length - ok.length} ${name} could not be read and were left out.`);
      return ok;
    };
    const walls = list('walls', r.walls).map(s => ({
      ...base(s), axis: axis(s), thickness: s.dimensions[2], curved: !!s.curve, topProfile: unevenTop(s) ? s.polygonCorners.map(p => [p[0], p[1]]) : null,
    }));
    const openings = [['door', 'doors'], ['window', 'windows'], ['opening', 'openings']].flatMap(([kind, key]) =>
      list(key, r[key]).map(s => ({ ...base(s), kind, wallId: s.parentIdentifier ?? undefined })));
    const objects = list('objects', r.objects).map(s => ({
      ...base(s), kind: caseName(s.category) ?? 'object', axis: axis(s), depth: s.dimensions[2],
    }));
    return { walls, openings, objects, importNotes: notes };
  },
};

const matrix = s => s.transform.flat();
const axis = s => { const m = matrix(s); return [m[0], m[2]]; };
function base(s) {
  const m = matrix(s), [width, height] = s.dimensions;
  if (m.length !== 16 || ![...m, ...s.dimensions].every(Number.isFinite) || !(width > 0 && height > 0)) return null;
  return { id: s.identifier, center: [m[12], m[13], m[14]], width, height, confidence: caseName(s.confidence) };
}
// Swift writes enum cases as {"door":{...}} or as plain strings.
const caseName = c => (typeof c === 'string' ? c : c && typeof c === 'object' ? Object.keys(c)[0] : undefined);

function unevenTop(s) {
  const pts = s.polygonCorners;
  if (!Array.isArray(pts) || !pts.length) return false;
  const [w, h] = s.dimensions;
  return pts.some(p => Math.abs(Math.abs(p[0]) - w / 2) > 0.05 || Math.abs(Math.abs(p[1]) - h / 2) > 0.05);
}
