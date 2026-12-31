// The list beside the plan: what is selected, then a card for each kind of item. A card shows one line and an add button; open, it holds what is needed to manage that kind, with the numbers behind Details. Screen code.
import { LAYERS, METHOD_LAYERS, BUFFER, CALC_INPUTS } from '../model/calc-inputs.js';
import { STANDS } from '../model/mounts.js';
import { setCalc, setInReport, setPlaced, setZone, setCeiling, setBuffer, setHidden, setShown, setPerson, CEILING_ITEMS } from '../model/calcs.js';
import { NAMES as KINDS, CAMERAS, CONTENTS, baseOf, isCamera, isDisplay, siblings, itemName, isHidden, groupOf } from '../model/kinds.js';
import { viewModel, gapOf } from '../calculators/survey-calcs.js';
import { displaysTogether, camerasTogether } from '../calculators/together.js';
import { COMMON_DIAGONALS_IN } from '../calculators/display.js';
import { ZONE_TYPES, SHAPES, zoneSize, zoneDims, resizeZone } from '../model/zones.js';
import { TILES, ceilingGrid, offTile } from '../model/ceiling.js';
import { calcText, zoomWords } from '../calculators/calc-text.js';
import { SHOTS, zoomAngle, shotFrame, zoomFor } from '../calculators/shots.js';
import { drawShot, previewScene, lastShot, subjectOf } from './shot-preview.js';
import { COLORS, BANDS, HEAT, heatOf, colorOf, zoneLabel } from '../drawing/coverage.js';
import { formatArea, formatFtIn } from '../model/units.js';
import { calcForm } from './calcs.js';
import { PEOPLE, isStanding } from '../model/people.js';
import { FURNITURE, setFurniture, moveFurniture, restoreFurniture } from '../model/furniture.js';
import { ITEM, describe } from './workspace.js';

