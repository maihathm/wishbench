// Kiểm tra nhanh trên Linux, macOS và Windows, không cần trình duyệt.
// Chạy Hub + dịch vụ chia sẻ trên bản sao examples/workspace trong thư mục tạm, với agent "claude" giả:
// trên Windows là shim claude.cmd kiểu npm (kiểm tra đường chạy shim không qua shell).
//   node tests/smoke.mjs
import fs from 'node:fs';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HUB_DIR = path.resolve(HERE, '..');
const APPS = path.resolve(HUB_DIR, '..');
const win = process.platform === 'win32';
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-smoke-#'));
const ROOT = path.join(TMP, 'workspace');
const HOME = path.join(TMP, 'home');
const BIN = path.join(TMP, 'bin');
const PORT = 18000 + Math.floor(Math.random() * 2000), SPORT = PORT + 1;
const HUB = `http://127.0.0.1:${PORT}`;

fs.cpSync(path.join(APPS, 'examples', 'workspace'), ROOT, { recursive: true });
fs.cpSync(path.join(HUB_DIR, 'plugins', 'radar'), path.join(ROOT, 'plugins', 'radar'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'private'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'private', 'secret.txt'), 'TOP-SECRET');
fs.mkdirSync(HOME, { recursive: true });

// Agent giả: in luồng stream-json như Claude Code và sửa một file để kiểm tra snapshot.
const fake = `import fs from 'node:fs';
import { once } from 'node:events';
if (process.argv.includes('--version')) { console.log('9.9.9 (Claude Code)'); process.exit(0); }
let input = ''; try { input = fs.readFileSync(0, 'utf8'); } catch {}
fs.appendFileSync('notes/smoke-agent.md', 'agent was here\\n');
const out = (o) => console.log(JSON.stringify(o));
out({ type: 'system', subtype: 'init', session_id: 'smoke-1', model: 'fake' });
out({ type: 'assistant', message: { content: [{ type: 'text', text: 'SMOKE_OK ' + (input.includes('smoke-file') ? 'saw-file' : 'no-file') }] } });
out({ type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: 'smoke-1', usage: { input_tokens: 10, output_tokens: 5 } });
`;
fs.mkdirSync(path.join(BIN, 'node_modules', 'fake-claude'), { recursive: true });
fs.writeFileSync(path.join(BIN, 'node_modules', 'fake-claude', 'cli.mjs'), fake);
if (win) {
  // Giống shim do npm (cmd-shim) tạo ra.
  fs.writeFileSync(path.join(BIN, 'claude.cmd'), [
    '@ECHO off', 'GOTO start', ':find_dp0', 'SET dp0=%~dp0', 'EXIT /b', ':start', 'SETLOCAL', 'CALL :find_dp0',
    'IF EXIST "%dp0%\\node.exe" (', '  SET "_prog=%dp0%\\node.exe"', ') ELSE (', '  SET "_prog=node"', '  SET PATHEXT=%PATHEXT:;.JS;=;%', ')',
    'endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\fake-claude\\cli.mjs" %*', ''].join('\r\n'));
} else {
  fs.writeFileSync(path.join(BIN, 'claude'), `#!/usr/bin/env node\nimport(${JSON.stringify(pathToFileURL(path.join(BIN, 'node_modules', 'fake-claude', 'cli.mjs')).href)});\n`, { mode: 0o755 });
}

