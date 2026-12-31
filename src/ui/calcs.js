// The form for one calculator's inputs. Screen code.
import { inputsOf } from '../model/calc-inputs.js';
import { setCalc } from '../model/calcs.js';
import { runCalc } from '../calculators/survey-calcs.js';
import { calcText } from '../calculators/calc-text.js';
import { parseNumber } from '../model/units.js';

/** ui holds the shared screen helpers from app.js. survey() and room() return the current ones. */
export function calcForm(ui) {
  const { $, esc, dialog, lengthBoxes, readOr, actions, change, survey, room } = ui;

  /** draft: what was picked when a choice changes which inputs apply. */
  function inputs(kind, draft) {
    const s = survey(), own = draft ?? s.calcs?.[kind] ?? {}, c = runCalc(draft ? setCalc(s, kind, draft) : s, room(), kind), v = c.values;
    const shown = inputsOf(kind).filter(i => !i.hidden && (!i.when || i.when(v)));
    const more = shown.filter(i => i.advanced);
    const hint = i => (i.auto ? (own[i.key] == null ? (c.why[i.key] ? `Worked out for you: ${c.why[i.key]}.` : 'Not in the survey.') : 'Entered by you. Empty it to have it worked out.') : '');
    const field = i => {
      const id = `k-${i.key}`;
      if (i.type === 'length') return `${lengthBoxes(id, i.label, v[i.key])}${hint(i) ? `<p>${esc(hint(i))}</p>` : ''}`;
      if (i.type === 'number') return `<label class="field">${esc(i.label)}${i.unit ? ` (${esc(i.unit)})` : ''}<input id="${id}" inputmode="decimal" autocomplete="off" value="${v[i.key] ?? ''}"></label>${hint(i) ? `<p>${esc(hint(i))}</p>` : ''}`;
      const list = i.type === 'wall' ? [['', `Choose for me${own.wallId == null && c.result ? ` ${c.result.wall.label ? `(wall ${c.result.wall.label})` : ''}` : ''}`], ...room().walls.map(w => [w.id, `Wall ${w.label}`])] : i.options;
      const on = i.type === 'wall' ? own.wallId ?? '' : v[i.key];
      return `<label class="field">${esc(i.label)}<select id="${id}">${list.map(([k, t], n) => `<option value="${i.type === 'wall' ? esc(k) : n}"${k === on ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
    };
    const was = Object.fromEntries(shown.filter(i => i.type === 'length' || i.type === 'number').map(i => [i.key, v[i.key]]));
    const read = () => {
      const next = { ...own };
      for (const i of shown) {
        const id = `k-${i.key}`;
        if (i.type === 'wall') next[i.key] = $(id).value || null;
        else if (i.type === 'choice') { const x = i.options[+$(id).value][0]; next[i.key] = x === i.default ? null : x; }
        else if (i.type === 'number') {
          const text = $(id).value.replace(/,(?=\d{3})/g, '').trim(), n = text ? parseNumber(text) : null;
          if (n != null && !(n >= i.min && n <= i.max)) throw new Error(`${i.label}: enter a number from ${i.min} to ${i.max.toLocaleString('en-US')}.`);
          next[i.key] = n == null || n === i.default || (own[i.key] == null && n === was[i.key]) ? null : n;
        } else {
          const m = readOr(id, i.label.toLowerCase(), { zero: ['imageBottom', 'seatSetback', 'along', 'low', 'gap'].includes(i.key), blank: null });
          // A box left as it was shown stays tied to the survey or the default.
          next[i.key] = m == null || (own[i.key] == null && was[i.key] != null && Math.abs(m - was[i.key]) < 0.0017) ? null : m;
        }
      }
      return next;
    };
    dialog(`<h2>${esc(calcText({ kind, name: c.name, error: 'x' }).title)}</h2>${shown.filter(i => !i.advanced).map(field).join('')}${more.length ? `<details${more.some(i => own[i.key] != null) ? ' open' : ''}><summary>Advanced</summary>${more.map(field).join('')}</details>` : ''}<button type="button" id="k-reset">Reset to defaults</button>${actions()}`,
      () => change(setCalc(survey(), kind, read())));
    $('k-reset').onclick = () => inputs(kind, Object.fromEntries(inputsOf(kind).filter(i => !i.hidden).map(i => [i.key, null])));
    const again = part => { try { inputs(kind, { ...read(), ...part }); } catch (x) { $('error').textContent = x.message; } };
    for (const k of ['mount', 'tech', 'which']) if ($(`k-${k}`)) $(`k-${k}`).onchange = () => again(k === 'tech' ? { diagonalIn: null } : {});
    if ($('k-wallId')) $('k-wallId').onchange = () => again({ along: null });
  }

  return { inputs };
}
