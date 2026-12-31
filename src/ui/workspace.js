// The plan workspace: one drawing where areas and equipment are shown, added, selected and moved. Screen code.
// The list beside it is plan-panel.js. Every finished change goes to the survey at once, so the app's Undo covers it.
import { setCalc, setPlaced, setShown, addZone, setZone, removeZones, setCeiling, addItem, removeItem, combineZones, separateZone, CEILING_ITEMS } from '../model/calcs.js';
import { LAYERS } from '../model/calc-inputs.js';
import { baseOf, isCamera, isDisplay, siblings, suffix, nextItem } from '../model/kinds.js';
import { ZONE_TYPES, zoneOutlines, zoneBorder, shapeFrom, zoneOutline, zoneDims, zoneSize, inZone, rectBetween } from '../model/zones.js';
import { ceilingGrid, tileSpot, landAll, tileStep, apart } from '../model/ceiling.js';
import { alignPoints, spacePoints, boxTakes } from '../model/arrange.js';
import { snapPoint, snapAlong, snapCorner, distances, planFrame } from '../model/snap.js';
import { runAll, kindsOf, nearestWall } from '../calculators/survey-calcs.js';
import { resolveRoom } from '../model/resolve.js';
import { formatFtIn, formatArea } from '../model/units.js';
import { drawPlan, colorOf } from '../drawing/coverage.js';
import { Sheet } from '../drawing/sheet.js';
import { toSvg } from '../drawing/render.js';
import { planPanel } from './plan-panel.js';

export const ITEM = { speakers: 'speaker', arrays: 'ceiling mic', table: 'table mic' };
const BADGE = { display: 'D', camera: 'C', vipcam: 'V', prescam: 'P' }, isFar = kind => /^far/.test(kind);
const FOOT = 48; // room under the plan for the buttons on it
const GUIDE = '#c2185b', INCH = 0.0254, PICK = '#16181a', ANCHOR = '#00b0f0'; // the first item selected, which Align keeps in place
export const describe = z => { const d = zoneDims(z); return d ? (d.length === 1 ? `${formatFtIn(d[0])} across` : d.map(x => formatFtIn(x)).join(' x ')) : formatArea(zoneSize(z)); };

