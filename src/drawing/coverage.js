// Plans with calculator results on them, for the screen and the report. No interface code.
import { insideWalls } from '../model/geometry.js';
import { formatFtIn, formatArea } from '../model/units.js';
import { ZONE_TYPES, zoneSize, zoneOutlines, zoneBorder, inZone } from '../model/zones.js';
import { baseOf, isDisplay, isCamera, suffix } from '../model/kinds.js';
import { displaysTogether, camerasTogether, stretchAt } from '../calculators/together.js';
import { viewBand } from '../calculators/display.js';
import { PEOPLE, isStanding, lookPoint } from '../model/people.js';
import { TILES, tileLines, tileSplits } from '../model/ceiling.js';
import { Sheet, INK, GREY, LIGHT, RED, WHITE } from './sheet.js';

export const COLORS = {
  area: '#a07800', display: '#1f2a44', speakers: '#1a5fb4', arrays: '#0b7a55', table: '#8a3ab9', camera: '#c2570c', vipcam: '#8c1d4f', prescam: '#6a4bb5', tiles: '#aab2b8', people: '#b45309', furniture: '#6d4f36',
  ratio4: '#b3261b', ratio6: '#c2570c', ratio8: '#a07800', bdm: '#0b7a55', adm: '#5b6065', desktop: '#8a3ab9', legrand: '#00838f',
};
const DISPLAYS = ['#1f2a44', '#b5179e', '#00838f', '#7a5a00', '#5b6065', '#3f51b5'];
/** Each display has its own color, so their coverage can be told apart. Cameras go by their kind. */
export const colorOf = kind => (isDisplay(kind) ? DISPLAYS[((+suffix(kind) || 1) - 1) % DISPLAYS.length] : COLORS[baseOf(kind)]);
/** The 4/6/8 rule on the plan: [times the image height, color, what it is good for]. */
export const BANDS = [[4, '#0b7a55', 'analytical, basic and passive use'], [6, '#e0a100', 'basic and passive use'], [8, '#c2570c', 'passive use']];
const ALPHA = 0.25, HEAT_ALPHA = 0.5;
/** The heatmap: [up to this share of the farthest seat allowed, color, words]. */
export const HEAT = [[0.5, '#0b7a55', 'Up to half the farthest seat allowed'], [0.75, '#7fae2e', 'Up to three quarters'], [1, '#e0a100', 'Up to the farthest seat allowed'], [1.25, '#e0661b', 'Up to a quarter too far'], [Infinity, '#b3261b', 'Farther than that'], [null, '#7a8288', 'Too far to the side, or behind it']];
const heatColor = q => (q === Infinity ? HEAT.at(-1) : HEAT.find(([most]) => q <= most + 1e-6))[1];
/** The content whose heatmap is among the layers: A, B, all, or null. */
export const heatOf = layers => layers.find(k => /^heat:/.test(k))?.slice(5) ?? null;
/** Results that are not hidden one by one. */
const found = (calcs, test, hidden = []) => Object.keys(calcs).filter(k => test(k) && calcs[k].result && !hidden.includes(k));
const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** What each layer on an overall plan stands for: [{ key, color, text }]. */
export function planKey(all, layers, room, hidden = []) {
  const r = Object.fromEntries(Object.entries(all).map(([k, c]) => [k, c.result])), out = [];
  const add = (key, text) => { if (layers.includes(key) && text) out.push({ key, color: COLORS[key], text }); };
  if (layers.includes('area')) for (const z of room.zones) out.push({ key: 'area', color: ZONE_TYPES[z.type].color, text: `${zoneLabel(z)}, ${formatArea(zoneSize(z))}` });
  add('people', room.people.length && `${room.people.length === 1 ? '1 person' : `${room.people.length} people`} placed. The line shows where each one looks`);
  add('furniture', room.objects.length && count(room.objects.length, 'piece') + ' of furniture');
  const screens = found(all, isDisplay, hidden), cams = found(all, isCamera, hidden), named = (k, plain) => all[k].name ?? plain;
  if (layers.includes('display')) for (const k of screens) out.push({ key: k, color: colorOf(k), text: `${named(k, 'Display')}, ${Math.round(r[k].chosen.diagonal / 0.0254)}" diagonal${screens.length > 1 ? `, content ${r[k].content}` : ''}` });
  add('speakers', r.speakers && count(r.speakers.count, 'ceiling speaker'));
  add('arrays', r.arrays?.count != null && count(r.arrays.count, 'ceiling microphone array'));
  add('table', r.table?.spots && count(r.table.count, 'table microphone'));
  if (layers.includes('camera')) for (const k of cams) { const room = baseOf(k) === 'camera'; out.push({ key: k, color: colorOf(k), text: `${named(k, room ? 'Camera' : baseOf(k) === 'vipcam' ? 'VIP camera' : 'Presenter camera')}, ${+r[k].hfov.toFixed(1)} degree view${room && !hidden.includes(`fov:${k}`) ? '. Red dots are out of view' : ''}` }); }
  add('tiles', room.ceiling && room.walls.length && `Ceiling tiles, ${TILES[room.ceiling.tile]}. ${room.ceiling.edge ? 'Edge tiles as entered' : 'Assumed centered'}`);
  const heat = heatOf(layers), has = heat && (heat === 'all' || screens.some(k => r[k].content === heat));
  if (screens.length && layers.includes('display') && has) HEAT.forEach(([, color, text], i) => out.push({ key: `heat${i}`, color, text: i ? text : `Heatmap of ${heat === 'all' ? 'every content' : `content ${heat}`}. ${text}` }));
  else if (screens.length && layers.includes('display') && !hidden.includes('cover') && screens.some(k => !hidden.includes(`cover:${k}`))) {
    const { mode } = r[screens[0]], many = new Set(screens.map(k => r[k].content)).size > 1, reach = r[screens[0]].reaches.find(m => m.key === mode);
    if (mode === 'ratio') for (const [x, color, use] of BANDS) out.push({ key: `band${x}`, color, text: `Within ${x}x image height: ${use}` });
    else out.push({ key: 'band', color: COLORS[mode], text: `Viewing coverage, ${reach.label}` });
    out.push({ key: 'missed', color: RED, text: `Crosses cannot see ${many ? 'every content' : 'a display'} well enough${mode === 'ratio' ? ` at ${Math.round(r[screens[0]].farthestForChosen / r[screens[0]].chosen.height)}x` : ''}` });
  }
  if (layers.includes('display')) for (const k of screens) for (const m of r[k].reaches) if (layers.includes(m.key)) out.push({ key: m.key, color: COLORS[m.key], text: `${m.label}: ${all[k].name ?? 'this display'} reaches ${formatFtIn(m.reach)}${m.depth ? ' of room depth' : ''}` });
  return out;
}

