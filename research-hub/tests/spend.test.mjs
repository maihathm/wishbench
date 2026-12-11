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
