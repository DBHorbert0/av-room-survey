// The plan workspace: one drawing where areas and equipment are shown, added, selected and moved. Screen code.
// The list beside it is plan-panel.js. Every finished change goes to the survey at once, so the app's Undo covers it.
import { setCalc, setPlaced, setShown, addZone, setZone, removeZones, setCeiling, setHidden, addGroup, dropGroup, addItem, removeItem, combineZones, separateZone, addPerson, setPerson, removePeople, CEILING_ITEMS } from '../model/calcs.js';
import { FURNITURE, addFurniture, moveFurniture, dropFurniture, axisFor, aheadOf } from '../model/furniture.js';
import { baseOf, isCamera, isDisplay, siblings, suffix, nextItem, isHidden, groupOf } from '../model/kinds.js';
import { isFree, mountOf, FREE, angleOf } from '../model/mounts.js';
import { ZONE_TYPES, zoneOutlines, zoneBorder, shapeFrom, zoneOutline, zoneDims, zoneSize, inZone, rectBetween } from '../model/zones.js';
import { ceilingGrid, tileSpot, landAll, tileStep, apart } from '../model/ceiling.js';
import { alignPoints, spacePoints, boxTakes } from '../model/arrange.js';
import { snapPoint, snapAlong, snapCorner, distances, planFrame } from '../model/snap.js';
import { runAll, kindsOf, nearestWall, sideBySide, gapOf } from '../calculators/survey-calcs.js';
import { resolveRoom } from '../model/resolve.js';
import { formatFtIn, formatArea } from '../model/units.js';
import { drawPlan, colorOf } from '../drawing/coverage.js';
import { Sheet } from '../drawing/sheet.js';
import { toSvg } from '../drawing/render.js';
import { planPanel } from './plan-panel.js';

export const ITEM = { speakers: 'speaker', arrays: 'ceiling mic', table: 'table mic' };
/** What can be put down with a tap: the items above, people and furniture. */
const ADDS = tool => !!ITEM[tool] || tool === 'people' || tool === 'furniture';
const BADGE = { display: 'D', camera: 'C', vipcam: 'V', prescam: 'P' }, isFar = kind => /^far/.test(kind);
const FOOT = 48; // room under the plan for the buttons on it
const GUIDE = '#c2185b', INCH = 0.0254, PICK = '#16181a', ANCHOR = '#00b0f0'; // the first item selected, which Align keeps in place
export const describe = z => { const d = zoneDims(z); return d ? (d.length === 1 ? `${formatFtIn(d[0])} across` : d.map(x => formatFtIn(x)).join(' x ')) : formatArea(zoneSize(z)); };

