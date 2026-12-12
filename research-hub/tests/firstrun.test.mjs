import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { starterNoteCount } from '../core/firstrun.mjs';
import { prefsStore } from '../core/prefs.mjs';
import { firstRunState } from '../public/firstrun.js';

const empty = { agents: [{ available: false }], papers: { total: 0 }, starterNotes: 0, chats: [], version: '0.3.0' };

test('each step follows its own workspace state and the completed checklist goes away', () => {
  const inputs = [{ agents: [{ available: true }] }, { papers: { total: 1 } }, { starterNotes: 1 }, { chats: [{ id: 'task' }] }];
  assert.deepEqual(firstRunState(empty, {}).steps, [false, false, false, false]);
  inputs.forEach((change, i) => assert.deepEqual(firstRunState({ ...empty, ...change }, {}).steps, inputs.map((_, j) => i === j)));
  assert.equal(firstRunState(Object.assign({}, empty, ...inputs), {}).steps, null);
});

test('the release notice is independent of workspace size and checklist dismissal', () => {
  assert.deepEqual(firstRunState({ ...empty, starterNotes: null }, {}), { steps: null, release: '0.3.0' });
  assert.deepEqual(firstRunState(empty, { checklistDismissed: true, seenVersion: '0.2.0' }), { steps: null, release: '0.3.0' });
  assert.deepEqual(firstRunState(empty, { seenVersion: '0.3.0' }), { steps: [false, false, false, false], release: null });
});

async function temporaryDir(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-first-run-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('count standalone and paper notes through the five-item installer boundary, skip hidden files and symlinks', async t => {
  const dir = await temporaryDir(t);
  const notes = path.join(dir, 'notes');
  assert.equal(await starterNoteCount(notes, 0, 0), 0);
  await fs.mkdir(path.join(notes, 'ideas'), { recursive: true });
  await fs.writeFile(path.join(notes, 'ideas/first.MD'), 'idea');
  await fs.writeFile(path.join(notes, '.hidden.md'), 'ignored');
  await fs.writeFile(path.join(notes, 'image.png'), '');
  if (process.platform !== 'win32') {
    await fs.symlink(dir, path.join(notes, 'loop'));
    await fs.symlink(notes, path.join(dir, 'linked-notes'));
    assert.equal(await starterNoteCount(path.join(dir, 'linked-notes'), 0, 0), 0);
  }
  assert.equal(await starterNoteCount(notes, 3, 1), 4);
  assert.equal(await starterNoteCount(notes, 3, 2), null);
  assert.equal(await starterNoteCount(notes, 0, 6), null);
});

test('account preferences retain independent, concurrent dismissals across reloads', async t => {
  const dir = await temporaryDir(t);
  const store = prefsStore(dir);
  await Promise.all([
    store.update('ada', { checklistDismissed: true }),
    store.update('ada', { seenVersion: empty.version }),
    store.update('ada', { theme: 'dark' }),
  ]);
  const fresh = prefsStore(dir);
  assert.deepEqual(firstRunState(empty, await fresh.get('ada')), { steps: null, release: null });
  assert.equal((await fresh.get('ada')).theme, 'dark');
  assert.deepEqual(firstRunState(empty, await fresh.get('lin')), firstRunState(empty, {}));
  for (const patch of [{ checklistDismissed: 'false' }, { seenVersion: {} }]) {
    await assert.rejects(store.update('ada', patch), { status: 400 });
  }
});
