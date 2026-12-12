#!/usr/bin/env node
// Hook PreToolUse cho Antigravity CLI (agy), gắn qua Wishbench/.agents/hooks.json.
// Nhận lời gọi tool trên stdin, trả {"decision":"allow"|"deny"} trên stdout.
// Mặc định cấm. Chỉ mở các tool cần cho việc đọc/viết file trong Wishbench và tìm trên web,
// tương đương danh sách tool cho phép của Claude trong Wishbench.
// - File: chỉ trong Wishbench, không bao giờ trong private/ hay .share/.
// - Lệnh shell: chỉ vài lệnh đơn giản, không có ký tự nối lệnh/chuyển hướng.
// - URL: chỉ http(s) ra internet, chặn localhost, mạng nội bộ, Tailscale.
// Mọi lỗi trong script đều trả deny (agy fail-open nếu hook không in ra JSON hợp lệ).
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const ROOT = fs.realpathSync(path.resolve(import.meta.dirname, '../..'));
const BLOCKED = [path.join(ROOT, 'private'), path.join(ROOT, '.share')];
// Không được ghi: kết quả pipeline (research/), cấu hình agent và hook (để agent không tự tắt guard), mã nguồn app, git.
// Chế độ DEV (Hub đặt MYNAS_MODE=dev khi chủ bật trong Cài đặt): được ghi mã trong apps/, trừ apps/.git và node_modules.
const DEV = process.env.MYNAS_MODE === 'dev';
const NO_WRITE = ['research', '.agents', '.agent', '_agents', '_agent', '.claude', '.codex', '.gemini', '.git', ...(DEV ? ['apps/.git', 'apps/research-hub/node_modules'] : ['apps']), 'CLAUDE.md', 'AGENTS.md', 'GEMINI.md']
  .map((d) => path.join(ROOT, d));
const WRITE_TOOLS = new Set(['write_file', 'write_to_file', 'create_file', 'edit_file', 'replace_file_content', 'multi_replace_file_content', 'sed_file']);
const CONTENT_KEY = /(content|replacement|text|code|old|new|instruction|summary|description)/i;

const FILE_TOOLS = new Set([
  'read_file', 'view_file', 'list_dir', 'list_directory', 'find_by_name', 'grep_search', 'search_files', 'glob',
  'write_file', 'write_to_file', 'create_file', 'edit_file', 'replace_file_content', 'multi_replace_file_content', 'sed_file',
]);
const FREE_TOOLS = new Set(['update_steps', 'search_web', 'web_search', 'finish', 'wait', 'wait_5_seconds', 'command_status', 'manage_task', 'list_permissions', 'ask_question']);
const COMMANDS = new Set(['ls', 'cat', 'head', 'tail', 'file', 'pdftotext', 'pdfinfo', 'date', 'echo', 'mkdir', 'mv', 'cp', 'wc']);

class Deny extends Error {}
const deny = (reason) => { throw new Deny(reason); };

function realish(p) {
  // realpath của phần đã tồn tại, để symlink không lách được ra ngoài.
  let cur = p;
  const rest = [];
  while (!fs.existsSync(cur)) {
    const parent = path.dirname(cur);
    if (parent === cur) break;
    rest.unshift(path.basename(cur));
    cur = parent;
  }
  try { cur = fs.realpathSync(cur); } catch {}
  return path.join(cur, ...rest);
}

function checkPath(raw, cwd, write = false) {
  let p = (/^file:/i.test(raw) ? fileURLToPath(raw) : String(raw));
  if (p.startsWith('~')) deny('Không được truy cập thư mục home');
  p = realish(path.resolve(cwd, p));
  if (p !== ROOT && !p.startsWith(ROOT + path.sep)) deny(`Chỉ được làm việc trong Wishbench (${p})`);
  if (BLOCKED.some((b) => p === b || p.startsWith(b + path.sep))) deny('private/ và .share/ bị cấm theo CLAUDE.md');
  if (write && (p === ROOT || NO_WRITE.some((b) => p === b || p.startsWith(b + path.sep)))) deny(`Không được ghi vào ${path.relative(ROOT, p) || 'gốc Wishbench'}`);
  // memory/: agent chỉ được đề xuất vào memory/_proposed/, người dùng duyệt trên Hub.
  const MEM = path.join(ROOT, 'memory');
  if (write && (p === MEM || p.startsWith(MEM + path.sep)) && !p.startsWith(path.join(MEM, '_proposed') + path.sep)) deny('memory/ chỉ được đề xuất vào memory/_proposed/');
  return p;
}

