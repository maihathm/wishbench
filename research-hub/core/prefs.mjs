// Tùy chọn giao diện theo từng người dùng: ~/.config/mynas-hub/prefs/<người dùng>.json (HUB_PREFS_DIR),
// ảnh nền ở <người dùng>-bg.<png|jpg|webp> cùng thư mục. Quyền 600, thư mục 700, ngoài Wishbench (agent không đọc/sửa được).
// Không xóa file: ảnh nền cũ được đổi tên thành <tên>.removed-<thời điểm>.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { CONFIG_DIR, writeSecure } from './secure-json.mjs';

export const prefsDir = () => process.env.HUB_PREFS_DIR || path.join(CONFIG_DIR, 'prefs');
export const THEMES = ['system', 'light', 'dark'];
export const ACCENTS = ['blue', 'violet', 'green', 'orange', 'pink', 'teal'];
export const BG_PRESETS = ['aurora', 'dusk', 'meadow', 'sand', 'ocean', 'graphite'];
export const DENSITIES = ['comfortable', 'compact'];
export const BG_MAX = 5 * 1024 * 1024;
export const IMG_TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };
const HEX_RE = /^#[0-9a-f]{6}$/i;
export const LANGS = ['en', 'vi', 'zh-CN', 'ja', 'ko', 'es'];
export const DEFAULTS = Object.freeze({ theme: 'system', accent: 'blue', density: 'comfortable', lang: null, bg: { kind: 'none', preset: 'aurora', dim: 50, blur: 8, image: null } });
const bad = (m) => Object.assign(new Error(m), { status: 400 });
const clampInt = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

// Tên file an toàn cho mọi kiểu danh tính (tên đăng nhập, email Tailscale…).
export function userKey(name) {
  const n = String(name || '').toLowerCase();
  return /^[a-z0-9][a-z0-9_-]{0,63}$/.test(n) ? n : `u-${crypto.createHash('sha256').update(n).digest('hex').slice(0, 32)}`;
}

