import test from 'node:test';
import assert from 'node:assert/strict';
import { activityMonitor } from '../core/background.mjs';

test('status reads are passive and overlapping jobs retain their own outcome', async () => {
  const m = activityMonitor();
  assert.equal(m.status('search').state, 'idle');
  let release;
  const first = m.run('search', () => new Promise(resolve => { release = resolve; }));
  await assert.rejects(m.run('search', async () => { throw Error('worker exited'); }), /worker exited/);
  assert.equal(m.status('search').state, 'running');
  release(42);
  assert.equal(await first, 42);
  assert.equal(m.status('search').state, 'ok');
  assert.equal(m.status('search').error, 'worker exited');
  assert.ok(Date.parse(m.status('search').last));
});

test('failed RPC results remain available to the caller and the monitor', async () => {
  const m = activityMonitor();
  const result = { ok: false, status: 503, error: 'offline' };
  assert.equal(await m.run('radar', () => result), result);
  assert.equal(m.status('radar').state, 'failed');
  assert.equal(m.status('radar').error, 'offline');
});
