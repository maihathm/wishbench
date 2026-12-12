import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { search } from '../core/search.mjs';
import { fold } from '../public/text.js';
import { lookup, queryBits, walk } from '../core/search-index.mjs';

test('search includes chats and excludes private roots', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'wishbench-search-'));
  await fsp.mkdir(path.join(root, 'chats')); await fsp.mkdir(path.join(root, 'notes')); await fsp.mkdir(path.join(root, 'private'));
  await fsp.writeFile(path.join(root, 'chats', 'abc-123.jsonl'), '{"title":"Chat title","text":"Selective scan insight"}\n');
  await fsp.writeFile(path.join(root, 'notes', 'x.md'), '# Selective scan\n');
  await fsp.writeFile(path.join(root, 'private', 'x.md'), 'Selective scan secret');
  const r = await search(root, 'selective scan', { limit: 20 });
  assert.equal(r.hits.some((x) => x.path.startsWith('chats/')), true);
  assert.equal(r.hits.some((x) => x.path.startsWith('private/')), false);
  await fsp.rm(root, { recursive: true, force: true });
});

test('search snippets center the folded match and mark the original characters', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'wb-snippet-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  await fsp.mkdir(path.join(root, 'notes'));
  await fsp.writeFile(path.join(root, 'notes/x.md'), 'study '.repeat(90) + 'CHÚ Ý'.normalize('NFD') + ' more context'.repeat(40));
  const { hits: [hit] } = await search(root, 'chu y', { snippets: true });
  assert.match(hit.text, /CHÚ Ý/u);
  const marked = hit.matches.map(([a, b]) => hit.text.slice(a, b));
  assert.deepEqual(marked, ['CHÚ Ý']);
  assert.ok(hit.matches[0][0] <= 20);
});

test('batched search keeps equal-score order, excludes other chats and detects same-size replacements', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'wb-batch-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'chats');
  await fsp.mkdir(dir);
  const ids = Array.from({ length: 40 }, (_, i) => 'test-' + String(i).padStart(2, '0'));
  const stamp = new Date('2026-01-01T00:00:00Z');
  for (const id of ids) {
    const file = path.join(dir, id + '.jsonl');
    await fsp.writeFile(file, 'Phân tích');
    await fsp.utimes(file, stamp, stamp);
  }
  const chatIds = new Set(ids.slice(1));
  const opts = { roots: ['chats'], chatIds, limit: 40 };
  const order = (await fsp.readdir(dir, { withFileTypes: true })).map(e => e.name).filter(n => n !== 'test-00.jsonl');
  assert.deepEqual((await search(root, 'phan tich', opts)).hits.map(h => path.basename(h.path)), order);
  const file = path.join(dir, order[0]);
  await fsp.writeFile(file + '.tmp', 'x'.repeat(Buffer.byteLength('Phân tích')));
  await fsp.utimes(file + '.tmp', stamp, stamp);
  await fsp.rename(file + '.tmp', file);
  assert.deepEqual((await search(root, 'phân tích', opts)).hits.map(h => path.basename(h.path)), order.slice(1));
});

test('warm sparse queries only reopen candidate files and relist changed directories', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'wb-index-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const folder = path.join(root, 'notes');
  await fsp.mkdir(folder);
  const short = path.join(folder, 'short.md'), large = path.join(folder, 'large.md');
  await fsp.writeFile(short, 'Chú ý');
  await fsp.writeFile(large, 'long transcript\n'.repeat(100));
  const dir = { rel: 'notes', file: folder };
  // Simulate querying settled files without a wall-clock delay.
  const settled = Date.now() + 5000;
  t.mock.method(Date, 'now', () => settled);
  const reads = t.mock.method(fs, 'readFileSync'), lists = t.mock.method(fs, 'readdirSync');
  const query = (term, wikiTarget) => {
    const terms = [fold(term)], bits = queryBits(terms);
    return [...walk(dir, 'notes')].filter(e => lookup(e, terms, bits, wikiTarget)).map(e => e.name);
  };
  assert.deepEqual(query('absent'), []);
  assert.equal(reads.mock.callCount(), 2);
  assert.equal(lists.mock.callCount(), 1);
  reads.mock.resetCalls();
  assert.deepEqual(query('different'), []);
  assert.deepEqual(query('transcript', 'transcript'), []);
  assert.equal(reads.mock.callCount(), 0);
  assert.deepEqual(query('chú'), ['short.md']);
  assert.deepEqual(query('chu'), ['short.md']);
  assert.deepEqual(reads.mock.calls.map(call => call.arguments[0]), [short, short]);
  await fsp.appendFile(large, 'Một trường hợp khác');
  reads.mock.resetCalls();
  assert.deepEqual(query('truong'), ['large.md']);
  assert.deepEqual(reads.mock.calls.map(call => call.arguments[0]), [large]);
  assert.equal(lists.mock.callCount(), 1);
});

