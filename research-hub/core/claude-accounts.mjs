// Tài khoản Claude phụ (claude@<tên>): mỗi tài khoản là một CLAUDE_CONFIG_DIR riêng trong
// ~/.config/mynas-hub/claude-accounts/<tên>/ (quyền 700), chứa oauth-token (claude setup-token) hoặc .credentials.json.
// Dùng chung cho server.js và tools/claude-account.mjs. Không bao giờ đọc nội dung khóa ở đây.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ACCOUNT_RE = /^[a-z0-9][a-z0-9-]{0,20}$/;
export const TOKEN_RE = /^sk-ant-[A-Za-z0-9_-]{20,}$/;
export const accountsDir = () => process.env.CLAUDE_ACCOUNTS_DIR || path.join(os.homedir(), '.config/mynas-hub/claude-accounts');
const bad = (m, status = 400) => Object.assign(new Error(m), { status });

export function accountDir(name, dir = accountsDir()) {
  if (!ACCOUNT_RE.test(String(name || ''))) throw bad('Tên tài khoản chỉ gồm a-z, 0-9, gạch nối (tối đa 21 ký tự, vd. acc2)');
  return path.join(dir, name);
}

// Tạo thư mục tài khoản (700) và .claude.json bỏ qua màn hình chào lần đầu.
export function prepAccount(name, dir = accountsDir()) {
  const d = accountDir(name, dir);
  fs.mkdirSync(d, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700); fs.chmodSync(d, 0o700);
  const cj = path.join(d, '.claude.json');
  if (!fs.existsSync(cj)) fs.writeFileSync(cj, JSON.stringify({ hasCompletedOnboarding: true }, null, 1), { mode: 0o600 });
  return d;
}

export function saveToken(name, token, dir = accountsDir()) {
  const t = String(token || '').trim();
  if (!TOKEN_RE.test(t)) throw bad('Token không đúng dạng (lấy bằng `claude setup-token`, bắt đầu bằng sk-ant-)');
  const d = prepAccount(name, dir);
  const f = path.join(d, 'oauth-token');
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, t + '\n', { mode: 0o600 });
  fs.renameSync(tmp, f);
  return d;
}

export function accountKind(d) {
  return fs.existsSync(path.join(d, 'oauth-token')) ? 'oauth-token' : fs.existsSync(path.join(d, '.credentials.json')) ? '.credentials.json' : null;
}

export function listAccounts(dir = accountsDir()) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch {}
  return ents.filter((e) => e.isDirectory() && ACCOUNT_RE.test(e.name)).map((e) => ({ name: e.name, kind: accountKind(path.join(dir, e.name)) }));
}

// Không xóa: đổi tên thư mục thành <tên>.removed-<thời điểm> (không còn khớp ACCOUNT_RE nên Hub bỏ qua).
export function removeAccount(name, dir = accountsDir()) {
  const d = accountDir(name, dir);
  if (!fs.existsSync(d)) throw bad('Không có tài khoản này', 404);
  const dest = `${d}.removed-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  fs.renameSync(d, dest);
  return dest;
}