const env = {
  ...process.env, HOME, USERPROFILE: HOME, HUB_ROOT: ROOT, HUB_AUTH: 'none', HOST: '127.0.0.1', HUB_MODE: '',
  PATH: `${BIN}${path.delimiter}${process.env.PATH}`, CLAUDE_CONFIG_DIR: path.join(HOME, '.claude'), CODEX_HOME: path.join(HOME, '.codex'),
  SHARE_BASE_URL: `http://127.0.0.1:${SPORT}`, SHARE_INTERNAL_URL: `http://127.0.0.1:${SPORT}`, HUB_ROUTINE_TICK_MS: '600000',
};
const procs = [];
const start = (dir, port) => {
  const p = spawn(process.execPath, ['server.js'], { cwd: path.join(APPS, dir), env: { ...env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let log = ''; p.stdout.on('data', (d) => { log += d; }); p.stderr.on('data', (d) => { log += d; });
  p.log = () => log;
  procs.push(p);
  return p;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitUp(url, p) {
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(url); if (r.status < 500) return; } catch {}
    if (p.exitCode != null) throw new Error(`server exited:\n${p.log()}`);
    await sleep(200);
  }
  throw new Error(`timeout waiting for ${url}\n${p.log()}`);
}
async function api(p, opts = {}) {
  const r = await fetch(HUB + p, { ...opts, headers: { 'x-hub': '1', ...(opts.json ? { 'content-type': 'application/json' } : {}), ...(opts.headers || {}) }, body: opts.json ? JSON.stringify(opts.json) : opts.body });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = t; }
  if (!r.ok) { const e = new Error(`${p}: ${r.status} ${j?.error || t}`); e.status = r.status; throw e; }
  return j;
}

let pass = 0, fail = 0;
async function step(name, fn) {
  try { await fn(); pass++; console.log(`  ✓ ${name}`); }
  catch (e) { fail++; console.log(`  ✗ ${name}\n      ${String(e.message).split('\n').slice(0, 6).join('\n      ')}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

console.log(`Smoke test on ${process.platform} (node ${process.version}), workspace ${ROOT}`);
const hub = start('research-hub', PORT), share = start('share-service', SPORT);
try {
  await waitUp(`${HUB}/api/status`, hub);
  await waitUp(`http://127.0.0.1:${SPORT}/robots.txt`, share);

  await step('Hub answers and finds the fake claude on PATH', async () => {
    const st = await api('/api/status');
    assert(st.agents?.claude?.available, `claude not available: ${JSON.stringify(st.agents?.claude)}`);
  });
  await step('Library lists the sample paper', async () => {
    const r = await api('/api/papers');
    const items = Array.isArray(r) ? r : r.papers || r.items || [];
    assert(items.length >= 1, `no papers: ${JSON.stringify(r).slice(0, 200)}`);
  });
  await step('Create and edit a note (UTF-8 name and text)', async () => {
    await api('/api/file', { method: 'PUT', json: { path: 'notes/ghi-chú thử.md', text: '# Xin chào\n\nTiếng Việt có dấu.\n', create: true } });
    const r = await api(`/api/file?path=${encodeURIComponent('notes/ghi-chú thử.md')}`);
    assert(String(r.text).includes('Tiếng Việt có dấu.'), 'text not saved');
  });
  await step('A case-only rename preserves the note and updates its directory entry', async () => {
    const from = 'ghi-chú thử.md', to = 'Ghi-chú thử.md';
    const result = await api('/api/fs/rename', { method: 'POST', json: { path: 'notes/' + from, name: to } });
    assert(result.path === 'notes/' + to, 'unexpected rename result');
    const names = fs.readdirSync(path.join(ROOT, 'notes')).map(n => n.normalize('NFC'));
    assert(names.includes(to) && !names.includes(from), 'directory entry kept the old spelling');
    assert(fs.readFileSync(path.join(ROOT, 'notes', to), 'utf8').includes('Tiếng Việt có dấu.'), 'note content changed');
  });
  await step('private/ and path tricks are refused', async () => {
    for (const p of ['private/secret.txt', 'papers/x\\..\\..\\private\\secret.txt', 'notes/..\\private\\secret.txt', 'notes/a:b.md', '../private/secret.txt']) {
      let body = '';
      try { body = JSON.stringify(await api(`/api/fs/raw?path=${encodeURIComponent(p)}`)); } catch (e) { assert(e.status >= 400, `${p}: ${e.message}`); continue; }
      assert(!body.includes('TOP-SECRET'), `${p} leaked private/`);
    }
  });
  let chat;
  await step('Chat: attach a file, run the agent, get its reply', async () => {
    chat = await api('/api/chats', { method: 'POST', json: { agent: 'claude', context: '' } });
    const fd = new FormData();
    fd.append('file', new Blob(['a,b\n1,2\n'], { type: 'text/csv' }), 'bảng số liệu (smoke-file).csv');
    const up = await api(`/api/chats/${chat.id}/files`, { method: 'POST', body: fd });
    const name = up.files[0].name;
    assert(/bảng số liệu \(smoke-file\)\.csv$/.test(name), `bad stored name ${name}`);
    const dl = await fetch(`${HUB}/api/chats/${chat.id}/files/${encodeURIComponent(name)}`);
    assert(dl.ok && (await dl.text()) === 'a,b\n1,2\n', 'download mismatch');
    await api(`/api/chats/${chat.id}/messages`, { method: 'POST', json: { text: 'hello', files: [name] } });
    let c;
    for (let i = 0; i < 100; i++) { c = await api(`/api/chats/${chat.id}`); if (!c.running && c.events.some((e) => e.t === 'text' || e.t === 'error')) break; await sleep(200); }
    const err = c.events.find((e) => e.t === 'error');
    assert(!err, `agent error: ${err?.text || JSON.stringify(err)}`);
    assert(c.events.some((e) => e.t === 'text' && /SMOKE_OK saw-file/.test(e.text)), `no reply: ${JSON.stringify(c.events.slice(-4)).slice(0, 400)}`);
  });
  await step('Snapshot records the file the agent changed', async () => {
    let ch;
    for (let i = 0; i < 30; i++) { ch = (await api(`/api/chats/${chat.id}`)).events.find((e) => e.t === 'changes'); if (ch) break; await sleep(200); }
    assert(ch && JSON.stringify(ch).includes('notes/smoke-agent.md'), `no changes event: ${JSON.stringify(ch)}`);
  });
  await step('Share service serves robots.txt', async () => {
    const r = await fetch(`http://127.0.0.1:${SPORT}/robots.txt`);
    assert(r.ok, `status ${r.status}`);
  });
  await step('An offline share service cannot issue a dead link', async () => {
    const before = await api('/api/shares');
    assert(before.reachable, 'share service should be online');
    const closed = once(share, 'close');
    share.kill();
    await closed;
    const offline = await api('/api/shares');
    assert(offline.reachable === false, 'missing offline status');
    const r = await fetch(HUB + '/api/shares/links', { method: 'POST', headers: { 'x-hub': '1', 'content-type': 'application/json' }, body: JSON.stringify({ artifact: 'sample.md' }) });
    assert(r.status === 503, 'link creation should report an unavailable service');
    assert((await api('/api/shares')).links.length === before.links.length, 'a dead link was persisted');
  });
  await step('mynas CLI lists papers', async () => {
    const out = execFileSync(process.execPath, [path.join(HUB_DIR, 'bin', 'mynas.mjs'), 'papers'], { env, encoding: 'utf8', timeout: 20000 });
    assert(out.trim().length > 0, 'empty output');
  });
  await step('mynas CLI checks the bundled radar plugin', async () => {
    const out = execFileSync(process.execPath, [path.join(HUB_DIR, 'bin', 'mynas.mjs'), 'plugin', 'check', 'radar'], { env, encoding: 'utf8', timeout: 20000 });
    assert(/PASS/.test(out), `plugin check failed: ${out}`);
  });
} catch (e) {
  fail++; console.log(`  ✗ setup\n      ${e.message}`);
} finally {
  for (const p of procs) { try { p.kill(); } catch {} }
  await sleep(300);
  try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {}
}
console.log(`\n${pass}/${pass + fail} smoke steps passed on ${process.platform}.`);
if (fail) { console.log('\nHub log (tail):\n' + hub.log().split('\n').slice(-30).join('\n')); process.exit(1); }
process.exit(0);
