// The list beside the plan: what is selected, then every kind of item with its result, its on and off button and its details. Screen code.
import { CALC_INPUTS, LAYERS, METHOD_LAYERS } from '../model/calc-inputs.js';
import { setCalc, setInReport, setPlaced, setZone, setCeiling } from '../model/calcs.js';
import { ZONE_TYPES, zoneSize, zoneDims, resizeZone } from '../model/zones.js';
import { TILES, ceilingGrid } from '../model/ceiling.js';
import { calcText } from '../calculators/calc-text.js';
import { COLORS, zoneLabel } from '../drawing/coverage.js';
import { formatArea, formatFtIn } from '../model/units.js';
import { calcForm } from './calcs.js';
import { ITEM, describe } from './workspace.js';

const NAMES = { area: 'Areas', display: 'Display', speakers: 'Ceiling speakers', arrays: 'Ceiling mics', table: 'Table mics', camera: 'Camera', tiles: 'Ceiling tiles' };
const METHODS = { ratio4: '4x', ratio6: '6x', ratio8: '8x', bdm: 'DISCAS text', adm: 'DISCAS pixels', desktop: 'Desktop', legrand: 'Legrand' };
const EYE = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M4 20 20 4"/></svg>';
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** ws: the workspace's state and actions. */
export function planPanel(ui, ws) {
  const { $, esc, dialog, lengthBoxes, readOr, actions, change, survey } = ui, { st } = ws;
  const form = calcForm(ui);
  const chip = (attr, key, text, on, color) => `<button type="button" data-${attr}="${key}" aria-pressed="${!!on}"${color ? ` style="--c:${color}"` : ''}>${esc(text)}</button>`;
  const print = (key, text) => `<label class="tick"><input type="checkbox" data-print="${key}"${survey().calcs?.report?.includes(key) ? ' checked' : ''}> ${text}</label>`;
  // Above the display, the display's height is the one to set. Otherwise it is the lens.
  const high = c => (c.result.link === 'above' ? c.result.display.bottom : c.values.height);

  function selected() {
    const { sel } = st, { room } = ws.now();
    if (!sel.length) return '';
    const kinds = [...new Set(sel.map(x => x.kind))], lone = sel.length === 1 ? sel[0] : null, only = kinds.length === 1 ? kinds[0] : null, z = lone?.kind === 'zone' && ws.zoneOf(lone.i);
    const words = { zone: 'area', display: 'display', camera: 'camera', far: 'farthest viewer', ...ITEM }, gone = ws.removable().length;
    const title = z ? `${zoneLabel(z)} area` : lone ? words[only][0].toUpperCase() + words[only].slice(1) : `${sel.length} selected`;
    const about = z ? `${describe(z)}, ${formatArea(zoneSize(z))}. ${ZONE_TYPES[z.type].about}` : lone ? '' : kinds.map(k => many(sel.filter(x => x.kind === k).length, words[k])).join(', ');
    return `<div class="calc picked"><h3>${esc(title)}</h3>${about ? `<p>${esc(about)}</p>` : ''}
      ${z ? `<div class="chips" role="group" aria-label="Kind of area">${Object.entries(ZONE_TYPES).map(([k, t]) => chip('retype', k, t.name, z.type === k, t.color)).join('')}</div>` : ''}
      <div class="tools small">${z ? '<button id="p-edit">Name and size</button>' : ''}${gone ? `<button id="p-remove" class="danger">Remove${gone > 1 ? ` ${gone}` : ''}</button>` : ''}${ITEM[only] && sel.length < ws.spots(only).length ? `<button id="p-all">Select all ${ITEM[only]}s</button>` : ''}${ws.on('tiles') && kinds.some(k => k === 'speakers' || k === 'arrays') ? '<button id="p-tile">Center in tiles</button>' : ''}${only === 'far' && room.placed.far ? '<button id="p-far">Find farthest for me</button>' : ''}<button id="p-done">Done</button></div></div>`;
  }

  const rows = t => `<dl>${t.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  const warn = t => (t.warnings.length ? `<ul class="bad">${t.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '');
  function calcDetails(kind, c, t, open) {
    const v = c.values, tools = `<div class="tools small"><button data-inputs="${kind}">Change inputs</button>${c.result?.placed ? `<button data-auto="${kind}">Automatic layout</button>` : ''}${print(kind, 'Print in the report')}</div>`;
    if (t.error) return `<p class="bad">${esc(t.error)}</p>${tools}`;
    return `${kind === 'display' ? `<div class="chips" role="group" aria-label="Reach of this display"><span>Show how far this display reaches by</span>${c.result.reaches.map(r => chip('layer', r.key, `${METHODS[r.key]} ${formatFtIn(r.reach)}`, ws.on(r.key), COLORS[r.key])).join('')}</div>` : ''}
      ${kind === 'camera' ? `<div class="chips" role="group" aria-label="Camera position">${chip('mount', 'above', 'Above display', v.mount === 'above')}${chip('mount', 'below', 'Below display', v.mount === 'below')}</div>
        <label class="field">Horizontal field of view: <b id="c-fov-text">${v.hfov} degrees</b><input type="range" id="c-fov" min="30" max="140" step="5" value="${v.hfov}"></label>
        <label class="field">${c.result.link === 'above' ? 'Bottom of the display, the camera follows' : c.result.link ? 'Lens height, the display follows' : 'Lens height'}: <b id="c-high-text">${esc(formatFtIn(high(c)))}</b><input type="range" id="c-high" min="12" max="96" step="1" value="${Math.round(high(c) / 0.0254)}"></label>` : ''}
      ${warn(t)}${rows(t)}
      ${kind === 'display' ? `<details data-more="others"${open.has('others') ? ' open' : ''}><summary>Compare all methods</summary><dl>${c.result.others.map(o => `<dt>${esc(o.name)}</dt><dd>${Math.round(o.diagonal / 0.0254)}" minimum${o.classIn ? `, ${o.classIn}" panel` : ', larger than a 110" panel'}</dd>`).join('')}</dl></details>` : ''}
      <details data-more="${kind}"${open.has(kind) ? ' open' : ''}><summary>Assumptions</summary><ul>${t.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></details>${tools}`;
  }
  function areaDetails(room) {
    return `${room.zones.length ? room.zones.map(z => `<button type="button" class="zone" data-zone="${esc(z.id)}" aria-pressed="${st.sel.some(x => x.i === z.id)}"><i style="background:${ZONE_TYPES[z.type].color}"></i><span>${esc(zoneLabel(z))}${z.name ? ` <small>${ZONE_TYPES[z.type].name}</small>` : ''}</span><small>${esc(describe(z))}</small></button>`).join('') : '<p>None drawn, so the whole room counts as seating.</p>'}
      <div class="tools small"><button id="p-area">Add an area</button></div>
      <details data-more="areas"><summary>What each kind does</summary><ul>${Object.values(ZONE_TYPES).map(t => `<li><b>${t.name}.</b> ${esc(t.about)}</li>`).join('')}</ul></details>`;
  }
  function tileDetails(room) {
    const c = room.ceiling, g = ceilingGrid(room, c);
    return `<div class="chips" role="group" aria-label="Tile size">${Object.entries(TILES).map(([k, t]) => chip('tile', k, t, c.tile === k)).join('')}</div>
      <p>${c.edge ? 'Placed by you.' : 'Assumed centered in the room. Check it on site: a scan does not record the ceiling grid.'} Edge tiles: ${esc(formatFtIn(g.edge[0]))} at the left of the plan, ${esc(formatFtIn(g.edge[1]))} at the top. With Snap on, ceiling items land in the middle of a tile.</p>
      <div class="tools small">${c.tile === '2x4' ? '<button id="p-turn">Turn 90°</button>' : ''}<button id="p-grid" aria-pressed="${st.tool === 'tiles'}">Move the grid</button><button id="p-edge">Enter edge tiles</button>${c.edge ? '<button id="p-center">Center in the room</button>' : ''}</div>`;
  }

  function draw() {
    const box = $('calcs'), { room, all } = ws.now(), open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.more));
    if (!room.walls.length) { box.innerHTML = '<p>Add walls to the room first.</p>'; return; }
    const texts = Object.fromEntries(Object.keys(CALC_INPUTS).map(k => [k, calcText(all[k])]));
    const line = k => (k === 'area' ? (room.zones.length ? many(room.zones.length, 'area') : 'None drawn') : k === 'tiles' ? TILES[room.ceiling.tile] : texts[k].error ? 'Needs input' : `${texts[k].headline}${all[k].result.placed ? ', placed by hand' : ''}`);
    box.innerHTML = `${selected()}<div class="layers"><div class="tools small"><button id="p-show">Show all</button><button id="p-hide">Hide all</button></div>
      ${LAYERS.map(k => { const notes = texts[k]?.warnings?.length; return `<div class="layer"><div class="head"><button type="button" class="eye" data-layer="${k}" aria-pressed="${ws.on(k)}" aria-label="Show ${NAMES[k].toLowerCase()} on the plan">${EYE}</button>
        <button type="button" class="open" data-open="${k}" aria-expanded="${st.open === k}"><i style="background:${COLORS[k]}"></i><span><b>${NAMES[k]}</b><small>${esc(line(k))}${notes ? ` <em>${many(notes, 'warning')}</em>` : ''}</small></span></button></div>
        ${st.open === k ? `<div class="calc">${k === 'area' ? areaDetails(room) : k === 'tiles' ? tileDetails(room) : calcDetails(k, all[k], texts[k], open)}</div>` : ''}</div>`; }).join('')}</div>
      <div class="tools small">${print('plan', 'Print this plan in the report, with what is showing')}</div>`;
    const click = (id, fn) => { if ($(id)) $(id).onclick = fn; }, each = (attr, fn) => box.querySelectorAll(`[data-${attr}]`).forEach(b => { b.onclick = () => fn(b.getAttribute(`data-${attr}`), b); });
    const flip = k => { ws.setShown(ws.on(k) ? ws.shown().filter(x => x !== k) : [...ws.shown(), k]); };
    each('layer', flip);
    // Opening a kind also shows it: its numbers mean little without the drawing.
    each('open', k => { st.open = st.open === k ? null : k; if (st.open && !ws.on(k)) flip(k); else draw(); });
    click('p-show', () => ws.setShown([...new Set([...ws.shown(), ...LAYERS.filter(k => k !== 'tiles')])])); click('p-hide', () => ws.setShown([]));
    box.querySelectorAll('[data-print]').forEach(b => { b.onchange = () => change(setInReport(survey(), b.dataset.print, b.checked)); });
    click('p-done', () => ws.select([])); click('p-remove', ws.remove); click('p-tile', ws.centerInTiles);
    click('p-all', () => { const { kind } = st.sel[0]; ws.select(ws.spots(kind).map((_, i) => ({ kind, i }))); });
    click('p-far', () => change(setPlaced(survey(), room, 'far', null)));
    each('retype', type => { st.type = type; change(setZone(survey(), room, st.sel[0].i, { type })); });
    click('p-edit', () => editZone(ws.zoneOf(st.sel[0].i), room));
    click('p-area', () => ws.setTool('area')); each('zone', id => ws.select([{ kind: 'zone', i: id }]));
    each('tile', tile => change(setCeiling(survey(), { tile }))); click('p-turn', () => change(setCeiling(survey(), { turned: !room.ceiling.turned })));
    click('p-grid', () => ws.setTool(st.tool === 'tiles' ? 'select' : 'tiles')); click('p-center', () => change(setCeiling(survey(), { edge: null }))); click('p-edge', () => editEdges(room));
    each('inputs', kind => form.inputs(kind));
    each('auto', kind => change(setPlaced(survey(), room, kind, null), 'Back to the automatic layout. Undo brings your placement back.'));
    each('mount', m => change(setCalc(survey(), 'camera', { mount: m === 'above' ? null : 'below', height: null })));
    if ($('c-fov')) {
      $('c-fov').oninput = e => { $('c-fov-text').textContent = `${e.target.value} degrees`; };
      $('c-fov').onchange = e => change(setCalc(survey(), 'camera', { hfov: +e.target.value === 80 ? null : +e.target.value }));
      const [kind, key] = all.camera.result.link === 'above' ? ['display', 'imageBottom'] : ['camera', 'height'];
      $('c-high').oninput = e => { $('c-high-text').textContent = formatFtIn(e.target.value * 0.0254); };
      $('c-high').onchange = e => change(setCalc(survey(), kind, { [key]: e.target.value * 0.0254 }));
    }
  }

  function editZone(z, room) {
    const dims = zoneDims(z), labels = z.shape === 'circle' ? ['Diameter'] : z.shape === 'square' ? ['Side'] : ['Width across the plan', 'Depth down the plan'];
    dialog(`<h2>${esc(ZONE_TYPES[z.type].name)} area</h2><label class="field">Name, if it needs one<input id="z-name" value="${esc(z.name)}"></label>
      ${dims ? labels.map((t, i) => lengthBoxes(`z-${i}`, t, dims[i])).join('') : '<p>A free-drawn area keeps its shape. Draw it again to change its size.</p>'}${actions()}`, () => {
      let to = dims && labels.map((t, i) => { const m = readOr(`z-${i}`, `the ${t.split(' ')[0].toLowerCase()}`); return Math.abs(m - dims[i]) < 0.0017 ? dims[i] : m; });
      if (to && z.shape === 'square') to = [to[0], to[0]];
      change(setZone(survey(), room, z.id, { name: $('z-name').value.trim(), ...(to?.some((m, i) => m !== dims[i]) ? resizeZone(z, to) : {}) }));
    });
  }
  function editEdges(room) {
    const { edge, size } = ceilingGrid(room, room.ceiling);
    dialog(`<h2>Edge tiles</h2><p>On site, measure from the wall to the first grid line. The left and top are as the plan is drawn.</p>${lengthBoxes('t-0', 'Left side of the plan', edge[0])}${lengthBoxes('t-1', 'Top of the plan', edge[1])}${actions()}`, () => {
      const to = [0, 1].map(k => readOr(`t-${k}`, `the ${k ? 'top' : 'left'} edge tile`));
      to.forEach((m, k) => { if (m > size[k] + 0.01) throw new Error(`An edge tile cannot be wider than a full tile, ${formatFtIn(size[k])} here.`); });
      change(setCeiling(survey(), { edge: to }));
    });
  }
  return { draw };
}
