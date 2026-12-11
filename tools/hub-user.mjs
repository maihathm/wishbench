#!/usr/bin/env node
// Quản lý người dùng đăng nhập Wishbench (chế độ HUB_AUTH=password). Cùng file và cách ghi với server.
// Chỉ dành cho người quản trị máy: KHÔNG có trong CLI mynas (agent dùng CLI đó).
//
//   node apps/tools/hub-user.mjs list
//   node apps/tools/hub-user.mjs add <tên> [--owner]     mật khẩu nhập từ bàn phím (không hiện), hoặc từ stdin nếu không phải TTY
//   node apps/tools/hub-user.mjs passwd <tên>             đổi mật khẩu, đăng xuất mọi phiên của người đó
//   node apps/tools/hub-user.mjs 2fa-off <tên>            tắt xác thực hai bước (mất điện thoại và mã dự phòng)
//   node apps/tools/hub-user.mjs remove <tên>             chuyển vào danh sách removed, đăng xuất mọi phiên
//
// File: HUB_USERS (mặc định ~/.config/mynas-hub/users.json), HUB_SESSIONS (sessions.json), quyền 600.
import fs from 'node:fs';
import { auditStore } from '../research-hub/core/security.mjs';
import { userStore, sessionStore, checkName, MIN_PASSWORD } from '../research-hub/core/auth.mjs';

const [cmd, rawName, ...flags] = process.argv.slice(2);
const die = (m) => { console.error(`hub-user: ${m}`); process.exit(1); };

// Đọc mật khẩu: TTY thì tắt hiện chữ, không thì đọc dòng đầu của stdin.
async function readPassword(prompt) {
  if (!process.stdin.isTTY) {
    const line = fs.readFileSync(0, 'utf8').split(/\r?\n/)[0];
    return line;
  }
  process.stdout.write(prompt);
  const stdin = process.stdin;
  stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
  return new Promise((resolve) => {
    let pw = '';
    const onData = (ch) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n' || c === '\u0004') { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); process.stdout.write('\n'); return resolve(pw); }
        if (c === '\u0003') { stdin.setRawMode(false); process.stdout.write('\n'); process.exit(130); }
        if (c === '\u007f' || c === '\b') pw = pw.slice(0, -1);
        else pw += c;
      }
    };
    stdin.on('data', onData);
  });
}
async function newPassword() {
  const pw = await readPassword(`Mật khẩu (ít nhất ${MIN_PASSWORD} ký tự): `);
  if (process.stdin.isTTY) { const again = await readPassword('Nhập lại: '); if (again !== pw) die('hai lần nhập không khớp'); }
  return pw;
}

const users = userStore();
const sessions = sessionStore();
try {
  if (!cmd || cmd === 'list') {
    const list = await users.list();
    if (!list.length) console.log(`Chưa có người dùng (${users.file}). Tạo chủ: node apps/tools/hub-user.mjs add <tên> --owner`);
    for (const u of list) console.log(`${u.name}\t${u.role}\t${u.created || ''}`);
  } else if (cmd === 'add') {
    const name = checkName(rawName);
    const role = flags.includes('--owner') ? 'owner' : 'member';
    const u = await users.add({ name, role, password: await newPassword() });
    console.log(`Đã thêm ${u.name} (${u.role === 'owner' ? 'chủ' : 'thành viên'}).`);
  } else if (cmd === 'passwd') {
    const name = checkName(rawName);
    if (!(await users.get(name))) die('không có người dùng này');
    await users.setPassword(name, await newPassword());
    await sessions.destroyUser(name);
    console.log(`Đã đổi mật khẩu cho ${name}; mọi phiên đăng nhập của ${name} đã bị đăng xuất.`);
  } else if (cmd === 'remove') {
    const name = checkName(rawName);
    await users.remove(name);
    await sessions.destroyUser(name);
    console.log(`Đã bỏ ${name} (giữ trong mục removed của ${users.file}).`);
  } else if (cmd === '2fa-off') {
    const name = checkName(rawName);
    await users.setTotp(name, null);
    await sessions.destroyUser(name);
    await auditStore().add('totp-off', { who: 'hub-user', detail: name });
    console.log(`Đã tắt xác thực hai bước của ${name}.`);
  } else die('lệnh: list | add <tên> [--owner] | passwd <tên> | 2fa-off <tên> | remove <tên>');
} catch (e) { die(e.message); }
