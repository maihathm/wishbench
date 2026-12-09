// Chế độ của Hub: "user" (mặc định, giới hạn như bản phát hành) hoặc "dev" (cho chủ Hub đang phát triển chính Wishbench).
// HUB_MODE trong môi trường thắng (khóa, giao diện không đổi được); không có thì đọc ~/.config/mynas-hub/mode.json.
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_DIR, writeSecure } from './secure-json.mjs';

export const MODES = ['user', 'dev'];
const envMode = () => {
  const m = String(process.env.HUB_MODE || '').trim().toLowerCase();
  return MODES.includes(m) ? m : null;
};
export const modeFile = () => process.env.HUB_MODE_FILE || path.join(CONFIG_DIR, 'mode.json');

// Đọc đồng bộ (vài trăm byte) mỗi lần chạy agent, để đổi chế độ có hiệu lực ngay, không cần khởi động lại.
export function currentMode() {
  const locked = envMode();
  if (locked) return { value: locked, locked: true };
  try {
    const v = JSON.parse(fs.readFileSync(modeFile(), 'utf8'))?.mode;
    if (MODES.includes(v)) return { value: v, locked: false };
  } catch {}
  return { value: 'user', locked: false };
}

export async function setMode(value, by) {
  if (!MODES.includes(value)) throw Object.assign(new Error('Chế độ không hợp lệ (user | dev)'), { status: 400 });
  if (envMode()) throw Object.assign(new Error('Chế độ đang bị khóa bởi biến môi trường HUB_MODE'), { status: 409 });
  await writeSecure(modeFile(), { mode: value, by: by || null, at: new Date().toISOString() });
  return currentMode();
}
