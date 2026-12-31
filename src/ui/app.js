// Screen code only. All geometry and data rules live in ../model and ../drawing.
import { sampleSurvey } from '../sample/sample-room.js';
import { packSurvey, openSurvey } from '../files/bundle.js';
import { getDim, setDim, setInfo, addOpening, addObject, addMeasurement, removeItem, surveyFromSegments, findGap, fillGap, readSurvey } from '../model/survey.js';
import { valueOf, statusOf } from '../model/dimension.js';
import { formatFtIn, fromFtIn, toFtIn, parseNumber } from '../model/units.js';
import { setShown } from '../model/calcs.js';
import { listDimensions } from '../model/list.js';
import { drawingSet, dimText, STATUS } from '../drawing/drawings.js';
import { toSvg, toPdf } from '../drawing/render.js';
import { reportSet } from '../report/report.js';
import { siteItems } from './site-items.js';
import { workspace } from './workspace.js';
import { photoViews } from './photos.js';
import { photoStore } from './photo-store.js';
import { saveFile } from './save-file.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const KEY = 'av-survey-current', PAPER = 'av-survey-paper', SHOW = 'av-survey-show';
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); return true; } catch { return false; } } };

let show = store.get(SHOW) === 'report' ? 'report' : 'drawings';
let survey, drawn, past = [], paper = store.get(PAPER) === 'tabloid' ? 'tabloid' : 'letter', stored = true;

function start(saved) {
  try { survey = readSurvey(saved ?? JSON.parse(store.get(KEY))); } catch { survey = sampleSurvey(); }
  const ids = survey.photos.map(p => p.id);
  if (ids.length) photoStore.load(ids).then(draw);
  photoStore.tidy(ids);
  $('paper').value = paper;
  $('show').value = show;
  draw();
}

function change(next, message) {
  past.push(survey); if (past.length > 50) past.shift();
  survey = next;
  stored = store.set(KEY, JSON.stringify(survey));
  draw();
  if (message) say(message);
}

/** For what is showing, which Undo should not step through. */
function quiet(next) { survey = next; stored = store.set(KEY, JSON.stringify(survey)); draw(); }

const report = () => reportSet(survey, id => !!photoStore.bytes(id));

function draw() {
  drawn = drawingSet(survey, { paper });
  const { room } = drawn, sheets = show === 'report' ? report().sheets : drawn.sheets, rows = listDimensions(survey, room), own = rows.filter(r => !r.follows && !r.minor);
  const done = own.filter(r => r.dim.verified).length;
  $('name').textContent = survey.info.roomName || 'Untitled room';
  $('count').textContent = `${done} of ${own.length} dimensions verified`;
  $('bar').style.width = `${own.length ? done / own.length * 100 : 0}%`;
  $('sample').hidden = survey.source.kind !== 'sample';
  $('unsaved').hidden = stored;
  $('undo').disabled = !past.length;
  $('paper').hidden = show === 'report'; // the report is always Letter
  $('sheets').classList.toggle('tall', show === 'report');
  $('sheets').innerHTML = sheets.map(s => `<div class="sheet">${toSvg(s, photoStore.url)}</div>`).join('');

  const gap = room.closed ? null : findGap(survey.room);
  $('checks').innerHTML = room.warnings.length || gap ? `<h2>Check on site</h2><ul>${room.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>`
    + (gap ? `<button id="fillgap">Add the missing wall (about ${esc(formatFtIn(gap.length))})</button>` : '') : '';
  if (gap) $('fillgap').onclick = () => change(fillGap(survey), 'Wall added. Its length is a guess until you enter it.');

  let group = '', html = '';
  for (const r of rows) {
    if (r.group !== group) { group = r.group; html += `<h3>${esc(group)}</h3>`; }
    const st = r.follows ? 'follows' : statusOf(r.dim);
    html += `<button class="row" data-ref="${esc(r.ref)}"><span>${esc(r.name)}</span><b>${esc(dimText(r.follows ? survey.room.ceilingHeight : r.dim, r.value))}</b><i class="${st}">${{ verified: 'Verified', entered: 'Entered', scanned: 'Scan', missing: 'Missing', follows: 'Ceiling' }[st]}</i></button>`;
  }
  $('list').innerHTML = html;
  items.draw($('items'));
  plan.draw();
}

