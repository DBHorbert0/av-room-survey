// SAMPLE ROOM. Invented for testing; it is not a real place or a real scan.
// An L-shaped training room about 28' x 22' with small scan-like errors.
import { buildSurvey, setDim, addMeasurement } from '../model/survey.js';
import { savePin, setNoneFound } from '../model/pins.js';
import { M_PER_FT as FT, M_PER_IN as IN } from '../model/units.js';

export function sampleSurvey() {
  const ft = (f, i = 0) => f * FT + i * IN, H = ft(9, 6);
  const corners = [[0, 0], [28, 0], [28, 22], [10, 22], [10, 16], [0, 16]].map(p => p.map(v => v * FT));
  const drift = [0.021, -0.012, 0.017, -0.009, 0.014, -0.019];
  const names = ['north', 'east', 'south', 'jog', 'south-west', 'west'];
  const walls = corners.map((a, i) => {
    const b = corners[(i + 1) % 6], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { id: `sample-${names[i]}`, center: [(a[0] + b[0]) / 2, H / 2, (a[1] + b[1]) / 2], axis: [(b[0] - a[0]) / L, (b[1] - a[1]) / L], width: L + drift[i], height: H, confidence: 'high' };
  });
  const on = (wall, kind, from, width, height, sill = 0) => {
    const w = walls[wall], a = corners[wall], t = from + width / 2;
    return { kind, wallId: w.id, center: [a[0] + w.axis[0] * t, sill + height / 2, a[1] + w.axis[1] * t], width, height };
  };
  const thing = (kind, x, z, w, d, h, bottom = 0, axis = [1, 0], label) => ({ kind, label, center: [ft(x), bottom + h / 2, ft(z)], axis, width: w, depth: d, height: h });
  let s = buildSurvey({
    walls,
    openings: [
      on(1, 'window', ft(3), ft(5), ft(5), ft(2, 6)), on(1, 'window', ft(12), ft(5), ft(5), ft(2, 6)),
      on(2, 'door', ft(1, 6), ft(6), ft(7)), on(5, 'opening', ft(4), ft(5), ft(8)),
    ],
    objects: [
      thing('television', 14, 0.17, ft(5, 5), ft(0, 4), ft(3, 1), ft(3, 4), [1, 0], 'Existing display'),
      thing('storage', 14, 1, ft(6), ft(1, 8), ft(2, 6), 0, [1, 0], 'Credenza'),
      thing('table', 14, 6.5, ft(12), ft(2), ft(2, 5)), thing('table', 14, 11, ft(12), ft(2), ft(2, 5)),
      thing('table', 19, 15.5, ft(12), ft(2), ft(2, 5)),
    ],
    info: { roomName: 'Sample training room', client: 'Sample client', site: 'Invented for testing' },
    source: { kind: 'sample', label: 'Sample data' },
  });
  s = setDim(s, 'walls/sample-north/width', { override: ft(28, 1.5), verified: true });
  s = setDim(s, 'room/ceilingHeight', { override: ft(9, 5.5), verified: true });
  s = setDim(s, `openings/${s.room.openings.find(o => o.kind === 'door').id}/width`, { verified: true });
  s = addMeasurement(s, 'Display wall to first table', ft(5, 6));
  const pin = (kind, place, wall, along, more) => { s = savePin(s, null, { kind, place, wallId: wall && `sample-${wall}`, along, ...more }); };
  pin('power', 'wall', 'north', ft(12, 8), { height: ft(5), verified: true, details: 'Duplex behind the existing display, 120 V. Shares a circuit with the east wall.', followUp: true });
  pin('power', 'wall', 'east', ft(10), { height: ft(1, 6), details: 'Duplex, 120 V.' });
  pin('data', 'wall', 'north', ft(13, 4), { height: ft(5), verified: true, details: 'Two ports, labeled 2-114A and 2-114B.' });
  pin('data', 'wall', 'west', null, { details: 'One port seen low on this wall. Not labeled.', followUp: true });
  pin('floorbox', 'floor', 'north', ft(14), { away: ft(11), details: 'Four-gang box with two duplex outlets and one empty bay.' });
  pin('display', 'wall', 'north', ft(14), { height: ft(4, 10), details: '75 in. display on a tilt mount. To be removed.' });
  pin('audio', 'ceiling', 'north', ft(7), { away: ft(7), details: 'Ceiling speaker, 70 V. Model not visible.' });
  pin('audio', 'ceiling', 'north', ft(21), { away: ft(7), details: 'Ceiling speaker, 70 V. Model not visible.' });
  pin('ceiling', 'room', null, null, { height: ft(9, 5.5), verified: true, details: '2 x 2 ft lay-in tile. About 14 in. clear above the grid.' });
  pin('noise', 'ceiling', 'north', ft(23), { away: ft(15), details: 'Supply diffuser, clearly heard at the back tables.', followUp: true });
  pin('glare', 'wall', 'east', ft(5, 6), { details: 'Afternoon sun reaches the display wall. Manual roller shades.' });
  return setNoneFound(s, 'rack', true);
}
