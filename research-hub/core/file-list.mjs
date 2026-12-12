import fs from 'node:fs/promises';
import path from 'node:path';
import { canWrite } from './workspace-paths.mjs';

const names = new Intl.Collator('vi', { numeric: true });

export async function listEntries(abs, rel, isEditable) {
  const entries = await fs.readdir(abs, { withFileTypes: true });
  const out = [];
  async function describe(entry) {
    if (entry.name.startsWith('.') || (!entry.isDirectory() && !entry.isFile())) return;
    if (rel === 'blog' && entry.name === '_site') return;
    const st = await fs.lstat(path.join(abs, entry.name)).catch(() => null);
    if (!st || (!st.isDirectory() && !st.isFile())) return;
    const r = rel + '/' + entry.name;
    return { name: entry.name, dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mtime: st.mtime.toISOString(),
      ...(st.isFile() && isEditable(r) ? { editable: true } : {}), ...(canWrite(r) ? { writable: true } : {}) };
  }
  for (let i = 0; i < entries.length && out.length < 5000; i += 64) {
    const batch = await Promise.all(entries.slice(i, i + 64).map(describe));
    out.push(...batch.filter(Boolean).slice(0, 5000 - out.length));
  }
  return out.sort((a, b) => b.dir - a.dir || names.compare(a.name, b.name));
}
