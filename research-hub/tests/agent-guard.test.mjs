import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { publicHttpUrl } from '../core/net-guard.mjs';
import { agyGuardOk } from '../core/agent-guard.mjs';

test('the async agent preflight receives its probe on stdin', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-guard-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const hooks = path.join(root, '.agents');
  await fs.mkdir(hooks);
  const guard = path.resolve(import.meta.dirname, '../../tools/agy-guard.mjs');
  await fs.writeFile(path.join(hooks, 'hooks.json'), JSON.stringify({
    'mynas-hub-guard': { PreToolUse: [{ hooks: [{ command: `"${process.execPath}" "${guard}"` }] }] },
  }));
  assert.equal(await agyGuardOk(root), true);
});

test('file URLs for a workspace with spaces resolve to the same native workspace', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'wb guard #'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const guard = path.join(root, 'apps/tools/agy-guard.mjs');
  await fs.mkdir(path.dirname(guard), { recursive: true });
  await fs.copyFile(path.resolve(import.meta.dirname, '../../tools/agy-guard.mjs'), guard);
  const input = { cwd: pathToFileURL(root).href, toolCall: { name: 'read_file', args: { Path: 'notes/reading.md' } } };
  const log = path.join(root, 'raw.log');
  const out = execFileSync(process.execPath, [guard], { input: JSON.stringify(input), encoding: 'utf8',
    env: { ...process.env, AGY_GUARD_LOG: log } });
  await assert.rejects(fs.access(log), { code: 'ENOENT' });
  assert.equal(JSON.parse(out).decision, 'allow');
});

test('URL preflight uses all resolved addresses and keeps the original request URL', async () => {
  const url = 'https://example.org/a?b=1';
  const result = await publicHttpUrl(url, async (host, options) => {
    assert.equal(host, 'example.org');
    assert.deepEqual(options, { all: true });
    return [{ address: '8.8.8.8' }];
  });
  assert.equal(result.href, url);
  await assert.rejects(publicHttpUrl(url, async () => []));
});
