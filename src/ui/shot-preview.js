// The picture sent to the far end, drawn for one zoom setting. An illustration, not a sample from a real camera. Screen code.
import { shotFrame, viewMiddle, zoomAngle, realPixels, zoomKind, OUTPUT } from '../calculators/shots.js';

const FT = 0.3048, INSET = 160; // pixels of the 1080p picture shown enlarged in the corner

/** One person against a wall. ctx is set to meters, x from the person's middle, y up from the floor. */
function scene(ctx, headTop, standing) {
  const box = (x, y, w, h, fill) => { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); };
  const oval = (x, y, a, b, fill) => { ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, a, b, 0, 0, 7); ctx.fill(); };
  const shape = (pts, fill) => { ctx.fillStyle = fill; ctx.beginPath(); pts.forEach(p => ctx.lineTo(...p)); ctx.fill(); };
  const line = (w, stroke, ...pts) => { ctx.lineWidth = w; ctx.strokeStyle = stroke; ctx.beginPath(); pts.forEach(p => ctx.lineTo(...p)); ctx.stroke(); };
  const T = headTop, chin = T - 0.23, shoulder = T - 0.32, hip = T - 0.9;
  box(-60, 0, 120, 8, '#cfd6d8'); box(-60, -9, 120, 9, '#8d8376'); box(-60, 0, 120, 0.1, '#eef0ee');
  for (let x = -20; x <= 20; x += 2.4) line(0.01, '#b9c2c5', [x + 1.2, 0.1], [x + 1.2, 8]);
  if (standing) {
    shape([[-0.17, hip + 0.05], [0.17, hip + 0.05], [0.15, 0.04], [0.03, 0.04], [0, hip - 0.12], [-0.03, 0.04], [-0.15, 0.04]], '#2b3036');
    box(-0.17, 0, 0.14, 0.06, '#16181a'); box(0.03, 0, 0.14, 0.06, '#16181a');
  } else shape([[-0.27, T - 0.95], [0.27, T - 0.95], [0.25, T - 0.18], [-0.25, T - 0.18]], '#3b4147');
  shape([[-0.055, chin + 0.06], [0.055, chin + 0.06], [0.2, shoulder], [0.23, shoulder - 0.08], [0.27, hip + 0.08], [0.18, hip + 0.08], [0.17, shoulder - 0.2], [0.18, hip], [-0.18, hip], [-0.17, shoulder - 0.2], [-0.18, hip + 0.08], [-0.27, hip + 0.08], [-0.23, shoulder - 0.08], [-0.2, shoulder]], '#1f3b63');
  oval(-0.225, hip + 0.05, 0.04, 0.05, '#c98f6b'); oval(0.225, hip + 0.05, 0.04, 0.05, '#c98f6b');
  shape([[-0.055, chin + 0.05], [0.055, chin + 0.05], [0.06, shoulder + 0.02], [0, shoulder - 0.14], [-0.06, shoulder + 0.02]], '#f4f4f0'); box(-0.045, chin - 0.03, 0.09, 0.09, '#b97f5c');
  for (let y = shoulder - 0.04; y > shoulder - 0.13; y -= 0.012) line(0.002, '#b3261b', [-0.012, y], [0.012, y + 0.006]);
  oval(0, T - 0.1, 0.088, 0.1, '#3a281d'); oval(0, T - 0.128, 0.077, 0.102, '#d29a76');
  shape([[-0.082, T - 0.1], [-0.07, T - 0.04], [0, T - 0.012], [0.07, T - 0.04], [0.082, T - 0.1], [0.055, T - 0.062], [-0.02, T - 0.052], [-0.06, T - 0.07]], '#3a281d');
  for (let i = -8; i <= 8; i++) line(0.0015, '#6b4c38', [i * 0.009, T - 0.055 - Math.abs(i) * 0.002], [i * 0.0075, T - 0.014 - i * i * 0.0004]);
  for (const s of [-1, 1]) {
    oval(s * 0.032, T - 0.112, 0.0135, 0.0065, '#fff'); oval(s * 0.032, T - 0.112, 0.006, 0.006, '#3d5a40'); oval(s * 0.032, T - 0.112, 0.0028, 0.0028, '#111');
    line(0.004, '#3a281d', [s * 0.016, T - 0.094], [s * 0.034, T - 0.09], [s * 0.05, T - 0.096]);
    ctx.lineWidth = 0.0022; ctx.strokeStyle = '#16181a'; ctx.strokeRect(s * 0.032 - 0.02, T - 0.127, 0.04, 0.028);
  }
  line(0.0022, '#16181a', [-0.012, T - 0.111], [0.012, T - 0.111]); line(0.003, '#a76f50', [0.004, T - 0.12], [0.012, T - 0.152], [0, T - 0.156]); line(0.005, '#a04f45', [-0.024, T - 0.183], [0, T - 0.187], [0.024, T - 0.183]);
  if (!standing) { box(-1.5, 0, 3, 2.3 * FT, '#6d4f36'); box(-1.6, 2.3 * FT, 3.2, 0.14 * FT, '#94704f'); }
}

