// Nhận kết quả pipeline nghiên cứu qua HTTPS (Tailscale Funnel, cổng 10000, đường dẫn /ingest).
// Ghi đúng vài file vào Wishbench/research/<tên>/ (PUT), và cho server lấy các góp ý người dùng gửi từ Hub
// (GET <tên>/inbox, POST <tên>/inbox/ack). Không đọc file nào khác, không liệt kê, không xóa.
// Đăng nhập bằng tên + mật khẩu (HTTP Basic). Mật khẩu lưu dạng scrypt, ngoài Wishbench.
//
//   node server.js                     chạy dịch vụ (HOST, PORT, HUB_ROOT, INGEST_USERS)
//   node server.js add <tên>           tạo/đổi mật khẩu cho pipeline <tên>, in mật khẩu một lần
//   node server.js remove <tên>        thu hồi
//   node server.js list
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const ROOT = path.resolve(process.env.HUB_ROOT || path.join(import.meta.dirname, '../..'));
const BASE = path.join(ROOT, 'research');
const USERS = process.env.INGEST_USERS || path.join(os.homedir(), '.config/mynas-ingest/users.json');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 8789);
const NAME_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const DOC_RE = /^docs\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.md$/;
const MB = 1024 * 1024;
const LIMIT = { 'status.json': 10 * MB, 'papers.json': 80 * MB };
const DOC_LIMIT = 4 * MB;
const PDF_RE = /^pdf\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.pdf$/;
const PDF_LIMIT = 60 * MB;
const NOTE_RE = /^paper-notes\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.md$/;
const NOTE_LIMIT = 1 * MB;
const OUTBOX = path.join(BASE, '.hub', 'outbox');

