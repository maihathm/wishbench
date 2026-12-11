import { badSegment } from './platform.mjs';

const WRITE_ROOTS = ['notes', 'blog', 'news', 'cv', 'inbox', 'shares', 'views', 'skills', 'prompts'];
export function canWrite(r) {
  if (r.split('/').some((x) => !x || x.startsWith('.') || x === '..' || badSegment(x))) return false;
  if (/^papers\/[a-z0-9][a-z0-9-]{0,80}\/.+/.test(r)) return true;
  const top = r.split('/')[0];
  return WRITE_ROOTS.includes(top) && r !== top && !/^blog\/_site(\/|$)/.test(r);
}
