import disk, { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export async function hasPdfHeader(file) {
  let header = '';
  for await (const chunk of disk.createReadStream(file, { start: 0, end: 4, encoding: 'utf8' })) header += chunk;
  return header === '%PDF-';
}

export async function prepareUploadDir(root) {
  let dir = root;
  for (const name of ['.tmp', 'uploads']) {
    dir = path.join(dir, name);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    if (!(await fs.lstat(dir)).isDirectory()) throw Error('Expected an upload directory: ' + dir);
  }
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const match = /^([1-9]\d{0,9})-[a-f0-9]{24}\.upload$/.exec(entry.name);
    if (!entry.isFile() || !match || Number(match[1]) > 0x7fffffff) continue;
    try { process.kill(Number(match[1]), 0); }
    catch (e) { if (e.code === 'ESRCH') await fs.rm(path.join(dir, entry.name), { force: true }); }
  }
  return dir;
}

export async function createNamedFile(dir, candidate, create) {
  for (let attempt = 1; ; attempt++) {
    const name = candidate(attempt);
    try { await create(path.join(dir, name)); return name; }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

const copyInstead = new Set(['EXDEV', 'EPERM', 'EACCES', 'ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EMLINK']);
export function storeUpload(source, dir, candidate, io = fs) {
  return createNamedFile(dir, candidate, async dest => {
    try { await io.link(source, dest); }
    catch (e) {
      if (!copyInstead.has(e.code)) throw e;
      await io.copyFile(source, dest, constants.COPYFILE_EXCL);
    }
  });
}

// Multer handles parser failures. After parsing, the route owns every disk file, even ones it rejects.
export const withStagedFiles = handler => async (req, res) => {
  try { if (!res.destroyed) await handler(req, res); }
  finally {
    const files = req.file ? [req.file] : req.files || [];
    await Promise.all(files.map(file => fs.rm(file.path, { force: true })));
  }
};