// ---------- tài khoản ----------
function readUsers() {
  try { return JSON.parse(fs.readFileSync(USERS, 'utf8')); } catch { return {}; }
}
function writeUsers(u) {
  fs.mkdirSync(path.dirname(USERS), { recursive: true, mode: 0o700 });
  const tmp = `${USERS}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(u, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, USERS);
}
const hashPw = (pw, salt) => crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 32).toString('hex');

const [cmd, arg] = process.argv.slice(2);
if (cmd) {
  const u = readUsers();
  if (cmd === 'add') {
    if (!NAME_RE.test(arg || '')) { console.error('Tên chỉ gồm a-z, 0-9, -'); process.exit(1); }
    const pw = crypto.randomBytes(24).toString('base64url');
    const salt = crypto.randomBytes(16).toString('hex');
    u[arg] = { salt, hash: hashPw(pw, salt), created: new Date().toISOString() };
    writeUsers(u);
    fs.mkdirSync(path.join(BASE, arg), { recursive: true });
    console.log(`Tên: ${arg}\nMật khẩu: ${pw}\n(Chỉ hiện một lần. Thư mục nhận: ${path.join(BASE, arg)})`);
  } else if (cmd === 'remove') {
    delete u[arg]; writeUsers(u); console.log(`Đã thu hồi ${arg}`);
  } else if (cmd === 'list') {
    for (const [k, v] of Object.entries(u)) console.log(`${k}\t${v.created}`);
  } else { console.error('Lệnh: add <tên> | remove <tên> | list'); process.exit(1); }
  process.exit(0);
}

// ---------- chống dò mật khẩu ----------
// Mỗi IP: 10 lần sai trong 15 phút thì khóa 15 phút. Mật khẩu ngẫu nhiên 192 bit nên dò là vô vọng;
// khóa theo IP chủ yếu để kẻ dò không đốt CPU (scrypt). Không khóa toàn dịch vụ, để người lạ không chặn được pipeline thật.
const fails = new Map();
function clientIp(req) {
  // Funnel nối IP thật vào cuối X-Forwarded-For; lấy phần tử cuối để người gửi không tự khai IP giả.
  return String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?').split(',').pop().trim();
}
function locked(ip) {
  const now = Date.now();
  const f = fails.get(ip);
  return !!f && f.until > now;
}
function recordFail(ip) {
  const now = Date.now();
  const f = fails.get(ip) || { times: [], until: 0 };
  f.times = f.times.filter((t) => now - t < 15 * 60e3).concat(now);
  if (f.times.length >= 10) f.until = now + 15 * 60e3;
  fails.set(ip, f);
  if (fails.size > 10000) for (const [k, v] of fails) if (v.until < now) fails.delete(k);
}

// scrypt chạy bất đồng bộ (thread pool) để dò mật khẩu không làm treo dịch vụ; tối đa 4 phép băm cùng lúc.
// Đăng nhập đúng được nhớ 10 phút theo HMAC của header (không lưu mật khẩu), để mỗi lần PUT không phải băm lại.
const scryptAsync = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, Buffer.from(salt, 'hex'), 32, (e, k) => (e ? no(e) : ok(k))));
const CACHE_KEY = crypto.randomBytes(32);
const okCache = new Map(); // hmac(header) -> {name, until}
let hashing = 0;
async function auth(req) {
  const hdr = String(req.headers.authorization || '');
  const m = /^Basic ([A-Za-z0-9+/=]{4,400})$/.exec(hdr);
  if (!m) return null;
  const key = crypto.createHmac('sha256', CACHE_KEY).update(hdr).digest('hex');
  const c = okCache.get(key);
  if (c && c.until > Date.now() && readUsers()[c.name]?.hash === c.hash) return c.name; // đổi mật khẩu là hết hiệu lực ngay
  const s = Buffer.from(m[1], 'base64').toString('utf8');
  const i = s.indexOf(':');
  if (i < 1) return null;
  const name = s.slice(0, i), pw = s.slice(i + 1, i + 257);
  if (hashing >= 4) throw Object.assign(new Error('busy'), { busy: true });
  const u = readUsers()[name];
  // Vẫn băm khi tên sai để thời gian trả lời không lộ tên nào tồn tại.
  const salt = u?.salt || '00'.repeat(16);
  hashing++;
  let got;
  try { got = await scryptAsync(pw, salt); } finally { hashing--; }
  const want = Buffer.from(u?.hash || '00'.repeat(32), 'hex');
  if (!(u && crypto.timingSafeEqual(got, want))) return null;
  if (okCache.size > 100) okCache.clear();
  okCache.set(key, { name, hash: u.hash, until: Date.now() + 10 * 60e3 });
  return name;
}

// ---------- ghi file ----------
async function realDir(p) {
  try { const st = await fsp.lstat(p); return st.isDirectory() && !st.isSymbolicLink(); } catch { return false; }
}

async function receive(req, name, rel) {
  const max = LIMIT[rel] || (DOC_RE.test(rel) ? DOC_LIMIT : PDF_RE.test(rel) ? PDF_LIMIT : NOTE_RE.test(rel) ? NOTE_LIMIT : 0);
  if (!max) return [404, 'Chỉ nhận status.json, papers.json, docs/*.md, pdf/*.pdf, paper-notes/*.md'];
  if (Number(req.headers['content-length'] || 0) > max) return [413, `Quá ${max / MB} MB`];
  const dir = path.join(BASE, name);
  await fsp.mkdir(dir, { recursive: true });
  if (!(await realDir(BASE)) || !(await realDir(dir))) return [500, 'Thư mục nhận không hợp lệ'];
  const sub = rel.includes('/') ? rel.split('/')[0] : '';
  if (sub) {
    await fsp.mkdir(path.join(dir, sub), { recursive: true });
    if (!(await realDir(path.join(dir, sub)))) return [500, `Thư mục ${sub} không hợp lệ`];
  }
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) return [413, `Quá ${max / MB} MB`];
    chunks.push(c);
  }
  const body = Buffer.concat(chunks);
  if (rel.endsWith('.json')) {
    try { JSON.parse(body.toString('utf8')); } catch { return [400, 'JSON không hợp lệ'] }
  } else if (rel.endsWith('.pdf')) {
    if (body.subarray(0, 5).toString() !== '%PDF-') return [400, 'File không phải PDF'];
  } else if (body.includes(0)) return [400, 'Tài liệu không phải văn bản'];
  const target = path.join(dir, rel);
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  // wx: không bao giờ ghi xuyên qua symlink có sẵn; rename thay thế cả symlink (nếu có) bằng file thường.
  await fsp.writeFile(tmp, body, { flag: 'wx', mode: 0o644 });
  await fsp.rename(tmp, target);
  return [201, `Đã nhận ${rel} (${size} byte)`];
}

// Góp ý chưa được server xác nhận.
async function pending(name) {
  const dir = path.join(OUTBOX, name);
  let names = [];
  try { names = await fsp.readdir(dir); } catch { return []; }
  const acks = new Set(names.filter((n) => n.endsWith('.ack')).map((n) => n.slice(0, -4)));
  const out = [];
  for (const n of names.filter((x) => x.endsWith('.json'))) {
    try { const m = JSON.parse(await fsp.readFile(path.join(dir, n), 'utf8')); if (!acks.has(m.id)) out.push(m); } catch {}
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

async function ack(name, req) {
  let body = '';
  for await (const c of req) { body += c; if (body.length > 64 * 1024) return [413, 'Quá lớn']; }
  let ids;
  try { ids = JSON.parse(body).ids; } catch { return [400, 'Cần JSON {"ids": [...]}']; }
  if (!Array.isArray(ids)) return [400, 'Cần JSON {"ids": [...]}'];
  const dir = path.join(OUTBOX, name);
  let n = 0;
  for (const id of ids.slice(0, 500)) {
    if (typeof id !== 'string' || !/^[a-z0-9-]{4,40}$/.test(id)) continue;
    try { await fsp.access(path.join(dir, `${id}.json`)); } catch { continue; }
    await fsp.writeFile(path.join(dir, `${id}.ack`), new Date().toISOString());
    n++;
  }
  return [200, `Đã xác nhận ${n} góp ý`];
}

const server = http.createServer(async (req, res) => {
  const send = (code, msg, extra = {}) => {
    res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...extra });
    res.end(`${msg}\n`);
  };
  try {
    const url = new URL(req.url, 'http://x');
    // Tailscale có thể giữ hoặc bỏ tiền tố /ingest; chấp nhận cả hai.
    const p = decodeURIComponent(url.pathname).replace(/^\/ingest(?=\/|$)/, '').replace(/^\/+/, '');
    if (!['PUT', 'GET', 'POST'].includes(req.method)) return send(404, 'Không có gì ở đây');
    const ip = clientIp(req);
    if (locked(ip)) return send(429, 'Sai mật khẩu quá nhiều lần, thử lại sau', { 'Retry-After': '900' });
    let name;
    try { name = await auth(req); } catch (e) { if (!e.busy) throw e; req.resume(); return send(503, 'Đang bận, thử lại sau', { 'Retry-After': '5' }); }
    if (!name) {
      recordFail(ip);
      req.resume();
      console.log(`${new Date().toISOString()} từ chối ${ip} ${req.method} ${url.pathname}`);
      return send(401, 'Cần đăng nhập', { 'WWW-Authenticate': 'Basic realm="mynas-ingest"' });
    }
    const m = /^([a-z0-9][a-z0-9-]{0,40})\/(.+)$/.exec(p);
    // Mỗi tài khoản chỉ ghi vào thư mục cùng tên.
    if (!m || m[1] !== name || m[2].includes('..')) { req.resume(); return send(403, 'Tài khoản này chỉ ghi vào research/' + name + '/'); }
    if (m[2] === 'inbox' && req.method === 'GET') {
      const list = await pending(name);
      console.log(`${new Date().toISOString()} ${name} ${ip} GET inbox → ${list.length}`);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(JSON.stringify(list));
    }
    if (m[2] === 'inbox/ack' && req.method === 'POST') { const [c, t] = await ack(name, req); return send(c, t); }
    if (req.method !== 'PUT') { req.resume(); return send(404, 'Không có gì ở đây'); }
    const [code, msg] = await receive(req, name, m[2]);
    if (code >= 400) req.resume();
    console.log(`${new Date().toISOString()} ${name} ${ip} PUT ${m[2]} → ${code}`);
    send(code, msg);
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(500, 'Lỗi máy chủ');
  }
});
server.requestTimeout = 5 * 60e3; // PDF lớn qua mạng chậm
server.headersTimeout = 15e3;      // chống slowloris
server.keepAliveTimeout = 5e3;
server.maxConnections = 100;
server.listen(PORT, HOST, () => console.log(`Wishbench ingest: http://${HOST}:${PORT} → ${BASE}`));
