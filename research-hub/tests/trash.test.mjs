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
