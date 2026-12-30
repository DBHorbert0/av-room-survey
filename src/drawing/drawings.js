// Builds the drawing set (plan, wall elevations, dimension schedule) from a survey.
import { Sheet, INK, GREY, LIGHT, GREEN, RED, WHITE, textWidth, fit } from './sheet.js';
import { formatFtIn, formatArea, M_PER_FT } from '../model/units.js';
import { valueOf, statusOf } from '../model/dimension.js';
import { insideWalls } from '../model/geometry.js';
import { resolveRoom } from '../model/resolve.js';
import { listDimensions } from '../model/list.js';

export const PAPER = { letter: { w: 792, h: 612, name: 'Letter' }, tabloid: { w: 1224, h: 792, name: 'Tabloid 11 x 17' } };
// Points on paper for one foot of room.
const SCALES = [['1/2"', 36], ['3/8"', 27], ['1/4"', 18], ['3/16"', 13.5], ['1/8"', 9], ['3/32"', 6.75], ['1/16"', 4.5], ['1/32"', 2.25], ['1/64"', 1.125]];
const M = 28, STRIP = 46; // page margin, title strip height

/** Scanned values read to the half inch, entered ones to the eighth. ± marks anything not verified. */
export function dimText(d, value = valueOf(d)) {
  const s = statusOf(d);
  if (s === 'missing') return '?';
  return (s === 'verified' ? '' : '\u00b1') + formatFtIn(value, d.override != null ? 8 : 2);
}

export function drawingSet(survey, { paper = 'letter' } = {}) {
  const size = PAPER[paper], room = resolveRoom(survey);
  const sheets = room.walls.length ? [planSheet(survey, room, size), ...elevationSheets(survey, room, size)] : [];
  sheets.push(...scheduleSheets(survey, room, size));
  sheets.forEach((s, i) => frame(s, survey, i + 1, sheets.length));
  return { sheets, room };
}

function frame(s, survey, n, total) {
  const { info, source } = survey, y = s.h - M - STRIP, x1 = s.w - M;
  s.rect(M, M, s.w - 2 * M, s.h - 2 * M, { w: 1 });
  s.line(M, y, x1, y, { w: 1 });
  const cols = [M, M + (x1 - M) * 0.42, M + (x1 - M) * 0.66, x1 - 62];
  cols.slice(1).forEach(x => s.line(x, y, x, s.h - M));
  const put = (c, dy, str, o) => s.text(cols[c] + 8, y + dy, fit(str, o?.size ?? 8, (cols[c + 1] ?? x1) - cols[c] - 14, o?.bold), { anchor: 'start', size: 8, ...o });
  put(0, 15, info.roomName || 'Untitled room', { size: 13, bold: true });
  put(0, 32, [info.client, info.site, info.floor].filter(Boolean).join(', ') || 'No client or site entered', { color: GREY });
  put(1, 14, s.title, { size: 10, bold: true });
  put(1, 32, s.scale ? `Scale ${s.scale} = 1'-0" on ${s.paper}` : 'Not a scaled drawing', { color: GREY });
  put(2, 14, info.surveyDate ? `Surveyed ${info.surveyDate}` : 'Survey date not entered');
  put(2, 32, info.surveyedBy ? `By ${info.surveyedBy}` : `Source: ${source.label || source.kind}`, { color: GREY });
  s.text((cols[3] + x1) / 2, y + 23, `${n} of ${total}`, { size: 11, bold: true });
  if (source.kind === 'sample') s.text(s.w / 2, M / 2 + 2, 'SAMPLE ROOM. Invented dimensions, not a survey of a real place.', { size: 9, bold: true, color: RED });
  s.text(s.w / 2, s.h - M / 2, '\u00b1 not verified on site.  Check mark: verified.  Wall lines are inside faces; wall thickness is not measured.', { size: 6.5, color: GREY });
}

