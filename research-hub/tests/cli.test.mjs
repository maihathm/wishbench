import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
const CLI = path.resolve(import.meta.dirname, '../bin/wishbench.mjs');

test('wishbench forwards search arguments, JSON output and the missing-query exit code', async () => {
  const env = { ...process.env, HUB_ROOT: path.resolve(import.meta.dirname, '../../examples/workspace') };
  const { stdout } = await run(process.execPath, [CLI, 'search', 'Attention Is All You Need', '--in', 'papers', '--json'], { env });
  assert.ok(JSON.parse(stdout).hits.some(hit => hit.path === 'papers/2017-vaswani-attention/meta.yaml'));
  await assert.rejects(run(process.execPath, [CLI, 'search'], { env }), { code: 1, stdout: '', stderr: /^mynas: / });
});

test('wishbench backup and restore round-trip a workspace', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbench-cli-'));
  const ws = path.join(tmp, 'workspace'); await fs.mkdir(path.join(ws, 'notes'), { recursive: true });
  await fs.writeFile(path.join(ws, 'notes', 'x.md'), 'hello');
  await fs.mkdir(path.join(ws, '.tmp/uploads'), { recursive: true });
  await fs.writeFile(path.join(ws, '.tmp/uploads/staged'), 'temporary');
  const archive = path.join(tmp, 'x.tar.gz');
  await run(process.execPath, [CLI, 'backup', archive], { env: { ...process.env, HUB_ROOT: ws } });
  const dest = path.join(tmp, 'restored');
  await run(process.execPath, [CLI, 'restore', archive, dest], { env: process.env });
  assert.equal(await fs.readFile(path.join(dest, 'workspace', 'notes', 'x.md'), 'utf8'), 'hello');
  await assert.rejects(fs.stat(path.join(dest, 'workspace', '.tmp')), { code: 'ENOENT' });
  await fs.rm(tmp, { recursive: true, force: true });
});

test('wishbench restore refuses a non-empty destination', async () => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wishbench-cli-'));
  const ws = path.join(tmp, 'workspace'); await fs.mkdir(ws); await fs.writeFile(path.join(ws, 'x'), 'x');
  const archive = path.join(tmp, 'x.tar.gz');
  await run(process.execPath, [CLI, 'backup', archive], { env: { ...process.env, HUB_ROOT: ws } });
  const dest = path.join(tmp, 'dest'); await fs.mkdir(dest); await fs.writeFile(path.join(dest, 'keep'), 'keep');
  await assert.rejects(run(process.execPath, [CLI, 'restore', archive, dest], { env: process.env }));
  await fs.rm(tmp, { recursive: true, force: true });
});
