import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { reserveRun, parseEvents, jsonLines, workspaceWrites, devPrompt, turnError, messageText, claudeResultError } from '../core/runs.mjs';
import { storeUpload } from '../core/uploads.mjs';
import { trashStore } from '../core/trash.mjs';
import { snapshots, TRACKED } from '../core/snapshots.mjs';
import { routineStore } from '../core/routines.mjs';

async function workspace(t) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-run-'));
  t.after(() => fs.rm(tmp, { recursive: true, force: true, maxRetries: 3 }));
  return tmp;
}

test('reservation rejects a duplicate, enforces the global cap and marks overlapping jobs', () => {
  const running = new Map(), a = {}, b = {};
  reserveRun(running, 'a', a, 2);
  assert.throws(() => reserveRun(running, 'a', {}, 2), { status: 409 });
  reserveRun(running, 'b', b, 2);
  assert.throws(() => reserveRun(running, 'c', {}, 2), { status: 429 });
  assert.ok(a.overlap && b.overlap);
});

test('rehearsal needs an empty workspace and excludes every new run', () => {
  const running = new Map([['a', {}]]);
  assert.throws(() => reserveRun(running, 'b', { rehearse: true }, 3), /Diễn tập/);
  running.clear();
  reserveRun(running, 'b', { rehearse: true }, 3);
  for (const rehearse of [true, false]) assert.throws(() => reserveRun(running, 'c', { rehearse }, 3), /Diễn tập/);
  assert.equal(running.size, 1);
});

test('a torn final record preserves legacy events and the next contiguous cursor', () => {
  const raw = '{"t":"user"}\r\n{"t":"text","n":1}\r\n{"t":';
  assert.deepEqual(parseEvents(raw), [{ t: 'user', n: 0 }, { t: 'text', n: 1 }]);
  assert.equal(parseEvents(raw + '\n{"t":"state"}\n').at(-1).n, 2);
});

test('agent JSON lines decode every UTF-8 split and the last record without a newline', () => {
  const rows = [{ t: 'Tiếng Việt 🧪' }, { t: '最後' }];
  const out = [], lines = jsonLines(e => out.push(e));
  for (const byte of Buffer.from(rows.map(r => JSON.stringify(r)).join('\n'))) lines.write(Buffer.from([byte]));
  lines.end();
  assert.deepEqual(out, rows);
});

test('legacy idle is terminal, running and incomplete turns never settle as success', () => {
  const ev = [{ t: 'user' }, { t: 'state', state: 'idle' }];
  assert.equal(turnError(ev), undefined);
  assert.equal(turnError(ev, { requireIdle: true }), undefined);
  ev.push({ t: 'user' }, { t: 'state', state: 'running' });
  assert.equal(turnError(ev), undefined);
  assert.ok(turnError(ev, { requireIdle: true }));
  ev.push({ t: 'error', text: 'quota' }, { t: 'state', state: 'idle', outcome: 'failed' });
  assert.equal(turnError(ev, { requireIdle: true }).text, 'quota');
});

test('terminal success supersedes a quota notice and repeated failure text remains a recorded error', () => {
  const job = { quotaRejected: true, lastText: 'limit reached' };
  assert.deepEqual(claudeResultError({ is_error: true, result: job.lastText }, job), { t: 'error', text: job.lastText });
  assert.ok(job.quotaRejected);
  assert.equal(claudeResultError({ subtype: 'success', is_error: false }, job), undefined);
  assert.equal(job.quotaRejected, false);
});

test('DEV prompt authorizes editing and testing with human review', () => {
  assert.equal(devPrompt('user'), '');
  const dev = devPrompt('dev');
  for (const text of ['apps/', 'chạy test', 'xem lại', 'Không commit, không push']) assert.ok(dev.includes(text));
  assert.doesNotMatch(dev, /origin main|git -C apps push/);
});

test('message validation preserves the exact boundary and rejects truncation', () => {
  assert.equal(messageText('x'.repeat(20000)).length, 20000);
  assert.throws(() => messageText('x'.repeat(20000) + '!'), { status: 400 });
});

test('skipped routine attempts retain the running chat for settlement', async t => {
  const db = routineStore(path.join(await workspace(t), 'routines.json'));
  const r = await db.create({ name: 'daily', kind: 'agent', time: '07:00', prompt: 'summarize' });
  await db.record(r.id, { at: 'a', state: 'running', chat: 'chat' });
  await db.record(r.id, { at: 'b', state: 'skipped' });
  assert.equal((await db.get(r.id)).last.state, 'running');
  const settled = await db.record(r.id, { at: 'a', state: 'ok', chat: 'chat', replace: true });
  assert.deepEqual(settled.history.map(e => e.state), ['ok', 'skipped']);
});