function scaleBar(s, x, y, k) {
  const step = k >= 13 ? 1 : k >= 6 ? 5 : 10, n = k >= 13 ? 5 : 4;
  for (let i = 0; i < n; i++) s.rect(x + i * step * k, y, step * k, 4, { fill: i % 2 ? WHITE : INK, w: 0.5 });
  s.text(x, y + 10, '0', { size: 6.5 });
  s.text(x + n * step * k, y + 10, `${n * step}'`, { size: 6.5 });
}

/** A dimension line between two points, pushed `off` points along the direction n. */
function dimLine(s, p, q, n, off, label, { check, ref, gap = 3, far = false } = {}) {
  const a = [p[0] + n[0] * off, p[1] + n[1] * off], b = [q[0] + n[0] * off, q[1] + n[1] * off];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (L < 0.5) return;
  const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L], sign = Math.sign(off) || 1;
  for (const [f, t] of [[p, a], [q, b]]) s.line(f[0] + n[0] * gap * sign, f[1] + n[1] * gap * sign, t[0] + n[0] * 3 * sign, t[1] + n[1] * 3 * sign, { stroke: GREY, w: 0.35 });
  s.line(a[0], a[1], b[0], b[1], { w: 0.4 });
  for (const t of [a, b]) { const d = [(u[0] - u[1]) * 2.4, (u[1] + u[0]) * 2.4]; s.line(t[0] - d[0], t[1] - d[1], t[0] + d[0], t[1] + d[1], { w: 1 }); }
  const angle = readable(u[0], u[1]);
  const r = angle * Math.PI / 180, up = [Math.sin(r), -Math.cos(r)], w = textWidth(label, 7.5) + (check ? 9 : 0);
  // Text that will not fit between the ticks moves to the far side of the line.
  const lift = w > L - 4 || far ? -6.5 : 6;
  s.text((a[0] + b[0]) / 2 + up[0] * lift, (a[1] + b[1]) / 2 + up[1] * lift, label, { angle, halo: true, check, ref });
}

const flags = (d, ref) => ({ check: statusOf(d) === 'verified', ref });

/** Corner-to-corner string of openings along a wall. at(x) gives the paper point x meters from the left corner. */
function openingChain(s, wall, at, n, off, gap) {
  let x = 0;
  wall.openings.forEach((o, i) => {
    if (o.x0 - x > 0.01) dimLine(s, at(x), at(o.x0), n, off, i ? `\u00b1${formatFtIn(o.x0 - x)}` : dimText(o.dims.offset), { ...(i ? {} : flags(o.dims.offset, `openings/${o.id}/offset`)), gap });
    dimLine(s, at(o.x0), at(o.x1), n, off, dimText(o.dims.width), { ...flags(o.dims.width, `openings/${o.id}/width`), gap });
    x = Math.max(x, o.x1);
  });
  if (wall.length - x > 0.01) dimLine(s, at(x), at(wall.length), n, off, `\u00b1${formatFtIn(wall.length - x)}`, { gap });
}

