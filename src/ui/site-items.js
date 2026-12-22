// Screen code for site items: the list beside the drawings and the add/edit form.
import { PIN_KINDS, PIN_PLACES } from '../model/pin-kinds.js';
import { savePin, removePin, setNoneFound, kindStatus, resolvePins, pinLocation } from '../model/pins.js';
import { valueOf } from '../model/dimension.js';
import { dimText } from '../drawing/drawings.js';

/** ui holds the shared screen helpers from app.js. survey() and room() return the current ones. */
export function siteItems(ui) {
  const { $, esc, photos, dialog, lengthBoxes, readOr, actions, measured, change, survey, room } = ui;

  function draw(box) {
    const s = survey(), pins = resolvePins(s, room());
    box.innerHTML = `<p>Record what you find on site. It goes in the survey report.</p><h3>Room photos</h3>${photos.strip('', 'the room')}${s.room.walls.filter(w => s.photos.some(p => p.wallId === w.id)).map(w => `<h4>Wall ${esc(w.label)}</h4>${photos.strip(`walls/${w.id}`, `wall ${w.label}`)}`).join('')}${Object.entries(PIN_KINDS).map(([kind, { name }]) => {
      const st = kindStatus(s, kind);
      return `<h3>${esc(name)}</h3>${pins.filter(p => p.kind === kind).map(p => `<button class="pin" data-ref="pins/${esc(p.id)}"><b>${esc(p.label)}</b><span>${esc(pinLocation(p, dimText))}${p.details ? `<br><small>${esc(p.details)}</small>` : ''}${p.problem ? `<br><small class="danger">${esc(p.problem)}</small>` : ''}</span>${p.followUp ? '<i class="danger">Follow up</i>' : ''}</button>${photos.strip(`pins/${p.id}`, p.label)}`).join('')}
        <div class="tools small"><button data-add="${kind}">Add ${esc(name.toLowerCase())}</button>${st === 'recorded' ? '' : `<label class="tick"><input type="checkbox" data-none="${kind}"${st === 'none' ? ' checked' : ''}> Looked, none found</label>`}</div>`;
    }).join('')}`;
    photos.wire(box);
    box.querySelectorAll('[data-add]').forEach(b => { b.onclick = () => edit(null, { kind: b.dataset.add }); });
    box.querySelectorAll('[data-none]').forEach(b => { b.onchange = () => change(setNoneFound(survey(), b.dataset.none, b.checked)); });
  }

  /** draft carries what was typed when a choice at the top redraws the form. */
  function edit(id, draft) {
    const s = survey(), pin = s.pins.find(p => p.id === id), walls = s.room.walls;
    if (id && !pin) return;
    const v = draft ?? { ...pin, along: valueOf(pin.along), away: valueOf(pin.away), height: valueOf(pin.height), verified: pin.along.verified || pin.height.verified || pin.away.verified };
    const kind = v.kind, place = v.place ?? PIN_KINDS[kind].place, onWall = place !== 'room';
    const options = (list, on) => list.map(([k, t]) => `<option value="${esc(k)}"${k === on ? ' selected' : ''}>${esc(t)}</option>`).join('');
    const boxes = [
      ...(onWall ? [['along', place === 'wall' ? 'From left corner to item' : 'Along the wall, from its left corner']] : []),
      ...(place === 'floor' || place === 'ceiling' ? [['away', 'Out from the wall']] : []),
      ...(place === 'floor' ? [] : [['height', 'Height above floor']]),
    ];
    const read = () => ({
      kind: $('p-kind').value, place: $('p-place').value, wallId: $('p-wall')?.value ?? v.wallId, details: $('p-details').value,
      followUp: $('p-follow').checked, verified: $('f-verified').checked,
      ...Object.fromEntries(['along', 'away', 'height'].map(k => [k, boxes.some(b => b[0] === k) ? readOr(`p-${k}`, boxes.find(b => b[0] === k)[1].toLowerCase(), { zero: true, blank: null }) : v[k] ?? null])),
    });
    dialog(`<h2>${pin ? `Edit ${esc(pin.label)}` : 'Add site item'}</h2>
      <label class="field">What<select id="p-kind">${options(Object.entries(PIN_KINDS).map(([k, x]) => [k, x.name]), kind)}</select></label>
      <label class="field">Where<select id="p-place">${options(Object.entries(PIN_PLACES), place)}</select></label>
      ${onWall ? `<label class="field">${place === 'wall' ? 'Wall' : 'Measured from wall'}<select id="p-wall">${options(walls.map(w => [w.id, `Wall ${w.label}`]), v.wallId)}</select></label><p>Left is your left when you face the wall from inside. Leave a length empty if you did not measure it.</p>` : ''}
      ${boxes.map(([k, t]) => lengthBoxes(`p-${k}`, t, v[k])).join('')}
      <label class="field">Details<textarea id="p-details" rows="3" placeholder="${esc(PIN_KINDS[kind].hint)}">${esc(v.details)}</textarea></label>
      <label class="tick"><input type="checkbox" id="p-follow"${v.followUp ? ' checked' : ''}> Needs follow-up before design</label>${measured(v.verified ?? true)}
      ${pin ? `<button type="button" id="p-remove" class="danger">Remove ${esc(pin.label)}</button>` : ''}${actions(pin ? 'Save' : 'Add item')}`, () => {
      const next = read();
      change(savePin(survey(), id, { ...next, details: next.details.trim() }));
    });
    const redraw = part => { try { edit(id, { ...read(), ...part }); } catch (x) { $('error').textContent = x.message; $('p-kind').value = kind; $('p-place').value = place; } };
    // A new kind brings its usual place, unless a place was already picked by hand.
    $('p-kind').onchange = e => { const k = e.target.value; redraw({ kind: k, ...(pin || v.picked ? { picked: v.picked } : { place: PIN_KINDS[k].place }) }); };
    $('p-place').onchange = e => redraw({ place: e.target.value, picked: true });
    if (pin) $('p-remove').onclick = () => { $('dialog').close(); change(removePin(survey(), id), `${pin.label} removed. Undo brings it back.`); };
  }
  return { draw, edit };
}
