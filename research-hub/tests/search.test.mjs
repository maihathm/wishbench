import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { search } from '../core/search.mjs';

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
