// Screen code for placing items on the floor plan: tap to add, drag to move one or several, tap to pick and remove.
import { setCalc, setPlaced, setLayers } from '../model/calcs.js';
import { LAYERS, METHOD_LAYERS } from '../model/calc-inputs.js';
import { runAll, nearestWall } from '../calculators/survey-calcs.js';
import { resolveRoom } from '../model/resolve.js';
import { calcText } from '../calculators/calc-text.js';
import { drawPlan, planKey, COLORS } from '../drawing/coverage.js';
import { snapPoint, snapAlong, distances } from '../model/snap.js';
import { formatFtIn } from '../model/units.js';
import { Sheet } from '../drawing/sheet.js';
import { toSvg } from '../drawing/render.js';

const LAYER_NAMES = { area: 'Area', display: 'Display', speakers: 'Speakers', arrays: 'Ceiling mics', table: 'Table mics', camera: 'Camera', ratio4: '4x', ratio6: '6x', ratio8: '8x', bdm: 'DISCAS text', adm: 'DISCAS pixels', desktop: 'Desktop', legrand: 'Legrand' };
const ITEM = { speakers: 'speaker', arrays: 'ceiling mic', table: 'table mic' };
export const layersOf = survey => survey.calcs?.layers ?? LAYERS;

export function layerButtons(layers, esc) {
  const group = (title, keys) => `<div class="chips" role="group" aria-label="${title}"><span>${title}</span>${keys.map(k => `<button type="button" data-layer="${k}" aria-pressed="${layers.includes(k)}" style="--c:${COLORS[k]}">${esc(LAYER_NAMES[k])}</button>`).join('')}</div>`;
  return group('Show', LAYERS) + group('Reach of this display by', METHOD_LAYERS);
}
export const toggle = (layers, key) => (layers.includes(key) ? layers.filter(k => k !== key) : [...layers, key]);
export const keyList = (all, layers, esc) => `<ul class="key">${planKey(all, layers).map(k => `<li><i style="background:${k.color}"></i>${esc(k.text)}</li>`).join('')}</ul>`;

const GUIDE = '#c2185b';

