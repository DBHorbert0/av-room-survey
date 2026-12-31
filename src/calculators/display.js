// Display size. Meters in, meters out. No interface code.
//
// SOURCES
//  [A] AVIXA CTS-Prep Workshop 1 slides (AVIXA, 2020), citing V202.01:2016 (DISCAS). Prints the ADM
//      formula FV = IH / IR x 3438, and the answers (not the formula) for BDM and Closest Viewer.
//  [B] AVIXA "Learn more about display size" page: Acuity Factor 200 (BDM), 3438 (ADM), and a
//      table of viewing ratio against %element height that equals ratio / 200 at each band's top.
//  [D] 4/6/8 rule: Epson "Display Size Matters" white paper (PKE Consulting, 2015) and level3av.com.
//  [E] Desktop equivalent: the same white paper. A room display should look as large as a 21 in monitor
//      at 28 in, and never smaller than an 18 in one. Epson sells projectors, which this rule favors.
//  [F] Screen diagonal = room depth / 2: legrandscreencalculator.com (Da-Lite). For 16:9 that is 4.1x image height.
//  [C] risertools.com and thewestwas.one: print FV = IH x %EH x 200 and closest viewer 1.732 x IH.
// STATUS
//  The standard's text was not available. AVIXA now lists a 2026 edition; only the 2016 edition's
//  examples were checked. The BDM and Closest Viewer formulas are confirmed by matching AVIXA's
//  published answers, not by reading them in the standard.
import { rad, deg, requirePositive } from './units.js';

export const ACUITY_BDM = 200;
export const ACUITY_ADM = 3438;
export const DEFAULTS = Object.freeze({
  elementHeightPct: 3, // [A] starting point, range 2 to 4
  aspect: 16 / 9,
  verticalPixels: 2160,
  maxVerticalAngle: 30, // [A] eye level to top of image
  maxHorizontalAngle: 60, // [A] from perpendicular at the opposite edge
});
// Assumption: common flat panel classes. Not from a standard; edit freely.
export const COMMON_DIAGONALS_IN = Object.freeze([43, 50, 55, 65, 75, 86, 98, 110]);

/** Every method sets a smallest image height in proportion to the farthest viewer's distance. */
export const METHODS = Object.freeze({
  ratio: { name: '4/6/8 rule', basis: 'Industry rule of thumb, not a standard' },
  bdm: { name: 'DISCAS, basic (text height)', basis: 'AVIXA V202.01:2016 method, checked against its published examples' },
  adm: { name: 'DISCAS, analytical (pixel detail)', basis: 'AVIXA V202.01:2016 method, checked against its published examples' },
  desktop: { name: 'Desktop equivalent', basis: 'Vendor white paper (Epson, 2015), not a standard' },
  legrand: { name: 'Legrand (half the room depth)', basis: 'Rule used by Legrand\'s Da-Lite screen calculator, not a standard. It works from room depth, not the farthest seat' },
});
export const DESKTOP_DISTANCE = 28 * 0.0254; // [E]
export function heightPerDistance({
  mode, ratio = 6, elementHeightPct = DEFAULTS.elementHeightPct, verticalPixels = DEFAULTS.verticalPixels,
  desktopIn = 21, aspect = DEFAULTS.aspect,
}) {
  requirePositive({ ratio, elementHeightPct, verticalPixels, desktopIn, aspect });
  switch (mode) {
    case 'ratio': return 1 / ratio;
    case 'bdm': return 1 / (ACUITY_BDM * (elementHeightPct / 100));
    case 'adm': return verticalPixels / ACUITY_ADM;
    case 'desktop': return imageFromDiagonal(desktopIn * 0.0254).height / DESKTOP_DISTANCE; // a 16:9 monitor
    case 'legrand': return 1 / (2 * Math.hypot(1, aspect)); // for each meter of room depth
    default: throw new RangeError('unknown display method');
  }
}

/** Basic decision making: smallest image height for the farthest viewer. */
export function bdmImageHeight({ farthestViewer, elementHeightPct = DEFAULTS.elementHeightPct }) {
  requirePositive({ farthestViewer, elementHeightPct });
  return farthestViewer / (ACUITY_BDM * (elementHeightPct / 100));
}
export function bdmFarthestViewer({ imageHeight, elementHeightPct = DEFAULTS.elementHeightPct }) {
  requirePositive({ imageHeight, elementHeightPct });
  return imageHeight * ACUITY_BDM * (elementHeightPct / 100);
}
/** Analytical decision making: smallest image height at which single pixels resolve. */
export function admImageHeight({ farthestViewer, verticalPixels = DEFAULTS.verticalPixels }) {
  requirePositive({ farthestViewer, verticalPixels });
  return (farthestViewer * verticalPixels) / ACUITY_ADM;
}
export function admFarthestViewer({ imageHeight, verticalPixels = DEFAULTS.verticalPixels }) {
  requirePositive({ imageHeight, verticalPixels });
  return (imageHeight / verticalPixels) * ACUITY_ADM;
}

export function imageFromHeight(height, aspect = DEFAULTS.aspect) {
  requirePositive({ height, aspect });
  return { height, width: height * aspect, diagonal: height * Math.hypot(1, aspect) };
}
export function imageFromDiagonal(diagonal, aspect = DEFAULTS.aspect) {
  requirePositive({ diagonal, aspect });
  return imageFromHeight(diagonal / Math.hypot(1, aspect), aspect);
}

/** Closest viewer from the 30 degree rule. Eye level defaults to the bottom of the image, as in [A]. */
export function closestViewer({ imageHeight, imageBottom = 0, eyeHeight = imageBottom, maxAngle = DEFAULTS.maxVerticalAngle }) {
  requirePositive({ imageHeight, maxAngle });
  return Math.max(0, imageBottom + imageHeight - eyeHeight) / Math.tan(rad(maxAngle));
}

