import disk from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { canWrite } from './workspace-paths.mjs';
import { createNamedFile } from './uploads.mjs';

const STAMP = /\.(\d{4}-\d\d-\d\dT\d\d)-(\d\d)-(\d\d)-(\d{3}Z)$/;
const denied = () => Object.assign(Error('Đường dẫn không hợp lệ'), { status: 403 });
function decode(rel) {
  if (!rel.startsWith('files/') || rel.includes('\\')) return null;
  const raw = rel.slice(6), stamp = raw.match(STAMP);
  const origin = raw.replace(STAMP, '');
  if (!stamp || !canWrite(origin)) return null;
  return { origin, date: stamp[1] + ':' + stamp[2] + ':' + stamp[3] + '.' + stamp[4] };
}

export function trashStore(root, fs = disk) {
  const base = path.join(root, '.trash');
  async function checked(rel, createDirs = false) {
    let abs = root;
    for (const part of rel.split('/')) {
      abs = path.join(abs, part);
      if (createDirs) await fs.mkdir(abs).catch(e => { if (e.code !== 'EEXIST') throw e; });
      const st = await fs.lstat(abs);
      if (st.isSymbolicLink() || (createDirs && !st.isDirectory())) throw denied();
    }
    return abs;
  }
  async function entry(rel) {
    const info = decode(rel);
    if (!info) throw denied();
    const src = await checked('.trash/' + rel);
    const st = await fs.lstat(src);
    if (!st.isFile() && !st.isDirectory()) throw denied();
    return { ...info, src, st };
  }
  async function walk(dir, rel, out) {
    for (const d of await fs.readdir(dir, { withFileTypes: true })) {
      if (d.name.startsWith('.') || (!d.isFile() && !d.isDirectory())) continue;
      const name = rel + '/' + d.name, abs = path.join(dir, d.name);
      if (STAMP.test(d.name)) {
        const info = decode(name);
        if (!info) continue;
        const st = await fs.lstat(abs);
        out.push({ id: crypto.createHash('sha256').update(name).digest('hex').slice(0, 24), path: name,
          ...info, area: 'files', directory: st.isDirectory(), size: st.size, mtime: st.mtime.toISOString() });
      } else if (d.isDirectory()) await walk(abs, name, out);
    }
  }
  async function copyTree(src, dest, origin, created) {
    const st = await fs.lstat(src);
    if (!canWrite(origin)) throw denied();
    if (st.isDirectory()) {
      await fs.mkdir(dest);
      created.push({ dest, directory: true });
      for (const name of await fs.readdir(src)) {
        await copyTree(path.join(src, name), path.join(dest, name), origin + '/' + name, created);
      }
    } else if (st.isFile()) {
      await fs.copyFile(src, dest, constants.COPYFILE_EXCL);
      created.push({ dest, directory: false });
    } else throw denied();
  }
  const restoring = new Set();
  return {
    async list() {
      const out = [];
      try { await walk(await checked('.trash/files'), 'files', out); }
      catch (e) { if (e.code !== 'ENOENT') throw e; }
      return out;
    },
    async read(rel) {
      const { src, st } = await entry(rel);
      if (!st.isFile()) throw denied();
      const file = await fs.open(src, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      try { return await file.readFile('utf8'); } finally { await file.close(); }
    },
    async restore(rel) {
      if (restoring.has(rel)) throw Object.assign(Error('File đã tồn tại'), { status: 409 });
      restoring.add(rel);
      try {
        const { src, st, origin } = await entry(rel);
        const parent = await checked(path.posix.dirname(origin), true);
        const ext = st.isFile() ? path.extname(origin) : '', stem = path.basename(origin, ext);
        const name = await createNamedFile(parent, i => i === 1 ? stem + ext : stem + ' (' + i + ')' + ext, async dest => {
          if (st.isFile()) return fs.copyFile(src, dest, constants.COPYFILE_EXCL);
          const created = [];
          try { await copyTree(src, dest, origin, created); }
          catch (e) {
            for (const item of created.reverse()) {
              if (item.directory) await fs.rmdir(item.dest).catch(err => { if (err.code !== 'ENOTEMPTY') throw err; });
              else await fs.unlink(item.dest);
            }
            throw e;
          }
        });
        await fs.rm(src, { recursive: st.isDirectory() });
        return path.posix.join(path.posix.dirname(origin), name);
      } finally { restoring.delete(rel); }
    },
  };
}
