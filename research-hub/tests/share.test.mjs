// Cổng chia sẻ công khai: không đi qua symlink, không phục vụ file ẩn, links.json hỏng thì không bị ghi đè.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tempDir } from './fixtures/temp-dir.mjs';
import path from 'node:path';
import { listeningUrl } from './fixtures/listening-url.mjs';
import { spawn } from 'node:child_process';
import { lineDiff } from '../../share-service/diff.js';
import { shareStore } from '../../share-service/links.js';

const link = (from, to) => { try { fs.symlinkSync(from, to); return true; } catch { return false; } }; // Windows: cần quyền

function workspace(t) {
  const root = tempDir(t, 'wb-share-');
  fs.mkdirSync(path.join(root, 'private'));
  fs.writeFileSync(path.join(root, 'private', 'secret.txt'), 'TOP-SECRET');
  const store = shareStore(root);
  const site = path.join(store.SHARES, 'site');
  fs.mkdirSync(path.join(site, '.git'), { recursive: true });
  fs.writeFileSync(path.join(site, 'index.html'), '<h1>ok</h1>');
  fs.writeFileSync(path.join(site, 'a.txt'), 'public');
  fs.writeFileSync(path.join(site, '.git', 'config.txt'), 'hidden');
  fs.writeFileSync(path.join(site, '.env.txt'), 'hidden');
  return { root, store, site };
}

test('servable: file thường được, symlink ra ngoài / file ẩn / ".." thì không', async t => {
  const { root, store, site } = workspace(t);
  assert.ok(await store.servable('site'));
  assert.ok(await store.servable('site', 'a.txt'));
  for (const bad of ['../../private/secret.txt', '.git/config.txt', '.env.txt', 'none.txt']) assert.equal(await store.servable('site', bad), null, bad);
  for (const bad of ['', '.', '..', '../private', '.versions']) assert.equal(await store.servable(bad), null, bad);
  if (link(path.join(root, 'private', 'secret.txt'), path.join(site, 'leak.txt'))) {
    assert.equal(await store.servable('site', 'leak.txt'), null);
    link(path.join(root, 'private'), path.join(store.SHARES, 'dir'));
    assert.equal(await store.servable('dir', 'secret.txt'), null);
    link(path.join(site, 'a.txt'), path.join(site, 'same.txt'));
    assert.ok(await store.servable('site', 'same.txt'), 'symlink trong cùng artifact vẫn được');
  }
});

test('links.json hỏng: báo lỗi, không ghi đè thành danh sách rỗng', async t => {
  const { root, store } = workspace(t);
  const file = path.join(root, '.share', 'links.json');
  await store.createLink({ artifact: 'site' });
  fs.writeFileSync(file, '{ half');
  await assert.rejects(store.load());
  await assert.rejects(store.createLink({ artifact: 'site' }));
  assert.equal(fs.readFileSync(file, 'utf8'), '{ half');
});

