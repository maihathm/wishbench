import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chatFileReader } from '../core/chat-cache.mjs';

test('metadata and event results are isolated on first read, concurrent reads and cache hits', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-cache-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  for (const value of [{ queue: [{ text: 'initial' }] }, [{ files: ['notes/a.md'] }]]) {
    const file = path.join(dir, 'chat');
    await fs.writeFile(file, JSON.stringify(value));
    let parses = 0;
    const read = chatFileReader(text => { parses++; return JSON.parse(text); }, null);
    const [first, second] = await Promise.all([read(file), read(file)]);
    if (Array.isArray(first)) { first[0].files.push('other'); first.reverse(); }
    else first.queue[0].text = 'changed';
    assert.deepEqual(second, value);
    assert.deepEqual(await read(file), value);
    assert.equal(parses, 1);
    read.invalidate(file);
    assert.deepEqual(await read(file), value);
    assert.equal(parses, 2);
    await fs.writeFile(file, '{}');
    assert.deepEqual(await read(file), {});
  }
});

test('large event logs return independent parses without retaining a shared copy', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-large-cache-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'large.jsonl');
  await fs.writeFile(file, '[{"text":"large"}]');
  let parses = 0;
  const read = chatFileReader(text => { parses++; return JSON.parse(text); }, [], 8);
  const [a, b] = await Promise.all([read(file), read(file)]);
  a[0].text = 'changed';
  assert.equal(b[0].text, 'large');
  assert.equal(parses, 2);
});
