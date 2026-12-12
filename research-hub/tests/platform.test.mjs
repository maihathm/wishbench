import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { badSegment, windowsShim } from '../core/platform.mjs';
import { displayFileLinks, displayPath } from '../core/agent-paths.mjs';
import { caseOnlyRename, canWrite } from '../core/workspace-paths.mjs';
import { parseOutput } from '../core/gpu.mjs';
import { memoryStore } from '../memory.js';
import { lineDiff } from '../../share-service/diff.js';

test('workspace paths and encoded file links display with portable separators', () => {
  const root = 'C:\\My Work';
  assert.equal(displayPath(root, 'notes\\x.md', path.win32), 'notes/x.md');
  assert.equal(displayPath('/work', 'literal\\name.md', path.posix), 'literal\\name.md');
  assert.equal(displayPath(root, 'c:/my work/notes/x.md', path.win32), 'notes/x.md');
  assert.equal(displayPath(root, 'D:\\x.md', path.win32), 'D:\\x.md');
  assert.equal(displayFileLinks(root, '[note](file:///C:/My%20Work/notes/a%23b.md)', path.win32), '`notes/a#b.md`');
  assert.equal(displayFileLinks('\\\\host\\work', '[n](file://host/work/notes/a.md)', path.win32), '`notes/a.md`');
  assert.equal(displayFileLinks('/work', '[n](file:///work/a%20b.md)', path.posix), '`a b.md`');
  assert.equal(displayFileLinks('/work', '[n](file:///work/%zz)', path.posix), '[n](file:///work/%zz)');
});

test('npm Windows shims pass native and Node CLI arguments literally', () => {
  const shim = 'C:\\Tools Here\\agent.cmd', args = ['two words', 'a&b'];
  const script = 'SET "_prog=node"\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%" "%dp0%\\node_modules\\agent\\cli.js" %*\r\n';
  assert.deepEqual(windowsShim(shim, args, script), [process.execPath, ['C:\\Tools Here\\node_modules\\agent\\cli.js', ...args]]);
  assert.deepEqual(windowsShim(shim, args, '"%~dp0node_modules\\agent\\agent.exe" %*\r\n'), ['C:\\Tools Here\\node_modules\\agent\\agent.exe', args]);
  assert.deepEqual(windowsShim(shim, args, script.replace('cli.js', 'cli')), [process.execPath, ['C:\\Tools Here\\node_modules\\agent\\cli', ...args]]);
  const legacy = '@IF EXIST "%~dp0\\node.exe" (\r\n"%~dp0\\node.exe" "%~dp0\\cli.js" %*\r\n) ELSE (\r\nnode "%~dp0\\cli.js" %*\r\n)';
  assert.deepEqual(windowsShim(shim, args, legacy), [process.execPath, ['C:\\Tools Here\\cli.js', ...args]]);
  assert.throws(() => windowsShim(shim, args, script.replace('_prog=node', '_prog=python')), /without a shell/);
  assert.throws(() => windowsShim(shim, args, 'echo "%dp0%\\agent.exe" %*'), /without a shell/);
  assert.throws(() => windowsShim(shim, args, '@echo hello %*'), /without a shell/);
});

test('Windows filename rules distinguish ordinary names from device aliases', () => {
  for (const name of ['CON.txt', 'aux', 'COM¹.md', 'draft.', 'draft ', 'a|b']) assert.ok(badSegment(name, true), name);
  for (const name of ['console.md', 'draft 1.md', 'tiếng Việt.txt']) assert.equal(badSegment(name, true), false);
  assert.equal(badSegment('con.txt', false), false);
});

test('case-only renames preserve distinct entries and generated site files stay read-only', () => {
  assert.ok(caseOnlyRename('draft.md', 'Draft.md', ['draft.md']));
  assert.ok(!caseOnlyRename('draft.md', 'Draft.md', ['draft.md', 'Draft.md']));
  assert.ok(!caseOnlyRename('draft.md', 'other.md', ['draft.md', 'other.md']));
  assert.equal(canWrite('blog/_Site/page.md'), false);
});

test('CRLF memory proposals retain their metadata and body', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-memory-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const store = memoryStore({ root: dir, registry: path.join(dir, 'registry.json') });
  await fs.writeFile(path.join(dir, 'memory/_proposed/reading.md'), '---\r\nname: Reading list\r\ntype: reference\r\n---\r\n\r\nBooks\r\n');
  const { proposed: [note] } = await store.list();
  assert.deepEqual([note.name, note.type, note.body], ['Reading list', 'reference', 'Books']);
});

test('CRLF process records and version comparisons use whole lines', () => {
  for (const [time, seconds] of [['62', 62], ['01:02', 62], ['02:01:02', 7262], ['1-02:01:02', 93662]]) {
    const input = ['@@GPU 0', '0, gpu-a, A, 3, 4, 100, 30', '@@APPS', 'gpu-a, 123, python, 4', '@@PS', `123 alice ${time} python train.py`];
    const { jobs } = parseOutput(input.join('\r\n') + '\r\n');
    assert.deepEqual([jobs[0].user, jobs[0].elapsed, jobs[0].args], ['alice', seconds, 'python train.py']);
  }
  assert.deepEqual(lineDiff('one\r\ntwo', 'one\ntwo'), [[' ', 'one'], [' ', 'two']]);
});

test('a memory named memory cannot replace the index on a case-insensitive volume', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-memory-case-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const store = memoryStore({ root, registry: path.join(root, 'registry.json'), today: () => '2026-12-09', appendLog: async () => {} });
  const dir = path.join(root, 'memory');
  // Model two spellings resolving to one directory on a case-sensitive test host.
  if (!await fs.stat(path.join(dir, '_PROPOSED')).catch(() => null)) {
    await fs.symlink(path.join(dir, '_proposed'), path.join(dir, '_PROPOSED'), 'junction');
  }
  await assert.rejects(store.save({ slug: 'memory', body: 'reading notes' }), { status: 400 });
  await store.writeIndex();
  const index = await fs.readFile(path.join(dir, 'MEMORY.md'), 'utf8');
  await assert.rejects(store.remove('memory'), { status: 400 });
  assert.equal(await fs.readFile(path.join(dir, 'MEMORY.md'), 'utf8'), index);
});
