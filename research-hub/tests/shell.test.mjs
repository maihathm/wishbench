import test from 'node:test';
import assert from 'node:assert/strict';
import { firstMessage, preferenceWrites } from '../public/shell.js';

test('overlapping submits run one request pair and subsequent submissions get a new chat', async () => {
  const paths = [];
  const send = firstMessage(async (path) => { paths.push(path); return { id: 'demo' }; });
  assert.deepEqual(await Promise.all([send({ agent: 'a' }, 'one'), send({ agent: 'a' }, 'one')]), ['demo', null]);
  await send({ agent: 'a' }, 'two');
  assert.deepEqual(paths, ['/api/chats', '/api/chats/demo/messages', '/api/chats', '/api/chats/demo/messages']);
});

test('retry after failure reuses the chat only for matching agent and model', async () => {
  let creates = 0, reject = true;
  const send = firstMessage(async (path) => {
    if (path === '/api/chats') return { id: String(++creates) };
    if (reject) throw new Error('busy');
  });
  const pick = { agent: 'a', model: 'one' };
  await assert.rejects(send(pick, 'try'));
  await assert.rejects(send(pick, 'retry'));
  assert.equal(creates, 1);
  reject = false;
  assert.equal(await send({ ...pick, model: 'two' }, 'edited'), '2');
});

test('failed creation releases the submit lock', async () => {
  let count = 0;
  const send = firstMessage(async () => { if (!count++) throw new Error('offline'); return { id: 'ok' }; });
  await assert.rejects(send({}, 'try'));
  assert.equal(await send({}, 'again'), 'ok');
});

test('a failed preference write preserves later choices and the saved background', async () => {
  const base = { theme: 'system', bg: { kind: 'image', image: { v: 'old' }, dim: 50 } };
  const paints = [], requests = [];
  const prefs = preferenceWrites(base, (value, busy, saved) => paints.push({ value, busy, saved }));
  const theme = prefs.write({ theme: 'dark' }, async () => { requests.push('theme'); throw Error('offline'); });
  const dim = prefs.write({ bg: { dim: 70 } }, async () => { requests.push('dim'); return { ...base, bg: { ...base.bg, dim: 70 } }; });
  assert.deepEqual(prefs.value(), { theme: 'dark', bg: { ...base.bg, dim: 70 } });
  await assert.rejects(theme, /offline/);
  const result = await dim;
  assert.deepEqual(requests, ['theme', 'dim']);
  assert.deepEqual(prefs.value(), { theme: 'system', bg: { ...base.bg, dim: 70 } });
  assert.deepEqual(paints.at(-1), { value: result, busy: false, saved: result });
  assert.equal(base.bg.dim, 50);
});