/** ui: the shared screen helpers from app.js. */
export function openPlanEditor(ui) {
  const { $, esc, dialog, actions, change, survey } = ui;
  // sel: the picked items, as { kind, i }. guides: lines that show what an item lined up with.
  let draft = survey(), room = resolveRoom(draft), all = runAll(draft, room), layers = layersOf(draft), steps = [], tool = 'move', sel = [], drag = null, view = null, guides = [], snap = true;
  const b = room.bounds, wide = Math.max(b.maxX - b.minX, 1), deep = Math.max(b.maxZ - b.minZ, 1), size = { w: 640, h: Math.min(640, Math.max(300, 600 * deep / wide)) };
  dialog(`<h2>Place items on the plan</h2><p id="e-note" class="steady"></p>
    <div class="chips" role="group" aria-label="Tool">${[['move', 'Move'], ['select', 'Select several'], ...Object.entries(ITEM).map(([k, t]) => [k, `Add ${t}`])].map(([k, t]) => `<button type="button" data-tool="${k}">${t}</button>`).join('')}<button type="button" id="e-snap">Snap</button></div>
    <div id="e-plan"></div><div class="tools small"><button type="button" id="e-remove" class="danger">Remove</button><button type="button" id="e-all">Select all</button><button type="button" id="e-auto">Automatic layout</button><button type="button" id="e-undo">Undo</button></div>
    <div id="e-layers"></div><div id="e-result"></div>${actions('Save layout')}`, () => change(setLayers(draft, layers), 'Layout saved. The results now use it.'));
  $('dialog').className = 'wide';

  const spots = kind => (kind === 'table' ? all.table.result?.spots : all[kind].result?.positions) ?? [];
  const inset = 20; // the camera's handle sits this far into the room, clear of the display's
  /** Everything that can be moved. at: on the drawing. pos: on the plan. */
  const handles = () => {
    const out = Object.keys(ITEM).filter(k => layers.includes(k)).flatMap(kind => spots(kind).map((pos, i) => ({ kind, i, pos, at: view.P(pos) })));
    const d = all.display.result, c = all.camera.result;
    if (d && layers.includes('display')) { out.push({ kind: 'display', pos: d.center, at: view.P(d.center) }); if (d.far) out.push({ kind: 'far', pos: d.far, at: view.P(d.far) }); }
    if (c && layers.includes('camera')) { const q = view.P(c.center); out.push({ kind: 'camera', pos: c.center, at: [q[0] - c.wall.out[0] * inset, q[1] - c.wall.out[1] * inset] }); }
    return out;
  };
  const same = (x, y) => x.kind === y.kind && x.i === y.i, picked = h => sel.some(x => same(x, h)), pick = h => ({ kind: h.kind, i: h.i });
  const onWall = kind => kind === 'display' || kind === 'camera';
  const apply = next => { draft = next; room = resolveRoom(draft); all = runAll(draft, room); };
  const step = () => { steps.push([draft, sel]); if (steps.length > 50) steps.shift(); };
  const oneKind = () => { const k = new Set(sel.map(x => x.kind)); return k.size === 1 ? [...k][0] : null; };

  function paint() {
    const s = new Sheet(size, 'Floor plan with equipment');
    view = drawPlan(s, { x: 0, y: 0, ...size }, room, all, layers, { fixed: true, pad: 30 });
    const list = handles(), lone = sel.length === 1 && list.find(picked);
    for (const g of drag?.moved || guides.length ? guides : lone && !onWall(lone.kind) ? distances(lone.pos, room.walls) : []) {
      const a = view.P(g.a), e = view.P(g.b), far = Math.hypot(g.a[0] - g.b[0], g.a[1] - g.b[1]);
      s.line(...a, ...e, { stroke: GUIDE, w: 1, dash: g.kind === 'wall' ? null : [4, 3] });
      const big = 12 * size.w / ($('pad')?.clientWidth || size.w), flat = Math.abs(a[1] - e[1]) < Math.abs(a[0] - e[0]); // about 12 screen pixels, walls above the line and items below it
      if (far > 0.05) s.text((a[0] + e[0]) / 2, (a[1] + e[1]) / 2 - (flat ? big * (g.kind === 'item' || g.kind === 'spacing' ? -0.75 : 0.75) : 0), g.kind === 'center' ? 'centered' : formatFtIn(far), { size: big, bold: true, halo: true, color: GUIDE });
    }
    for (const h of list) {
      if (h.kind === 'camera') { s.circle(...h.at, 8, { fill: COLORS.camera, stroke: '#fff', w: 1 }); s.text(...h.at, 'C', { size: 9, bold: true, color: '#fff' }); }
      if (h.kind === 'display') { s.circle(...h.at, 8, { fill: COLORS.display, stroke: '#fff', w: 1 }); s.text(...h.at, 'D', { size: 9, bold: true, color: '#fff' }); }
      if (h.kind === 'far') { s.circle(...h.at, 8, { fill: '#fff', stroke: COLORS.display, w: 2 }); s.text(...h.at, 'F', { size: 9, bold: true, color: COLORS.display }); }
      if (picked(h)) s.circle(...h.at, 12, { stroke: '#16181a', w: 2, fill: null });
    }
    if (drag?.box) { const [p, q] = [drag.from, drag.last]; s.rect(Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), { stroke: '#16181a', w: 1, dash: [4, 3], fill: null }); }
    const box = $('e-plan');
    // Only the drawing inside is replaced, so a finger that is down keeps its hold on the same element.
    if (!box.firstElementChild) { box.innerHTML = toSvg(s); box.firstElementChild.id = 'pad'; wire(box.firstElementChild); }
    else { const t = document.createElement('div'); t.innerHTML = toSvg(s); box.firstElementChild.replaceChildren(...t.firstElementChild.childNodes); }
    const only = oneKind(), items = sel.filter(x => ITEM[x.kind]), kind = ITEM[only] ? only : !sel.length && ITEM[tool] ? tool : null;
    $('e-remove').disabled = !items.length; $('e-remove').textContent = items.length > 1 ? `Remove ${items.length} items` : items.length ? `Remove ${ITEM[items[0].kind]}` : 'Remove';
    $('e-all').hidden = !kind || spots(kind).length < 2 || sel.length === spots(kind).length; $('e-all').textContent = kind ? `Select all ${ITEM[kind]}s` : '';
    $('e-auto').hidden = !(kind && room.placed[kind]) && !(only === 'far' && room.placed.far);
    $('e-auto').textContent = only === 'far' ? 'Find farthest for me' : `Automatic ${kind ? `${ITEM[kind]}s` : ''}`;
    $('e-undo').disabled = !steps.length;
    $('dialog').querySelectorAll('[data-tool]').forEach(x => x.setAttribute('aria-pressed', x.dataset.tool === tool));
    $('e-snap').setAttribute('aria-pressed', snap);
    $('e-note').textContent = sel.length > 1 ? `${sel.length} selected. Drag any one of them to move them together.`
      : tool === 'select' ? 'Tap items to select them, or drag a box around them. Tap one again to leave it out.'
        : tool === 'move' ? 'Drag an item to move it, or drag a box around several. D is display, F farthest viewer, C camera.' : `Tap the plan to add a ${ITEM[tool]}. Drag any item to move it.`;
  }
  function results() {
    $('e-layers').innerHTML = layerButtons(layers, esc);
    $('e-layers').querySelectorAll('[data-layer]').forEach(x => { x.onclick = () => { layers = toggle(layers, x.dataset.layer); sel = sel.filter(p => layers.includes(p.kind === 'far' ? 'display' : p.kind)); guides = []; paint(); results(); }; });
    $('e-result').innerHTML = keyList(all, layers, esc) + `<ul>${Object.keys(ITEM).concat('camera', 'display').filter(k => layers.includes(k)).flatMap(k => { const t = calcText(all[k]); return (t.error ? [`${t.title}: ${t.error}`] : [...(k === 'speakers' ? [`Speakers cover ${t.rows.find(r => r[0] === 'Area covered')[1]} of the area.`] : []), ...(k === 'arrays' ? [`Farthest talker: ${t.rows.find(r => r[0] === 'Farthest talker')[1]}.`] : []), ...(k === 'camera' ? [`Camera: ${t.headline.toLowerCase()}.`] : []), ...t.warnings]).map(x => `<li>${esc(x)}</li>`); }).join('')}</ul>`;
  }

  const tables = () => room.objects.filter(o => o.kind === 'table').map(o => o.center);
  const tolerance = () => Math.min(0.15, 12 / view.k);
  /** What a moving item can line up with: everything shown that stays put. */
  const still = moving => handles().filter(h => h.kind !== 'far' && h.kind !== 'camera' && !moving.some(x => same(x, h))).map(h => h.pos);
  const snapped = (p, items) => (snap ? snapPoint(p, { walls: room.walls, items, marks: tables(), tolerance: tolerance() }) : { p, guides: distances(p, room.walls) });
  const spotOn = (w, p) => Math.max(0, Math.min(w.length, (p[0] - w.a[0]) * w.u[0] + (p[1] - w.a[1]) * w.u[1]));

  /** Remembers where everything was, so each move is worked out from the start of the drag. */
  const grab = hit => {
    const moving = sel.filter(x => !(x.kind === 'camera' && hit.kind !== 'camera' && sel.some(y => y.kind === 'display') && draft.calcs?.camera?.along == null && draft.calcs?.camera?.wallId == null)); // this camera already follows the display
    const wallOf = kind => { const r = all[kind].result; return { w: r.wall, t: spotOn(r.wall, r.center) }; };
    return { base: draft, hit, moving, items: still(moving), lists: Object.fromEntries(Object.keys(ITEM).map(k => [k, spots(k)])), walls: Object.fromEntries(moving.filter(x => onWall(x.kind)).map(x => [x.kind, wallOf(x.kind)])), far: all.display.result?.far };
  };
  function moveTo(g, p) {
    const { hit, moving } = g;
    let next = g.base, by;
    const slide = (kind, w, t) => { next = setCalc(next, kind, { wallId: w.id, along: Math.max(0, Math.min(w.length, t)) }); };
    if (onWall(hit.kind)) {
      const from = g.walls[hit.kind], n = moving.length === 1 ? nearestWall(room, p) : { w: from.w, t: spotOn(from.w, p) };
      const r = snap ? snapAlong(n.t, { wall: n.w, points: [...g.items, ...tables()], tolerance: tolerance() }) : { along: n.t, guides: [] };
      guides = r.guides; slide(hit.kind, n.w, r.along);
      by = [n.w.u[0] * (r.along - from.t), n.w.u[1] * (r.along - from.t)];
    } else {
      const r = snapped(p, g.items);
      guides = r.guides; by = [r.p[0] - hit.pos[0], r.p[1] - hit.pos[1]];
    }
    const shift = q => [q[0] + by[0], q[1] + by[1]];
    for (const kind of Object.keys(ITEM)) if (moving.some(x => x.kind === kind)) next = setPlaced(next, room, kind, g.lists[kind].map((q, i) => (moving.some(x => same(x, { kind, i })) ? shift(q) : q)));
    if (moving.some(x => x.kind === 'far')) next = setPlaced(next, room, 'far', [shift(g.far)]);
    for (const [kind, { w, t }] of Object.entries(g.walls)) if (kind !== hit.kind) slide(kind, w, t + by[0] * w.u[0] + by[1] * w.u[1]);
    apply(next);
  }
  function wire(svg) {
    const at = e => { const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()); return [q.x, q.y]; };
    const plan = q => { const o = view.P([0, 0]); return [(q[0] - o[0]) / view.k, (q[1] - o[1]) / view.k]; };
    const target = q => plan([q[0] + drag.off[0], q[1] + drag.off[1]]);
    let frame = 0;
    svg.onpointerdown = e => {
      if (drag) return;
      e.preventDefault();
      const q = at(e), near = 24 * size.w / svg.clientWidth; // 24 screen pixels, about a fingertip
      const hit = handles().map(h => ({ h, d: Math.hypot(h.at[0] - q[0], h.at[1] - q[1]) })).filter(x => x.d < near).sort((x, y) => x.d - y.d)[0]?.h;
      try { svg.setPointerCapture(e.pointerId); } catch { /* still works without */ }
      drag = { id: e.pointerId, from: q, hit, off: hit ? [hit.at[0] - q[0], hit.at[1] - q[1]] : null, moved: false, last: q, was: !!hit && picked(hit), before: sel };
      guides = [];
      if (hit) { if (!drag.was) sel = tool === 'select' ? [...sel, pick(hit)] : [pick(hit)]; paint(); }
    };
    svg.onpointermove = e => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.last = at(e);
      if (!drag.hit && ITEM[tool]) return;
      if (!drag.moved) {
        if (Math.hypot(drag.last[0] - drag.from[0], drag.last[1] - drag.from[1]) < 5) return;
        drag.moved = true;
        if (drag.hit) { step(); drag.grab = grab(drag.hit); } else drag.box = true;
      }
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (drag) { if (drag.hit) moveTo(drag.grab, target(drag.last)); paint(); } });
    };
    const end = (e, cancelled) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag, q = cancelled ? d.last : at(e);
      cancelAnimationFrame(frame); frame = 0;
      if (d.moved && d.hit) moveTo(d.grab, target(q));
      drag = null;
      if (d.box) {
        const inside = handles().filter(h => [0, 1].every(i => h.at[i] >= Math.min(d.from[i], q[i]) && h.at[i] <= Math.max(d.from[i], q[i])));
        sel = tool === 'select' ? [...d.before, ...inside.filter(h => !d.before.some(x => same(x, h))).map(pick)] : inside.map(pick);
      } else if (!d.moved && !cancelled) {
        if (d.hit) { if (tool === 'select') { if (d.was) sel = sel.filter(x => !same(x, d.hit)); } else sel = [pick(d.hit)]; }
        else if (ITEM[tool]) {
          step();
          if (!layers.includes(tool)) layers = [...layers, tool];
          const r = snapped(plan(q), still([])), list = [...spots(tool), r.p];
          apply(setPlaced(draft, room, tool, list)); sel = [{ kind: tool, i: list.length - 1 }]; guides = r.guides;
        } else if (tool === 'move') sel = [];
      }
      paint(); results();
    };
    svg.onpointerup = e => end(e, false); svg.onpointercancel = e => end(e, true);
  }
  $('dialog').querySelectorAll('[data-tool]').forEach(x => { x.onclick = () => { tool = x.dataset.tool; if (ITEM[tool]) sel = []; guides = []; paint(); }; });
  $('e-snap').onclick = () => { snap = !snap; guides = []; paint(); };
  $('e-all').onclick = () => { const kind = oneKind() ?? tool; sel = spots(kind).map((_, i) => ({ kind, i })); guides = []; paint(); };
  $('e-remove').onclick = () => {
    step();
    let next = draft;
    for (const kind of Object.keys(ITEM)) if (sel.some(x => x.kind === kind)) next = setPlaced(next, room, kind, spots(kind).filter((_, i) => !picked({ kind, i })));
    apply(next); sel = []; guides = []; paint(); results();
  };
  $('e-auto').onclick = () => { step(); apply(setPlaced(draft, room, oneKind() ?? tool, null)); sel = []; guides = []; paint(); results(); };
  $('e-undo').onclick = () => { const [d, p] = steps.pop(); apply(d); sel = p; guides = []; paint(); results(); };
  paint(); results();
}
