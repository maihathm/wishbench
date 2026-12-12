// Trạng thái GPU: máy cục bộ + các máy SSH khai báo trong ~/.config/mynas-hub/gpu-hosts.json (đổi qua env GPU_HOSTS).
// CHỈ ĐỌC. Lệnh chạy trên máy là một đoạn script cố định; tên/địa chỉ máy chỉ đi qua mảng tham số của execFile,
// không bao giờ ghép vào chuỗi lệnh. Hub, CLI `mynas gpu` cùng dùng module này.
//   [{"name":"server-a","ssh":"user@host","port":22}]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

export const HOSTS_FILE = () => process.env.GPU_HOSTS || path.join(os.homedir(), '.config/mynas-hub/gpu-hosts.json');
export const NAME_RE = /^[a-z0-9][a-z0-9-]{0,30}$/;
export const SSH_RE = /^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+$/;
const TIMEOUT = 8000, CACHE_MS = 15000;
// "Rảnh": tải < 10% và VRAM dùng < 10%.
export const isFree = (g) => g.util < 10 && g.total > 0 && g.used / g.total < 0.1;

// Script cố định (POSIX sh, không có dấu nháy đơn để bọc được trong sh -c '…' khi qua SSH).
// Một lần chạy trả về: thông tin GPU, tiến trình dùng GPU, và ps của các tiến trình đó (ai chạy, chạy bao lâu).
const SCRIPT = [
  'command -v nvidia-smi >/dev/null 2>&1 || { echo @@NOSMI; exit 0; }',
  'G=$(nvidia-smi --query-gpu=index,uuid,name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>&1); R=$?',
  'echo "@@GPU $R"; printf "%s\\n" "$G"; [ "$R" = 0 ] || exit 0',
  'A=$(nvidia-smi --query-compute-apps=gpu_uuid,pid,process_name,used_memory --format=csv,noheader,nounits 2>/dev/null)',
  'echo @@APPS; printf "%s\\n" "$A"',
  'P=$(printf "%s\\n" "$A" | cut -d, -f2 | tr -d " " | grep -E "^[0-9]+$" | paste -sd, -)',
  'echo @@PS; [ -n "$P" ] && ps -o pid=,user=,etime=,args= -p "$P" 2>/dev/null',
  'exit 0',
].join('\n');

// Đọc và kiểm tra file cấu hình. Mục sai bị bỏ qua (kèm lý do), không bao giờ chạy.
export function readHosts(file = HOSTS_FILE()) {
  const out = { path: file, exists: false, hosts: [], skipped: [], error: null };
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); out.exists = true; } catch { return out; }
  let list;
  try { list = JSON.parse(raw); } catch (e) { out.error = `File không phải JSON hợp lệ: ${e.message}`; return out; }
  if (!Array.isArray(list)) { out.error = 'File phải là một mảng JSON: [{"name":…,"ssh":"user@host","port":22}]'; return out; }
  const seen = new Set(['local']);
  for (const h of list.slice(0, 50)) {
    const name = typeof h?.name === 'string' ? h.name : '';
    const ssh = typeof h?.ssh === 'string' ? h.ssh : '';
    const port = h?.port === undefined ? 22 : h.port;
    const why = !NAME_RE.test(name) ? 'tên không hợp lệ (chỉ a-z, 0-9, gạch nối, tối đa 31 ký tự)'
      : seen.has(name) ? 'tên bị trùng'
      : !SSH_RE.test(ssh) || ssh.startsWith('-') ? 'ssh phải có dạng user@host (chữ, số, . _ -)'
      : !Number.isInteger(port) || port < 1 || port > 65535 ? 'port phải là số 1–65535' : null;
    if (why) { out.skipped.push({ name: String(name).slice(0, 40), reason: why }); continue; }
    seen.add(name);
    out.hosts.push({ name, ssh, port });
  }
  return out;
}

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: TIMEOUT, killSignal: 'SIGKILL', maxBuffer: 2 * 1024 * 1024, encoding: 'utf8', windowsHide: true }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, enoent: err?.code === 'ENOENT', killed: !!err?.killed, stdout: stdout || '', stderr: stderr || '' });
    });
  });
}

