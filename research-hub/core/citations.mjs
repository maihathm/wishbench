import { paperUrl } from '../public/paper-url.js';

import { fold } from '../public/text.js';
const accents = { "'": '\u0301', '\x60': '\u0300', '~': '\u0303', '"': '\u0308', '^': '\u0302', u: '\u0306', c: '\u0327', d: '\u0323', horn: '\u031b' };

function unbrace(s) {
  let out = String(s || '').trim();
  out = out.replace(/\\(ss|DJ|dj|i)\b/g, (_, name) => ({ ss: 'ß', DJ: 'Đ', dj: 'đ', i: 'i' })[name]);
  // Decode the innermost accent first. A composed letter can then take a second accent.
  const accent = /\\(['\x60~"^]|(?:horn|[ucd])\b)\s*(?:\{(\p{L}\p{M}*)\}|(\p{L}\p{M}*))/gu;
  let previous;
  do {
    previous = out;
    out = out.replace(accent, (_, mark, grouped, bare) => ((grouped || bare) + accents[mark]).normalize('NFC'));
  } while (out !== previous);
  return out.replace(/\\[a-z]+\s*\{([^{}]*)\}/gi, (_, x) => x)
    .replace(/\\([{}%_&#])|[{}]/g, (_, literal) => literal || '').replace(/\s+/g, ' ').trim();
}

// Only separators outside braces divide BibTeX names or their components.
function splitAuthors(value, separator) {
  let depth = 0, start = 0;
  const parts = [];
  for (const m of value.matchAll(separator)) {
    if (m[0] === '{') depth++;
    else if (m[0] === '}') depth--;
    else if (depth === 0) { parts.push(value.slice(start, m.index)); start = m.index + m[0].length; }
  }
  return [...parts, value.slice(start)];
}
function authorName(raw) {
  const parts = splitAuthors(raw, /[{},]/g).map(unbrace);
  if (parts.length === 1) return { name: parts[0], family: parts[0].split(/\s+/).pop() };
  const [family, middle, given] = parts;
  return { name: [given ?? middle, family, given && middle].filter(Boolean).join(' '), family };
}
function skip(text, i) { while (i < text.length && /\s|,/.test(text[i])) i++; return i; }
// Braces protect delimiters inside values. A backslash quotes the next character.
function closing(text, start, close, entry = false) {
  let braces = 0, quoted = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\') { i++; continue; }
    if (braces === 0) {
      if (ch === close && !quoted) return i;
      if (entry && ch === '"') quoted = !quoted;
    }
    if (ch === '{') braces++;
    else if (ch === '}' && braces) braces--;
  }
  return text.length;
}
function readValue(text, start, macros) {
  let i = start, value = '';
  do {
    while (/\s/.test(text[i] || '')) i++;
    const ch = text[i];
    if (ch === '{' || ch === '"') {
      const end = closing(text, i + 1, ch === '{' ? '}' : '"');
      value += text.slice(i + 1, end);
      i = end + 1;
    } else {
      const start = i;
      while (i < text.length && !/[,#\s]/.test(text[i])) i++;
      const token = text.slice(start, i);
      value += macros[token.toLowerCase()] ?? token;
    }
    while (/\s/.test(text[i] || '')) i++;
    if (text[i] !== '#') break;
    i++;
  } while (i < text.length);
  return [value, i];
}

function parseBibtex(input) {
  const text = String(input || ''), macros = Object.create(null), entries = [];
  let i = 0;
  while (i < text.length) {
    while (i < text.length && text[i] !== '@') {
      if (text[i] === '%') {
        const newline = text.indexOf('\n', i);
        i = newline < 0 ? text.length : newline;
      } else i++;
    }
    if (i >= text.length) break;
    const at = i;
    const head = /^@([A-Za-z]+)\s*([({])/.exec(text.slice(at));
    if (!head) { i = at + 1; continue; }
    const kind = head[1].toLowerCase(), close = head[2] === '(' ? ')' : '}', open = at + head[0].length;
    const end = closing(text, open, close, true);
    const body = text.slice(open, end).trim(); i = end + 1;
    if (kind === 'comment' || kind === 'preamble') continue;
    const comma = body.indexOf(',');
    if (kind === 'string') {
      const eq = body.indexOf('='); if (eq < 0) continue;
      const name = body.slice(0, eq).trim().toLowerCase();
      const [value] = readValue(body, eq + 1, macros); macros[name] = value; continue;
    }
    if (comma < 0) continue;
    const key = body.slice(0, comma).trim();
    const fields = {}, rest = body.slice(comma + 1); let p = 0;
    while (p < rest.length) {
      p = skip(rest, p); const fm = /^([A-Za-z][A-Za-z0-9_:-]*)\s*=/.exec(rest.slice(p));
      if (!fm) break;
      const name = fm[1].toLowerCase(); const [value, end] = readValue(rest, p + fm[0].length, macros);
      fields[name] = name === 'author' ? value : unbrace(value); p = end; while (p < rest.length && /\s|,/.test(rest[p])) p++;
    }
    entries.push({ key, type: kind, fields });
  }
  return entries;
}

export function extractArxivId(value) {
  const s = String(value || '');
  const m = /(?:arxiv\.org\/(?:abs|pdf|format)\/|arxiv:\s*|^)(\d{4}\.\d{4,5})(?:v\d+)?(?:\.pdf)?(?:$|[?#/&\s])/i.exec(s.trim());
  return m ? m[1] : '';
}
export function extractDoi(value) {
  const m = /(?:doi\.org\/|doi:\s*)?(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)(?=$|[\s"'}>,])/i.exec(String(value || '').trim());
  return m ? m[1].replace(/[.,;]+$/, '') : '';
}
function normalizeTitle(value) { return fold(value).replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
function entryToCitation(entry) {
  const f = entry.fields || {}, arxiv = extractArxivId(f.arxiv || f.eprint || f.url || ''), doi = extractDoi(f.doi || f.url || '');
  const names = splitAuthors(String(f.author || ''), /[{}]|\s+and\s+/gi).map(authorName).filter(a => a.name);
  const year = Number(String(f.year || f.date || '').match(/\d{4}/)?.[0]) || null;
  return { key: entry.key, type: entry.type, title: f.title || '', authors: names.map(a => a.name), firstFamily: names[0]?.family || '', year, venue: f.journal || f.booktitle || f.publisher || '', abstract: f.abstract || '', arxiv, doi, url: paperUrl(f.url || (doi ? `https://doi.org/${doi}` : arxiv ? `https://arxiv.org/abs/${arxiv}` : '')) };
}
export function normalizeEntries(input) { return parseBibtex(input).map(entryToCitation).filter((x) => x.title || x.doi || x.arxiv); }
// Keep the first library match for each identifier, including earlier rows of this import.
export function citationIndex(papers) {
  const arxiv = new Map(), doi = new Map(), title = new Map();
  function keys(p) {
    return [extractArxivId(p.arxiv || p.url), extractDoi(p.doi || p.url).toLowerCase(), normalizeTitle(p.title)];
  }
  function add(p) {
    const values = keys(p);
    [arxiv, doi, title].forEach((map, i) => {
      if (values[i] && !map.has(values[i])) map.set(values[i], p);
    });
  }
  for (const paper of papers) add(paper);
  return { add, find(candidate) {
    const [a, d, t] = keys(candidate);
    return arxiv.get(a) || doi.get(d) || title.get(t) || null;
  } };
}
export { writeBibtex } from '../public/bibtex.js';

export function abstractText(xml) {
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return String(xml || '').replace(/<!--[^]*?-->/g, '').replace(/<\/(?:[\w-]+:)?(?:p|title|sec)\s*>/gi, '\n')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '').replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[0-9a-f]+);/gi, (s, key) => {
      if (key[0] !== '#') return entities[key.toLowerCase()];
      const cp = key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : s;
    }).split(/\n/).map(line => line.trim()).filter(Boolean).join('\n');
}

export async function fetchCitation(url, { fetchImpl = globalThis.fetch, timeoutMs = 10000, maxBytes = 1024 * 1024 } = {}) {
  const u = new URL(url);
  if (u.username || u.password || !['https://export.arxiv.org', 'https://api.crossref.org'].includes(u.origin)) throw new Error('Chỉ cho phép export.arxiv.org hoặc api.crossref.org qua HTTPS');
  const res = await fetchImpl(u, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json, application/atom+xml' } });
  const tooLarge = Number(res.headers.get('content-length')) > maxBytes;
  if (!res.ok || tooLarge) {
    await res.body?.cancel();
    if (res.status >= 300 && res.status < 400) throw new Error('Nguồn trích dẫn chuyển hướng không được phép');
    if (!res.ok) throw new Error(`Không lấy được dữ liệu trích dẫn (${res.status})`);
    throw new Error('Dữ liệu trích dẫn quá lớn');
  }
  const reader = res.body?.getReader(); let out = '', total = 0;
  if (reader) {
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) { await reader.cancel(); throw new Error('Dữ liệu trích dẫn quá lớn'); }
      out += decoder.decode(value, { stream: true });
    }
    out += decoder.decode();
  } else { out = await res.text(); if (Buffer.byteLength(out) > maxBytes) throw new Error('Dữ liệu trích dẫn quá lớn'); }
  return out;
}
