// What several displays or cameras cover between them. Works on finished results. No interface code.
import { inView } from './display.js';

const same = p => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
/**
 * Mirrored displays share their viewers: one good view is enough. Each content of its own must reach everyone.
 * results: of the displays. -> { groups: [{ content, share }], share, missed: viewers without some content }
 */
export function displaysTogether(results) {
  if (!results.length) return null;
  const viewers = results[0].viewers, ids = [...new Set(results.map(r => r.content))];
  const groups = ids.map(content => { const list = results.filter(r => r.content === content), seen = viewers.map(p => list.some(r => inView(r, p))); return { content, seen, share: seen.filter(Boolean).length / viewers.length }; });
  const missed = viewers.filter((_, i) => groups.some(g => !g.seen[i]));
  return { groups: groups.map(({ content, share }) => ({ content, share })), share: 1 - missed.length / viewers.length, missed };
}
/** Room cameras: someone is missed only when no camera shows them. */
export function camerasTogether(results) {
  if (!results.length) return null;
  const [first, ...rest] = results, others = rest.map(r => new Set(r.missed.map(m => same(m.p))));
  const missed = first.missed.filter(m => others.every(o => o.has(same(m.p))));
  return { missed, share: 1 - missed.length / first.people };
}