let timer;
function say(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(timer); timer = setTimeout(() => { $('toast').hidden = true; }, 5000); }

// ---- Feet, inches and fraction boxes ----
const FRACTIONS = ['0', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8'];
const lengthBoxes = (id, label, m) => {
  const v = m == null ? null : toFtIn(m), whole = v && Math.floor(v.inches), frac = v ? FRACTIONS[Math.round((v.inches - whole) * 8)] : '0';
  return `<fieldset class="len"><legend>${esc(label)}</legend>
    <label><input id="${id}-ft" inputmode="numeric" autocomplete="off" value="${v ? v.ft : ''}"> ft</label>
    <label><input id="${id}-in" inputmode="decimal" autocomplete="off" value="${v ? whole : ''}"> in</label>
    <select id="${id}-fr" aria-label="${esc(label)}, fraction of an inch">${FRACTIONS.map(f => `<option${f === frac ? ' selected' : ''}>${f}</option>`).join('')}</select></fieldset>`;
};
/** Meters, null when all empty, or NaN when it is not a number. */
function readLength(id) {
  const ft = $(`${id}-ft`).value, inch = $(`${id}-in`).value, fr = $(`${id}-fr`).value;
  if (!ft.trim() && !inch.trim() && fr === '0') return null;
  return fromFtIn(ft, inch) + parseNumber(fr) * 0.0254;
}
const readOr = (id, name, { zero = false, blank } = {}) => {
  const m = readLength(id);
  if (m == null && blank !== undefined) return blank;
  if (m == null || Number.isNaN(m) || m < 0 || (!zero && m === 0)) throw new Error(`Enter ${name} in feet and inches.`);
  if (m > 300) throw new Error(`${name[0].toUpperCase() + name.slice(1)} is over 900 feet. Check the feet box.`);
  return m;
};

function dialog(html, onSave) {
  const d = $('dialog');
  d.className = '';
  d.innerHTML = `<form method="dialog">${html}<p class="error" id="error" role="alert"></p></form>`;
  const form = d.firstElementChild;
  form.onsubmit = e => {
    e.preventDefault();
    try { onSave(); d.close(); } catch (x) { $('error').textContent = x.message; }
  };
  form.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => d.close(); });
  if (!d.open) d.showModal();
  return form;
}
const actions = (save = 'Save') => `<div class="actions"><button type="button" data-close>Cancel</button><button class="main">${save}</button></div>`;
const measured = (on = true) => `<label class="tick"><input type="checkbox" id="f-verified"${on ? ' checked' : ''}> I measured this on site (verified)</label>`;

