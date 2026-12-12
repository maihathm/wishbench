// Plugin: cách thêm tính năng cho Wishbench mà không sửa lõi. Dùng chung cho Hub, CLI (mynas plugin ...) và MCP.
//
//   Wishbench/plugins/<id>/              plugin đã cài (người dùng đã duyệt)
//   Wishbench/plugins/_proposed/<id>/    agent đề xuất, chờ duyệt trên Hub
//   Wishbench/plugins/_data/<id>/        dữ liệu riêng của plugin (ngoài thư mục mã, không tính vào mã băm)
//   apps/research-hub/plugins/<id>/  plugin có sẵn trong mã nguồn (tin như mã lõi)
//
// Sổ duyệt nằm NGOÀI Wishbench (agent không ghi được): id -> sha256 toàn bộ file + quyền đã duyệt.
// Plugin bị sửa sau khi duyệt (agent sửa thẳng) sẽ không chạy cho tới khi duyệt lại.
// Mã plugin chạy trong tiến trình con với --permission: chỉ đọc/ghi các vùng đã khai, không chạy lệnh con.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { reviewFacts, inlineScripts } from './plugin-review.mjs';
import { validHost } from './net-guard.mjs';
import { baseEnv } from './platform.mjs';

export const ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const READ_AREAS = ['papers', 'notes', 'research', 'inbox', 'blog', 'cv', 'views', 'shares', 'memory'];
export const WRITE_AREAS = { notes: 'notes', inbox: 'inbox', views: 'views', drafts: 'blog/_drafts', papers: 'papers' };
export const PERM_LABEL = {
  net: 'Truy cập internet qua rào mạng trong tiến trình',
  agent: 'Khởi chạy agent mà không cần Hub hỏi lại',
  ...Object.fromEntries(READ_AREAS.map((a) => [`read:${a}`, `Đọc ${a}/`])),
  ...Object.fromEntries(Object.entries(WRITE_AREAS).map(([k, d]) => [`write:${k}`, `Ghi vào ${d}/${k === 'papers' ? ' (kể cả ghi chú của bạn)' : ''}`])),
};
const HOST = path.join(import.meta.dirname, '..', 'plugin-host.mjs');
const NET_GUARD = path.join(import.meta.dirname, 'net-guard.mjs');
const YAML_DIR = path.join(import.meta.dirname, '..', 'node_modules', 'yaml');
const PKG = path.join(import.meta.dirname, '..', 'package.json');
const BUILTIN = path.join(import.meta.dirname, '..', 'plugins');
const MAX_FILES = 200, MAX_BYTES = 2 * 1024 * 1024, MAX_LINE = 16 * 1024 * 1024;
const HAS_ALLOW_NET = process.allowedNodeEnvironmentFlags.has('--allow-net'); // Node 25+: --permission chặn cả mạng
const err = (status, message) => Object.assign(new Error(message), { status });

export function validateManifest(m, dirName, files) {
  const problems = [];
  if (!m || typeof m !== 'object') return ['plugin.json không phải object JSON'];
  if (typeof m.id !== 'string' || !ID_RE.test(m.id)) problems.push('id phải gồm a-z, 0-9, gạch nối (2–41 ký tự)');
  if (dirName && m.id !== dirName) problems.push(`id "${m.id}" phải trùng tên thư mục "${dirName}"`);
  if (!m.name || typeof m.name !== 'string') problems.push('thiếu name');
  if (m.permissions !== undefined && !Array.isArray(m.permissions)) problems.push('permissions phải là mảng');
  const perms = Array.isArray(m.permissions) ? m.permissions : [];
  for (const p of perms) if (typeof p !== 'string' || !Object.hasOwn(PERM_LABEL, p)) problems.push('quyền không hỗ trợ: ' + JSON.stringify(p));
  if (m.hosts !== undefined && (!perms.includes('net') || !Array.isArray(m.hosts) || m.hosts.length > 64 || !m.hosts.every(validHost))) problems.push('hosts cần quyền net và danh sách tên miền chính xác');
  if (m.i18n !== undefined && (!m.i18n || typeof m.i18n !== 'object' || Array.isArray(m.i18n) ||
    !Object.values(m.i18n).every(x => x && typeof x === 'object' && !Array.isArray(x) && ['name', 'description'].every(k => x[k] === undefined || typeof x[k] === 'string')))) problems.push('i18n không hợp lệ');
  for (const k of ['server', 'ui']) {
    if (!m[k]) continue;
    if (typeof m[k] !== 'string' || !/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(m[k]) || m[k].startsWith('data/')) problems.push(k + ' phải là đường dẫn tương đối trong thư mục plugin');
    else if (files && !files.includes(m[k])) problems.push('Thiếu file: ' + m[k]);
  }
  if (!m.server && !m.ui) problems.push('cần ít nhất server (mã chạy) hoặc ui (trang web)');
  return problems;
}

