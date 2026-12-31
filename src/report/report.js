// Builds the survey report (summary, key plan, site items, room dimensions) as
// a list of Letter portrait sheets. No interface code.
import { Sheet, INK, GREY, LIGHT, RED, WHITE, textWidth, plain, fit } from '../drawing/sheet.js';
import { dimText } from '../drawing/drawings.js';
import { formatFtIn, formatArea } from '../model/units.js';
import { statusOf } from '../model/dimension.js';
import { resolveRoom } from '../model/resolve.js';
import { listDimensions } from '../model/list.js';
import { LAYERS } from '../model/calc-inputs.js';
import { CAMERAS, siblings } from '../model/kinds.js';
import { PIN_KINDS } from '../model/pin-kinds.js';
import { numberPhotos } from '../model/photos.js';
import { runCalc, runAll } from '../calculators/survey-calcs.js';
import { calcText, INTENT } from '../calculators/calc-text.js';
import { drawCoverage, drawPlan, planKey } from '../drawing/coverage.js';
import { resolvePins, pinLocation, kindStatus } from '../model/pins.js';

const SIZE = { w: 612, h: 792 }, M = 44, W = SIZE.w - 2 * M, TOP = M + 10, BOTTOM = SIZE.h - M - 22, SOFT = '#5b6065';

/** hasPhoto(id) says whether a photo's picture is on this device. */
export function reportSet(survey, hasPhoto = () => false) {
  const room = resolveRoom(survey), pins = resolvePins(survey, room), photos = numberPhotos(survey, room), f = flow();
  summary(f, survey, room, pins, photos.filter(p => !hasPhoto(p.id)).length);
  if (room.walls.length) keyPlan(f, room, pins);
  itemTables(f, survey, pins, photos);
  calcPages(f, survey, room);
  photoPages(f, photos, hasPhoto);
  roomTables(f, survey, room);
  f.sheets.forEach((s, i) => footer(s, survey, i + 1, f.sheets.length));
  return { sheets: f.sheets, room, pins };
}

// ---- Page flow: content is placed downwards and moves to a new page when it does not fit ----
function flow() {
  const f = { sheets: [], y: 0, s: null };
  f.page = () => { f.s = new Sheet(SIZE, `Survey report, page ${f.sheets.length + 1}`); f.sheets.push(f.s); f.y = TOP; };
  f.need = h => { if (f.y + h > BOTTOM) f.page(); };
  f.page();
  return f;
}
const left = o => ({ anchor: 'start', size: 9, ...o });

function heading(f, title, keep = 40) {
  if (f.y > TOP) f.y += 16;
  f.need(24 + keep);
  f.s.text(M, f.y + 7, title, left({ size: 13, bold: true }));
  f.s.line(M, f.y + 18, M + W, f.y + 18, { w: 1 });
  f.y += 26;
}
function paragraph(f, str, o = {}) {
  const x = M + (o.indent ?? 0), size = o.size ?? 9;
  wrap(str, size, W - (o.indent ?? 0), o.bold).forEach((l, i) => {
    f.need(size + 4);
    if (o.bullet && !i) f.s.circle(M + 4, f.y + 6, 1.6, { fill: o.color ?? INK, stroke: null });
    f.s.text(x, f.y + 6, l, left({ size, color: o.color ?? INK, bold: !!o.bold }));
    f.y += size + 3.5;
  });
  f.y += 3;
}
const bullets = (f, list, o) => list.forEach(t => paragraph(f, t, { ...o, indent: 13, bullet: true }));

/** cols: [{ title, w (share of the width), color? }]. rows: { cells, ref?, flag? } */
function table(f, cols, rows, title) {
  const total = cols.reduce((s, c) => s + c.w, 0), x = [];
  cols.reduce((at, c) => { x.push(at); return at + c.w / total * W; }, M);
  const wide = i => cols[i].w / total * W - 8, size = 8.5, step = 11.5;
  const head = more => {
    if (title) { f.s.text(M, f.y + 6, title + (more ? ' (continued)' : ''), left({ size: 10, bold: true })); f.y += 16; }
    cols.forEach((c, i) => f.s.text(x[i], f.y + 5, c.title, left({ size: 7.5, color: SOFT })));
    f.y += 12; f.s.line(M, f.y, M + W, f.y, { w: 0.6 }); f.y += 4;
  };
  const cells = r => r.cells.map((c, i) => wrap(c, size, wide(i), i === 0));
  const tall = r => Math.max(...cells(r).map(c => c.length)) * step + 5;
  f.need((title ? 16 : 0) + 16 + (rows.length ? Math.min(tall(rows[0]), 200) : 0));
  head();
  for (const r of rows) {
    const lines = cells(r), n = Math.max(...lines.map(c => c.length));
    if (f.y + Math.min(n * step + 5, BOTTOM - TOP - 40) > BOTTOM) { f.page(); head(true); }
    // One line of the row at a time, so a very long note can run onto the next page.
    for (let k = 0; k < n; k++) {
      if (f.y + step > BOTTOM) { f.page(); head(true); }
      lines.forEach((c, i) => { if (c[k]) f.s.text(x[i], f.y + 6, c[k], left({ size, bold: i === 0, color: r.flag && i === 0 ? RED : INK, ref: i === 0 && k === 0 ? r.ref : undefined })); });
      f.y += step;
    }
    f.y += 2; f.s.line(M, f.y, M + W, f.y, { stroke: LIGHT, w: 0.5 }); f.y += 3;
  }
  f.y += 8;
}

