// The plan workspace: one drawing where areas and equipment are shown, added, selected and moved. Screen code.
// The list beside it is plan-panel.js. Every finished change goes to the survey at once, so the app's Undo covers it.
import { setCalc, setPlaced, setShown, addZone, setZone, removeZones, setCeiling } from '../model/calcs.js';
import { METHOD_LAYERS } from '../model/calc-inputs.js';
import { ZONE_TYPES, SHAPES, shapeFrom, zoneOutline, zoneDims, zoneSize, inZone, rectBetween } from '../model/zones.js';
import { ceilingGrid, tileSpot } from '../model/ceiling.js';
import { snapPoint, snapAlong, snapCorner, distances, planFrame } from '../model/snap.js';
import { runAll, nearestWall } from '../calculators/survey-calcs.js';
import { resolveRoom } from '../model/resolve.js';
import { formatFtIn, formatArea } from '../model/units.js';
import { drawPlan, COLORS } from '../drawing/coverage.js';
import { Sheet } from '../drawing/sheet.js';
import { toSvg } from '../drawing/render.js';
import { planPanel } from './plan-panel.js';

export const ITEM = { speakers: 'speaker', arrays: 'ceiling mic', table: 'table mic' };
const FOOT = 48; // room under the plan for the buttons on it
const GUIDE = '#c2185b', INCH = 0.0254, PICK = '#16181a';
const TOOLS = [['select', 'Select'], ['area', '+ Area'], ...Object.entries(ITEM).map(([k, t]) => [k, `+ ${t[0].toUpperCase()}${t.slice(1)}`])];
export const describe = z => { const d = zoneDims(z); return d ? (d.length === 1 ? `${formatFtIn(d[0])} across` : d.map(x => formatFtIn(x)).join(' x ')) : formatArea(zoneSize(z)); };

