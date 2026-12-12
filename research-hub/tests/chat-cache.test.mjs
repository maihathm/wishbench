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

test('same-size edits with a restored mtime invalidate cached chat and configuration reads', async t => {
  const { secureJson } = await import('../core/secure-json.mjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-cache-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'record.json'), stamp = new Date('2000-01-01T00:00:00Z');
  const read = chatFileReader(JSON.parse, null), config = secureJson(file, {});
  // Model two writes with distinct change times even on filesystems with a coarse clock.
  const stat = fs.stat;
  let ctimeNs = 1n;
  t.mock.method(fs, 'stat', async (...args) => Object.assign(await stat(...args), { ctimeNs }));
  for (const value of ['A', 'B']) {
    await fs.writeFile(file, JSON.stringify({ value }));
    await fs.utimes(file, stamp, stamp);
    ctimeNs++;
    assert.deepEqual(await read(file), { value });
    assert.deepEqual(await config.read(), { value });
  }
});

test('secure JSON writers clean temporary files if a replacement fails', async t => {
  const { writeSecure, writeSecureSync } = await import('../core/secure-json.mjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-config-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const target = path.join(dir, 'existing-directory');
  await fs.mkdir(target);
  await assert.rejects(writeSecure(target, {}));
  assert.throws(() => writeSecureSync(target, {}));
  assert.deepEqual(await fs.readdir(dir), ['existing-directory']);
});
