#!/usr/bin/env node
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(APP, '..');
const root = path.resolve(process.env.HUB_ROOT || path.join(REPO, 'examples/workspace'));
const args = process.argv.slice(2);
const cmd = args.shift() ?? 'help';
const flag = (name) => args.includes(`--${name}`);
const value = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
const say = (s) => process.stdout.write(`${s}\n`);
const die = (s) => { process.stderr.write(`wishbench: ${s}\n`); process.exitCode = 1; };
const run = (bin, a, opts = {}) => new Promise((resolve, reject) => {
  const p = spawn(bin, a, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...opts }); let out = '', err = '';
  p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  p.once('error', reject);
  p.on('close', (code) => resolve({ code, out, err }));
});
const checkTarNames = (text) => text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).every((n) => !path.isAbsolute(n) && !/^[A-Za-z]:[\\/]/.test(n) && !n.split(/[\\/]/).includes('..') && !n.includes('\0'));

if (cmd === '--version') {
  const pkg = JSON.parse(await fsp.readFile(path.join(APP, 'package.json'), 'utf8'));
  say(pkg.version);
  process.exit(0);
}

async function backup(file = path.join(process.cwd(), `wishbench-${new Date().toISOString().slice(0, 10)}.tar.gz`)) {
  const out = path.resolve(file); const parent = path.dirname(out); await fsp.mkdir(parent, { recursive: true });
  const entries = [path.basename(root)];
  if (flag('with-config')) {
    const cfg = path.join(os.homedir(), '.config', 'mynas-hub');
    if (fs.existsSync(cfg)) entries.push('-C', os.homedir(), '.config/mynas-hub');
    say('Warning: --with-config includes login sessions, API keys, and agent credentials. Treat the archive as a secret.');
  }
  const r = await run('tar', ['-czf', out, '--exclude=.tmp', '-C', path.dirname(root), ...entries]);
  if (r.code) throw new Error(r.err.trim() || 'tar failed');
  say(`Backup written to ${out}`);
}

async function restore(file, dest) {
  if (!file || !dest) throw new Error('usage: wishbench restore archive.tar.gz new-folder');
  const out = path.resolve(dest); if (fs.existsSync(out) && (await fsp.readdir(out)).length) throw new Error('restore folder must be empty');
  await fsp.mkdir(out, { recursive: true });
  const list = await run('tar', ['-tzf', path.resolve(file)]); if (list.code || !checkTarNames(list.out)) throw new Error('archive contains unsafe paths');
  const verbose = await run('tar', ['-tvzf', path.resolve(file)]); if (verbose.code || /^[lshcbp]/m.test(verbose.out)) throw new Error('archive contains symlinks or special files');
  const r = await run('tar', ['-xzf', path.resolve(file), '-C', out]); if (r.code) throw new Error(r.err.trim() || 'tar failed');
  say(`Restored into ${out}`);
}

