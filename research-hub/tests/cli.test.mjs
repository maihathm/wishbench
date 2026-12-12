import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:net';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
const CLI = path.resolve(import.meta.dirname, '../bin/wishbench.mjs');

test('wishbench prints the package version', async () => {
  const { stdout } = await run(process.execPath, [CLI, '--version']);
  assert.equal(stdout.trim(), '0.3.0');
});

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

test('backup with config restores the user profile from a separate directory', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-backup-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const profile = path.join(dir, 'profile'), ws = path.join(dir, 'projects', 'workspace');
  await fs.mkdir(ws, { recursive: true });
  await fs.mkdir(path.join(profile, '.config/mynas-hub'), { recursive: true });
  await fs.writeFile(path.join(profile, '.config/mynas-hub/prefs.json'), '{}');
  const env = { ...process.env, HUB_ROOT: ws };
  delete env.HOME;
  delete env.USERPROFILE;
  env[process.platform === 'win32' ? 'USERPROFILE' : 'HOME'] = profile;
  const archive = path.join(dir, 'backup.tar.gz'), dest = path.join(dir, 'restored');
  await run(process.execPath, [CLI, 'backup', archive, '--with-config'], { env });
  await run(process.execPath, [CLI, 'restore', archive, dest], { env });
  assert.equal(await fs.readFile(path.join(dest, '.config/mynas-hub/prefs.json'), 'utf8'), '{}');
});

test('wishbench demo serves a non-empty paper library', async t => {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));

  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-demo-test-'));
  const demo = spawn(process.execPath, [CLI, 'demo', '--port', String(port)], {
    env: { ...process.env, TMPDIR: tmp, TEMP: tmp, TMP: tmp },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const closed = once(demo, 'close');
  t.after(async () => {
    try {
      if (demo.exitCode === null && demo.signalCode === null) {
        if (process.platform === 'win32') await run('taskkill', ['/pid', String(demo.pid), '/t', '/f']);
        else demo.kill('SIGTERM');
      }
      await closed;
    } finally {
      await fs.rm(tmp, { recursive: true, force: true, maxRetries: 3 });
    }
  });

  const url = `http://127.0.0.1:${port}`;
  let output = '';
  demo.stdout.on('data', chunk => { output += chunk; });
  const deadline = Date.now() + 15000;
  while (!output.includes(`Demo running at ${url}`) || !output.includes(`Wishbench: ${url}`)) {
    assert.equal(demo.exitCode, null, `demo exited during startup: ${output}`);
    assert.ok(Date.now() < deadline, `demo startup timed out: ${output}`);
    await delay(50);
  }
  const response = await fetch(url + '/api/papers', { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  const papers = await response.json();
  assert.ok(Array.isArray(papers) && papers.length > 0);
});

test('demo loads its data from a checkout with URL characters and follows the Hub exit', async t => {
  const repo = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-#demo-'));
  t.after(() => fs.rm(repo, { recursive: true, force: true }));
  const cli = path.join(repo, 'research-hub/bin/wishbench.mjs');
  for (const dir of [path.dirname(cli), path.join(repo, 'examples/workspace'), path.join(repo, 'docs/screenshots/demo')]) {
    await fs.mkdir(dir, { recursive: true });
  }
  await fs.copyFile(CLI, cli);
  await fs.writeFile(path.join(repo, 'docs/screenshots/demo/data.mjs'), "export const PAPERS = [], FILES = {'example.txt':'sample'}, ACTIVITY = [];");
  await fs.mkdir(path.join(repo, 'research-hub/public'));
  await fs.copyFile(new URL('../public/text.js', import.meta.url), path.join(repo, 'research-hub/public/text.js'));
  await fs.cp(new URL('../public/i18n', import.meta.url), path.join(repo, 'research-hub/public/i18n'), { recursive: true });
  await fs.cp(path.resolve(import.meta.dirname, '../../share-service'), path.join(repo, 'share-service'), { recursive: true });
  const socket = createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const sharePort = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  await fs.writeFile(path.join(repo, 'research-hub/server.js'), `
    (async () => {
      console.log(require('node:fs').readFileSync(require('node:path').join(process.env.HUB_ROOT, 'example.txt'), 'utf8'));
      for (let i = 0; i < 40; i++) {
        const res = await fetch(process.env.SHARE_BASE_URL + '/robots.txt').catch(() => null);
        if (res?.ok) { console.log(await res.text()); return; }
        await new Promise(resolve => setTimeout(resolve, 25));
      }
      process.exitCode = 1;
    })();`);
  const { stdout } = await run(process.execPath, [cli, 'demo', '--port', String(sharePort - 1)], { env: { ...process.env, TMPDIR: repo, TEMP: repo, TMP: repo } });
  assert.match(stdout, /sample/);
  assert.match(stdout, /Disallow: \//);
  await assert.rejects(fetch(`http://127.0.0.1:${sharePort}/robots.txt`));
  assert.ok(!(await fs.readdir(repo)).some(name => name.startsWith('wishbench-demo-')));
});

test('mynas paper returns headings and multiline notes from CRLF Markdown', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-paper-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const paper = path.join(dir, 'papers/reading');
  await fs.mkdir(paper, { recursive: true });
  await fs.writeFile(path.join(paper, 'meta.yaml'), 'title: Reading\r\n');
  await fs.writeFile(path.join(paper, 'notes.md'), '## Chapter 1\r\nOne\r\nTwo\r\n');
  const { stdout } = await run(process.execPath, [path.join(path.dirname(CLI), 'mynas.mjs'), 'paper', 'reading', '--json'],
    { env: { ...process.env, HUB_ROOT: dir } });
  assert.deepEqual(JSON.parse(stdout).notes, [{ head: 'Chapter 1', text: 'One\nTwo' }]);
});

test('doctor checks config permissions only where POSIX modes describe them', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-doctor-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const config = path.join(dir, '.config/mynas-hub');
  await fs.mkdir(config, { recursive: true });
  const env = { ...process.env, HOME: dir, USERPROFILE: dir, HUB_ROOT: dir, PORT: '0' };
  const diagnose = async () => (await run(process.execPath, [CLI, 'doctor'], { env })).stdout;
  if (process.platform === 'win32') {
    assert.doesNotMatch(await diagnose(), /config folder is private/);
  } else {
    await fs.chmod(config, 0o755);
    assert.match(await diagnose(), /!! config folder is private/);
    await fs.chmod(config, 0o700);
    assert.match(await diagnose(), /OK config folder is private/);
  }
});
