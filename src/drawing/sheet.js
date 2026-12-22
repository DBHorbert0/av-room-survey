// A page as a list of shapes in points (1/72 inch), y down. The screen preview
// and the PDF are both made from this list, so they always match.
export const INK = '#16181a', GREY = '#8a8f94', LIGHT = '#d9dcde', GREEN = '#0b6b4f', RED = '#c22a1e', WHITE = '#ffffff';

// Helvetica advance widths for characters 32 to 126, in 1/1000 of the type size.
const W = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
export const textWidth = (s, size, bold) => [...s].reduce((t, c) => t + (W[c.charCodeAt(0) - 32] ?? 556), 0) * size / 1000 * (bold ? 1.06 : 1);

/** The PDF's built-in font covers Western European characters only. */
export const plain = s => String(s ?? '').replace(/[\u2018\u2019\u2032]/g, "'").replace(/[\u201c\u201d\u2033]/g, '"')
  .replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').replace(/[^\x20-\x7e\xa1-\xff]/g, '?');

export function fit(s, size, max, bold) {
  s = plain(s);
  if (textWidth(s, size, bold) <= max) return s;
  while (s && textWidth(`${s}...`, size, bold) > max) s = s.slice(0, -1);
  return `${s.trimEnd()}...`;
}

export class Sheet {
  constructor(size, title) { Object.assign(this, { w: size.w, h: size.h, title, items: [] }); }
  line(x1, y1, x2, y2, o = {}) { this.items.push({ t: 'line', x1, y1, x2, y2, stroke: INK, w: 0.5, ...o }); }
  poly(pts, o = {}) { this.items.push({ t: 'poly', pts, close: true, stroke: INK, w: 0.5, ...o }); }
  rect(x, y, w, h, o) { this.poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], o); }
  circle(x, y, r, o = {}) { this.items.push({ t: 'circle', x, y, r, stroke: INK, w: 0.5, ...o }); }
  /** photo is an id; the renderers are handed a function that finds its picture. */
  image(x, y, w, h, photo, o = {}) { this.items.push({ t: 'image', x, y, w, h, photo, ...o }); }
  /** x, y is the middle of the text's height. angle in degrees, clockwise. halo clears the paper behind. */
  text(x, y, s, o = {}) {
    s = plain(s);
    const it = { t: 'text', x, y, s, size: 7.5, anchor: 'middle', angle: 0, color: INK, bold: false, ...o };
    if (it.halo) {
      const w = textWidth(s, it.size, it.bold) + (it.check ? it.size * 0.95 : 0) + 3, h = it.size * 1.1, r = it.angle * Math.PI / 180;
      const x0 = it.anchor === 'middle' ? -w / 2 : it.anchor === 'end' ? -w + 1.5 : -1.5;
      this.poly([[x0, -h / 2], [x0 + w, -h / 2], [x0 + w, h / 2], [x0, h / 2]].map(([a, b]) => [x + a * Math.cos(r) - b * Math.sin(r), y + a * Math.sin(r) + b * Math.cos(r)]),
        { fill: WHITE, stroke: null, ref: it.ref });
    }
    this.items.push(it);
  }
}