test('stash moves only covered agent files, preserving Hub saves, uploads and oversized originals', async t => {
  const tmp = await workspace(t), root = path.join(tmp, 'workspace');
  await fs.mkdir(path.join(root, 'notes'), { recursive: true });
  const note = name => path.join(root, 'notes', name);
  await fs.writeFile(note('large.md'), '');
  await fs.truncate(note('large.md'), 17 * 1024 * 1024);
  const writes = workspaceWrites(root, TRACKED);
  const snap = snapshots({ root, gitDir: path.join(tmp, 'shadow.git'), io: writes.io });
  writes.start();
  const initial = await snap.uncovered(), a = await snap.snap('before', initial);
  await writes.io.writeFile(note('save.tmp'), 'human');
  await writes.io.rename(note('save.tmp'), note('save.md'));
  const staged = path.join(tmp, 'upload');
  await fs.writeFile(staged, 'human upload');
  await storeUpload(staged, path.join(root, 'notes'), () => 'upload.md', writes.io);
  const trashed = 'files/notes/restored.md.2026-01-01T00-00-00-000Z';
  await fs.mkdir(path.join(root, '.trash/files/notes'), { recursive: true });
  await fs.writeFile(path.join(root, '.trash', trashed), 'human restore');
  await trashStore(root, writes.io).restore(trashed);
  await writes.asAgent(() => writes.io.writeFile(note('agent.md'), 'agent'));
  await fs.writeFile(note('large.md'), 'now small');
  await fs.writeFile(note('result.pdf'), 'binary extension');
  const final = await snap.uncovered(), b = await snap.snap('after', final);
  const plan = snap.rehearsalPlan(await snap.changes(a, b), initial, final, p => writes.touched(p), new Set());
  assert.deepEqual(plan.files.map(f => f.path), ['notes/agent.md']);
  assert.deepEqual(plan.uncovered.sort(), ['notes/large.md', 'notes/result.pdf']);
  await writes.stash(() => writes.asAgent(() => snap.revert(a, b, plan.files.map(f => f.path), { trash: path.join(tmp, 'trash') })));
  assert.equal(await fs.readFile(note('save.md'), 'utf8'), 'human');
  assert.equal(await fs.readFile(note('large.md'), 'utf8'), 'now small');
  assert.equal(await fs.readFile(note('upload.md'), 'utf8'), 'human upload');
  assert.equal(await fs.readFile(note('restored.md'), 'utf8'), 'human restore');
  await assert.rejects(fs.stat(note('agent.md')), { code: 'ENOENT' });
});

test('normal agent exit leaves its requested background work alive', async t => {
  const cwd = await workspace(t);
  const worker = `const fs = require('node:fs');
    const timer = setInterval(() => {
      if (fs.existsSync('agent-exited')) { fs.writeFileSync('finished', 'yes'); clearInterval(timer); }
    }, 25);
    setTimeout(() => process.exit(1), 10000).unref();`;
  // Windows libuv puts attached children in a kill-on-close job owned by the spawning agent.
  const main = "require('node:child_process').spawn(process.execPath, ['-e', " + JSON.stringify(worker) + "], {stdio: 'ignore', detached: process.platform === 'win32'}).unref()";
  const child = spawn(process.execPath, [path.resolve(import.meta.dirname, '../core/run-child.mjs'), process.execPath, '-e', main],
    { cwd, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
  assert.equal((await once(child, 'exit'))[0], 0);
  await fs.writeFile(path.join(cwd, 'agent-exited'), '');
  for (let i = 0; i < 100; i++) {
    if (await fs.stat(path.join(cwd, 'finished')).catch(() => null)) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.fail('background child terminated after normal exit');
});

test('stopping a run closes the agent and its descendant', { timeout: 15000 }, async t => {
  const cwd = await workspace(t);
  // An inherited pipe closes only after both processes have exited.
  const worker = "console.log('ready'); setTimeout(() => {}, 30000)";
  const main = "require('node:child_process').spawn(process.execPath, ['-e', " + JSON.stringify(worker) + "], {stdio:'inherit'})";
  const child = spawn(process.execPath, [path.resolve(import.meta.dirname, '../core/run-child.mjs'), process.execPath, '-e', main],
    { cwd, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  const stopped = Promise.all([once(child, 'exit'), once(child.stdout, 'end')]);
  t.after(() => { if (child.connected) child.disconnect(); });
  assert.match(String((await once(child.stdout, 'data'))[0]), /ready/);
  child.send('stop');
  await stopped;
});
