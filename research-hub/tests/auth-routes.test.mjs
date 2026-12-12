// Exercise the auth routes against a temporary password-mode Hub.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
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
  const citationFixture = path.join(dir, 'crossref-fixture.mjs');
  await fs.writeFile(citationFixture, `
    const localFetch = globalThis.fetch;
    globalThis.fetch = (url, options) => String(url) === 'https://api.crossref.org/works/10.1234%2Ffixture'
      ? Promise.resolve(Response.json({ message: { title: ['Crossref fixture'], abstract: '<jats:p>A &amp; B</jats:p>' } }))
      : String(url) === 'https://export.arxiv.org/api/query?id_list=2501.09999'
        ? Promise.resolve(new Response('<feed xmlns="http://www.w3.org/2005/Atom"></feed>'))
        : localFetch(url, options);
  `);
  // Recovery will append to this legacy chat after a torn record and publish a notice.
  const legacy = 'ownerless-chat', ts = new Date().toISOString();
  await fs.mkdir(path.join(root, 'chats'));
  await fs.writeFile(path.join(root, 'chats', legacy + '.json'), JSON.stringify({ id: legacy, title: legacy, updated: ts, agent: 'claude' }));
  await fs.writeFile(path.join(root, 'chats', legacy + '.jsonl'), JSON.stringify({ t: 'user', ts, text: 'legacy' }) + '\n{"t":');
  await fs.writeFile(path.join(dir, 'shadow.git.runs.json'), JSON.stringify({ runs: { [legacy]: { id: 'interrupted-run', started: ts } } }));
  const child = spawn(process.execPath, ['--import', pathToFileURL(citationFixture).href, 'server.js'], { cwd: path.resolve(import.meta.dirname, '..'), stdio: 'ignore',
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

  await t.test('paper notes and the activity feed accept CRLF workspace files', async () => {
    const paper = path.join(root, 'papers', 'reading');
    await fs.mkdir(paper, { recursive: true });
    await fs.writeFile(path.join(paper, 'meta.yaml'), 'title: Reading\r\n');
    await fs.writeFile(path.join(paper, 'notes.md'), '## 2026-12-09 · p1\r\nFirst\r\n## 2026-12-10 · p2\r\nNext\r\n');
    const { notes } = await (await request('papers/reading', current)).json();
    assert.deepEqual(notes.map(n => [n.page, n.text]), [['p1', 'First'], ['p2', 'Next']]);
    await fs.appendFile(path.join(root, 'activity.log'), '2026-12-09T08:00:00Z | unit | CRLF fixture\r\n');
    const rows = await (await request('activity?q=CRLF', current)).json();
    assert.equal(rows[0].msg, 'CRLF fixture');
  });
  await t.test('search, backlinks and chat discovery use the signed-in account', async () => {
    const target = 'paired-note';
    const members = [];
    for (const who of ['alice', 'bob']) {
      await users.add({ name: who, password, role: 'member' });
      const cookie = (await request('auth/login', '', { name: who, password })).headers.get('set-cookie').split(';')[0];
      const chat = await (await request('chats', cookie, { title: 'fixture chat' })).json();
      await fs.writeFile(path.join(root, 'chats', chat.id + '.jsonl'), JSON.stringify({ t: 'text', text: 'see [[' + target + ']]' }));
      members.push({ cookie, id: chat.id });
    }
    for (const folder of ['private', '.share', '.trash', '.tmp', 'config']) {
      await fs.mkdir(path.join(root, folder), { recursive: true });
      await fs.writeFile(path.join(root, folder, target + '.md'), '[[' + target + ']]');
    }
    for (const { cookie, id } of members) {
      const other = members.find(m => m.id !== id).id;
      const get = async url => (await request(url, cookie)).json();
      assert.deepEqual((await get('search?q=' + target)).hits.map(h => h.path), ['chats/' + id + '.jsonl']);
      assert.deepEqual((await get('wiki/backlinks?target=' + target)).links.map(h => h.path), ['chats/' + id + '.jsonl']);
      assert.deepEqual((await get('chats')).map(chat => chat.id), [id]);
      assert.deepEqual((await get('search?q=' + other)).hits, []);
      assert.equal((await request('chats/' + other, cookie)).status, 404);
      assert.equal((await request('chats/' + id, cookie)).status, 200);
    }
  });
  await t.test('recovered legacy run costs and notices follow chat visibility', async () => {
    const member = (await request('auth/login', '', { name: 'alice', password })).headers.get('set-cookie').split(';')[0];
    const history = await (await request('chats/' + legacy, current)).json();
    assert.deepEqual(history.events.map(e => [e.t, e.n]), [['user', 0], ['error', 1], ['state', 2]]);
    for (const [url, field] of [['run-costs', null], ['status', 'notices']]) {
      const rows = async cookie => { const data = await (await request(url, cookie)).json(); return field ? data[field] : data; };
      assert.ok((await rows(current)).some(row => row.chat === legacy && row.outcome === 'interrupted'));
      assert.ok(!(await rows(member)).some(row => row.chat === legacy), 'legacy chat exposed in ' + url);
    }
  });
  await t.test('wiki endpoints reject invalid target names', async () => {
    for (const target of ['a..b', 'nested/note', 'topic#section', 'a"b', "a'b", '<b>text</b>']) {
      for (const route of ['resolve', 'backlinks']) {
        assert.equal((await request('wiki/' + route + '?target=' + encodeURIComponent(target), current)).status, 400);
      }
    }
  });
  await t.test('an arXiv search with no entries cannot preview a paper', async () => {
    const response = await request('citations/preview', current, { source: '2501.09999' });
    assert.equal(response.status, 404);
    assert.equal((await response.json()).error, 'Không tìm thấy paper');
  });
  await t.test('DOI preview and saved metadata contain plain abstract text', async () => {
    const preview = await (await request('citations/preview', current, { source: '10.1234/fixture' })).json();
    assert.equal(preview.items[0].abstract, 'A & B');
    const created = await (await request('citations/create', current, { items: preview.items })).json();
    const meta = await fs.readFile(path.join(root, 'papers', created.created[0].slug, 'meta.yaml'), 'utf8');
    assert.ok(meta.includes('A & B') && !meta.includes('jats:'));
  });
  await t.test('citation and manual creation save the paper while dropping non-web URLs', async () => {
    for (const route of ['citations/create', 'papers']) {
      const paper = { title: 'Source filter ' + route, url: 'file:///example.pdf' };
      const response = await request(route, current, route === 'papers' ? paper : { items: [paper] });
      assert.equal(response.status, 201);
      const result = await response.json();
      const saved = route === 'papers' ? result : result.created[0];
      assert.equal(saved.title, paper.title);
      assert.equal(saved.url, '');
      const meta = await fs.readFile(path.join(root, 'papers', saved.slug, 'meta.yaml'), 'utf8');
      assert.ok(!meta.includes(paper.url));
    }
  });
  await t.test('creating a previewed BibTeX paper uses its first family name for the slug', async () => {
    for (const [author, family] of [['Nguyễn, Văn An', 'nguyen'], ['de la Cruz, Jr., Juan', 'de-la-cruz']]) {
      const source = `@article{x,title={Study by ${family}},author={${author}},year={2025}}`;
      const { items } = await (await request('citations/preview', current, { source })).json();
      const result = await (await request('citations/create', current, { items })).json();
      assert.equal(result.created[0].slug, `2025-${family}-study-by-${family}`);
    }
  });
  await t.test('concurrent non-Latin citations reserve valid, distinct paper directories', async () => {
    const titles = ['光の研究', '星の研究', '水の研究', '海の研究'];
    const result = await Promise.all(titles.map(async title => {
      const response = await request('citations/create', current, { items: [{ title, authors: ['李明'], year: 2024 }] });
      assert.equal(response.status, 201);
      return (await response.json()).created[0].slug;
    }));
    assert.equal(new Set(result).size, titles.length);
    for (const [i, slug] of result.entries()) {
      assert.match(slug, /^[a-z0-9][a-z0-9-]{0,80}$/);
      assert.equal((await (await request('papers/' + slug, current)).json()).title, titles[i]);
    }
  });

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
