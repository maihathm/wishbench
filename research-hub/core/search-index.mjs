// The search worker owns one workspace tree. Directory versions preserve walk order;
// file versions also catch in-place edits that leave the parent directory untouched.
import fs from 'node:fs';
import path from 'node:path';

export const SEARCH_ROOTS = ['notes', 'papers', 'research', 'inbox', 'blog', 'cv', 'views', 'shares', 'memory', 'plugins', 'chats'];
const TEXT_EXT = new Set(['.md', '.markdown', '.txt', '.yaml', '.yml', '.json', '.jsonl', '.bib', '.csv', '.tex', '.html', '.htm']);
const SKIP_DIRS = new Set(['_site', 'node_modules', 'pdf', 'photos', 'data', '_data', 'private', 'config']);
const MAX_FILE = 1024 * 1024;

export function fold(value) {
  const text = String(value || '');
  if (!/[^\x00-\x7f]/.test(text)) return text.toLowerCase();
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

function stat(file) {
  try { return fs.lstatSync(file, { throwIfNoEntry: false }); } catch { return null; }
}
function unchanged(entry, st) {
  return entry.mtime === st.mtimeMs && entry.ctime === st.ctimeMs && entry.ino === st.ino && entry.size === st.size;
}
function stamp(entry, st) {
  entry.mtime = st.mtimeMs;
  // A second write in the same filesystem clock tick can have identical metadata.
  // Revalidate once the stamp has settled, even if the next query arrives much later.
  entry.ctime = Date.now() - st.ctimeMs > 2000 ? st.ctimeMs : NaN;
  entry.ino = st.ino;
  entry.size = st.size;
}
function read(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

function children(dir, top) {
  const st = stat(dir.file);
  if (!st?.isDirectory()) { dir.entries = undefined; return []; }
  if (dir.entries && unchanged(dir, st)) return dir.entries;
  let entries;
  try { entries = fs.readdirSync(dir.file, { withFileTypes: true }); } catch { dir.entries = undefined; return []; }
  const old = new Map(dir.entries?.map(e => [e.name, e]));
  dir.entries = [];
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const directory = e.isDirectory();
    if (directory ? top === 'chats' || SKIP_DIRS.has(e.name) : !e.isFile()) continue;
    const chat = top === 'chats' && /^([a-z0-9-]+)\.jsonl?$/.exec(e.name);
    if (top === 'chats' && !chat) continue;
    let entry = old.get(e.name);
    if (!entry || entry.directory !== directory) {
      const rel = dir.rel + '/' + e.name;
      entry = { name: e.name, file: dir.file + path.sep + e.name, rel, directory, chatId: chat?.[1],
        foldedPath: fold(rel), filter: null, links: false, mtime: 0, ctime: 0, ino: 0, size: 0,
        textFile: TEXT_EXT.has(path.extname(e.name).toLowerCase()) };
    }
    dir.entries.push(entry);
  }
  stamp(dir, st);
  return dir.entries;
}

export function* walk(dir, top, chatIds, depth = 0) {
  if (depth > 8) return;
  for (const entry of children(dir, top)) {
    if (entry.directory) yield* walk(entry, top, chatIds, depth + 1);
    else if (!entry.chatId || !chatIds || chatIds.has(entry.chatId)) yield entry;
  }
}

// Large files (especially chat transcripts) retain a 256-byte substring filter.
// Every matching term must have all its folded trigrams present. Verify candidates
// against the original file, since different trigrams can set the same bit.
function trigram(text, i) {
  return (text.charCodeAt(i) * 961 + text.charCodeAt(i + 1) * 31 + text.charCodeAt(i + 2)) & 2047;
}
export function queryBits(terms) {
  const bits = new Set();
  for (const term of terms) for (let i = 0; i + 2 < term.length; i++) bits.add(trigram(term, i));
  return [...bits];
}

export function lookup(entry, terms, bits, wikiTarget) {
  const st = stat(entry.file);
  if (!st?.isFile() || st.size > MAX_FILE) { entry.filter = null; return null; }
  let text, flat;
  if (entry.filter === null || !unchanged(entry, st)) {
    text = read(entry.file);
    if (text === null) { entry.filter = null; return null; }
    flat = fold(text);
    entry.links = text.includes('[[');
    if (flat.length <= 512) {
      entry.filter = flat;
    } else {
      const bits = new Uint32Array(64);
      for (let i = 0; i + 2 < flat.length; i++) {
        const bit = trigram(flat, i);
        bits[bit >>> 5] |= 1 << (bit & 31);
      }
      entry.filter = bits;
    }
    stamp(entry, st);
  }
  // false counts as scanned but cannot produce a content hit.
  if (wikiTarget && !entry.links) return false;
  const filter = entry.filter;
  if (typeof filter === 'string') {
    if (!terms.every(term => filter.includes(term))) return false;
  } else if (!bits.every(bit => filter[bit >>> 5] & (1 << (bit & 31)))) return false;

  text ??= read(entry.file);
  if (text === null) return null;
  flat ??= fold(text);
  return terms.every(term => flat.includes(term)) ? { text, ft: flat } : false;
}
