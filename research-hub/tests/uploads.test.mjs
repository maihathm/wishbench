import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { search } from '../core/search.mjs';
import { snapshots } from '../core/snapshots.mjs';

test('upload routes in an isolated Hub', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-uploads-'));
  const root = path.join(dir, 'workspace'), staging = path.join(root, '.tmp/uploads');
  const notes = path.join(root, 'notes');
  await fs.mkdir(notes, { recursive: true });
  const socket = net.createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const base = 'http://127.0.0.1:' + port;
  const server = spawn(process.execPath, ['server.js'], { cwd: path.resolve(import.meta.dirname, '..'), stdio: 'ignore',
    env: { ...process.env, HOME: dir, USERPROFILE: dir, HUB_ROOT: root, HUB_AUTH: 'none', HOST: '127.0.0.1', PORT: String(port), HUB_PLUGIN_MARKETS: 'off' } });
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) { const done = once(server, 'exit'); server.kill(); await done; }
    await fs.rm(dir, { recursive: true, force: true });
  });
  for (let i = 0; i < 100; i++) {
    try { await fetch(base + '/api/auth/me'); break; } catch { if (server.exitCode !== null) throw Error('Hub exited'); await delay(50); }
  }
  const upload = (route, field, name, data, fields = {}) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    form.append(field, new Blob([data]), name);
    return fetch(base + route, { method: 'POST', headers: { 'x-hub': '1' }, body: form });
  };

  await t.test('simultaneous same-name uploads keep the original and each submitted file', async () => {
    await fs.writeFile(path.join(notes, 'sample.txt'), 'original');
    const contents = Array.from({ length: 8 }, (_, i) => String(i));
    const names = await Promise.all(contents.map(async body => {
      const response = await upload('/api/fs/upload', 'files', 'sample.txt', body, { dir: 'notes' });
      assert.equal(response.status, 201);
      return (await response.json()).paths[0];
    }));
    assert.equal(new Set(names).size, contents.length);
    assert.deepEqual(await Promise.all(names.map(name => fs.readFile(path.join(root, name), 'utf8'))), contents);
    assert.equal(await fs.readFile(path.join(notes, 'sample.txt'), 'utf8'), 'original');
  });

  await t.test('credential dry-run works with disk staging unavailable', async () => {
    const moved = staging + '-saved';
    await fs.rename(staging, moved);
    try {
      const r = await upload('/api/connections/accounts/import', 'files', 'fixture.json', JSON.stringify({ OPENAI_API_KEY: 'offline-fixture' }), { dry: '1' });
      assert.equal(r.status, 200);
      assert.equal((await r.json()).results[0].status, 'ready');
    } finally { await fs.rename(moved, staging); }
  });

  await t.test('validation and missing-resource failures release staged uploads', async () => {
    for (const [route, field, name, fields, status] of [
      ['/api/fs/upload', 'files', 'x.pdf', { dir: 'notes' }, 400],
      ['/api/fs/upload', 'files', 'x.md', { dir: 'private' }, 403],
      ['/api/papers/missing/pdf', 'pdf', 'x.pdf', {}, 404],
      ['/api/prefs/background', 'image', 'x.png', {}, 400],
    ]) {
      const res = await upload(route, field, name, 'fixture', fields);
      assert.equal(res.status, status);
      for (let i = 0; i < 30 && (await fs.readdir(staging)).length; i++) await delay(10);
      assert.deepEqual(await fs.readdir(staging), [], route);
    }
  });

  await t.test('repeated changes requests do not accumulate reverted paths', async () => {
    const id = 'test-cache', run = { before: 'a', after: 'b' };
    const prefix = path.join(root, 'chats', id);
    await fs.writeFile(prefix + '.json', JSON.stringify({ id, agent: 'claude' }));
    const events = [{ t: 'changes', ...run, reverted: [] }, { t: 'reverted', ...run, paths: ['notes/x.md'] }];
    await fs.writeFile(prefix + '.jsonl', events.map(event => JSON.stringify(event)).join('\n'));
    for (let i = 0; i < 2; i++) {
      const runs = (await (await fetch(base + '/api/chats/' + id + '/changes')).json()).runs;
      assert.deepEqual(runs[0].reverted, ['notes/x.md']);
    }
  });

  await t.test('local share imports and uploads reserve separate artifact names', async () => {
    await fs.writeFile(path.join(notes, 'review.md'), 'local');
    const submissions = Array.from({ length: 8 }, (_, i) => i % 2
      ? upload('/api/shares/artifacts', 'file', 'review.md', String(i))
      : fetch(base + '/api/shares/import', { method: 'POST', headers: { 'x-hub': '1', 'content-type': 'application/json' },
        body: JSON.stringify({ path: 'notes/review.md' }) }));
    const names = await Promise.all(submissions.map(async pending => {
      const response = await pending;
      assert.equal(response.status, 201);
      return (await response.json()).path;
    }));
    assert.equal(new Set(names).size, submissions.length);
    for (const [i, name] of names.entries()) {
      assert.equal(await fs.readFile(path.join(root, 'shares', name), 'utf8'), i % 2 ? String(i) : 'local');
    }
  });

  await t.test('staged files stay out of discovery and snapshots', async () => {
    const marker = 'upload-staging-marker';
    const snap = snapshots({ root, gitDir: path.join(dir, 'shadow.git') });
    await fs.writeFile(path.join(staging, 'marker.md'), marker);
    const initial = await snap.snap('init');
    assert.equal(await snap.show(initial, '.tmp/uploads/marker.md'), null);
    await fs.writeFile(path.join(root, '.gitignore'), '!/.tmp/\n');
    // An existing shadow index may already include the directory under an older workspace ignore rule.
    const gitDir = path.join(dir, 'shadow.git');
    execFileSync('git', ['--git-dir=' + gitDir, '--work-tree=' + root, 'add', '-f', '--', '.tmp'], { cwd: root });
    const sha = await snapshots({ root, gitDir }).snap('test');
    assert.equal(await snap.show(sha, '.tmp/uploads/marker.md'), null);
    const duringRehearsal = await snap.snap('rehearsal', new Map([['notes/large.md', 'oversized']]));
    assert.equal(await snap.show(duringRehearsal, '.tmp/uploads/marker.md'), null);
    await fs.symlink(staging, path.join(root, 'blog'), 'junction');
    const shared = await fetch(base + '/api/shares/import', { method: 'POST',
      headers: { 'x-hub': '1', 'content-type': 'application/json' }, body: JSON.stringify({ path: 'blog/marker.md' }) });
    assert.equal(shared.status, 403);
    assert.deepEqual((await search(root, marker)).hits, []);
    const list = await (await fetch(base + '/api/shares/local')).json();
    assert.ok(list.items.every(item => !item.path.endsWith('/marker.md')));
    assert.equal((await fetch(base + '/api/fs/raw?path=.tmp/uploads/marker.md')).status, 403);
  });
});

