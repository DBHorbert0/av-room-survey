// Draws a Sheet as SVG text (screen) or into a jsPDF document (file).
import { textWidth, GREEN } from './sheet.js';

const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const n = v => +v.toFixed(2);

// A drawn check mark, so no special font is needed. Points relative to its left middle.
const CHECK = [[0.05, 0.02], [0.25, 0.3], [0.7, -0.4]];
function checkPoints(it) {
  const w = textWidth(it.s, it.size, it.bold), r = it.angle * Math.PI / 180;
  const left = (it.anchor === 'middle' ? w / 2 - it.size * 0.45 : it.anchor === 'end' ? 0 : w) + it.size * 0.15;
  return CHECK.map(([a, b]) => { const p = left + a * it.size, q = b * it.size; return [it.x + p * Math.cos(r) - q * Math.sin(r), it.y + p * Math.sin(r) + q * Math.cos(r)]; });
}
// Text with a check mark shifts left so the pair stays centered.
const shift = it => (it.check && it.anchor === 'middle' ? -it.size * 0.45 : 0);

/** photoUrl(id) -> address of a photo's picture, for sheets that show photos. */
export function toSvg(sheet, photoUrl) {
  const pen = i => `stroke="${i.stroke ?? 'none'}" stroke-width="${i.w}"${i.alpha ? ` fill-opacity="${i.alpha}"` : ''}${i.dash ? ` stroke-dasharray="${i.dash.join(' ')}"` : ''}`;
  const pts = p => p.map(q => `${n(q[0])},${n(q[1])}`).join(' ');
  const hits = [];
  const body = sheet.items.map(i => {
    if (i.t === 'line') return `<line x1="${n(i.x1)}" y1="${n(i.y1)}" x2="${n(i.x2)}" y2="${n(i.y2)}" ${pen(i)}/>`;
    if (i.t === 'poly') return `<polygon points="${pts(i.pts)}" fill="${i.fill ?? 'none'}" ${pen(i)}/>`;
    if (i.t === 'circle') return `<circle cx="${n(i.x)}" cy="${n(i.y)}" r="${i.r}" fill="${i.fill ?? 'none'}" ${pen(i)}/>`;
    if (i.t === 'image') {
      if (i.ref) hits.push(`<rect data-ref="${esc(i.ref)}" x="${n(i.x)}" y="${n(i.y)}" width="${n(i.w)}" height="${n(i.h)}" fill="transparent"/>`);
      return `<image href="${esc(photoUrl(i.photo))}" x="${n(i.x)}" y="${n(i.y)}" width="${n(i.w)}" height="${n(i.h)}"/>`;
    }
    const turn = `rotate(${n(i.angle)} ${n(i.x)} ${n(i.y)})`;
    if (i.ref) {
      const w = textWidth(i.s, i.size, i.bold) + 16, x = i.anchor === 'middle' ? i.x - w / 2 : i.x - 8;
      hits.push(`<rect data-ref="${esc(i.ref)}" x="${n(x)}" y="${n(i.y - 9)}" width="${n(w)}" height="18" fill="transparent" transform="${turn}"/>`);
    }
    return `<text x="${n(i.x + shift(i))}" y="${n(i.y + i.size * 0.36)}" font-size="${i.size}" text-anchor="${i.anchor}" fill="${i.color}"${i.bold ? ' font-weight="700"' : ''} transform="${turn}">${esc(i.s)}</text>`
      + (i.check ? `<polyline points="${pts(checkPoints(i))}" fill="none" stroke="${GREEN}" stroke-width="1.3"/>` : '');
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sheet.w} ${sheet.h}" font-family="Helvetica, Arial, sans-serif" role="img" aria-label="${esc(sheet.title)}"><rect width="100%" height="100%" fill="#fff"/>${body}${hits.join('')}</svg>`;
}

/** jsPDF is passed in so this file has no page or library dependency. photoBytes(id) -> JPEG bytes. Returns the document. */
export function toPdf(sheets, jsPDF, title, photoBytes) {
  const page = s => ({ unit: 'pt', format: [s.w, s.h], orientation: s.w > s.h ? 'landscape' : 'portrait' });
  const doc = new jsPDF({ ...page(sheets[0]), compress: true });
  doc.setProperties({ title });
  sheets.forEach((s, k) => {
    if (k) doc.addPage([s.w, s.h], page(s).orientation);
    for (const i of s.items) {
      if (i.t === 'text') {
        doc.setFont('helvetica', i.bold ? 'bold' : 'normal').setFontSize(i.size).setTextColor(i.color);
        const w = doc.getTextWidth(i.s), r = i.angle * Math.PI / 180, dx = (i.anchor === 'middle' ? -w / 2 : i.anchor === 'end' ? -w : 0) + shift(i), dy = i.size * 0.36;
        doc.text(i.s, i.x + dx * Math.cos(r) - dy * Math.sin(r), i.y + dx * Math.sin(r) + dy * Math.cos(r), { angle: -i.angle });
        if (i.check) { doc.setDrawColor(GREEN).setLineWidth(1.3).setLineDashPattern([], 0); path(doc, checkPoints(i), false, 'S'); }
        continue;
      }
      if (i.t === 'image') { doc.addImage(photoBytes(i.photo), 'JPEG', i.x, i.y, i.w, i.h, i.photo, 'NONE'); continue; }
      const style = (i.fill ? 'F' : '') + (i.stroke ? 'D' : '');
      if (!style) continue;
      if (i.stroke) doc.setDrawColor(i.stroke).setLineWidth(i.w).setLineDashPattern(i.dash ?? [], 0);
      if (i.fill) doc.setFillColor(i.fill);
      if (i.alpha) doc.saveGraphicsState().setGState(new doc.GState({ opacity: i.alpha }));
      if (i.t === 'line') doc.line(i.x1, i.y1, i.x2, i.y2);
      else if (i.t === 'circle') doc.circle(i.x, i.y, i.r, style);
      else path(doc, i.pts, true, style);
      if (i.alpha) doc.restoreGraphicsState();
    }
  });
  return doc;
}
function path(doc, pts, close, style) {
  doc.lines(pts.slice(1).map((p, k) => [p[0] - pts[k][0], p[1] - pts[k][1]]), pts[0][0], pts[0][1], [1, 1], style, close);
}