const PATH_KEY = /(path|file|dir|directory|uri|target|cwd|searchpath|absolute)/i;
function collectStrings(v, key = '', out = []) {
  if (typeof v === 'string') out.push([key, v]);
  else if (Array.isArray(v)) v.forEach((x) => collectStrings(x, key, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) collectStrings(x, k, out);
  return out;
}

function checkArgsPaths(args, cwd, write = false) {
  for (const [k, s] of collectStrings(args)) {
    if (CONTENT_KEY.test(k)) continue;
    if (/(^|\/)(private|\.share)(\/|$)/.test(s)) deny('private/ và .share/ bị cấm theo CLAUDE.md');
    if (PATH_KEY.test(k) && s && !/^https?:/i.test(s) && (s.includes('/') || s.includes(path.sep) || s.startsWith('.') || k.match(/path|dir|cwd/i))) checkPath(s, cwd, write);
  }
}

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('ff');
}

async function checkUrl(u) {
  let url;
  try { url = new URL(u); } catch { deny('URL không hợp lệ'); }
  if (!['http:', 'https:'].includes(url.protocol)) deny('Chỉ hỗ trợ http(s)');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/(^|\.)(localhost|local|internal|ts\.net)$/i.test(host)) deny('Không được truy cập máy nội bộ');
  const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
  if (!addrs.length || addrs.some(privateIp)) deny('Không được truy cập địa chỉ nội bộ');
}

function checkCommand(line, cwd) {
  const cmd = String(line || '').trim();
  if (!cmd) deny('Lệnh rỗng');
  if (/[;&|`$<>(){}\\\n\r*?]/.test(cmd)) deny('Không cho phép nối lệnh, chuyển hướng hay ký tự đặc biệt của shell');
  const tokens = cmd.match(/"[^"]*"|'[^']*'|\S+/g).map((t) => t.replace(/^(["'])(.*)\1$/, '$2'));
  const [bin, ...rest] = tokens;
  if (bin === 'node') {
    if (rest[0] !== 'apps/tools/fetch-file.mjs' || rest.length !== 3) deny('node chỉ dùng cho apps/tools/fetch-file.mjs <url> <đích>');
    return;
  }
  // CLI của Wishbench tự giới hạn phạm vi (không bao giờ đọc private/, .share/), tham số là từ khóa nên không kiểm như đường dẫn.
  if (bin === 'mynas') return;
  if (!COMMANDS.has(bin)) deny(`Lệnh "${bin}" không nằm trong danh sách cho phép`);
  // Không cho chép/liệt kê đệ quy: `cp -r . x` sẽ mang private/ ra chỗ khác.
  const recursive = bin === 'cp' ? /^-[a-zA-Z]*[rRa]/ : /^-[a-zA-Z]*R/;
  if (rest.some((t) => (recursive.test(t) && !t.startsWith('--')) || /^--(recursive|archive)/.test(t))) deny('Không cho phép tùy chọn đệ quy (-r, -R, -a)');
  const write = ['mv', 'cp', 'mkdir'].includes(bin);
  for (const t of rest) if (!t.startsWith('-') || t.includes('=')) {
    const v = t.includes('=') && t.startsWith('-') ? t.split('=').slice(1).join('=') : t;
    if (bin === 'echo' || bin === 'date') { if (/(^|\/)(private|\.share)(\/|$)/.test(v)) deny('private/ và .share/ bị cấm'); continue; }
    checkPath(v, cwd, write);
  }
}

async function decide(input) {
  const tool = input.toolCall?.name || '';
  const args = input.toolCall?.args || {};
  const cwd = checkPath(args.Cwd || args.cwd || input.cwd || ROOT, ROOT);

  if (FREE_TOOLS.has(tool)) return;
  if (FILE_TOOLS.has(tool)) return checkArgsPaths(args, cwd, WRITE_TOOLS.has(tool));
  if (tool === 'read_url_content') {
    const urls = collectStrings(args).map(([, s]) => s).filter((s) => /^[a-z]+:\/\//i.test(s));
    if (!urls.length) deny('Thiếu URL');
    for (const u of urls) await checkUrl(u);
    return;
  }
  if (tool === 'run_command') {
    const line = String(args.CommandLine ?? args.commandLine ?? args.command ?? '').trim();
    checkCommand(line, cwd);
    // Chạy nền (-p) không hỏi được người dùng, nên cấp quyền tạm cho đúng lệnh này.
    return { permissionOverrides: [`command(${line})`] };
  }
  deny(`Tool "${tool}" bị tắt khi chạy từ Wishbench`);
}

let out;
try {
  const raw = fs.readFileSync(0, 'utf8');
  const input = JSON.parse(raw);
  if (process.env.AGY_GUARD_LOG) fs.appendFileSync(process.env.AGY_GUARD_LOG, raw.replace(/\n/g, ' ') + '\n');
  const extra = await Promise.race([decide(input), new Promise((_, j) => setTimeout(() => j(new Deny('Hết thời gian kiểm tra')), 8000))]);
  out = { decision: 'allow', ...(extra || {}) };
} catch (e) {
  out = { decision: 'deny', reason: e instanceof Deny ? e.message : `Guard lỗi: ${e.message}` };
}
process.stdout.write(JSON.stringify(out), () => process.exit(0));
