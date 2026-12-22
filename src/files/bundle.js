// A survey as files: survey.json plus one .jpg per photo. No interface code.
import { importJson } from '../import/index.js';
import { readUsdz } from '../import/usdz.js';
import { addScanObjects } from '../model/survey.js';
import { photoFile } from '../model/photos.js';
import { writeZip, readZip, isZip } from './zip.js';

/** bytesOf(photoId) -> Uint8Array or undefined. Without photos the survey stays a single JSON file. */
export function packSurvey(survey, bytesOf) {
  const json = JSON.stringify(survey, null, 2), have = survey.photos.filter(p => bytesOf(p.id));
  if (!have.length) return { ext: 'json', type: 'application/json', parts: [json] };
  return { ext: 'zip', type: 'application/zip', parts: writeZip([{ name: 'survey.json', bytes: new TextEncoder().encode(json) }, ...have.map(p => ({ name: photoFile(p), bytes: bytesOf(p.id) }))]) };
}

const base = name => name.split('/').pop();

/**
 * Opens a saved .zip, a .json, or an unpacked survey picked as several files.
 * A .usdz of the same scan adds its furniture: to the scan opened with it, or on its own to `current`.
 * files: [{ name, bytes }] -> { survey, name, photos: Map(id -> bytes), added?: number of items from a .usdz }
 */
export async function openSurvey(files, current) {
  let all = [];
  for (const f of files) all.push(...(isZip(f.bytes) ? (await readZip(f.bytes)).map(x => ({ ...x, from: f.name })) : [f]));
  const model = all.filter(f => /\.usd[ac]?$/i.test(f.name)), scan = model.length ? readUsdz(model) : null;
  if (model.length && !scan) throw new Error('The app cannot read this 3D file. The JSON export still opens on its own.');
  all = all.filter(f => !model.includes(f) && !/\.usdz$/i.test(f.from ?? '')); // a 3D file can also carry pictures
  if (scan && !all.length) {
    const { survey, added } = addScanObjects(current, scan);
    if (!added) throw new Error('This 3D file has no furniture that is not already in the room.');
    return { survey, name: model[0].from ?? model[0].name, photos: new Map(), added, onlyItems: true };
  }
  const jsons = all.filter(f => /\.json$/i.test(f.name)), pick = jsons.find(f => base(f.name) === 'survey.json') ?? jsons[0] ?? (all.length === 1 ? all[0] : null);
  const wrong = 'That is not a survey or a scan. Choose a survey file saved here, or the JSON export from the scan app.';
  if (!pick) throw new Error(wrong);
  let json;
  try { json = JSON.parse(new TextDecoder().decode(pick.bytes)); } catch { throw new Error(wrong); }
  const name = pick.from ?? pick.name, photos = new Map(), survey = importJson(json, name, photos);
  for (const p of survey.photos) {
    const f = all.find(x => base(x.name) === base(photoFile(p)));
    if (f && f.bytes[0] === 0xff && f.bytes[1] === 0xd8) photos.set(p.id, f.bytes); // JPEG only
  }
  if (!scan) return { survey, name, photos };
  const more = addScanObjects(survey, scan);
  return { survey: more.survey, name, photos, added: more.added };
}
