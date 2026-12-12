import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function displayPath(root, value, paths = path) {
  if (typeof value !== 'string') return value;
  if (!paths.isAbsolute(value)) return value.split(paths.sep).join('/');
  const rel = paths.relative(root, value);
  if (rel === '..' || rel.startsWith('..' + paths.sep) || paths.isAbsolute(rel)) return value;
  return rel.split(paths.sep).join('/') || '.';
}

export function displayFileLinks(root, text, paths = path) {
  return text.replace(/\[[^\]]*\]\((file:\/\/[^)\s]+)\)/g, (link, url) => {
    try { return '`' + displayPath(root, fileURLToPath(url, { windows: paths === path.win32 }), paths) + '`'; }
    catch { return link; }
  });
}