async function doctor() {
  const checks = [];
  const add = (ok, text, fix = '') => checks.push(`${ok ? 'OK' : '!!'} ${text}${!ok && fix ? ` — ${fix}` : ''}`);
  add(Number(process.versions.node.split('.')[0]) >= 22, `Node.js ${process.versions.node}`, 'install Node.js 22 or newer');
  for (const d of ['papers', 'notes', 'chats', 'inbox']) { const p = path.join(root, d); add(fs.existsSync(p), `${d}/ exists`, `mkdir -p ${p}`); }
  try { await fsp.access(root, fs.constants.R_OK | fs.constants.W_OK); add(true, `workspace writable: ${root}`); } catch { add(false, `workspace writable: ${root}`, 'fix ownership or permissions'); }
  add((await run(process.platform === 'win32' ? 'where' : 'which', ['git'])).code === 0, 'git available', 'install git');
  const port = Number(process.env.PORT || 8787); const net = await import('node:net');
  const free = await new Promise((resolve) => { const s = net.createServer().once('error', () => resolve(false)).once('listening', () => s.close(() => resolve(true))).listen(port, '127.0.0.1'); });
  add(free, `port ${port} is free`, 'choose another PORT');
  for (const a of ['claude', 'codex', 'agy']) { const w = await run(process.platform === 'win32' ? 'where' : 'which', [a]); add(w.code === 0, `${a} installed`, `install ${a} and sign in on Connections`); }
  try { const st = await fsp.statfs(root); add(st.bavail * st.bsize > 1e9, 'more than 1 GB free disk', 'free disk space'); } catch { add(false, 'disk space unknown'); }
  const cfg = path.join(os.homedir(), '.config', 'mynas-hub');
  if (process.platform !== 'win32' && fs.existsSync(cfg)) {
    const mode = (await fsp.stat(cfg)).mode;
    add((mode & 0o077) === 0, 'config folder is private', 'chmod 700 ~/.config/mynas-hub');
  }
  add((process.env.HUB_AUTH || 'password') !== 'none' || /^127\.0\.0\.1$|^localhost$/.test(process.env.HOST || '127.0.0.1'), 'auth mode matches host');
  say(checks.join('\n'));
}

async function demo() {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'wishbench-demo-')); const ws = path.join(tmp, 'workspace');
  await fsp.cp(path.join(REPO, 'examples/workspace'), ws, { recursive: true });
  const demo = await import('../../docs/screenshots/demo/data.mjs');
  for (const p of demo.PAPERS) { const d = path.join(ws, 'papers', p.slug); await fsp.mkdir(d, { recursive: true }); await fsp.writeFile(path.join(d, 'meta.yaml'), demo.metaYaml(p)); await fsp.writeFile(path.join(d, 'notes.md'), demo.notesMd(p)); }
  for (const [rel, body] of Object.entries(demo.FILES)) { const f = path.join(ws, rel); await fsp.mkdir(path.dirname(f), { recursive: true }); await fsp.writeFile(f, body); }
  await fsp.writeFile(path.join(ws, 'activity.log'), demo.ACTIVITY.map((x) => x.join(' | ')).join('\n') + '\n');
  const home = path.join(tmp, 'home'); await fsp.mkdir(path.join(home, '.config'), { recursive: true });
  const port = Number(value('port') || process.env.PORT || 8787); const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), HUB_ROOT: ws, HUB_AUTH: 'none', HOST: '127.0.0.1', PORT: String(port), SHADOW_GIT: path.join(home, '.config', 'mynas-hub', 'shadow.git') };
  const sharePort = port + 1;
  const shareUrl = `http://127.0.0.1:${sharePort}`;
  const children = [
    spawn(process.execPath, ['server.js'], { cwd: path.join(REPO, 'share-service'), env: { ...env, PORT: String(sharePort) }, stdio: 'inherit' }),
    spawn(process.execPath, ['server.js'], { cwd: APP, env: { ...env, SHARE_BASE_URL: shareUrl, SHARE_INTERNAL_URL: shareUrl }, stdio: 'inherit' }),
  ];
  const closed = children.map(child => once(child, 'close'));
  const stop = () => children.forEach(child => child.kill());
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  try {
    say(`Demo running at http://127.0.0.1:${port}`);
    const [code] = await Promise.race(closed);
    process.exitCode = code ?? 0;
  } finally {
    stop();
    await Promise.allSettled(closed);
    process.off('SIGINT', stop); process.off('SIGTERM', stop);
    await fsp.rm(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
}

const commands = { demo, doctor, backup, restore };
if (Object.hasOwn(commands, cmd)) {
  try { await commands[cmd](...args); } catch (e) { die(e.message); }
} else {
  if (!args.length && ['help', '--help', '-h'].includes(cmd)) {
    say('wishbench demo | doctor | backup [file.tar.gz] [--with-config] | restore <file> <new-folder>');
    say('\nWorkspace commands (wishbench or mynas)');
  }
  await import('./mynas.mjs');
}
