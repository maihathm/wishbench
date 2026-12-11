import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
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