function planSheet(survey, room, size) {
  const s = new Sheet(size, 'Floor plan'), b = room.bounds, pad = 58;
  const areaW = size.w - 2 * M - 2 * pad, areaH = size.h - 2 * M - STRIP - 2 * pad - 14;
  const W = (b.maxX - b.minX) / M_PER_FT, H = (b.maxZ - b.minZ) / M_PER_FT;
  const [name, k] = SCALES.find(([, k]) => W * k <= areaW && H * k <= areaH) ?? SCALES.at(-1);
  const m = k / M_PER_FT;
  Object.assign(s, { scale: name, paper: size.name });
  const ox = size.w / 2 - (b.minX + b.maxX) / 2 * m, oy = M + pad + areaH / 2 - (b.minZ + b.maxZ) / 2 * m;
  const P = ([x, z]) => [ox + x * m, oy + z * m];

  for (const o of room.objects) {
    const [ax, az] = o.axis, c = P(o.center), w = o.width * m / 2, d = o.depth * m / 2;
    const solid = o.kind === 'column';
    s.poly([[-w, -d], [w, -d], [w, d], [-w, d]].map(([p, q]) => [c[0] + p * ax - q * az, c[1] + p * az + q * ax]), { stroke: solid ? INK : GREY, w: solid ? 0.8 : 0.5, fill: solid ? LIGHT : null });
    if (textWidth(o.label, 6.5) < Math.max(w, d) * 2 - 4 && Math.min(w, d) > 4) s.text(c[0], c[1], o.label, { size: 6.5, color: GREY, angle: w >= d ? readable(ax, az) : readable(-az, ax) });
  }

  // Walls as filled bands drawn outward from the inside face, mitred where they meet.
  const T = 0.12, joint = p => room.walls.filter(w => near(w.a, p) || near(w.b, p));
  const outer = (w, p) => {
    const other = joint(p).find(x => x !== w), t = w.thickness || T;
    const own = [p[0] + w.out[0] * t, p[1] + w.out[1] * t];
    if (!other || joint(p).length !== 2) return own;
    const c = w.out[0] * other.out[1] - w.out[1] * other.out[0];
    if (Math.abs(c) < 0.2) return own;
    const t2 = other.thickness || T; // the point t outside one wall and t2 outside the other
    return [p[0] + (t * other.out[1] - t2 * w.out[1]) / c, p[1] + (t2 * w.out[0] - t * other.out[0]) / c];
  };
  for (const w of room.walls) {
    const dash = w.dims.assumed ? [4, 3] : null;
    s.poly([w.a, w.b, outer(w, w.b), outer(w, w.a)].map(P), { fill: dash ? WHITE : '#3a3e42', stroke: INK, w: 0.7, dash });
    const at = (x, t) => P([w.a[0] + w.u[0] * x + w.out[0] * t, w.a[1] + w.u[1] * x + w.out[1] * t]);
    for (const o of w.openings) {
      const t = w.thickness, band = [at(o.x0, 0), at(o.x1, 0), at(o.x1, t), at(o.x0, t)];
      s.poly(band, { fill: WHITE, stroke: INK, w: 0.7 });
      const mid = (f, dash) => s.line(...at(o.x0, t * f), ...at(o.x1, t * f), { w: 0.6, dash });
      if (o.kind === 'window') { mid(0.35); mid(0.65); }
      if (o.kind === 'opening') mid(0.5, [3, 2]);
      const tag = at((o.x0 + o.x1) / 2, -9 / m);
      s.text(tag[0], tag[1], o.label, { size: 7, bold: true, halo: true });
    }
  }
  for (const w of room.walls) {
    const at = x => P([w.a[0] + w.u[0] * x, w.a[1] + w.u[1] * x]), tk = w.thickness * m, has = w.openings.length > 0;
    if (has) openingChain(s, w, at, w.out, tk + 15, tk + 3);
    // The far side of a divider is a closet, with little room to spare: its total is on the elevation and the schedule.
    if (!(has && w.divider)) dimLine(s, at(0), at(w.length), w.out, tk + (has ? 36 : 17), dimText(w.dims.width, w.length), { ...flags(w.dims.width, `walls/${w.id}/width`), gap: tk + 3 });
    // Wall letter: the spot along the wall with the least in the way.
    const clutter = f => {
      const x = w.length * f, q = [w.a[0] + w.u[0] * x - w.out[0] * 14 / m, w.a[1] + w.u[1] * x - w.out[1] * 14 / m], r = 9 / m;
      const from = (v, t = 0) => { const y = Math.max(0, Math.min(v.length, (q[0] - v.a[0]) * v.u[0] + (q[1] - v.a[1]) * v.u[1])); return Math.hypot(q[0] - v.a[0] - v.u[0] * y - v.out[0] * t, q[1] - v.a[1] - v.u[1] * y - v.out[1] * t); };
      let n = 0;
      for (const o of w.openings) { if (Math.abs((o.x0 + o.x1) / 2 - x) < 16 / m) n += 8; if (o.x0 - r < x && o.x1 + r > x) n += 2; }
      for (const v of room.walls) if (v !== w) {
        const t = v.thickness + (v.openings.length ? 15 : 17) / m, inBand = d => from(v, d) < r + 4 / m;
        if (from(v) < r || from(v, v.thickness) < r) n += 6;
        if (inBand(t) || (v.openings.length && !v.divider && inBand(t + 21 / m))) n += 3; // its dimension lines
      }
      if (room.objects.some(o => {
        const d = [q[0] - o.center[0], q[1] - o.center[1]];
        return Math.abs(d[0] * o.axis[0] + d[1] * o.axis[1]) < o.width / 2 + r && Math.abs(d[1] * o.axis[0] - d[0] * o.axis[1]) < o.depth / 2 + r;
      })) n += 1;
      return n;
    };
    const x = w.length * [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88].map(f => [clutter(f), f]).reduce((p, q) => (q[0] < p[0] ? q : p))[1];
    const c = at(x), r = 7;
    const q = [c[0] - w.out[0] * 14, c[1] - w.out[1] * 14];
    s.circle(q[0], q[1], r, { fill: WHITE, w: 0.8 });
    s.text(q[0], q[1], w.label, { size: 8, bold: true });
  }
  if (room.closed) {
    const spot = labelSpot(room);
    const c = P(spot);
    s.text(c[0], c[1] - 6, `Ceiling ${dimText(survey.room.ceilingHeight)}`, { bold: true, size: 8.5, halo: true, ...flags(survey.room.ceilingHeight, 'room/ceilingHeight') });
    s.text(c[0], c[1] + 6, `Floor about ${formatArea(room.floorArea)}`, { size: 7.5, halo: true });
  } else s.text(size.w / 2, M + 14, 'Partial scan: the outline is not closed.', { color: RED, bold: true, size: 9 });
  scaleBar(s, M + 14, size.h - M - STRIP - 18, k);
  return s;
}
const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
const readable = (x, y) => { let a = Math.atan2(y, x) * 180 / Math.PI; if (a > 85) a -= 180; if (a < -95) a += 180; return a; };

