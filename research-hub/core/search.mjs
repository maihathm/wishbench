// Tìm kiếm toàn văn trong Wishbench, dùng chung cho CLI (mynas search), Hub (bảng lệnh Ctrl+K) và MCP.
// Không dấu, không phân biệt hoa thường: "dau" khớp "đấu". Nhiều từ = phải có đủ các từ (AND).
// Không bao giờ đọc private/, .share/, apps/, file ẩn, symlink.
import fsp from 'node:fs/promises';
import path from 'node:path';

export const SEARCH_ROOTS = ['notes', 'papers', 'research', 'inbox', 'blog', 'cv', 'views', 'shares', 'memory', 'plugins', 'chats'];
const TEXT_EXT = new Set(['.md', '.markdown', '.txt', '.yaml', '.yml', '.json', '.jsonl', '.bib', '.csv', '.tex', '.html', '.htm']);
const SKIP_DIRS = new Set(['_site', 'node_modules', 'pdf', 'photos', 'data', '_data', 'private', 'config']);
const MAX_FILE = 1024 * 1024;
const CACHE_MAX = 5000;
const cache = new Map();

export const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

function snippet(line, terms) {
  const source = line.trim().normalize('NFC'), flat = fold(source);
  const phrase = terms.join(' ');
  let first = flat.indexOf(phrase);
  const words = first >= 0 ? [phrase] : terms;
  if (first < 0) first = Math.min(...terms.map(t => flat.indexOf(t)).filter(i => i >= 0));
  if (!Number.isFinite(first)) return { text: source.slice(0, 80), matches: [] };
  const start = Math.max(0, first - 16), end = Math.min(flat.length, first + Math.max(...words.map(t => t.length)) + 16);
  let text = start ? '…' : '', offset = 0;
  const indices = [];
  for (const ch of source) {
    const next = offset + fold(ch).length;
    if (next > start && offset < end) {
      for (let i = Math.max(start, offset); i < Math.min(end, next); i++) indices[i - start] = text.length;
      text += ch;
    }
    offset = next;
    if (offset >= end) break;
  }
  indices[end - start] = text.length;
  const matches = [];
  for (let i = first; i < end; i++) {
    const term = words.find(w => i + w.length <= end && flat.startsWith(w, i));
    if (term) { matches.push([indices[i - start], indices[i + term.length - start]]); i += term.length - 1; }
  }
  return { text: text + (end < flat.length ? '…' : ''), matches };
}

async function* walk(root, rel, depth = 0) {
  if (depth > 8) return;
  let ents = [];
  try { ents = await fsp.readdir(path.join(root, rel), { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) { if (rel !== 'chats' && !SKIP_DIRS.has(e.name)) yield* walk(root, r, depth + 1); }
    else if (e.isFile()) yield r;
  }
}

async function document(root, rel) {
  const file = path.join(root, rel);
  const st = await fsp.lstat(file).catch(() => null);
  if (!st?.isFile() || st.size > MAX_FILE) return null;
  const old = cache.get(file);
  if (old && old.size === st.size && old.mtime === st.mtimeMs && old.ctime === st.ctimeMs && old.ino === st.ino) return old;
  const text = await fsp.readFile(file, 'utf8').catch(() => null);
  if (text === null) return null;
  const doc = { text, ft: fold(text), size: st.size, mtime: st.mtimeMs, ctime: st.ctimeMs, ino: st.ino };
  cache.set(file, doc);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return doc;
}

// Keep traversal order (including ties at the result limit), while overlapping small file reads.
async function* batches(root, top, chatIds) {
  let batch = [];
  for await (const rel of walk(root, top)) {
    if (top === 'chats') {
      const chat = /^chats\/([a-z0-9-]+)\.jsonl?$/.exec(rel);
      if (!chat || (chatIds && !chatIds.has(chat[1]))) continue;
    }
    batch.push(rel);
    if (batch.length === 32) { yield batch; batch = []; }
  }
  if (batch.length) yield batch;
}

/**
 * @returns {Promise<{hits: {path, line, text, score, kind}[], scanned: number, truncated: boolean}>}
 * kind: 'name' (khớp tên file/đường dẫn) hoặc 'text' (khớp nội dung).
 */
export async function search(root, query, { roots = SEARCH_ROOTS, limit = 30, budgetMs = 2500, names = true, content = true, snippets = false, chatIds, wikiTarget } = {}) {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (!terms.length) return { hits: [], scanned: 0, truncated: false };
  const t0 = Date.now();
  const hits = [];
  let scanned = 0, truncated = false;
  for (const top of roots) {
    if (!SEARCH_ROOTS.includes(top) || !(await fsp.lstat(path.join(root, top)).catch(() => null))?.isDirectory()) continue;
    for await (const paths of batches(root, top, chatIds)) {
      if (Date.now() - t0 > budgetMs) { truncated = true; break; }
      const docs = await Promise.all(paths.map(rel =>
        content && TEXT_EXT.has(path.extname(rel).toLowerCase()) ? document(root, rel) : null));
      for (const [i, rel] of paths.entries()) {
        if (hits.length >= limit * 4) { truncated = true; break; }
        const fp = fold(rel);
        if (names && terms.every((t) => fp.includes(t))) hits.push({ path: rel, line: 0, text: '', score: 50 + (terms.some((t) => fold(path.basename(rel)).includes(t)) ? 20 : 0), kind: 'name' });
        if (!docs[i]) continue;
        const { text, ft } = docs[i];
        scanned++;
        if (!terms.every((t) => ft.includes(t))) continue;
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
    if (truncated) break;
  }
  // Một file chỉ giữ kết quả điểm cao nhất.
  const byPath = new Map();
  for (const h of hits) if (!byPath.has(h.path) || byPath.get(h.path).score < h.score) byPath.set(h.path, h);
  return { hits: [...byPath.values()].sort((a, b) => b.score - a.score).slice(0, limit), scanned, truncated };
}
