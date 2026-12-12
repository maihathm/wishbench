// Lịch sử phiên bản cho artifact được chia sẻ có quyền sửa.
// Lưu ở shares/.versions/<tên artifact>/: v0001.<đuôi>, v0002.<đuôi>, … và index.json.
// Mỗi phiên bản là một bản chụp đầy đủ; bản mới nhất luôn trùng với file đang chia sẻ.
// Không xóa phiên bản nào: khôi phục = tạo bản mới có nội dung của bản cũ.
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const EDIT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.(md|html?)$/i;
export const EDIT_MAX = 2 * 1024 * 1024;

// Built-in attribution and restore notes are stored in Vietnamese in existing histories.
export function versionAuthor(entry, __) {
  if (entry.via === 'hub' && ['Bản gốc', 'Sửa ngoài (trên máy)', 'Bạn (Hub)'].includes(entry.by)) return __(entry.by);
  return entry.by === 'Người xem' ? __("Người xem") : entry.by;
}

export function versionNote(entry, __) {
  const restored = /^Khôi phục từ bản (\d+)$/.exec(entry.note);
  return restored ? __("Khôi phục từ bản {0}", [restored[1]]) : entry.note;
}

export function versionStore(sharesDir, io = fsp) {
  const base = path.join(sharesDir, '.versions');
  const dirOf = (artifact) => {
    if (!EDIT_RE.test(artifact || '')) throw Object.assign(new Error('Chỉ file .md hoặc .html nằm thẳng trong shares/ mới có phiên bản'), { status: 400 });
    return path.join(base, artifact);
  };
  const sha = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 16);
  async function list(artifact) {
    try { return JSON.parse(await fsp.readFile(path.join(dirOf(artifact), 'index.json'), 'utf8')); } catch (e) { if (e.status) throw e; return []; }
  }
  async function writeIndex(artifact, idx) {
    const tmp = path.join(dirOf(artifact), `.index.${crypto.randomBytes(3).toString('hex')}.tmp`);
    await io.writeFile(tmp, JSON.stringify(idx, null, 1));
    await io.rename(tmp, path.join(dirOf(artifact), 'index.json'));
  }
  const fileOf = (artifact, v) => path.join(dirOf(artifact), `v${String(v).padStart(4, '0')}${path.extname(artifact).toLowerCase()}`);
  async function read(artifact, v) {
    const idx = await list(artifact);
    if (!idx.some((x) => x.v === Number(v))) throw Object.assign(new Error('Không có phiên bản này'), { status: 404 });
    return fsp.readFile(fileOf(artifact, v), 'utf8');
  }
  // Ghi nội dung mới cho artifact và thêm một phiên bản. Lần đầu: chụp bản gốc làm v1.
  async function save(artifact, text, { by = '', note = '', via = 'link' } = {}) {
    text = String(text).replace(/\r\n/g, '\n').normalize('NFC');
    if (Buffer.byteLength(text) > EDIT_MAX) throw Object.assign(new Error('Nội dung quá lớn (tối đa 2 MB)'), { status: 413 });
    const cur = path.join(sharesDir, artifact);
    await fsp.mkdir(dirOf(artifact), { recursive: true });
    const idx = await list(artifact);
    const now = await fsp.readFile(cur, 'utf8').catch(() => null);
    if (now === null) throw Object.assign(new Error('Artifact không còn'), { status: 404 });
    const add = async (t, meta) => {
      const v = (idx.at(-1)?.v || 0) + 1;
      await io.writeFile(fileOf(artifact, v), t);
      idx.push({ v, at: new Date().toISOString(), size: Buffer.byteLength(t), sha: sha(t), lines: t.split('\n').length, ...meta });
      return v;
    };
    if (!idx.length) await add(now, { by: 'Bản gốc', note: '', via: 'hub' });
    else if (idx.at(-1).sha !== sha(now)) await add(now, { by: 'Sửa ngoài (trên máy)', note: '', via: 'hub' });
    if (sha(text) === idx.at(-1).sha) { await writeIndex(artifact, idx); return { v: idx.at(-1).v, unchanged: true }; }
    const v = await add(text, { by: String(by).trim().slice(0, 60) || 'Người xem', note: String(note).trim().slice(0, 300), via });
    const tmp = `${cur}.${crypto.randomBytes(3).toString('hex')}.tmp`;
    await io.writeFile(tmp, text);
    await io.rename(tmp, cur);
    await writeIndex(artifact, idx);
    return { v };
  }
  async function restore(artifact, v) {
    const text = await read(artifact, v);
    return save(artifact, text, { by: 'Bạn (Hub)', note: `Khôi phục từ bản ${v}`, via: 'hub' });
  }
  return { list, read, save, restore };
}
