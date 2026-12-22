// Turns a dropped JSON file into a survey. One reader per format; each reader is
//   { name, find(json) -> the part it can read or null, read(part) -> buildSurvey input }
// To support RoomTrace's own layout, change roomtrace.js only.
import { buildSurvey, readSurvey, SCHEMA } from '../model/survey.js';
import { roomtrace } from './roomtrace.js';
import { appleRoom } from './apple-captured-room.js';

const readers = [roomtrace, appleRoom];

export function importJson(json, fileName = '') {
  if (json?.schema === SCHEMA) return readSurvey(json);
  for (const r of readers) {
    const part = r.find(json);
    if (!part) continue;
    const input = r.read(part);
    if (!input.walls.length) throw new Error('This scan file has no walls in it.');
    return buildSurvey({ ...input, info: { roomName: fileName.replace(/\.[^.]+$/, '') || 'Imported room', ...input.info }, source: { kind: 'import', label: r.name, file: fileName } });
  }
  const e = new Error('This file is not in a layout the app knows yet.');
  e.outline = outline(json);
  throw e;
}

/** The names and types in an unknown file, with no values, so a reader can be written for it. */
export function outline(v, depth = 0) {
  const pad = '  '.repeat(depth);
  if (depth > 6) return `${pad}...\n`;
  if (Array.isArray(v)) return `${pad}list of ${v.length}\n${v.length && typeof v[0] === 'object' ? outline(v[0], depth + 1) : v.length ? `${pad}  ${typeof v[0]}\n` : ''}`;
  if (v && typeof v === 'object') return Object.entries(v).slice(0, 60).map(([k, x]) =>
    x && typeof x === 'object' ? `${pad}${k}:\n${outline(x, depth + 1)}` : `${pad}${k}: ${x === null ? 'null' : typeof x}\n`).join('');
  return `${pad}${typeof v}\n`;
}
