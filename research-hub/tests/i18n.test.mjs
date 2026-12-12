import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { visitorI18n } from '../../share-service/visitor-i18n.js';
import { serverTranslator } from '../public/server-text.js';

test('all locales cover UI strings, generated activity and server errors', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../tools/i18n-check.mjs', import.meta.url))], { stdio: 'inherit' });
});

test('stored activity selects the specific variant and preserves unknown messages', () => {
  const { dictionary, __ } = visitorI18n('en');
  const tr = serverTranslator(dictionary, __);
  assert.equal(tr('Xong việc: Alpha (lỗi)'), 'Task finished with an error: Alpha');
  assert.equal(tr('Xong việc: Alpha'), 'Task finished: Alpha');
  assert.equal(tr('Schedule from an older plugin'), 'Schedule from an older plugin');
  assert.equal(tr('Antigravity · Weekly Limit Remaining: còn 18%'), 'Antigravity · Weekly Limit Remaining: 18% left');
  assert.equal(__('{0} việc cần bạn', [1]), '1 item needs you');
  assert.equal(__('{0} việc cần bạn', [2]), '2 items need you');
});
