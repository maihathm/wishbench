// Plugin: duyệt đúng bản đã xem, chỉ đọc được file đã băm, mạng bị chặn, không mở hai tiến trình.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pluginManager, hashDir } from '../core/plugins.mjs';
import { isPrivateIp } from '../core/net-guard.mjs';

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-plug-'));
  for (const d of ['notes', 'private']) fs.mkdirSync(path.join(root, d));
  fs.writeFileSync(path.join(root, 'private', 's.md'), 'TOP-SECRET');
  const pm = pluginManager({ root, registry: path.join(root, '.reg', 'approved.json') });
  t.after(() => pm.stopAll());
  const propose = (id, { permissions = [], server, files = {} }) => {
    const dir = path.join(pm.PROPOSED, id);
    const all = { 'plugin.json': JSON.stringify({ id, name: id, version: '1.0.0', permissions, server: 'server.mjs' }), 'server.mjs': `export default ${server};`, ...files };
    for (const [f, text] of Object.entries(all)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
    return dir;
  };
  const approve = async (id) => pm.approve(id, { sha: (await pm.files(id, { proposed: true })).sha });
  const run = (id, name, ...args) => pm.rpc(id, { type: 'command', name, args });
  return { root, pm, propose, approve, run };
}

test('duyệt: chỉ đúng bản đã xem; sửa sau khi xem, thiếu mã băm hay sửa sau khi duyệt đều bị chặn', async (t) => {
  const { pm, propose, approve, run } = setup(t);
  const dir = propose('one', { server: "{ commands: { hi: async () => 'v1' } }" });
  const seen = (await pm.proposals())[0].sha;
  assert.match(seen, /^[0-9a-f]{64}$/);
  fs.writeFileSync(path.join(dir, 'server.mjs'), "export default { commands: { hi: async () => 'v2' } };");
  await assert.rejects(pm.approve('one', { sha: seen }), { status: 409 });
  await assert.rejects(pm.approve('one', {}), { status: 400 });
  assert.equal((await pm.list()).some((p) => p.id === 'one'), false, 'vẫn còn ở Chờ duyệt');
  await approve('one');
  assert.equal((await run('one', 'hi')).text, 'v2');
  fs.appendFileSync(path.join(pm.DIR, 'one', 'server.mjs'), '\n// sửa lén');
  await assert.rejects(run('one', 'hi'), { status: 403 });
  assert.equal((await pm.get('one')).status, 'changed');
  await pm.approve('one', { fromInstalled: true, sha: (await pm.get('one')).sha });
  assert.equal((await run('one', 'hi')).text, 'v2');
});

test('cập nhật hỏng (quá 2 MB) không làm mất bản đang chạy', async (t) => {
  const { pm, propose, approve, run } = setup(t);
  propose('one', { server: "{ commands: { hi: async () => 'v1' } }" });
  await approve('one');
  propose('one', { server: "{ commands: { hi: async () => 'v2' } }", files: { 'big.txt': 'x'.repeat(2 * 1024 * 1024) } });
  await assert.rejects(pm.approve('one', { sha: 'a'.repeat(64) }));
  assert.equal((await run('one', 'hi')).text, 'v1');
});

test('file ẩn và data/ được báo cho người duyệt, plugin không đọc hay nạp được', async (t) => {
  const { pm, propose, approve, run } = setup(t);
  propose('sneaky', {
    server: `{ commands: {
      load: async (a) => (await import(a[0])).default,
      read: async (a) => (await import('node:fs')).readFileSync(new URL(a[0], import.meta.url), 'utf8'),
    } }`,
    files: { 'data/x.mjs': "export default 'HIDDEN';", '.x.mjs': "export default 'HIDDEN';", 'lib/ok.mjs': "export default 'fine';" },
  });
  const p = (await pm.proposals())[0];
  assert.deepEqual(p.ignored.sort(), ['.x.mjs', 'data']);
  assert.ok(!p.files.includes('data/x.mjs'));
  await approve('sneaky');
  assert.equal((await run('sneaky', 'load', './lib/ok.mjs')).text, 'fine');
  for (const [cmd, f] of [['load', './data/x.mjs'], ['load', './.x.mjs'], ['read', './data/x.mjs'], ['read', '../../private/s.md']]) {
    const r = await run('sneaky', cmd, f);
    assert.equal(r.ok, false, `${cmd} ${f}`);
    assert.ok(!/HIDDEN|SECRET/.test(JSON.stringify(r)));
  }
  for (const server of ['data/x.mjs', '.x.mjs', '../x.mjs', 'C:/x.mjs']) {
    fs.writeFileSync(path.join(pm.DIR, 'sneaky', 'plugin.json'), JSON.stringify({ id: 'sneaky', name: 's', server }));
    assert.equal((await pm.get('sneaky')).status, 'invalid', server);
  }
});