/** distance: along the floor to the person. shot: the framing wanted, outlined when the picture is wider than it. */
export function drawShot(canvas, { range, zoom, distance, headTop, lens, shot, standing }) {
  const w = canvas.width = Math.round((canvas.clientWidth || 340) * Math.min(3, window.devicePixelRatio || 1)), h = canvas.height = Math.round(w * 9 / 16), ctx = canvas.getContext('2d');
  const target = shotFrame(shot, headTop), away = Math.hypot(distance, (target.top + target.bottom) / 2 - lens), wide = 2 * away * Math.tan(zoomAngle(range, zoom) * Math.PI / 360);
  const mid = viewMiddle(wide * 9 / 16, headTop), k = w / wide, real = realPixels(range, zoom);
  const look = (c, W, H, scale, y) => { c.setTransform(scale, 0, 0, -scale, W / 2, H / 2 + y * scale); scene(c, headTop, standing); c.setTransform(1, 0, 0, 1, 0, 0); };
  look(ctx, w, h, k, mid);
  const u = w / 340; // about one screen point
  if (wide > target.width * 1.02) {
    ctx.setLineDash([6 * u, 4 * u]); ctx.lineWidth = 2 * u; ctx.strokeStyle = '#d0021b';
    ctx.strokeRect(w / 2 - target.width * k / 2, h / 2 - (target.top - mid) * k, target.width * k, (target.top - target.bottom) * k); ctx.setLineDash([]);
  }
  // The corner shows the eyes at the size of real picture pixels, drawn with only the pixels the sensor has left.
  const iw = Math.round(w * 0.3), ih = Math.round(iw * 9 / 16), small = document.createElement('canvas');
  small.width = Math.max(8, Math.round(INSET * Math.min(1, real / OUTPUT))); small.height = Math.max(5, Math.round(small.width * 9 / 16));
  look(small.getContext('2d'), small.width, small.height, small.width / (wide * INSET / OUTPUT), headTop - 0.115);
  const x = w - iw - 6 * u, y = 6 * u;
  ctx.imageSmoothingEnabled = true; ctx.drawImage(small, x, y, iw, ih);
  ctx.lineWidth = 2 * u; ctx.strokeStyle = '#fff'; ctx.strokeRect(x, y, iw, ih);
  ctx.font = `600 ${11 * u}px sans-serif`; ctx.textAlign = 'right'; ctx.lineWidth = 3 * u; ctx.strokeStyle = '#000a'; ctx.fillStyle = '#fff'; ctx.lineJoin = 'round';
  const words = zoomKind(range, zoom) === 'soft' ? `Detail: ${Math.round(real * 9 / 16)}p` : 'Detail: 1080p';
  ctx.strokeText(words, x + iw, y + ih + 13 * u); ctx.fillText(words, x + iw, y + ih + 13 * u);
}