/** A point inside the outline that is far from walls and furniture. */
function labelSpot(room) {
  const b = room.bounds;
  let best = [(b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2], score = -Infinity;
  for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) {
    const p = [b.minX + (b.maxX - b.minX) * i / 20, b.minZ + (b.maxZ - b.minZ) * j / 20];
    if (!insideWalls(p, room.edges)) continue;
    let d = Infinity;
    for (const { a, b: q } of room.walls) {
      const v = [q[0] - a[0], q[1] - a[1]], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * v[0] + (p[1] - a[1]) * v[1]) / (v[0] ** 2 + v[1] ** 2)));
      d = Math.min(d, Math.hypot(p[0] - a[0] - v[0] * t, (p[1] - a[1] - v[1] * t) * 2));
    }
    for (const o of room.objects) {
      const dx = Math.abs((p[0] - o.center[0]) * o.axis[0] + (p[1] - o.center[1]) * o.axis[1]) - o.width / 2;
      const dz = Math.abs((p[1] - o.center[1]) * o.axis[0] - (p[0] - o.center[0]) * o.axis[1]) - o.depth / 2;
      d = Math.min(d, Math.max(dx, dz * 2));
    }
    if (d > score) { score = d; best = p; }
  }
  return best;
}

function elevationSheets(survey, room, size) {
  const L = 40, R = 14, TOP = 22, BOT = 44, gap = 8;
  const areaW = size.w - 2 * M - 20, areaH = size.h - 2 * M - STRIP - 26;
  const wMax = Math.max(...room.walls.map(w => w.length)) / M_PER_FT, hMax = Math.max(...room.walls.map(w => w.height)) / M_PER_FT;
  const [name, k] = SCALES.find(([, k]) => wMax * k + L + R <= areaW && hMax * k + TOP + BOT <= areaH) ?? SCALES.at(-1);
  const m = k / M_PER_FT, sheets = [];
  let s, x, y, row, labels;
  const newSheet = () => { s = new Sheet(size, ''); Object.assign(s, { scale: name, paper: size.name }); sheets.push(s); scaleBar(s, M + 14, size.h - M - STRIP - 18, k); x = M + 10; y = M + 6; row = 0; labels = []; };
  newSheet();
  for (const w of room.walls) {
    const bw = Math.max(w.length * m, 90) + L + R, bh = w.height * m + TOP + BOT;
    if (x + bw > M + 10 + areaW + 0.5) { x = M + 10; y += row + gap; row = 0; }
    if (y + bh > M + 6 + areaH && labels.length) newSheet();
    elevation(s, survey, room, w, x + L, y + TOP + w.height * m, m);
    labels.push(w.label);
    s.title = labels.length > 1 ? `Wall elevations ${labels[0]} to ${labels.at(-1)}` : `Wall elevation ${w.label}`;
    x += bw + gap; row = Math.max(row, bh);
  }
  return sheets;
}

