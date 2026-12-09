#!/usr/bin/env node
// Quản lý tài khoản Claude phụ cho Wishbench (chia quota giữa nhiều tài khoản CỦA CHÍNH BẠN).
// Mỗi tài khoản là một CLAUDE_CONFIG_DIR riêng trong ~/.config/mynas-hub/claude-accounts/<tên>/ (ngoài Wishbench, quyền 700).
// Không bao giờ in khóa ra màn hình.
//
//   node apps/tools/claude-account.mjs list
//   node apps/tools/claude-account.mjs add <tên> <đường-dẫn/.credentials.json>   chép file đăng nhập (vd. claude_2.json)
//   node apps/tools/claude-account.mjs token <tên>  < token.txt                   token dài hạn từ `claude setup-token`
//   node apps/tools/claude-account.mjs login <tên>                                 in lệnh để /login trực tiếp trên máy này
//   node apps/tools/claude-account.mjs check <tên>                                 gọi thử một câu rất ngắn
//   node apps/tools/claude-account.mjs run <tên> -- <tham số claude…>              chạy claude bằng tài khoản này
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { accountsDir, ACCOUNT_RE, prepAccount, saveToken, listAccounts } from '../research-hub/core/claude-accounts.mjs';
import { detectCredential } from '../research-hub/core/agent-accounts.mjs';

const DIR = accountsDir();
const [cmd, name, ...rest] = process.argv.slice(2);
const die = (m) => { console.error(`claude-account: ${m}`); process.exit(1); };
const accDir = (n) => { if (!ACCOUNT_RE.test(n || '')) die('tên chỉ gồm a-z, 0-9, gạch nối (vd. acc2)'); return path.join(DIR, n); };
function env(n) {
  const d = accDir(n);
  const e = { ...process.env, CLAUDE_CONFIG_DIR: d };
  delete e.ANTHROPIC_API_KEY;
  try { e.CLAUDE_CODE_OAUTH_TOKEN = fs.readFileSync(path.join(d, 'oauth-token'), 'utf8').trim(); } catch { delete e.CLAUDE_CODE_OAUTH_TOKEN; }
  return e;
}
// Tạo thư mục 700 và bỏ qua màn hình chào lần đầu để chạy được không tương tác.
const prep = (n) => { accDir(n); return prepAccount(n, DIR); };

if (cmd === 'list' || !cmd) {
  const list = listAccounts(DIR);
  if (!list.length) console.log(`Chưa có tài khoản phụ (${DIR}).`);
  for (const a of list) console.log(`${a.name}\t${a.kind || 'chưa đăng nhập'}\tHub: "Claude Code (${a.name})"`);
} else if (cmd === 'add') {
  const src = rest[0];
  if (!src) die('dùng: add <tên> <file .credentials.json>');
  let buf, det;
  // Không in e.message của JSON.parse: V8 trích một đoạn nội dung file (có thể là token) vào thông báo lỗi.
  try { buf = fs.readFileSync(src); } catch (e) { die(`không đọc được file (${e.code || 'lỗi'})`); }
  try { det = detectCredential(buf); } catch (e) { die(e.message); }
  if (det.type !== 'claude') die('file không giống .credentials.json của Claude Code (thiếu claudeAiOauth.accessToken/refreshToken). File Codex: dùng tools/agent-account.mjs import');
  const d = prep(name);
  const file = path.join(d, '.credentials.json');
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buf, { mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
  console.log(`Đã thêm tài khoản ${name} (${det.meta.plan || 'không rõ gói'}; Claude tự làm mới token).`);
  console.log('Lưu ý: nếu máy kia vẫn dùng cùng file này, hai nơi cùng làm mới token có thể đá nhau ra. Ổn định nhất là đăng nhập riêng trên máy này: login hoặc token.');
  console.log(`Thử: node ${path.relative(process.cwd(), process.argv[1])} check ${name}`);
} else if (cmd === 'token') {
  accDir(name);
  try { saveToken(name, fs.readFileSync(0, 'utf8'), DIR); } catch (e) { die(e.message); }
  console.log(`Đã lưu token cho ${name}.`);
} else if (cmd === 'login') {
  prep(name);
  console.log(`Chạy trong terminal của bạn rồi gõ /login, đăng nhập tài khoản phụ, xong gõ /exit:\n\n  CLAUDE_CONFIG_DIR=${accDir(name)} claude\n\nHoặc tạo token dài hạn:\n  CLAUDE_CONFIG_DIR=${accDir(name)} claude setup-token\n  rồi: node apps/tools/claude-account.mjs token ${name} < file-chứa-token`);
} else if (cmd === 'check') {
  const r = spawnSync('claude', ['-p', 'Reply with exactly: OK', '--output-format', 'json', '--max-turns', '1'], { env: env(name), encoding: 'utf8', timeout: 120000, input: '' });
  let j = null;
  try { j = JSON.parse(r.stdout); } catch {}
  if (r.status === 0 && j && !j.is_error) console.log(`Tài khoản ${name} dùng được (trả lời: ${String(j.result).slice(0, 40)}).`);
  else { console.error(`Tài khoản ${name} lỗi: ${(j?.result || r.stderr || r.stdout || '').toString().slice(0, 300)}`); process.exit(1); }
} else if (cmd === 'run') {
  const args = rest[0] === '--' ? rest.slice(1) : rest;
  const r = spawnSync('claude', args, { env: env(name), stdio: 'inherit' });
  process.exit(r.status ?? 1);
} else die('lệnh: list | add | token | login | check | run');
