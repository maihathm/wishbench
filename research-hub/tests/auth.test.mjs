// Xác thực hai bước, phiên đăng nhập, kiểm tra cấu hình bảo mật.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tempDir } from './fixtures/temp-dir.mjs';
import path from 'node:path';
import { base32, unbase32, codeAt, matchStep, newRecoveryCodes, recoveryHash, newSecret } from '../core/totp.mjs';
import { userStore, sessionStore, checkPassword, failLimiter } from '../core/auth.mjs';
import { securityChecks, auditStore, auditMiddleware } from '../core/security.mjs';
import { qrMatrix, qrSvg } from '../public/qr.js';


test('TOTP đúng theo RFC 6238 (SHA-1)', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  assert.equal(unbase32(secret).toString(), '12345678901234567890');
  for (const [t, code] of [[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']]) assert.equal(codeAt(secret, Math.floor(t / 30)), code);
});
test('mã lệch quá 30 giây, sai dạng hoặc đã dùng thì bị từ chối', () => {
  const s = newSecret(), now = 1.7e12, cur = Math.floor(now / 30000);
  for (const d of [-1, 0, 1]) assert.equal(matchStep(s, codeAt(s, cur + d), { now }), cur + d);
  for (const d of [-3, 3]) assert.equal(matchStep(s, codeAt(s, cur + d), { now }), null);
  assert.equal(matchStep(s, codeAt(s, cur), { now, after: cur }), null);
  for (const bad of ['', '12345', 'abcdef', null, undefined, '1234567']) assert.equal(matchStep(s, bad, { now }), null);
});
test('matching digits in adjacent TOTP steps are accepted just once', t => {
  // Force the same six digits in each step without depending on a wall-clock collision.
  t.mock.method(crypto, 'createHmac', () => ({ update() { return this; }, digest() { return Buffer.alloc(20); } }));
  const now = 90000, secret = newSecret();
  const accepted = matchStep(secret, '000000', { now });
  assert.notEqual(accepted, null);
  assert.equal(matchStep(secret, '000000', { now, after: accepted }), null);
});
test('mã dự phòng: dùng một lần, không lưu dạng thô, gõ kiểu nào cũng được', async t => {
  const users = userStore(path.join(tempDir(t, 'wb-auth-'), 'users.json'));
  await users.add({ name: 'an', password: 'mat-khau-dai-1' });
  const codes = newRecoveryCodes();
  assert.equal(new Set(codes).size, 8);
  await users.setTotp('an', { secret: newSecret(), recovery: codes.map(recoveryHash) });
  assert.ok(!fs.readFileSync(users.file, 'utf8').includes(codes[0]));
  assert.equal(await users.checkTotp('an', codes[0].toLowerCase().replace('-', ' ')), 'recovery');
  assert.equal(await users.checkTotp('an', codes[0]), null);
  assert.deepEqual((await Promise.all([users.checkTotp('an', codes[1]), users.checkTotp('an', codes[1])])).sort(), ['recovery', null].sort());
  assert.equal((await users.get('an')).totp, true);
  await users.setTotp('an', null);
  assert.equal((await users.get('an')).totp, false);
});
test('phiên: chỉ thấy và đăng xuất được phiên của mình', async t => {
  const s = sessionStore(path.join(tempDir(t, 'wb-auth-'), 's.json'));
  const a = await s.create('an', { ua: 'UA1', ip: '1.1.1.1' }), b = await s.create('an'), c = await s.create('binh');
  const list = await s.list('an', a);
  assert.equal(list.length, 2);
  assert.equal(list.find((x) => x.current).ua, 'UA1');
  assert.equal(await s.destroyId('binh', list[0].id), false);
  assert.equal(await s.destroyId('an', list.find((x) => !x.current).id), true);
  assert.equal(await s.lookup(b), null);
  assert.ok(await s.lookup(a) && await s.lookup(c));
  assert.equal(await s.knows('an', '1.1.1.1'), true);
  assert.equal(await s.knows('binh', '1.1.1.1'), false);
});
test('mật khẩu quá dễ đoán bị từ chối', () => {
  for (const pw of ['12345678', 'Password1', 'aaaaaaaa', 'abababab', 'abcabcabc']) assert.throws(() => checkPassword(pw), { status: 400 }, pw);
  for (const pw of ['mat-khau-chu-1', 'correct horse', 'bob-mat-khau-1']) assert.equal(checkPassword(pw), pw);
});
test('kiểm tra bảo mật nêu đúng mức', () => {
  const base = { authMode: 'password', loopback: true, https: true, totp: true, devMode: false, links: [], plugins: [] };
  const by = (o) => Object.fromEntries(securityChecks({ ...base, ...o }).map((c) => [c.id, c.level]));
  assert.ok(!['totp-off', 'http', 'links-open', 'plugins-risky', 'dev', 'auth-none'].some((id) => id in by({})));
  assert.equal(by({ authMode: 'none', loopback: false })['auth-none'], 'bad');
  assert.equal(by({ totp: false })['totp-off'], 'warn');
  assert.equal(by({ links: [{ state: 'active' }, { state: 'revoked' }, { state: 'active', expires: 'x' }] })['links-open'], 'warn');
  assert.equal(by({ plugins: [{ status: 'ok', permissions: ['net', 'read:notes'] }] })['plugins-risky'], 'warn');
  assert.equal(by({ plugins: [{ status: 'disabled', permissions: ['net', 'read:notes'] }] }).plugins, 'ok');
  const plugin = { status: 'ok', permissions: ['net', 'write:notes'] };
  const plugins = [plugin, { ...plugin, hosts: ['example.invalid'] }, { ...plugin, hosts: [] },
    { ...plugin, builtin: true }, { ...plugin, status: 'changed' }, { ...plugin, permissions: ['agent'] }];
  assert.deepEqual(securityChecks({ ...base, plugins }).find(c => c.id === 'plugins-risky'), { id: 'plugins-risky', level: 'warn', n: 2 });
});
test('sign-in limits account for checks that have not finished yet', () => {
  const limiter = failLimiter({ max: 2 });
  const first = limiter.reserve('device'), second = limiter.reserve('device');
  assert.equal(limiter.reserve('device'), null);
  limiter.fail('device'); first();
  assert.equal(limiter.reserve('device'), null);
  second();
  const next = limiter.reserve('device');
  assert.equal(typeof next, 'function');
  limiter.fail('device'); next();
  assert.equal(limiter.reserve('device'), null);
});
test('nhật ký chỉ ghi việc thành công, không ghi nội dung yêu cầu', async t => {
  const audit = auditStore(path.join(tempDir(t, 'wb-auth-'), 'x', 'security.jsonl'));
  const run = async (method, p, body, statusCode) => { let fin; auditMiddleware(audit, () => '9.9.9.9')({ method, path: p, body, user: { name: 'chu' } }, { statusCode, on: (_, f) => { fin = f; } }, () => {}); fin?.(); };
  await run('POST', '/api/users', { name: 'an', password: 'BI-MAT' }, 201);
  await run('POST', '/api/users', { name: 'binh' }, 403);
  await run('PUT', '/API/providers/x/', { key: 'sk-BI-MAT' }, 200);
  await run('GET', '/api/users', {}, 200);
  const log = await audit.list();
  assert.deepEqual(log.map((l) => [l.event, l.detail, l.who, l.ip]), [['provider-change', 'x', 'chu', '9.9.9.9'], ['user-add', 'an', 'chu', '9.9.9.9']]);
  assert.ok(!fs.readFileSync(audit.file, 'utf8').includes('BI-MAT'));
});
test('audit retains the requested number of latest events across rotation', async t => {
  const audit = auditStore(path.join(tempDir(t, 'wb-auth-'), 'security.jsonl'));
  await audit.add('login');
  fs.appendFileSync(audit.file, ' '.repeat(1024 * 1024) + '\n');
  await Promise.all([audit.add('totp-on'), audit.add('session-revoke')]);
  assert.deepEqual((await audit.list(1)).map(x => x.event), ['session-revoke']);
  assert.deepEqual((await audit.list(3)).map(x => x.event), ['session-revoke', 'totp-on', 'login']);
});
test('account changes invalidate previous password proofs and preserve the active authenticator', async t => {
  const users = userStore(path.join(tempDir(t, 'wb-auth-'), 'users.json'));
  await users.add({ name: 'an', password: 'test-password-42' });
  const { version } = await users.verifyCredential('an', 'test-password-42');
  const factor = { secret: newSecret(), recovery: [] };
  await users.setTotp('an', factor, version);
  assert.equal(await users.isCurrent('an', version), false);
  await assert.rejects(users.setPassword('an', 'other-password-42', version), { status: 409 });
  await assert.rejects(users.setTotp('an', { ...factor, secret: newSecret() }), { status: 409 });
  assert.equal(await users.checkTotp('an', codeAt(factor.secret, Math.floor(Date.now() / 30000))), 'code');
});
test('local two-step recovery signs out all devices for the recovered account', async t => {
  const dir = tempDir(t, 'wb-auth-'), users = userStore(path.join(dir, 'u.json')), sessions = sessionStore(path.join(dir, 's.json'));
  await users.add({ name: 'an', password: 'test-password-42' });
  await users.setTotp('an', { secret: newSecret(), recovery: [] });
  const token = await sessions.create('an');
  execFileSync(process.execPath, [path.resolve(import.meta.dirname, '../../tools/hub-user.mjs'), '2fa-off', 'an'],
    { env: { ...process.env, HUB_USERS: users.file, HUB_SESSIONS: sessions.file } });
  assert.equal((await users.get('an')).totp, false);
  assert.equal(await sessions.lookup(token), null);
  const [event] = await auditStore(path.join(dir, 'security.jsonl')).list(1);
  assert.deepEqual([event.event, event.who, event.detail], ['totp-off', 'hub-user', 'an']);
});
test('QR: kích thước đúng phiên bản, quá dài thì báo lỗi', () => {
  assert.equal(qrMatrix('a').length, 21);
  assert.equal(qrMatrix('x'.repeat(134)).length, 41);
  assert.throws(() => qrMatrix('x'.repeat(135)), RangeError);
  assert.equal(qrSvg('x'.repeat(135)), '');
});

test('a reservation is available at the exact end of the sign-in cooldown', t => {
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const limiter = failLimiter({ max: 1, lockMs: 100 });
  limiter.fail('device');
  now += 99;
  assert.equal(limiter.reserve('device'), null);
  now++;
  const release = limiter.reserve('device');
  assert.equal(typeof release, 'function');
  release();
});
