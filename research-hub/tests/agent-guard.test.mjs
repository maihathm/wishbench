import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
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
  const out = execFileSync(process.execPath, [guard], { input: JSON.stringify(input), encoding: 'utf8' });
  assert.equal(JSON.parse(out).decision, 'allow');
});
