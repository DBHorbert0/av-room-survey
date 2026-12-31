// The list beside the plan: what is selected, then a card for each kind of item. A card shows one line and an add button; open, it holds what is needed to manage that kind, with the numbers behind Details. Screen code.
import { LAYERS, EXTRA_CAMERAS } from '../model/calc-inputs.js';
import { setCalc, setInReport, setPlaced, setZone, setCeiling, setExtra, CEILING_ITEMS } from '../model/calcs.js';
import { ZONE_TYPES, SHAPES, zoneSize, zoneDims, resizeZone } from '../model/zones.js';
import { TILES, ceilingGrid, offTile } from '../model/ceiling.js';
import { calcText, zoomWords } from '../calculators/calc-text.js';
import { SHOTS, zoomAngle, shotFrame, zoomFor } from '../calculators/shots.js';
import { drawShot } from './shot-preview.js';
import { COLORS, zoneLabel } from '../drawing/coverage.js';
import { formatArea, formatFtIn } from '../model/units.js';
import { calcForm } from './calcs.js';
import { ITEM, CAMERAS, describe } from './workspace.js';

const NAMES = { area: 'Areas', display: 'Display', speakers: 'Ceiling speakers', arrays: 'Ceiling mics', table: 'Table mics', camera: 'Cameras', tiles: 'Ceiling tiles' };
const METHODS = { ratio4: '4x', ratio6: '6x', ratio8: '8x', bdm: 'DISCAS text', adm: 'DISCAS pixels', desktop: 'Desktop', legrand: 'Legrand' };
const EYE = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M4 20 20 4"/></svg>';
const CAM = { camera: 'Room camera', vipcam: 'VIP camera', prescam: 'Presenter camera' }, AIM = { vipcam: 'vip', prescam: 'presenter' };
const ADD = { area: 'Draw an area', speakers: 'Add ceiling speakers', arrays: 'Add ceiling mics', table: 'Add table mics' };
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
    const words = { zone: 'area', display: 'display', far: 'farthest viewer', ...CAMERAS, ...ITEM }, gone = ws.removable().length, line = ws.movable().length;
    const title = z ? `${zoneLabel(z)} area` : lone ? words[only][0].toUpperCase() + words[only].slice(1) : `${sel.length} selected`;
    const about = z ? `${describe(z)}, ${formatArea(zoneSize(z))}. ${ZONE_TYPES[z.type].about}` : lone ? '' : kinds.map(k => many(sel.filter(x => x.kind === k).length, words[k])).join(', ');
    return `<div class="calc picked"><h3>${esc(title)}</h3>${about ? `<p>${esc(about)}</p>` : ''}
      ${z ? `<div class="chips" role="group" aria-label="Kind of area">${Object.entries(ZONE_TYPES).map(([k, t]) => chip('retype', k, t.name, z.type === k, t.color)).join('')}</div>` : ''}
      <div class="tools small">${z ? '<button id="p-edit">Name and size</button>' : ''}${gone ? `<button id="p-remove" class="danger">Remove${gone > 1 ? ` ${gone}` : ''}</button>` : ''}${room.ceiling && sel.some(x => CEILING_ITEMS.includes(x.kind) && offTile(room, ws.spots(x.kind)[x.i])) ? '<button id="p-tile">Center in tiles</button>' : ''}${only === 'far' && room.placed.far ? '<button id="p-far">Find farthest for me</button>' : ''}</div>
      ${line > 1 ? `<div class="tools small"><button data-arrange="vertical">Align vertical</button><button data-arrange="horizontal">Align horizontal</button>${line > 2 ? '<button data-arrange="space">Space evenly</button>' : ''}</div>` : ''}</div>`;
  }

  const rows = t => `<dl>${t.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  const warn = t => (t.warnings.length ? `<ul class="bad">${t.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '');
  const inputs = (kind, text = 'Change inputs') => `<button data-inputs="${kind}">${text}</button>`;
  /** The numbers behind a result, closed until asked for. */
  const details = (kind, t, open, more = '') => `<details data-more="${kind}"${open.has(kind) ? ' open' : ''}><summary>Details</summary>${t.error ? '' : `${rows(t)}${more}<ul>${t.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`}${EXTRA_CAMERAS.includes(kind) ? '' : print(kind, 'Print in the report')}</details>`;
  const problem = t => (t.error ? `<p class="bad">${esc(t.error)}</p>` : warn(t));
  const slider = (id, text, words, min, max, step, value) => `<label class="field">${text}: <b id="${id}-text">${esc(words)}</b><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;

  function itemCard(kind, c, t, open) {
    const n = ws.spots(kind).length;
    return `${problem(t)}<div class="tools small"><button data-add="${kind}" aria-pressed="${st.tool === kind}">${st.tool === kind ? 'Done adding' : `Add ${ITEM[kind]}s`}</button>${n > 1 ? `<button data-all="${kind}">Select all ${n}</button>` : ''}${c.result?.placed ? `<button data-auto="${kind}">Automatic layout</button>` : ''}${inputs(kind)}</div>${details(kind, t, open)}`;
  }
  function displayCard(c, t, open) {
    return `${problem(t)}<div class="tools small">${inputs('display')}</div>${t.error ? '' : `<details data-more="others"${open.has('others') ? ' open' : ''}><summary>Compare sizing methods</summary>
      <div class="chips" role="group" aria-label="Reach of this display"><span>Show how far this display reaches by</span>${c.result.reaches.map(r => chip('layer', r.key, `${METHODS[r.key]} ${formatFtIn(r.reach)}`, ws.on(r.key), COLORS[r.key])).join('')}</div>
      <dl>${c.result.others.map(o => `<dt>${esc(o.name)}</dt><dd>${Math.round(o.diagonal / 0.0254)}" minimum${o.classIn ? `, ${o.classIn}" panel` : ', larger than a 110" panel'}</dd>`).join('')}</dl></details>`}${details('display', t, open)}`;
  }
  // The zoom slider runs on a scale where each doubling takes the same distance, 0 to 1000.
  const zoomAt = (range, x) => range.most ** (x / 1000), zoomTo = (range, z) => Math.round(1000 * Math.log(z) / Math.log(range.most));
  /** What the far end sees of someone in the area, and the camera's zoom from its widest view until the picture goes soft. */
  function shotView(c) {
    const { range, zoom, shots } = c.result, wide = c.from.hfov === 'survey', share = z => Math.log(z) / Math.log(range.most) * 100;
    const part = (from, to, cls, name) => (to / from > 1.001 ? `<i class="${cls}" style="width:${(share(to) - share(from)).toFixed(1)}%">${share(to) - share(from) > 17 ? name : ''}</i>` : '');
    return `<div class="chips" role="group" aria-label="Zoom to">${[['fit', 'Fit the area', wide], ...shots.map(x => [x.shot, SHOTS[x.shot].name, !wide && st.spot === 'far' && Math.abs(zoom / x.zoom - 1) < 0.01])].map(([k, t, on]) => chip('shot', k, t, on)).join('')}</div>
      <canvas id="c-shot" role="img" aria-label="Preview of the picture sent to the far end"></canvas>
      <div class="chips" role="group" aria-label="Person shown">${chip('spot', 'far', `Farthest spot, ${formatFtIn(c.result.far)}`, st.spot === 'far')}${chip('spot', 'near', `Nearest, ${formatFtIn(c.result.near)}`, st.spot === 'near')}</div>
      ${range.most > 1.001 ? `<label class="field">Zoom: <b id="c-zoom-text">${esc(zoomWords(range, zoom))}</b><input type="range" id="c-zoom" min="0" max="1000" step="1" value="${zoomTo(range, zoom)}"></label>
      <div class="zones" aria-hidden="true">${part(1, range.optical, 'opt', 'Optical')}${part(range.optical, range.clean, 'dig', 'Digital')}${part(range.clean, range.most, 'soft', 'Soft')}</div>` : '<p>This camera has no zoom.</p>'}`;
  }
  /** The room camera and any extra ones, with the controls of the one picked. */
  function cameraCard(room, all, texts, open) {
    const extra = EXTRA_CAMERAS.filter(k => all[k]), kind = st.cam, c = all[kind], t = texts[kind], v = c.values, own = kind !== 'camera', needs = own && !room.zones.some(z => z.type === AIM[kind]);
    const list = extra.length ? ['camera', ...extra].map(k => `<button type="button" class="zone" data-cam="${k}" aria-pressed="${k === kind}"><i style="background:${COLORS[k]}"></i><span>${CAM[k]}</span><small>${texts[k].error ? 'Needs input' : esc(texts[k].headline)}</small></button>`).join('') : '';
    const fov = c.result?.hfov ?? 60, tools = `${needs ? `<button data-draw="${AIM[kind]}">Draw a ${ZONE_TYPES[AIM[kind]].name === 'VIP' ? 'VIP' : ZONE_TYPES[AIM[kind]].name.toLowerCase()} area</button>` : ''}${inputs(kind, own ? 'Camera specs' : undefined)}${own ? `<button class="danger" data-drop="${kind}">Remove</button>` : ''}`;
    return `${list}<div class="tools small">${EXTRA_CAMERAS.filter(k => !all[k]).map(k => `<button data-camera="${k}">Add ${CAMERAS[k]}</button>`).join('')}</div>
      ${problem(t)}${t.error ? '' : `${own ? '' : `<div class="chips" role="group" aria-label="Camera position">${chip('mount', 'above', 'Above display', v.mount === 'above')}${chip('mount', 'below', 'Below display', v.mount === 'below')}</div>`}
        ${own ? shotView(c) : slider('c-fov', 'Horizontal field of view', `${fov} degrees`, 30, 140, 5, fov)}
        ${slider('c-high', own || !c.result.link ? 'Lens height' : c.result.link === 'above' ? 'Bottom of the display, the camera follows' : 'Lens height, the display follows', formatFtIn(high(c)), 12, own ? 144 : 96, 1, Math.round(high(c) / 0.0254))}`}
      <div class="tools small">${tools}</div>${details(kind, t, open)}`;
  }
  function areaCard(room) {
    const drawing = st.tool === 'area';
    return `<div class="chips" role="group" aria-label="Draw an area"><span>${drawing ? 'Drawing on the plan' : 'Draw an area'}</span>${Object.entries(ZONE_TYPES).map(([k, t]) => chip('draw', k, t.name, drawing && st.type === k, t.color)).join('')}</div>
      ${drawing ? `<div class="chips" role="group" aria-label="Shape"><span>Shape</span>${Object.entries(SHAPES).map(([k, t]) => chip('shape', k, t.name ?? t, st.shape === k)).join('')}</div>` : ''}
      ${room.zones.length ? room.zones.map(z => `<button type="button" class="zone" data-zone="${esc(z.id)}" aria-pressed="${st.sel.some(x => x.i === z.id)}"><i style="background:${ZONE_TYPES[z.type].color}"></i><span>${esc(zoneLabel(z))}${z.name ? ` <small>${ZONE_TYPES[z.type].name}</small>` : ''}</span><small>${esc(describe(z))}</small></button>`).join('') : '<p>None drawn, so the whole room counts as seating.</p>'}
      <details data-more="areas"><summary>What each kind does</summary><ul>${Object.values(ZONE_TYPES).map(t => `<li><b>${t.name}.</b> ${esc(t.about)}</li>`).join('')}</ul></details>`;
  }
  function tileCard(room, open) {
    const c = room.ceiling, chips = `<div class="chips" role="group" aria-label="Tile size">${c ? '' : '<span>Pick the tile size to add a grid</span>'}${Object.entries(TILES).map(([k, t]) => chip('tile', k, t, c?.tile === k)).join('')}</div>`;
    if (!c) return chips;
    const g = ceilingGrid(room, c);
    return `${chips}<p>${c.edge ? 'Placed by you.' : 'Assumed centered in the room. Check it on site.'}</p>
      <div class="tools small"><button id="p-grid" aria-pressed="${st.tool === 'tiles'}">${st.tool === 'tiles' ? 'Done moving' : 'Move the grid'}</button><button id="p-edge">Enter edge tiles</button>${c.tile === '2x4' ? '<button id="p-turn">Turn 90°</button>' : ''}${c.edge ? '<button id="p-center">Center in the room</button>' : ''}<button id="p-nogrid" class="danger">Remove the grid</button></div>
      <details data-more="tiles"${open.has('tiles') ? ' open' : ''}><summary>Details</summary><ul><li>Edge tiles: ${esc(formatFtIn(g.edge[0]))} at the left of the plan, ${esc(formatFtIn(g.edge[1]))} at the top.</li><li>Ceiling speakers and mics sit in the middle of a tile${c.tile === '2x4' ? ', or in the middle of either half. A line shows where that tile becomes two 2 x 2s' : ''}. This also holds while the grid is hidden. Turn Snap off to place one anywhere.</li><li>A scan does not record the ceiling grid.</li></ul></details>`;
  }

  function draw() {
    const box = $('calcs'), { room, all } = ws.now(), open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.more));
    if (!room.walls.length) { box.innerHTML = '<p>Add walls to the room first.</p>'; return; }
    if (!all[st.cam]) st.cam = 'camera';
    const picked = st.sel.find(x => CAMERAS[x.kind]); if (picked) st.cam = picked.kind;
    const texts = Object.fromEntries(Object.keys(all).map(k => [k, calcText(all[k])])), cams = Object.keys(CAMERAS).filter(k => all[k]);
    const on = k => ws.on(k) && (k !== 'tiles' || !!room.ceiling);
    const line = k => (k === 'area' ? (room.zones.length ? many(room.zones.length, 'area') : 'None drawn') : k === 'tiles' ? (room.ceiling ? TILES[room.ceiling.tile] : 'No grid') : k === 'camera' && cams.length > 1 ? many(cams.length, 'camera') : texts[k].error ? 'Needs input' : `${texts[k].headline}${all[k].result.placed ? ', placed by hand' : ''}`);
    const card = k => (k === 'area' ? areaCard(room) : k === 'tiles' ? tileCard(room, open) : k === 'camera' ? cameraCard(room, all, texts, open) : k === 'display' ? displayCard(all[k], texts[k], open) : itemCard(k, all[k], texts[k], open));
    box.innerHTML = `${selected()}<div class="layers"><div class="tools small"><button id="p-show">Show all</button><button id="p-hide">Hide all</button></div>
      ${LAYERS.map(k => { const notes = (k === 'camera' ? cams : [k]).reduce((n, x) => n + (texts[x]?.warnings?.length ?? 0), 0), name = NAMES[k].toLowerCase(), adding = st.tool === k; return `<div class="layer"><div class="head"><button type="button" class="eye" data-layer="${k}" aria-pressed="${on(k)}" aria-label="Show ${name} on the plan">${EYE}</button>
        <button type="button" class="open" data-open="${k}" aria-expanded="${st.open === k}"><i style="background:${COLORS[k]}"></i><span><b>${NAMES[k]}</b><small>${esc(line(k))}${notes ? ` <em>${many(notes, 'warning')}</em>` : ''}</small></span></button>${ADD[k] ? `<button type="button" class="plus" data-add="${k}" aria-pressed="${adding}" aria-label="${adding ? 'Done adding' : ADD[k]}">${adding ? 'Done' : '+'}</button>` : ''}</div>
        ${st.open === k ? `<div class="calc">${card(k)}</div>` : ''}</div>`; }).join('')}</div>
      <div class="tools small">${print('plan', 'Print this plan in the report, with what is showing')}</div>`;
    const click = (id, fn) => { if ($(id)) $(id).onclick = fn; }, each = (attr, fn) => box.querySelectorAll(`[data-${attr}]`).forEach(b => { b.onclick = () => fn(b.getAttribute(`data-${attr}`), b); });
    const need = k => k === 'tiles' && !room.ceiling;
    const flip = k => { if (need(k)) { st.open = k; draw(); } else ws.setShown(ws.on(k) ? ws.shown().filter(x => x !== k) : [...ws.shown(), k]); };
    const start = tool => ws.setTool(st.tool === tool ? 'select' : tool);
    each('layer', flip);
    // Opening a kind also shows it: its numbers mean little without the drawing.
    each('open', k => { st.open = st.open === k ? null : k; if (st.open && !on(k) && !need(k)) flip(k); else draw(); });
    click('p-show', () => ws.setShown([...new Set([...ws.shown(), ...LAYERS.filter(k => k !== 'tiles')])])); click('p-hide', () => ws.setShown([]));
    box.querySelectorAll('[data-print]').forEach(b => { b.onchange = () => change(setInReport(survey(), b.dataset.print, b.checked)); });
    click('p-remove', ws.remove); click('p-tile', ws.centerInTiles);
    each('arrange', ws.arrange);
    each('add', k => { if (k === 'area') st.open = 'area'; start(k); });
    each('all', kind => { const all = ws.spots(kind).map((_, i) => ({ kind, i })); if (!ws.on(kind)) flip(kind); ws.select(all); });
    each('draw', type => { if (st.tool === 'area' && st.type === type) return ws.setTool('select'); st.type = type; st.open = 'area'; ws.setTool('area'); });
    each('shape', shape => { st.shape = shape; ws.refresh(); });
    each('cam', kind => { st.cam = kind; st.sel = []; ws.refresh(); }); each('camera', ws.addCamera);
    each('drop', kind => { st.cam = 'camera'; st.sel = []; change(setExtra(survey(), kind, false), 'Removed. Undo brings it back.'); });
    click('p-far', () => change(setPlaced(survey(), room, 'far', null)));
    each('retype', type => { st.type = type; change(setZone(survey(), room, st.sel[0].i, { type })); });
    click('p-edit', () => editZone(ws.zoneOf(st.sel[0].i), room));
    each('zone', id => ws.select([{ kind: 'zone', i: id }]));
    each('tile', tile => { const next = setCeiling(survey(), room, { tile }); change(room.ceiling ? next : ws.show(next, 'tiles')); }); click('p-nogrid', () => change(setCeiling(survey(), room, null), 'Grid removed. Undo brings it back.')); click('p-turn', () => change(setCeiling(survey(), room, { turned: !room.ceiling.turned })));
    click('p-grid', () => start('tiles')); click('p-center', () => change(setCeiling(survey(), room, { edge: null }))); click('p-edge', () => editEdges(room));
    each('inputs', kind => form.inputs(kind));
    each('auto', kind => change(setPlaced(survey(), room, kind, null), 'Back to the automatic layout. Undo brings your placement back.'));
    each('mount', m => change(setCalc(survey(), 'camera', { mount: m === 'above' ? null : 'below', height: null })));
    if ($('c-shot')) {
      const { values: v, result: r } = all[st.cam], frame = z => drawShot($('c-shot'), { range: r.range, zoom: z, distance: r[st.spot], headTop: v.headTop, lens: v.height, shot: r.shots[0].shot, standing: st.cam === 'prescam' });
      const go = z => change(setCalc(survey(), st.cam, { hfov: z == null ? null : +zoomAngle(r.range, Math.max(1, Math.min(r.range.most, z))).toFixed(3) }));
      frame(r.zoom);
      each('spot', k => { st.spot = k; draw(); });
      each('shot', k => { if (k === 'fit') return go(null); const f = shotFrame(k, v.headTop); go(zoomFor(r.range, f.width, Math.hypot(r[st.spot], (f.top + f.bottom) / 2 - v.height))); });
      if ($('c-zoom')) {
        $('c-zoom').oninput = e => { const z = zoomAt(r.range, +e.target.value); $('c-zoom-text').textContent = zoomWords(r.range, z); frame(z); };
        $('c-zoom').onchange = e => go(zoomAt(r.range, +e.target.value));
      }
    }
    if ($('c-high')) {
      if ($('c-fov')) $('c-fov').oninput = e => { $('c-fov-text').textContent = `${e.target.value} degrees`; };
      if ($('c-fov')) $('c-fov').onchange = e => change(setCalc(survey(), 'camera', { hfov: +e.target.value === 80 ? null : +e.target.value }));
      const [kind, key] = all[st.cam].result.link === 'above' ? ['display', 'imageBottom'] : [st.cam, 'height'];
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
      change(setCeiling(survey(), room, { edge: to }));
    });
  }
  return { draw };
}
