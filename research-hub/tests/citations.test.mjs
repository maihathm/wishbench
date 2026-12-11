import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeEntries, extractArxivId, extractDoi, findDuplicate, writeBibtex } from '../core/citations.mjs';

test('BibTeX parser handles nested braces, macros and multiple entries', () => {
  const rows = normalizeEntries(String.raw`@string{jmlr = {Journal of ML Research}}
@article{one, title = {A {Nested} Title}, author = {Garc\'ia, Ana and Doe, Bob}, year = 2024, journal = jmlr, doi = {10.1000/xyz}}
% comment
@inproceedings{two, title = "Unicode café", author = {Lee, Kim}, year = {2023}}`);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].title, 'A Nested Title');
  assert.equal(rows[0].venue, 'Journal of ML Research');
  assert.equal(rows[1].title, 'Unicode café');
});

test('citation identifiers and duplicate precedence', () => {
  assert.equal(extractArxivId('https://arxiv.org/abs/2312.00752v2'), '2312.00752');
  assert.equal(extractDoi('https://doi.org/10.1000/ABC.'), '10.1000/ABC');
  const d = findDuplicate({ title: 'Other', arxiv: '2312.00752' }, [{ slug: 'p', title: 'X', arxiv: '2312.00752' }]);
  assert.equal(d.slug, 'p');
});

test('BibTeX writer creates stable unique keys', () => {
  const out = writeBibtex([{ title: 'A', authors: ['Jane Doe'], year: 2024 }, { title: 'B', authors: ['Jane Doe'], year: 2024 }]);
  assert.match(out, /@article{doe2024,/);
  assert.match(out, /@article{doe20242,/);
});