test('share service: qua HTTP thật', async (t) => {
  const { root, store, site } = workspace(t);
  const linked = link(path.join(root, 'private', 'secret.txt'), path.join(site, 'leak.txt'));
  const p = spawn(process.execPath, ['server.js'], { cwd: path.resolve(import.meta.dirname, '../../share-service'), env: { ...process.env, HUB_ROOT: root, PORT: '0', HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => p.kill());
  const base = await listeningUrl(p);
  await t.test('visitor password prompt and expiry follow Accept-Language with English fallback', async () => {
    const shared = await store.createLink({ artifact: 'site', password: 'fixture-password', expiresDays: 1 });
    const url = base + '/s/' + shared.token;
    const auth = await fetch(url + '/auth', { method: 'POST', body: new URLSearchParams({ pw: 'fixture-password' }), redirect: 'manual' });
    const cookie = auth.headers.get('set-cookie').split(';')[0];
    for (const [header, lang, prompt, expires] of [
      [null, 'en', 'Password required', 'Expires'],
      ['fr-CA', 'en', 'Password required', 'Expires'],
      ['en;q=0.2, vi-VN;q=0.9', 'vi', 'Cần mật khẩu', 'Hết hạn'],
      ['fr, es-MX;q=0.8', 'es', 'Se requiere contraseña', 'Caduca'],
      ['zh-CN', 'zh-CN', '需要密码', '到期日期'],
      ['ja-JP', 'ja', 'パスワードが必要です', '有効期限'],
      ['ko-KR', 'ko', '비밀번호가 필요합니다', '만료일'],
      ['vi;q=0, de;q=0.9', 'en', 'Password required', 'Expires'],
    ]) {
      const headers = header ? { 'Accept-Language': header } : {};
      const response = await fetch(url + '?wrong=1', { headers });
      assert.equal(response.headers.get('content-language'), lang);
      const gate = await response.text();
      if (lang === 'en') assert.ok(gate.includes('Incorrect password.') && gate.includes('Open share'));
      assert.ok(gate.includes('<html lang="' + lang + '">'), String(header));
      assert.ok(gate.includes('<title>' + prompt + '</title>'));
      const view = await (await fetch(url, { headers: { ...headers, cookie } })).text();
      assert.ok(view.includes('<html lang="' + lang + '">') && view.includes(expires));
      assert.ok(view.includes('<iframe'));
    }
  });
  await t.test('only one of two visitors receives the last view', async () => {
    const shared = await store.createLink({ artifact: 'site', maxViews: 1 });
    const open = async () => {
      const response = await fetch(base + '/s/' + shared.token);
      await response.text();
      return response.status;
    };
    assert.deepEqual((await Promise.all([open(), open()])).sort(), [200, 410]);
  });
  const l = await store.createLink({ artifact: 'site' });
  const raw = `${base}/s/${l.token}/r/${store.rawKey(l.token)}`;
  const get = async (u) => { const r = await fetch(u); return [r.status, await r.text()]; };
  assert.deepEqual(await get(`${raw}/a.txt`), [200, 'public']);
  assert.equal((await get(`${raw}/`))[0], 200);
  for (const u of ['.git/config.txt', '.env.txt', '%2e%2e%2f%2e%2e%2fprivate/secret.txt', ...(linked ? ['leak.txt'] : [])]) {
    const [status, body] = await get(`${raw}/${u}`);
    assert.equal(status, 404, u);
    assert.ok(!/SECRET|hidden/.test(body), u);
  }
  assert.equal((await get(`${raw}/%E0%A4%A`))[0], 400);
});

test('visitor admission preserves Hub metadata, legacy counts and the last permitted view', async t => {
  const { root, store } = workspace(t);
  const shared = await store.createLink({ artifact: 'site', maxViews: 4 });
  const file = path.join(root, '.share', 'links.json');
  const metadata = JSON.stringify([{ ...shared, views: 3 }]);
  fs.writeFileSync(file, metadata);
  const visitor = shareStore(root);
  assert.deepEqual(await Promise.all([visitor.countView(shared.token), visitor.countView(shared.token)]), ['active', 'used-up']);
  assert.equal(fs.readFileSync(file, 'utf8'), metadata);
  assert.equal((await store.load())[0].views, 4);
  await store.revokeLink(shared.token);
  assert.equal(await visitor.countView(shared.token), 'revoked');
  assert.equal((await visitor.load())[0].views, 4);
});

test('a locked counter replacement rechecks the last view after another visitor commits', async t => {
  const { root, store } = workspace(t);
  const { token } = await store.createLink({ artifact: 'site', maxViews: 2 });
  assert.equal(await store.countView(token), 'active');
  const views = path.join(root, '.share', 'views.json');
  t.mock.method(fs, 'renameSync', (src, dest) => {
    assert.equal(dest, views);
    throw Object.assign(new Error('destination in use'), { code: 'EBUSY', syscall: 'rename', path: src, dest });
  }, { times: 1 });
  const retrying = store.countView(token);
  assert.equal(await store.countView(token), 'active');
  assert.equal(await retrying, 'used-up');
  assert.equal((await store.load())[0].views, 2);
  assert.ok(!fs.readdirSync(path.dirname(views)).some(name => name.endsWith('.tmp')));
});

test('large replacements and unchanged suffixes fit the diff output', () => {
  const lines = Array(140000).fill('line').join('\n');
  const diff = lineDiff(lines, Array(32).fill('replacement').join('\n'));
  assert.equal(diff.length, 140032);
  assert.deepEqual(diff.at(-1), ['+', 'replacement']);
  const suffix = lineDiff('old\n' + lines, 'new\n' + lines);
  assert.equal(suffix.length, 140002);
  assert.deepEqual(suffix.at(-1), [' ', 'line']);
});

test('signed view and session keys expire at the exact second', t => {
  const { root, store } = workspace(t);
  let now = 90000;
  t.mock.method(Date, 'now', () => now);
  const key = store.rawKey('example', 1), cookie = store.authCookie('example');
  assert.ok(store.checkRawKey('example', key));
  assert.ok(store.checkAuthCookie('example', cookie));
  now += 1000;
  assert.equal(store.checkRawKey('example', key), false);
  now += 43199000;
  assert.equal(store.checkAuthCookie('example', cookie), false);
  assert.equal(store.linkState({ expires: new Date(now).toISOString() }), 'expired');
});

test('overlapping visitor checks keep each failure, release successful slots and expire on time', async t => {
  const { sharePasswordChecks } = await import('../../share-service/rate-limit.js');
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const checks = sharePasswordChecks();
  for (let group = 0; group < 5; group++) {
    const work = Array.from({ length: 8 }, () => checks.reserve('visitor' + group, 'link'));
    assert.ok(checks.reserve('other', 'other-link').busy);
    work.forEach(check => check.finish(false));
    assert.ok(checks.reserve('visitor' + group, 'link').limited);
  }
  assert.ok(checks.reserve('new', 'link').limited);
  now += 3600000;
  checks.prune();
  for (let i = 0; i < 50; i++) checks.reserve('visitor0', 'link').finish(true);
});

test('a second service starting during first setup keeps the first signing key', t => {
  const root = tempDir(t, 'wb-share-key-');
  const link = fs.linkSync;
  t.mock.method(fs, 'linkSync', (source, dest) => {
    fs.writeFileSync(dest, 'existing-first-writer', { mode: 0o600 });
    return link(source, dest);
  });
  const first = shareStore(root), second = shareStore(root);
  assert.ok(second.checkRawKey('sample', first.rawKey('sample')));
  assert.equal(fs.readFileSync(path.join(root, '.share/secret'), 'utf8'), 'existing-first-writer');
  assert.deepEqual(fs.readdirSync(path.join(root, '.share')), ['secret']);
});