/** ui: the shared screen helpers from app.js. */
export function workspace(ui) {
  const { $, change, quiet, say, survey, store } = ui;
  // tool: select, area, tiles or one of ITEM. open: cards that are open, items: displays and cameras whose section is open. touch: the last press was a finger or Pencil.
  // sel: what is selected, as { kind, i }; for an area kind is 'zone' and i its id. view: the zoom, null to fit the room.
  const st = { tool: 'select', shape: 'rect', type: 'attendee', snap: true, items: new Set(), spot: null, look: 'ahead', who: 'vip', what: 'table', clip: null, touch: matchMedia('(pointer: coarse)').matches, sel: [], open: new Set(), view: null };
  let done = null, live = null, drag = null, pinch = null, guides = [], sketch = null, svg = null, size = null, map = null, space = false;
  const fingers = new Map();

  // ---- What is on the plan now. live replaces it while something is dragged. ----
  const now = () => {
    if (live) return live;
    if (done?.survey !== survey()) { const room = ui.room(); done = { survey: survey(), room, all: room.walls.length ? runAll(survey(), room) : {} }; }
    return done;
  };
  const shown = (s = now().survey) => s.calcs?.shown ?? [];
  const on = key => shown().includes(key);
  const show = (next, ...keys) => { const have = shown(next), more = keys.filter(k => !have.includes(k)); return more.length ? setShown(next, [...have, ...more]) : next; };
  const spots = kind => (kind === 'table' ? now().all.table?.result?.spots : now().all[kind]?.result?.positions) ?? [];
  const layerOf = kind => (isCamera(kind) ? 'camera' : isDisplay(kind) ? 'display' : isFar(kind) ? 'far' : { zone: 'area', person: 'people', object: 'furniture' }[kind] ?? kind);
  const personOf = id => now().room.people.find(p => p.id === id), objectOf = id => now().room.objects.find(o => o.id === id);
  // Displays and cameras are fixtures. Those on a wall slide along it, those on the ceiling, a table or a cart go anywhere.
  const fixture = kind => isDisplay(kind) || isCamera(kind), loose = kind => fixture(kind) && isFree(now().survey, kind), onWall = kind => fixture(kind) && !loose(kind), seen = kind => !isHidden(now().survey, kind), kinds = test => Object.keys(now().all).filter(k => test(k) && now().all[k].result), farOf = kind => now().all[`display${suffix(kind)}`]?.result?.far;
  const same = (x, y) => x.kind === y.kind && x.i === y.i, picked = h => st.sel.some(x => same(x, h)), pick = h => ({ kind: h.kind, i: h.i });
  const zoneOf = id => now().room.zones.find(z => z.id === id);
  /** Everything that can be moved, apart from areas. at: on the drawing. pos: on the plan. */
  const handles = () => {
    const { all } = now(), out = Object.keys(ITEM).filter(on).flatMap(kind => spots(kind).map((pos, i) => ({ kind, i, pos, at: map.P(pos) })));
    if (on('people')) for (const p of now().room.people) out.push({ kind: 'person', i: p.id, pos: p.point, at: map.P(p.point) });
    const badge = kind => { const list = siblings(now().survey, baseOf(kind)); return list.length > 1 ? list.indexOf(kind) + 1 : ''; };
    if (on('display')) for (const kind of kinds(isDisplay).filter(seen)) {
      const d = all[kind].result, n = badge(kind), more = { color: colorOf(kind) };
      out.push({ kind, pos: d.center, at: map.P(d.center), badge: `D${n}`, ...more });
      if (d.far && on('far')) out.push({ kind: `far${suffix(kind)}`, pos: d.far, at: map.P(d.far), badge: `F${n}`, ...more });
    }
    if (on('camera')) for (const kind of kinds(isCamera).filter(seen)) { const c = all[kind].result, q = map.P(c.center), off = loose(kind) ? 0 : 20; out.push({ kind, pos: c.center, at: [q[0] - c.wall.out[0] * off, q[1] - c.wall.out[1] * off], badge: `${BADGE[baseOf(kind)]}${badge(kind)}`, color: colorOf(kind) }); } // clear of the display's handle
    return out;
  };
  /** Furniture is picked anywhere on it, the smallest first. A little margin makes a chair easier to hit. */
  const objectsAt = (p, more = 0) => (on('furniture') ? now().room.objects.filter(o => { const d = [p[0] - o.center[0], p[1] - o.center[1]], [u, v] = o.axis; return Math.abs(d[0] * u + d[1] * v) <= o.width / 2 + more && Math.abs(d[1] * u - d[0] * v) <= o.depth / 2 + more; }).sort((a, b) => a.width * a.depth - b.width * b.depth) : []);
  const chunk = o => ({ kind: 'object', i: o.id, pos: o.center, at: map.P(o.center) });
  const cornersOf = o => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => [o.center[0] + (p * o.axis[0] * o.width - q * o.axis[1] * o.depth) / 2, o.center[1] + (p * o.axis[1] * o.width + q * o.axis[0] * o.depth) / 2]);
  /** Corners or rim points of the one selected area, to resize it. */
  const grips = () => {
    const turn = st.sel.length === 1 && fixture(st.sel[0].kind) && exists(st.sel[0]) && (loose(st.sel[0].kind) || isCamera(st.sel[0].kind)) && st.sel[0].kind;
    if (turn) { // which way it faces
      const { center: c, wall: w, pan = 0 } = now().all[turn].result, a = pan * Math.PI / 180, q = map.P(c);
      return [{ kind: 'turn', of: turn, pos: c, at: [0, 1].map(k => q[k] + 58 * (w.u[k] * Math.sin(a) - w.out[k] * Math.cos(a))) }];
    }
    const o = st.sel.length === 1 && st.sel[0].kind === 'object' && exists(st.sel[0]) && objectOf(st.sel[0].i);
    if (o) { const d = aheadOf(o.axis), q = map.P(o.center), far = Math.max(40, o.depth / 2 * map.k + 24); return [{ kind: 'turn', object: o.id, pos: o.center, at: [q[0] + d[0] * far, q[1] + d[1] * far] }]; }
    const z = st.sel.length === 1 && st.sel[0].kind === 'zone' && on('area') && zoneOf(st.sel[0].i);
    if (!z || z.shape === 'free' || z.shape === 'group') return [];
    const pts = z.shape === 'circle' ? [0, 12, 24, 36].map(i => z.outline[i]) : z.points;
    return pts.map((pos, corner) => ({ kind: 'grip', zone: z, corner, pos, at: map.P(pos) }));
  };
  const zonesAt = p => (on('area') ? now().room.zones.filter(z => inZone(p, z)).sort((a, b) => zoneSize(a) - zoneSize(b)) : []);
  const exists = x => (x.kind === 'zone' ? on('area') && !!zoneOf(x.i) : x.kind === 'person' ? on('people') && !!personOf(x.i) : x.kind === 'object' ? on('furniture') && !!objectOf(x.i) : isFar(x.kind) ? on('display') && on('far') && !!farOf(x.kind) : on(layerOf(x.kind)) && (fixture(x.kind) ? !!now().all[x.kind]?.result && seen(x.kind) : x.i < spots(x.kind).length));

  /** A group is picked as one: any member brings the others that show. */
  const grown = list => { const out = []; for (const x of list) for (const y of fixture(x.kind) ? (groupOf(now().survey, x.kind)?.kinds ?? [x.kind]).map(kind => ({ kind, i: undefined })) : [x]) if ((same(x, y) || exists(y)) && !out.some(z => same(z, y))) out.push(y); return out; };
  const without1 = (list, x) => { const mates = grown([x]); return list.filter(y => !mates.some(z => same(z, y))); };

  // ---- Drawing ----
  function paint() {
    if (!size) return;
    const { room, all } = now(), s = new Sheet(size, 'Floor plan with areas and equipment');
    map = drawPlan(s, { x: 0, y: 0, w: size.w, h: size.h - FOOT }, room, all, shown(), { fixed: true, pad: 34, view: st.view, font: 12, hidden: now().survey.calcs?.hidden ?? [] });
    const list = handles(), lone = st.sel.length === 1 && list.find(picked);
    const ring = x => (st.sel.length > 1 && same(x, st.sel[0]) ? ANCHOR : PICK);
    for (const x of st.sel) if (x.kind === 'zone' && on('area')) { const z = zoneOf(x.i), pen = { stroke: ring(x), w: ring(x) === ANCHOR ? 4 : 2, fill: null }; if (z.shape === 'group') for (const [p, q] of zoneBorder(z)) s.line(...map.P(p), ...map.P(q), pen); else s.poly(z.outline.map(map.P), pen); }
    for (const x of st.sel) if (x.kind === 'object' && objectOf(x.i)) s.poly(cornersOf(objectOf(x.i)).map(map.P), { stroke: ring(x), w: ring(x) === ANCHOR ? 4 : 2, fill: null });
    if (sketch) {
      const t = ZONE_TYPES[st.type], line = (sketch.outline ?? []).map(map.P);
      if (line.length > 1) s.poly(line, { fill: t.fill, stroke: t.color, w: 2 });
      if (sketch.label) s.text(...sketch.at, sketch.label, { size: 14, bold: true, halo: true, color: t.color });
    }
    for (const g of guides.length ? guides : lone && !onWall(lone.kind) ? distances(lone.pos, room.walls) : []) {
      const a = map.P(g.a), e = map.P(g.b), far = Math.hypot(g.a[0] - g.b[0], g.a[1] - g.b[1]), flat = Math.abs(a[1] - e[1]) < Math.abs(a[0] - e[0]);
      s.line(...a, ...e, { stroke: GUIDE, w: 1, dash: g.kind === 'wall' ? null : [4, 3] });
      if (far > 0.05) s.text((a[0] + e[0]) / 2, (a[1] + e[1]) / 2 - (flat ? (g.kind === 'item' || g.kind === 'spacing' ? -9 : 9) : 0), g.kind === 'center' ? 'centered' : formatFtIn(far), { size: 12, bold: true, halo: true, color: GUIDE });
    }
    const badge = (h, letter, fill, ink) => { s.circle(...h.at, 10, { fill, stroke: ink === '#fff' ? '#fff' : ink, w: ink === '#fff' ? 1 : 2 }); s.text(...h.at, letter, { size: 11, bold: true, color: ink }); };
    for (const h of list) {
      if (h.badge) isFar(h.kind) ? badge(h, h.badge, '#fff', h.color) : badge(h, h.badge, h.color, '#fff');
      if (picked(h)) s.circle(...h.at, 14, { stroke: ring(h), w: ring(h) === ANCHOR ? 4 : 2, fill: null });
    }
    if (!drag?.moved || drag.grip) for (const g of grips()) if (g.kind === 'turn') { s.line(...map.P(g.pos), ...g.at, { stroke: PICK, w: 1.5, dash: [3, 3] }); s.circle(...g.at, 8, { fill: '#fff', stroke: PICK, w: 2 }); } else s.rect(g.at[0] - 6, g.at[1] - 6, 12, 12, { fill: '#fff', stroke: PICK, w: 2 });
    if (drag?.box) { // solid and blue takes what is fully inside, dashed and green takes what it touches
      const [p, q] = [drag.from, drag.last], cross = q[0] < p[0];
      s.rect(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), { stroke: cross ? '#0b7a55' : '#1a5fb4', w: 1.5, dash: cross ? [6, 4] : null, fill: cross ? '#0b7a5522' : '#1a5fb422' });
    }
    // Only the drawing inside is replaced, so a finger that is down keeps its hold on the same element.
    const t = document.createElement('div'); t.innerHTML = toSvg(s);
    if (!svg) { $('w-canvas').prepend(t.firstElementChild); svg = $('w-canvas').firstElementChild; svg.id = 'pad'; wire(); }
    else { svg.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`); svg.replaceChildren(...t.firstElementChild.childNodes); }
  }
  function hint() {
    const n = st.sel.length, lone = n === 1 ? st.sel[0] : null;
    if (st.tool === 'area') return { rect: 'Drag from corner to corner.', square: 'Drag from corner to corner.', center: 'Drag from the center out.', across: 'Drag from one side to the other.', free: 'Draw one loop with a finger, Pencil or mouse.' }[st.shape];
    if (st.tool === 'tiles') return 'Drag the plan to line the grid up with the real ceiling.';
    if (st.tool === 'people') return `Tap the plan to place ${st.who === 'attendee' ? 'an attendee' : `a ${st.who === 'vip' ? 'VIP' : 'presenter'}`}.`;
    if (st.tool === 'furniture') return `Tap the plan to place a ${FURNITURE[st.what].name.toLowerCase()}.`;
    if (ITEM[st.tool]) return `Tap the plan to add a ${ITEM[st.tool]}. Each lands ${now().room.ceiling && CEILING_ITEMS.includes(st.tool) && st.snap ? 'in the middle of a tile' : 'where you tap'}.`;
    if (n > 1) return `${n} selected. Drag to move them together. Align lines up with the light blue one, picked first.`;
    if (lone?.kind === 'zone') return !grips().length ? 'Drag inside the area to move it.' : 'Drag inside the area to move it, or a square to resize it.';
    if (lone && (lone.kind === 'object' || loose(lone.kind))) return 'Drag it to move it, or the round handle to turn it.';
    if (lone && isCamera(lone.kind)) return 'Drag it along the walls, or the round handle to aim it.';
    if (!shown().length) return 'Everything is hidden. Show or add items from the list.';
    return st.touch ? 'Tap items to select several, drag to move, or drag a box.' : 'Click to select, drag to move, or drag a box around several.';
  }
  function bar() {
    $('w-snap').setAttribute('aria-pressed', st.snap); $('w-undo').disabled = $('undo').disabled;
    $('w-done').hidden = st.tool === 'select' && !st.sel.length; $('w-done').textContent = st.tool === 'select' ? 'Clear' : 'Done';
    $('w-note').textContent = hint(); $('w-fit').hidden = !st.view;
  }
  function measure() {
    const w = Math.round($('w-canvas').clientWidth), b = now().room.bounds;
    if (!w || !b) { size = null; return; }
    const [least, most] = tallness(), own = dims[side('tall', 'low')];
    size = { w, h: Math.round(own ? Math.max(least, Math.min(most, own * window.innerHeight)) : Math.max(220, Math.min(wide() ? window.innerHeight - 190 : window.innerHeight * 0.42, (w - 68) * Math.max(b.maxZ - b.minZ, 1) / Math.max(b.maxX - b.minX, 1) + 68 + FOOT))) };
  }

  // ---- Size on the page ----
  // Kept on this device, not in the survey. cards: width of the cards beside the plan, in pixels.
  // tall and low: height of the plan as a share of the window, beside the cards and above them.
  let dims = {}; try { dims = JSON.parse(store.get('av-survey-plan-size')) ?? {}; } catch { /* start with the usual size */ }
  const wide = () => window.innerWidth > 900, side = (a, b) => (wide() ? a : b);
  const tallness = () => [180, Math.max(220, window.innerHeight - side(110, 260))]; // on a phone some of the cards stay in sight
  function resized(next, keep = true) {
    dims = next;
    if (dims.cards) document.body.style.setProperty('--cards', `${dims.cards}px`); else document.body.style.removeProperty('--cards');
    if ($('w-canvas')) { measure(); paint(); }
    if (keep) store.set('av-survey-plan-size', JSON.stringify(dims));
  }
  /** An edge of the plan that can be dragged, moved with the arrow keys, or put back with a double click or two taps. */
  function edge(id, across) {
    const el = $(id), key = () => (across ? 'cards' : side('tall', 'low')), at = e => (across ? e.clientX : e.clientY);
    const now = () => (across ? $('calcs').clientWidth : size.h);
    const to = (px, keep) => { const [a, b] = across ? [300, window.innerWidth - 440] : tallness(), v = Math.round(Math.max(a, Math.min(b, px))); resized({ ...dims, [key()]: across ? v : v / window.innerHeight }, keep); };
    let from = null, last = 0;
    el.onpointerdown = e => { if (e.button || !size) return; e.preventDefault(); el.setPointerCapture(e.pointerId); from = { at: at(e), px: now(), moved: false }; };
    el.onpointermove = e => { if (!from) return; const d = at(e) - from.at; if (!from.moved && Math.abs(d) < 4) return; from.moved = true; to(from.px + (across ? -d : d), false); };
    el.onpointerup = el.onpointercancel = e => {
      if (!from) return;
      const { moved } = from, again = e.timeStamp - last < 400; from = null; last = moved || again ? 0 : e.timeStamp;
      if (moved) resized(dims); else if (again) resized({ ...dims, [key()]: undefined });
    };
    el.onkeydown = e => {
      const step = (across ? { ArrowLeft: 1, ArrowRight: -1 } : { ArrowDown: 1, ArrowUp: -1 })[e.key];
      if (step && size) { e.preventDefault(); e.stopPropagation(); to(now() + step * 24); }
    };
  }
  function build() {
    $('plan').innerHTML = `<div id="w-top"><p id="w-note"></p><button type="button" id="w-done"></button></div><div id="w-canvas"><div class="under"><button type="button" id="w-undo">Undo</button><button type="button" id="w-snap">Snap</button></div><div class="zoom"><button type="button" id="w-fit">Fit</button><button type="button" id="w-out" aria-label="Zoom out">−</button><button type="button" id="w-in" aria-label="Zoom in">+</button></div></div><div id="w-low" class="edge" role="separator" tabindex="0" aria-orientation="horizontal" aria-label="Height of the plan" title="Drag to resize. Double click to reset."></div><div id="w-side" class="edge" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Width of the plan" title="Drag to resize. Double click to reset."></div>`;
    edge('w-low', false); edge('w-side', true); resized(dims, false);
    window.addEventListener('resize', () => { if (active() && size && wide()) { measure(); paint(); } });
    $('w-done').onclick = () => setTool('select');
    $('w-snap').onclick = () => { st.snap = !st.snap; refresh(); };
    $('w-undo').onclick = () => $('undo').click();
    $('w-fit').onclick = () => { st.view = null; refresh(); };
    const mid = () => [size.w / 2, (size.h - FOOT) / 2];
    $('w-in').onclick = () => zoom(1.4, mid()); $('w-out').onclick = () => zoom(1 / 1.4, mid());
    new ResizeObserver(() => { if (active() && size && Math.round($('w-canvas').clientWidth) !== size.w) { measure(); paint(); } }).observe($('w-canvas'));
  }
  const active = () => document.body.dataset.view === 'calcs';
  const refresh = () => { paint(); bar(); panel.draw(); panel.focus(); };
  /** Called by the app after every change to the survey, and when this view opens. */
  function draw() {
    if (!active()) return;
    if (!$('w-top')) build();
    guides = [];
    const has = now().room.walls.length > 0;
    $('w-canvas').hidden = !has;
    if (has) { measure(); st.sel = st.sel.filter(exists); }
    refresh();
  }
  /** Starts adding something, or goes back to selecting with nothing selected. */
  const setTool = tool => {
    st.tool = tool; st.sel = []; guides = []; sketch = null; refresh();
    const box = $('w-canvas').getBoundingClientRect(); // on a short screen the plan may have scrolled away
    if (tool !== 'select' && (box.bottom < 120 || box.top < -box.height / 3)) $('plan').scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const select = sel => { st.sel = grown(sel); st.tool = 'select'; guides = []; refresh(); };

  // ---- Zoom ----
  const plan = q => [0, 1].map(i => map.c[i] + (q[i] - [size.w, size.h - FOOT][i] / 2) / map.k);
  function zoom(by, q, to = q) {
    const p = plan(q), k = Math.max(map.fit * 0.6, Math.min(map.fit * 12, map.k * by));
    st.view = { k, c: [p[0] - (to[0] - size.w / 2) / k, p[1] - (to[1] - (size.h - FOOT) / 2) / k] };
    paint(); $('w-fit').hidden = false;
  }

  // ---- Moving ----
  const tolerance = () => Math.min(0.15, 12 / map.k);
  const tables = (room, not = []) => room.objects.filter(o => o.kind === 'table' && !not.some(x => x.i === o.id)).map(o => o.center);
  const still = moving => handles().filter(h => !isFar(h.kind) && !isCamera(h.kind) && !moving.some(x => same(x, h))).map(h => h.pos);
  const gridded = kind => st.snap && !!now().room.ceiling && CEILING_ITEMS.includes(kind);
  /** Ceiling items on the plan that stay where they are. */
  const fixed = moving => CEILING_ITEMS.filter(on).flatMap(kind => spots(kind).filter((_, i) => !moving.some(x => same(x, { kind, i }))));
  /** Where an item lands: a tile's middle for ceiling items when there is a grid, else lined up with what is near. */
  const land = (p, kind, items, taken, not = []) => {
    const { room } = now(), walls = room.walls;
    if (!st.snap) return { p, guides: distances(p, walls) };
    if (gridded(kind)) { const q = tileSpot(room, p, c => apart(room, c, taken)); return { p: q, guides: distances(q, walls) }; }
    return snapPoint(p, { walls, items, marks: [...tables(room, not), ...(kind === 'person' ? room.objects.filter(o => o.kind === 'chair').map(o => o.center) : [])], tolerance: tolerance() });
  };
  /** With Snap on, furniture close to a wall or partly in it stands right against it. */
  const flush = (p, { axis: [u, v], width, depth }, reach = tolerance()) => {
    if (st.snap) for (const w of now().room.walls) {
      const d = -((p[0] - w.a[0]) * w.out[0] + (p[1] - w.a[1]) * w.out[1]), t = (p[0] - w.a[0]) * w.u[0] + (p[1] - w.a[1]) * w.u[1], half = Math.abs(u * w.out[0] + v * w.out[1]) * width / 2 + Math.abs(-v * w.out[0] + u * w.out[1]) * depth / 2;
      if (t > 0 && t < w.length && d > 0 && d - half < reach) p = [0, 1].map(k => p[k] - w.out[k] * (half - d));
    }
    return p;
  };
  const spotOn = (w, p) => Math.max(0, Math.min(w.length, (p[0] - w.a[0]) * w.u[0] + (p[1] - w.a[1]) * w.u[1]));
  /** Remembers where everything was, so each move is worked out from the start of the drag. */
  const grab = hit => {
    const { survey: base, room, all } = now(), cam = base.calcs?.camera, screens = st.sel.filter(y => isDisplay(y.kind));
    const follows = x => x.kind === 'camera' && screens.length && cam?.along == null && cam?.wallId == null && ['above', 'below'].includes(mountOf(base, 'camera')), rides = all.camera?.result?.wall.mount && !loose('camera');
    if (hit?.kind === 'camera' && screens.length && rides && follows(hit)) { const k = all.camera.result.holds ?? 'display'; hit = { kind: k, pos: all[k].result.center, at: hit.at }; } // on a cart with its display, the display is what moves
    const moving = st.sel.filter(x => !(follows(x) && hit?.kind !== 'camera')); // this camera already follows the display
    const walls = Object.fromEntries(moving.filter(x => onWall(x.kind)).map(x => { const r = all[x.kind].result; return [x.kind, { w: r.wall, t: spotOn(r.wall, r.center), half: isDisplay(x.kind) ? r.chosen.width / 2 : 0 }]; }));
    return { base, room, hit, start: hit && plan(hit.at), moving, walls, stands: Object.fromEntries(moving.filter(x => loose(x.kind)).map(x => [x.kind, all[x.kind].result.center])), items: still(moving), taken: fixed(moving), lists: Object.fromEntries(Object.keys(ITEM).map(k => [k, spots(k)])), fars: Object.fromEntries(moving.filter(x => isFar(x.kind)).map(x => [x.kind, farOf(x.kind)])), zones: moving.filter(x => x.kind === 'zone').map(x => zoneOf(x.i)), people: moving.filter(x => x.kind === 'person').map(x => personOf(x.i)), objects: moving.filter(x => x.kind === 'object').map(x => objectOf(x.i)) };
  };
  /** Moves something on a wall. The other displays stay where they are, even those nobody has placed yet. */
  const slide = (next, kind, w, t) => {
    if (isDisplay(kind)) for (const k of kinds(isDisplay)) if (k !== kind && !loose(k) && next.calcs?.[k]?.along == null) next = setCalc(next, k, placeOf(k));
    return setCalc(next, kind, { wallId: w.id, along: Math.max(0, Math.min(w.length, t)) });
  };
  const placeOf = kind => { const { result, values } = done.all[kind]; return result.wall.mount ? {} : { wallId: result.wall.id, along: values.along }; };
  /** Puts selected items in new places. to: [[kind, i, point]]. Ceiling items go to the nearest free tiles when there is a grid. */
  function put(next, g, to) {
    const tiled = to.filter(([k]) => gridded(k)), free = to.filter(([k]) => !gridded(k));
    const landed = landAll(g.room, tiled.map(x => x[2]), g.taken).map((p, n) => [tiled[n][0], tiled[n][1], p]);
    for (const kind of Object.keys(ITEM)) { const mine = [...landed, ...free].filter(x => x[0] === kind); if (mine.length) next = setPlaced(next, g.room, kind, g.lists[kind].map((q, i) => mine.find(x => x[1] === i)?.[2] ?? q)); }
    return next;
  }
  /** The survey with everything in g moved by a distance. except: a wall item already in place. step: from the arrow keys, a tile at a time. */
  function shifted(g, by, next = g.base, except = null, step = null) {
    const shift = q => [q[0] + by[0], q[1] + by[1]], { moving, room } = g;
    let to = moving.filter(x => ITEM[x.kind]).map(({ kind, i }) => { const p = g.lists[kind][i]; return [kind, i, step && gridded(kind) ? tileStep(room, p, step) : shift(p)]; });
    if (step) { // the whole group waits when one of them has no tile to go to
      const tiled = to.filter(([k]) => gridded(k));
      if (tiled.some(([k, i, p], n) => p === g.lists[k][i] || !apart(room, p, [...g.taken, ...tiled.filter((_, m) => m !== n).map(x => x[2])]))) to = to.filter(([k]) => !gridded(k));
    }
    next = put(next, g, to);
    for (const [kind, p] of Object.entries(g.fars)) next = setPlaced(next, room, kind, [shift(p)]);
    for (const [kind, p] of Object.entries(g.stands)) next = setPlaced(next, room, kind, [shift(p)]);
    for (const p of g.people) next = setPerson(next, room, p.id, { point: shift(p.point) });
    for (const o of g.objects) next = moveFurniture(next, room, o.id, { center: shift(o.center) });
    for (const z of g.zones) next = setZone(next, room, z.id, { points: z.points.map(shift) });
    for (const [kind, { w, t }] of Object.entries(g.walls)) if (kind !== except) next = slide(next, kind, w, t + by[0] * w.u[0] + by[1] * w.u[1]);
    return next;
  }
  function moveTo(g, p) {
    const { hit, moving, room } = g;
    if (!onWall(hit.kind)) {
      p = [0, 1].map(k => hit.pos[k] + p[k] - g.start[k]);
      const r = hit.kind !== 'zone' ? land(p, hit.kind, g.items, g.taken, moving) : st.snap && hit.shape !== 'free' ? (hit.shape === 'circle' ? snapPoint(p, { walls: room.walls, items: [], marks: tables(room), tolerance: tolerance() }) : { p: snapCorner(p, { walls: room.walls, tolerance: tolerance() }), guides: [] }) : { p, guides: [] };
      if (hit.kind === 'object') r.p = flush(r.p, objectOf(hit.i) ?? hit);
      guides = r.guides;
      return preview(shifted(g, [r.p[0] - hit.pos[0], r.p[1] - hit.pos[1]]));
    }
    // One wall's worth of displays and cameras can go to another wall together. With anything else along, they stay on theirs.
    const from = g.walls[hit.kind], list = Object.entries(g.walls), whole = list.length === moving.length && list.every(([, x]) => x.w === from.w);
    const n = whole ? nearestWall(room, p) : { w: from.w, t: spotOn(from.w, p) }, w = n.w, all = now().all;
    const beside = moving.length > 1 || !isDisplay(hit.kind) ? [] : kinds(isDisplay).filter(k => k !== hit.kind && all[k].result.wall.id === w.id && !loose(k)).flatMap(k => { const q = all[k].result, d = q.chosen.width / 2 + from.half + gapOf(g.base); return [-d, d].map(x => spotOn(w, q.center) + x); });
    const r = st.snap ? snapAlong(n.t, { wall: w, points: [...g.items, ...tables(room)], beside, tolerance: tolerance() }) : { along: n.t, guides: [] };
    let at = r.along;
    if (whole && list.length > 1) { const lo = Math.min(...list.map(([, x]) => x.t - x.half - from.t)), hi = Math.max(...list.map(([, x]) => x.t + x.half - from.t)); if (hi - lo <= w.length) at = Math.max(-lo, Math.min(w.length - hi, at)); } // the ends of the group stay on the wall
    guides = at === r.along ? r.guides : [];
    if (whole) return preview(list.reduce((next, [k, x]) => slide(next, k, w, at + x.t - from.t), g.base));
    preview(shifted(g, [w.u[0] * (at - from.t), w.u[1] * (at - from.t)], slide(g.base, hit.kind, w, at), hit.kind));
  }
  /** Turns a free display or camera to face p, in steps of 15 degrees with Snap on. A camera on a wall is aimed in steps of 10. */
  function turnTo(g, p) {
    const { of: kind, pos, object } = g.grip, d = [p[0] - pos[0], p[1] - pos[1]];
    if (Math.hypot(...d) < 0.05) return;
    if (object) { const f = planFrame(g.room.walls), q = f.to(d), o = f.to([0, 0]), a = Math.atan2(q[1] - o[1], q[0] - o[0]), step = Math.PI / 12, b = st.snap ? Math.round(a / step) * step : a, e = f.from([Math.cos(b), Math.sin(b)]), z = f.from([0, 0]); return preview(moveFurniture(g.base, g.room, object, { axis: axisFor([e[0] - z[0], e[1] - z[1]]) })); }
    const { wall: w } = now().all[kind].result;
    if (loose(kind)) { const a = angleOf(d), step = st.snap ? 15 : 1; return preview(setCalc(g.base, kind, { facing: Math.round(a / step) * step % 360 })); }
    const pan = Math.atan2(d[0] * w.u[0] + d[1] * w.u[1], -(d[0] * w.out[0] + d[1] * w.out[1])) * 180 / Math.PI;
    preview(setCalc(g.base, kind, { pan: Math.max(-60, Math.min(60, Math.round(pan / 10) * 10)) }));
  }
  function resizeTo(g, p) {
    const z = g.grip.zone, walls = g.room.walls;
    if (z.shape === 'circle') {
      const r = Math.hypot(p[0] - z.points[0][0], p[1] - z.points[0][1]);
      return preview(setZone(g.base, g.room, z.id, { radius: Math.max(0.15, st.snap ? Math.round(r / (3 * INCH)) * 3 * INCH : r) }));
    }
    const from = z.points[(g.grip.corner + 2) % 4], points = rectBetween(from, st.snap ? snapCorner(p, { walls, from, tolerance: tolerance() }) : p, walls, { square: z.shape === 'square' });
    if (Math.min(...zoneDims({ shape: 'rect', points })) > 0.2) preview(setZone(g.base, g.room, z.id, { points }));
  }
  function tilesTo(g, p) {
    const f = planFrame(g.room.walls), d = [0, 1].map(k => f.to(p)[k] - f.to(g.start)[k]), was = ceilingGrid(g.room, g.room.ceiling).edge;
    preview(setCeiling(g.base, g.room, { edge: was.map((e, k) => { const s = ceilingGrid(g.room, g.room.ceiling).size[k], x = (((e + d[k]) % s) + s) % s; return st.snap ? Math.round(x / INCH) * INCH : x; }) }));
  }
  /** Shows a survey while a drag goes on, working out only what is visible. */
  function preview(next) {
    const room = resolveRoom(next), keys = shown(next);
    live = { survey: next, room, all: runAll(next, room, kindsOf(next).filter(k => keys.includes(layerOf(k)) )) };
  }
  const settle = () => { const next = live?.survey; live = null; guides = []; if (next) change(next); else refresh(); };

  // ---- Fingers, Pencil and mouse ----
  /** The outline of an item on the drawing, for the selection box. */
  function shapeOf(h) {
    if (isDisplay(h.kind)) { const r = now().all[h.kind].result, u = r.wall.u, w = r.chosen.width / 2; return [-w, w].map(t => map.P([r.center[0] + u[0] * t, r.center[1] + u[1] * t])); }
    if (h.kind === 'object') return cornersOf(objectOf(h.i)).map(map.P);
    const m = { speakers: 3.2, arrays: 4.5, table: 2.6 }[h.kind] ?? 10;
    return [[-m, -m], [m, -m], [m, m], [-m, m]].map(d => [h.at[0] + d[0], h.at[1] + d[1]]);
  }
  function sketchTo(q, square) {
    const { walls } = now().room, corner = (p, from) => (st.snap ? snapCorner(p, { walls, from, tolerance: tolerance() }) : p), tool = st.shape === 'rect' && square ? 'square' : st.shape;
    const round = tool === 'center' || tool === 'across', at = (p, from) => (tool === 'free' ? p : round ? (st.snap && tool === 'center' ? snapPoint(p, { walls, marks: tables(now().room), tolerance: tolerance() }).p : p) : corner(p, from));
    const from = at(plan(drag.from)), to = round ? plan(q) : at(plan(q), from);
    if (tool === 'free') { const last = drag.line.at(-1); if (!last || Math.hypot(to[0] - last[0], to[1] - last[1]) > 0.03) drag.line.push(to); }
    const z = shapeFrom(tool, from, to, walls, { step: st.snap ? 3 * INCH : 0, line: drag.line });
    sketch = { zone: z, outline: z ? zoneOutline(z) : drag.line, label: z && describe(z), at: [Math.max(70, Math.min(size.w - 70, q[0])), Math.max(16, q[1] - 30)] };
  }
  function wire() {
    const at = e => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) * size.w / r.width, (e.clientY - r.top) * size.h / r.height]; };
    let frame = 0;
    const later = fn => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; fn(); paint(); }); };
    const stop = () => { cancelAnimationFrame(frame); frame = 0; };
    const two = () => { const [a, b] = [...fingers.values()]; return { mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], gap: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; };
    svg.oncontextmenu = e => e.preventDefault(); // Ctrl and click selects on a Mac too
    svg.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(Math.exp(-e.deltaY / 200), at(e)); }, { passive: false });
    svg.onpointerdown = e => {
      const q = at(e);
      if (e.pointerType === 'touch') {
        fingers.set(e.pointerId, q);
        if (fingers.size === 2) { stop(); if (drag) { st.sel = drag.before; drag = null; live = null; sketch = null; guides = []; } pinch = two(); refresh(); return; }
      }
      if (drag || pinch) return;
      if (e.button === 2) return void setTool('select'); // a right click works as Done
      e.preventDefault(); document.activeElement?.blur?.();
      try { svg.setPointerCapture(e.pointerId); } catch { /* still works without */ }
      drag = { id: e.pointerId, from: q, last: q, moved: false, before: st.sel, mods: e.shiftKey || e.ctrlKey || e.metaKey, line: [] };
      // A tap on a touch screen works like a click with Ctrl: it puts an item in the selection or takes it out.
      drag.touch = st.touch = e.pointerType !== 'mouse'; drag.add = drag.mods || drag.touch;
      guides = [];
      if (e.button === 1 || space) { drag.pan = true; return; }
      if (st.tool !== 'select' && !ADDS(st.tool)) return; // drawing an area or moving the grid
      const near = list => list.map(h => ({ h, d: Math.hypot(h.at[0] - q[0], h.at[1] - q[1]) })).filter(x => x.d < 24).sort((x, y) => x.d - y.d)[0];
      const grip = drag.mods ? null : near(grips()), item = near(handles());
      if (grip && (!item || grip.d <= item.d)) { drag.grip = grip.h; return; }
      drag.hit = item?.h;
      if (!drag.hit && st.tool === 'select') { const o = objectsAt(plan(q), 6 / map.k)[0]; if (o) drag.hit = chunk(o); }
      if (!drag.hit && st.tool === 'select') { // an area moves once it is selected, so a box can still be drawn across it
        const z = zonesAt(plan(q)), own = z.find(x => picked({ kind: 'zone', i: x.id }));
        if (own) drag.hit = { kind: 'zone', i: own.id, shape: own.shape === 'group' ? 'free' : own.shape, pos: own.points[0], at: map.P(own.points[0]) };
        else drag.area = z[0];
      }
      if (!drag.hit) return;
      drag.was = picked(drag.hit);
      drag.off = [drag.hit.at[0] - q[0], drag.hit.at[1] - q[1]];
      if (!drag.was) { st.sel = grown(drag.add ? [...st.sel, pick(drag.hit)] : [pick(drag.hit)]); if (ADDS(st.tool)) st.sel = [pick(drag.hit)]; paint(); }
    };
    const follow = (d, q, e) => {
      if (d.pan) { st.view = { k: map.k, c: [d.c[0] - (q[0] - d.from[0]) / map.k, d.c[1] - (q[1] - d.from[1]) / map.k] }; return; }
      if (st.tool === 'area') return sketchTo(q, e.shiftKey);
      if (d.grab && st.tool === 'tiles') return tilesTo(d.grab, plan(q));
      if (d.grip) return (d.grip.kind === 'turn' ? turnTo : resizeTo)(d.grab, plan(q));
      if (d.hit) moveTo(d.grab, plan([q[0] + d.off[0], q[1] + d.off[1]]));
    };
    svg.onpointerleave = () => { st.over = null; };
    svg.onpointermove = e => {
      const q = at(e); if (e.pointerType === 'mouse' && size) st.over = plan(q); // Ctrl+V pastes here
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, q);
      if (pinch) { if (fingers.size === 2) later(() => { const t = two(); zoom(t.gap / pinch.gap, pinch.mid, t.mid); pinch = t; }); return; }
      if (!drag || e.pointerId !== drag.id) return;
      drag.last = q;
      if (!drag.moved) {
        if (Math.hypot(q[0] - drag.from[0], q[1] - drag.from[1]) < 5) return;
        drag.moved = true;
        if (drag.pan) drag.c = map.c;
        else if (drag.grip) drag.grab = { ...grab(null), grip: drag.grip };
        else if (drag.hit) { if (drag.touch && !drag.mods && !drag.was) st.sel = grown([pick(drag.hit)]); drag.grab = grab(drag.hit); } // a finger that drags something new moves only that
        else if (st.tool === 'tiles') drag.grab = { base: now().survey, room: now().room, start: plan(drag.from) };
        else if (st.tool === 'select') drag.box = true;
      }
      if (st.tool === 'area' && st.shape === 'free' && !drag.pan) sketchTo(q); // every point of the line counts
      later(() => { if (drag) follow(drag, drag.last, e); });
    };
    const end = (e, cancelled) => {
      fingers.delete(e.pointerId);
      if (pinch) { if (!fingers.size) { pinch = null; refresh(); } return; }
      if (!drag || e.pointerId !== drag.id) return;
      stop();
      const d = drag, q = cancelled ? d.last : at(e);
      if (cancelled) { drag = null; live = null; sketch = null; st.sel = d.before; return refresh(); }
      if (d.moved) follow(d, q, e);
      const drawn = sketch?.zone;
      drag = null; sketch = null;
      if (d.pan) return refresh();
      if (st.tool === 'area') {
        if (!drawn) return refresh();
        const next = addZone(show(survey(), 'area'), now().room, { ...drawn, type: st.type });
        st.tool = 'select'; st.sel = [{ kind: 'zone', i: next.calcs.zones.at(-1).id }];
        return change(next);
      }
      if (d.box) {
        const got = [...handles().concat(on('furniture') ? now().room.objects.map(chunk) : []).filter(h => boxTakes(d.from, q, shapeOf(h))).map(pick), ...(on('area') ? now().room.zones.filter(z => { const parts = zoneOutlines(z).map(o => boxTakes(d.from, q, o.map(map.P))); return q[0] >= d.from[0] ? parts.every(Boolean) : parts.some(Boolean); }).map(z => ({ kind: 'zone', i: z.id })) : [])];
        st.sel = grown(d.add ? [...d.before, ...got] : got);
        return refresh();
      }
      if (d.moved) return settle();
      if (d.hit) { // a plain click keeps only this one; with Ctrl, Cmd or Shift it goes in or out
        if (d.add) { if (d.was) st.sel = without1(st.sel, d.hit); } else st.sel = grown([pick(d.hit)]);
      } else if (ADDS(st.tool)) return add(st.tool, plan(q));
      else if (d.area) { const z = { kind: 'zone', i: d.area.id }; st.sel = d.add ? [...st.sel, z] : [z]; }
      else if (!d.grip && !d.mods) st.sel = [];
      refresh();
    };
    svg.onpointerup = e => end(e, false); svg.onpointercancel = e => end(e, true);
  }
  /** While a kind is hidden its automatic layout was never seen, so the first item placed starts a layout of its own. */
  function add(kind, p) {
    if (kind === 'people') {
      const next = addPerson(show(survey(), 'people'), now().room, { type: st.who, point: land(p, 'person', still([]), []).p });
      st.sel = [{ kind: 'person', i: next.calcs.people.at(-1).id }]; return change(next);
    }
    if (kind === 'furniture') {
      const { room } = now(), q = land(p, 'object', still([]), []).p, w = nearestWall(room, q), t = tables(room).sort((a, b) => Math.hypot(a[0] - q[0], a[1] - q[1]) - Math.hypot(b[0] - q[0], b[1] - q[1]))[0];
      // It starts square to the nearest wall with its back to it. A chair starts out facing the nearest table, to the nearest quarter turn.
      const f = [w.w.out.map(x => -x), w.w.u, w.w.out, w.w.u.map(x => -x)], d = st.what === 'chair' && t ? [t[0] - q[0], t[1] - q[1]] : null, ahead = d ? f.reduce((m, x) => (x[0] * d[0] + x[1] * d[1] > m[0] * d[0] + m[1] * d[1] ? x : m)) : f[0];
      const { survey: next, ids } = addFurniture(show(survey(), 'furniture'), room, [{ kind: st.what, center: flush(q, { axis: axisFor(ahead), width: FURNITURE[st.what].size[0], depth: FURNITURE[st.what].size[1] }), axis: axisFor(ahead) }]);
      st.sel = [{ kind: 'object', i: ids[0] }]; return change(next);
    }
    const { room } = now(), have = on(kind) || room.placed[kind] ? spots(kind) : [], r = land(p, kind, [...still([]), ...(on(kind) ? [] : have)], [...fixed([]), ...(on(kind) ? [] : have)]);
    st.sel = [{ kind, i: have.length }];
    change(show(setPlaced(survey(), room, kind, [...have, r.p]), kind));
  }

  // ---- Actions for the panel and the keyboard ----
  const removable = () => st.sel.filter(x => ITEM[x.kind] || ['zone', 'person', 'object'].includes(x.kind) || (fixture(x.kind) && canRemove(x.kind)));
  const canRemove = kind => ['vipcam', 'prescam'].includes(baseOf(kind)) || siblings(survey(), baseOf(kind)).length > 1;
  function remove() {
    const gone = removable(), { room } = now();
    if (!gone.length) return;
    let next = survey();
    for (const kind of Object.keys(ITEM)) if (gone.some(x => x.kind === kind)) next = setPlaced(next, room, kind, spots(kind).filter((_, i) => !gone.some(x => same(x, { kind, i }))));
    next = without(next, gone.filter(x => fixture(x.kind)).map(x => x.kind));
    const zones = gone.filter(x => x.kind === 'zone').map(x => x.i);
    if (zones.length) next = removeZones(next, zones);
    const of = kind => gone.filter(x => x.kind === kind).map(x => x.i);
    if (of('person').length) next = removePeople(next, of('person'));
    if (of('object').length) next = dropFurniture(next, of('object'));
    st.sel = [];
    change(next, `${gone.length === 1 ? 'Removed' : `${gone.length} removed`}. Undo brings ${gone.length === 1 ? 'it' : 'them'} back.`);
  }
  /** Takes displays and cameras out. The last first, because the next one takes the place of a first one that goes. */
  function without(next, list) {
    const at = Object.fromEntries(kinds(onWall).filter(k => suffix(k) && !/^(side by side|in the middle)/.test(now().all[k].why.along ?? '')).map(k => [k, placeOf(k)]));
    for (const kind of [...list].sort((a, b) => (+suffix(b) || 1) - (+suffix(a) || 1))) { next = removeItem(next, kind, at); st.items.delete(kind); }
    return next;
  }
  const drop = kind => { st.sel = []; change(without(survey(), [kind]), 'Removed. Undo brings it back.'); };
  function addMore(base) {
    const kind = nextItem(survey(), base), layer = layerOf(base);
    if (!kind) return say('That is as many as the app can hold.');
    st.items.add(kind); st.open.add(layer); st.sel = []; st.tool = 'select';
    change(show(addItem(survey(), kind), layer));
  }
  /** The selected areas, when they are all of one kind. */
  const alike = () => { const z = st.sel.filter(x => x.kind === 'zone').map(x => zoneOf(x.i)); return z.length > 1 && z.every(x => x.type === z[0].type) ? z : []; };
  function combine() { const ids = alike().map(z => z.id); st.sel = [{ kind: 'zone', i: ids[0] }]; change(combineZones(survey(), ids), 'Combined into one area. Separate or Undo takes them apart.'); }
  function separate() {
    const id = st.sel[0].i, had = survey().calcs.zones.map(z => z.id), next = separateZone(survey(), id);
    st.sel = next.calcs.zones.filter(z => z.id === id || !had.includes(z.id)).map(z => ({ kind: 'zone', i: z.id })); change(next);
  }
  /** Moves the selected ceiling items to the nearest tile middles. */
  function centerInTiles() {
    const g = grab(null), to = g.moving.filter(x => CEILING_ITEMS.includes(x.kind)), at = landAll(g.room, to.map(x => g.lists[x.kind][x.i]), g.taken);
    let next = survey();
    for (const kind of CEILING_ITEMS) if (to.some(x => x.kind === kind)) next = setPlaced(next, g.room, kind, g.lists[kind].map((p, i) => { const n = to.findIndex(x => same(x, { kind, i })); return n < 0 ? p : at[n]; }));
    change(next);
  }
  const middle = pts => [0, 1].map(k => (Math.min(...pts.map(p => p[k])) + Math.max(...pts.map(p => p[k]))) / 2);
  const movable = () => st.sel.filter(x => ITEM[x.kind] || ['zone', 'person', 'object'].includes(x.kind) || loose(x.kind));
  const placed = x => (x.kind === 'zone' ? middle(zoneOf(x.i).outline) : x.kind === 'person' ? personOf(x.i).point : x.kind === 'object' ? objectOf(x.i).center : ITEM[x.kind] ? spots(x.kind)[x.i] : isFar(x.kind) ? farOf(x.kind) : now().all[x.kind].result.center);
  /** What Align would move: everything but the first item picked, which it lines up with. */
  const followers = () => movable().filter(x => !same(x, st.sel[0]));
  /** how: vertical, horizontal or space. Areas go by their middle. Items on walls keep their place, but others can line up with them. */
  function arrange(how) {
    const g = grab(null), space = how === 'space', items = space ? movable() : followers(), { walls } = g.room, from = items.map(placed), first = st.sel[0], anchor = placed(first);
    const to = space ? spacePoints(from, walls) : alignPoints(from, how, walls, anchor, !onWall(first.kind) && !isFar(first.kind));
    if (!to) return say(space ? 'These are one or two to a line, so there is nothing to space out.' : `Two of these would land on top of each other. Try align ${how === 'vertical' ? 'horizontal' : 'vertical'}.`);
    if (!space && CEILING_ITEMS.includes(first.kind)) g.taken = [...g.taken, anchor];
    let next = put(survey(), g, items.flatMap((x, n) => (ITEM[x.kind] ? [[x.kind, x.i, to[n]]] : [])));
    items.forEach((x, n) => { if (x.kind === 'person') next = setPerson(next, g.room, x.i, { point: to[n] }); else if (x.kind === 'object') next = moveFurniture(next, g.room, x.i, { center: to[n] }); });
    items.forEach((x, n) => { if (loose(x.kind)) next = setPlaced(next, g.room, x.kind, [to[n]]); });
    items.forEach((x, n) => { if (x.kind === 'zone') { const z = zoneOf(x.i); next = setZone(next, g.room, z.id, { points: z.points.map(p => [p[0] + to[n][0] - from[n][0], p[1] + to[n][1] - from[n][1]]) }); } });
    change(next, items.some(x => gridded(x.kind)) ? 'Done, to the nearest ceiling tiles.' : undefined);
  }
  // ---- Copy and paste ----
  const copyable = () => st.sel.filter(x => !isFar(x.kind));
  /** Keeps what is selected as it is now. Points are kept as they are on the plan. */
  function copy() {
    const s = survey(), { all, room } = now();
    const list = copyable().map(x => {
      if (x.kind === 'zone') { const { id, outline, tag, name, ...z } = zoneOf(x.i); return { x, pos: middle(outline), z }; }
      if (x.kind === 'person') { const { type, look, standing, point } = personOf(x.i); return { x, pos: point, person: { type, look, standing } }; }
      if (x.kind === 'object') { const o = objectOf(x.i); return { x, pos: o.center, object: { kind: o.kind, label: o.label, axis: o.axis, size: [o.width, o.depth, o.height], bottom: o.bottom } }; }
      if (ITEM[x.kind]) return { x, pos: spots(x.kind)[x.i] };
      const { result: r } = all[x.kind], own = { ...s.calcs?.[x.kind] };
      for (const k of ['wallId', 'along', 'farthest']) delete own[k];
      return { x, pos: r.center, own: loose(x.kind) ? { ...own, facing: angleOf(r.wall.out.map(v => -v)) } : own, half: isDisplay(x.kind) ? r.chosen.width / 2 : 0.15 };
    });
    st.clip = { list, times: 0, step: planFrame(room.walls) }; refresh();
    say(`${list.length === 1 ? 'Copied' : `${list.length} copied`}. Paste adds ${list.length === 1 ? 'it' : 'them'} to the plan.`);
  }
  /** Adds what was copied: with its middle at a point, or a step to the lower right of where it was. */
  function paste(at = null) {
    const { list } = st.clip, { room, all } = now(), from = middle(list.map(c => c.pos)), f = planFrame(room.walls), n = at ? 0 : ++st.clip.times, o = f.from([0, 0]), d = f.from([0.6 * n, 0.6 * n]);
    const by = at ? [at[0] - from[0], at[1] - from[1]] : [d[0] - o[0], d[1] - o[1]], go = p => [p[0] + by[0], p[1] + by[1]], sel = [];
    let next = survey(), full = false; const ids = {};
    for (const kind of Object.keys(ITEM)) {
      const mine = list.filter(c => c.x.kind === kind); if (!mine.length) continue;
      const have = spots(kind), want = mine.map(c => go(c.pos)), to = gridded(kind) ? landAll(room, want, [...fixed([])]) : want;
      next = setPlaced(next, room, kind, [...have, ...to]); to.forEach((_, i) => sel.push({ kind, i: have.length + i }));
    }
    for (const c of list) {
      const { kind } = c.x;
      if (c.z) { next = addZone(next, room, { ...c.z, points: c.z.points.map(go) }); sel.push({ kind: 'zone', i: next.calcs.zones.at(-1).id }); }
      else if (c.person) { next = addPerson(next, room, { type: c.person.type, point: go(c.pos) }); const id = next.calcs.people.at(-1).id; ids[c.x.i] = id; sel.push({ kind: 'person', i: id }); }
      else if (c.object) { const r = addFurniture(next, room, [{ ...c.object, center: go(c.pos) }]); next = r.survey; sel.push({ kind: 'object', i: r.ids[0] }); }
      else if (!ITEM[kind]) {
        const more = nextItem(next, baseOf(kind)); if (!more) { full = true; continue; }
        ids[kind] = more;
        if (FREE.includes(c.own.mount)) next = setPlaced(addItem(next, more, c.own), room, more, [go(c.pos)]);
        else { // beside the last one on the same wall when there is no point to go to
          const w = nearestWall(room, at ? go(c.pos) : c.pos), base = spotOn(w.w, c.pos), taken = kinds(k => (isDisplay(kind) ? isDisplay(k) : isCamera(k)) && !loose(k)).filter(k => all[k].result.wall.id === w.w.id).map(k => ({ t: spotOn(w.w, all[k].result.center), half: isDisplay(k) ? all[k].result.chosen.width / 2 : 0.15 })).concat(sel.filter(x => x.t != null && x.w === w.w.id));
          const free = t => t >= c.half - 0.01 && t <= w.w.length - c.half + 0.01 && taken.every(q => Math.abs(q.t - t) >= q.half + c.half - 0.005), spotsNear = taken.flatMap(q => [1, -1].map(e => q.t + e * (q.half + c.half + (isDisplay(kind) ? gapOf(next) : 0)))).filter(free).sort((p, q) => Math.abs(p - base) - Math.abs(q - base) || q - p);
          const t = at ? w.t : spotsNear[0] ?? Math.min(w.w.length, base + 0.3);
          if (isDisplay(kind)) for (const k of kinds(isDisplay)) if (!loose(k) && next.calcs?.[k]?.along == null) next = setCalc(next, k, placeOf(k));
          next = addItem(next, more, { ...c.own, wallId: w.w.id, along: t }); sel.push({ kind: more, i: undefined, t, half: c.half, w: w.w.id }); continue;
        }
        sel.push({ kind: more, i: undefined });
      }
    }
    // Copies made together look at each other, as the ones they came from do.
    for (const c of list) if (c.person?.look || c.person?.standing != null) next = setPerson(next, room, ids[c.x.i], { look: ids[c.person.look] ?? c.person.look, standing: c.person.standing });
    for (const x of sel) if (fixture(x.kind)) st.items.add(x.kind);
    st.sel = sel.map(({ kind, i }) => ({ kind, i })); st.tool = 'select';
    change(show(next, ...new Set(sel.map(x => layerOf(x.kind)))), full ? 'Some were left out. That is as many as the app can hold.' : undefined);
  }
  // ---- Displays and cameras: where they are held, rows, groups, and what shows ----
  function setMount(kind, mount) {
    const { room, all } = now(), r = all[kind].result, had = mountOf(survey(), kind), lone = { wallId: null, along: null, facing: null }, start = isDisplay(kind) ? { imageBottom: null } : { height: null };
    if (mount === had && !(isCamera(kind) && !r?.link && ['above', 'below'].includes(mount))) return;
    const keep = mount === (baseOf(kind) === 'camera' ? 'above' : 'wall') ? null : mount;
    let next = survey();
    if (FREE.includes(mount)) next = setCalc(next, kind, { mount: keep, ...start, ...(FREE.includes(had) ? {} : lone) });
    else if (mount === 'wall') { const at = r && nearestWall(room, r.center); next = setCalc(setPlaced(next, room, kind, null), kind, { mount: keep, ...start, ...lone, ...(at ? { wallId: at.w.id, along: at.t } : {}) }); }
    else { // lined up with a display that has no camera yet
      const held = kinds(isCamera).filter(k => k !== kind).map(k => all[k].result.holds), screens = kinds(isDisplay), to = kind === 'camera' && !held.includes('display') ? null : screens.find(k => !loose(k) && !held.includes(k)) ?? screens.find(k => !loose(k)), q = to && all[to].result;
      if (kind !== 'camera' && !to) return say('Put a display on a wall first.');
      next = setCalc(setPlaced(next, room, kind, null), kind, { mount: keep, ...start, ...lone, ...(q ? { wallId: q.wall.id, along: spotOn(q.wall, q.center) } : {}) });
    }
    if (isDisplay(kind)) for (const k of kinds(isDisplay)) if (k !== kind && !loose(k) && next.calcs?.[k]?.along == null) next = setCalc(next, k, placeOf(k)); // the others hold still
    change(next);
  }
  /** Without a list: every display on the first one's kind of place. Sizes can depend on the place, so it settles in a few rounds. */
  function row(list, start = survey()) {
    const all = kinds(isDisplay), pickd = list ?? all.filter(k => loose(k) === loose(all[0]));
    let next = start;
    for (let i = 0; i < 4; i++) {
      const room = resolveRoom(next), r = sideBySide(next, room, pickd);
      if (r.error) return say(r.error);
      if (!i) for (const k of all) if (!pickd.includes(k) && !loose(k) && next.calcs?.[k]?.along == null) next = setCalc(next, k, placeOf(k));
      for (const [k, to] of Object.entries(r.places)) next = Array.isArray(to) ? setCalc(setPlaced(next, room, k, [to]), k, { facing: angleOf(r.wall.out.map(x => -x)) }) : setCalc(next, k, { wallId: r.wall.id, along: to });
    }
    const gap = gapOf(next); change(show(next, 'display'), gap ? `Side by side, ${formatFtIn(gap)} apart.` : 'Side by side, with no gap.');
  }
  /** A new gap. Displays that stand side by side now move to it, the others stay. */
  function setGap(gap) {
    const was = gapOf(survey()), next = setCalc(survey(), 'view', { gap: gap || null }), { all } = now(), list = kinds(isDisplay), first = list[0] && all[list[0]].result.wall;
    const row0 = list.map(k => ({ k, r: all[k].result })).filter(({ r }) => (first.mount ? !!r.wall.mount : r.wall === first)).map(x => ({ ...x, t: (x.r.center[0] - first.a[0]) * first.u[0] + (x.r.center[1] - first.a[1]) * first.u[1], half: x.r.chosen.width / 2 })).sort((p, q) => p.t - q.t);
    const tight = row0.filter((x, i) => [row0[i - 1], row0[i + 1]].some(y => y && Math.abs(Math.abs(y.t - x.t) - x.half - y.half - was) < 0.02));
    if (tight.length > 1) row(tight.map(x => x.k), next); else change(next);
  }
  const picks = () => st.sel.filter(x => fixture(x.kind)).map(x => x.kind);
  /** The selected displays and cameras when they are not yet one group of their own. */
  const groupable = () => { const list = picks(), g = list.length && groupOf(survey(), list[0]); return list.length > 1 && list.length === st.sel.length && !(g && list.every(k => g.kinds.includes(k))) ? list : []; };
  function group(list = groupable()) { const next = addGroup(survey(), list); st.sel = list.map(kind => ({ kind, i: undefined })); change(next, 'Grouped. They are picked and moved together now.'); }
  function ungroup(id) { change(dropGroup(survey(), id)); }
  /** Shows or hides displays and cameras one by one. With the whole kind hidden, showing some shows only those. */
  function eye(list, layer) {
    const all = kinds(k => layerOf(k) === layer), off = !on(layer), hide = !off && list.some(seen);
    let next = off ? setHidden(setHidden(survey(), all, true), list, false) : setHidden(survey(), list, hide);
    if (off) next = show(next, layer);
    quiet(next);
  }
  const flip = key => quiet(setHidden(survey(), [key], !isHidden(survey(), key)));

  const everything = () => [...handles().map(pick), ...(on('furniture') ? now().room.objects.map(o => ({ kind: 'object', i: o.id })) : []), ...(on('area') ? now().room.zones.map(z => ({ kind: 'zone', i: z.id })) : [])];
  const typing = e => $('dialog').open || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
  document.addEventListener('keyup', e => { if (e.key === ' ') space = false; });
  document.addEventListener('keydown', e => {
    if (!active() || !size || typing(e) || drag) return;
    const ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), arrow = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (ctrl && key === 'z' && !e.shiftKey) $('w-undo').click();
    else if (ctrl && key === 'a') select(everything());
    else if (ctrl && key === 'c' && copyable().length) copy(); else if (ctrl && key === 'x' && copyable().length) { copy(); remove(); } else if (ctrl && key === 'v' && st.clip) paste(st.over);
    else if (key === 'escape') { if (st.tool !== 'select') setTool('select'); else select([]); } else if (key === 'delete' || key === 'backspace') { if (!removable().length) return; remove(); } else if (arrow && st.sel.length && !ctrl) {
      const f = planFrame(now().room.walls), by = (e.shiftKey ? 6 : 1) * INCH;
      change(shifted(grab(null), f.from(arrow.map(x => x * by)), undefined, null, arrow));
    } else if (key === ' ' && e.target === document.body) space = true;
    else return;
    e.preventDefault();
  });

  const panel = planPanel(ui, { st, now, on, shown, select, setTool, refresh, remove, removable, movable, followers, arrange, addMore, drop, canRemove, setMount, row, setGap, copy, paste, copyable, layerOf, personOf, objectOf, look: (id, look) => change(setPerson(survey(), now().room, id, { look })), picks, groupable, group, ungroup, eye, flip, loose, alike, combine, separate, centerInTiles, spots, zoneOf, show, quiet, setShown: keys => quiet(setShown(survey(), keys)) });
  return { draw };
}