function elevation(s, survey, room, w, x0, y0, m) {
  const X = v => x0 + v * m, Y = v => y0 - v * m, right = X(w.length), top = Y(w.height);
  s.text(x0, top - 13, `Wall ${w.label}`, { anchor: 'start', size: 10, bold: true });
  s.text(x0 + textWidth(`Wall ${w.label}`, 10, true) + 7, top - 12.5, 'seen from inside', { anchor: 'start', size: 7, color: GREY });

  // Furniture and equipment standing within 2 feet of this wall, dashed.
  for (const o of room.objects) {
    const d = [o.center[0] - w.a[0], o.center[1] - w.a[1]], along = d[0] * w.u[0] + d[1] * w.u[1], away = -(d[0] * w.out[0] + d[1] * w.out[1]);
    const c = Math.abs(o.axis[0] * w.u[0] + o.axis[1] * w.u[1]), sn = Math.sqrt(Math.max(0, 1 - c * c));
    const half = (o.width * c + o.depth * sn) / 2, thick = (o.width * sn + o.depth * c) / 2;
    if (away < -0.1 || away - thick > 0.6 || along + half < 0 || along - half > w.length) continue;
    const l = X(Math.max(0, along - half)), r = X(Math.min(w.length, along + half)), hi = Y(Math.min(o.bottom + o.height, w.height));
    if (r - l < 5) continue;
    s.rect(l, hi, r - l, Y(o.bottom) - hi, { stroke: GREY, dash: [3, 2], fill: null });
    if (textWidth(o.label, 6.5) < r - l - 4 && Y(o.bottom) - hi > 9) s.text((l + r) / 2, (hi + Y(o.bottom)) / 2, o.label, { size: 6.5, color: GREY });
  }

  for (const o of w.openings) {
    const l = X(o.x0), r = X(o.x1), hi = Y(o.head), lo = Y(o.sill), cx = (l + r) / 2;
    s.rect(l, hi, r - l, lo - hi, { fill: o.kind === 'opening' ? LIGHT : WHITE, w: 0.9 });
    if (o.kind === 'window') s.rect(l + 2.5, hi + 2.5, r - l - 5, lo - hi - 5, { stroke: GREY, w: 0.4 });
    s.text(cx, Math.min(hi + 13, (hi + lo) / 2), o.label, { size: 9, bold: true });
    // Height sits just inside the left jamb, sill height just below the window.
    if (lo - hi > 20) dimLine(s, [l, lo], [l, hi], [1, 0], Math.min(15, (r - l) / 2), dimText(o.dims.height), { ...flags(o.dims.height, `openings/${o.id}/height`), gap: 0, far: true });
    if (o.sill > 0.02) {
      if (Y(0) - lo > 16) dimLine(s, [l, Y(0)], [l, lo], [1, 0], Math.min(15, (r - l) / 2), dimText(o.dims.sill), { ...flags(o.dims.sill, `openings/${o.id}/sill`), gap: 0, far: true });
      else s.text(cx, lo + 6, `sill ${dimText(o.dims.sill)}`, { size: 6.5, halo: true, ...flags(o.dims.sill, `openings/${o.id}/sill`) });
    }
  }
  s.poly(w.profile ? w.profile.map(([x, y]) => [X(x), Y(y)]) : [[x0, y0], [right, y0], [right, top], [x0, top]], { w: 1.2, fill: null });
  s.line(x0 - 5, y0, right + 5, y0, { w: 2 });

  const at = v => [X(v), y0], has = w.openings.length > 0;
  if (has) openingChain(s, w, at, [0, 1], 15, 3);
  dimLine(s, at(0), at(w.length), [0, 1], has ? 35 : 15, dimText(w.dims.width, w.length), flags(w.dims.width, `walls/${w.id}/width`));
  // A wall that reaches the ceiling is dimensioned, and edited, as the ceiling.
  const [d, ref] = w.followsCeiling ? [survey.room.ceilingHeight, 'room/ceilingHeight'] : [w.dims.height, `walls/${w.id}/height`];
  dimLine(s, [x0, y0], [x0, top], [1, 0], -16, dimText(d), flags(d, ref));
}

