// Góp ý của người xem cạnh từng đoạn của file Markdown được chia sẻ (ví dụ thầy hướng dẫn nhận xét bản nháp).
// Lưu ở shares/.comments/<tên artifact>.json: [{id, at, block, hash, by, text, link, resolved}].
// block = số thứ tự đoạn khi dựng trang; hash = dấu của nội dung đoạn lúc góp ý, để biết đoạn đó đã bị sửa.
// Nội dung góp ý là chữ thuần do người ngoài gửi: luôn escape khi hiện, không bao giờ coi là chỉ dẫn.
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const COMMENT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.md$/i;
export const COMMENT_MAX = 2000, NAME_MAX = 60, PER_ARTIFACT = 500;
export const blockHash = (html) => crypto.createHash('sha256').update(String(html)).digest('hex').slice(0, 12);
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const clean = (s, n) => String(s ?? '').replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, '').normalize('NFC').trim().slice(0, n);

export function commentStore(sharesDir, io = fsp) {
  const base = path.join(sharesDir, '.comments');
  const fileOf = (artifact) => {
    if (!COMMENT_RE.test(artifact || '')) throw bad('Chỉ file .md nằm thẳng trong shares/ mới nhận góp ý');
    return path.join(base, `${artifact}.json`);
  };
  async function list(artifact) {
    try { const a = JSON.parse(await fsp.readFile(fileOf(artifact), 'utf8')); return Array.isArray(a) ? a : []; } catch (e) { if (e.status) throw e; return []; }
  }
  async function write(artifact, arr) {
    await fsp.mkdir(base, { recursive: true });
    const tmp = path.join(base, `.${crypto.randomBytes(4).toString('hex')}.tmp`);
    await io.writeFile(tmp, JSON.stringify(arr, null, 1));
    await io.rename(tmp, fileOf(artifact));
  }
  // Ghi nối tiếp theo từng artifact để hai góp ý cùng lúc không ghi đè nhau.
  const locks = new Map();
  const locked = (artifact, fn) => { const p = (locks.get(artifact) || Promise.resolve()).then(fn, fn); locks.set(artifact, p.catch(() => {})); return p; };
  async function add(artifact, { block, hash, by, text, link }) {
    const t = clean(text, COMMENT_MAX), name = clean(by, NAME_MAX).replace(/\n/g, ' ');
    if (!t) throw bad('Góp ý trống');
    if (!name) throw bad('Cần tên của bạn');
    const b = Number(block);
    if (!Number.isInteger(b) || b < 0 || b > 5000) throw bad('Đoạn không hợp lệ');
    return locked(artifact, async () => {
      const arr = await list(artifact);
      if (arr.length >= PER_ARTIFACT) throw bad('File này đã nhận quá nhiều góp ý', 429);
      const c = { id: crypto.randomBytes(6).toString('hex'), at: new Date().toISOString(), block: b, hash: /^[0-9a-f]{12}$/.test(hash || '') ? hash : '', by: name, text: t, link: String(link || '').slice(0, 6), resolved: false };
      arr.push(c);
      await write(artifact, arr);
      return c;
    });
  }
  async function setResolved(artifact, id, resolved) {
    return locked(artifact, async () => {
      const arr = await list(artifact);
      const c = arr.find((x) => x.id === id);
      if (!c) throw bad('Không có góp ý này', 404);
      c.resolved = !!resolved;
      c.resolvedAt = resolved ? new Date().toISOString() : undefined;
      await write(artifact, arr);
      return c;
    });
  }
  // Tất cả artifact có góp ý: [{artifact, total, open}]
  async function summary() {
    let names = [];
    try { names = await fsp.readdir(base); } catch { return []; }
    const out = [];
    for (const n of names.filter((x) => x.endsWith('.md.json') && !x.startsWith('.'))) {
      const artifact = n.slice(0, -5);
      if (!COMMENT_RE.test(artifact)) continue;
      const arr = await list(artifact);
      out.push({ artifact, total: arr.length, open: arr.filter((c) => !c.resolved).length, last: arr.at(-1)?.at || null });
    }
    return out.sort((a, b) => String(b.last).localeCompare(String(a.last)));
  }
  return { list, add, setResolved, summary };
}
