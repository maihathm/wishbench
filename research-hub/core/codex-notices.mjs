import { stripVTControlCharacters } from 'node:util';

const warningPrefix = /^(?:\d{4}-\d\d-\d\dT\S+\s+)?(?:WARN(?:ING)?|NOTICE)\b:?\s+(?:[\w]+(?:::[\w]+)+:\s*)?/i;
// Some Codex releases deliver this startup deprecation as an error item or message.
const configNotice = /^`?\[features\]\.multi_agent`? is deprecated\.(?: It still controls the V1 fallback\.)?(?:\s+`?\[agents\]\.enabled[^\r\n]*)?$/;

function configText(raw) {
  if (typeof raw !== 'string' || !raw.includes('[features].multi_agent')) return null;
  const text = stripVTControlCharacters(raw).trim().replace(warningPrefix, '');
  return configNotice.test(text) ? text : null;
}

export function codexStderrError(raw) {
  const line = stripVTControlCharacters(raw).trim();
  return /^(?:\d{4}-\d\d-\d\dT\S+\s+)?(?:error|fatal)\b[:\s]/i.test(line) ? line : null;
}

export function legacyCodexNotice(event) {
  return !event.terminal && (event.t === 'text' || event.t === 'error') ? configText(event.text) : null;
}

export function codexNotice(event) {
  if (typeof event === 'string') {
    const line = stripVTControlCharacters(event).trim();
    if (warningPrefix.test(line)) return line.replace(warningPrefix, '');
    return configNotice.test(line) ? line : null;
  }
  const item = event?.type === 'item.completed' ? event.item : event;
  if (!item) return null;
  const raw = item.error?.message || item.message || item.text || item.summary;
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (['warning', 'notice', 'deprecation_notice'].includes(item.type)) return text.replace(warningPrefix, '');
  if (['agent_message', 'error'].includes(item.type)) return configText(text);
  return null;
}
