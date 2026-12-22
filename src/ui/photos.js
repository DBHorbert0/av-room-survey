// Screen code for photos: the strips of thumbnails, adding, and the photo form.
import { addPhotos, setPhoto, removePhoto } from '../model/photos.js';
import { newId } from '../model/survey.js';
import { PIN_KINDS } from '../model/pin-kinds.js';
import { photoStore, shrink } from './photo-store.js';

export function photoViews(ui) {
  const { $, esc, dialog, actions, change, survey, say } = ui;

  // What a photo shows, as one value: 'pins/<id>', 'walls/<id>' or '' for the room in general.
  const key = p => (p.pinId ? `pins/${p.pinId}` : p.wallId ? `walls/${p.wallId}` : '');
  const target = k => (k.startsWith('pins/') ? { pinId: k.slice(5) } : k.startsWith('walls/') ? { wallId: k.slice(6) } : null);

  /** Thumbnails and an Add photo button for what `of` names. */
  function strip(of, about) {
    return `<div class="photos">${survey().photos.filter(p => key(p) === of).map(p => {
      const url = photoStore.url(p.id), name = p.caption || `Photo of ${about}`;
      return `<button class="thumb" data-photo="${esc(p.id)}" aria-label="${esc(name)}">${url ? `<img src="${url}" alt="">` : 'File missing'}</button>`;
    }).join('')}<label class="addphoto"><input type="file" accept="image/*" multiple data-photos-for="${esc(of)}" aria-label="Add photo of ${esc(about)}">Add photo</label></div>`;
  }
  function wire(box) {
    box.querySelectorAll('[data-photo]').forEach(b => { b.onclick = () => edit(b.dataset.photo); });
    box.querySelectorAll('[data-photos-for]').forEach(i => { i.onchange = () => { const files = [...i.files], of = i.dataset.photosFor; i.value = ''; add(of, files); }; });
  }

  async function add(of, files) {
    if (!files.length) return;
    const made = [], failed = [], forSurvey = survey().id;
    // One at a time: several full-size photos at once can run an iPhone out of memory.
    for (const [i, f] of files.entries()) {
      say(files.length > 1 ? `Adding photo ${i + 1} of ${files.length}` : 'Adding photo');
      try { made.push({ id: newId('photo'), takenAt: f.lastModified ? new Date(f.lastModified).toISOString() : null, ...await shrink(f) }); } catch (e) { failed.push(e.message); }
    }
    const kept = !made.length || await photoStore.put(made.map(p => [p.id, p.bytes]));
    if (survey().id !== forSurvey) return say('Another room was opened, so the photos were not added.');
    const { pinId, wallId } = target(of) ?? {}, there = survey().pins.some(p => p.id === pinId) || survey().room.walls.some(w => w.id === wallId);
    if (made.length) change(addPhotos(survey(), there ? { pinId, wallId } : null, made));
    say([made.length ? `${made.length === 1 ? 'Photo' : `${made.length} photos`} added.` : '', kept ? '' : 'This device is not keeping photos. Save the survey file before you close the page.', ...failed].filter(Boolean).join(' '));
  }

  function edit(id) {
    const s = survey(), p = s.photos.find(x => x.id === id), url = photoStore.url(id);
    if (!p) return;
    dialog(`<h2>Photo</h2>${url ? `<img class="full" src="${url}" alt="${esc(p.caption)}">` : '<p class="error">This photo\'s file is not on this device. Open the survey .zip that holds it to bring it back.</p>'}
      <label class="field">Caption<input id="h-caption" value="${esc(p.caption)}"></label>
      <label class="field">Shows<select id="h-pin"><option value="">The room in general</option>${[...s.room.walls.map(w => [`walls/${w.id}`, `Wall ${w.label}`]), ...s.pins.map(x => [`pins/${x.id}`, `${x.label} ${PIN_KINDS[x.kind].name}`])].map(([k, t]) => `<option value="${esc(k)}"${k === key(p) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <button type="button" id="h-remove" class="danger">Remove photo</button>${actions()}`,
    () => change(setPhoto(survey(), id, { caption: $('h-caption').value.trim(), of: target($('h-pin').value) })));
    $('h-remove').onclick = () => { $('dialog').close(); change(removePhoto(survey(), id), 'Photo removed. Undo brings it back.'); };
  }
  return { strip, wire, edit };
}