function footer(s, survey, n, total) {
  const y = SIZE.h - M - 8, { info, source } = survey;
  s.line(M, y - 10, M + W, y - 10, { stroke: GREY, w: 0.5 });
  s.text(M, y, fit([info.roomName, info.surveyDate].filter(Boolean).join(', '), 7.5, 190), left({ size: 7.5, color: SOFT }));
  s.text(SIZE.w / 2, y, '\u00b1 not verified on site', { size: 7.5, color: SOFT });
  s.text(M + W, y, `Page ${n} of ${total}`, { size: 7.5, color: SOFT, anchor: 'end' });
  if (source.kind === 'sample') s.text(SIZE.w / 2, 28, 'SAMPLE ROOM. Invented data, not a survey of a real place.', { size: 9, bold: true, color: RED });
}

// ---- Sections ----
function summary(f, survey, room, pins, lost) {
  const { info, source } = survey, s = f.s;
  s.text(M, f.y + 8, 'Site survey report', left({ size: 11, color: SOFT }));
  f.y += 22;
  for (const l of wrap(info.roomName || 'Untitled room', 22, W, true).slice(0, 3)) { s.text(M, f.y + 11, l, left({ size: 22, bold: true })); f.y += 26; }
  f.y += 4;

  const own = listDimensions(survey, room).filter(r => !r.follows && !r.minor), done = own.filter(r => r.dim.verified).length;
  const b = room.bounds, count = k => survey.room.openings.filter(o => o.kind === k).length;
  const many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const pairs = [
    ['Client', info.client || 'Not entered'], ['Site', [info.site, info.floor].filter(Boolean).join(', ') || 'Not entered'],
    ['Survey date', info.surveyDate || 'Not entered'], ['Surveyed by', info.surveyedBy || 'Not entered'],
    ['Overall size', b ? `\u00b1${formatFtIn(b.maxX - b.minX)} x ${formatFtIn(b.maxZ - b.minZ)}` : 'Not measured'], ['Floor area', room.closed ? `About ${formatArea(room.floorArea)}` : 'Not known, outline is open'],
    ['Ceiling height', dimText(survey.room.ceilingHeight)], ['Openings', [many(count('door'), 'door'), many(count('window'), 'window'), many(count('opening'), 'open doorway')].join(', ')],
    ['Room data from', source.label || source.kind], ['Dimensions verified', `${done} of ${own.length}`],
  ];
  for (let i = 0; i < pairs.length; i += 2) {
    s.line(M, f.y, M + W, f.y, { stroke: LIGHT, w: 0.6 });
    const cell = pairs.slice(i, i + 2).map(([, v]) => wrap(v, 10, W / 2 - 104));
    pairs.slice(i, i + 2).forEach(([k], j) => {
      const x = M + j * W / 2;
      s.text(x, f.y + 11, k, left({ size: 8.5, color: SOFT }));
      cell[j].forEach((l, n) => s.text(x + 94, f.y + 11 + n * 12, l, left({ size: 10, bold: true })));
    });
    f.y += Math.max(...cell.map(c => c.length)) * 12 + 10;
  }
  s.line(M, f.y, M + W, f.y, { stroke: LIGHT, w: 0.6 });

  const todo = pins.filter(p => p.followUp);
  heading(f, 'Follow up before design');
  if (todo.length) table(f, [{ title: 'Item', w: 8 }, { title: 'Type', w: 19 }, { title: 'Where', w: 31 }, { title: 'Details', w: 42 }],
    todo.map(p => ({ cells: [p.label, PIN_KINDS[p.kind].name, pinLocation(p, dimText), p.details || '-'], ref: `pins/${p.id}`, flag: true })));
  else paragraph(f, 'No items are marked for follow-up.');

  const open = Object.keys(PIN_KINDS).filter(k => kindStatus(survey, k) === 'unchecked').map(k => PIN_KINDS[k].name.toLowerCase());
  const checks = [...pins.map(p => p.problem).filter(Boolean), ...room.warnings];
  if (open.length) checks.unshift(`Not recorded in this survey: ${open.join(', ')}.`);
  const missing = own.filter(r => statusOf(r.dim) === 'missing').length;
  if (missing) checks.push(`${many(missing, 'dimension')} missing.`);
  if (lost) checks.push(`${many(lost, 'photo')} not included, because the picture ${lost === 1 ? 'file was' : 'files were'} not on the device that made this report.`);
  if (checks.length) { heading(f, 'Gaps and checks'); bullets(f, checks); }
  if (info.notes) { heading(f, 'Notes'); String(info.notes).split(/\n+/).forEach(n => paragraph(f, n)); }
}