export const zoneLabel = z => z.name || z.tag || (z.type === 'exclude' ? 'Exclusion' : ZONE_TYPES[z.type].name);

/** What to draw on top of the room for each kind of result, and how far from it circles reach. */
const spotsOf = (kind, c) => {
  const r = c?.result;
  if (!r) return { spots: [], reach: 0 };
  if (kind === 'speakers') return { spots: r.positions, reach: r.diameter / 2 };
  if (kind === 'arrays') return { spots: r.positions, reach: r.reach };
  if (kind === 'table') return { spots: r.spots ?? [], reach: c.values.pickupRadius };
  return { spots: [], reach: 0 };
};

/**
 * Draws the room and the chosen layers inside the box x, y, w, h.
 * calcs: { kind: result of runCalc }. fixed: keep the scale of the room alone, so it holds still while items move.
 * layers can hold 'heat:A' for a heatmap of one content, or 'heat:all'. It takes the place of the coverage cones.
 * hidden: displays and cameras left out one by one, 'fov:camera' for a camera's view only, 'cover:display' for one display's coverage, 'cover' for all of it.
 * view: { k, c: plan point in the middle } to zoom. font: size of the words on it.
 * -> { P: plan meters to points, k: points for each meter, c: plan point in the middle, fit: k that shows it all }
 */
