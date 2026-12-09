// File JSON chứa dữ liệu nhạy cảm trong ~/.config/mynas-hub (người dùng, phiên, khóa API).
// Quyền 600, thư mục 700, ghi nguyên tử (file tạm + rename).
// Khóa lạc quan: đọc kèm mtime, trước khi rename kiểm tra file chưa bị tiến trình khác (CLI) sửa; có thì làm lại.
// Không dùng file .lock để không phải xóa file nào.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const CONFIG_DIR = path.join(os.homedir(), '.config/mynas-hub');

export async function writeSecure(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  await fsp.chmod(tmp, 0o600);
  await fsp.rename(tmp, file);
}

const mtimeOf = async (file) => (await fsp.stat(file).catch(() => null))?.mtimeMs ?? 0;

/**
 * secureJson(file, empty) → { read(), update(fn) }
 * read(): bản đã parse (cache theo mtime). update(fn): fn nhận bản sao để sửa, trả về giá trị bất kỳ; file được ghi lại.
 */
export function secureJson(file, empty) {
  let cache = null; // { mtime, data }
  let queue = Promise.resolve();
  const fresh = () => structuredClone(empty);

  async function read() {
    const mtime = await mtimeOf(file);
    if (cache && cache.mtime === mtime) return cache.data;
    let data = fresh();
    if (mtime) {
      try { data = { ...fresh(), ...JSON.parse(await fsp.readFile(file, 'utf8')) }; }
      catch (e) { if (e.code !== 'ENOENT') throw new Error(`${path.basename(file)} hỏng: ${e.message}`); }
    }
    cache = { mtime, data };
    return data;
  }

  function update(fn) {
    const run = async () => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const mtime = await mtimeOf(file);
        cache = null;
        const data = structuredClone(await read());
        const out = await fn(data);
        if ((await mtimeOf(file)) !== mtime) continue; // tiến trình khác vừa ghi: làm lại trên bản mới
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
