// Đăng nhập bằng mật khẩu cho Wishbench: người dùng, phiên, giới hạn thử sai, mã thiết lập lần đầu.
// Dùng chung cho server.js và tools/hub-user.mjs (cùng file, cùng cách ghi).
import path from 'node:path';
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { CONFIG_DIR, secureJson } from './secure-json.mjs';

const scrypt = promisify(crypto.scrypt);
export const usersFile = () => process.env.HUB_USERS || path.join(CONFIG_DIR, 'users.json');
export const sessionsFile = () => process.env.HUB_SESSIONS || path.join(CONFIG_DIR, 'sessions.json');
export const USER_RE = /^[a-z0-9][a-z0-9._-]{0,31}$/;
export const MIN_PASSWORD = 8;
export const ROLES = ['owner', 'member'];
const SC = { N: 16384, r: 8, p: 1, len: 32 };
const DAY = 86400e3;
export const SESSION_IDLE_MS = 30 * DAY;
export const SESSION_MAX_MS = 90 * DAY;

export function checkName(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!USER_RE.test(n)) throw Object.assign(new Error('Tên đăng nhập: 1–32 ký tự a-z, 0-9, dấu chấm, gạch nối, gạch dưới'), { status: 400 });
  return n;
}
export function checkPassword(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD || pw.length > 1024) throw Object.assign(new Error(`Mật khẩu cần ít nhất ${MIN_PASSWORD} ký tự`), { status: 400 });
  return pw;
}