function keyPlan(f, room, pins) {
  const b = room.bounds, pad = 26, wide = Math.max(b.maxX - b.minX, 0.5), deep = Math.max(b.maxZ - b.minZ, 0.5);
  const k = Math.min((W - 2 * pad) / wide, 380 / deep), h = deep * k + 2 * pad;
  heading(f, 'Where the items are', h + 30);
  const s = f.s, ox = M + W / 2 - (b.minX + b.maxX) / 2 * k, oy = f.y + pad - b.minZ * k, P = ([x, z]) => [ox + x * k, oy + z * k];
  for (const o of room.objects) {
    const [ax, az] = o.axis, c = P(o.center), w = o.width * k / 2, d = o.depth * k / 2;
    s.poly([[-w, -d], [w, -d], [w, d], [-w, d]].map(([p, q]) => [c[0] + p * ax - q * az, c[1] + p * az + q * ax]), { stroke: LIGHT, w: 0.8, fill: o.kind === 'column' ? LIGHT : null });
  }
  const T = 5; // wall drawn at one weight, outside its inside face
  for (const w of room.walls) {
    const a = P(w.a), e = P(w.b), at = (x, t) => [a[0] + w.u[0] * x * k + w.out[0] * t, a[1] + w.u[1] * x * k + w.out[1] * t];
    s.poly([a, e, at(w.length, T), at(0, T)], { fill: '#3a3e42', stroke: '#3a3e42', w: 0.5 });
    for (const o of w.openings) {
      s.poly([at(o.x0, 0), at(o.x1, 0), at(o.x1, T), at(o.x0, T)], { fill: WHITE, stroke: INK, w: 0.5 });
      if (o.kind === 'window') s.line(...at(o.x0, T / 2), ...at(o.x1, T / 2), { w: 0.5 });
      const t = at((o.x0 + o.x1) / 2, T + 9); s.text(t[0], t[1], o.label, { size: 7, color: SOFT });
    }
    const t = at(w.length / 2, T + 9), clash = w.openings.some(o => Math.abs((o.x0 + o.x1) / 2 - w.length / 2) * k < 24);
    const q = clash ? at(w.length / 2, T + 20) : t;
    s.text(q[0], q[1], w.label, { size: 9, bold: true });
  }

  // Tags sit beside the exact point, joined by a line, and keep clear of each other.
  const shown = pins.filter(p => p.point), dots = shown.map(p => P(p.point)), placed = [];
  shown.forEach((p, i) => {
    const [x, y] = dots[i], wall = p.place === 'wall', base = wall ? Math.atan2(-p.wall.out[1], -p.wall.out[0]) : -Math.PI / 4;
    const r = Math.max(7.5, textWidth(p.label, 7, true) / 2 + 2.5);
    let spot = [x + Math.cos(base) * 18, y + Math.sin(base) * 18];
    search: for (const d of [18, 28, 40, 54]) for (const turn of [0, 0.6, -0.6, 1.2, -1.2, ...(wall ? [] : [2.2, -2.2, 3.1])]) {
      const q = [x + Math.cos(base + turn) * d, y + Math.sin(base + turn) * d];
      if (placed.some(o => Math.hypot(o[0] - q[0], o[1] - q[1]) < o[2] + r + 2) || dots.some(o => Math.hypot(o[0] - q[0], o[1] - q[1]) < r + 3)) continue;
      spot = q; break search;
    }
    placed.push([...spot, r]);
    const color = p.followUp ? RED : INK;
    s.line(x, y, ...spot, { stroke: color, w: 0.6 });
    s.circle(x, y, 2, { fill: color, stroke: null });
    s.circle(...spot, r, { fill: WHITE, stroke: color, w: 1 });
    s.text(...spot, p.label, { size: 7, bold: true, color, ref: `pins/${p.id}` });
  });
  f.y += h + 2;
  const off = pins.filter(p => !p.point);
  paragraph(f, `Not to scale. Wall letters match the drawings. Tags in red need follow-up.${off.length ? ` Not placed on this plan: ${off.map(p => p.label).join(', ')}.` : ''}`, { size: 8, color: SOFT });
}

