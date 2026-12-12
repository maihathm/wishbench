import test from 'node:test';
import assert from 'node:assert/strict';
import { codexStderrError, codexNotice, legacyCodexNotice } from '../core/codex-notices.mjs';

const warning = '`[features].multi_agent` is deprecated. It still controls the V1 fallback.';
test('Codex config notices from stderr and JSON events use the same text', () => {
  for (const event of ['WARN: ' + warning, { type: 'warning', message: warning },
    { type: 'item.completed', item: { type: 'error', message: warning } },
    { type: 'error', error: { message: warning } },
    { type: 'item.completed', item: { type: 'agent_message', text: warning } }])
    assert.equal(codexNotice(event), warning);
  assert.equal(codexNotice({ type: 'notice', message: 'An informational notice' }), 'An informational notice');
});

test('Codex errors, failed turns, and answers discussing a warning stay intact', () => {
  for (const event of ['auth failed', { type: 'turn.failed', error: { message: warning } },
    { type: 'error', message: 'invalid configuration' },
    { type: 'item.completed', item: { type: 'agent_message', text: 'You asked about ' + warning } },
    { type: 'item.completed', item: { type: 'agent_message', text: warning + '\nHere is the fix.' } }])
    assert.equal(codexNotice(event), null);
});

test('stderr with terminal colors and tracing prefixes matches the JSON notice', () => {
  assert.equal(codexNotice('\x1b[33m2026-01-01T00:00:00Z WARN\x1b[0m codex_core::config: ' + warning), warning);
  assert.equal(codexNotice({ type: 'error', error: { message: 'Authentication failed' }, message: warning }), null);
  assert.equal(codexNotice({ type: 'item.completed', item: { type: 'agent_message', text: warning + ' I updated the file.' } }), null);
});

test('legacy text and mislabeled diagnostics are separate from terminal errors and user text', () => {
  for (const t of ['text', 'error']) assert.equal(legacyCodexNotice({ t, text: 'WARNING: ' + warning }), warning);
  assert.equal(legacyCodexNotice({ t: 'error', terminal: true, text: warning }), null);
  assert.equal(legacyCodexNotice({ t: 'error', text: 'connection refused' }), null);
  assert.equal(legacyCodexNotice({ t: 'user', text: warning }), null);
});

test('explicit stderr errors survive even when the CLI exits zero', () => {
  assert.equal(codexStderrError('ERROR: permission denied'), 'ERROR: permission denied');
  assert.equal(codexStderrError('2026-01-01T00:00:00Z ERROR codex_core: failed to read config'), '2026-01-01T00:00:00Z ERROR codex_core: failed to read config');
  assert.equal(codexStderrError('INFO: last error cleared'), null);
});
