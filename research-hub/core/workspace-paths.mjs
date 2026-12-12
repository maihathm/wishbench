import { badSegment } from './platform.mjs';

const WRITE_ROOTS = ['notes', 'blog', 'news', 'cv', 'inbox', 'shares', 'views', 'skills', 'prompts'];
export const hiddenOrInvalid = segment => !segment || segment.startsWith('.') || badSegment(segment);
export function canWrite(r) {
  if (r.split('/').some(hiddenOrInvalid)) return false;
  if (/^papers\/[a-z0-9][a-z0-9-]{0,80}\/.+/.test(r)) return true;
  const top = r.split('/')[0];
  return WRITE_ROOTS.includes(top) && r !== top && !/^blog\/_site(\/|$)/i.test(r);
}

export function caseOnlyRename(from, to, entries) {
  const fold = name => name.normalize('NFC').toLowerCase();
  return fold(from) === fold(to) && entries.filter(name => fold(name) === fold(from)).length === 1;
}
