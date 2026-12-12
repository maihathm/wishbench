// Quản lý link chia sẻ artifact. Dùng chung cho share-service và Wishbench.
// Trạng thái lưu ở Wishbench/.share/ (links.json, views.json, access.log, secret).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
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
  if (!fs.existsSync(SECRET)) {
    const tmp = `${SECRET}.${crypto.randomUUID()}.tmp`;
    try {
      fs.writeFileSync(tmp, crypto.randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
      try { fs.linkSync(tmp, SECRET); }
      catch (e) {
        if (!['ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'ENOSYS'].includes(e.code)) throw e;
        fs.copyFileSync(tmp, SECRET, fs.constants.COPYFILE_EXCL);
      }
    } catch (e) { if (e.code !== 'EEXIST') throw e; }
    finally { fs.rmSync(tmp, { force: true }); }
  }
  const secret = fs.readFileSync(SECRET, 'utf8').trim();
  if (!secret) throw new Error('Khóa ký link chia sẻ trống');

  // Chưa có file thì là danh sách rỗng; file hỏng thì báo lỗi, không coi là rỗng (ghi đè sẽ mất hết link và việc thu hồi).
  const parseLinks = (text) => { const a = JSON.parse(text); if (!Array.isArray(a)) throw new Error('links.json không phải danh sách'); return a; };
  const VIEWS = path.join(STATE, 'views.json');
  const parseViews = text => {
    const views = JSON.parse(text);
    if (!views || typeof views !== 'object' || Array.isArray(views)) throw new Error('views.json không hợp lệ');
    return views;
  };
  function read(file, parse, empty) {
    try { return parse(fs.readFileSync(file, 'utf8')); }
    catch (e) { if (e.code === 'ENOENT') return empty; throw e; }
  }
  function withViews(link, views) {
    const extra = views[link.token];
    return extra ? { ...link, views: (link.views || 0) + extra.count, lastView: extra.lastView } : link;
  }
  async function load() {
    async function loadFile(file, parse, empty) {
      try { return parse(await fsp.readFile(file, 'utf8')); }
      catch (e) { if (e.code === 'ENOENT') return empty; throw e; }
    }
    const [links, views] = await Promise.all([loadFile(LINKS, parseLinks, []), loadFile(VIEWS, parseViews, {})]);
    return links.map(link => withViews(link, views));
  }
  // The Hub owns link metadata. The visitor service only writes its counters.
  // Older installations already have a baseline count in links.json.
  function mutate(fn) {
    const links = read(LINKS, parseLinks, []);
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
    if (l.expires && Date.parse(l.expires) <= Date.now()) return 'expired';
    if (l.maxViews && l.views >= l.maxViews) return 'used-up';
    return 'active';
  }

  function countViewOnce(token) {
    const link = read(LINKS, parseLinks, []).find(l => l.token === token);
    if (!link) return 'missing';
    const views = read(VIEWS, parseViews, {});
    const state = linkState(withViews(link, views));
    if (state !== 'active') return state;
    // Admission and increment are synchronous within the visitor service.
    views[token] = { count: (views[token]?.count || 0) + 1, lastView: new Date().toISOString() };
    const tmp = `${VIEWS}.${crypto.randomUUID()}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(views), { mode: 0o600 });
      fs.renameSync(tmp, VIEWS);
    } catch (error) {
      fs.rmSync(tmp, { force: true });
      throw error;
    }
    return 'active';
  }

  async function countView(token) {
    for (let attempt = 0; ; attempt++) {
      try { return countViewOnce(token); }
      catch (error) {
        // NTFS can deny replacement while a reader holds the destination open.
        if (error.syscall !== 'rename' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 5) throw error;
        // Yield so readers can close. Retry admission against the latest committed counters.
        await delay(10 * 2 ** attempt);
      }
    }
  }

  // Khóa ngắn hạn cho nội dung trong iframe (không cần cookie, sống 10 phút).
  function rawKey(token, ttl = 600) {
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const sig = crypto.createHmac('sha256', secret).update(`${token}.${exp}`).digest('base64url').slice(0, 32);
    return `${exp}.${sig}`;
  }
  function checkSignature(payload, value, length) {
    const [exp, sig] = String(value || '').split('.');
    if (!/^\d+$/.test(exp) || !sig || Number(exp) <= Date.now() / 1000) return false;
    const want = crypto.createHmac('sha256', secret).update(`${payload}.${exp}`).digest('base64url').slice(0, length);
    const received = Buffer.from(sig);
    return received.length === want.length && crypto.timingSafeEqual(received, Buffer.from(want));
  }
  const checkRawKey = (token, key) => checkSignature(token, key, 32);
  // Cookie đã nhập mật khẩu cho một link (12 giờ).
  function authCookie(token) {
    const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
    const sig = crypto.createHmac('sha256', secret).update(`auth.${token}.${exp}`).digest('base64url');
    return `${exp}.${sig}`;
  }
  const checkAuthCookie = (token, value) => checkSignature('auth.' + token, value);

  // Nhật ký giới hạn ~5 MB: quá thì đổi sang access.log.1 (giữ một bản cũ), tránh bị spam làm đầy ổ.
  const LOG_MAX = 5 * 1024 * 1024;
  async function logAccess(entry) {
    const line = [new Date().toISOString(), entry.token?.slice(0, 6) || '-', entry.result, entry.ip || '-', (entry.ua || '-').slice(0, 80), entry.title || ''].join(' | ');
    const st = await fsp.stat(ACCESS).catch(() => null);
    if (st && st.size > LOG_MAX) await fsp.rename(ACCESS, `${ACCESS}.1`).catch(() => {});
    await fsp.appendFile(ACCESS, line.replace(/[\r\n]/g, ' ') + '\n', { mode: 0o600 });
  }
  async function readAccess(limit = 100) {
    let fh;
    try {
      // Chỉ đọc phần cuối file.
      fh = await fsp.open(ACCESS, 'r');
      const { size } = await fh.stat();
      const len = Math.min(size, 256 * 1024);
      const buf = Buffer.alloc(len);
      await fh.read(buf, 0, len, size - len);
      return buf.toString('utf8').trim().split('\n').slice(size > len ? 1 : 0).slice(-limit).reverse().map((l) => {
        const [ts, token, result, ip, ua, ...title] = l.split(' | ');
        return { ts, token, result, ip, ua, title: title.join(' | ') };
      });
    } catch { return []; }
    finally { await fh?.close(); }
  }

  return { SHARES, load, resolveArtifact, servable, listArtifacts, createLink, revokeLink, linkState, countView, checkPassword, rawKey, checkRawKey, authCookie, checkAuthCookie, logAccess, readAccess };
}
