import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { costOf, spendLedger, runCosts } from '../core/spend.mjs';
import { runApiAgent } from '../core/api-agent.mjs';
import { mountCosts } from '../public/run-costs.js';

test('first paid tool iteration survives cap failure and restart, preserving partial output', async t => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-spend-'));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const file = path.join(tmp, 'spend.jsonl'), db = spendLedger(file);
  const provider = { kind: 'openai', id: 'local', baseURL: 'http://fixture.invalid', model: 'demo', priceIn: 10, priceOut: 20, capMonth: 0.10 };
  const events = [], usage = { prompt_tokens: 10000, completion_tokens: 1000 };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    choices: [{ message: { role: 'assistant', content: 'partial answer', tool_calls: [{ id: 'tool', function: { name: 'list_files', arguments: '{}' } }] } }], usage,
  }));
  await assert.rejects(runApiAgent({ provider, system: '', history: [{ role: 'user', text: 'review' }], label: 'demo', deps: {},
    signal: new AbortController().signal, emit: e => events.push(e), beforeCall: () => db.checkBudget(provider),
    onUsage: (u, call) => db.add({ ...u, usd: costOf(provider, u.input, u.output), provider: provider.id, model: 'demo', run: 'a', call }),
  }), /hạn mức tháng/);
  assert.equal(fetch.mock.callCount(), 1);
  assert.ok(events.some(e => e.text === 'partial answer'));
  const restored = spendLedger(file);
  assert.equal((await restored.month()).local.usd, 0.12);
  await assert.rejects(restored.checkBudget(provider), { status: 402 });
  await restored.add({ provider: 'local', run: 'a', call: 2, usd: null, reported: false });
  assert.equal((await restored.month()).local.unreported, 1);
  assert.equal((await restored.month()).local.runs, 1);
  const rows = runCosts({ id: 'chat', agent: 'api:local' }, [{ t: 'user', run: 'a', ts: new Date().toISOString() }, { t: 'state', state: 'idle', outcome: 'failed' }],
    new Map([['a', await restored.calls()]]));
  assert.deepEqual(rows[0].usage, { input: 10000, output: 1000, reported: false, usd: 0.12 });
  assert.equal(rows[0].outcome, 'failed');
  assert.equal(rows[0].model, 'demo');
});

test('omitted provider usage stays unknown and the cost view distinguishes estimates', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{ message: { content: 'answer' } }] }));
  const usage = [];
  await runApiAgent({ provider: { kind: 'openai', baseURL: 'http://fixture.invalid', model: 'demo' }, history: [{ role: 'user', text: 'test' }],
    system: '', deps: {}, emit() {}, onUsage: u => usage.push(u), signal: new AbortController().signal });
  assert.deepEqual(usage, [null]);
  const ts = new Date().toISOString();
  const events = [{ t: 'user', ts }, { t: 'branch' }, { t: 'user', ts }, { t: 'model', model: 'cli-model' },
    { t: 'usage', est: true, usd: 0.12, input: 8, output: 2 }, { t: 'state', state: 'idle' }];
  const rows = runCosts({ id: 'a', agent: 'claude' }, events, new Map());
  assert.equal(rows.length, 1);
  const body = {}, details = { open: true, querySelector: () => body };
  const en = JSON.parse(await fs.readFile(new URL('../public/i18n/en.json', import.meta.url), 'utf8'));
  mountCosts(details, { __: k => en[k] || k, esc: String, usd: v => '$' + v, fmtTime: () => '', api: async () => [...rows, { usage: { reported: false } }] });
  await details.ontoggle();
  assert.match(body.innerHTML, /API-equivalent estimate \$0\.12/);
  assert.match(body.innerHTML, /Usage not reported/);
  assert.doesNotMatch(body.innerHTML, /\$0</);
});

test('monthly caps and pruning use local midnight across the year boundary', async t => {
  const original = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';
  t.after(() => { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-month-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'spend.jsonl'), db = spendLedger(file);
  const before = '2027-01-01T07:59:59.999Z', after = '2027-01-01T08:00:00.000Z';
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(after) });
  for (const ts of ['2026-11-01T12:00:00Z', before, after]) await db.add({ provider: 'p', ts, usd: 1 });
  await fs.appendFile(file, JSON.stringify({ provider: 'p', ts: after, usd: 2, padding: 'x'.repeat(2 * 1024 * 1024) }) + '\n');
  const rename = t.mock.method(fs, 'rename');
  await Promise.all([db.add({ provider: 'p', usd: 1 }), db.add({ provider: 'p', usd: 1 })]);
  assert.equal(rename.mock.callCount(), 1, 'retained rows should not be rewritten on each call');
  assert.equal((await db.month(before)).p.usd, 1);
  assert.equal((await db.month(after)).p.usd, 5);
  assert.equal((await db.calls()).length, 5);
  await assert.rejects(db.checkBudget({ id: 'p', capMonth: 5 }), { status: 402 });
});

test('quota charts show distinct local dates across DST and refresh same-size rewrites', async t => {
  const { claudeUsage } = await import('../core/usage.mjs');
  const original = process.env.TZ;
  process.env.TZ = 'America/New_York';
  t.after(() => { if (original === undefined) delete process.env.TZ; else process.env.TZ = original; });
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-usage-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(path.join(dir, 'projects'));
  const file = path.join(dir, 'projects/log.jsonl'), now = Date.parse('2026-11-02T04:30:00Z');
  const stat = fs.stat;
  let ctimeNs = 0n;
  t.mock.method(fs, 'stat', async (...args) => Object.assign(await stat(...args), { ctimeNs }));
  for (const tokens of [2, 3]) {
    await fs.writeFile(file, JSON.stringify({ type: 'assistant', timestamp: new Date(now), message: { usage: { input_tokens: tokens } } }));
    await fs.utimes(file, new Date(now), new Date(now));
    ctimeNs++;
    const result = await claudeUsage(dir, { now, days: 2 });
    assert.deepEqual(result.days, [{ date: '2026-10-31', tokens: 0 }, { date: '2026-11-01', tokens }]);
  }
});
