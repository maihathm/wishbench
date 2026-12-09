// Tài khoản agent nhập từ file thông tin đăng nhập (trang Kết nối, tools/agent-account.mjs).
//   Claude Code: <CLAUDE_ACCOUNTS_DIR>/<tên>/.credentials.json   → agent claude@<tên> (CLAUDE_CONFIG_DIR)
//   Codex:       <CODEX_ACCOUNTS_DIR>/<tên>/auth.json            → agent codex@<tên>  (CODEX_HOME)
// Nội dung file chỉ được parse trong bộ nhớ để kiểm tra hình dạng, rồi ghi nguyên văn ra file quyền 600 (thư mục 700).
// Không bao giờ trả về, in ra hay ghi log nội dung; lỗi chỉ nói "thiếu trường gì", không trích dữ liệu.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { ACCOUNT_RE, accountsDir as claudeDir, prepAccount, listAccounts as listClaude } from './claude-accounts.mjs';

export { ACCOUNT_RE };
export const TYPES = ['claude', 'codex'];
export const MAX_CRED_BYTES = 64 * 1024;
export const codexAccountsDir = () => process.env.CODEX_ACCOUNTS_DIR || path.join(os.homedir(), '.config/mynas-hub/codex-accounts');
export const dirsFromEnv = () => ({ claude: claudeDir(), codex: codexAccountsDir() });
const err = (m, status = 400) => Object.assign(new Error(m), { status });
const str = (v) => typeof v === 'string' && v.length > 0 && v.length <= 16384;

/**
 * Nhận dạng file theo NỘI DUNG. Trả về { type: 'claude'|'codex', meta } hoặc ném lỗi (thông báo không chứa dữ liệu của file).
 * meta chỉ gồm thông tin không bí mật (gói, có API key hay token) để hiện cho người dùng.
 */
export function detectCredential(buf) {
  if (!buf || !buf.length) throw err('File trống');
  if (buf.length > MAX_CRED_BYTES) throw err('File quá lớn (tối đa 64 KB) — không giống file thông tin đăng nhập');
  let j;
  // Không dùng e.message của JSON.parse: V8 trích một đoạn nội dung file vào thông báo lỗi.
  try { j = JSON.parse(buf.toString('utf8')); } catch { throw err('Không phải JSON hợp lệ'); }
  if (!j || typeof j !== 'object' || Array.isArray(j)) throw err('JSON phải là một object');
  if ('claudeAiOauth' in j) {
    const o = j.claudeAiOauth;
    if (!o || typeof o !== 'object' || !str(o.accessToken) || !str(o.refreshToken)) throw err('Có claudeAiOauth nhưng thiếu accessToken/refreshToken (chuỗi)');
    return { type: 'claude', meta: { plan: typeof o.subscriptionType === 'string' ? o.subscriptionType.slice(0, 30) : null } };
  }
  if ('tokens' in j || 'OPENAI_API_KEY' in j) {
    const t = j.tokens;
    const hasTokens = t && typeof t === 'object' && str(t.id_token) && str(t.access_token) && str(t.refresh_token);
    const hasKey = str(j.OPENAI_API_KEY);
    if (!hasTokens && !hasKey) throw err('Giống auth.json của Codex nhưng thiếu tokens.id_token/access_token/refresh_token hoặc OPENAI_API_KEY');
    return { type: 'codex', meta: { login: hasTokens ? 'chatgpt' : 'api-key' } };
  }
  throw err('Không nhận ra loại file: cần claudeAiOauth (Claude Code) hoặc tokens / OPENAI_API_KEY (Codex)');
}

/** claude_2.json → claude-2; auth_codex_work.json → codex-work; .credentials.json → claude (+ số nếu trùng). */
export function suggestName(filename, type, taken = new Set()) {
  const base = String(filename || '').split(/[\\/]/).pop().replace(/\.json$/i, '').toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  const words = base.split(/[^a-z0-9]+/).filter((w) => w && !['auth', 'credentials', 'credential', 'creds', 'cred', 'json', 'copy'].includes(w));
  let name = words.join('-').slice(0, 21).replace(/-+$/, '');
  if (!name || !ACCOUNT_RE.test(name)) name = type;
  if (!taken.has(name)) return name;
  for (let i = 2; i < 1000; i++) {
    const n = `${name.slice(0, 21 - String(i).length - 1)}-${i}`;
    if (!taken.has(n)) return n;
  }
  return `${type}-${crypto.randomBytes(3).toString('hex')}`;
}

function checkName(name) {
  const n = String(name || '').trim();
  if (!ACCOUNT_RE.test(n)) throw err('Tên chỉ gồm a-z, 0-9, gạch nối, 1–21 ký tự, bắt đầu bằng chữ/số');
  return n;
}

// Ghi file bí mật: file tạm (wx, 600) rồi rename; thư mục 700.
function writePrivate(file, buf) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.chmodSync(path.dirname(file), 0o700);
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, buf, { mode: 0o600, flag: 'wx' });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, file);
}

const isAccountDir = (base, name) => { try { return fs.statSync(path.join(base, name)).isDirectory(); } catch { return false; } };

export function listCodex(dir = codexAccountsDir()) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch {}
  return ents.filter((e) => e.isDirectory() && ACCOUNT_RE.test(e.name)).map((e) => ({
    name: e.name, kind: fs.existsSync(path.join(dir, e.name, 'auth.json')) ? 'auth.json' : null,
  }));
}

/** Mọi tài khoản: [{ type, name, kind, agent }]. */
export function listAll(dirs = dirsFromEnv()) {
  return [
    ...listClaude(dirs.claude).map((a) => ({ type: 'claude', ...a, agent: `claude@${a.name}` })),
    ...listCodex(dirs.codex).map((a) => ({ type: 'codex', ...a, agent: `codex@${a.name}` })),
  ];
}
export const takenNames = (type, dirs = dirsFromEnv()) => new Set((type === 'claude' ? listClaude(dirs.claude) : listCodex(dirs.codex)).map((a) => a.name));

/**
 * Lưu một file đăng nhập đã qua detectCredential. Tên trùng (cùng loại) → 409.
 * Trả về { type, name, agent } — không có gì từ nội dung file.
 */
export function saveCredential(type, name, buf, dirs = dirsFromEnv()) {
  if (!TYPES.includes(type)) throw err('Loại tài khoản không hợp lệ');
  const n = checkName(name);
  const base = dirs[type];
  if (isAccountDir(base, n)) throw err(`Đã có tài khoản ${type === 'claude' ? 'Claude' : 'Codex'} tên "${n}"`, 409);
  if (type === 'claude') {
    const d = prepAccount(n, base); // thư mục 700 + .claude.json bỏ qua màn hình chào
    writePrivate(path.join(d, '.credentials.json'), buf);
  } else {
    fs.mkdirSync(base, { recursive: true, mode: 0o700 });
    fs.chmodSync(base, 0o700);
    writePrivate(path.join(base, n, 'auth.json'), buf);
  }
  return { type, name: n, agent: `${type}@${n}` };
}

/** Không xóa: đổi tên thư mục thành <tên>.removed-<thời điểm>. */
export function removeAccount(type, name, dirs = dirsFromEnv()) {
  if (!TYPES.includes(type)) throw err('Loại tài khoản không hợp lệ');
  const n = checkName(name);
  const d = path.join(dirs[type], n);
  if (!isAccountDir(dirs[type], n)) throw err('Không có tài khoản này', 404);
  const dest = `${d}.removed-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  fs.renameSync(d, dest);
  return dest;
}
