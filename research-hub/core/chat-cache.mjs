import fs from 'node:fs/promises';

import { statVersion } from './file-version.mjs';

// Share disk I/O and parsing, while giving each caller its own editable result.
export function chatFileReader(parse, missing, maxFileBytes = 1024 * 1024) {
  const cache = new Map();
  const read = async file => {
    const stat = await fs.stat(file, { bigint: true }).catch(() => null);
    if (!stat) { cache.delete(file); return structuredClone(missing); }
    // A bulk usage scan can traverse gigabytes. Give large logs a fresh parse, without retaining or cloning them.
    if (stat.size > maxFileBytes) {
      cache.delete(file);
      try { return parse(await fs.readFile(file, 'utf8')); } catch { return structuredClone(missing); }
    }
    const key = statVersion(stat);
    let entry = cache.get(file);
    if (entry?.key !== key) {
      entry = { key, value: fs.readFile(file, 'utf8').then(parse) };
      cache.set(file, entry);
    }
    try { return structuredClone(await entry.value); }
    catch {
      if (cache.get(file) === entry) cache.delete(file);
      return structuredClone(missing);
    }
  };
  read.invalidate = file => cache.delete(file);
  return read;
}