function itemTables(f, survey, pins, photos) {
  heading(f, 'Site items', 70);
  const cols = [{ title: 'Item', w: 8 }, { title: 'Where', w: 33 }, { title: 'Height', w: 14 }, { title: 'Details', w: 45 }];
  const none = [], unchecked = [];
  for (const [kind, { name }] of Object.entries(PIN_KINDS)) {
    const mine = pins.filter(p => p.kind === kind);
    if (!mine.length) { (kindStatus(survey, kind) === 'none' ? none : unchecked).push(name.toLowerCase()); continue; }
    const up = p => (statusOf(p.height) !== 'missing' ? dimText(p.height) : p.place === 'floor' ? 'Floor' : p.place === 'ceiling' ? 'Ceiling' : 'Not measured');
    table(f, cols, mine.map(p => ({ cells: [p.label, pinLocation(p, dimText), up(p), (p.details || '-') + (p.followUp ? '\nNeeds follow-up.' : '') + seePhotos(photos.filter(x => x.pinId === p.id))], ref: `pins/${p.id}`, flag: p.followUp })), name);
  }
  if (none.length) paragraph(f, `Looked for, none found: ${none.join(', ')}.`);
  if (unchecked.length) paragraph(f, `Not recorded: ${unchecked.join(', ')}.`);
}

/** The calculator results someone ticked for the report, each with its plan. */
function calcPages(f, survey, room) {
  // Every display and every camera prints along with the first.
  const kinds = (survey.calcs?.report ?? []).flatMap(k => (k === 'camera' ? CAMERAS.flatMap(b => siblings(survey, b)) : k === 'display' ? siblings(survey, k) : [k]));
  if (!kinds.length || !room.walls.length) return;
  heading(f, 'AV calculations', 340);
  paragraph(f, 'Preliminary sizing from the dimensions in this report. Check it against the final product data.', { size: 8.5, color: SOFT });
  for (const kind of kinds) {
    if (kind === 'plan') {
      const all = runAll(survey, room), layers = survey.calcs.shown?.length ? survey.calcs.shown : LAYERS.filter(k => k !== 'tiles'), hidden = survey.calcs.hidden ?? [], H = 330; // nothing shown: print everything
      f.need(H + 60);
      f.s.text(M, f.y + 7, 'Equipment plan', left({ size: 11, bold: true })); f.y += 18;
      drawPlan(f.s, { x: M, y: f.y, w: W, h: H }, room, all, layers, { hidden }); f.y += H + 8;
      const key = planKey(all, layers, room, hidden), at = (i, dx) => M + (i % 2) * W / 2 + dx;
      key.forEach((k, i) => { const y = f.y + Math.floor(i / 2) * 13 + 5; f.s.line(at(i, 0), y, at(i, 16), y, { stroke: k.color, w: 2.5 }); f.s.text(at(i, 22), y, k.text, left({ size: 8.5 })); });
      f.y += Math.ceil(key.length / 2) * 13 + 6;
      paragraph(f, INTENT, { size: 8.5, color: SOFT }); f.y += 8;
      continue;
    }
    const c = runCalc(survey, room, kind), t = calcText(c), H = 210;
    const plan = !t.error && (kind !== 'table' || c.result.spots);
    f.need(plan ? H + 50 : 90);
    f.s.text(M, f.y + 7, t.title, left({ size: 11, bold: true })); f.y += 18;
    if (t.error) { paragraph(f, `No result. ${t.error}`, { color: RED }); continue; }
    paragraph(f, t.headline, { size: 14, bold: true });
    if (plan) { drawCoverage(f.s, { x: M + W / 2 - 170, y: f.y, w: 340, h: H }, room, c); f.y += H + 6; }
    table(f, [{ title: 'Result', w: 28 }, { title: 'Value', w: 72 }], t.rows.map(cells => ({ cells })));
    bullets(f, t.warnings, { color: RED, size: 8.5 }); bullets(f, t.notes, { color: SOFT, size: 8.5 });
    f.y += 8;
  }
}

