import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { listEntries } from '../core/file-list.mjs';

test('directory batches preserve directory-first numeric ordering, visible entries and fresh stats', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-list-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = n => path.join(dir, n);
  await Promise.all(['folder', '_site'].map(n => fs.mkdir(file(n))));
  await Promise.all(Array.from({ length: 100 }, (_, i) => fs.writeFile(file('f' + i), 'x')));
  await fs.writeFile(file('.hidden'), '');
  const stat = fs.lstat;
  let inFlight = 0, peak = 0;
  t.mock.method(fs, 'lstat', async (...args) => {
    peak = Math.max(peak, ++inFlight);
    try { return await stat(...args); } finally { inFlight--; }
  });
  const list = () => listEntries(dir, 'blog', r => r === 'blog/f2');
  const rows = await list();
  assert.equal(rows.length, 101);
  assert.deepEqual(rows.slice(0, 5).map(e => e.name), ['folder', 'f0', 'f1', 'f2', 'f3']);
  assert.equal(rows[3].editable, true);
  assert.equal(rows[3].writable, true);
  assert.equal(rows[3].size, 1);
  assert.ok(peak > 1 && peak < 100);
  await fs.appendFile(file('f2'), 'modified');
  assert.equal((await list())[3].size, 9);
});