test('exclusive copy fallback keeps occupied names on filesystems without hard links', async t => {
  const { storeUpload } = await import('../core/uploads.mjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-exclusive-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.writeFile(path.join(dir, 'source'), 'new');
  await fs.writeFile(path.join(dir, '1.txt'), 'original');
  t.mock.method(fs, 'link', async () => { throw Object.assign(Error('cross-device'), { code: 'EXDEV' }); });
  assert.equal(await storeUpload(path.join(dir, 'source'), dir, i => i + '.txt'), '2.txt');
  assert.equal(await fs.readFile(path.join(dir, '1.txt'), 'utf8'), 'original');
  assert.equal(await fs.readFile(path.join(dir, '2.txt'), 'utf8'), 'new');
});

test('startup reaps only upload files from exited processes', async t => {
  const { prepareUploadDir } = await import('../core/uploads.mjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-staging-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const staging = await prepareUploadDir(dir);
  const child = spawnSync(process.execPath, ['-e', '']);
  assert.equal(child.status, 0);
  const filename = pid => pid + '-' + 'a'.repeat(24) + '.upload';
  await fs.mkdir(path.join(staging, 'keep'));
  for (const pid of [process.pid, child.pid]) await fs.writeFile(path.join(staging, filename(pid)), '');
  await prepareUploadDir(dir);
  assert.deepEqual((await fs.readdir(staging)).sort(), [filename(process.pid), 'keep'].sort());
});

test('PDF validation reads only the five-byte signature and rejects short headers', async t => {
  const { hasPdfHeader } = await import('../core/uploads.mjs');
  const { default: disk } = await import('node:fs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-pdf-header-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'upload');
  const open = t.mock.method(disk, 'createReadStream');
  await fs.writeFile(file, '%PDF-');
  await fs.truncate(file, 50 * 1024 * 1024);
  assert.equal(await hasPdfHeader(file), true);
  assert.equal(open.mock.calls[0].result.bytesRead, 5);
  for (const body of ['', '%PDF', '%Pdf-', 'x%PDF-']) {
    await fs.writeFile(file, body);
    assert.equal(await hasPdfHeader(file), false);
  }
});