const seePhotos = list => (list.length ? `\nPhoto${list.length > 1 ? 's' : ''} ${list.map(p => p.n).join(', ')}.` : '');

/** Two photos across, each at its own shape inside an equal box, with its number and caption below. */
function photoPages(f, photos, hasPhoto) {
  if (!photos.length) return;
  const gap = 16, bw = (W - gap) / 2, bh = 196, size = 8.5;
  const about = p => (p.pin ? `${p.pin.label} ${PIN_KINDS[p.pin.kind].name}` : p.wall ? `Wall ${p.wall.label}` : '');
  const lines = p => wrap([`Photo ${p.n}.`, about(p) && `${about(p)}${p.caption ? ':' : '.'}`, p.caption].filter(Boolean).join(' '), size, bw).slice(0, 8);
  heading(f, 'Photos', bh + 40);
  for (let i = 0; i < photos.length; i += 2) {
    const pair = photos.slice(i, i + 2), text = pair.map(lines), tall = p => Math.min(bh, bw * p.height / p.width);
    const h = Math.max(...pair.map(tall)), all = h + 8 + Math.max(...text.map(t => t.length)) * 11 + 10;
    f.need(all);
    pair.forEach((p, j) => {
      const x = M + j * (bw + gap), k = Math.min(bw / p.width, bh / p.height), w = p.width * k, ph = p.height * k;
      if (hasPhoto(p.id)) f.s.image(x, f.y + h - ph, w, ph, p.id, { ref: `photos/${p.id}` });
      else {
        f.s.rect(x, f.y + h - ph, w, ph, { stroke: GREY, dash: [3, 2], fill: null });
        f.s.text(x + w / 2, f.y + h - ph / 2, 'Photo file missing', { size: 8, color: SOFT, ref: `photos/${p.id}` });
      }
      text[j].forEach((l, n) => f.s.text(x, f.y + h + 11 + n * 11, l, left({ size })));
    });
    f.y += all;
  }
}

function roomTables(f, survey, room) {
  heading(f, 'Room dimensions', 60);
  if (room.walls.length) table(f, [{ title: 'Wall', w: 8 }, { title: 'Length', w: 17 }, { title: 'Height', w: 17 }, { title: 'Doors, windows and openings (width x height)', w: 58 }],
    room.walls.map(w => ({ cells: [w.label, dimText(w.dims.width, w.length), dimText(w.followsCeiling ? survey.room.ceilingHeight : w.dims.height, w.height),
      w.openings.map(o => `${o.label}: ${dimText(o.dims.width)} x ${dimText(o.dims.height)}, ${dimText(o.dims.offset)} from left corner${o.sill > 0.02 ? `, sill ${dimText(o.dims.sill)}` : ''}`).join('\n') || '-'] })), 'Walls, seen from inside');
  const chairs = survey.room.objects.filter(o => o.kind === 'chair').length;
  if (room.objects.length) table(f, [{ title: 'Item', w: 40 }, { title: 'Width', w: 20 }, { title: 'Depth', w: 20 }, { title: 'Height', w: 20 }],
    [...survey.room.objects.filter(o => o.kind !== 'chair').map(o => ({ cells: [`${o.label}${o.placed ? ' (planned)' : ''}`, dimText(o.width), dimText(o.depth), dimText(o.height)] })),
      ...(chairs ? [{ cells: [`Chairs: ${chairs}`, '-', '-', '-'] }] : [])], 'Furniture and equipment in the room data');
  if (survey.room.measurements.length) table(f, [{ title: 'Measurement', w: 60 }, { title: 'Value', w: 40 }],
    survey.room.measurements.map(m => ({ cells: [m.label, dimText(m.value)] })), 'Other measurements');
  paragraph(f, 'The dimensioned plan, wall elevations and full schedule are in the separate drawing set.', { size: 8, color: SOFT });
}

/** Line breaks at spaces, and inside a word only when it is wider than the column. */
export function wrap(str, size, max, bold) {
  const out = [];
  for (const part of String(str ?? '').split('\n')) {
    let line = '';
    for (let word of plain(part).trim().split(' ')) {
      if (line && textWidth(`${line} ${word}`, size, bold) <= max) { line += ` ${word}`; continue; }
      if (line) out.push(line);
      while (textWidth(word, size, bold) > max && word.length > 1) {
        let n = word.length - 1;
        while (n > 1 && textWidth(word.slice(0, n), size, bold) > max) n--;
        out.push(word.slice(0, n)); word = word.slice(n);
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}