const firstLine = (s) => String(s || '').trim().split('\n').find((l) => l.trim())?.trim().slice(0, 200) || '';
function smiError(text) {
  if (/mismatch/i.test(text)) return 'Driver NVIDIA lệch phiên bản với thư viện (Driver/library version mismatch). Thường do vừa cập nhật driver: cần khởi động lại máy.';
  if (/couldn't communicate|no devices were found|failed to initialize/i.test(text)) return `nvidia-smi không nói chuyện được với driver: ${firstLine(text)}`;
  return `nvidia-smi báo lỗi: ${firstLine(text) || 'không rõ'}`;
}
function sshError(r) {
  const e = r.stderr;
  if (r.enoent) return 'Máy chạy Hub chưa cài ssh.';
  if (r.killed) return `Máy không trả lời sau ${TIMEOUT / 1000} giây.`;
  if (/permission denied|publickey/i.test(e)) return 'SSH bị từ chối: máy này chưa nhận khóa SSH của Hub (chạy ssh-copy-id; Hub không hỏi mật khẩu).';
  if (/could not resolve|name or service not known/i.test(e)) return 'Không tìm thấy tên máy (DNS/Tailscale).';
  if (/host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED/i.test(e)) return 'Khóa máy chủ SSH đã đổi so với known_hosts. Kiểm tra lại máy rồi xóa dòng cũ trong ~/.ssh/known_hosts.';
  if (/timed out|connection refused|no route|network is unreachable|connection closed|connection reset/i.test(e)) return `Không kết nối được SSH: ${firstLine(e)}`;
  return `SSH lỗi (mã ${r.code})${firstLine(e) ? `: ${firstLine(e)}` : ''}`;
}

const num = (x) => { const n = Number(String(x ?? '').trim()); return Number.isFinite(n) ? n : 0; };
// Tách kết quả của SCRIPT thành GPU + job.
export function parseOutput(text) {
  const sec = {}; let cur = null;
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^@@(\w+)(?: (\S+))?$/.exec(line.trim());
    if (m) { cur = m[1]; sec[cur] = { arg: m[2], lines: [] }; continue; }
    if (cur && line.trim()) sec[cur].lines.push(line);
  }
  if (sec.NOSMI) return { state: 'nosmi' };
  if (!sec.GPU) return { state: 'error', message: 'Không đọc được kết quả nvidia-smi.' };
  if (sec.GPU.arg !== '0') return { state: 'error', message: smiError(sec.GPU.lines.join('\n')) };
  const gpus = sec.GPU.lines.map((l) => {
    const [index, uuid, name, util, used, total, temp] = l.split(',').map((x) => x.trim());
    const g = { index: num(index), uuid, name: name || 'GPU', util: num(util), used: num(used), total: num(total), temp: num(temp) };
    g.free = isFree(g);
    return g;
  });
  const ps = new Map();
  for (const l of sec.PS?.lines || []) {
    // POSIX ps etime uses [[days-]hours:]minutes:seconds on both BSD and GNU.
    const m = /^\s*(\d+)\s+(\S+)\s+((?:\d+-)?\d+(?::\d+){0,2})\s+(.*)$/.exec(l);
    if (m) {
      const [, pid, user, time, args] = m;
      const [seconds, minutes = 0, hours = 0, days = 0] = time.split(/[:-]/).reverse().map(Number);
      ps.set(pid, { user, elapsed: days * 86400 + hours * 3600 + minutes * 60 + seconds, args: args.trim().slice(0, 160) });
    }
  }
  const byUuid = new Map(gpus.map((g) => [g.uuid, g.index]));
  const jobs = (sec.APPS?.lines || []).map((l) => {
    const [uuid, pid, proc, mem] = l.split(',').map((x) => x.trim());
    if (!/^\d+$/.test(pid || '')) return null;
    const p = ps.get(pid);
    return { gpu: byUuid.has(uuid) ? byUuid.get(uuid) : null, pid: +pid, process: path.basename(proc || '?').slice(0, 80), used: num(mem), user: p?.user || '?', elapsed: p ? p.elapsed : null, args: p?.args || proc || '' };
  }).filter(Boolean);
  return { state: 'ok', gpus, jobs };
}

