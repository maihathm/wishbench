#!/usr/bin/env node
// Nhập file đăng nhập của Claude Code (.credentials.json) hoặc Codex (auth.json) thành tài khoản agent cho Wishbench.
// Loại file nhận theo NỘI DUNG; không bao giờ in nội dung file hay token ra màn hình.
//
//   node apps/tools/agent-account.mjs list
//   node apps/tools/agent-account.mjs import <file> [--name <tên>]     vd. import ~/Downloads/claude_2.json → claude@claude-2
//   node apps/tools/agent-account.mjs remove <claude|codex> <tên>      đổi tên thư mục thành <tên>.removed-<thời điểm>
//
// Thư mục: CLAUDE_ACCOUNTS_DIR (mặc định ~/.config/mynas-hub/claude-accounts), CODEX_ACCOUNTS_DIR (…/codex-accounts).
// Hub đang chạy cần khởi động lại (hoặc mở trang Kết nối) để thấy tài khoản mới.
import fs from 'node:fs';
import { detectCredential, suggestName, saveCredential, removeAccount, listAll, takenNames, dirsFromEnv, MAX_CRED_BYTES, TYPES } from '../research-hub/core/agent-accounts.mjs';

const args = process.argv.slice(2);
const cmd = args[0];
const die = (m) => { console.error(`agent-account: ${m}`); process.exit(1); };
const dirs = dirsFromEnv();

if (!cmd || cmd === 'list') {
  const list = listAll(dirs);
  if (!list.length) console.log(`Chưa có tài khoản (${dirs.claude}, ${dirs.codex}).`);
  for (const a of list) console.log(`${a.agent}\t${a.kind || 'chưa đăng nhập'}`);
} else if (cmd === 'import') {
  const file = args[1];
  if (!file) die('dùng: import <file> [--name <tên>]');
  const i = args.indexOf('--name');
  const wanted = i > 0 ? args[i + 1] : null;
  let buf;
  try {
    const st = fs.statSync(file);
    if (!st.isFile()) die('không phải file');
    if (st.size > MAX_CRED_BYTES) die('file quá lớn (tối đa 64 KB)');
    buf = fs.readFileSync(file);
  } catch (e) { if (e.code) die(`không đọc được file (${e.code})`); throw e; }
  let det;
  try { det = detectCredential(buf); } catch (e) { die(e.message); }
  const name = wanted || suggestName(file, det.type, takenNames(det.type, dirs));
  let r;
  try { r = saveCredential(det.type, name, buf, dirs); } catch (e) { die(e.message); }
  buf.fill(0);
  console.log(`Đã thêm ${r.agent} (${det.type === 'claude' ? `Claude Code${det.meta.plan ? `, gói ${det.meta.plan}` : ''}` : `Codex, ${det.meta.login}`}).`);
  console.log('Lưu ý: nếu máy gốc vẫn dùng cùng phiên đăng nhập này, mỗi lần một bên làm mới token thì bên kia có thể bị đăng xuất.');
} else if (cmd === 'remove') {
  const [type, name] = args.slice(1);
  if (!TYPES.includes(type) || !name) die('dùng: remove <claude|codex> <tên>');
  try { removeAccount(type, name, dirs); } catch (e) { die(e.message); }
  console.log(`Đã gỡ ${type}@${name} (thư mục được đổi tên thành .removed-…, không xóa).`);
} else die('lệnh: list | import <file> [--name x] | remove <claude|codex> <tên>');
