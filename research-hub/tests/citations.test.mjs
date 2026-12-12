import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEntries, extractArxivId, extractDoi, citationIndex, writeBibtex } from '../core/citations.mjs';

test('BibTeX parser handles nested braces, macros and multiple entries', () => {
  const rows = normalizeEntries(String.raw`@string{jmlr = {Journal of ML Research}}
@article{one, title = {A {Nested} Title}, author = {Garc\'ia, Ana and Doe, Bob}, year = 2024, journal = jmlr, doi = {10.1000/xyz}}
% comment
@inproceedings{two, title = "Unicode café", author = {Lee, Kim}, year = {2023}}`.replaceAll('\n', '\r\n'));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, 'A Nested Title');
  assert.equal(rows[0].venue, 'Journal of ML Research');
  assert.equal(rows[1].title, 'Unicode café');
});

test('BibTeX imports retain papers and keep only absolute HTTP(S) source URLs', () => {
  for (const [input, expected] of [
    ['HTTP://example.org/p', 'http://example.org/p'],
    ['https://example.org/p?q=a&b=c', 'https://example.org/p?q=a&b=c'],
    ['javascript:void(0)', ''], ['data:text/plain,example', ''], ['//example.org/p', ''], ['https://', ''],
  ]) {
    const [paper] = normalizeEntries(`@article{x,title={Example},url={${input}}}`);
    assert.equal(paper.title, 'Example');
    assert.equal(paper.url, expected);
  }
});

test('citation identifiers and duplicate precedence', () => {
  assert.equal(extractArxivId('https://arxiv.org/abs/2312.00752v2'), '2312.00752');
  assert.equal(extractDoi('https://doi.org/10.1000/ABC.'), '10.1000/ABC');
  const d = citationIndex([{ slug: 'p', title: 'X', arxiv: '2312.00752' }]).find({ title: 'Other', arxiv: '2312.00752' });
  assert.equal(d.slug, 'p');
});

test('BibTeX writer creates stable unique keys', () => {
  const out = writeBibtex([{ title: 'A', authors: ['Jane Doe'], year: 2024 }, { title: 'B', authors: ['Jane Doe'], year: 2024 }]);
  assert.match(out, /@article{doe2024,/);
  assert.match(out, /@article{doe20242,/);
});

test('large BibTeX exports allocate repeated author/year keys in linear work', (t) => {
  const entries = Array.from({ length: 2000 }, (_, i) => ({ title: 'Study ' + i, authors: ['Ada Example'], year: 2025 }));
  const has = Set.prototype.has;
  let probes = 0;
  const spy = t.mock.method(Set.prototype, 'has', function (key) {
    if (++probes > entries.length * 3) throw new Error('Rescanned previously allocated citation keys');
    return has.call(this, key);
  });
  let out;
  try { out = writeBibtex(entries); } finally { spy.mock.restore(); }
  const keys = [...out.matchAll(/^@article\{([^,]+)/gm)].map(m => m[1]);
  assert.equal(new Set(keys).size, entries.length);
  assert.equal(keys.at(-1), 'example20252000');
});

test('citation requests stay on the two approved HTTPS origins and refuse redirects', async () => {
  const { fetchCitation } = await import('../core/citations.mjs');
  let calls = 0;
  const fetchImpl = async (url, options) => {
    calls++;
    assert.equal(options.redirect, 'manual');
    return new Response(null, { status: 302, headers: { location: 'https://fixture.invalid/moved' } });
  };
  for (const url of ['https://fixture.invalid/', 'http://api.crossref.org/', 'https://api.crossref.org:444/']) {
    await assert.rejects(fetchCitation(url, { fetchImpl }));
    assert.equal(calls, 0);
  }
  for (const host of ['api.crossref.org', 'export.arxiv.org']) {
    await assert.rejects(fetchCitation('https://' + host, { fetchImpl }), /chuyển hướng/);
  }
  assert.equal(calls, 2);
});

test('citation streams preserve non-Latin text across chunk boundaries', async () => {
  const { fetchCitation } = await import('../core/citations.mjs');
  const data = new TextEncoder().encode('光');
  const fetchImpl = () => new Response(new ReadableStream({ start(c) {
    c.enqueue(data.slice(0, 1)); c.enqueue(data.slice(1)); c.close();
  } }));
  assert.equal(await fetchCitation('https://api.crossref.org/', { fetchImpl }), '光');
});

test('Crossref JATS abstracts retain paragraphs, inline text and XML characters', async () => {
  const { abstractText } = await import('../core/citations.mjs');
  assert.equal(abstractText('<jats:p>A <jats:italic>猫</jats:italic> &amp; B</jats:p><jats:p>x&#x2082; &lt; y</jats:p>'), 'A 猫 & B\nx₂ < y');
  assert.equal(citationIndex([{ title: '方法 B' }]).find({ title: '研究 B' }), null);
});

test('BibTeX names preserve family names, suffixes and braced organizations', () => {
  const [paper] = normalizeEntries('@article{x,title={X},author={Nguyễn, Văn An and Vaswani, Ashish and Shazeer, Noam and de la Cruz, Jr., Juan and {Institute, North and South}}}');
  assert.deepEqual(paper.authors, ['Văn An Nguyễn', 'Ashish Vaswani', 'Noam Shazeer', 'Juan de la Cruz Jr.', 'Institute, North and South']);
  assert.equal(paper.firstFamily, 'Nguyễn');
});

test('BibTeX accents retain case and compose nested and unbraced Vietnamese accents', () => {
  const [paper] = normalizeEntries(String.raw`@article{x,title={{\"U}ber {\~{\^E}}},author={Nguy{\~{\^e}}n, V{\u{a}}n An and Nguy{\~\^e}n, An and {\DJ}{\d{a}}ng, Mai}}`);
  assert.equal(paper.title, 'Über Ễ');
  assert.deepEqual(paper.authors, ['Văn An Nguyễn', 'An Nguyễn', 'Mai Đạng']);
});

test('BibTeX respects protected delimiters, percent comments and concatenated macros', () => {
  const rows = normalizeEntries(String.raw`% @article{ignore, title={Skip}}
@string(prefix = "Close")
@article(x, title=prefix # { ) and \{braces\}}, journal="Quotes {"inside"} stay")
@article{next, title={After}}`);
  assert.deepEqual(rows.map(p => p.title), ['Close ) and {braces}', 'After']);
  assert.equal(rows[0].venue, 'Quotes "inside" stay');
});

test('citation lookup indexes a library once and preserves first and strongest matches', () => {
  let reads = 0;
  const first = { get title() { reads++; return 'Đề tài'; } };
  const doi = { doi: '10.1000/aBC', title: 'Different' }, id = { arxiv: '2312.00752' };
  const index = citationIndex([first, doi, { title: 'De tai' }]);
  for (let i = 0; i < 100; i++) assert.equal(index.find({ title: 'de tai' }), first);
  assert.equal(reads, 1);
  index.add(id);
  assert.equal(index.find({ title: 'de tai', doi: '10.1000/ABC' }), doi);
  assert.equal(index.find({ ...doi, ...id }), id);
  assert.equal(index.find({}), null);
});

test('rejected and oversized citation responses release the response stream', async () => {
  const { fetchCitation } = await import('../core/citations.mjs');
  for (const status of [200, 302, 503]) {
    let cancelled = false;
    const fetchImpl = () => new Response(new ReadableStream({ cancel() { cancelled = true; } }),
      { status, headers: { 'content-length': '1024' } });
    await assert.rejects(fetchCitation('https://api.crossref.org/', { fetchImpl, maxBytes: 512 }));
    assert.ok(cancelled);
  }
});