const NAMES = { area: 'Areas', people: 'People', furniture: 'Furniture', display: 'Displays', speakers: 'Ceiling speakers', arrays: 'Ceiling mics', table: 'Table mics', camera: 'Cameras', tiles: 'Ceiling tiles' };
const METHODS = { ratio4: '4x', ratio6: '6x', ratio8: '8x', bdm: 'DISCAS text', adm: 'DISCAS pixels', desktop: 'Desktop', legrand: 'Legrand' };
const EYE = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M4 20 20 4"/></svg>';
const CONE = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 3 3 19q9 4 18 0z"/><path class="slash" d="M4 20 20 4"/></svg>';
const AIM = { vipcam: 'vip', prescam: 'presenter' };
const ADD = { area: 'Draw an area', people: 'Place people', furniture: 'Place furniture', display: 'Add a display', speakers: 'Add ceiling speakers', arrays: 'Add ceiling mics', table: 'Add table mics' };
const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** ws: the workspace's state and actions. */
export function planPanel(ui, ws) {
  const { $, esc, dialog, lengthBoxes, readOr, actions, change, survey } = ui, { st } = ws;
  const form = calcForm(ui);
  const chip = (attr, key, text, on, color) => `<button type="button" data-${attr}="${key}" aria-pressed="${!!on}"${color ? ` style="--c:${color}"` : ''}>${esc(text)}</button>`;
  const print = (key, text) => `<label class="tick"><input type="checkbox" data-print="${key}"${survey().calcs?.report?.includes(key) ? ' checked' : ''}> ${text}</label>`;
  // Above the display, the display's height is the one to set. Otherwise it is the lens.
  const high = c => (c.result.link === 'above' ? c.result.display.bottom : c.values.height);

  const groupName = g => `Group ${survey().calcs.groups.indexOf(g) + 1}`;
  /** An area's own buffer at walls. VIP areas start with none, the others with the setting on the Areas card. */
  function zoneBuffer(z) {
    const all = { ...BUFFER, ...survey().calcs?.buffer }, same = z.type === 'vip' ? 'None, usual for VIP' : `Same as all areas (${all.on ? formatFtIn(all.size) : 'none'})`, own = z.buffer;
    return `<div class="chips" role="group" aria-label="Buffer at walls for this area"><span>Buffer at walls</span>${chip('zbuf', '', same, own == null)}${z.type === 'vip' && !own ? '' : chip('zbuf', 0, 'None', own === 0)}${chip('zbuf', 'own', own ? formatFtIn(own) : 'Set one', !!own)}</div>${own ? `<label class="field">Within: <b id="p-zbuf-text">${esc(formatFtIn(own))}</b> of a wall<input type="range" id="p-zbuf" min="3" max="${Math.round(BUFFER.most / 0.0254)}" step="3" value="${Math.round(own / 0.0254)}"></label>` : ''}`;
  }
  const sizeOf = o => `${formatFtIn(o.width)} x ${formatFtIn(o.depth)}, ${formatFtIn(o.height)} high`;
  /** What someone looks at, as a list to pick from. */
  function lookPicker(p) {
    const { room, all } = ws.now(), list = [['', p.type === 'presenter' ? 'The audience' : 'The nearest display'], ...Object.keys(all).filter(isDisplay).map(k => [k, itemName(survey(), k)]), ['camera', 'The camera being previewed'], ...Object.keys(all).filter(isCamera).map(k => [k, itemName(survey(), k)]), ...room.people.filter(q => q.id !== p.id).map(q => [q.id, q.name])];
    return `<label class="field">${esc(p.name)} looks at<select data-look-of="${p.id}">${list.map(([k, t]) => `<option value="${k}"${k === (p.look ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  }
  const personParts = p => `<div class="chips" role="group" aria-label="Who">${Object.entries(PEOPLE).map(([k, t]) => chip('who-is', k, t.name, p.type === k, t.color)).join('')}</div>
    <div class="chips" role="group" aria-label="Posture">${chip('posture', '', 'Seated', !isStanding(p))}${chip('posture', 1, 'Standing', isStanding(p))}</div>${lookPicker(p)}`;
  function selected() {
    const { sel } = st, { room } = ws.now();
    if (!sel.length) return '';
    const kinds = [...new Set(sel.map(x => x.kind))], lone = sel.length === 1 ? sel[0] : null, only = kinds.length === 1 ? kinds[0] : null, z = lone?.kind === 'zone' && ws.zoneOf(lone.i), who = lone?.kind === 'person' && ws.personOf(lone.i), o = lone?.kind === 'object' && ws.objectOf(lone.i);
    const words = { zone: 'area', person: 'person', object: 'piece of furniture', ...ITEM, ...Object.fromEntries(kinds.filter(k => !ITEM[k] && !['zone', 'person', 'object'].includes(k)).map(k => [k, /^far/.test(k) ? `farthest viewer${siblings(survey(), 'display').length > 1 ? ` of ${itemName(survey(), k.replace('far', 'display')).toLowerCase()}` : ''}` : itemName(survey(), k).replace(/^[A-Z](?=[a-z])/, x => x.toLowerCase())])) }, alike = ws.alike().length, bunch = ws.picks().length && groupOf(survey(), ws.picks()[0]), gone = ws.removable().length, line = ws.movable().length;
    const title = bunch && ws.picks().length === sel.length && sel.length > 1 && !ws.groupable().length ? groupName(bunch) : z ? `${zoneLabel(z)} area` : who ? who.name : o ? o.label : lone ? words[only][0].toUpperCase() + words[only].slice(1) : `${sel.length} selected`;
    const about = z ? `${[...new Set([describe(z), formatArea(zoneSize(z))])].join(', ')}. ${ZONE_TYPES[z.type].about}` : who ? PEOPLE[who.type].about : o ? `${sizeOf(o)}. ${o.placed ? 'Placed by you.' : o.moved ? 'From the scan, moved by you.' : 'From the scan.'}` : lone ? '' : kinds.map(k => (isCamera(k) || isDisplay(k) ? itemName(survey(), k) : k === 'person' ? (m => `${m} ${m === 1 ? 'person' : 'people'}`)(sel.filter(x => x.kind === k).length) : k === 'object' ? many(sel.filter(x => x.kind === k).length, 'piece') + ' of furniture' : many(sel.filter(x => x.kind === k).length, words[k]))).join(', ');
    return `<div class="calc picked"><h3>${esc(title)}</h3>${about ? `<p>${esc(about)}</p>` : ''}
      ${z ? `<div class="chips" role="group" aria-label="Kind of area">${Object.entries(ZONE_TYPES).map(([k, t]) => chip('retype', k, t.name, z.type === k, t.color)).join('')}</div>${z.type === 'exclude' ? '' : zoneBuffer(z)}` : ''}
      ${who ? personParts(who) : ''}
      <div class="tools small">${o ? `<button id="p-size">Name and size</button><button id="p-quarter">Turn 90°</button>${o.moved ? '<button id="p-back">Back to its scanned place</button>' : ''}` : ''}${ws.copyable().length ? `<button id="p-copy">Copy</button>${st.clip ? '<button data-paste>Paste</button>' : ''}` : ''}${z ? `<button id="p-edit">${zoneDims(z) ? 'Name and size' : 'Name'}</button>` : ''}${ws.groupable().length ? '<button id="p-group">Group</button>' : ''}${bunch ? '<button id="p-ungroup">Ungroup</button>' : ''}${sel.length > 1 && sel.every(x => isDisplay(x.kind)) ? '<button id="p-row">Side by side</button>' : ''}${ws.picks().length ? `<button id="p-out">Hide${ws.picks().length > 1 ? ` ${ws.picks().length}` : ''}</button>` : ''}${z?.shape === 'group' ? '<button id="p-separate">Separate</button>' : ''}${alike ? `<button id="p-combine">Combine ${alike} areas</button>` : ''}${gone ? `<button id="p-remove" class="danger">Remove${gone > 1 ? ` ${gone}` : ''}</button>` : ''}${room.ceiling && sel.some(x => CEILING_ITEMS.includes(x.kind) && offTile(room, ws.spots(x.kind)[x.i])) ? '<button id="p-tile">Center in tiles</button>' : ''}${/^far/.test(only) && room.placed[only] ? '<button id="p-far">Find farthest for me</button>' : ''}</div>
      ${sel.length > 1 && ws.followers().length ? `<div class="tools small"><button data-arrange="vertical">Align vertical</button><button data-arrange="horizontal">Align horizontal</button>${line > 2 ? '<button data-arrange="space">Space evenly</button>' : ''}</div>` : ''}</div>`;
  }

  const rows = t => `<dl>${t.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  const warn = t => (t.warnings.length ? `<ul class="bad">${t.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : '');
  const inputs = (kind, text = 'Change inputs') => `<button data-inputs="${kind}">${text}</button>`;
  /** The numbers behind a result, closed until asked for. */
  const details = (kind, t, open, more = '') => `<details data-more="${kind}"${open.has(kind) ? ' open' : ''}><summary>Details</summary>${t.error ? '' : `${rows(t)}${more}<ul>${t.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`}${isCamera(kind) || isDisplay(kind) ? '' : print(kind, 'Print in the report')}</details>`;
  const problem = t => (t.error ? `<p class="bad">${esc(t.error)}</p>` : warn(t));
  const slider = (id, text, words, min, max, step, value) => `<label class="field">${text}: <b data-c="${id}-text">${esc(words)}</b><input type="range" data-c="${id}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;

  function itemCard(kind, c, t, open) {
    const n = ws.spots(kind).length;
    return `${problem(t)}<div class="tools small"><button data-add="${kind}" aria-pressed="${st.tool === kind}">${st.tool === kind ? 'Done adding' : `Add ${ITEM[kind]}s`}</button>${n > 1 ? `<button data-all="${kind}">Select all ${n}</button>` : ''}${c.result?.placed ? `<button data-auto="${kind}">Automatic layout</button>` : ''}${inputs(kind)}</div>${details(kind, t, open)}`;
  }
  let host = null; // the display or camera whose section holds the panel for what is selected
  const shows = kind => ws.on(isCamera(kind) ? 'camera' : 'display') && !isHidden(survey(), kind);
  const eye = (list, name) => `<button type="button" class="eye" data-eye="${list.join(' ')}" aria-pressed="${list.some(shows)}" aria-label="Show ${esc(name)} on the plan">${EYE}</button>`;
  const coned = kind => shows(kind) && !heatOf(ws.shown()) && !isHidden(survey(), 'cover') && !isHidden(survey(), `cover:${kind}`);
  /** One display or camera, as a section that opens inside its card. */
  const section = (kind, t, inner) => { const name = itemName(survey(), kind); return `<div class="item" data-k="${kind}"><div class="ihead">${eye([kind], name)}${isCamera(kind) ? `<button type="button" class="eye" data-fov="${kind}" aria-pressed="${shows(kind) && !isHidden(survey(), `fov:${kind}`)}" aria-label="Show what ${esc(name)} sees on the plan">${CONE}</button>` : `<button type="button" class="eye" data-cone="${kind}" aria-pressed="${coned(kind)}" aria-label="Show the viewing coverage of ${esc(name)} on the plan">${CONE}</button>`}<button type="button" class="zone" data-item="${kind}" aria-expanded="${st.items.has(kind)}"><i style="background:${colorOf(kind)}"></i><span>${esc(name)}${t.warnings?.length ? ' <em>!</em>' : ''}</span><small>${esc(t.error ? 'Needs input' : t.headline.replace(' of the area in view', ' in view'))}</small></button></div>${st.items.has(kind) ? `<div class="inner">${host === kind ? selected() : ''}${inner()}</div>` : ''}</div>`; };
  /** The sections of one card, with groups held together. draw(kind) makes one section. */
  function sections(list, draw) {
    const done = new Set();
    return list.map(k => {
      if (done.has(k)) return '';
      const g = groupOf(survey(), k), mine = g ? list.filter(x => g.kinds.includes(x)) : [k];
      mine.forEach(x => done.add(x));
      return g ? `<div class="bunch"><div class="ihead">${eye(mine, groupName(g))}<b>${groupName(g)}</b><button data-pick="${g.id}">Select</button><button data-ungroup="${g.id}">Ungroup</button></div>${mine.map(draw).join('')}</div>` : draw(k);
    }).join('');
  }
  /** Offered in a card when there are several that are not one group yet. */
  const groupAll = (list, word) => (list.length > 1 && !list.every(k => groupOf(survey(), k) && groupOf(survey(), k) === groupOf(survey(), list[0])) ? `<button data-group="${list.join(' ')}">Group all ${word}</button>` : '');
  const SHORT = { wall: 'Wall', ceiling: 'Ceiling', table: 'Table', cart: 'Cart' };
  const mounts = (now, list) => `<div class="chips" role="group" aria-label="Position"><span>Position</span>${list.map(([k, t]) => chip('mount', k, SHORT[k] ?? t, k === now)).join('')}</div>`;
  const percent = x => `${Math.floor(x * 100 + 0.5 * (x > 0.995))}%`;
  const viewers = all => { const c = all.display; return c.area?.drawn ? 'viewers' : 'the room'; };
  function displayCard(all, texts, open) {
    const list = Object.keys(all).filter(isDisplay), done = list.filter(k => all[k].result), t = displaysTogether(done.map(k => all[k].result)), v = viewModel(survey()), heat = ws.on('display') ? heatOf(ws.shown()) : null, cover = ws.on('display') && !heat && list.some(coned), contents = [...new Set(done.map(k => all[k].result.content))].sort(), gap = gapOf(survey());
    const picker = i => `<label class="field">${esc(i.label)}<select data-view-key="${i.key}">${i.options.map(([k, x], n) => `<option value="${n}"${k === v[i.key] ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
    return `${CALC_INPUTS.view.filter(i => i.options && (!i.when || i.when(v))).map(picker).join('')}
      <div class="chips">${chip('cover', 1, 'Show viewing coverage', cover)}${chip('layer', 'far', 'Show farthest viewer', ws.on('display') && ws.on('far'), COLORS.display)}</div>
      <div class="chips" role="group" aria-label="Coverage heatmap"><span>Heatmap</span>${contents.map(x => chip('heat', x, `Content ${x}`, heat === x)).join('')}${contents.length > 1 ? chip('heat', 'all', 'Every content', heat === 'all') : ''}</div>
      ${heat ? `<ul class="key">${HEAT.map(([, color, text]) => `<li><i style="background:${color};height:12px;opacity:.6"></i>${text}</li>`).join('')}</ul>` : ''}
      ${cover && v.method === 'ratio' ? `<ul class="key">${BANDS.map(([x, color, use]) => `<li><i style="background:${color};height:12px;opacity:.5"></i>${x}x: ${use}</li>`).join('')}</ul>` : ''}
      ${t ? `<dl>${t.groups.map(g => `<dt>${t.groups.length > 1 || list.length > 1 ? `Content ${g.content}` : 'Coverage'}</dt><dd>${percent(g.share)} of ${viewers(all)} covered${list.length > 1 ? ` by ${done.filter(k => all[k].result.content === g.content).map(k => esc(itemName(survey(), k))).join(', ')}` : ''}</dd>`).join('')}${t.groups.length > 1 ? `<dt>Every content</dt><dd>${percent(t.share)} of ${viewers(all)} can see each one somewhere</dd>` : ''}</dl>` : ''}
      ${sections(list, k => section(k, texts[k], () => displayParts(all, k, texts[k], open)))}
      <div class="tools small"><button data-more-of="display">Add a display</button>${list.length > 1 ? '<button id="p-rowall">Place side by side</button>' : ''}${groupAll(list, 'displays')}${print('display', 'Print in the report')}</div>
      ${list.length > 1 ? `<label class="field">Gap between displays side by side: <b id="p-gap-text">${gap ? esc(formatFtIn(gap)) : 'none'}</b><input type="range" id="p-gap" min="0" max="${Math.max(48, Math.ceil(gap / 0.0254))}" step="1" value="${Math.round(gap / 0.0254)}"></label>` : ''}
      <details data-more="models"${open.has('models') ? ' open' : ''}><summary>Compare viewing models</summary><div class="chips" role="group" aria-label="Reach on the plan"><span>Draw how far each display reaches by</span>${METHOD_LAYERS.map(k => chip('layer', k, METHODS[k], ws.on('display') && ws.on(k), COLORS[k])).join('')}</div></details>`;
  }
  function displayParts(all, kind, t, open) {
    const c = all[kind], r = c.result, v = c.values, several = Object.keys(all).filter(isDisplay).length > 1, free = !!STANDS.display.find(x => x[0] === v.mount);
    const used = Object.keys(all).filter(isDisplay).map(k => all[k].values.content), letters = CONTENTS.slice(0, Math.min(CONTENTS.length, 2 + Math.max(...used.map(x => CONTENTS.indexOf(x)))));
    const inch = r && Math.round(r.usedIn ?? r.chosen.diagonal / 0.0254), panel = v.tech === 'panel', at = panel ? COMMON_DIAGONALS_IN.findIndex(x => x >= inch) : inch, picked = c.from[panel ? 'panelIn' : 'diagonalIn'] === 'entered';
    return `${problem(t)}${several ? `<div class="chips" role="group" aria-label="Content"><span>Content. Displays with the same letter are mirrored</span>${letters.map(x => chip('content', x, x, v.content === x)).join('')}</div>` : ''}
      ${r ? `${slider('size', 'Size', `${inch}" diagonal${picked ? '' : ', the smallest that works'}`, panel ? 0 : 40, panel ? COMMON_DIAGONALS_IN.length - 1 : 400, 1, at < 0 ? COMMON_DIAGONALS_IN.length - 1 : at)}
      ${slider('bottom', 'Bottom of the image', formatFtIn(r.imageBottom), 0, 144, 1, Math.round(r.imageBottom / 0.0254))}
      <p>${percent(displaysTogether([r]).share)} of ${viewers(all)} covered by this one.</p>` : ''}
      ${mounts(v.mount, [['wall', 'On a wall'], ...STANDS.display])}
      <div class="tools small">${picked ? '<button data-fit>Smallest that works</button>' : ''}${free ? '<button data-turn>Turn 90°</button>' : ''}${inputs(kind)}${several ? `<button class="danger" data-drop="${kind}">Remove</button>` : ''}</div>${details(kind, t, open, r ? `<p>Smallest size by each viewing model</p><dl>${r.others.map(o => `<dt>${esc(o.name)}</dt><dd>${Math.round(o.diagonal / 0.0254)}" minimum${o.classIn ? `, ${o.classIn}" panel` : ', larger than a 110" panel'}</dd>`).join('')}</dl>` : '')}`;
  }
  // The zoom slider runs on a scale where each doubling takes the same distance, 0 to 1000.
  const zoomAt = (range, x) => range.most ** (x / 1000), zoomTo = (range, z) => Math.round(1000 * Math.log(z) / Math.log(range.most));
  /** The picture sent to the far end, from where the lens is. */
  const picture = (c, one, { people } = ws.now().room, who = one && subjectOf(ws.now().room, c.kind, st.spot), him = people.find(p => p.id === who)) => `<canvas data-c="shot" role="img" aria-label="Preview of the picture sent to the far end"></canvas>
      ${one ? `<div class="chips" role="group" aria-label="Person shown">${people.filter(p => p.type === AIM[baseOf(c.kind)]).map(p => chip('spot', p.id, p.name, who === p.id)).join('')}${chip('spot', 'far', `Farthest spot, ${formatFtIn(c.result.far)}`, who === 'far')}${chip('spot', 'near', `Nearest, ${formatFtIn(c.result.near)}`, who === 'near')}</div>` : ''}
      ${him ? lookPicker(him) : !one && people.length ? '<p>Shows the people placed on the plan.</p>' : `<div class="chips" role="group" aria-label="Looking at">${chip('look', 'ahead', !one ? 'People look at the display' : c.result.faces ? 'Looks at the audience' : 'Looks at the display', st.look === 'ahead')}${chip('look', 'camera', 'At the camera', st.look === 'camera')}</div>`}
      <p data-c="angle">&nbsp;</p>`;
  /** What the far end sees of someone in the area, and the camera's zoom from its widest view until the picture goes soft. */
  function shotView(c) {
    const { range, zoom, shots } = c.result, wide = c.from.hfov === 'survey', share = z => Math.log(z) / Math.log(range.most) * 100;
    const part = (from, to, cls, name) => (to / from > 1.001 ? `<i class="${cls}" style="width:${(share(to) - share(from)).toFixed(1)}%">${share(to) - share(from) > 17 ? name : ''}</i>` : '');
    return `<div class="chips" role="group" aria-label="Zoom to">${[['fit', 'Fit the area', wide], ...shots.map(x => [x.shot, SHOTS[x.shot].name, !wide && Math.abs(zoom / x.zoom - 1) < 0.01])].map(([k, t, on]) => chip('shot', k, t, on)).join('')}</div>
      ${picture(c, true)}
      ${range.most > 1.001 ? `<label class="field">Zoom: <b data-c="zoom-text">${esc(zoomWords(range, zoom))}</b><input type="range" data-c="zoom" min="0" max="1000" step="1" value="${zoomTo(range, zoom)}"></label>
      <div class="zones" aria-hidden="true">${part(1, range.optical, 'opt', 'Optical')}${part(range.optical, range.clean, 'dig', 'Digital')}${part(range.clean, range.most, 'soft', 'Soft')}</div>` : '<p>This camera has no zoom.</p>'}`;
  }
  /** Every camera, with its controls in a section of its own. */
  function cameraCard(room, all, texts, open) {
    const list = Object.keys(all).filter(isCamera), rooms = list.filter(k => baseOf(k) === 'camera' && all[k].result), t = rooms.length > 1 && camerasTogether(rooms.map(k => all[k].result));
    const lost = Object.entries(AIM).flatMap(([base, type]) => { const team = list.filter(k => baseOf(k) === base); return team.length ? room.zones.filter(z => z.type === type && !team.some(k => all[k].result?.zones.some(x => x.id === z.id))) : []; });
    return `${t ? `<dl><dt>Room cameras</dt><dd>${percent(t.share)} of the area in view of at least one</dd></dl>` : ''}${lost.length ? `<ul class="bad">${lost.map(z => `<li>No camera is aimed at ${esc(zoneLabel(z))}.</li>`).join('')}</ul>` : ''}
      ${sections(list, k => section(k, texts[k], () => cameraParts(room, all[k], k, texts[k], open)))}
      <div class="chips" role="group" aria-label="Add a camera"><span>Add a camera</span>${CAMERAS.map(k => chip('more-of', k, KINDS[k].replace(' camera', ''), false)).join('')}</div><div class="tools small">${groupAll(list, 'cameras')}${print('camera', 'Print in the report')}</div>`;
  }
  function cameraParts(room, c, kind, t, open) {
    const v = c.values, base = baseOf(kind), own = base !== 'camera', people = room.people.filter(p => p.type === AIM[base]), zones = [...room.zones.filter(z => z.type === AIM[base]), ...people], label = z => z.name || zoneLabel(z), fov = c.result?.hfov;
    const aims = zones.length > 1 ? `<div class="chips" role="group" aria-label="Aim at"><span>Aim at${v.aim ? '' : `, now ${esc((c.result?.zones ?? []).map(zoneLabel).join(' and '))}`}</span>${chip('aim', '', 'Automatic', !v.aim)}${zones.map(z => chip('aim', z.id, label(z), v.aim === z.id)).join('')}${chip('aim', 'all', 'All', v.aim === 'all')}</div>` : '';
    const places = [...(own ? [] : [['above', 'Above display'], ['below', 'Below display']]), ['wall', 'On a wall'], ...STANDS.camera];
    return `${problem(t)}${aims}${t.error ? '' : `${mounts(c.result.link ? v.mount : STANDS.camera.some(x => x[0] === v.mount) ? v.mount : 'wall', places)}
        ${own ? shotView(c) : picture(c, false) + slider('fov', 'Horizontal field of view', `${fov} degrees`, 30, 140, 5, fov)}
        ${slider('high', own || !c.result.link ? 'Lens height' : c.result.link === 'above' ? 'Bottom of the display, the camera follows' : 'Lens height, the display follows', formatFtIn(high(c)), 12, Math.max(own ? 144 : 96, Math.floor(room.ceilingHeight / 0.0254)), 1, Math.round(high(c) / 0.0254))}`}
      <div class="tools small">${own && !zones.length ? `<button data-draw="${AIM[base]}">Draw a ${AIM[base] === 'vip' ? 'VIP' : 'presenter'} area</button><button data-who="${AIM[base]}">Place a ${AIM[base] === 'vip' ? 'VIP' : 'presenter'}</button>` : ''}${c.from.facing === 'entered' ? '<button data-face>Face the area</button>' : ''}${inputs(kind, own ? 'Camera specs' : undefined)}${ws.canRemove(kind) ? `<button class="danger" data-drop="${kind}">Remove</button>` : ''}</div>${details(kind, t, open)}`;
  }
  function areaCard(room) {
    const drawing = st.tool === 'area', buffer = { ...BUFFER, ...survey().calcs?.buffer };
    return `<div class="chips" role="group" aria-label="Draw an area"><span>${drawing ? 'Drawing on the plan' : 'Draw an area'}</span>${Object.entries(ZONE_TYPES).map(([k, t]) => chip('draw', k, t.name, drawing && st.type === k, t.color)).join('')}</div>
      ${drawing ? `<div class="chips" role="group" aria-label="Shape"><span>Shape</span>${Object.entries(SHAPES).map(([k, t]) => chip('shape', k, t.name ?? t, st.shape === k)).join('')}</div>` : ''}
      ${room.zones.length ? room.zones.map(z => `<button type="button" class="zone" data-zone="${esc(z.id)}" aria-pressed="${st.sel.some(x => x.i === z.id)}"><i style="background:${ZONE_TYPES[z.type].color}"></i><span>${esc(zoneLabel(z))}${z.name ? ` <small>${ZONE_TYPES[z.type].name}</small>` : ''}</span><small>${esc(describe(z))}</small></button>`).join('') : '<p>None drawn, so the whole room counts as seating.</p>'}
      <label class="tick"><input type="checkbox" id="p-buffer"${buffer.on ? ' checked' : ''}> Buffer coverage at walls</label>
      ${buffer.on ? `<label class="field">Within: <b id="p-near-text">${esc(formatFtIn(buffer.size))}</b> of a wall<input type="range" id="p-near" min="3" max="${Math.round(BUFFER.most / 0.0254)}" step="3" value="${Math.round(buffer.size / 0.0254)}"></label>` : ''}
      <p>Gaps in coverage inside the buffer are not flagged. It does not change sizes or distances. Select an area to give it its own. VIP areas start with none.</p>
      <details data-more="areas"><summary>What each kind does</summary><ul>${Object.values(ZONE_TYPES).map(t => `<li><b>${t.name}.</b> ${esc(t.about)}</li>`).join('')}</ul></details>`;
  }
  function peopleCard(room) {
    const adding = st.tool === 'people';
    return `<div class="chips" role="group" aria-label="Place"><span>${adding ? 'Tap the plan to place' : 'Place on the plan'}</span>${Object.entries(PEOPLE).map(([k, t]) => chip('who', k, t.name, adding && st.who === k, t.color)).join('')}</div>
      ${room.people.length ? room.people.map(p => `<button type="button" class="zone" data-person="${p.id}" aria-pressed="${st.sel.some(x => x.i === p.id)}"><i style="background:${PEOPLE[p.type].color}"></i><span>${esc(p.name)}</span><small>${isStanding(p) ? 'Standing' : 'Seated'}</small></button>${st.sel.length === 1 && st.sel[0].i === p.id ? '' : lookPicker(p)}`).join('') : '<p>None placed. A VIP or presenter camera can aim at someone placed here, without an area.</p>'}`;
  }
  function furnitureCard(room) {
    const adding = st.tool === 'furniture', chairs = room.objects.filter(o => o.kind === 'chair'), rest = room.objects.filter(o => o.kind !== 'chair');
    return `<div class="chips" role="group" aria-label="Place"><span>${adding ? 'Tap the plan to place' : 'Place on the plan'}</span>${Object.entries(FURNITURE).map(([k, t]) => chip('what', k, t.name, adding && st.what === k)).join('')}</div>
      ${rest.map(o => `<button type="button" class="zone" data-object="${esc(o.id)}" aria-pressed="${st.sel.some(x => x.i === o.id)}"><i style="background:${COLORS.furniture}"></i><span>${esc(o.label)}${o.placed ? '' : ' <small>Scanned</small>'}</span><small>${esc(`${formatFtIn(o.width)} x ${formatFtIn(o.depth)}`)}</small></button>`).join('')}
      ${chairs.length ? `<div class="tools small"><button id="p-chairs">Select ${chairs.length === 1 ? 'the chair' : `all ${chairs.length} chairs`}</button></div>` : ''}<p>Table microphones and camera previews use this furniture too.</p>`;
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
    // Picking one item on the plan opens its card, once. focus() brings it into view.
    const one = st.tool === 'select' && st.sel.length === 1 ? st.sel[0] : null, lone = one && `${one.kind} ${one.i ?? ''}`, home = one && (/^far/.test(one.kind) ? 'display' : ws.layerOf(one.kind));
    if (one && lone !== st.last) { st.open.add(home); if (isCamera(one.kind) || isDisplay(one.kind)) st.items.add(one.kind); st.focus = one; }
    st.last = lone;
    const inside = one && st.open.has(home); // the panel for one item sits in its card, for several above the cards
    host = inside && st.items.has(one.kind) ? one.kind : null;
    const texts = Object.fromEntries(Object.keys(all).map(k => [k, calcText(all[k])])), cams = Object.keys(all).filter(isCamera), screens = Object.keys(all).filter(isDisplay), group = k => (k === 'camera' ? cams : k === 'display' ? screens : [k]);
    const on = k => ws.on(k) && (k !== 'tiles' || !!room.ceiling);
    const line = k => (k === 'area' ? (room.zones.length ? many(room.zones.length, 'area') : 'None drawn') : k === 'people' ? (room.people.length ? room.people.map(p => p.name).join(', ') : 'None placed') : k === 'furniture' ? (room.objects.length ? many(room.objects.length, 'piece') : 'None') : k === 'tiles' ? (room.ceiling ? TILES[room.ceiling.tile] : 'No grid') : k === 'camera' && cams.length > 1 ? many(cams.length, 'camera') : k === 'display' && screens.length > 1 ? many(screens.length, 'display') : texts[k].error ? 'Needs input' : `${texts[k].headline}${all[k].result.placed ? ', placed by hand' : ''}`);
    const card = k => (k === 'area' ? areaCard(room) : k === 'people' ? peopleCard(room) : k === 'furniture' ? furnitureCard(room) : k === 'tiles' ? tileCard(room, open) : k === 'camera' ? cameraCard(room, all, texts, open) : k === 'display' ? displayCard(all, texts, open) : itemCard(k, all[k], texts[k], open));
    box.innerHTML = `${inside ? '' : selected()}<div class="layers"><div class="tools small"><button id="p-show">Show all</button><button id="p-hide">Hide all</button><button id="p-expand">Expand all</button><button id="p-collapse">Collapse all</button>${st.clip && !st.sel.length ? '<button data-paste>Paste</button>' : ''}</div>
      ${LAYERS.map(k => { const notes = group(k).reduce((n, x) => n + (texts[x]?.warnings?.length ?? 0), 0), name = NAMES[k].toLowerCase(), adding = st.tool === k; return `<div class="layer"><div class="head"><button type="button" class="eye" data-layer="${k}" aria-pressed="${on(k)}" aria-label="Show ${name} on the plan">${EYE}</button>
        <button type="button" class="open" data-open="${k}" aria-expanded="${st.open.has(k)}"><i style="background:${COLORS[k]}"></i><span><b>${NAMES[k]}</b><small>${esc(line(k))}${notes ? ` <em>${many(notes, 'warning')}</em>` : ''}</small></span></button>${ADD[k] ? `<button type="button" class="plus" data-add="${k}" aria-pressed="${adding}" aria-label="${adding ? 'Done adding' : ADD[k]}">${adding ? 'Done' : '+'}</button>` : ''}</div>
        ${st.open.has(k) ? `<div class="calc">${inside && !host && home === k ? selected() : ''}${card(k)}</div>` : ''}</div>`; }).join('')}</div>
      <div class="tools small">${print('plan', 'Print this plan in the report, with what is showing')}</div>`;
    const click = (id, fn) => { if ($(id)) $(id).onclick = fn; }, each = (attr, fn) => box.querySelectorAll(`[data-${attr}]`).forEach(b => { b.onclick = () => fn(b.getAttribute(`data-${attr}`), b); });
    const need = k => k === 'tiles' && !room.ceiling;
    const flip = k => { if (need(k)) { st.open.add(k); draw(); } else ws.setShown(ws.on(k) ? ws.shown().filter(x => x !== k) : [...ws.shown(), k]); };
    const start = tool => ws.setTool(st.tool === tool ? 'select' : tool);
    each('layer', k => { // the reach lines and the farthest viewer belong to the displays
      if (LAYERS.includes(k)) return flip(k);
      const on = ws.on('display') && ws.on(k), rest = ws.shown().filter(x => x !== k); ws.setShown(on ? rest : [...new Set([...rest, 'display', k])]);
    });
    each('eye', list => ws.eye(list.split(' '), isCamera(list.split(' ')[0]) ? 'camera' : 'display'));
    each('fov', k => { if (!shows(k)) { if (isHidden(survey(), `fov:${k}`)) ws.flip(`fov:${k}`); ws.eye([k], 'camera'); } else ws.flip(`fov:${k}`); });
    const noHeat = () => ws.shown().filter(x => !/^heat:/.test(x));
    // The switch above goes for every display. One that was off is on again with it.
    const covers = (keys, on) => { let next = setHidden(survey(), keys, !on); if (on) { next = setHidden(next, ['cover'], false); next = setShown(next, [...new Set([...noHeat(), 'display'])]); } ws.quiet(next); };
    each('cover', (_, b) => { const on = b.getAttribute('aria-pressed') !== 'true'; if (on) covers(['cover', ...screens.map(k => `cover:${k}`)], true); else covers(['cover'], false); });
    each('cone', k => { if (coned(k)) return covers([`cover:${k}`], false); const master = isHidden(survey(), 'cover'); let next = master ? setHidden(survey(), screens.map(x => `cover:${x}`), true) : survey(); if (!ws.on('display')) next = setHidden(next, screens, true); next = setHidden(next, ['cover', k, `cover:${k}`], false); ws.quiet(setShown(next, [...new Set([...noHeat(), 'display'])])); });
    each('heat', x => { const on = ws.shown().includes(`heat:${x}`) && ws.on('display'); ws.setShown(on ? noHeat() : [...new Set([...noHeat(), 'display', `heat:${x}`])]); });
    each('zbuf', x => { const z = ws.zoneOf(st.sel[0].i); change(setZone(survey(), room, z.id, { buffer: x === '' ? null : x === 'own' ? z.buffer || BUFFER.size : 0 })); });
    if ($('p-zbuf')) { $('p-zbuf').oninput = e => { $('p-zbuf-text').textContent = formatFtIn(e.target.value * 0.0254); }; $('p-zbuf').onchange = e => change(setZone(survey(), room, st.sel[0].i, { buffer: e.target.value * 0.0254 })); }
    if ($('p-gap')) { $('p-gap').oninput = e => { $('p-gap-text').textContent = +e.target.value ? formatFtIn(e.target.value * 0.0254) : 'none'; }; $('p-gap').onchange = e => ws.setGap(e.target.value * 0.0254); }
    each('group', list => ws.group(list.split(' '))); each('ungroup', ws.ungroup); each('pick', id => { const g = survey().calcs.groups.find(x => x.id === id); ws.select(g.kinds.filter(shows).map(kind => ({ kind, i: undefined }))); });
    click('p-group', () => ws.group()); click('p-ungroup', () => ws.ungroup(groupOf(survey(), ws.picks()[0]).id)); click('p-out', () => { const list = ws.picks(); for (const l of ['display', 'camera']) { const mine = list.filter(l === 'camera' ? isCamera : isDisplay); if (mine.length) ws.eye(mine, l); } });
    each('paste', () => ws.paste()); click('p-copy', ws.copy);
    each('who', k => { const same = st.tool === 'people' && st.who === k; st.who = k; ws.setTool(same ? 'select' : 'people'); });
    each('what', k => { const same = st.tool === 'furniture' && st.what === k; st.what = k; ws.setTool(same ? 'select' : 'furniture'); });
    const pickOne = (kind, layer) => id => { if (!ws.on(layer)) ws.setShown([...ws.shown(), layer]); ws.select([{ kind, i: id }]); };
    each('person', pickOne('person', 'people')); each('object', pickOne('object', 'furniture'));
    click('p-chairs', () => { if (!ws.on('furniture')) ws.setShown([...ws.shown(), 'furniture']); ws.select(room.objects.filter(o => o.kind === 'chair').map(o => ({ kind: 'object', i: o.id }))); });
    box.querySelectorAll('[data-look-of]').forEach(b => { b.onchange = () => ws.look(b.dataset.lookOf, b.value || null); });
    each('who-is', type => change(setPerson(survey(), room, st.sel[0].i, { type, standing: null }))); each('posture', x => { const p = ws.personOf(st.sel[0].i), up = !!x; change(setPerson(survey(), room, p.id, { standing: up === (p.type === 'presenter') ? null : up })); });
    click('p-size', () => editObject(ws.objectOf(st.sel[0].i))); click('p-back', () => change(restoreFurniture(survey(), st.sel[0].i))); click('p-quarter', () => { const { id, axis: [u, v] } = ws.objectOf(st.sel[0].i); change(moveFurniture(survey(), room, id, { axis: [-v, u] })); });
    click('p-row', () => ws.row(ws.picks())); click('p-rowall', () => ws.row());
    box.querySelectorAll('[data-view-key]').forEach(b => { const i = CALC_INPUTS.view.find(x => x.key === b.dataset.viewKey); b.onchange = () => { const x = i.options[+b.value][0]; change(setCalc(survey(), 'view', { [i.key]: x === i.default ? null : x })); }; });
    if ($('p-buffer')) $('p-buffer').onchange = e => change(setBuffer(survey(), { on: e.target.checked }));
    if ($('p-near')) { $('p-near').oninput = e => { $('p-near-text').textContent = formatFtIn(e.target.value * 0.0254); }; $('p-near').onchange = e => change(setBuffer(survey(), { size: e.target.value * 0.0254 })); }
    // Opening a kind also shows it: its numbers mean little without the drawing.
    each('open', k => {
      if (st.open.delete(k)) return draw();
      st.open.add(k); if (group(k).length === 1) st.items.add(group(k)[0]); // the only one needs no extra tap
      if (!on(k) && !need(k)) flip(k); else draw();
    });
    each('item', k => { if (!st.items.delete(k)) st.items.add(k); draw(); });
    click('p-expand', () => { LAYERS.forEach(k => st.open.add(k)); [...cams, ...screens].forEach(k => st.items.add(k)); draw(); }); click('p-collapse', () => { st.open.clear(); st.items.clear(); draw(); });
    click('p-show', () => ws.setShown([...new Set([...ws.shown(), ...LAYERS.filter(k => k !== 'tiles')])])); click('p-hide', () => ws.setShown([]));
    box.querySelectorAll('[data-print]').forEach(b => { b.onchange = () => change(setInReport(survey(), b.dataset.print, b.checked)); });
    click('p-remove', ws.remove); click('p-tile', ws.centerInTiles);
    each('arrange', ws.arrange);
    each('add', k => { if (k === 'display') return ws.addMore(k); if (['area', 'people', 'furniture'].includes(k)) st.open.add(k); start(k); }); each('more-of', ws.addMore);
    click('p-combine', ws.combine); click('p-separate', ws.separate);
    each('all', kind => { const all = ws.spots(kind).map((_, i) => ({ kind, i })); if (!ws.on(kind)) flip(kind); ws.select(all); });
    each('draw', type => { if (st.tool === 'area' && st.type === type) return ws.setTool('select'); st.type = type; st.open.add('area'); ws.setTool('area'); });
    each('shape', shape => { st.shape = shape; ws.refresh(); });
    each('drop', ws.drop);
    click('p-far', () => change(setPlaced(survey(), room, st.sel[0].kind, null)));
    each('retype', type => { st.type = type; change(setZone(survey(), room, st.sel[0].i, { type })); });
    click('p-edit', () => editZone(ws.zoneOf(st.sel[0].i), room));
    each('zone', id => ws.select([{ kind: 'zone', i: id }]));
    each('tile', tile => { const next = setCeiling(survey(), room, { tile }); change(room.ceiling ? next : ws.show(next, 'tiles')); }); click('p-nogrid', () => change(setCeiling(survey(), room, null), 'Grid removed. Undo brings it back.')); click('p-turn', () => change(setCeiling(survey(), room, { turned: !room.ceiling.turned })));
    click('p-grid', () => start('tiles')); click('p-center', () => change(setCeiling(survey(), room, { edge: null }))); click('p-edge', () => editEdges(room));
    each('inputs', kind => form.inputs(kind));
    each('auto', kind => change(setPlaced(survey(), room, kind, null), 'Back to the automatic layout. Undo brings your placement back.'));
    box.querySelectorAll('.item').forEach(el => { if (el.querySelector('.inner')) wire(el, el.dataset.k, all, room); });
  }
  /** Connects the controls inside one display's or camera's section. */
  function wire(el, kind, all, room) {
    const c = all[kind]; let live = null; // redraws the preview while a slider moves
    const part = name => el.querySelector(`[data-c="${name}"]`), each = (attr, fn) => el.querySelectorAll(`[data-${attr}]`).forEach(b => { b.onclick = () => fn(b.getAttribute(`data-${attr}`)); });
    const set = changes => change(setCalc(survey(), kind, changes)), { values: v, result: r } = c;
    each('content', x => set({ content: x === 'A' ? null : x })); each('aim', x => set({ aim: x || null }));
    each('mount', m => ws.setMount(kind, m)); each('face', () => set({ facing: null })); each('turn', () => set({ facing: ((v.facing ?? 0) + 90) % 360 }));
    if (part('bottom')) { part('bottom').oninput = e => { part('bottom-text').textContent = formatFtIn(e.target.value * 0.0254); }; part('bottom').onchange = e => set({ imageBottom: e.target.value * 0.0254 }); }
    if (part('size')) {
      const panel = v.tech === 'panel', inch = e => (panel ? COMMON_DIAGONALS_IN[e.target.value] : +e.target.value), key = panel ? 'panelIn' : 'diagonalIn';
      part('size').oninput = e => { part('size-text').textContent = `${inch(e)}" diagonal`; }; part('size').onchange = e => set({ [key]: inch(e) });
      each('fit', () => set({ [key]: null }));
    }
    if (part('shot')) {
      const own = baseOf(kind) !== 'camera', canvas = part('shot'); let scene = null;
      const build = () => { if (scene) return; scene = previewScene(room, all, kind, { spot: subjectOf(room, kind, st.spot), look: st.look, seen: k => ws.on('display') && !isHidden(survey(), k) }); const { down } = scene;
        part('angle').textContent = `The lens is ${Math.abs(down) < 1.5 ? 'level with their eyes' : `${formatFtIn(Math.abs(v.height - scene.eyes))} ${down > 0 ? 'above' : 'below'} eye level and looks ${down > 0 ? 'down' : 'up'} at them by ${Math.round(Math.abs(down))} degrees`}${own ? '' : room.people.length ? ' for the farthest person' : ' at the farthest seat in view'}.`; };
      const frame = (z, draft) => { build(); drawShot(canvas, scene, own ? { draft, range: r.range, zoom: z, whole: c.from.hfov === 'survey' && z === r.zoom, shot: r.shots[0].shot } : { draft, hfov: z }); };
      const go = z => set({ hfov: z == null ? null : +zoomAngle(r.range, Math.max(1, Math.min(r.range.most, z))).toFixed(3) });
      live = z => frame(z, true); lastShot(canvas, kind); setTimeout(() => { if (canvas.isConnected) frame(own ? r.zoom : r.hfov); }, 40); // a drag on the plan redraws the cards many times a second
      each('spot', k => { st.spot = k; draw(); }); each('look', k => { st.look = k; draw(); });
      if (own) each('shot', k => { if (k === 'fit') return go(null); build(); const { at, headTop } = scene.person, f = shotFrame(k, headTop); go(zoomFor(r.range, f.width, Math.hypot(at[0] - scene.eye[0], at[1] - scene.eye[2], (f.top + f.bottom) / 2 - v.height))); });
      if (part('zoom')) {
        part('zoom').oninput = e => { const z = zoomAt(r.range, +e.target.value); part('zoom-text').textContent = zoomWords(r.range, z); live(z); };
        part('zoom').onchange = e => go(zoomAt(r.range, +e.target.value));
      }
    }
    if (part('fov')) {
      part('fov').oninput = e => { part('fov-text').textContent = `${e.target.value} degrees`; live?.(+e.target.value); };
      part('fov').onchange = e => set({ hfov: +e.target.value === 80 ? null : +e.target.value });
    }
    if (part('high')) { // the camera above a display has no height of its own to set: the display's sets it
      const [to, key] = r.link === 'above' ? [r.holds, 'imageBottom'] : [kind, 'height'];
      part('high').oninput = e => { part('high-text').textContent = formatFtIn(e.target.value * 0.0254); };
      part('high').onchange = e => change(setCalc(survey(), to, { [key]: e.target.value * 0.0254 }));
    }
  }

  function editZone(z, room) {
    const dims = zoneDims(z), labels = z.shape === 'circle' ? ['Diameter'] : z.shape === 'square' ? ['Side'] : ['Width across the plan', 'Depth down the plan'];
    dialog(`<h2>${esc(ZONE_TYPES[z.type].name)} area</h2><label class="field">Name, if it needs one<input id="z-name" value="${esc(z.name)}"></label>
      ${dims ? labels.map((t, i) => lengthBoxes(`z-${i}`, t, dims[i])).join('') : `<p>${z.shape === 'group' ? 'Combined areas keep their size. Separate them to change it.' : 'A free-drawn area keeps its shape. Draw it again to change its size.'}</p>`}${actions()}`, () => {
      let to = dims && labels.map((t, i) => { const m = readOr(`z-${i}`, `the ${t.split(' ')[0].toLowerCase()}`); return Math.abs(m - dims[i]) < 0.0017 ? dims[i] : m; });
      if (to && z.shape === 'square') to = [to[0], to[0]];
      change(setZone(survey(), room, z.id, { name: $('z-name').value.trim(), ...(to?.some((m, i) => m !== dims[i]) ? resizeZone(z, to) : {}) }));
    });
  }
  function editObject(o) {
    dialog(`<h2>${esc(o.label)}</h2><label class="field">Name<input id="o-name" value="${esc(o.label)}"></label>${['Width', 'Depth', 'Height'].map((t, i) => lengthBoxes(`o-${i}`, t, [o.width, o.depth, o.height][i])).join('')}${actions()}`, () => {
      const size = ['width', 'depth', 'height'].map((t, i) => readOr(`o-${i}`, `the ${t}`));
      if (size.some(m => !(m > 0.02))) throw new Error('Enter a size above zero.');
      change(setFurniture(survey(), o.id, { label: $('o-name').value.trim(), size }));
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
  /** After something is picked: scrolls just enough to show its card, clear of the plan when that stays on top. */
  function focus() {
    const x = st.focus; st.focus = null;
    if (!x) return;
    const el = $('calcs').querySelector(`.item[data-k="${x.kind}"]`) ?? $('calcs').querySelector('.picked');
    if (!el) return;
    const pick = $('calcs').querySelector('.picked'), plan = $('plan').getBoundingClientRect(), a = (pick ?? el).getBoundingClientRect(), b = el.getBoundingClientRect(), over = window.innerWidth <= 900;
    // Under a plan that sticks to the top, there is less room and the page scrolls up behind it.
    const top = over ? Math.min(plan.bottom, 54 + plan.height) + 8 : 12, t = b.top, fits = t >= top - 1 && Math.min(b.bottom, t + 200) <= window.innerHeight;
    if (!fits) window.scrollBy({ top: t - top, behavior: 'smooth' });
  }
  return { draw, focus };
}
