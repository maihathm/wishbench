import { paperUrl } from '../public/paper-url.js';

const FIELD_RE = /^[A-Za-z][A-Za-z0-9_:-]*$/;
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
  return out.replace(/\\[a-z]+\s*\{([^{}]*)\}/gi, (_, x) => x).replace(/\\([{}%_&#])/g, '$1')
    .replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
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
function readValue(text, start, macros) {
  let i = skip(text, start), raw = '';
  if (text[i] === '{') {
    let n = 1, j = ++i;
    for (; j < text.length && n; j++) { if (text[j] === '{') n++; else if (text[j] === '}') n--; }
    return [text.slice(i, j - 1), j];
  }
  if (text[i] === '"') {
    let j = ++i, n = 0;
    for (; j < text.length; j++) { if (text[j] === '"' && !n) break; if (text[j] === '\\') n ^= 1; else n = 0; }
    return [text.slice(i, j), j + 1];
  }
  const m = /^[^,}\s]+/.exec(text.slice(i));
  raw = m ? m[0] : '';
  return [macros[raw.toLowerCase()] ?? raw, i + raw.length];
}

export function parseBibtex(input) {
  const text = String(input || ''), macros = {}, entries = [], comments = [];
  let i = 0;
  while (i < text.length) {
    const at = text.indexOf('@', i);
    if (at < 0) break;
    const head = /^@([A-Za-z]+)\s*([({])/.exec(text.slice(at));
    if (!head) { i = at + 1; continue; }
    const kind = head[1].toLowerCase(), close = head[2] === '(' ? ')' : '}', open = at + head[0].length;
    let j = open, depth = 1;
    for (; j < text.length && depth; j++) { if (text[j] === head[2]) depth++; else if (text[j] === close) depth--; }
    const body = text.slice(open, j - 1).trim(); i = j;
    if (kind === 'comment' || kind === 'preamble') { comments.push(body); continue; }
    const comma = body.indexOf(',');
    if (kind === 'string') {
      const eq = body.indexOf('='); if (eq < 0) continue;
      const name = body.slice(0, eq).trim().toLowerCase();
      const [value] = readValue(body, eq + 1, macros); macros[name] = unbrace(value); continue;
    }
    if (comma < 0) continue;
    const key = body.slice(0, comma).trim();
    const fields = {}, rest = body.slice(comma + 1); let p = 0;
    while (p < rest.length) {
      p = skip(rest, p); const fm = /^([A-Za-z][A-Za-z0-9_:-]*)\s*=/.exec(rest.slice(p));
      if (!fm || !FIELD_RE.test(fm[1])) break;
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
export function normalizeTitle(value) { return String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
export function entryToCitation(entry) {
  const f = entry.fields || {}, arxiv = extractArxivId(f.arxiv || f.eprint || f.url || ''), doi = extractDoi(f.doi || f.url || '');
  const names = splitAuthors(String(f.author || ''), /[{}]|\s+and\s+/gi).map(authorName).filter(a => a.name);
  const year = Number(String(f.year || f.date || '').match(/\d{4}/)?.[0]) || null;
  return { key: entry.key, type: entry.type, title: f.title || '', authors: names.map(a => a.name), firstFamily: names[0]?.family || '', year, venue: unbrace(f.journal || f.booktitle || f.publisher || ''), abstract: unbrace(f.abstract || ''), arxiv, doi, url: paperUrl(f.url || (doi ? `https://doi.org/${doi}` : arxiv ? `https://arxiv.org/abs/${arxiv}` : '')) };
}
export function normalizeEntries(input) { return parseBibtex(input).map(entryToCitation).filter((x) => x.title || x.doi || x.arxiv); }
export function findDuplicate(candidate, papers) {
  const arxiv = extractArxivId(candidate.arxiv || candidate.url), doi = extractDoi(candidate.doi || candidate.url), title = normalizeTitle(candidate.title);
  const list = papers || [];
  if (arxiv) { const hit = list.find((p) => extractArxivId(p.arxiv || p.url) === arxiv); if (hit) return hit; }
  if (doi) { const hit = list.find((p) => extractDoi(p.doi || p.url) === doi); if (hit) return hit; }
  return title ? list.find((p) => normalizeTitle(p.title) === title) || null : null;
}
function keyBase(c) { const first = String(c.authors?.[0] || 'paper'); const a = (first.includes(',') ? first.split(',')[0] : first.split(/\s+/).pop()).replace(/[^A-Za-z0-9]/g, '').toLowerCase() || 'paper'; return `${a}${c.year || 'nd'}`; }
export function bibKey(c, used = new Set()) { let k = keyBase(c), n = 2; while (used.has(k)) k = `${keyBase(c)}${n++}`; used.add(k); return k; }
function bibValue(v) { return `{${String(v || '').replace(/([{}])/g, '\\$1')}}`; }
export function writeBibtex(citations) {
  const used = new Set();
  return (citations || []).map((c) => {
    const key = bibKey(c, used), fields = [['title', c.title], ['author', (c.authors || []).join(' and ')], ['year', c.year], ['journal', c.venue], ['doi', c.doi], ['eprint', c.arxiv], ['url', c.url], ['abstract', c.abstract]];
    return `@article{${key},\n${fields.filter(([, v]) => v !== undefined && v !== null && String(v).trim()).map(([n, v]) => `  ${n} = ${bibValue(v)}`).join(',\n')}\n}`;
  }).join('\n\n') + ((citations || []).length ? '\n' : '');
}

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
  if (res.status >= 300 && res.status < 400) throw new Error('Nguồn trích dẫn chuyển hướng không được phép');
  if (!res.ok) throw new Error(`Không lấy được dữ liệu trích dẫn (${res.status})`);
  const len = Number(res.headers.get('content-length') || 0); if (len > maxBytes) throw new Error('Dữ liệu trích dẫn quá lớn');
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
