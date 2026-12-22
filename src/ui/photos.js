// Screen code for photos: the strips of thumbnails, adding, and the photo form.
import { addPhotos, setPhoto, removePhoto } from '../model/photos.js';
import { newId } from '../model/survey.js';
import { PIN_KINDS } from '../model/pin-kinds.js';
import { photoStore, shrink } from './photo-store.js';

export function photoViews(ui) {
  const { $, esc, dialog, actions, change, survey, say } = ui;

  /** Thumbnails and an Add photo button for one site item, or for the room when pinId is ''. */
  function strip(pinId, about) {
    return `<div class="photos">${survey().photos.filter(p => (p.pinId ?? '') === pinId).map(p => {
      const url = photoStore.url(p.id), name = p.caption || `Photo of ${about}`;
      return `<button class="thumb" data-photo="${esc(p.id)}" aria-label="${esc(name)}">${url ? `<img src="${url}" alt="">` : 'File missing'}</button>`;
    }).join('')}<label class="addphoto"><input type="file" accept="image/*" multiple data-photos-for="${esc(pinId)}" aria-label="Add photo of ${esc(about)}">Add photo</label></div>`;
  }
  function wire(box) {
    box.querySelectorAll('[data-photo]').forEach(b => { b.onclick = () => edit(b.dataset.photo); });
    box.querySelectorAll('[data-photos-for]').forEach(i => { i.onchange = () => { const files = [...i.files], pinId = i.dataset.photosFor; i.value = ''; add(pinId || null, files); }; });
  }

  async function add(pinId, files) {
    if (!files.length) return;
    const made = [], failed = [], forSurvey = survey().id;
    // One at a time: several full-size photos at once can run an iPhone out of memory.
    for (const [i, f] of files.entries()) {
      say(files.length > 1 ? `Adding photo ${i + 1} of ${files.length}` : 'Adding photo');
      try { made.push({ id: newId('photo'), takenAt: f.lastModified ? new Date(f.lastModified).toISOString() : null, ...await shrink(f) }); } catch (e) { failed.push(e.message); }
    }
    const kept = !made.length || await photoStore.put(made.map(p => [p.id, p.bytes]));
    if (survey().id !== forSurvey) return say('Another room was opened, so the photos were not added.');
    const owner = survey().pins.some(p => p.id === pinId) ? pinId : null;
    if (made.length) change(addPhotos(survey(), owner, made));
    say([made.length ? `${made.length === 1 ? 'Photo' : `${made.length} photos`} added.` : '', kept ? '' : 'This device is not keeping photos. Save the survey file before you close the page.', ...failed].filter(Boolean).join(' '));
  }

  function edit(id) {
    const s = survey(), p = s.photos.find(x => x.id === id), url = photoStore.url(id);
    if (!p) return;
    dialog(`<h2>Photo</h2>${url ? `<img class="full" src="${url}" alt="${esc(p.caption)}">` : '<p class="error">This photo\'s file is not on this device. Open the survey .zip that holds it to bring it back.</p>'}
      <label class="field">Caption<input id="h-caption" value="${esc(p.caption)}"></label>
      <label class="field">Shows<select id="h-pin"><option value="">The room in general</option>${s.pins.map(x => `<option value="${esc(x.id)}"${x.id === p.pinId ? ' selected' : ''}>${esc(`${x.label} ${PIN_KINDS[x.kind].name}`)}</option>`).join('')}</select></label>
      <button type="button" id="h-remove" class="danger">Remove photo</button>${actions()}`,
    () => change(setPhoto(survey(), id, { caption: $('h-caption').value.trim(), pinId: $('h-pin').value || null })));
    $('h-remove').onclick = () => { $('dialog').close(); change(removePhoto(survey(), id), 'Photo removed. Undo brings it back.'); };
  }
  return { strip, wire, edit };
}
