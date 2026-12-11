// Exercise the auth routes against a temporary password-mode Hub.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { userStore } from '../core/auth.mjs';
import { codeAt } from '../core/totp.mjs';

test('security and account settings', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hub-auth-routes-'));
  const root = path.join(dir, 'workspace'), config = path.join(dir, 'config');
  await fs.mkdir(root);
  const name = 'reviewer', password = 'test-password-42';
  const users = userStore(path.join(config, 'users.json'));
  await users.add({ name, password, role: 'owner' });
  const secrets = path.join(config, 'secrets.json');
  await fs.writeFile(secrets, '{"providers":[]}', { mode: 0o600 });
  const listener = net.createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const child = spawn(process.execPath, ['server.js'], { cwd: path.resolve(import.meta.dirname, '..'), stdio: 'ignore',
    env: { ...process.env, HOME: dir, USERPROFILE: dir, HUB_AUTH: 'password', HOST: '127.0.0.1', PORT: String(port),
      HUB_ROOT: root, HUB_USERS: users.file, HUB_SESSIONS: path.join(config, 'sessions.json'), HUB_SECRETS: secrets,
      HUB_MODE: 'dev', HUB_PLUGIN_MARKETS: 'off', SHADOW_GIT: path.join(dir, 'shadow.git') } });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) { const exited = once(child, 'exit'); child.kill(); await exited; }
    await fs.rm(dir, { recursive: true, force: true });
  });
  const request = (url, cookie, body, headers = {}) => fetch('http://127.0.0.1:' + port + '/api/' + url, {
    method: body ? 'POST' : 'GET', headers: { ...headers, cookie, 'x-hub': '1', 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  for (let i = 0; i < 100; i++) {
    try { await request('auth/me', ''); break; } catch { if (child.exitCode !== null) throw Error('Hub exited'); await delay(50); }
  }
  const login = async code => {
    const response = await request('auth/login', '', { name, password, code });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  };
  const current = await login();
  const checks = async () => (await (await request('security', current)).json()).checks;

  await t.test('DEV mode appears in the live check-up', async () => {
    assert.deepEqual((await checks()).find(c => c.id === 'dev'), { id: 'dev', level: 'warn' });
  });
  await t.test('check-up includes the API key file', { skip: process.platform === 'win32' }, async () => {
    await fs.chmod(secrets, 0o644);
    try { assert.equal((await checks()).find(c => c.id === 'files-loose')?.n, 1); }
    finally { await fs.chmod(secrets, 0o600); }
  });
  await t.test('failed sign-in audit keeps unrecognized form input out of the log', async () => {
    const typed = 'private-form-value';
    assert.equal((await request('auth/login', '', { name: typed, password }, { 'x-forwarded-for': typed })).status, 401);
    const log = (await (await request('security', current)).json()).log;
    assert.equal(log.find(e => e.event === 'login-failed').who, '');
    assert.ok(!JSON.stringify(log).includes(typed));
  });
  await t.test('live chat subscriptions stop delivering after sign-out', async () => {
    const cookie = await login();
    const chat = await (await request('chats', current, { title: 'Session test', agent: 'claude' })).json();
    const stream = await request('chats/' + chat.id + '/stream', cookie);
    assert.equal(stream.status, 200);
    const reader = stream.body.getReader();
    try {
      assert.match(new TextDecoder().decode((await reader.read()).value), /event: sync/);
      assert.equal((await request('auth/logout', cookie, {})).status, 200);
      assert.equal((await request('chats/' + chat.id + '/queue/resume', current, {})).status, 200);
      assert.equal((await reader.read()).done, true);
    } finally { await reader.cancel(); }
  });
  await t.test('enrollment belongs to the initiating device and changing the factor signs out other devices', async () => {
    const other = await login();
    const start = async cookie => (await (await request('auth/totp/start', cookie, { password })).json()).secret;
    const secret = await start(current);
    await start(other);
    const code = codeAt(secret, Math.floor(Date.now() / 30000));
    const enabled = await request('auth/totp/enable', current, { code });
    assert.equal(enabled.status, 200);
    const { recovery } = await enabled.json();
    assert.equal((await request('auth/sessions', other)).status, 401);
    assert.equal((await request('auth/totp/start', current, { password })).status, 409);
    const recovered = await login(recovery[0]);
    assert.equal((await request('auth/totp/disable', current, { password, code: recovery[1] })).status, 200);
    assert.equal((await request('auth/sessions', recovered)).status, 401);
    assert.equal((await request('auth/sessions', current)).status, 200);
  });
});