function editDimension(ref) {
  const row = listDimensions(survey, drawn.room).find(r => r.ref === ref);
  if (!row) return;
  const d = getDim(survey, ref), shown = row.follows ? row.value : valueOf(d) ?? row.value;
  dialog(`<h2>${esc(row.group === 'Room' ? '' : `${row.group}, `)}${esc(row.group === 'Room' ? row.name : row.name.replace(/^./, c => (/^[A-Z][a-z]/.test(row.name) ? c.toLowerCase() : c)))}</h2>
    <p>${d.scanned == null ? 'No scanned value.' : `Scanned: ${esc(formatFtIn(d.scanned))}.`} ${row.follows ? 'Follows the ceiling height now.' : `${STATUS[statusOf(d)]}.`}</p>
    ${lengthBoxes('f', 'Use this value', shown)}${measured()}
    ${d.scanned != null && (d.override != null || d.verified) ? '<button type="button" id="f-reset">Go back to the scanned value</button>' : ''}
    ${row.item ? `<button type="button" id="f-remove" class="danger">Remove ${esc(row.item.name)}</button>` : ''}${actions()}`, () => {
    const m = readOr('f', 'a length', { zero: /\/(offset|sill)$/.test(ref) }), verified = $('f-verified').checked;
    // Ticking the box without changing the number confirms the scan as it stands.
    const same = !row.follows && d.override == null && d.scanned != null && Math.abs(m - toMeters(shown)) < 1e-6;
    change(setDim(survey, ref, same ? { verified } : { override: m, verified }));
  });
  if ($('f-reset')) $('f-reset').onclick = () => { $('dialog').close(); change(setDim(survey, ref, { override: null, verified: false })); };
  if ($('f-remove')) $('f-remove').onclick = () => { $('dialog').close(); change(removeItem(survey, row.item.group, row.item.id), `${row.item.name} removed. Undo brings it back.`); };
  $('f-ft').select();
}
const toMeters = m => { const v = toFtIn(m); return fromFtIn(v.ft, v.inches); }; // as the boxes show it

function editInfo() {
  const i = survey.info, box = (k, label, type = 'text') => `<label class="field">${label}<input id="i-${k}" type="${type}" value="${esc(i[k])}"></label>`;
  dialog(`<h2>Room details</h2>${box('roomName', 'Room name')}${box('client', 'Client')}${box('site', 'Site or building')}${box('floor', 'Floor')}${box('surveyedBy', 'Surveyed by')}${box('surveyDate', 'Survey date', 'date')}
    <label class="field">Notes<textarea id="i-notes" rows="3">${esc(i.notes)}</textarea></label>${actions()}`,
  () => change(setInfo(survey, Object.fromEntries(['roomName', 'client', 'site', 'floor', 'surveyedBy', 'surveyDate', 'notes'].map(k => [k, $(`i-${k}`).value.trim()])))));
}

const TURNS = [[90, 'Right 90°'], [-90, 'Left 90°'], [45, 'Right 45°'], [-45, 'Left 45°'], [0, 'Straight on']];
function newRoom() {
  let n = 0;
  const wall = () => { n++; return `<div class="seg">${lengthBoxes(`s${n}`, `Wall ${n} length`)}<label>then turn <select id="s${n}-turn">${TURNS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label></div>`; };
  const form = dialog(`<h2>New room from measurements</h2><p>Stand inside facing the first wall, then go around to your right. For a plain rectangle, fill in four walls. You can stop early for a partial room.</p>
    <label class="field">Room name<input id="n-name"></label>${lengthBoxes('n-h', 'Ceiling height')}<div id="segs">${wall()}${wall()}${wall()}${wall()}</div>
    <button type="button" id="n-more">Add another wall</button>${measured()}${actions('Create room')}`, () => {
    const segments = [], height = readOr('n-h', 'the ceiling height');
    for (let i = 1; i <= n; i++) {
      const length = readOr(`s${i}`, `wall ${i}`, { blank: null });
      if (length == null) { if (Array.from({ length: n - i }, (_, k) => readLength(`s${i + k + 1}`)).some(x => x != null)) throw new Error(`Wall ${i} is empty but a later wall is filled in.`); break; }
      segments.push({ length, turn: +$(`s${i}-turn`).value });
    }
    if (!segments.length) throw new Error('Enter at least one wall length.');
    change(surveyFromSegments(segments, height, { verified: $('f-verified').checked, info: { roomName: $('n-name').value.trim() || 'New room' } }), 'Room created. Undo brings the last one back.');
  });
  form.querySelector('#n-more').onclick = () => $('segs').insertAdjacentHTML('beforeend', wall());
}