function scheduleSheets(survey, room, size) {
  const rows = listDimensions(survey, room).filter(r => !r.minor), sheets = [], notes = room.warnings;
  const x = [M + 14, M + (size.w - 2 * M) * 0.36, M + (size.w - 2 * M) * 0.54, M + (size.w - 2 * M) * 0.69, M + (size.w - 2 * M) * 0.83];
  const bottom = size.h - M - STRIP - 12, W = size.w - 2 * M - 28;
  let s, y;
  const head = () => {
    s = new Sheet(size, 'Dimension schedule'); sheets.push(s); y = M + 20;
    ['Dimension', 'Used in drawings', 'Scanned', 'Change', 'Status'].forEach((t, i) => s.text(x[i], y, t, { anchor: 'start', bold: true, size: 8.5 }));
    s.line(M + 14, y + 8, size.w - M - 14, y + 8, { w: 1 }); y += 18;
  };
  head();
  let group = '';
  for (const r of rows) {
    if (y > bottom - (r.group !== group ? 28 : 0)) head();
    if (r.group !== group) { group = r.group; s.text(x[0], y + 2, fit(group, 8.5, x[1] - x[0], true), { anchor: 'start', bold: true, size: 8.5 }); y += 14; }
    const { dim } = r, st = statusOf(dim), change = dim.scanned != null && dim.override != null ? dim.override - dim.scanned : null;
    const cells = [r.name, dimText(r.follows ? survey.room.ceilingHeight : dim, r.value), dim.scanned == null ? '-' : formatFtIn(dim.scanned), change == null ? '-' : `${change < 0 ? '-' : '+'}${formatFtIn(Math.abs(change))}`, r.follows ? 'Same as ceiling' : STATUS[st]];
    cells.forEach((c, i) => s.text(x[i] + (i ? 0 : 10), y, fit(c, 8, (x[i + 1] ?? size.w - M) - x[i] - 14), { anchor: 'start', size: 8, color: i === 4 && st === 'verified' ? GREEN : INK, ref: i === 1 ? r.ref : undefined }));
    s.line(M + 14, y + 6, size.w - M - 14, y + 6, { stroke: LIGHT, w: 0.4 });
    y += 13;
  }
  const notesText = [...notes, ...(survey.info.notes ? [`Notes: ${survey.info.notes}`] : [])];
  if (notesText.length) {
    if (y > bottom - 40) head();
    y += 8; s.text(x[0], y, 'Check on site', { anchor: 'start', bold: true, size: 9, color: RED }); y += 14;
    for (const n of notesText) for (const l of wrap(n, 8, W - 10)) { if (y > bottom) head(); s.text(x[0] + 10, y, l, { anchor: 'start', size: 8 }); y += 12; }
  }
  return sheets;
}
export const STATUS = { verified: 'Verified', entered: 'Entered, not verified', scanned: 'From scan, not verified', missing: 'Missing' };

function wrap(str, size, max) {
  const out = [];
  let line = '';
  for (const word of String(str).split(/\s+/)) {
    if (line && textWidth(`${line} ${word}`, size) > max) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
  }
  return [...out, line];
}
