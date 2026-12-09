// Nhà cung cấp API (Anthropic, OpenAI-compatible) cho agent chạy trong Hub.
// Lưu ở ~/.config/mynas-hub/secrets.json (HUB_SECRETS), quyền 600, ngoài Wishbench nên agent CLI không đọc được.
// API của Hub không bao giờ trả khóa: chỉ keyHint (… + 4 ký tự cuối).
import path from 'node:path';
import { CONFIG_DIR, secureJson } from './secure-json.mjs';

export const secretsFile = () => process.env.HUB_SECRETS || path.join(CONFIG_DIR, 'secrets.json');
export const PROVIDER_RE = /^[a-z0-9][a-z0-9-]{0,20}$/;
export const KINDS = {
  anthropic: { label: 'Anthropic', model: 'claude-opus-5-5', models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'], baseURL: '' },
  openai: { label: 'OpenAI-compatible', model: '', models: [], baseURL: 'https://api.openai.com/v1' },
};
const bad = (m) => Object.assign(new Error(m), { status: 400 });

export function isLoopbackUrl(u) {
  try { const h = new URL(u).hostname.replace(/^\[|\]$/g, ''); return h === 'localhost' || h === '::1' || /^127\.\d+\.\d+\.\d+$/.test(h); } catch { return false; }
}
// http(s) thôi; http chỉ cho máy này (khóa không được đi qua mạng dạng rõ).
export function checkBaseURL(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  let u;
  try { u = new URL(s); } catch { throw bad('Base URL không hợp lệ'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw bad('Base URL phải là http(s)');
  if (u.username || u.password) throw bad('Không đặt tài khoản/mật khẩu trong Base URL');
  if (u.protocol === 'http:' && !isLoopbackUrl(s)) throw bad('http:// chỉ dùng cho máy này (localhost); máy khác phải dùng https://');
  if (s.length > 300) throw bad('Base URL quá dài');
  return s;
}
export const keyHint = (k) => (k ? `…${String(k).slice(-4)}` : '');
export function providerAvailable(p) {
  if (!p) return false;
  if (p.kind === 'openai' && !p.model) return false;
  return !!p.key || (!!p.baseURL && isLoopbackUrl(p.baseURL));
}
export const publicProvider = (p) => ({ id: p.id, kind: p.kind, label: p.label, baseURL: p.baseURL || '', model: p.model || '', keyHint: keyHint(p.key), hasKey: !!p.key, created: p.created, available: providerAvailable(p),
  priceIn: p.priceIn ?? null, priceOut: p.priceOut ?? null, capMonth: p.capMonth ?? null });
// Số tiền/giá: trống = không đặt; phải là số không âm, giới hạn hợp lý.
function money(v, max, what) {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) throw bad(`${what} không hợp lệ`);
  return Math.round(n * 1e4) / 1e4;
}

export function secretStore(file = secretsFile()) {
  const db = secureJson(file, { providers: [] });
  return {
    file,
    async list() { return (await db.read()).providers.filter((p) => KINDS[p.kind] && PROVIDER_RE.test(p.id)); },
    async get(id) { return (await this.list()).find((p) => p.id === id) || null; },
    // Thêm (không có id cũ) hoặc sửa. Sửa mà không gửi khóa mới thì giữ khóa cũ.
    async save(input, { create }) {
      const kind = String(input.kind || '');
      if (!KINDS[kind]) throw bad('Loại không hợp lệ (anthropic | openai)');
      const id = String(input.id || '').trim().toLowerCase();
      if (!PROVIDER_RE.test(id)) throw bad('Mã kết nối: 1–21 ký tự a-z, 0-9, gạch nối');
      const label = String(input.label || '').replace(/\s+/g, ' ').trim().slice(0, 60) || KINDS[kind].label;
      const baseURL = checkBaseURL(input.baseURL ?? (kind === 'openai' ? KINDS.openai.baseURL : ''));
      if (kind === 'openai' && !baseURL) throw bad('Cần Base URL');
      const model = String(input.model || KINDS[kind].model).trim().slice(0, 120);
      if (!model) throw bad('Cần tên model');
      if (!/^[\w.:/@+-]+$/.test(model)) throw bad('Tên model có ký tự lạ');
      const key = typeof input.key === 'string' ? input.key.trim() : '';
      if (key && (key.length > 500 || /\s/.test(key))) throw bad('Khóa API không hợp lệ');
      const priceIn = money(input.priceIn, 1000, 'Giá vào'), priceOut = money(input.priceOut, 1000, 'Giá ra'), capMonth = money(input.capMonth, 100000, 'Hạn mức tháng');
      return db.update((d) => {
        const cur = d.providers.find((p) => p.id === id);
        if (create && cur) throw Object.assign(new Error('Mã kết nối đã có'), { status: 409 });
        if (!create && !cur) throw Object.assign(new Error('Không có kết nối này'), { status: 404 });
        const p = cur || { id, created: new Date().toISOString() };
        Object.assign(p, { kind, label, baseURL, model, key: key || cur?.key || '' });
        for (const [k, v] of Object.entries({ priceIn, priceOut, capMonth })) if (v !== undefined) p[k] = v;
        if (!cur) d.providers.push(p);
        return publicProvider(p);
      });
    },
    async remove(id) {
      return db.update((d) => {
        const n = d.providers.length;
        d.providers = d.providers.filter((p) => p.id !== id);
        if (d.providers.length === n) throw Object.assign(new Error('Không có kết nối này'), { status: 404 });
      });
    },
  };
}