async function probe(h) {
  const base = { name: h.name, kind: h.kind, target: h.kind === 'ssh' ? `${h.ssh}${h.port !== 22 ? `:${h.port}` : ''}` : os.hostname(), gpus: [], jobs: [] };
  let r;
  // Windows không có sh: trang GPU chỉ theo dõi máy SSH; GPU của máy này vẫn hiện ở Tổng quan (nvidia-smi).
  if (h.kind === 'local' && process.platform === 'win32') return { ...base, state: 'none', message: 'Trên Windows, trang GPU theo dõi máy qua SSH; GPU của máy này xem ở Tổng quan.' };
  if (h.kind === 'local') r = await run('sh', ['-c', SCRIPT]);
  else r = await run('ssh', ['-T', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'LogLevel=ERROR',
    '-p', String(h.port), '--', h.ssh, `sh -c '${SCRIPT}'`]);
  if (h.kind === 'ssh' && (r.enoent || r.killed || r.code === 255)) return { ...base, state: 'error', message: sshError(r) };
  if (r.killed) return { ...base, state: 'error', message: `Quá ${TIMEOUT / 1000} giây không có kết quả.` };
  const p = parseOutput(r.stdout);
  if (p.state === 'nosmi') return h.kind === 'local'
    ? { ...base, state: 'none', message: 'Máy chạy Hub không có nvidia-smi (không có GPU NVIDIA hoặc chưa cài driver).' }
    : { ...base, state: 'error', message: 'Máy này không có nvidia-smi (chưa cài driver NVIDIA hoặc không có GPU).' };
  if (p.state === 'error' && !r.stdout.includes('@@') && r.code) return { ...base, state: 'error', message: `Lệnh kiểm tra lỗi (mã ${r.code}): ${firstLine(r.stderr) || 'không rõ'}` };
  return { ...base, ...p };
}

let memo = null, inflight = null;
// Trả về { updated, hosts, summary:{free,total}, config }. Không ném lỗi.
export async function gpuStatus({ fresh = false } = {}) {
  if (!fresh && memo && Date.now() - memo.t < CACHE_MS) return memo.v;
  if (inflight) return inflight;
  inflight = (async () => {
    const cfg = readHosts();
    const hosts = await Promise.all([{ name: 'local', kind: 'local' }, ...cfg.hosts.map((h) => ({ ...h, kind: 'ssh' }))].map((h) => probe(h).catch((e) => ({ name: h.name, kind: h.kind, state: 'error', message: e.message, gpus: [], jobs: [] }))));
    const all = hosts.flatMap((h) => h.gpus);
    const home = os.homedir();
    const v = {
      updated: new Date().toISOString(), hosts,
      summary: { free: all.filter((g) => g.free).length, total: all.length, jobs: hosts.reduce((n, h) => n + h.jobs.length, 0) },
      config: { path: cfg.path.startsWith(home + path.sep) ? '~' + cfg.path.slice(home.length) : cfg.path, exists: cfg.exists, count: cfg.hosts.length, skipped: cfg.skipped, error: cfg.error },
    };
    memo = { t: Date.now(), v };
    return v;
  })().finally(() => { inflight = null; });
  return inflight;
}

// "2 giờ 5 phút" từ số giây.
export function duration(s, __ = (key, vars) => key.replace('{0}', vars?.[0])) {
  if (s == null) return '?';
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return d ? `${d} ${__("ngày {0} giờ", [h])}` : h ? `${h} ${__("giờ {0} phút", [m])}` : m ? `${m} ${__("phút")}` : `${s} ${__("giây")}`;
}