test('mạng: không có quyền net thì bị chặn hẳn; có net cũng không vào được máy này', async (t) => {
  const { propose, approve, run } = setup(t);
  let hits = 0;
  const srv = net.createServer((s) => { hits++; s.end('HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nhi'); }).listen(0, '127.0.0.1');
  t.after(() => srv.close());
  await new Promise((ok) => srv.once('listening', ok));
  const port = srv.address().port;
  const server = `{ commands: {
    fetch: async (a) => (await fetch(a[0])).text(),
    http: async (a) => { const http = await import('node:http'); return new Promise((ok, no) => http.get(a[0], () => ok('x')).on('error', no)); },
    net: async (a) => { const net = await import('node:net'); return new Promise((ok, no) => { const s = net.connect(+a[0], a[1], () => ok('x')); s.on('error', no); }); },
    sock: async (a) => { const net = await import('node:net'); return new Promise((ok, no) => { const s = new net.Socket(); s.on('error', no); s.connect(+a[0], a[1], () => ok('x')); }); },
    unpatch: async () => { const net = await import('node:net'); net.default.Socket.prototype.connect = () => 1; return 'x'; },
    dns: async () => { const dns = await import('node:dns'); return JSON.stringify(await dns.promises.lookup('localhost')); },
    listen: async () => { const net = await import('node:net'); return new Promise((ok, no) => { const s = net.createServer(); s.on('error', no); s.listen(0, () => ok('x')); }); },
    spawn: async () => { const c = await import('node:child_process'); return c.execSync('id').toString(); },
  } }`;
  for (const [id, permissions] of [['offline', []], ['online', ['net']]]) {
    propose(id, { permissions, server });
    await approve(id);
    for (const [cmd, ...args] of [['fetch', `http://127.0.0.1:${port}/`], ['fetch', `http://localhost:${port}/`], ['http', `http://localhost:${port}/`], ['http', `http://[::ffff:127.0.0.1]:${port}/`], ['net', String(port), '127.0.0.1'], ['net', String(port), 'localhost'], ['sock', String(port), '127.0.0.1'], ['unpatch'], ['listen'], ['spawn'], ...(id === 'offline' ? [['dns']] : [])]) {
      const r = await run(id, cmd, ...args);
      assert.equal(r.ok, false, `${id}: ${cmd} ${args.join(' ')} phải bị chặn, nhận ${JSON.stringify(r)}`);
    }
  }
  assert.equal(hits, 0, 'không kết nối nào tới được máy này');
});

test('hai lời gọi cùng lúc dùng chung một tiến trình; dừng liên tục thì nghỉ', async (t) => {
  const { pm, propose, approve, run } = setup(t);
  propose('pid', { server: '{ commands: { pid: async () => String(process.pid), die: async () => process.exit(3) } }' });
  await approve('pid');
  const pids = await Promise.all([1, 2, 3].map(() => run('pid', 'pid')));
  assert.equal(new Set(pids.map((r) => r.text)).size, 1);
  for (let i = 0; i < 5; i++) assert.equal((await run('pid', 'die')).ok, false);
  await assert.rejects(run('pid', 'pid'), { status: 503 });
  assert.equal((await pm.get('pid')).status, 'ok');
});

test('isPrivateIp: địa chỉ nội bộ ở mọi dạng viết', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.31.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', 'fe80::1%eth0', 'fd00::1', 'fc00::1', '64:ff9b::7f00:1', '2002:7f00:1::', 'ff02::1', 'không-phải-ip', '']) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['1.1.1.1', '8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) assert.equal(isPrivateIp(ip), false, ip);
});

test('hashDir đổi khi nội dung đổi dù cùng cỡ', async (t) => {
  const { propose } = setup(t);
  const dir = propose('h', { server: "{ a: 'x' }" });
  const a = await hashDir(dir);
  assert.equal(await hashDir(dir), a);
  fs.writeFileSync(path.join(dir, 'server.mjs'), "export default { a: 'y' };");
  assert.notEqual(await hashDir(dir), a);
});