const ITEMS = {
  door: ['Door', [['offset', 'From left corner to door'], ['width', 'Width'], ['height', 'Height']]],
  window: ['Window', [['offset', 'From left corner to window'], ['width', 'Width'], ['height', 'Height'], ['sill', 'Sill height']]],
  opening: ['Opening', [['offset', 'From left corner to opening'], ['width', 'Width'], ['height', 'Height'], ['sill', 'Sill height']]],
  column: ['Column', [['offset', 'From left corner to column'], ['away', 'Gap between wall and column'], ['width', 'Width along the wall'], ['depth', 'Depth into the room'], ['height', 'Height']]],
  object: ['Furniture or equipment', [['offset', 'From left corner to item'], ['away', 'Gap between wall and item'], ['width', 'Width along the wall'], ['depth', 'Depth into the room'], ['height', 'Height']]],
  measurement: ['Other measurement', [['value', 'Measurement']]],
};
function addItem(kind = 'door') {
  const [name, fields] = ITEMS[kind], needsWall = kind !== 'measurement', named = kind === 'object' || kind === 'measurement';
  const form = dialog(`<h2>Add to the room</h2>
    <label class="field">What<select id="a-kind">${Object.entries(ITEMS).map(([k, [t]]) => `<option value="${k}"${k === kind ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
    ${needsWall ? `<label class="field">Wall<select id="a-wall">${survey.room.walls.map(w => `<option value="${esc(w.id)}">Wall ${esc(w.label)}</option>`).join('')}</select></label><p>Left is your left when you face the wall from inside.</p>` : ''}
    ${named ? '<label class="field">Name<input id="a-name"></label>' : ''}
    ${fields.map(([k, t]) => lengthBoxes(`a-${k}`, t)).join('')}${measured()}${actions(`Add ${name.toLowerCase()}`)}`, () => {
    const v = {}, verified = $('f-verified').checked;
    for (const [k, t] of fields) v[k] = readOr(`a-${k}`, t.toLowerCase(), ['offset', 'sill', 'away'].includes(k) ? { zero: true, blank: k === 'offset' ? undefined : 0 } : {});
    const label = named ? $('a-name').value.trim() || name : name;
    if (kind === 'measurement') return change(addMeasurement(survey, label, v.value, verified));
    const wall = $('a-wall').value;
    if (kind === 'column' || kind === 'object') return change(addObject(survey, wall, kind, label, { along: v.offset, ...v, verified }));
    return change(addOpening(survey, wall, kind, { ...v, verified }));
  });
  form.querySelector('#a-kind').onchange = e => addItem(e.target.value);
}

const photos = photoViews({ $, esc, dialog, actions, change, survey: () => survey, say });
const items = siteItems({ $, esc, photos, dialog, lengthBoxes, readOr, actions, measured, change, survey: () => survey, room: () => drawn.room });

const plan = workspace({ $, esc, dialog, lengthBoxes, readOr, actions, change, quiet, say, survey: () => survey, room: () => drawn.room, store });

const items_ = n => `${n} ${n === 1 ? 'item' : 'items'} of furniture or equipment`;
async function openFiles(files) {
  if (!files.length) return;
  try {
    const got = await openSurvey(await Promise.all(files.map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))), survey);
    const kept = !got.photos.size || await photoStore.put([...got.photos]);
    await photoStore.load(got.survey.photos.map(p => p.id));
    const lost = got.survey.photos.filter(p => !photoStore.bytes(p.id)).length;
    change(got.survey, `${got.onlyItems ? `${items_(got.added)} added from the 3D file. Undo takes ${got.added === 1 ? 'it' : 'them'} out.` : `Opened ${got.name}${got.added ? ` with ${items_(got.added)}` : ''}. Undo brings the last room back.`}${got.photos.size && got.survey.source.kind === 'import' ? ` Photos in the scan are under Site items.` : ''}${lost ? ` ${lost} photo${lost === 1 ? ' was' : 's were'} not in the file.` : ''}${kept ? '' : ' This device is not keeping its photos, so hold on to the file.'}`);
  } catch (e) {
    if (!e.outline) return say(e.message);
    dialog(`<h2>The app cannot read this layout yet</h2><p>Send this outline to Claude so a reader can be written. It lists field names and types only, not your measurements.</p>
      <textarea id="outline" rows="10" readonly>${esc(e.outline)}</textarea><div class="actions"><button type="button" id="o-copy">Copy outline</button><button class="main" data-close type="button">Close</button></div>`, () => {});
    $('o-copy').onclick = async () => { try { await navigator.clipboard.writeText(e.outline); $('o-copy').textContent = 'Copied'; } catch { $('outline').select(); } };
  }
}

const fileName = (ext, what = 'survey') => `${(survey.info.roomName || 'room').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() || 'room'}-${what}.${ext}`;
async function save(ext, make, what, note = '') {
  try { if (await saveFile(fileName(ext, what), make())) say(`${what === 'report' ? 'Report' : ext === 'pdf' ? 'PDF' : 'Survey file'} handed over for saving.${note}`); } catch (e) { say(e.message); }
}

// New inches replace the old fraction too, so 3 typed over 11 1/2 means 3, not 3 1/2.
$('dialog').addEventListener('input', e => { if (/-in$/.test(e.target.id)) $(e.target.id.replace(/-in$/, '-fr')).value = '0'; });
document.addEventListener('click', e => { const r = e.target.closest('[data-ref]'); if (!r) return; const ref = r.getAttribute('data-ref'); if (ref.startsWith('pins/')) items.edit(ref.slice(5)); else if (ref.startsWith('photos/')) photos.edit(ref.slice(7)); else editDimension(ref); });
function savePdf(sheets, title, what) {
  if (!window.jspdf) return say('The PDF part of the app has not loaded. Check your connection and reload once.');
  save('pdf', () => toPdf(sheets(), window.jspdf.jsPDF, `${survey.info.roomName} ${title}`, photoStore.bytes).output('blob'), what);
}
$('pdf').onclick = () => savePdf(() => drawn.sheets, 'survey');
$('report').onclick = () => savePdf(() => report().sheets, 'survey report', 'report');
$('json').onclick = () => {
  const { ext, type, parts } = packSurvey(survey, photoStore.bytes), lost = survey.photos.filter(p => !photoStore.bytes(p.id)).length;
  save(ext, () => new Blob(parts, { type }), undefined, lost ? ` ${lost} photo${lost === 1 ? ' is' : 's are'} not in it, because the picture is not on this device.` : '');
};
$('open').onclick = () => $('file').click();
$('file').onchange = e => { openFiles([...e.target.files]); e.target.value = ''; };
$('new').onclick = newRoom;
$('add').onclick = () => addItem();
$('info').onclick = editInfo;
$('loadsample').onclick = () => change(sampleSurvey(), 'Sample room loaded. Undo brings the last one back.');
$('undo').onclick = () => { const shown = survey.calcs?.shown; survey = past.pop(); if (shown) survey = setShown(survey, shown); stored = store.set(KEY, JSON.stringify(survey)); draw(); };
$('paper').onchange = e => { paper = e.target.value; store.set(PAPER, paper); draw(); };
$('show').onchange = e => { show = e.target.value; store.set(SHOW, show); draw(); };
$('zoom').onclick = () => { const on = $('sheets').classList.toggle('big'); $('zoom').textContent = on ? 'Fit width' : 'Zoom in'; };
for (const b of document.querySelectorAll('button[data-view]')) b.onclick = () => {
  document.body.dataset.view = b.dataset.view;
  plan.draw();
  document.querySelectorAll('button[data-view]').forEach(x => x.setAttribute('aria-pressed', x.dataset.view === b.dataset.view || (x.dataset.view === 'dims' && b.dataset.view === 'draw' && !x.closest('nav'))));
};

const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ survey }));
if (hot?.ready) hot.ready(d => start(d?.survey)); else start(hot?.data?.survey);

// Offline copy. Only on a normal website; Claude's preview frame does not allow it.
if ('serviceWorker' in navigator && window.top === window && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => {});
