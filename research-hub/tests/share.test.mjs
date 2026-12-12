// Cổng chia sẻ công khai: không đi qua symlink, không phục vụ file ẩn, links.json hỏng thì không bị ghi đè.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { shareStore } from '../../share-service/links.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'wb-share-'));
const link = (from, to) => { try { fs.symlinkSync(from, to); return true; } catch { return false; } }; // Windows: cần quyền

function workspace() {
  const root = tmp();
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

test('servable: file thường được, symlink ra ngoài / file ẩn / ".." thì không', async () => {
  const { root, store, site } = workspace();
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

test('links.json hỏng: báo lỗi, không ghi đè thành danh sách rỗng', async () => {
  const { root, store } = workspace();
  const file = path.join(root, '.share', 'links.json');
  await store.createLink({ artifact: 'site' });
  fs.writeFileSync(file, '{ half');
  await assert.rejects(store.load());
  await assert.rejects(store.createLink({ artifact: 'site' }));
  assert.equal(fs.readFileSync(file, 'utf8'), '{ half');
});

test('share service: qua HTTP thật', async (t) => {
  const { root, store, site } = workspace();
  const linked = link(path.join(root, 'private', 'secret.txt'), path.join(site, 'leak.txt'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  const p = spawn(process.execPath, ['server.js'], { cwd: path.resolve(import.meta.dirname, '../../share-service'), env: { ...process.env, HUB_ROOT: root, PORT: String(port), HOST: '127.0.0.1' }, stdio: 'ignore' });
  t.after(() => p.kill());
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) { try { await fetch(`${base}/robots.txt`); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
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
