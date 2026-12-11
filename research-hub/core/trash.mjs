import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const STAMP = /\.\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/;
const safe = (root, rel) => { const p = path.resolve(root, rel); if (p !== root && !p.startsWith(root + path.sep)) throw new Error('Đường dẫn không hợp lệ'); return p; };
async function walk(root, rel, out) {
  for (const e of await fsp.readdir(path.join(root, rel), { withFileTypes: true }).catch(() => [])) {
    if (e.name.startsWith('.') && rel === '') continue;
    const r = path.posix.join(rel, e.name);
    if (STAMP.test(e.name)) out.push(r); else if (e.isDirectory()) await walk(root, r, out); else if (e.isFile()) out.push(r);
  }
}
export function trashStore(root) {
  const base = path.join(root, '.trash');
  const decode = (rel) => {
    const parts = rel.split('/'), area = parts.shift() || 'unknown', raw = parts.join('/');
    return { area, origin: raw.replace(STAMP, ''), date: (raw.match(/(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)$/) || [])[1] || '' };
  };
  return {
    async list() {
      const rels = []; await walk(base, '', rels);
      return Promise.all(rels.map(async (rel) => { const st = await fsp.stat(path.join(base, rel)); const d = decode(rel); return { id: crypto.createHash('sha256').update(rel).digest('hex').slice(0, 24), path: rel, ...d, size: st.size, mtime: st.mtime.toISOString() }; }));
    },
    async read(rel) { return fsp.readFile(safe(base, rel), 'utf8'); },
    async restore(rel) {
      const src = safe(base, rel), d = decode(rel); let target = safe(root, d.origin); const ext = path.extname(target), stem = ext ? target.slice(0, -ext.length) : target; let n = 2;
      while (await fsp.access(target).then(() => true, () => false)) target = `${stem} (${n++})${ext}`;
      await fsp.mkdir(path.dirname(target), { recursive: true }); await fsp.rename(src, target); return path.relative(root, target).split(path.sep).join('/');
    },
  };
}