/** Angle at one seat, measured from the perpendicular at the image edge farthest from it. */
export function horizontalViewingAngle({ imageWidth, distance, offset = 0 }) {
  requirePositive({ imageWidth, distance });
  return deg(Math.atan((Math.abs(offset) + imageWidth / 2) / distance));
}

/**
 * Checks seats against a display. seats: [{ side, out }] in meters from the image center, along the wall
 * and out from it. -> the widest viewing angle, the nearest seat, and the share of seats inside each limit.
 */
export function checkSeats({ seats, imageWidth, closest, maxAngle = DEFAULTS.maxHorizontalAngle }) {
  const front = seats.filter((p) => p.out > 0.01);
  if (!front.length) return null;
  const angles = front.map((p) => horizontalViewingAngle({ imageWidth, distance: p.out, offset: p.side }));
  const near = Math.min(...front.map((p) => p.out)), share = (list) => list.filter(Boolean).length / seats.length;
  return {
    widestAngle: Math.max(...angles), nearest: near,
    sideShare: share(angles.map((a) => a <= maxAngle + 0.01)), nearShare: share(front.map((p) => p.out >= closest - 0.005)),
    behind: seats.length - front.length,
  };
}

export function sizeDisplay({
  mode = 'bdm', farthestViewer, ratio, desktopIn, panelIn = null, elementHeightPct = DEFAULTS.elementHeightPct,
  verticalPixels = DEFAULTS.verticalPixels, aspect = DEFAULTS.aspect,
  imageBottom = 0, eyeHeight = imageBottom, diagonalsIn = COMMON_DIAGONALS_IN,
}) {
  requirePositive({ farthestViewer });
  const factor = heightPerDistance({ mode, ratio, elementHeightPct, verticalPixels, desktopIn, aspect }), height = farthestViewer * factor;
  const minimum = imageFromHeight(height, aspect);
  // Panels are sold by rounded class, so allow half an inch of diagonal.
  const classIn = [...diagonalsIn].sort((a, b) => a - b).find((d) => d + 0.5 >= minimum.diagonal / 0.0254) ?? null;
  const used = panelIn ?? classIn; // a panel picked by hand is checked, not resized
  const chosen = used === null ? minimum : imageFromDiagonal(used * 0.0254, aspect);
  const warnings = [];
  if (mode === 'bdm' && (elementHeightPct < 2 || elementHeightPct > 4)) warnings.push('Element height is outside the 2 to 4% range AVIXA teaches.');
  if (classIn === null) warnings.push('Larger than the common flat panel classes listed. Consider projection, LED or repeater displays.');
  return {
    mode, minimum, classIn, chosen, usedIn: used, bigEnough: chosen.height * 1.001 + 0.0063 >= height, farthestForChosen: chosen.height / factor,
    closestViewer: closestViewer({ imageHeight: chosen.height, imageBottom, eyeHeight }),
    warnings,
  };
}

/** How far p on the plan is from this display, as a share of how far its method lets people sit. Infinity behind it or past the side angle checkSeats uses. */
export function viewStretch(r, p) {
  const d = [p[0] - r.center[0], p[1] - r.center[1]], side = d[0] * r.wall.u[0] + d[1] * r.wall.u[1], out = -(d[0] * r.wall.out[0] + d[1] * r.wall.out[1]);
  if (out < 0.01 || horizontalViewingAngle({ imageWidth: r.chosen.width, distance: out, offset: side }) > DEFAULTS.maxHorizontalAngle + 0.01) return Infinity;
  return (r.mode === 'legrand' ? out : Math.hypot(side, out)) / r.farthestForChosen;
}
/** Can someone at p on the plan read this display? Within reach by its own method, in front of it, and inside the side angle. */
export const inView = (r, p) => viewStretch(r, p) * r.farthestForChosen <= r.farthestForChosen * 1.01 + 0.02;
/**
 * The part of the plan in front of a display between two distances from it, inside the side angle. A closed ring of plan points.
 * to(p, d): how far the room goes from p in direction d. depth: distances are square to the display, not from its center.
 * corners: points where the room's outline bends, so the ring follows it exactly.
 */
export function viewBand(r, near, far, to, depth = false, corners = []) {
  const most = DEFAULTS.maxHorizontalAngle, tip = r.chosen.width / 2 / Math.tan(rad(most)); // where the two side limits meet, half its width out along the 60 degree lines
  const from = [0, 1].map(k => r.center[k] - r.wall.out[k] * tip), outer = [], inner = [];
  const turns = corners.flatMap(p => { const d = [p[0] - from[0], p[1] - from[1]], t = deg(Math.atan2(d[0] * r.wall.u[0] + d[1] * r.wall.u[1], -(d[0] * r.wall.out[0] + d[1] * r.wall.out[1]))); return [t - 0.01, t + 0.01].filter(x => Math.abs(x) < most); });
  for (const a of [...Array.from({ length: most + 1 }, (_, i) => 2 * i - most), ...turns].sort((p, q) => p - q)) {
    const c = Math.cos(rad(a)), n = Math.sin(rad(a)), d = [0, 1].map(k => r.wall.u[k] * n - r.wall.out[k] * c), stop = to(from, d);
    const at = reach => Math.min(stop, reach <= tip ? 0 : depth ? (reach - tip) / c : -tip * c + Math.sqrt(Math.max(0, reach ** 2 - (tip * n) ** 2)));
    const [p, q] = [at(far), at(near)];
    outer.push([from[0] + d[0] * p, from[1] + d[1] * p]); inner.unshift([from[0] + d[0] * q, from[1] + d[1] * q]);
  }
  return near <= tip ? [from, ...outer] : [...outer, ...inner];
}