// File được băm, được hiện khi duyệt, và là những file DUY NHẤT tiến trình plugin đọc được.
// File ẩn và data/ (bản cũ) không được băm: plugin không đọc hay nạp được chúng; ignored để báo cho người duyệt.
async function listFiles(dir, ignored = []) {
  const files = [];
  async function walk(rel) {
    for (const e of await fsp.readdir(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.name.startsWith('.') || r === 'data') { ignored.push(r); continue; }
      if (e.name.includes('*')) throw err(400, `Tên file không hợp lệ (${r})`); // "*" là ký tự đại diện trong --allow-fs-read
      if (e.isSymbolicLink()) throw err(400, `Plugin không được chứa symlink (${r})`);
      if (e.isDirectory()) await walk(r);
      else if (e.isFile()) files.push(r);
      if (files.length > MAX_FILES) throw err(400, `Plugin quá ${MAX_FILES} file`);
    }
  }
  if (!(await fsp.lstat(dir)).isDirectory()) throw err(400, 'Thư mục plugin không hợp lệ');
  await walk('');
  return files.sort();
}
// Text-only packages keep their existing digest. Binary packages use length-delimited fields.
function digest(entries) {
  const h = crypto.createHash('sha256');
  const binary = entries.some(f => f.bytes.includes(0));
  if (binary) h.update('\0wishbench-binary-v2\0');
  for (const { path: name, bytes } of entries) {
    if (binary) h.update(Buffer.byteLength(name) + ':' + bytes.length + ':');
    h.update(name).update('\0').update(bytes).update('\0');
  }
  return h.digest('hex');
}
async function snapshot(dir) {
  const files = await listFiles(dir), entries = [];
  const base = await fsp.realpath(dir);
  let total = 0;
  for (const name of files) {
    const file = path.join(base, name);
    if (await fsp.realpath(file) !== file) throw err(400, `Plugin không được chứa symlink (${name})`);
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0);
    const handle = await fsp.open(file, flags);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > MAX_BYTES - total) throw err(400, 'Plugin quá 2 MB hoặc file không hợp lệ');
      const buffer = Buffer.alloc(stat.size + 1);
      let count = 0;
      while (count < buffer.length) {
        const { bytesRead } = await handle.read(buffer, count, buffer.length - count);
        if (!bytesRead) break;
        count += bytesRead;
      }
      if (count !== stat.size) throw err(409, 'Plugin vừa bị sửa, hãy xem lại');
      entries.push({ path: name, bytes: buffer.subarray(0, count) });
      total += count;
    } finally { await handle.close(); }
  }
  let manifest;
  try { manifest = JSON.parse(entries.find(f => f.path === 'plugin.json')?.bytes.toString() || 'null'); }
  catch (e) { manifest = { _error: `plugin.json lỗi: ${e.message}` }; }
  return { entries, files, manifest, sha: digest(entries) };
}
export async function hashDir(dir) { return (await snapshot(dir)).sha; }
const scans = new Map();
async function scan(dir) {
  const files = await listFiles(dir);
  const sig = JSON.stringify(await Promise.all(files.map(async f => {
    const s = await fsp.stat(path.join(dir, f), { bigint: true });
    return [f, String(s.size), String(s.mtimeNs), String(s.ctimeNs), String(s.ino)];
  })));
  const hit = scans.get(dir);
  if (hit?.sig === sig) return hit;
  const copy = await snapshot(dir);
  const result = { sig, sha: copy.sha, files: copy.files, manifest: copy.manifest };
  scans.set(dir, result);
  return result;
}