/** ui: the shared screen helpers from app.js. */
export function workspace(ui) {
  const { $, esc, change, quiet, survey } = ui;
  // sel: what is selected, as { kind, i }; for an area kind is 'zone' and i its id. view: the zoom, null to fit the room.
  const st = { tool: 'select', shape: 'rect', type: 'attendee', snap: true, multi: false, sel: [], open: null, view: null };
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
  const onWall = kind => kind === 'display' || kind === 'camera';
  const same = (x, y) => x.kind === y.kind && x.i === y.i, picked = h => st.sel.some(x => same(x, h)), pick = h => ({ kind: h.kind, i: h.i });
  const zoneOf = id => now().room.zones.find(z => z.id === id);
  /** Everything that can be moved, apart from areas. at: on the drawing. pos: on the plan. */
  const handles = () => {
    const { all } = now(), out = Object.keys(ITEM).filter(on).flatMap(kind => spots(kind).map((pos, i) => ({ kind, i, pos, at: map.P(pos) })));
    const d = all.display?.result, c = all.camera?.result;
    if (d && on('display')) { out.push({ kind: 'display', pos: d.center, at: map.P(d.center) }); if (d.far) out.push({ kind: 'far', pos: d.far, at: map.P(d.far) }); }
    if (c && on('camera')) { const q = map.P(c.center); out.push({ kind: 'camera', pos: c.center, at: [q[0] - c.wall.out[0] * 20, q[1] - c.wall.out[1] * 20] }); } // clear of the display's handle
    return out;
  };
  /** Corners or rim points of the one selected area, to resize it. */
  const grips = () => {
    const z = st.sel.length === 1 && st.sel[0].kind === 'zone' && on('area') && zoneOf(st.sel[0].i);
    if (!z || z.shape === 'free') return [];
    const pts = z.shape === 'circle' ? [0, 12, 24, 36].map(i => z.outline[i]) : z.points;
    return pts.map((pos, corner) => ({ kind: 'grip', zone: z, corner, pos, at: map.P(pos) }));
  };
  const zonesAt = p => (on('area') ? now().room.zones.filter(z => inZone(p, z)).sort((a, b) => zoneSize(a) - zoneSize(b)) : []);
  const exists = x => (x.kind === 'zone' ? on('area') && !!zoneOf(x.i) : x.kind === 'far' ? on('display') && !!now().all.display?.result?.far : on(x.kind) && (onWall(x.kind) ? !!now().all[x.kind]?.result : x.i < spots(x.kind).length));

  // ---- Drawing ----
  function paint() {
    if (!size) return;
    const { room, all } = now(), s = new Sheet(size, 'Floor plan with areas and equipment');
    map = drawPlan(s, { x: 0, y: 0, w: size.w, h: size.h - FOOT }, room, all, shown(), { fixed: true, pad: 34, view: st.view, font: 12 });
    const list = handles(), lone = st.sel.length === 1 && list.find(picked);
    for (const x of st.sel) if (x.kind === 'zone' && on('area')) s.poly(zoneOf(x.i).outline.map(map.P), { stroke: PICK, w: 2, fill: null });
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
      if (h.kind === 'camera') badge(h, 'C', COLORS.camera, '#fff');
      if (h.kind === 'display') badge(h, 'D', COLORS.display, '#fff');
      if (h.kind === 'far') badge(h, 'F', '#fff', COLORS.display);
      if (picked(h)) s.circle(...h.at, 14, { stroke: PICK, w: 2, fill: null });
    }
    if (!drag?.moved || drag.grip) for (const g of grips()) s.rect(g.at[0] - 6, g.at[1] - 6, 12, 12, { fill: '#fff', stroke: PICK, w: 2 });
    if (drag?.box) { const [p, q] = [drag.from, drag.last]; s.rect(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), { stroke: PICK, w: 1, dash: [4, 3], fill: null }); }
    // Only the drawing inside is replaced, so a finger that is down keeps its hold on the same element.
    const t = document.createElement('div'); t.innerHTML = toSvg(s);
    if (!svg) { $('w-canvas').prepend(t.firstElementChild); svg = $('w-canvas').firstElementChild; svg.id = 'pad'; wire(); }
    else { svg.setAttribute('viewBox', `0 0 ${size.w} ${size.h}`); svg.replaceChildren(...t.firstElementChild.childNodes); }
  }
  function hint() {
    const n = st.sel.length, lone = n === 1 ? st.sel[0] : null;
    if (st.tool === 'area') return { rect: 'Drag from corner to corner.', square: 'Drag from corner to corner.', center: 'Drag from the center out.', across: 'Drag from one side to the other.', free: 'Draw one loop with a finger, Pencil or mouse.' }[st.shape];
    if (st.tool === 'tiles') return 'Drag the plan to line the grid up with the real ceiling.';
    if (ITEM[st.tool]) return `Tap the plan to add a ${ITEM[st.tool]}. Tap Select when done.`;
    if (n > 1) return `${n} selected. Drag any one to move them together.`;
    if (lone?.kind === 'zone') return zoneOf(lone.i).shape === 'free' ? 'Drag inside the area to move it.' : 'Drag inside the area to move it, or a square to resize it.';
    if (!shown().length) return 'Everything is hidden. Turn items on in the list, or add one here.';
    return st.multi ? 'Tap items to add them or leave them out.' : 'Tap to select, drag to move, drag a box around several.';
  }
  function bar() {
    $('w-bar').querySelectorAll('[data-tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === st.tool));
    $('w-multi').setAttribute('aria-pressed', st.multi); $('w-snap').setAttribute('aria-pressed', st.snap);
    $('w-undo').disabled = $('undo').disabled;
    $('w-opts').hidden = st.tool !== 'area';
    $('w-opts').querySelectorAll('[data-type]').forEach(b => b.setAttribute('aria-pressed', b.dataset.type === st.type));
    $('w-opts').querySelectorAll('[data-shape]').forEach(b => b.setAttribute('aria-pressed', b.dataset.shape === st.shape));
    $('w-note').textContent = hint(); $('w-fit').hidden = !st.view;
  }
  function measure() {
    const w = Math.round($('w-canvas').clientWidth), b = now().room.bounds;
    if (!w || !b) { size = null; return; }
    const most = window.innerWidth <= 900 ? window.innerHeight * 0.42 : window.innerHeight - 190;
    size = { w, h: Math.round(Math.max(220, Math.min(most, (w - 68) * Math.max(b.maxZ - b.minZ, 1) / Math.max(b.maxX - b.minX, 1) + 68 + FOOT))) };
  }
  function build() {
    const chips = (attr, map) => Object.entries(map).map(([k, t]) => `<button type="button" data-${attr}="${k}"${attr === 'type' ? ` style="--c:${ZONE_TYPES[k].color}"` : ''}>${esc(t.name ?? t)}</button>`).join('');
    $('plan').innerHTML = `<div id="w-bar" class="strip" role="toolbar" aria-label="Plan tools">${TOOLS.map(([k, t]) => `<button type="button" data-tool="${k}">${t}</button>`).join('')}<button type="button" id="w-multi">Select several</button><button type="button" id="w-snap">Snap</button></div>
      <div id="w-opts" hidden><div class="strip" role="group" aria-label="Kind of area">${chips('type', ZONE_TYPES)}</div><div class="strip" role="group" aria-label="Shape">${chips('shape', SHAPES)}</div></div>
      <p id="w-note"></p><div id="w-canvas"><button type="button" id="w-undo">Undo</button><div class="zoom"><button type="button" id="w-fit">Fit</button><button type="button" id="w-out" aria-label="Zoom out">−</button><button type="button" id="w-in" aria-label="Zoom in">+</button></div></div>`;
    $('w-bar').querySelectorAll('[data-tool]').forEach(b => { b.onclick = () => setTool(b.dataset.tool); });
    $('w-multi').onclick = () => { st.multi = !st.multi; if (st.multi) st.tool = 'select'; refresh(); };
    $('w-snap').onclick = () => { st.snap = !st.snap; refresh(); };
    $('w-undo').onclick = () => $('undo').click();
    $('w-opts').querySelectorAll('[data-type]').forEach(b => { b.onclick = () => { st.type = b.dataset.type; refresh(); }; });
    $('w-opts').querySelectorAll('[data-shape]').forEach(b => { b.onclick = () => { st.shape = b.dataset.shape; refresh(); }; });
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
    if (!$('w-bar')) build();
    guides = [];
    const has = now().room.walls.length > 0;
    $('w-canvas').hidden = !has;
    if (has) { measure(); st.sel = st.sel.filter(exists); }
    refresh();
  }
  const setTool = tool => { st.tool = tool; if (tool !== 'select') st.sel = []; guides = []; sketch = null; refresh(); };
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
  const still = moving => handles().filter(h => h.kind !== 'far' && h.kind !== 'camera' && !moving.some(x => same(x, h))).map(h => h.pos);
  /** Where an item lands: a tile's middle for ceiling items while the tiles show, else lined up with what is near. */
  const land = (p, kind, items) => {
    const { room } = now(), walls = room.walls;
    if (!st.snap) return { p, guides: distances(p, walls) };
    if (on('tiles') && (kind === 'speakers' || kind === 'arrays')) { const q = tileSpot(room, room.ceiling, p); return { p: q, guides: distances(q, walls) }; }
    return snapPoint(p, { walls, items, marks: tables(room), tolerance: tolerance() });
  };
  const spotOn = (w, p) => Math.max(0, Math.min(w.length, (p[0] - w.a[0]) * w.u[0] + (p[1] - w.a[1]) * w.u[1]));
  /** Remembers where everything was, so each move is worked out from the start of the drag. */
  const grab = hit => {
    const { survey: base, room, all } = now(), cam = base.calcs?.camera;
    const moving = st.sel.filter(x => !(x.kind === 'camera' && hit?.kind !== 'camera' && st.sel.some(y => y.kind === 'display') && cam?.along == null && cam?.wallId == null)); // this camera already follows the display
    const walls = Object.fromEntries(moving.filter(x => onWall(x.kind)).map(x => { const r = all[x.kind].result; return [x.kind, { w: r.wall, t: spotOn(r.wall, r.center) }]; }));
    return { base, room, hit, moving, walls, items: still(moving), lists: Object.fromEntries(Object.keys(ITEM).map(k => [k, spots(k)])), far: all.display?.result?.far, zones: moving.filter(x => x.kind === 'zone').map(x => zoneOf(x.i)) };
  };
  const slide = (next, kind, w, t) => setCalc(next, kind, { wallId: w.id, along: Math.max(0, Math.min(w.length, t)) });
  /** The survey with everything in g moved by a distance. except: a wall item already in place. */
  function shifted(g, by, next = g.base, except = null) {
    const shift = q => [q[0] + by[0], q[1] + by[1]], { moving, room } = g;
    for (const kind of Object.keys(ITEM)) if (moving.some(x => x.kind === kind)) next = setPlaced(next, room, kind, g.lists[kind].map((q, i) => (moving.some(x => same(x, { kind, i })) ? shift(q) : q)));
    if (moving.some(x => x.kind === 'far')) next = setPlaced(next, room, 'far', [shift(g.far)]);
    for (const z of g.zones) next = setZone(next, room, z.id, { points: z.points.map(shift) });
    for (const [kind, { w, t }] of Object.entries(g.walls)) if (kind !== except) next = slide(next, kind, w, t + by[0] * w.u[0] + by[1] * w.u[1]);
    return next;
  }
  function moveTo(g, p) {
    const { hit, moving, room } = g;
    if (!onWall(hit.kind)) {
      const r = hit.kind !== 'zone' ? land(p, hit.kind, g.items) : st.snap && hit.shape !== 'free' ? (hit.shape === 'circle' ? snapPoint(p, { walls: room.walls, items: [], marks: tables(room), tolerance: tolerance() }) : { p: snapCorner(p, { walls: room.walls, tolerance: tolerance() }), guides: [] }) : { p, guides: [] };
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
    preview(setCeiling(g.base, { edge: was.map((e, k) => { const s = ceilingGrid(g.room, g.room.ceiling).size[k], x = (((e + d[k]) % s) + s) % s; return st.snap ? Math.round(x / INCH) * INCH : x; }) }));
  }
  /** Shows a survey while a drag goes on, working out only what is visible. */
  function preview(next) {
    const room = resolveRoom(next), keys = shown(next);
    live = { survey: next, room, all: runAll(next, room, ['display', 'speakers', 'arrays', 'table', 'camera'].filter(k => keys.includes(k) || (k === 'display' && METHOD_LAYERS.some(m => keys.includes(m))))) };
  }
  const settle = () => { const next = live?.survey; live = null; guides = []; if (next) change(next); else refresh(); };

  // ---- Fingers, Pencil and mouse ----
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
      if (drag || pinch || e.button === 2) return;
      e.preventDefault(); document.activeElement?.blur?.();
      try { svg.setPointerCapture(e.pointerId); } catch { /* still works without */ }
      drag = { id: e.pointerId, from: q, last: q, moved: false, before: st.sel, add: st.multi || e.shiftKey || e.ctrlKey || e.metaKey, line: [] };
      guides = [];
      if (e.button === 1 || space) { drag.pan = true; return; }
      if (st.tool !== 'select' && !ITEM[st.tool]) return; // drawing an area or moving the grid
      const near = list => list.map(h => ({ h, d: Math.hypot(h.at[0] - q[0], h.at[1] - q[1]) })).filter(x => x.d < 24).sort((x, y) => x.d - y.d)[0];
      const grip = drag.add ? null : near(grips()), item = near(handles());
      if (grip && (!item || grip.d <= item.d)) { drag.grip = grip.h; return; }
      drag.hit = item?.h;
      if (!drag.hit && st.tool === 'select') { // an area moves once it is selected, so a box can still be drawn across it
        const z = zonesAt(plan(q)), own = z.find(x => picked({ kind: 'zone', i: x.id }));
        if (own) drag.hit = { kind: 'zone', i: own.id, shape: own.shape, pos: own.points[0], at: map.P(own.points[0]) };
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
        else if (drag.hit) drag.grab = grab(drag.hit);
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
        const lo = [0, 1].map(i => Math.min(d.from[i], q[i])), hi = [0, 1].map(i => Math.max(d.from[i], q[i])), within = p => [0, 1].every(i => p[i] >= lo[i] && p[i] <= hi[i]);
        const got = [...handles().filter(h => within(h.at)).map(pick), ...(on('area') ? now().room.zones.filter(z => z.outline.every(p => within(map.P(p)))).map(z => ({ kind: 'zone', i: z.id })) : [])];
        st.sel = d.add ? [...d.before, ...got.filter(x => !d.before.some(y => same(x, y)))] : got;
        return refresh();
      }
      if (d.moved) return settle();
      if (d.hit) { // a plain click keeps only this one; with Ctrl, Cmd or Shift it goes in or out
        if (d.add) { if (d.was) st.sel = st.sel.filter(x => !same(x, d.hit)); } else st.sel = [pick(d.hit)];
      } else if (ITEM[st.tool]) return add(st.tool, plan(q));
      else if (d.area) { const z = { kind: 'zone', i: d.area.id }; st.sel = d.add ? [...st.sel, z] : [z]; }
      else if (!d.add && !d.grip) st.sel = [];
      refresh();
    };
    svg.onpointerup = e => end(e, false); svg.onpointercancel = e => end(e, true);
  }
  /** While a kind is hidden its automatic layout was never seen, so the first item placed starts a layout of its own. */
  function add(kind, p) {
    const { room } = now(), have = on(kind) || room.placed[kind] ? spots(kind) : [], r = land(p, kind, [...still([]), ...(on(kind) ? [] : have)]);
    st.sel = [{ kind, i: have.length }];
    change(show(setPlaced(survey(), room, kind, [...have, r.p]), kind));
  }

  // ---- Actions for the panel and the keyboard ----
  const removable = () => st.sel.filter(x => ITEM[x.kind] || x.kind === 'zone');
  function remove() {
    const gone = removable(), { room } = now();
    if (!gone.length) return;
    let next = survey();
    for (const kind of Object.keys(ITEM)) if (gone.some(x => x.kind === kind)) next = setPlaced(next, room, kind, spots(kind).filter((_, i) => !gone.some(x => same(x, { kind, i }))));
    const zones = gone.filter(x => x.kind === 'zone').map(x => x.i);
    if (zones.length) next = removeZones(next, zones);
    st.sel = [];
    change(next, `${gone.length === 1 ? 'Removed' : `${gone.length} removed`}. Undo brings ${gone.length === 1 ? 'it' : 'them'} back.`);
  }
  /** Moves the selected ceiling items to the nearest tile middles. */
  function centerInTiles() {
    const { room } = now();
    let next = survey();
    for (const kind of ['speakers', 'arrays']) if (st.sel.some(x => x.kind === kind)) next = setPlaced(next, room, kind, spots(kind).map((p, i) => (picked({ kind, i }) ? tileSpot(room, room.ceiling, p) : p)));
    change(next);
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
      change(shifted(grab(null), f.from(arrow.map(x => x * by))));
    } else if (key === ' ' && e.target === document.body) space = true;
    else return;
    e.preventDefault();
  });

  const panel = planPanel(ui, { st, now, on, shown, select, setTool, refresh, remove, removable, centerInTiles, spots, zoneOf, show, setShown: keys => quiet(setShown(survey(), keys)) });
  return { draw };
}