/** ui: the shared screen helpers from app.js. */
export function workspace(ui) {
  const { $, change, quiet, say, survey, store } = ui;
  // tool: select, area, tiles or one of ITEM. open: cards that are open, items: displays and cameras whose section is open. touch: the last press was a finger or Pencil.
  // sel: what is selected, as { kind, i }; for an area kind is 'zone' and i its id. view: the zoom, null to fit the room.
  const st = { tool: 'select', shape: 'rect', type: 'attendee', snap: true, items: new Set(), spot: 'far', touch: matchMedia('(pointer: coarse)').matches, sel: [], open: new Set(), view: null };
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
  const layerOf = kind => (isCamera(kind) ? 'camera' : isDisplay(kind) || isFar(kind) ? 'display' : kind);
  const onWall = kind => isDisplay(kind) || isCamera(kind), kinds = test => Object.keys(now().all).filter(k => test(k) && now().all[k].result), farOf = kind => now().all[`display${suffix(kind)}`]?.result?.far;
  const same = (x, y) => x.kind === y.kind && x.i === y.i, picked = h => st.sel.some(x => same(x, h)), pick = h => ({ kind: h.kind, i: h.i });
  const zoneOf = id => now().room.zones.find(z => z.id === id);
  /** Everything that can be moved, apart from areas. at: on the drawing. pos: on the plan. */
  const handles = () => {
    const { all } = now(), out = Object.keys(ITEM).filter(on).flatMap(kind => spots(kind).map((pos, i) => ({ kind, i, pos, at: map.P(pos) })));
    const badge = kind => { const list = siblings(now().survey, baseOf(kind)); return list.length > 1 ? list.indexOf(kind) + 1 : ''; };
    if (on('display')) for (const kind of kinds(isDisplay)) {
      const d = all[kind].result, n = badge(kind), more = { color: colorOf(kind) };
      out.push({ kind, pos: d.center, at: map.P(d.center), badge: `D${n}`, ...more });
      if (d.far) out.push({ kind: `far${suffix(kind)}`, pos: d.far, at: map.P(d.far), badge: `F${n}`, ...more });
    }
    if (on('camera')) for (const kind of kinds(isCamera)) { const c = all[kind].result, q = map.P(c.center); out.push({ kind, pos: c.center, at: [q[0] - c.wall.out[0] * 20, q[1] - c.wall.out[1] * 20], badge: `${BADGE[baseOf(kind)]}${badge(kind)}`, color: colorOf(kind) }); } // clear of the display's handle
    return out;
  };
  /** Corners or rim points of the one selected area, to resize it. */
  const grips = () => {
    const z = st.sel.length === 1 && st.sel[0].kind === 'zone' && on('area') && zoneOf(st.sel[0].i);
    if (!z || z.shape === 'free' || z.shape === 'group') return [];
    const pts = z.shape === 'circle' ? [0, 12, 24, 36].map(i => z.outline[i]) : z.points;
    return pts.map((pos, corner) => ({ kind: 'grip', zone: z, corner, pos, at: map.P(pos) }));
  };
  const zonesAt = p => (on('area') ? now().room.zones.filter(z => inZone(p, z)).sort((a, b) => zoneSize(a) - zoneSize(b)) : []);
  const exists = x => (x.kind === 'zone' ? on('area') && !!zoneOf(x.i) : isFar(x.kind) ? on('display') && !!farOf(x.kind) : on(layerOf(x.kind)) && (onWall(x.kind) ? !!now().all[x.kind]?.result : x.i < spots(x.kind).length));

  // ---- Drawing ----
  function paint() {
    if (!size) return;
    const { room, all } = now(), s = new Sheet(size, 'Floor plan with areas and equipment');
    map = drawPlan(s, { x: 0, y: 0, w: size.w, h: size.h - FOOT }, room, all, shown(), { fixed: true, pad: 34, view: st.view, font: 12 });
    const list = handles(), lone = st.sel.length === 1 && list.find(picked);
    const ring = x => (st.sel.length > 1 && same(x, st.sel[0]) ? ANCHOR : PICK);
    for (const x of st.sel) if (x.kind === 'zone' && on('area')) { const z = zoneOf(x.i), pen = { stroke: ring(x), w: ring(x) === ANCHOR ? 4 : 2, fill: null }; if (z.shape === 'group') for (const [p, q] of zoneBorder(z)) s.line(...map.P(p), ...map.P(q), pen); else s.poly(z.outline.map(map.P), pen); }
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
    if (!drag?.moved || drag.grip) for (const g of grips()) s.rect(g.at[0] - 6, g.at[1] - 6, 12, 12, { fill: '#fff', stroke: PICK, w: 2 });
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
    if (ITEM[st.tool]) return `Tap the plan to add a ${ITEM[st.tool]}. Each lands ${now().room.ceiling && CEILING_ITEMS.includes(st.tool) && st.snap ? 'in the middle of a tile' : 'where you tap'}.`;
    if (n > 1) return `${n} selected. Drag to move them together. Align lines up with the light blue one, picked first.`;
    if (lone?.kind === 'zone') return !grips().length ? 'Drag inside the area to move it.' : 'Drag inside the area to move it, or a square to resize it.';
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
  const refresh = () => { paint(); bar(); panel.draw(); };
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
  const select = sel => { st.sel = sel; st.tool = 'select'; guides = []; refresh(); };

  // ---- Zoom ----
  const plan = q => [0, 1].map(i => map.c[i] + (q[i] - [size.w, size.h - FOOT][i] / 2) / map.k);
  function zoom(by, q, to = q) {
    const p = plan(q), k = Math.max(map.fit * 0.6, Math.min(map.fit * 12, map.k * by));
    st.view = { k, c: [p[0] - (to[0] - size.w / 2) / k, p[1] - (to[1] - (size.h - FOOT) / 2) / k] };
    paint(); $('w-fit').hidden = false;
  }

  // ---- Moving ----
  const tolerance = () => Math.min(0.15, 12 / map.k);
  const tables = room => room.objects.filter(o => o.kind === 'table').map(o => o.center);
  const still = moving => handles().filter(h => !isFar(h.kind) && !isCamera(h.kind) && !moving.some(x => same(x, h))).map(h => h.pos);
  const gridded = kind => st.snap && !!now().room.ceiling && CEILING_ITEMS.includes(kind);
  /** Ceiling items on the plan that stay where they are. */
  const fixed = moving => CEILING_ITEMS.filter(on).flatMap(kind => spots(kind).filter((_, i) => !moving.some(x => same(x, { kind, i }))));
  /** Where an item lands: a tile's middle for ceiling items when there is a grid, else lined up with what is near. */
  const land = (p, kind, items, taken) => {
    const { room } = now(), walls = room.walls;
    if (!st.snap) return { p, guides: distances(p, walls) };
    if (gridded(kind)) { const q = tileSpot(room, p, c => apart(room, c, taken)); return { p: q, guides: distances(q, walls) }; }
    return snapPoint(p, { walls, items, marks: tables(room), tolerance: tolerance() });
  };
  const spotOn = (w, p) => Math.max(0, Math.min(w.length, (p[0] - w.a[0]) * w.u[0] + (p[1] - w.a[1]) * w.u[1]));
  /** Remembers where everything was, so each move is worked out from the start of the drag. */
  const grab = hit => {
    const { survey: base, room, all } = now(), cam = base.calcs?.camera;
    const moving = st.sel.filter(x => !(x.kind === 'camera' && hit?.kind !== 'camera' && st.sel.some(y => isDisplay(y.kind)) && cam?.along == null && cam?.wallId == null)); // this camera already follows the display
    const walls = Object.fromEntries(moving.filter(x => onWall(x.kind)).map(x => { const r = all[x.kind].result; return [x.kind, { w: r.wall, t: spotOn(r.wall, r.center) }]; }));
    return { base, room, hit, moving, walls, items: still(moving), taken: fixed(moving), lists: Object.fromEntries(Object.keys(ITEM).map(k => [k, spots(k)])), fars: Object.fromEntries(moving.filter(x => isFar(x.kind)).map(x => [x.kind, farOf(x.kind)])), zones: moving.filter(x => x.kind === 'zone').map(x => zoneOf(x.i)) };
  };
  /** Moves something on a wall. The other displays stay where they are, even those nobody has placed yet. */
  const slide = (next, kind, w, t) => {
    if (isDisplay(kind)) for (const k of kinds(isDisplay)) if (k !== kind && next.calcs?.[k]?.along == null) next = setCalc(next, k, placeOf(k));
    return setCalc(next, kind, { wallId: w.id, along: Math.max(0, Math.min(w.length, t)) });
  };
  const placeOf = kind => { const { result, values } = done.all[kind]; return { wallId: result.wall.id, along: values.along }; };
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
    for (const z of g.zones) next = setZone(next, room, z.id, { points: z.points.map(shift) });
    for (const [kind, { w, t }] of Object.entries(g.walls)) if (kind !== except) next = slide(next, kind, w, t + by[0] * w.u[0] + by[1] * w.u[1]);
    return next;
  }
  function moveTo(g, p) {
    const { hit, moving, room } = g;
    if (!onWall(hit.kind)) {
      const r = hit.kind !== 'zone' ? land(p, hit.kind, g.items, g.taken) : st.snap && hit.shape !== 'free' ? (hit.shape === 'circle' ? snapPoint(p, { walls: room.walls, items: [], marks: tables(room), tolerance: tolerance() }) : { p: snapCorner(p, { walls: room.walls, tolerance: tolerance() }), guides: [] }) : { p, guides: [] };
      guides = r.guides;
      return preview(shifted(g, [r.p[0] - hit.pos[0], r.p[1] - hit.pos[1]]));
    }
    const from = g.walls[hit.kind], n = moving.length === 1 ? nearestWall(room, p) : { w: from.w, t: spotOn(from.w, p) };
    const r = st.snap ? snapAlong(n.t, { wall: n.w, points: [...g.items, ...tables(room)], tolerance: tolerance() }) : { along: n.t, guides: [] };
    guides = r.guides;
    preview(shifted(g, [n.w.u[0] * (r.along - from.t), n.w.u[1] * (r.along - from.t)], slide(g.base, hit.kind, n.w, r.along), hit.kind));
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
    live = { survey: next, room, all: runAll(next, room, kindsOf(next).filter(k => keys.includes(layerOf(k)) || (isDisplay(k) && keys.some(m => !LAYERS.includes(m))))) };
  }
  const settle = () => { const next = live?.survey; live = null; guides = []; if (next) change(next); else refresh(); };

  // ---- Fingers, Pencil and mouse ----
  /** The outline of an item on the drawing, for the selection box. */
  function shapeOf(h) {
    if (isDisplay(h.kind)) { const r = now().all[h.kind].result, u = r.wall.u, w = r.chosen.width / 2; return [-w, w].map(t => map.P([r.center[0] + u[0] * t, r.center[1] + u[1] * t])); }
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
      if (st.tool !== 'select' && !ITEM[st.tool]) return; // drawing an area or moving the grid
      const near = list => list.map(h => ({ h, d: Math.hypot(h.at[0] - q[0], h.at[1] - q[1]) })).filter(x => x.d < 24).sort((x, y) => x.d - y.d)[0];
      const grip = drag.mods ? null : near(grips()), item = near(handles());
      if (grip && (!item || grip.d <= item.d)) { drag.grip = grip.h; return; }
      drag.hit = item?.h;
      if (!drag.hit && st.tool === 'select') { // an area moves once it is selected, so a box can still be drawn across it
        const z = zonesAt(plan(q)), own = z.find(x => picked({ kind: 'zone', i: x.id }));
        if (own) drag.hit = { kind: 'zone', i: own.id, shape: own.shape === 'group' ? 'free' : own.shape, pos: own.points[0], at: map.P(own.points[0]) };
        else drag.area = z[0];
      }
      if (!drag.hit) return;
      drag.was = picked(drag.hit);
      drag.off = [drag.hit.at[0] - q[0], drag.hit.at[1] - q[1]];
      if (!drag.was) { st.sel = drag.add ? [...st.sel, pick(drag.hit)] : [pick(drag.hit)]; if (ITEM[st.tool]) st.sel = [pick(drag.hit)]; paint(); }
    };
    const follow = (d, q, e) => {
      if (d.pan) { st.view = { k: map.k, c: [d.c[0] - (q[0] - d.from[0]) / map.k, d.c[1] - (q[1] - d.from[1]) / map.k] }; return; }
      if (st.tool === 'area') return sketchTo(q, e.shiftKey);
      if (d.grab && st.tool === 'tiles') return tilesTo(d.grab, plan(q));
      if (d.grip) return resizeTo(d.grab, plan(q));
      if (d.hit) moveTo(d.grab, plan([q[0] + d.off[0], q[1] + d.off[1]]));
    };
    svg.onpointermove = e => {
      const q = at(e);
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, q);
      if (pinch) { if (fingers.size === 2) later(() => { const t = two(); zoom(t.gap / pinch.gap, pinch.mid, t.mid); pinch = t; }); return; }
      if (!drag || e.pointerId !== drag.id) return;
      drag.last = q;
      if (!drag.moved) {
        if (Math.hypot(q[0] - drag.from[0], q[1] - drag.from[1]) < 5) return;
        drag.moved = true;
        if (drag.pan) drag.c = map.c;
        else if (drag.grip) drag.grab = { ...grab(null), grip: drag.grip };
        else if (drag.hit) { if (drag.touch && !drag.mods && !drag.was) st.sel = [pick(drag.hit)]; drag.grab = grab(drag.hit); } // a finger that drags something new moves only that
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
        const got = [...handles().filter(h => boxTakes(d.from, q, shapeOf(h))).map(pick), ...(on('area') ? now().room.zones.filter(z => { const parts = zoneOutlines(z).map(o => boxTakes(d.from, q, o.map(map.P))); return q[0] >= d.from[0] ? parts.every(Boolean) : parts.some(Boolean); }).map(z => ({ kind: 'zone', i: z.id })) : [])];
        st.sel = d.add ? [...d.before, ...got.filter(x => !d.before.some(y => same(x, y)))] : got;
        return refresh();
      }
      if (d.moved) return settle();
      if (d.hit) { // a plain click keeps only this one; with Ctrl, Cmd or Shift it goes in or out
        if (d.add) { if (d.was) st.sel = st.sel.filter(x => !same(x, d.hit)); } else st.sel = [pick(d.hit)];
      } else if (ITEM[st.tool]) return add(st.tool, plan(q));
      else if (d.area) { const z = { kind: 'zone', i: d.area.id }; st.sel = d.add ? [...st.sel, z] : [z]; }
      else if (!d.grip && !d.mods) st.sel = [];
      refresh();
    };
    svg.onpointerup = e => end(e, false); svg.onpointercancel = e => end(e, true);
  }
  /** While a kind is hidden its automatic layout was never seen, so the first item placed starts a layout of its own. */
  function add(kind, p) {
    const { room } = now(), have = on(kind) || room.placed[kind] ? spots(kind) : [], r = land(p, kind, [...still([]), ...(on(kind) ? [] : have)], [...fixed([]), ...(on(kind) ? [] : have)]);
    st.sel = [{ kind, i: have.length }];
    change(show(setPlaced(survey(), room, kind, [...have, r.p]), kind));
  }

  // ---- Actions for the panel and the keyboard ----
  const removable = () => st.sel.filter(x => ITEM[x.kind] || x.kind === 'zone' || (onWall(x.kind) && canRemove(x.kind)));
  const canRemove = kind => ['vipcam', 'prescam'].includes(baseOf(kind)) || siblings(survey(), baseOf(kind)).length > 1;
  function remove() {
    const gone = removable(), { room } = now();
    if (!gone.length) return;
    let next = survey();
    for (const kind of Object.keys(ITEM)) if (gone.some(x => x.kind === kind)) next = setPlaced(next, room, kind, spots(kind).filter((_, i) => !gone.some(x => same(x, { kind, i }))));
    next = without(next, gone.filter(x => onWall(x.kind)).map(x => x.kind));
    const zones = gone.filter(x => x.kind === 'zone').map(x => x.i);
    if (zones.length) next = removeZones(next, zones);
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
  const movable = () => st.sel.filter(x => ITEM[x.kind] || x.kind === 'zone');
  const placed = x => (x.kind === 'zone' ? middle(zoneOf(x.i).outline) : ITEM[x.kind] ? spots(x.kind)[x.i] : isFar(x.kind) ? farOf(x.kind) : now().all[x.kind].result.center);
  /** What Align would move: everything but the first item picked, which it lines up with. */
  const followers = () => movable().filter(x => !same(x, st.sel[0]));
  /** how: vertical, horizontal or space. Areas go by their middle. Items on walls keep their place, but others can line up with them. */
  function arrange(how) {
    const g = grab(null), space = how === 'space', items = space ? movable() : followers(), { walls } = g.room, from = items.map(placed), first = st.sel[0], anchor = placed(first);
    const to = space ? spacePoints(from, walls) : alignPoints(from, how, walls, anchor, !!ITEM[first.kind] || first.kind === 'zone');
    if (!to) return say(space ? 'These are one or two to a line, so there is nothing to space out.' : `Two of these would land on top of each other. Try align ${how === 'vertical' ? 'horizontal' : 'vertical'}.`);
    if (!space && CEILING_ITEMS.includes(first.kind)) g.taken = [...g.taken, anchor];
    let next = put(survey(), g, items.flatMap((x, n) => (ITEM[x.kind] ? [[x.kind, x.i, to[n]]] : [])));
    items.forEach((x, n) => { if (x.kind === 'zone') { const z = zoneOf(x.i); next = setZone(next, g.room, z.id, { points: z.points.map(p => [p[0] + to[n][0] - from[n][0], p[1] + to[n][1] - from[n][1]]) }); } });
    change(next, items.some(x => gridded(x.kind)) ? 'Done, to the nearest ceiling tiles.' : undefined);
  }
  const everything = () => [...handles().map(pick), ...(on('area') ? now().room.zones.map(z => ({ kind: 'zone', i: z.id })) : [])];
  const typing = e => $('dialog').open || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName);
  document.addEventListener('keyup', e => { if (e.key === ' ') space = false; });
  document.addEventListener('keydown', e => {
    if (!active() || !size || typing(e) || drag) return;
    const ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), arrow = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
    if (ctrl && key === 'z' && !e.shiftKey) $('w-undo').click();
    else if (ctrl && key === 'a') select(everything());
    else if (key === 'escape') { if (st.tool !== 'select') setTool('select'); else select([]); } else if (key === 'delete' || key === 'backspace') { if (!removable().length) return; remove(); } else if (arrow && st.sel.length && !ctrl) {
      const f = planFrame(now().room.walls), by = (e.shiftKey ? 6 : 1) * INCH;
      change(shifted(grab(null), f.from(arrow.map(x => x * by)), undefined, null, arrow));
    } else if (key === ' ' && e.target === document.body) space = true;
    else return;
    e.preventDefault();
  });

  const panel = planPanel(ui, { st, now, on, shown, select, setTool, refresh, remove, removable, movable, followers, arrange, addMore, drop, canRemove, alike, combine, separate, centerInTiles, spots, zoneOf, show, setShown: keys => quiet(setShown(survey(), keys)) });
  return { draw };
}
