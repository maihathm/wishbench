import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { trashStore } from '../core/trash.mjs';

test('trash lists origin and restores without overwrite', async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'wishbench-trash-'));
  await fsp.mkdir(path.join(root, '.trash/files/notes'), { recursive: true });
  await fsp.writeFile(path.join(root, '.trash/files/notes/x.md.2026-12-11T01-02-03-004Z'), 'old');
  await fsp.mkdir(path.join(root, 'notes')); await fsp.writeFile(path.join(root, 'notes/x.md'), 'new');
  const t = trashStore(root), rows = await t.list(); assert.equal(rows[0].origin, 'notes/x.md');
  assert.equal(await t.restore(rows[0].path), 'notes/x (2).md');
  assert.equal(await fsp.readFile(path.join(root, 'notes/x (2).md'), 'utf8'), 'old');
  await fsp.rm(root, { recursive: true, force: true });
});

test('only deleted writable user entries can be listed, read or restored', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'trash-scope-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const store = trashStore(root), stamp = '.2026-12-11T01-02-03-004Z';
  const entries = ['files/notes/ok.md', 'plugins/notes/history.md', 'edits/notes/x.md', 'files/research/x.md', 'files/memory/x.md'];
  for (const rel of entries) {
    const f = path.join(root, '.trash', rel + stamp);
    await fsp.mkdir(path.dirname(f), { recursive: true });
    await fsp.writeFile(f, rel);
  }
  const safe = entries[0] + stamp;
  assert.deepEqual((await store.list()).map(x => x.path), [safe]);
  assert.equal(await store.read(safe), entries[0]);
  for (const rel of [...entries.slice(1).map(x => x + stamp), '../notes/x', 'files/notes/../memory/x.md' + stamp]) {
    await assert.rejects(store.read(rel));
    await assert.rejects(store.restore(rel));
  }
  await fsp.symlink(path.join(root, '.trash/edits/notes'), path.join(root, '.trash/files/notes/alias'), 'junction');
  const alias = 'files/notes/alias/x.md' + stamp;
  await assert.rejects(store.read(alias));
  await assert.rejects(store.restore(alias));
  await fsp.symlink(path.join(root, '.trash/edits'), path.join(root, 'notes'), 'junction');
  await assert.rejects(store.restore(safe));
  assert.equal(await store.read(safe), entries[0]);
});

test('parallel restores keep every same-name file', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'trash-race-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  await fsp.mkdir(path.join(root, '.trash/files/notes'), { recursive: true });
  const store = trashStore(root);
  const names = Array.from({ length: 8 }, (_, i) => 'files/notes/x.md.2026-12-11T01-02-03-00' + i + 'Z');
  for (const name of names) await fsp.writeFile(path.join(root, '.trash', name), name);
  const restored = await Promise.all(names.map(name => store.restore(name)));
  assert.equal(new Set(restored).size, names.length);
  assert.deepEqual(await Promise.all(restored.map(p => fsp.readFile(path.join(root, p), 'utf8'))), names);
});

test('a trashed folder restores alongside an occupied directory and rejects symlink children', async t => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'trash-dir-'));
  t.after(() => fsp.rm(root, { recursive: true, force: true }));
  const rel = 'files/notes/draft.2026-12-11T01-02-03-004Z';
  const dir = path.join(root, '.trash', rel), store = trashStore(root);
  await fsp.mkdir(dir, { recursive: true });
  await fsp.mkdir(path.join(root, 'notes/draft'), { recursive: true });
  await fsp.writeFile(path.join(dir, 'file.md'), 'draft');
  const alias = path.join(dir, 'alias');
  await fsp.symlink(path.join(root, 'notes'), alias, 'junction');
  await assert.rejects(store.restore(rel));
  assert.deepEqual(await fsp.readdir(path.join(root, 'notes')), ['draft']);
  await fsp.unlink(alias);
  assert.equal(await store.restore(rel), 'notes/draft (2)');
  assert.equal(await fsp.readFile(path.join(root, 'notes/draft (2)/file.md'), 'utf8'), 'draft');
});