/** Nhận dạng ảnh theo magic bytes (không tin đuôi file hay Content-Type). */
export function imageExt(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.subarray(1, 4).toString('latin1') === 'PNG' && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

/** Gộp bản vá vào bản cũ, kiểm tra từng trường. Ảnh nền chỉ đổi được qua upload/remove. */
export function normalize(cur, patch = {}) {
  const out = structuredClone(cur);
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw bad('Tùy chọn phải là object');
  if ('checklistDismissed' in patch) {
    if (typeof patch.checklistDismissed !== 'boolean') throw bad('Danh sách bắt đầu không hợp lệ');
    out.checklistDismissed = patch.checklistDismissed;
  }
  if ('seenVersion' in patch) {
    if (typeof patch.seenVersion !== 'string' || !/^[0-9A-Za-z.+-]{1,80}$/.test(patch.seenVersion)) throw bad('Phiên bản không hợp lệ');
    out.seenVersion = patch.seenVersion;
  }
  if ('theme' in patch) { if (!THEMES.includes(patch.theme)) throw bad('Giao diện: system | light | dark'); out.theme = patch.theme; }
  if ('accent' in patch) {
    const a = String(patch.accent || '');
    if (!ACCENTS.includes(a) && !HEX_RE.test(a)) throw bad(`Màu nhấn: ${ACCENTS.join(', ')} hoặc mã #rrggbb`);
    out.accent = a.toLowerCase();
  }
  if ('lang' in patch) { if (patch.lang !== null && !LANGS.includes(patch.lang)) throw bad(`Ngôn ngữ: ${LANGS.join(' | ')}`); out.lang = patch.lang || null; }
  if ('density' in patch) { if (!DENSITIES.includes(patch.density)) throw bad('Mật độ: comfortable | compact'); out.density = patch.density; }
  if ('bg' in patch) {
    const b = patch.bg;
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad('Nền phải là object');
    if ('kind' in b) {
      if (!['none', 'preset', 'image'].includes(b.kind)) throw bad('Nền: none | preset | image');
      if (b.kind === 'image' && !out.bg.image) throw bad('Chưa tải ảnh nền lên');
      out.bg.kind = b.kind;
    }
    if ('preset' in b) { if (!BG_PRESETS.includes(b.preset)) throw bad(`Nền có sẵn: ${BG_PRESETS.join(', ')}`); out.bg.preset = b.preset; }
    if ('dim' in b) out.bg.dim = clampInt(b.dim, 20, 90, out.bg.dim);
    if ('blur' in b) out.bg.blur = clampInt(b.blur, 0, 30, out.bg.blur);
  }
  return out;
}

export function prefsStore(dir = prefsDir()) {
  const file = (u) => path.join(dir, `${userKey(u)}.json`);
  const imgFile = (u, ext) => path.join(dir, `${userKey(u)}-bg.${ext}`);
  async function get(u) {
    let saved = {};
    try { saved = JSON.parse(await fsp.readFile(file(u), 'utf8')); } catch {}
    // File hỏng hay trường lạ: bỏ từng trường sai, giữ trường đúng.
    let p = structuredClone(DEFAULTS);
    for (const k of ['theme', 'accent', 'density', 'lang', 'checklistDismissed', 'seenVersion']) if (saved[k] !== undefined) { try { p = normalize(p, { [k]: saved[k] }); } catch {} }
    for (const k of ['preset', 'dim', 'blur']) if (saved.bg?.[k] !== undefined) { try { p = normalize(p, { bg: { [k]: saved.bg[k] } }); } catch {} }
    const im = saved.bg?.image;
    if (im && IMG_TYPES[im.ext] && fs.existsSync(imgFile(u, im.ext))) p.bg.image = { ext: im.ext, v: String(im.v || '').replace(/[^0-9a-z]/gi, '').slice(0, 20) || '1' };
    if (['none', 'preset'].includes(saved.bg?.kind) || (saved.bg?.kind === 'image' && p.bg.image)) p.bg.kind = saved.bg.kind;
    return p;
  }
  const save = (u, p) => writeSecure(file(u), p);
  const retire = async (f) => { if (fs.existsSync(f)) await fsp.rename(f, `${f}.removed-${new Date().toISOString().replace(/[:.]/g, '-')}`); };
  // Merge patches with the latest saved state even when two tabs write at once.
  const pending = new Map();
  const queued = fn => (user, ...args) => {
    const key = userKey(user);
    const run = (pending.get(key) || Promise.resolve()).catch(() => {}).then(() => fn(user, ...args));
    pending.set(key, run);
    return run.finally(() => { if (pending.get(key) === run) pending.delete(key); });
  };
  return {
    dir, get,
    update: queued(async (u, patch) => { const p = normalize(await get(u), patch); await save(u, p); return p; }),
    setImage: queued(async (u, buf) => {
      const ext = imageExt(buf);
      if (!ext) throw bad('Chỉ nhận ảnh PNG, JPG hoặc WebP thật');
      if (buf.length > BG_MAX) throw Object.assign(new Error('Ảnh nền tối đa 5 MB'), { status: 413 });
      const p = await get(u);
      for (const e of Object.keys(IMG_TYPES)) await retire(imgFile(u, e));
      await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
      await fsp.chmod(dir, 0o700);
      const f = imgFile(u, ext), tmp = `${f}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      await fsp.writeFile(tmp, buf, { mode: 0o600, flag: 'wx' });
      await fsp.rename(tmp, f);
      p.bg.image = { ext, v: Date.now().toString(36) };
      p.bg.kind = 'image';
      await save(u, p);
      return p;
    }),
    removeImage: queued(async u => {
      const p = await get(u);
      for (const e of Object.keys(IMG_TYPES)) await retire(imgFile(u, e));
      p.bg.image = null;
      if (p.bg.kind === 'image') p.bg.kind = 'none';
      await save(u, p);
      return p;
    }),
    async imagePath(u) {
      const p = await get(u);
      return p.bg.image ? { file: imgFile(u, p.bg.image.ext), type: IMG_TYPES[p.bg.image.ext] } : null;
    },
  };
}
