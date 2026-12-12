import path from 'node:path';
import { parentPort } from 'node:worker_threads';
import { fold } from '../public/text.js';
import { lookup, queryBits, SEARCH_ROOTS, walk } from './search-index.mjs';

let workspace;
const directories = new Map();

function snippet(line, terms) {
  const source = line.trim().normalize('NFC'), flat = fold(source);
  const phrase = terms.join(' ');
  let first = flat.indexOf(phrase);
  const words = first >= 0 ? [phrase] : terms;
  if (first < 0) first = Math.min(...terms.map(t => flat.indexOf(t)).filter(i => i >= 0));
  if (!Number.isFinite(first)) return { text: source.slice(0, 80), matches: [] };
  const start = Math.max(0, first - 16), end = Math.min(flat.length, first + Math.max(...words.map(t => t.length)) + 16);
  let text = start ? '…' : '', offset = 0;
  const starts = [], ends = [];
  for (const ch of source) {
    const next = offset + fold(ch).length;
    if (next > start && offset < end) {
      for (let i = Math.max(start, offset); i < Math.min(end, next); i++) {
        starts[i - start] = text.length;
        ends[i - start] = text.length + ch.length;
      }
      text += ch;
    }
    offset = next;
    if (offset >= end) break;
  }
  const matches = [];
  for (let i = first; i < end; i++) {
    const term = words.find(w => i + w.length <= end && flat.startsWith(w, i));
    if (term) { matches.push([starts[i - start], ends[i + term.length - 1 - start]]); i += term.length - 1; }
  }
  return { text: text + (end < flat.length ? '…' : ''), matches };
}

/**
 * @returns {{hits: object[], scanned: number, truncated: boolean}}
 * kind: 'name' (khớp tên file/đường dẫn) hoặc 'text' (khớp nội dung).
 */
function scan(root, query, deadline, { roots = SEARCH_ROOTS, limit = 30, names = true, content = true, snippets = false, chatIds, wikiTarget } = {}) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return { hits: [], scanned: 0, truncated: false };
  const hits = [];
  let scanned = 0, truncated = false;
  if (root !== workspace) { workspace = root; directories.clear(); }
  const bits = queryBits(terms);
  for (const top of roots) {
    if (!SEARCH_ROOTS.includes(top)) continue;
    if (!directories.has(top)) directories.set(top, { file: path.join(root, top), rel: top });
    for (const entry of walk(directories.get(top), top, chatIds)) {
      if (Date.now() > deadline || hits.length >= limit * 4) { truncated = true; break; }
      const rel = entry.rel;
      if (names && terms.every(t => entry.foldedPath.includes(t))) hits.push({ path: rel, line: 0, text: '', score: 50 + (terms.some(t => fold(entry.name).includes(t)) ? 20 : 0), kind: 'name' });
      if (!content || !entry.textFile) continue;
      const doc = lookup(entry, terms, bits, wikiTarget);
      if (doc !== null) scanned++;
      if (!doc) continue;
      const { text, ft } = doc;
      const lines = text.split('\n'), flines = ft.split('\n');
      // Dòng tốt nhất: chứa nhiều từ nhất.
      let best = -1, bestN = 0;
      for (let i = 0; i < flines.length; i++) {
        if (wikiTarget) {
          const matches = lines[i].matchAll(/\[\[(?:paper:)?([^\]|]+)(?:\|[^\]]+)?\]\]/gi);
          if ([...matches].some(m => m[1].trim().toLowerCase() === wikiTarget.toLowerCase())) { best = i; bestN = terms.length; break; }
          continue;
        }
        const n = terms.filter((t) => flines[i].includes(t)).length;
        if (n > bestN) { best = i; bestN = n; if (n === terms.length) break; }
      }
      if (best < 0) continue;
      const title = /^title:\s*(.+)$/m.exec(text)?.[1] || /^"title"\s*:\s*"([^"]+)/m.exec(text)?.[1] || /^#\s+(.+)$/m.exec(text)?.[1] || '';
      hits.push({ path: rel, line: best + 1, ...(snippets ? snippet(lines[best], terms) : { text: lines[best].trim().slice(0, 200) }), title: title.replace(/^["']|["']$/g, '').slice(0, 160), score: bestN * 10 + (terms.some((t) => fold(title).includes(t)) ? 15 : 0) + (top === 'notes' || top === 'papers' ? 3 : 0), kind: 'text' });
    }
    if (truncated) break;
  }
  // Một file chỉ giữ kết quả điểm cao nhất.
  const byPath = new Map();
  for (const h of hits) if (!byPath.has(h.path) || byPath.get(h.path).score < h.score) byPath.set(h.path, h);
  return { hits: [...byPath.values()].sort((a, b) => b.score - a.score).slice(0, limit), scanned, truncated };
}

parentPort.on('message', ({ id, root, query, deadline, options }) => {
  try { parentPort.postMessage({ id, result: scan(root, query, deadline, options) }); }
  catch (error) { parentPort.postMessage({ id, error }); }
});