test('two same-tick writes are rechecked after a filesystem timestamp settles', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'wb-index-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'a.md');
  await fsp.writeFile(file, 'before');
  let clock = Date.now();
  const fixedStat = fs.lstatSync(file);
  t.mock.method(fs, 'lstatSync', () => fixedStat);
  t.mock.method(Date, 'now', () => clock);
  const entry = { file, filter: null };
  const find = term => lookup(entry, [term], queryBits([term]));
  assert.equal(find('after'), false);
  await fsp.writeFile(file, 'after!');
  clock += 5000;
  assert.equal(find('after').text, 'after!');
  assert.equal(find('before'), false);
});

test('indexed search and exact backlinks follow external edits, moves, deletes and symlink swaps', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'wb-index-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const folder = path.join(root, 'notes', 'sub'), file = path.join(folder, 'a.md');
  await fsp.mkdir(folder, { recursive: true });
  const options = { roots: ['notes'], names: false };
  const hits = async (term, wiki = false) => (await search(root, term, { ...options, ...(wiki && { wikiTarget: term }) })).hits.map(h => [h.path, h.line]);
  const prefix = '# Chú ý\n' + 'filler '.repeat(100) + '\n[[đích phụ]]\n';
  await fsp.writeFile(file, prefix + '[[paper:ĐÍCH|first]]');
  const stamp = new Date('2026-01-01');
  await fsp.utimes(file, stamp, stamp);
  assert.deepEqual(await hits('dich'), [['notes/sub/a.md', 3]]);
  assert.deepEqual(await hits('đích', true), [['notes/sub/a.md', 4]]);
  assert.deepEqual(await hits('dich', true), []);
  // Same inode, byte size and restored mtime. Only ctime witnesses the edit.
  await fsp.writeFile(file, prefix + '[[paper:ĐÍCH|first]]'.replace('ĐÍCH', 'ĐÚNG'));
  await fsp.utimes(file, stamp, stamp);
  assert.deepEqual(await hits('đích', true), []);
  assert.deepEqual(await hits('đúng', true), [['notes/sub/a.md', 4]]);
  await fsp.rename(file, path.join(folder, 'b.md'));
  await fsp.rename(folder, path.join(root, 'notes', 'renamed'));
  assert.deepEqual(await hits('dung'), [['notes/renamed/b.md', 4]]);
  assert.deepEqual(await hits('đúng', true), [['notes/renamed/b.md', 4]]);
  await fsp.unlink(path.join(root, 'notes/renamed/b.md'));
  assert.deepEqual(await hits('dung'), []);
  await fsp.writeFile(path.join(root, 'notes/renamed/c.md'), '[[đúng]]');
  assert.deepEqual(await hits('đúng', true), [['notes/renamed/c.md', 1]]);
  await fsp.rename(path.join(root, 'notes'), path.join(root, 'private'));
  await fsp.symlink(path.join(root, 'private'), path.join(root, 'notes'), 'junction');
  assert.deepEqual(await hits('đúng', true), []);
});

test('warm limits preserve partial flags, exact term verification and member filtering', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'wb-index-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'chats');
  await fsp.mkdir(dir);
  // All the trigrams of "abcd" occur. The substring itself only occurs in the last file.
  for (let i = 0; i < 7; i++) await fsp.writeFile(path.join(dir, i + '.jsonl'), 'abc bcd '.repeat(100) + (i === 6 ? 'abcd' : ''));
  const opts = { roots: ['chats'], names: false };
  assert.equal((await search(root, 'abc', opts)).scanned, 7);
  assert.deepEqual((await search(root, 'abcd', opts)).hits.map(h => h.path), ['chats/6.jsonl']);
  const [limited, member, expired] = await Promise.all([
    search(root, 'abc', { ...opts, limit: 1 }),
    search(root, 'abcd', { ...opts, chatIds: new Set(['0']) }),
    search(root, 'abc', { ...opts, budgetMs: -1 }),
  ]);
  assert.equal(limited.hits.length, 1);
  assert.equal(limited.scanned, 4);
  assert.equal(limited.truncated, true);
  assert.deepEqual(member, { hits: [], scanned: 1, truncated: false });
  assert.deepEqual(expired, { hits: [], scanned: 0, truncated: true });
});

test('ranked results prefer a filename then a title and highlight complete Korean syllables', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'wb-rank-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'notes');
  await fsp.mkdir(dir);
  await fsp.writeFile(path.join(dir, '가.md'), '가');
  await fsp.writeFile(path.join(dir, 'title.md'), '# 가');
  await fsp.writeFile(path.join(dir, 'body.md'), '가');
  const { hits } = await search(root, 'ᄀ', { snippets: true });
  assert.deepEqual(hits.map(h => path.basename(h.path)), ['가.md', 'title.md', 'body.md']);
  for (const hit of hits.slice(1)) {
    const [start, end] = hit.matches[0];
    assert.equal(hit.text.slice(start, end), '가');
  }
});
