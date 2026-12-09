// Trạng thái các CLI agent trên máy (trang Kết nối): đã cài chưa, phiên bản, đã đăng nhập chưa.
// "Đã đăng nhập" chỉ kiểm tra file thông tin đăng nhập CÓ TỒN TẠI, không bao giờ đọc nội dung.
// Không cài đặt hay đăng nhập gì từ web: chỉ đưa lệnh để người dùng chạy trong terminal.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { spawnable } from './platform.mjs';

export const CLIS = [
  {
    id: 'claude', label: 'Claude Code', cmd: 'claude', docs: 'https://docs.claude.com/en/docs/claude-code/overview',
    install: 'npm i -g @anthropic-ai/claude-code',
    login: ['claude', '/login'],
    loginHint: 'Mở terminal trên máy chạy Hub, chạy claude rồi gõ /login.',
  },
  {
    id: 'codex', label: 'Codex', cmd: 'codex', docs: 'https://github.com/openai/codex',
    install: 'npm i -g @openai/codex',
    login: ['codex login'],
    loginHint: 'Chạy trong terminal trên máy chạy Hub.',
  },
  {
    id: 'agy', label: 'Antigravity', cmd: 'agy', docs: 'https://antigravity.google',
    install: '',
    login: ['agy'],
    loginHint: 'Tải Antigravity ở antigravity.google, rồi chạy agy trong phiên desktop để đăng nhập (lưu trong keyring).',
  },
];

export function which(cmd, envPath = process.env.PATH || '') {
  for (const dir of envPath.split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, cmd);
    try { fs.accessSync(p, fs.constants.X_OK); if (fs.statSync(p).isFile()) return p; } catch {}
  }
  return null;
}

const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
function signedIn(id, env = process.env) {
  if (id === 'claude') {
    const dir = env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
    return exists(path.join(dir, '.credentials.json')) || !!env.ANTHROPIC_API_KEY || !!env.CLAUDE_CODE_OAUTH_TOKEN;
  }
  if (id === 'codex') return exists(path.join(env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'auth.json'));
  return null; // agy: lưu trong keyring, không có cách kiểm tra rẻ và chắc chắn
}

function version(bin) {
  return new Promise((resolve) => {
    let f, a;
    try { [f, a] = spawnable(bin, ['--version']); } catch { return resolve(null); }
    execFile(f, a, { timeout: 3000, maxBuffer: 64 * 1024, env: { ...process.env, NO_COLOR: '1' }, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      const line = String(stdout).split('\n').map((x) => x.trim()).find(Boolean) || '';
      resolve(line.replace(/\x1b\[[0-9;]*m/g, '').slice(0, 80) || null);
    }).stdin?.end();
  });
}

let cache = null;
export async function cliStatus({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < 60000) return cache.data;
  const data = await Promise.all(CLIS.map(async (c) => {
    const bin = which(c.cmd);
    return { ...c, installed: !!bin, version: bin ? await version(bin) : null, signedIn: bin ? signedIn(c.id) : false };
  }));
  cache = { at: Date.now(), data };
  return data;
}
