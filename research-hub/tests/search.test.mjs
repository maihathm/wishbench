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
