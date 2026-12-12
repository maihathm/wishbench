// File JSON chứa dữ liệu nhạy cảm trong ~/.config/mynas-hub (người dùng, phiên, khóa API).
// Quyền 600, thư mục 700, ghi nguyên tử (file tạm + rename).
// Updates from this store are queued. A version check retries observed external edits.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileVersion } from './file-version.mjs';
import os from 'node:os';
import crypto from 'node:crypto';

export const CONFIG_DIR = path.join(os.homedir(), '.config/mynas-hub');

export function writeSecureSync(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1), { mode: 0o600, flag: 'wx' });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export async function writeSecure(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    await fsp.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    await fsp.chmod(tmp, 0o600);
    await fsp.rename(tmp, file);
  } finally {
    await fsp.rm(tmp, { force: true });
  }
}

/**
 * secureJson(file, empty) → { read(), update(fn) }
 * read(): bản đã parse (cache theo version). update(fn): fn nhận bản sao để sửa, trả về giá trị bất kỳ; file được ghi lại.
 */
export function secureJson(file, empty) {
  let cache = null; // { version, data }
  let queue = Promise.resolve();
  const fresh = () => structuredClone(empty);

  async function read() {
    const version = await fileVersion(file);
    if (cache && cache.version === version) return cache.data;
    let data = fresh();
    if (version) {
      try { data = { ...fresh(), ...JSON.parse(await fsp.readFile(file, 'utf8')) }; }
      catch (e) { if (e.code !== 'ENOENT') throw new Error(`${path.basename(file)} hỏng: ${e.message}`); }
    }
    cache = { version, data };
    return data;
  }

  function update(fn) {
    const run = async () => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const version = await fileVersion(file);
        cache = null;
        const data = structuredClone(await read());
        const out = await fn(data);
        if ((await fileVersion(file)) !== version) continue; // tiến trình khác vừa ghi: làm lại trên bản mới
        await writeSecure(file, data);
        cache = null;
        return out;
      }
      throw new Error(`Không ghi được ${path.basename(file)} (đang bị sửa liên tục)`);
    };
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  }

  return { file, read, update };
}

export function fileMode(file) {
  try { return fs.statSync(file).mode & 0o777; } catch { return null; }
}