// ---------- băm mật khẩu ----------
export async function hashPassword(pw) {
  const salt = crypto.randomBytes(32);
  const key = await scrypt(String(pw).normalize('NFC'), salt, SC.len, { N: SC.N, r: SC.r, p: SC.p });
  return `scrypt$${SC.N}$${SC.r}$${SC.p}$${salt.toString('base64url')}$${key.toString('hex')}`;
}
let dummyHash = null;
export async function verifyPassword(pw, hash) {
  // Người dùng không tồn tại vẫn chạy scrypt để thời gian trả lời gần như nhau.
  if (!hash) { dummyHash ||= await hashPassword(crypto.randomBytes(12).toString('hex')); hash = dummyHash; pw = `${pw}\0x`; }
  const m = /^scrypt\$(\d+)\$(\d+)\$(\d+)\$([A-Za-z0-9_-]+)\$([0-9a-f]+)$/.exec(String(hash));
  if (!m) return false;
  const [N, r, p] = [+m[1], +m[2], +m[3]];
  if (N > 1 << 20 || r > 32 || p > 16) return false;
  const want = Buffer.from(m[5], 'hex');
  const got = await scrypt(String(pw).normalize('NFC'), Buffer.from(m[4], 'base64url'), want.length, { N, r, p, maxmem: 256 * N * r + 1024 * 1024 });
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// ---------- người dùng ----------
export function userStore(file = usersFile()) {
  const db = secureJson(file, { users: [], removed: [] });
  const pub = (u) => ({ name: u.name, role: u.role, created: u.created || null });
  return {
    file,
    async list() { return (await db.read()).users.map(pub); },
    async get(name) { const u = (await db.read()).users.find((x) => x.name === name); return u ? pub(u) : null; },
    async count() { return (await db.read()).users.length; },
    async hasOwner() { return (await db.read()).users.some((u) => u.role === 'owner'); },
    async add({ name, role = 'member', password }) {
      name = checkName(name);
      if (!ROLES.includes(role)) throw Object.assign(new Error('Vai trò không hợp lệ'), { status: 400 });
      const hash = await hashPassword(checkPassword(password));
      return db.update((d) => {
        if (d.users.some((u) => u.name === name)) throw Object.assign(new Error('Tên đăng nhập đã có'), { status: 409 });
        const u = { name, role, hash, created: new Date().toISOString() };
        d.users.push(u);
        return pub(u);
      });
    },
    // Chỉ tạo chủ khi chưa có ai (luồng thiết lập lần đầu); kiểm tra trong cùng lần ghi để không có hai chủ cùng lúc.
    async addFirstOwner({ name, password }) {
      name = checkName(name);
      const hash = await hashPassword(checkPassword(password));
      return db.update((d) => {
        if (d.users.some((u) => u.role === 'owner')) throw Object.assign(new Error('Đã có tài khoản chủ, hãy đăng nhập'), { status: 409 });
        if (d.users.some((u) => u.name === name)) throw Object.assign(new Error('Tên đăng nhập đã có'), { status: 409 });
        const u = { name, role: 'owner', hash, created: new Date().toISOString() };
        d.users.push(u);
        return pub(u);
      });
    },
    async setPassword(name, password) {
      const hash = await hashPassword(checkPassword(password));
      return db.update((d) => {
        const u = d.users.find((x) => x.name === name);
        if (!u) throw Object.assign(new Error('Không có người dùng này'), { status: 404 });
        u.hash = hash; u.changed = new Date().toISOString();
      });
    },
    // Không xóa hẳn: chuyển sang mảng removed (bỏ mã băm). Không bao giờ bỏ chủ cuối cùng.
    async remove(name) {
      return db.update((d) => {
        const i = d.users.findIndex((x) => x.name === name);
        if (i < 0) throw Object.assign(new Error('Không có người dùng này'), { status: 404 });
        const u = d.users[i];
        if (u.role === 'owner' && d.users.filter((x) => x.role === 'owner').length === 1) throw Object.assign(new Error('Không bỏ được chủ cuối cùng'), { status: 400 });
        d.users.splice(i, 1);
        (d.removed ||= []).push({ name: u.name, role: u.role, created: u.created, removed: new Date().toISOString() });
      });
    },
    // Trả về người dùng nếu đúng mật khẩu, ngược lại null. Luôn chạy scrypt.
    async verify(name, password) {
      const u = (await db.read()).users.find((x) => x.name === String(name || '').trim().toLowerCase());
      const ok = await verifyPassword(String(password ?? ''), u?.hash);
      return ok && u ? pub(u) : null;
    },
  };
}

// ---------- phiên đăng nhập ----------
// Chỉ lưu sha256(token). Hết hạn trượt 30 ngày, tối đa 90 ngày kể từ lúc đăng nhập.
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
export function sessionStore(file = sessionsFile()) {
  const db = secureJson(file, { sessions: [] });
  const alive = (s, now) => now - Date.parse(s.seen) < SESSION_IDLE_MS && now - Date.parse(s.created) < SESSION_MAX_MS;
  return {
    file,
    async create(user) {
      const token = crypto.randomBytes(32).toString('base64url');
      const now = Date.now(), iso = new Date(now).toISOString();
      await db.update((d) => { d.sessions = d.sessions.filter((s) => alive(s, now)); d.sessions.push({ id: sha(token), user, created: iso, seen: iso }); });
      return token;
    },
    async lookup(token) {
      if (!token || typeof token !== 'string' || token.length > 100) return null;
      const id = sha(token), now = Date.now();
      const s = (await db.read()).sessions.find((x) => x.id === id);
      if (!s || !alive(s, now)) return null;
      // Gia hạn trượt, ghi tối đa mỗi giờ một lần.
      if (now - Date.parse(s.seen) > 3600e3) db.update((d) => { const x = d.sessions.find((y) => y.id === id); if (x) x.seen = new Date(now).toISOString(); }).catch(() => {});
      return { user: s.user, created: s.created };
    },
    async destroy(token) { const id = sha(token); await db.update((d) => { d.sessions = d.sessions.filter((s) => s.id !== id); }); },
    async destroyUser(user, keepToken = null) {
      const keep = keepToken ? sha(keepToken) : null;
      await db.update((d) => { d.sessions = d.sessions.filter((s) => s.user !== user || s.id === keep); });
    },
  };
}

// ---------- giới hạn thử sai (trong bộ nhớ) ----------
export function failLimiter({ max = 5, lockMs = 15 * 60e3 } = {}) {
  const m = new Map(); // key -> { n, until, last }
  const get = (k) => { const x = m.get(k); if (x && x.until && Date.now() > x.until) { m.delete(k); return null; } if (x && !x.until && Date.now() - x.last > lockMs) { m.delete(k); return null; } return x; };
  return {
    locked: (...keys) => keys.some((k) => get(k)?.until > Date.now()),
    fail: (...keys) => { for (const k of keys) { const x = get(k) || { n: 0, until: 0, last: 0 }; x.n++; x.last = Date.now(); if (x.n >= max) x.until = Date.now() + lockMs; m.set(k, x); if (m.size > 10000) m.delete(m.keys().next().value); } },
    reset: (...keys) => { for (const k of keys) m.delete(k); },
  };
}

// ---------- mã thiết lập lần đầu: 8 ký tự base32 ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newSetupCode() {
  return [...crypto.randomBytes(8)].map((b) => B32[b & 31]).join('');
}
export function sameCode(a, b) {
  const x = Buffer.from(String(a || '').trim().toUpperCase()), y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch {} }
  }
  return out;
}
