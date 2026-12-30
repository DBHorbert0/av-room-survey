// Screen code for placing items on the floor plan: tap to add, drag to move, tap to pick and remove.
import { setCalc, setPlaced, setLayers } from '../model/calcs.js';
import { LAYERS, METHOD_LAYERS } from '../model/calc-inputs.js';
import { runAll, nearestWall } from '../calculators/survey-calcs.js';
import { resolveRoom } from '../model/resolve.js';
import { calcText } from '../calculators/calc-text.js';
import { drawPlan, planKey, COLORS } from '../drawing/coverage.js';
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

/** ui: the shared screen helpers from app.js. */
export function openPlanEditor(ui) {
  const { $, esc, dialog, actions, change, survey } = ui;
  let draft = survey(), room = resolveRoom(draft), all = runAll(draft, room), layers = layersOf(draft), steps = [], tool = 'move', picked = null, drag = null, view = null;
  const b = room.bounds, wide = Math.max(b.maxX - b.minX, 1), deep = Math.max(b.maxZ - b.minZ, 1), size = { w: 640, h: Math.min(640, Math.max(300, 600 * deep / wide)) };
  dialog(`<h2>Place items on the plan</h2><p id="e-note"></p>
    <div class="chips" role="group" aria-label="Tool">${[['move', 'Move'], ...Object.entries(ITEM).map(([k, t]) => [k, `Add ${t}`])].map(([k, t]) => `<button type="button" data-tool="${k}">${t}</button>`).join('')}</div>
    <div id="e-plan"></div><div class="tools small"><button type="button" id="e-remove" class="danger">Remove</button><button type="button" id="e-auto">Automatic layout</button><button type="button" id="e-undo">Undo</button></div>
    <div id="e-layers"></div><div id="e-result"></div>${actions('Save layout')}`, () => change(setLayers(draft, layers), 'Layout saved. The results now use it.'));
  $('dialog').className = 'wide';

  const spots = kind => (kind === 'table' ? all.table.result?.spots : all[kind].result?.positions) ?? [];
  const inset = 20; // the camera's handle sits this far into the room, clear of the display's
  const handles = () => {
    const out = Object.keys(ITEM).filter(k => layers.includes(k)).flatMap(kind => spots(kind).map((p, i) => ({ kind, i, at: view.P(p) })));
    const d = all.display.result, c = all.camera.result;
    if (d && layers.includes('display')) { out.push({ kind: 'display', at: view.P(d.center) }); if (d.far) out.push({ kind: 'far', at: view.P(d.far) }); }
    if (c && layers.includes('camera')) { const q = view.P(c.center); out.push({ kind: 'camera', at: [q[0] - c.wall.out[0] * inset, q[1] - c.wall.out[1] * inset] }); }
    return out;
  };
  const apply = next => { draft = next; room = resolveRoom(draft); all = runAll(draft, room); };
  const step = () => { steps.push([draft, picked]); if (steps.length > 50) steps.shift(); };

  function paint() {
    const s = new Sheet(size, 'Floor plan with equipment');
    view = drawPlan(s, { x: 0, y: 0, ...size }, room, all, layers, { fixed: true, pad: 30 });
    for (const h of handles()) {
      const on = picked && h.kind === picked.kind && h.i === picked.i;
      if (h.kind === 'camera') { s.circle(...h.at, 8, { fill: COLORS.camera, stroke: '#fff', w: 1 }); s.text(...h.at, 'C', { size: 9, bold: true, color: '#fff' }); }
      if (h.kind === 'display') { s.circle(...h.at, 8, { fill: COLORS.display, stroke: '#fff', w: 1 }); s.text(...h.at, 'D', { size: 9, bold: true, color: '#fff' }); }
      if (h.kind === 'far') { s.circle(...h.at, 8, { fill: '#fff', stroke: COLORS.display, w: 2 }); s.text(...h.at, 'F', { size: 9, bold: true, color: COLORS.display }); }
      if (on) s.circle(...h.at, 12, { stroke: '#16181a', w: 2, fill: null });
    }
    const box = $('e-plan');
    // Only the drawing inside is replaced, so a finger that is down keeps its hold on the same element.
    if (!box.firstElementChild) { box.innerHTML = toSvg(s); box.firstElementChild.id = 'pad'; wire(box.firstElementChild); }
    else { const t = document.createElement('div'); t.innerHTML = toSvg(s); box.firstElementChild.replaceChildren(...t.firstElementChild.childNodes); }
    const kind = ITEM[picked?.kind] ? picked.kind : ITEM[tool] ? tool : null;
    $('e-remove').disabled = !ITEM[picked?.kind]; $('e-remove').textContent = ITEM[picked?.kind] ? `Remove ${ITEM[picked.kind]}` : 'Remove';
    $('e-auto').hidden = !(kind && room.placed[kind]) && !(picked?.kind === 'far' && room.placed.far);
    $('e-auto').textContent = picked?.kind === 'far' ? 'Find farthest for me' : `Automatic ${kind ? `${ITEM[kind]}s` : ''}`;
    $('e-undo').disabled = !steps.length;
    $('dialog').querySelectorAll('[data-tool]').forEach(x => x.setAttribute('aria-pressed', x.dataset.tool === tool));
    $('e-note').textContent = tool === 'move' ? 'Drag an item to move it, or tap it to remove it. D is the display, F the farthest viewer, C the camera.' : `Tap the plan to add a ${ITEM[tool]}. Drag any item to move it.`;
  }
  function results() {
    $('e-layers').innerHTML = layerButtons(layers, esc);
    $('e-layers').querySelectorAll('[data-layer]').forEach(x => { x.onclick = () => { layers = toggle(layers, x.dataset.layer); if (picked && !layers.includes(picked.kind === 'far' ? 'display' : picked.kind)) picked = null; paint(); results(); }; });
    $('e-result').innerHTML = keyList(all, layers, esc) + `<ul>${Object.keys(ITEM).concat('camera', 'display').filter(k => layers.includes(k)).flatMap(k => { const t = calcText(all[k]); return (t.error ? [`${t.title}: ${t.error}`] : [...(k === 'speakers' ? [`Speakers cover ${t.rows.find(r => r[0] === 'Area covered')[1]} of the area.`] : []), ...(k === 'arrays' ? [`Farthest talker: ${t.rows.find(r => r[0] === 'Farthest talker')[1]}.`] : []), ...(k === 'camera' ? [`Camera: ${t.headline.toLowerCase()}.`] : []), ...t.warnings]).map(x => `<li>${esc(x)}</li>`); }).join('')}</ul>`;
  }

  function moveTo(h, p) {
    if (h.kind === 'display' || h.kind === 'camera') {
      const n = nearestWall(room, p);
      return apply(setCalc(draft, h.kind, { wallId: n.w.id, along: n.t }));
    }
    if (h.kind === 'far') return apply(setPlaced(draft, room, 'far', [p]));
    apply(setPlaced(draft, room, h.kind, spots(h.kind).map((q, i) => (i === h.i ? p : q))));
  }
  function wire(svg) {
    const at = e => { const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()); return [q.x, q.y]; };
    const plan = q => { const o = view.P([0, 0]); return [(q[0] - o[0]) / view.k, (q[1] - o[1]) / view.k]; };
    let frame = 0;
    svg.onpointerdown = e => {
      if (drag) return;
      e.preventDefault();
      const q = at(e), near = 24 * size.w / svg.clientWidth; // 24 screen pixels, about a fingertip
      const hit = handles().map(h => ({ h, d: Math.hypot(h.at[0] - q[0], h.at[1] - q[1]) })).filter(x => x.d < near).sort((x, y) => x.d - y.d)[0]?.h;
      try { svg.setPointerCapture(e.pointerId); } catch { /* still works without */ }
      drag = { id: e.pointerId, from: q, hit, off: hit ? [hit.at[0] - q[0], hit.at[1] - q[1]] : null, moved: false, last: q };
      if (hit) { picked = { kind: hit.kind, i: hit.i }; paint(); }
    };
    svg.onpointermove = e => {
      if (!drag || e.pointerId !== drag.id) return;
      drag.last = at(e);
      if (!drag.hit) return;
      if (!drag.moved) { if (Math.hypot(drag.last[0] - drag.from[0], drag.last[1] - drag.from[1]) < 5) return; drag.moved = true; step(); }
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (drag) { moveTo(drag.hit, plan([drag.last[0] + drag.off[0], drag.last[1] + drag.off[1]])); paint(); } });
    };
    const end = (e, cancelled) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag, q = cancelled ? d.last : at(e);
      cancelAnimationFrame(frame); frame = 0; drag = null;
      if (d.moved) moveTo(d.hit, plan([q[0] + d.off[0], q[1] + d.off[1]]));
      else if (!d.hit && !cancelled) {
        if (ITEM[tool]) {
          step();
          if (!layers.includes(tool)) layers = [...layers, tool];
          const list = [...spots(tool), plan(q)];
          apply(setPlaced(draft, room, tool, list)); picked = { kind: tool, i: list.length - 1 };
        } else picked = null;
      }
      paint(); results();
    };
    svg.onpointerup = e => end(e, false); svg.onpointercancel = e => end(e, true);
  }
  $('dialog').querySelectorAll('[data-tool]').forEach(x => { x.onclick = () => { tool = x.dataset.tool; picked = null; paint(); }; });
  $('e-remove').onclick = () => { step(); apply(setPlaced(draft, room, picked.kind, spots(picked.kind).filter((_, i) => i !== picked.i))); picked = null; paint(); results(); };
  $('e-auto').onclick = () => { step(); apply(setPlaced(draft, room, picked?.kind === 'far' || ITEM[picked?.kind] ? picked.kind : tool, null)); picked = null; paint(); results(); };
  $('e-undo').onclick = () => { const [d, p] = steps.pop(); apply(d); picked = p; paint(); results(); };
  paint(); results();
}
