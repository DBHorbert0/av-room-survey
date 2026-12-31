// The picture sent to the far end, drawn in the room from where the lens is. An illustration, not a sample from a real camera. Screen code.
import { zoomAngle, realPixels, zoomKind, OUTPUT } from '../calculators/shots.js';
import { baseOf, isDisplay } from '../model/kinds.js';
import { roomScene, seatNear, lensOf, aimAt, lookDown, shotCorners, pictureOf } from '../drawing/room-view.js';
import { render } from '../drawing/mesh.js';

const WIDE = 1280, TALL = 720, INSET = 160; // INSET: pixels of the 1080p picture shown enlarged in the corner

/** Everything that stays the same while the zoom slider moves. spot: far | near. look: ahead | camera. */
export function previewScene(room, all, kind, { spot = 'far', look = 'ahead', seen = () => true }) {
  const { result: r, values: v } = all[kind], own = baseOf(kind) !== 'camera', base = lensOf(r, v.height), { eye } = base;
  const displays = Object.keys(all).filter(k => isDisplay(k) && all[k].result).map(k => all[k].result), flat = [eye[0], eye[2]];
  const shown = Object.keys(all).filter(k => isDisplay(k) && all[k].result && seen(k)).map(k => all[k].result);
  // Someone presenting faces the audience. Everyone else faces the display nearest to them.
  const front = p => r.faces ?? displays.map(d => d.center).sort((a, b) => Math.hypot(a[0] - p[0], a[1] - p[1]) - Math.hypot(b[0] - p[0], b[1] - p[1]))[0] ?? flat;
  const people = [...new Set(own ? [spot] : ['far', 'near'])].map(k => { const at = seatNear(room, r[`${k}At`]); return { at, headTop: v.headTop, standing: baseOf(kind) === 'prescam', toward: look === 'camera' ? flat : front(at) }; });
  return { tris: roomScene(room, { eye, people, displays: shown }), base, eye, person: people[0], headTop: v.headTop, hfov: r.hfov, eyes: v.headTop - 0.112, down: lookDown(eye, people[0].at, v.headTop) };
}
const bitmap = (bytes, w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(bytes, w, h), 0, 0); return c; };

const last = new Map(); // the newest picture of each camera, shown until the next one is ready
export const lastShot = (canvas, kind) => { const old = last.get(kind); if (old) { canvas.width = old.width; canvas.height = old.height; canvas.getContext('2d').drawImage(old, 0, 0); } last.set(kind, canvas); };

/** draft: fewer points, to keep up with a slider. range, zoom: for a camera with its own area. whole: aimed at the area instead of the person. shot: the framing wanted, outlined when the picture is wider than it. */
export function drawShot(canvas, scene, { range, zoom, whole, shot, draft, hfov: view = scene.hfov }) {
  const w = canvas.width = Math.round((canvas.clientWidth || 340) * Math.min(3, window.devicePixelRatio || 1)), h = canvas.height = Math.round(w * 9 / 16), ctx = canvas.getContext('2d');
  const hfov = range ? zoomAngle(range, zoom) : view, spot = scene.person.at, camera = range && !whole ? aimAt(scene.eye, spot, hfov, scene.headTop) : { ...scene.base, hfov };
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; const W = draft ? WIDE / 2 : WIDE, H = draft ? TALL / 2 : TALL; ctx.drawImage(bitmap(render(scene.tris, camera, W, H), W, H), 0, 0, w, h);
  if (!range) return;
  const u = w / 340, frame = pictureOf(camera, shotCorners(shot, scene.eye, spot, scene.headTop)); // u: about one screen point
  if (frame.every(p => p && Math.abs(p.x) < 0.98)) {
    ctx.setLineDash([6 * u, 4 * u]); ctx.lineWidth = 2 * u; ctx.strokeStyle = '#d0021b'; ctx.beginPath();
    for (const p of frame) ctx.lineTo(w / 2 * (1 + p.x), h / 2 - p.y * w / 2); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
  }
  // The corner shows the face at the size of real picture pixels, drawn with only the pixels the sensor has left.
  const [face] = pictureOf(camera, [[spot[0], scene.headTop - 0.115, spot[1]]]);
  if (!face) return;
  const real = realPixels(range, zoom), iw = Math.round(w * 0.3), ih = Math.round(iw * 9 / 16), sw = Math.max(8, Math.round(INSET * Math.min(1, real / OUTPUT))), sh = Math.max(5, Math.round(sw * 9 / 16));
  const small = document.createElement('canvas'), c = small.getContext('2d'); small.width = sw; small.height = sh; c.imageSmoothingQuality = 'high';
  c.drawImage(bitmap(render(scene.tris, camera, sw * 2, sh * 2, { x: face.x, y: face.y, zoom: OUTPUT / INSET }), sw * 2, sh * 2), 0, 0, sw, sh);
  const left = face.x > 0.1, x = left ? 6 * u : w - iw - 6 * u, y = 6 * u; // in the corner away from the face
  ctx.drawImage(small, x, y, iw, ih); ctx.lineWidth = 2 * u; ctx.strokeStyle = '#fff'; ctx.strokeRect(x, y, iw, ih);
  ctx.font = `600 ${11 * u}px sans-serif`; ctx.textAlign = left ? 'left' : 'right'; ctx.lineWidth = 3 * u; ctx.strokeStyle = '#000a'; ctx.fillStyle = '#fff'; ctx.lineJoin = 'round';
  const words = zoomKind(range, zoom) === 'soft' ? `Detail: ${Math.round(real * 9 / 16)}p` : 'Detail: 1080p';
  const tx = left ? x : x + iw; ctx.strokeText(words, tx, y + ih + 13 * u); ctx.fillText(words, tx, y + ih + 13 * u);
}