export function drawPlan(s, box, room, calcs, layers, { fixed = false, pad = 16, view = null, font = 7.5, hidden = [] } = {}) {
  const on = k => layers.includes(k), b = { ...room.bounds };
  if (!fixed) for (const kind of ['speakers', 'arrays', 'table']) if (on(kind)) {
    const { spots, reach } = spotsOf(kind, calcs[kind]); // widened so no circle runs into the text around the plan
    for (const p of spots) { b.minX = Math.min(b.minX, p[0] - reach); b.maxX = Math.max(b.maxX, p[0] + reach); b.minZ = Math.min(b.minZ, p[1] - reach); b.maxZ = Math.max(b.maxZ, p[1] + reach); }
  }
  const fit = Math.min((box.w - 2 * pad) / Math.max(b.maxX - b.minX, 0.5), (box.h - 2 * pad) / Math.max(b.maxZ - b.minZ, 0.5));
  const k = view?.k ?? fit;
  const c0 = view?.c ?? [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2], P = ([x, z]) => [box.x + box.w / 2 + (x - c0[0]) * k, box.y + box.h / 2 + (z - c0[1]) * k];

  const order = Object.keys(ZONE_TYPES), zones = on('area') ? [...room.zones].sort((p, q) => order.indexOf(p.type) - order.indexOf(q.type)) : [];
  for (const z of zones) {
    const { fill, color } = ZONE_TYPES[z.type], group = z.shape === 'group';
    for (const ring of zoneOutlines(z)) s.poly(ring.map(P), { fill, stroke: group ? null : color, w: 0.9, dash: [4, 2] });
    if (group) for (const [p, q] of zoneBorder(z)) s.line(...P(p), ...P(q), { stroke: color, w: 0.9, dash: [4, 2] });
  }
  const screens = on('display') ? found(calcs, isDisplay, hidden) : [], heat = heatOf(layers), heated = heat && (heat === 'all' || screens.some(d => calcs[d].result.content === heat)), covers = heated || hidden.includes('cover') ? [] : screens.filter(d => !hidden.includes(`cover:${d}`)), bandLabels = [];
  const clear = (p, d) => Math.min(Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ), ...room.edges.flatMap(({ a, b: e }) => { // how far the room goes that way
    const f = [e[0] - a[0], e[1] - a[1]], den = d[0] * f[1] - d[1] * f[0], q = [a[0] - p[0], a[1] - p[1]];
    if (Math.abs(den) < 1e-9) return [];
    const t = (q[0] * f[1] - q[1] * f[0]) / den, u = (q[0] * d[1] - q[1] * d[0]) / den;
    return t > 0.01 && u >= 0 && u <= 1 ? [t] : [];
  }));
  if (heated) { // cells of one color in a row are drawn as one
    const list = screens.map(d => calcs[d].result), step = Math.max(0.1, (b.maxX - b.minX) / 120, (b.maxZ - b.minZ) / 120), free = p => (!room.closed || insideWalls(p, room.edges)) && !room.zones.some(z => z.type === 'exclude' && inZone(p, z));
    for (let z = room.bounds.minZ; z < room.bounds.maxZ - 0.01; z += step) {
      let from = null, was = null; const end = x => { if (was) s.poly([[from, z], [x, z], [x, Math.min(room.bounds.maxZ, z + step)], [from, Math.min(room.bounds.maxZ, z + step)]].map(P), { fill: was, alpha: HEAT_ALPHA, stroke: null }); };
      for (let x = room.bounds.minX; ; x += step) {
        const last = x >= room.bounds.maxX - 0.01, p = [x + step / 2, z + step / 2], color = !last && free(p) ? heatColor(stretchAt(list, heat, p)) : null;
        if (color !== was) { end(Math.min(x, room.bounds.maxX)); from = x; was = color; }
        if (last) break;
      }
    }
  }
  const corners = room.edges.map(e => e.a);
  for (const d of covers) {
    const r = calcs[d].result, own = r.reaches.find(m => m.key === r.mode), rings = r.mode === 'ratio' ? BANDS.map(([x, color], i) => ({ near: r.chosen.height * (BANDS[i - 1]?.[0] ?? 0), far: r.chosen.height * x, color, label: `${x}x` })) : [{ near: 0, far: r.farthestForChosen, color: COLORS[r.mode], label: own.label }];
    for (const { near, far, color, label } of rings) {
      const ring = viewBand(r, near, far, clear, r.mode === 'legrand', corners);
      s.poly(ring.map(P), { fill: color, alpha: ALPHA, stroke: null });
      const tip = [0, 1].map(i => r.center[i] - r.wall.out[i] * Math.min(far, clear(r.center, r.wall.out.map(x => -x)))); // named where the band ends, straight ahead
      if (clear(r.center, r.wall.out.map(x => -x)) > near + 0.3) bandLabels.push([tip, r.wall.out, label, color]);
    }
    const cone = viewBand(r, 0, rings.at(-1).far, clear, r.mode === 'legrand', corners);
    s.poly(cone.map(P), { stroke: colorOf(d), w: 1.2, fill: null });
    // Open lines from both ends of the image to where the cone starts. Between them no one sees the whole image from a fair angle.
    for (const e of [-1, 1]) s.line(...P([0, 1].map(i => r.center[i] + r.wall.u[i] * e * r.chosen.width / 2)), ...P(cone[0]), { stroke: colorOf(d), w: 1.2 });
  }
  if (on('tiles') && room.ceiling) for (const [p, q] of [...tileLines(room, room.ceiling), ...tileSplits(room, ['speakers', 'arrays'].filter(on).flatMap(k => spotsOf(k, calcs[k]).spots))]) s.line(...P(p), ...P(q), { stroke: COLORS.tiles, w: 0.5 });
  const at = ([p, q], o) => P([o.center[0] + (p * o.axis[0] * o.width - q * o.axis[1] * o.depth) / 2, o.center[1] + (p * o.axis[1] * o.width + q * o.axis[0] * o.depth) / 2]); // p and q run from -1 to 1 across it
  for (const o of room.objects) {
    const [ax, az] = o.axis, c = P(o.center), w = o.width * k / 2, d = o.depth * k / 2;
    s.poly([[-w, -d], [w, -d], [w, d], [-w, d]].map(([p, q]) => [c[0] + p * ax - q * az, c[1] + p * az + q * ax]), { stroke: on('furniture') ? COLORS.furniture : GREY, w: on('furniture') ? 1.1 : 0.5, fill: o.kind === 'column' ? LIGHT : null });
    if (on('furniture') && ['chair', 'sofa', 'lectern'].includes(o.kind) && o.faced) s.line(...at([-0.8, -0.8], o), ...at([0.8, -0.8], o), { stroke: COLORS.furniture, w: 2 }); // its back
    if (on('furniture') && !['chair', 'column'].includes(o.kind) && Math.min(w, d) > font * 0.8 && Math.max(w, d) * 2 > o.label.length * font * 0.6) s.text(...c, o.label, { size: font * 0.85, color: COLORS.furniture, halo: true });
  }
  if (covers.length) {
    const { missed } = displaysTogether(screens.map(d => calcs[d].result)), step = Math.ceil(missed.length / 250);
    missed.forEach((p, i) => { if (i % step === 0) { const [x, y] = P(p); for (const e of [-1, 1]) s.line(x - 2, y - 2 * e, x + 2, y + 2 * e, { stroke: RED, w: 0.8 }); } });
  }
  const cams = on('camera') ? found(calcs, isCamera, hidden).map(k => ({ ...calcs[k].result, color: colorOf(k), kind: k })) : [];
  const seeing = cams.filter(c => !hidden.includes(`fov:${c.kind}`)), rooms = seeing.filter(c => baseOf(c.kind) === 'camera'); // VIP and presenter cameras leave the rest out on purpose
  if (rooms.length) {
    const { missed } = camerasTogether(rooms), step = Math.ceil(missed.length / 250);
    missed.forEach((m, i) => { if (i % step === 0) s.circle(...P(m.p), 1.1, { fill: RED, stroke: null }); });
  }
  for (const kind of ['arrays', 'speakers', 'table']) if (on(kind)) {
    const { spots, reach } = spotsOf(kind, calcs[kind]), color = COLORS[kind];
    for (const p of spots) if (reach) s.circle(...P(p), +(reach * k).toFixed(2), { stroke: color, w: 0.8, fill: null });
    for (const p of spots) {
      const [x, y] = P(p);
      if (kind === 'arrays') s.rect(x - 4.5, y - 4.5, 9, 9, { fill: color, stroke: null }); else s.circle(x, y, kind === 'table' ? 2.6 : 3.2, { fill: color, stroke: null });
    }
  }
  for (const w of room.walls) {
    const T = 4, a = P(w.a), e = P(w.b), at = (x, t) => [a[0] + w.u[0] * x * k + w.out[0] * t, a[1] + w.u[1] * x * k + w.out[1] * t];
    s.poly([a, e, at(w.length, T), at(0, T)], { fill: '#3a3e42', stroke: '#3a3e42', w: 0.5 });
    for (const o of w.openings) s.poly([at(o.x0, 0), at(o.x1, 0), at(o.x1, T), at(o.x0, T)], { fill: WHITE, stroke: INK, w: 0.4 });
    s.text(...at(w.length / 2, T + font * 0.9), w.label, { size: font, bold: true });
  }
  for (const cam of cams) {
    const w = cam.wall, far = Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ), edge = [box.x, box.y, box.x + box.w, box.y + box.h], c = P(cam.center);
    if (seeing.includes(cam)) for (const e of [-1, 1]) { // the edges of the picture, cut off at the frame of the plan
      const a = (cam.pan + e * cam.hfov / 2) * Math.PI / 180, d = [0, 1].map(i => w.u[i] * Math.sin(a) - w.out[i] * Math.cos(a));
      const t = Math.min(far * k, ...[0, 1].map(i => (Math.abs(d[i]) < 1e-9 ? Infinity : (edge[d[i] > 0 ? i + 2 : i] - c[i]) / d[i])));
      s.line(...c, c[0] + d[0] * t, c[1] + d[1] * t, { stroke: cam.color, w: 1 });
    }
    s.circle(...c, 4, { fill: cam.color, stroke: null });
    if (w.mount) s.line(...c, c[0] - w.out[0] * 11, c[1] - w.out[1] * 11, { stroke: cam.color, w: 3 }); // which way it faces
  }
  if (on('people')) for (const p of room.people) { // seen from above: shoulders, a head, and the way they look
    const c = P(p.point), to = lookPoint(p, room, calcs), a = Math.atan2(to[1] - p.point[1], to[0] - p.point[0]), f = [Math.cos(a), Math.sin(a)], r = Math.max(5, 0.23 * k), { color } = PEOPLE[p.type], reach = Math.min(r * 4, Math.hypot(to[0] - p.point[0], to[1] - p.point[1]) * k);
    if (reach > r) s.line(...c, c[0] + f[0] * reach, c[1] + f[1] * reach, { stroke: color, w: 1.2, dash: [3, 2] });
    s.poly(Array.from({ length: 20 }, (_, i) => { const t = i * Math.PI / 10, x = 0.5 * r * Math.cos(t), y = r * Math.sin(t); return [c[0] + f[0] * x - f[1] * y, c[1] + f[1] * x + f[0] * y]; }), { fill: color, stroke: WHITE, w: 0.6 });
    s.circle(c[0] + f[0] * r * 0.12, c[1] + f[1] * r * 0.12, r * 0.45, { fill: isStanding(p) ? WHITE : '#f3d9c4', stroke: color, w: 0.8 });
    s.text(c[0], c[1] + r + font * 0.8, p.name, { size: font * 0.9, bold: true, halo: true, color });
  }
  for (const z of zones) { // named just inside the top edge, clear of items in the middle
    const top = zoneOutlines(z).map(ring => ring.map(P).reduce((m, p) => [m[0] + p[0] / ring.length, Math.min(m[1], p[1])], [0, Infinity])).reduce((m, p) => (p[1] < m[1] ? p : m));
    s.text(top[0], top[1] + font * 1.1, zoneLabel(z), { size: font, bold: true, color: ZONE_TYPES[z.type].color });
  }
  for (const [p, out, label, color] of bandLabels) { const [x, y] = P(p); s.text(x + out[0] * font, y + out[1] * font, label, { size: font, bold: true, halo: true, color }); }
  const labels = [];
  for (const d of screens) {
    const r = calcs[d].result;
    const w = r.wall, half = r.chosen.width / 2, plan = (x, t) => [r.center[0] + w.u[0] * x - w.out[0] * t, r.center[1] + w.u[1] * x - w.out[1] * t], at = (x, t) => P(plan(x, t));
    const inRoom = p => (room.closed ? insideWalls(p, room.edges) : p[0] >= b.minX && p[0] <= b.maxX && p[1] >= b.minZ && p[1] <= b.maxZ);
    for (const m of r.reaches) if (on(m.key)) {
      const N = 90, line = Array.from({ length: N + 1 }, (_, i) => {
        if (m.depth) { const x = (i / N - 0.5) * 2 * (Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ)); return plan(x, m.reach); }
        const t = (i / N - 0.5) * Math.PI; return plan(m.reach * Math.sin(t), m.reach * Math.cos(t));
      });
      const shown = line.slice(1).flatMap((q, i) => (inRoom([(q[0] + line[i][0]) / 2, (q[1] + line[i][1]) / 2]) ? [[line[i], q, i]] : []));
      for (const [p, q] of shown) s.line(...P(p), ...P(q), { stroke: COLORS[m.key], w: 1.3 });
      if (!shown.length) continue;
      const order = [...shown].sort((p, q) => Math.abs(p[2] - N / 2) - Math.abs(q[2] - N / 2)).map(e => P(e[0])); // labels stay near the middle and off each other
      const spot = order.find(p => labels.every(o => Math.abs(o[1] - p[1]) > font * 1.2 || Math.abs(o[0] - p[0]) > font * 8)) ?? order[0];
      labels.push(spot); s.text(...spot, screens.length > 1 ? `${m.label} (${calcs[d].name})` : m.label, { size: font, bold: true, halo: true, color: COLORS[m.key] });
    }
    if (on('display')) {
      if (on('far') && r.far) { s.line(...P(r.center), ...P(r.far), { stroke: colorOf(d), w: 0.8, dash: [3, 2] }); s.circle(...P(r.far), 3, { fill: colorOf(d), stroke: null }); }
      s.poly([at(-half, 0), at(half, 0), at(half, 4 / k), at(-half, 4 / k)], { fill: colorOf(d), stroke: null });
      if (!fixed && calcs[d].name) s.text(...at(0, (4 + font) / k), calcs[d].name, { size: font, bold: true, halo: true, color: colorOf(d) }); // the screen has a badge there
    }
  }
  return { P, k, c: c0, fit };
}

/** One calculator's result. calc null: the empty room, to draw on. */
export const drawCoverage = (s, box, room, calc) => drawPlan(s, box, room, calc ? { [calc.kind]: calc } : {}, calc ? [isCamera(calc.kind) ? 'camera' : baseOf(calc.kind), 'area'] : []);

export function coverageSheet(room, calc, size = { w: 340, h: 260 }) {
  const s = new Sheet(size, 'Plan of the result');
  drawCoverage(s, { x: 0, y: 0, ...size }, room, calc);
  return s;
}