export function pluginManager({ root, io = fsp, appendLog = async () => {}, registry = process.env.PLUGIN_REGISTRY || path.join(os.homedir(), '.config/mynas-hub/plugins-approved.json') }) {
  const DIR = path.join(root, 'plugins');
  const PROPOSED = path.join(DIR, '_proposed');
  const readReg = () => { try { return JSON.parse(fs.readFileSync(registry, 'utf8')); } catch { return { approved: {}, disabled: [] }; } };
  const writeReg = (r) => { fs.mkdirSync(path.dirname(registry), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${registry}.tmp`, JSON.stringify(r, null, 1), { mode: 0o600 }); fs.renameSync(`${registry}.tmp`, registry); };
  const procs = new Map(); // id -> {child, pending, ready}
  const starting = new Map(); // id -> {controller, ready}: hai lời gọi cùng lúc không được mở hai tiến trình
  const workerDirs = new Set();
  const crashes = new Map(); // id -> [thời điểm thoát bất ngờ]

  async function entriesIn(base, builtin) {
    let ents = [];
    try { ents = await fsp.readdir(base, { withFileTypes: true }); } catch { return []; }
    const out = [];
    for (const e of ents) {
      if (!e.isDirectory() || e.isSymbolicLink() || !ID_RE.test(e.name)) continue;
      const dir = path.join(base, e.name);
      out.push({ id: e.name, dir, builtin });
    }
    return out;
  }
  // Danh sách plugin đã cài với trạng thái: ok | disabled | unapproved | changed | invalid.
  async function list() {
    const reg = readReg();
    const seen = new Set(), res = [];
    for (const p of [...(await entriesIn(DIR, false)), ...(await entriesIn(BUILTIN, true))]) {
      if (seen.has(p.id)) continue; // plugin của người dùng ghi đè plugin có sẵn cùng id
      seen.add(p.id);
      res.push(await describe(p, reg));
    }
    return res.sort((a, b) => a.name.localeCompare(b.name));
  }
  async function inspect(p) {
    try {
      const { manifest, sha, files } = await scan(p.dir);
      const problems = manifest?._error ? [manifest._error] : validateManifest(manifest, p.id, files);
      return { manifest: manifest || {}, sha, files, problems };
    } catch (e) { return { manifest: {}, sha: null, files: [], problems: [e.message] }; }
  }
  async function describe(p, reg) {
    const { manifest: m, sha, problems } = await inspect(p);
    const approval = reg.approved[p.id];
    let status = 'ok';
    if (problems.length) status = 'invalid';
    else if (!p.builtin && !approval) status = 'unapproved';
    else if (!p.builtin && (approval.sha !== sha || JSON.stringify((m.permissions || []).slice().sort()) !== JSON.stringify((approval.permissions || []).slice().sort()))) status = 'changed';
    else if (reg.disabled.includes(p.id)) status = 'disabled';
    return {
      id: p.id, builtin: p.builtin, name: typeof m.name === 'string' ? m.name : p.id, version: m.version || '',
      description: m.description || '', icon: m.icon || '', nav: m.nav !== false && !!m.ui, ui: m.ui || null, server: !!m.server,
      permissions: Array.isArray(m.permissions) ? m.permissions.filter(x => typeof x === 'string') : [],
      hosts: m.hosts, i18n: m.i18n, source: sha && sha === approval?.sha ? approval.source || null : null,
      status, problems, sha, dir: p.dir, approvedAt: approval?.at || null,
    };
  }
  async function proposals() {
    const res = [];
    for (const p of await entriesIn(PROPOSED, false)) {
      const { manifest: m, files, sha, problems } = await inspect(p);
      const ignored = [];
      if (sha) await listFiles(p.dir, ignored).catch(e => problems.push(e.message));
      const installed = fs.existsSync(path.join(DIR, p.id));
      res.push({ id: p.id, name: typeof m.name === 'string' ? m.name : p.id, version: m.version || '', description: m.description || '', permissions: Array.isArray(m.permissions) ? m.permissions.filter(x => typeof x === 'string') : [], hosts: m.hosts, i18n: m.i18n, problems, files, ignored, sha, installed });
    }
    return res;
  }
  async function get(id) {
    if (!ID_RE.test(id)) throw err(400, 'id không hợp lệ');
    for (const [base, builtin] of [[DIR, false], [BUILTIN, true]]) {
      const dir = path.join(base, id);
      if ((await fsp.lstat(dir).catch(() => null))?.isDirectory()) return describe({ id, dir, builtin }, readReg());
    }
    throw err(404, 'Không có plugin này');
  }
  // Nội dung file của plugin (đã cài hoặc đề xuất) để người dùng đọc trước khi duyệt.
  async function files(id, { proposed = false } = {}) {
    if (!ID_RE.test(id)) throw err(400, 'id không hợp lệ');
    const dir = proposed ? path.join(PROPOSED, id) : (await get(id)).dir;
    const res = [];
    // sha là của đúng nội dung trả về đây: người dùng duyệt sha này, file đổi sau khi xem thì phải xem lại.
    const { sha, entries, manifest } = await snapshot(dir);
    for (const { path: name, bytes } of entries) res.push({ path: name, size: bytes.length, text: bytes.includes(0) ? null : bytes.toString('utf8') });
    // Bản đang cài (nếu có) để so sánh khi đây là bản cập nhật.
    let current = null;
    if (proposed && fs.existsSync(path.join(DIR, id))) {
      current = Object.create(null);
      for (const f of (await snapshot(path.join(DIR, id))).entries) current[f.path] = f.bytes.includes(0) ? null : f.bytes.toString('utf8');
    }
    return { files: res, current, sha, facts: reviewFacts(res, manifest) };
  }
  // sha: mã băm của bản người dùng vừa xem. Bản trên đĩa khác (agent sửa sau khi xem) thì không duyệt.
  async function approve(id, { fromInstalled = false, sha, source = null } = {}) {
    if (!ID_RE.test(id)) throw err(400, 'id không hợp lệ');
    const src = fromInstalled ? path.join(DIR, id) : path.join(PROPOSED, id);
    if (!/^[0-9a-f]{64}$/.test(sha || '')) throw err(400, 'Thiếu mã băm của bản đã xem');
    if (!fs.existsSync(src)) throw err(404, 'Không có plugin này');
    const changed = () => err(409, 'Plugin đã bị sửa sau khi bạn xem. Hãy xem lại mã rồi duyệt.');
    const reviewed = await snapshot(src);
    if (reviewed.sha !== sha) throw changed();
    const m = reviewed.manifest;
    const problems = validateManifest(m, id, reviewed.files);
    if (problems.length) throw err(400, `Plugin chưa hợp lệ: ${problems.join('; ')}`);
    const dest = path.join(DIR, id);
    stop(id);
    const trash = path.join(root, '.trash', 'plugins', id + '.' + crypto.randomUUID());
    let archived = false, moved = false, movedData = false, archivedData = false;
    try {
      if (!fromInstalled) {
        if (fs.existsSync(dest)) {
          await fsp.mkdir(path.dirname(trash), { recursive: true });
          await io.rename(dest, trash);
          archived = true;
        }
        await io.rename(src, dest);
        moved = true;
        if (archived && fs.existsSync(path.join(trash, 'data'))) {
          if (fs.existsSync(path.join(dest, 'data'))) {
            await io.rename(path.join(dest, 'data'), trash + '-proposal-data');
            archivedData = true;
          }
          await io.rename(path.join(trash, 'data'), path.join(dest, 'data'));
          movedData = true;
        }
      }
      if (await hashDir(dest) !== sha) throw changed();
      const reg = readReg();
      reg.approved[id] = { sha, source: source?.sha === sha ? source : null, permissions: m.permissions || [], at: new Date().toISOString(), version: m.version || '' };
      reg.disabled = reg.disabled.filter(x => x !== id);
      writeReg(reg);
    } catch (error) {
      if (movedData) await io.rename(path.join(dest, 'data'), path.join(trash, 'data'));
      if (archivedData) await io.rename(trash + '-proposal-data', path.join(dest, 'data'));
      if (moved) await io.rename(dest, src);
      if (archived) await io.rename(trash, dest);
      throw error;
    }
    await appendLog('Bạn', `Duyệt plugin ${id}${m.version ? ` v${m.version}` : ''} (quyền: ${(m.permissions || []).join(', ') || 'không'})`);
    return get(id);
  }
  async function reject(id) {
    if (!ID_RE.test(id)) throw err(400, 'id không hợp lệ');
    const src = path.join(PROPOSED, id);
    if (!fs.existsSync(src)) throw err(404, 'Không có đề xuất này');
    const trash = path.join(root, '.trash', 'plugins', `_proposed-${id}.${new Date().toISOString().replace(/[:.]/g, '-')}`);
    await fsp.mkdir(path.dirname(trash), { recursive: true });
    await io.rename(src, trash);
    await appendLog('Bạn', `Bỏ đề xuất plugin ${id}`);
  }
  async function setEnabled(id, on) {
    await get(id);
    const reg = readReg();
    reg.disabled = reg.disabled.filter((x) => x !== id);
    if (!on) { reg.disabled.push(id); stop(id); }
    writeReg(reg);
  }

  function removed() {
    return Object.entries(readReg().removed || {}).map(([id, item]) => ({ id, name: item.name }));
  }
  async function uninstall(id) {
    if (!ID_RE.test(id)) throw err(400, 'id không hợp lệ');
    const p = await get(id);
    if (p.builtin) throw err(400, 'Không thể gỡ plugin có sẵn');
    const name = id + '.' + crypto.randomUUID();
    const dest = path.join(root, '.trash', 'plugins', name);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    stop(id);
    await fsp.rename(p.dir, dest);
    try {
      const reg = readReg();
      (reg.removed ||= {})[id] = { name: p.name, folder: name, approval: reg.approved[id] || null };
      delete reg.approved[id];
      reg.disabled = reg.disabled.filter(x => x !== id);
      writeReg(reg);
    } catch (error) { await fsp.rename(dest, p.dir); throw error; }
    await appendLog('Bạn', `Gỡ plugin ${id}`);
  }
  async function restore(id) {
    if (!ID_RE.test(id)) throw err(400, 'id không hợp lệ');
    const item = readReg().removed?.[id];
    if (!item) throw err(404, 'Không có plugin đã gỡ');
    const dest = path.join(DIR, id), src = path.join(root, '.trash', 'plugins', item.folder);
    if (fs.existsSync(dest)) throw err(409, 'Đã có plugin cùng id');
    await fsp.rename(src, dest);
    try {
      const reg = readReg();
      if (item.approval) reg.approved[id] = item.approval;
      if (!reg.disabled.includes(id)) reg.disabled.push(id);
      delete reg.removed[id];
      writeReg(reg);
    } catch (error) { await fsp.rename(dest, src); throw error; }
    await appendLog('Bạn', `Khôi phục plugin ${id}`);
  }
  let lastUI; // One verified package snapshot, bounded by MAX_BYTES.
  async function uiAsset(id, relative) {
    const p = await get(id);
    if (p.status !== 'ok' || !p.ui) throw err(404, 'Plugin chưa bật');
    const snap = lastUI?.dir === p.dir && lastUI.sha === p.sha ? lastUI : { dir: p.dir, ...await snapshot(p.dir) };
    if (snap.sha !== p.sha) throw err(409, 'Plugin vừa bị sửa, hãy xem lại');
    lastUI = snap;
    const index = snap.entries.find(f => f.path === p.ui);
    const name = relative ? path.posix.join(path.posix.dirname(p.ui), relative) : p.ui;
    const asset = snap.entries.find(f => f.path === name);
    if (!index || !asset || relative?.split(/[\\/]/).some(s => s.startsWith('.'))) throw err(404, 'Không có file');
    return { name, bytes: asset.bytes, inline: inlineScripts(index.bytes.toString('utf8')) };
  }

  // ---- chạy mã plugin trong tiến trình con bị giới hạn quyền ----
  // Dữ liệu riêng của plugin luôn nằm trong Wishbench/plugins/_data/<id>/ (kể cả plugin có sẵn trong mã nguồn).
  const dataDir = (id) => path.join(DIR, '_data', id);
  function spawnArgs(p, files, workspace, data) {
    const args = ['--permission', ...files.map((f) => `--allow-fs-read=${path.join(p.dir, f)}`), `--allow-fs-read=${HOST}`, `--allow-fs-read=${NET_GUARD}`, `--allow-fs-read=${YAML_DIR}`, `--allow-fs-read=${PKG}`, `--allow-fs-read=${data}`, `--allow-fs-write=${data}`, '--max-old-space-size=128'];
    for (const perm of p.permissions) {
      const [kind, area] = perm.split(':');
      if (kind === 'read' && READ_AREAS.includes(area)) args.push(`--allow-fs-read=${path.join(workspace, area)}`);
      if (kind === 'write' && WRITE_AREAS[area]) args.push(`--allow-fs-read=${path.join(workspace, WRITE_AREAS[area])}`, `--allow-fs-write=${path.join(workspace, WRITE_AREAS[area])}`);
    }
    const net = p.permissions.includes('net');
    if (net && HAS_ALLOW_NET) args.push('--allow-net');
    return [...args, HOST, p.dir, workspace, data, JSON.stringify(p.hosts ?? null), net ? 'net' : ''];
  }
  function start(p) {
    const existing = starting.get(p.id);
    if (existing) return existing.ready;
    const controller = new AbortController();
    const ready = launch(p, controller.signal).finally(() => {
      if (starting.get(p.id)?.controller === controller) starting.delete(p.id);
    });
    starting.set(p.id, { controller, ready });
    return ready;
  }
  async function launch(p, signal) {
    const recent = (crashes.get(p.id) || []).filter((t) => t > Date.now() - 60000);
    crashes.set(p.id, recent);
    if (recent.length >= 5) throw err(503, `Plugin ${p.id} dừng liên tục. Thử lại sau một phút.`);
    const { sha, files, entries, manifest } = await snapshot(p.dir);
    if (p.sha && p.sha !== sha) throw err(403, `Plugin ${p.id} chưa chạy được: ${statusText('changed')}`);
    p = { ...p, permissions: (manifest.permissions || []).filter(x => !p.testRoot || x !== 'net'), hosts: manifest.hosts };
    const data = p.testRoot ? path.join(p.testRoot, 'plugin-data') : dataDir(p.id);
    await fsp.mkdir(data, { recursive: true });
    // Load the verified bytes from a private copy. Workspace edits during module loading cannot change this worker.
    const code = await fsp.mkdtemp(path.join(await fsp.realpath(os.tmpdir()), 'wishbench-code-'));
    workerDirs.add(code);
    let child;
    try {
      for (const f of entries) {
        const dest = path.join(code, f.path);
        await fsp.mkdir(path.dirname(dest), { recursive: true });
        await fsp.writeFile(dest, f.bytes);
      }
      if (!p.testRoot) {
        const current = await get(p.id);
        if (signal.aborted || current.status !== 'ok' || current.sha !== sha) throw err(409, 'Plugin vừa bị sửa, hãy xem lại');
      }
      child = spawn(process.execPath, spawnArgs({ ...p, dir: code }, files, p.testRoot || root, data), { cwd: code, env: { PATH: '/usr/bin:/bin', LANG: process.env.LANG || 'C.UTF-8', TZ: process.env.TZ || '', ...baseEnv() }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    } catch (e) {
      await fsp.rm(code, { recursive: true, force: true });
      workerDirs.delete(code);
      throw e;
    }
    child.once('close', () => fsp.rm(code, { recursive: true, force: true, maxRetries: 3 }).then(() => workerDirs.delete(code), () => {}));
    const st = { child, sha, pending: new Map(), seq: 0, stderr: '', ready: null };
    st.ready = new Promise((ok, no) => {
      const t = setTimeout(() => { child.kill('SIGKILL'); no(err(500, `Plugin ${p.id} không khởi động được`)); }, 8000);
      st.onReady = () => { clearTimeout(t); ok(); };
      st.onFatal = (e) => { clearTimeout(t); no(err(500, e)); };
    });
    let buf = '';
    child.stdout.setEncoding('utf8').on('data', (d) => {
      buf += d;
      const lines = buf.split('\n');
      buf = lines.pop();
      if (buf.length > MAX_LINE || lines.some(line => Buffer.byteLength(line) > MAX_LINE)) {
        buf = ''; st.stderr += '\nTrả lời quá lớn'; child.kill('SIGKILL'); return;
      }
      lines.forEach(onLine);
    });
    const onLine = (line) => {
      let m; try { m = JSON.parse(line); } catch { return; }
      if (m.type === 'ready') return st.onReady();
      if (m.type === 'fatal') return st.onFatal(m.error);
      if (m.type === 'log' && p.testRoot) return;
      if (m.type === 'log') return appendLog(`plugin:${p.id}`, m.msg).catch(() => {});
      const w = st.pending.get(m.id);
      if (w) { st.pending.delete(m.id); clearTimeout(w.t); w.ok(m); }
    };
    child.stdin.on('error', () => {}); // tiến trình vừa thoát: 'exit' bên dưới báo lỗi cho người gọi
    child.stderr.on('data', (d) => { st.stderr = (st.stderr + d).slice(-4000); });
    child.on('exit', (code) => {
      if (procs.get(p.id) === st) { procs.delete(p.id); crashes.set(p.id, [...(crashes.get(p.id) || []), Date.now()]); }
      st.onFatal?.(`Plugin ${p.id} thoát (mã ${code}). ${st.stderr.split('\n').filter(Boolean).slice(-3).join(' | ')}`);
      for (const w of st.pending.values()) { clearTimeout(w.t); w.ok({ ok: false, status: 500, error: `Plugin dừng đột ngột. ${st.stderr.slice(-300)}` }); }
      st.pending.clear();
    });
    child.once('error', e => st.onFatal(e.message));
    procs.set(p.id, st);
    await st.ready;
    return st;
  }
  function stop(id) {
    starting.get(id)?.controller.abort();
    starting.delete(id);
    const st = procs.get(id);
    if (st) { procs.delete(id); st.child.kill('SIGKILL'); }
  }
  function stopAll() {
    for (const id of new Set([...starting.keys(), ...procs.keys()])) stop(id);
    // The Hub also calls this from its exit handler, where async cleanup cannot finish.
    for (const dir of workerDirs) {
      try { fs.rmSync(dir, { recursive: true, force: true }); workerDirs.delete(dir); } catch {}
    }
  }
  async function rpc(id, msg, { timeoutMs = 20000 } = {}) {
    const p = await get(id);
    if (p.status !== 'ok') stop(id); // bản đang chạy có thể không còn là bản đã duyệt
    if (!p.server) throw err(404, 'Plugin này không có phần chạy (server)');
    if (p.status !== 'ok') throw err(403, `Plugin ${id} chưa chạy được: ${statusText(p.status)}`);
    const st = await (procs.get(id) || start(p));
    await st.ready;
    if (st.sha !== p.sha || st.child.killed) throw err(409, 'Plugin vừa bị sửa, hãy xem lại');
    return request(st, msg, timeoutMs);
  }
  function request(st, msg, timeoutMs) {
    return new Promise((ok) => {
      const mid = ++st.seq;
      const t = setTimeout(() => {
        st.pending.delete(mid);
        st.child.once('close', () => ok({ ok: false, status: 504, error: 'Plugin trả lời quá chậm' }));
        st.child.kill('SIGKILL');
      }, timeoutMs);
      st.pending.set(mid, { ok, t });
      st.child.stdin.write(JSON.stringify({ ...msg, id: mid }) + '\n');
    });
  }
  // Chạy thử một plugin (kể cả bản đề xuất) một lần rồi tắt: dùng cho `mynas plugin check`.
  async function check(id, { proposed = true } = {}) {
    const dir = proposed ? path.join(PROPOSED, id) : (await get(id)).dir;
    const { manifest: m, problems, sha } = await inspect({ dir, id });
    const report = { id, problems, describe: null, test: null };
    if (problems.length || !m.server) return report;
    const testRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'wishbench-check-'));
    const worker = 'check-' + crypto.randomUUID();
    let st;
    try {
      await fsp.cp(path.join(import.meta.dirname, '../../examples/workspace'), testRoot, { recursive: true });
      st = await launch({ id: worker, dir, testRoot, sha });
      report.describe = await request(st, { type: 'describe' }, 20000);
      if (report.describe.ok) report.test = await request(st, { type: 'test' }, 20000);
      else report.problems.push(report.describe.error);
    } catch (e) { report.problems.push(e.message); }
    finally {
      if (st && st.child.exitCode === null && st.child.signalCode === null) {
        const closed = new Promise(resolve => st.child.once('close', resolve));
        procs.delete(worker);
        st.child.kill('SIGKILL');
        await closed;
      }
      crashes.delete(worker);
      await fsp.rm(testRoot, { recursive: true, force: true, maxRetries: 3 });
    }
    return report;
  }
  return { DIR, PROPOSED, removed, uninstall, restore, uiAsset, list, proposals, get, files, approve, reject, setEnabled, rpc, check, stop, stopAll };
}

export const statusText = (s) => ({ ok: 'đang bật', disabled: 'đã tắt', unapproved: 'chưa duyệt', changed: 'đã bị sửa sau khi duyệt, cần duyệt lại', invalid: 'lỗi' }[s] || s);
