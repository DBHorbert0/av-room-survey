// Screen code for the calculators: result cards, the input form, and drawing the listening area.
import { CALC_INPUTS } from '../model/calc-inputs.js';
import { setCalc, setInReport, setArea, areaSize, simplify } from '../model/calcs.js';
import { runCalc } from '../calculators/survey-calcs.js';
import { calcText } from '../calculators/calc-text.js';
import { coverageSheet, drawCoverage } from '../drawing/coverage.js';
import { Sheet } from '../drawing/sheet.js';
import { toSvg } from '../drawing/render.js';
import { formatArea, formatFtIn } from '../model/units.js';

/** ui holds the shared screen helpers from app.js. survey() and room() return the current ones. */
export function calcViews(ui) {
  const { $, esc, dialog, lengthBoxes, readOr, actions, change, survey, room } = ui;

  function draw(box) {
    if (document.body.dataset.view !== 'calcs') { box.innerHTML = ''; return; } // worked out only when shown
    const s = survey(), r = room(), area = r.listeningArea, open = new Set([...box.querySelectorAll('details[open]')].map(d => d.dataset.more));
    box.innerHTML = `<div class="calc"><h3>Listening and seating area</h3><p>${area ? `Drawn on the plan, about ${esc(formatArea(areaSize(area)))}.` : 'Not drawn yet, so the calculators use the whole room. Circle where people sit to get closer results.'}</p>
      <div class="tools small"><button id="c-draw" class="main">${area ? 'Draw it again' : 'Circle the area'}</button>${area ? '<button id="c-clear">Use the whole room</button>' : ''}</div></div>${Object.keys(CALC_INPUTS).map(kind => {
        const c = runCalc(s, r, kind), t = calcText(c), plan = !t.error && (kind !== 'table' || c.result.spots);
        return `<div class="calc"><h3>${esc(t.title)}</h3>${t.error ? `<p class="bad">${esc(t.error)}</p>` : `<p class="big">${esc(t.headline)}</p>${plan ? toSvg(coverageSheet(r, c)) : ''}
          <dl>${t.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
          ${t.warnings.length ? `<ul class="bad">${t.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
          ${kind === 'display' ? `<details data-more="others"${open.has('others') ? ' open' : ''}><summary>Compare all methods</summary><dl>${c.result.others.map(o => `<dt>${esc(o.name)}</dt><dd>${Math.round(o.diagonal / 0.0254)}" minimum${o.classIn ? `, ${o.classIn}" panel` : ', larger than a 110" panel'}</dd>`).join('')}</dl></details>` : ''}
          <details data-more="${kind}"${open.has(kind) ? ' open' : ''}><summary>Assumptions</summary><ul>${t.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></details>`}
          <div class="tools small"><button data-inputs="${kind}">Change inputs</button><label class="tick"><input type="checkbox" data-print="${kind}"${s.calcs?.report?.includes(kind) ? ' checked' : ''}> Print in the report</label></div></div>`;
      }).join('')}`;
    $('c-draw').onclick = drawArea;
    if (area) $('c-clear').onclick = () => change(setArea(survey(), room(), null), 'The calculators now use the whole room. Undo brings the area back.');
    box.querySelectorAll('[data-inputs]').forEach(b => { b.onclick = () => inputs(b.dataset.inputs); });
    box.querySelectorAll('[data-print]').forEach(b => { b.onchange = () => change(setInReport(survey(), b.dataset.print, b.checked)); });
  }

  /** draft: what was picked when a choice changes which inputs apply. */
  function inputs(kind, draft) {
    const s = survey(), own = draft ?? s.calcs?.[kind] ?? {}, c = runCalc(draft ? setCalc(s, kind, draft) : s, room(), kind), v = c.values;
    const shown = CALC_INPUTS[kind].filter(i => !i.when || i.when(v));
    const more = shown.filter(i => i.advanced);
    const hint = i => (i.auto ? (own[i.key] == null ? (c.why[i.key] ? `From the survey: ${c.why[i.key]}.` : 'Not in the survey.') : 'Entered by you. Empty it to use the survey.') : '');
    const field = i => {
      const id = `k-${i.key}`;
      if (i.type === 'length') return `${lengthBoxes(id, i.label, v[i.key])}${hint(i) ? `<p>${esc(hint(i))}</p>` : ''}`;
      const list = i.type === 'wall' ? [['', `Choose for me${own.wallId == null && c.result ? ` (wall ${c.result.wall.label})` : ''}`], ...room().walls.map(w => [w.id, `Wall ${w.label}`])] : i.options;
      const on = i.type === 'wall' ? own.wallId ?? '' : v[i.key];
      return `<label class="field">${esc(i.label)}<select id="${id}">${list.map(([k, t], n) => `<option value="${i.type === 'wall' ? esc(k) : n}"${k === on ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    };
    const was = Object.fromEntries(shown.filter(i => i.type === 'length').map(i => [i.key, v[i.key]]));
    const read = () => {
      const next = { ...own };
      for (const i of shown) {
        const id = `k-${i.key}`;
        if (i.type === 'wall') next[i.key] = $(id).value || null;
        else if (i.type === 'choice') { const x = i.options[+$(id).value][0]; next[i.key] = x === i.default ? null : x; }
        else {
          const m = readOr(id, i.label.toLowerCase(), { zero: ['imageBottom', 'seatSetback', 'along', 'low'].includes(i.key), blank: null });
          // A box left as it was shown stays tied to the survey or the default.
          next[i.key] = m == null || (own[i.key] == null && was[i.key] != null && Math.abs(m - was[i.key]) < 0.0017) ? null : m;
        }
      }
      return next;
    };
    dialog(`<h2>${esc(calcText({ kind, error: 'x' }).title)}</h2>${shown.filter(i => !i.advanced).map(field).join('')}${more.length ? `<details${more.some(i => own[i.key] != null) ? ' open' : ''}><summary>Advanced</summary>${more.map(field).join('')}</details>` : ''}<button type="button" id="k-reset">Reset to defaults</button>${actions()}`,
      () => change(setCalc(survey(), kind, read())));
    $('k-reset').onclick = () => inputs(kind, Object.fromEntries(CALC_INPUTS[kind].map(i => [i.key, null])));
    const again = part => { try { inputs(kind, { ...read(), ...part }); } catch (x) { $('error').textContent = x.message; } };
    if ($('k-method')) $('k-method').onchange = () => again();
    if ($('k-wallId')) $('k-wallId').onchange = () => again({ along: null });
  }

  function drawArea() {
    const r = room(), b = r.bounds, wide = Math.max(b.maxX - b.minX, 1), deep = Math.max(b.maxZ - b.minZ, 1);
    const size = { w: 640, h: Math.min(640, Math.max(300, 600 * deep / wide)) }, sheet = new Sheet(size, 'Floor plan to draw on');
    const { P, k } = drawCoverage(sheet, { x: 0, y: 0, ...size }, { ...r, listeningArea: null }, null), zero = P([0, 0]);
    let points = null, line = null;
    dialog(`<h2>Circle the listening area</h2><p id="pad-note">Draw one loop around where people sit or listen, with a finger or Pencil. Draw again to replace it.</p>${toSvg(sheet)}${actions('Use this area')}`, () => {
      if (!points) throw new Error('Draw a loop around the area first.');
      change(setArea(survey(), room(), points), 'Area saved. The calculators now use it.');
    });
    $('dialog').className = 'wide';
    const svg = $('dialog').querySelector('svg');
    svg.id = 'pad';
    const shape = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    for (const [a, x] of Object.entries({ fill: '#ffd21f66', stroke: '#a07800', 'stroke-width': 3, 'stroke-linejoin': 'round' })) shape.setAttribute(a, x);
    svg.append(shape);
    const show = list => shape.setAttribute('points', list.map(p => P(p).join(',')).join(' '));
    if (r.listeningArea) show(r.listeningArea);
    const at = e => { const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()); return [(q.x - zero[0]) / k, (q.y - zero[1]) / k]; };
    let finger = null;
    svg.onpointerdown = e => { if (finger != null) return; e.preventDefault(); finger = e.pointerId; try { svg.setPointerCapture(finger); } catch { /* still works without */ } line = [at(e)]; show(line); };
    svg.onpointermove = e => {
      if (e.pointerId !== finger) return;
      const p = at(e), q = line.at(-1);
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.03) { line.push(p); show(line); }
    };
    const end = e => {
      if (e.pointerId !== finger) return;
      finger = null;
      const loop = line.length > 3 ? simplify(line, 0.04) : line, ok = loop.length > 2 && areaSize(loop) > 0.5;
      if (ok) points = loop;
      if (points) show(points); else shape.setAttribute('points', '');
      $('pad-note').textContent = ok ? `About ${formatArea(areaSize(points))}, ${formatFtIn(span(points, 0))} x ${formatFtIn(span(points, 1))} overall. Draw again to replace it.` : 'That was too small. Draw one loop around the area.';
      $('error').textContent = '';
    };
    svg.onpointerup = end; svg.onpointercancel = end;
  }
  const span = (pts, i) => Math.max(...pts.map(p => p[i])) - Math.min(...pts.map(p => p[i]));
  return { draw };
}
