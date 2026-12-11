// Quản lý link chia sẻ artifact. Dùng chung cho share-service và Wishbench.
// Trạng thái lưu ở Wishbench/.share/ (links.json, access.log, secret).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { EDIT_RE } from './versions.js';
import { COMMENT_RE } from './comments.js';

export function shareStore(root) {
  const SHARES = path.join(root, 'shares');
  const STATE = path.join(root, '.share');
  const LINKS = path.join(STATE, 'links.json');
  const ACCESS = path.join(STATE, 'access.log');
  const SECRET = path.join(STATE, 'secret');
  fs.mkdirSync(SHARES, { recursive: true });
  fs.mkdirSync(STATE, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(SECRET)) fs.writeFileSync(SECRET, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  const secret = fs.readFileSync(SECRET, 'utf8').trim();

  // Chưa có file thì là danh sách rỗng; file hỏng thì báo lỗi, không coi là rỗng (ghi đè sẽ mất hết link và việc thu hồi).
  const parseLinks = (text) => { const a = JSON.parse(text); if (!Array.isArray(a)) throw new Error('links.json không phải danh sách'); return a; };
  async function load() {
    try { return parseLinks(await fsp.readFile(LINKS, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  }
  async function save(links) {
    const tmp = `${LINKS}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(links, null, 2), { mode: 0o600 });
    await fsp.rename(tmp, LINKS);
  }
  // Đọc–sửa–ghi links.json KHÔNG có await ở giữa: Hub (tạo/thu hồi) và share service (đếm lượt xem)
  // cùng ghi file này; làm đồng bộ để lượt xem không ghi đè mất việc thu hồi link vừa xảy ra.
  function mutate(fn) {
    let links = [];
    try { links = parseLinks(fs.readFileSync(LINKS, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const out = fn(links);
    const tmp = `${LINKS}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(links, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, LINKS);
    return out;
  }

  // Đường dẫn artifact phải nằm trong shares/ và là .html, .md, .pdf hoặc thư mục có index.html.
  function resolveArtifact(rel) {
    const p = path.resolve(SHARES, rel || '');
    if (!p.startsWith(SHARES + path.sep)) return null;
    if (path.basename(p).startsWith('.')) return null;
    return p;
  }

  // File thật để phục vụ, hoặc null. Không đi qua symlink ra ngoài artifact, không phục vụ file/thư mục ẩn:
  // agent ghi được vào shares/, nên một symlink trỏ tới private/ không được thành link công khai.
  async function servable(artifact, rel = '') {
    const base = resolveArtifact(artifact);
    if (!base) return null;
    const file = rel ? path.resolve(base, rel) : base;
    if (file !== base && !file.startsWith(base + path.sep)) return null;
    try {
      const [root, realBase, real] = await Promise.all([SHARES, base, file].map((p) => fsp.realpath(p)));
      if (!realBase.startsWith(root + path.sep) || (real !== realBase && !real.startsWith(realBase + path.sep))) return null;
      if ([path.relative(SHARES, file), path.relative(root, real)].some((r) => r.split(path.sep).some((s) => s.startsWith('.')))) return null;
      return real;
    } catch { return null; }
  }

  async function listArtifacts() {
    const out = [];
    for (const d of await fsp.readdir(SHARES, { withFileTypes: true })) {
      if (d.name.startsWith('.')) continue;
      const full = path.join(SHARES, d.name);
      if (d.isFile() && /\.(html?|md|pdf)$/i.test(d.name)) {
        const st = await fsp.stat(full);
        const ext = path.extname(d.name).toLowerCase();
        out.push({ path: d.name, kind: ext === '.md' ? 'md' : ext === '.pdf' ? 'pdf' : 'html', size: st.size, mtime: st.mtime.toISOString() });
      } else if (d.isDirectory() && fs.existsSync(path.join(full, 'index.html'))) {
        const st = await fsp.stat(path.join(full, 'index.html'));
        out.push({ path: d.name, kind: 'folder', size: st.size, mtime: st.mtime.toISOString() });
      }
    }
    return out.sort((a, b) => b.mtime.localeCompare(a.mtime));
  }

  function hashPassword(pw) {
    const salt = crypto.randomBytes(16).toString('hex');
    return `${salt}:${crypto.scryptSync(pw, salt, 32).toString('hex')}`;
  }
  // scrypt bất đồng bộ (chạy ở thread pool): dò mật khẩu dồn dập không làm treo cả service.
  async function checkPassword(stored, pw) {
    const [salt, hash] = String(stored).split(':');
    if (!salt || !hash) return false;
    const got = await new Promise((ok, no) => crypto.scrypt(String(pw).slice(0, 256), salt, 32, (e, k) => (e ? no(e) : ok(k))));
    return crypto.timingSafeEqual(got, Buffer.from(hash, 'hex'));
  }

  async function createLink({ artifact, title = '', expiresDays = 7, password = '', maxViews = null, editable = false, comments = false }) {
    const p = resolveArtifact(artifact);
    if (!p || !fs.existsSync(p)) throw Object.assign(new Error('Không tìm thấy artifact trong shares/'), { status: 400 });
    // Cho người xem sửa: chỉ file .md/.html nằm thẳng trong shares/, và bắt buộc có mật khẩu.
    if (editable && !EDIT_RE.test(artifact)) throw Object.assign(new Error('Chỉ cho sửa được file .md hoặc .html'), { status: 400 });
    if (editable && !password) throw Object.assign(new Error('Link cho phép sửa cần đặt mật khẩu'), { status: 400 });
    // Góp ý cạnh đoạn văn: chỉ file .md, và bắt buộc có mật khẩu (form mở ra internet, không để người lạ spam).
    if (comments && !COMMENT_RE.test(artifact)) throw Object.assign(new Error('Chỉ nhận góp ý trên file .md'), { status: 400 });
    if (comments && !password) throw Object.assign(new Error('Link cho góp ý cần đặt mật khẩu'), { status: 400 });
    const days = Number(expiresDays);
    const link = {
      token: crypto.randomBytes(18).toString('base64url'),
      artifact,
      title: String(title || artifact).slice(0, 120),
      created: new Date().toISOString(),
      expires: days > 0 ? new Date(Date.now() + days * 86400000).toISOString() : null,
      password: password ? hashPassword(String(password)) : null,
      maxViews: Number(maxViews) > 0 ? Number(maxViews) : null,
      editable: !!editable,
      comments: !!comments,
      views: 0,
      revoked: false,
    };
    mutate((links) => links.push(link));
    return link;
  }

  async function revokeLink(token) {
    return mutate((links) => {
      const l = links.find((x) => x.token === token);
      if (!l) throw Object.assign(new Error('Không tìm thấy link'), { status: 404 });
      l.revoked = true;
      l.revokedAt = new Date().toISOString();
      return l;
    });
  }

  function linkState(l) {
    if (!l) return 'missing';
    if (l.revoked) return 'revoked';
    if (l.expires && new Date(l.expires) < new Date()) return 'expired';
    if (l.maxViews && l.views >= l.maxViews) return 'used-up';
    return 'active';
  }

  async function countView(token) {
    mutate((links) => {
      const l = links.find((x) => x.token === token);
      if (l) { l.views = (l.views || 0) + 1; l.lastView = new Date().toISOString(); }
    });
  }

  // Khóa ngắn hạn cho nội dung trong iframe (không cần cookie, sống 10 phút).
  function rawKey(token, ttl = 600) {
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const sig = crypto.createHmac('sha256', secret).update(`${token}.${exp}`).digest('base64url').slice(0, 32);
    return `${exp}.${sig}`;
  }
  function checkRawKey(token, key) {
    const [exp, sig] = String(key || '').split('.');
    if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
    const want = crypto.createHmac('sha256', secret).update(`${token}.${exp}`).digest('base64url').slice(0, 32);
    return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
  }
  // Cookie đã nhập mật khẩu cho một link (12 giờ).
  function authCookie(token) {
    const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
    const sig = crypto.createHmac('sha256', secret).update(`auth.${token}.${exp}`).digest('base64url');
    return `${exp}.${sig}`;
  }
  function checkAuthCookie(token, val) {
    const [exp, sig] = String(val || '').split('.');
    if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
    const want = crypto.createHmac('sha256', secret).update(`auth.${token}.${exp}`).digest('base64url');
    return sig.length === want.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want));
  }

  // Nhật ký giới hạn ~5 MB: quá thì đổi sang access.log.1 (giữ một bản cũ), tránh bị spam làm đầy ổ.
  const LOG_MAX = 5 * 1024 * 1024;
  async function logAccess(entry) {
    const line = [new Date().toISOString(), entry.token?.slice(0, 6) || '-', entry.result, entry.ip || '-', (entry.ua || '-').slice(0, 80), entry.title || ''].join(' | ');
    const st = await fsp.stat(ACCESS).catch(() => null);
    if (st && st.size > LOG_MAX) await fsp.rename(ACCESS, `${ACCESS}.1`).catch(() => {});
    await fsp.appendFile(ACCESS, line.replace(/[\r\n]/g, ' ') + '\n', { mode: 0o600 });
  }
  async function readAccess(limit = 100) {
    try {
      // Chỉ đọc phần cuối file.
      const fh = await fsp.open(ACCESS, 'r');
      const { size } = await fh.stat();
      const len = Math.min(size, 256 * 1024);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, size - len);
      await fh.close();
      return buf.toString('utf8').trim().split('\n').slice(size > len ? 1 : 0).slice(-limit).reverse().map((l) => {
        const [ts, token, result, ip, ua, ...title] = l.split(' | ');
        return { ts, token, result, ip, ua, title: title.join(' | ') };
      });
    } catch { return []; }
  }

  return { SHARES, load, save, resolveArtifact, servable, listArtifacts, createLink, revokeLink, linkState, countView, checkPassword, rawKey, checkRawKey, authCookie, checkAuthCookie, logAccess, readAccess };
}
