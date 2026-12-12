import fs from 'node:fs/promises';
import path from 'node:path';

async function version(file) {
  const st = await fs.stat(file, { bigint: true }).catch(() => null);
  return st ? `${st.ino}:${st.mtimeNs}:${st.ctimeNs}:${st.size}` : '';
}

// Recheck the files themselves. Editing notes in place leaves the directory mtime unchanged.
export function paperList(root, validSlug, readSummary) {
  const cache = new Map();
  async function summary(slug) {
    const dir = path.join(root, slug);
    const [meta, notes, hasPdf] = await Promise.all([
      version(path.join(dir, 'meta.yaml')), version(path.join(dir, 'notes.md')),
      fs.access(path.join(dir, 'paper.pdf')).then(() => true, () => false),
    ]);
    const old = cache.get(slug);
    if (old && old.meta === meta && old.notes === notes && old.paper.hasPdf === hasPdf) return old.paper;
    const paper = meta && await readSummary(slug, hasPdf);
    if (paper) cache.set(slug, { meta, notes, paper });
    else cache.delete(slug);
    return paper;
  }
  return async () => {
    const dirs = await fs.readdir(root, { withFileTypes: true });
    const slugs = dirs.filter(d => d.isDirectory() && validSlug.test(d.name)).map(d => d.name);
    const present = new Set(slugs);
    for (const slug of cache.keys()) if (!present.has(slug)) cache.delete(slug);
    const papers = [];
    for (let i = 0; i < slugs.length; i += 32) {
      const batch = await Promise.all(slugs.slice(i, i + 32).map(summary));
      papers.push(...batch.filter(Boolean));
    }
    return papers;
  };
}
