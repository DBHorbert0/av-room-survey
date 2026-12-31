import test from 'node:test';
import assert from 'node:assert/strict';
import { shotFrame, zoomRange, zoomAngle, angleZoom, realPixels, zoomKind, checkShot } from '../src/calculators/shots.js';
const FT = 0.3048, near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test('zoom matches two published cameras', () => {
  near(zoomAngle(zoomRange({ wide: 72.5, optical: 12 }), 12), 6.9, 0.15); near(zoomAngle(zoomRange({ wide: 60.7, optical: 20 }), 20), 3.36, 0.02);
  const t = zoomRange({ wide: 72.5, optical: 12, tele: 6.9 }); near(zoomAngle(t, t.optical), 6.9, 1e-9); near(angleZoom(t, 72.5), 1, 1e-9);
  assert.throws(() => zoomRange({ wide: 60, optical: 2, tele: 70 }));
});
test('shots: 2 ft 3 in and 7 ft tall, for a 6 ft person', () => {
  const m = shotFrame('medium', 4.75 * FT), f = shotFrame('full', 6 * FT); near((m.top - m.bottom) / FT, 2.25, 1e-9); near(m.top / FT, 5, 1e-9); near((f.top - f.bottom) / FT, 7, 1e-9); near(f.width / FT, 12.444, 0.001);
});
test('a 4K sensor gives 2x digital zoom at 1080p, not 4x', () => {
  const k = zoomRange({ wide: 80, optical: 1, sensor: 3840 }), h = zoomRange({ wide: 80, optical: 1 });
  assert.equal(k.digital, 2); assert.equal(h.digital, 1); assert.equal(realPixels(k, 2), 1920); assert.equal(realPixels(k, 4), 960);
  assert.deepEqual([1, 2, 3].map(z => zoomKind(k, z)), ['optical', 'digital', 'soft']); assert.equal(zoomKind(h, 1.5), 'soft');
});
test('reach at lens height: 2.4 ft on a fixed 80 degree lens, 33 ft at 6.9 degrees, 68 ft at 3.36', () => {
  const at = o => checkShot(zoomRange(o), 'medium', 4.75 * FT, { near: 1, far: 9, lens: 3.875 * FT }).reach / FT;
  near(at({ wide: 80, optical: 1 }), 2.4, 0.03); near(at({ wide: 80, optical: 1, sensor: 3840 }), 4.8, 0.05); near(at({ wide: 72.5, optical: 12, tele: 6.9 }), 33, 0.3); near(at({ wide: 60.7, optical: 20, tele: 3.36 }), 68, 0.3);
  const c = checkShot(zoomRange({ wide: 80, optical: 12 }), 'full', 6 * FT, { near: 5 * FT, far: 20 * FT, lens: 3 * FT }); assert.ok(!c.fits && !c.ok && c.how === 'optical'); near(c.closest / FT, 7.4, 0.05);
});
