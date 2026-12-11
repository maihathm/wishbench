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
import { baseEnv } from './platform.mjs';

export const ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const READ_AREAS = ['papers', 'notes', 'research', 'inbox', 'blog', 'cv', 'views', 'shares', 'memory'];
export const WRITE_AREAS = { notes: 'notes', inbox: 'inbox', views: 'views', drafts: 'blog/_drafts', papers: 'papers' };
export const PERM_LABEL = {
  net: 'Gọi mạng ra internet (không vào được máy này và mạng nội bộ)',
  agent: 'Giao việc cho agent ngay khi bạn bấm trong plugin, không hỏi lại',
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

export function validateManifest(m, dirName) {
  const problems = [];
  if (!m || typeof m !== 'object') return ['plugin.json không phải object JSON'];
  if (!ID_RE.test(m.id || '')) problems.push('id phải gồm a-z, 0-9, gạch nối (2–41 ký tự)');
  if (dirName && m.id !== dirName) problems.push(`id "${m.id}" phải trùng tên thư mục "${dirName}"`);
  if (!m.name || typeof m.name !== 'string') problems.push('thiếu name');
  if (m.permissions && !Array.isArray(m.permissions)) problems.push('permissions phải là mảng');
  for (const p of m.permissions || []) if (!PERM_LABEL[p]) problems.push(`quyền không hỗ trợ: ${p} (có: ${Object.keys(PERM_LABEL).join(', ')})`);
  for (const k of ['server', 'ui']) if (m[k] && (typeof m[k] !== 'string' || !/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/.test(m[k]) || m[k].startsWith('data/'))) problems.push(`${k} phải là đường dẫn tương đối trong thư mục plugin`);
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
  await walk('');
  return files.sort();
}
export async function hashDir(dir) { return (await scan(dir)).sha; }
// Chỉ băm lại khi có file đổi (đường dẫn, cỡ, mtime, ctime, inode), vì trạng thái được hỏi ở mọi lời gọi plugin.
const scans = new Map(); // dir -> {sig, sha, files}
async function scan(dir) {
  const files = await listFiles(dir);
  const sig = (await Promise.all(files.map(async (f) => { const s = await fsp.stat(path.join(dir, f), { bigint: true }); return [f, s.size, s.mtimeNs, s.ctimeNs, s.ino].join(':'); }))).join('\n');
  const hit = scans.get(dir);
  if (hit && hit.sig === sig) return hit;
  const h = crypto.createHash('sha256');
  let total = 0;
  for (const f of files) {
    const b = await fsp.readFile(path.join(dir, f));
    total += b.length;
    if (total > MAX_BYTES) throw err(400, 'Plugin quá 2 MB');
    h.update(f).update('\0').update(b).update('\0');
  }
  const out = { sig, sha: h.digest('hex'), files };
  scans.set(dir, out);
  return out;
}

export function pluginManager({ root, io = fsp, appendLog = async () => {}, registry = process.env.PLUGIN_REGISTRY || path.join(os.homedir(), '.config/mynas-hub/plugins-approved.json') }) {
  const DIR = path.join(root, 'plugins');
  const PROPOSED = path.join(DIR, '_proposed');
  const readReg = () => { try { return JSON.parse(fs.readFileSync(registry, 'utf8')); } catch { return { approved: {}, disabled: [] }; } };
  const writeReg = (r) => { fs.mkdirSync(path.dirname(registry), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${registry}.tmp`, JSON.stringify(r, null, 1), { mode: 0o600 }); fs.renameSync(`${registry}.tmp`, registry); };
  const procs = new Map(); // id -> {child, pending, ready}
  const starting = new Map(); // id -> Promise: hai lời gọi cùng lúc không được mở hai tiến trình
  const crashes = new Map(); // id -> [thời điểm thoát bất ngờ]

  async function readManifest(dir) {
    try { return JSON.parse(await fsp.readFile(path.join(dir, 'plugin.json'), 'utf8')); } catch (e) { return { _error: `plugin.json lỗi: ${e.message}` }; }
  }
  async function entriesIn(base, builtin) {
    let ents = [];
    try { ents = await fsp.readdir(base, { withFileTypes: true }); } catch { return []; }
    const out = [];
    for (const e of ents) {
      if (!e.isDirectory() || e.isSymbolicLink() || !ID_RE.test(e.name)) continue;
      const dir = path.join(base, e.name);
      const m = await readManifest(dir);
      out.push({ id: e.name, dir, builtin, manifest: m });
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
      const m = p.manifest;
      const problems = m._error ? [m._error] : validateManifest(m, p.id);
      let status = 'ok', sha = null;
      if (problems.length) status = 'invalid';
      else if (!p.builtin) {
        try { sha = await hashDir(p.dir); } catch (e) { problems.push(e.message); status = 'invalid'; }
        const a = reg.approved[p.id];
        if (status === 'ok') status = !a ? 'unapproved' : a.sha !== sha ? 'changed' : JSON.stringify((m.permissions || []).slice().sort()) !== JSON.stringify((a.permissions || []).slice().sort()) ? 'changed' : 'ok';
      }
      if (status === 'ok' && reg.disabled.includes(p.id)) status = 'disabled';
      res.push({ id: p.id, builtin: p.builtin, name: m.name || p.id, version: m.version || '', description: m.description || '', icon: m.icon || '', nav: m.nav !== false && !!m.ui, ui: m.ui || null, server: !!m.server, permissions: m.permissions || [], status, problems, sha, dir: p.dir, approvedAt: reg.approved[p.id]?.at || null });
    }
    return res.sort((a, b) => a.name.localeCompare(b.name));
  }
  async function proposals() {
    const res = [];
    for (const p of await entriesIn(PROPOSED, false)) {
      const m = p.manifest;
      const problems = m._error ? [m._error] : validateManifest(m, p.id);
      let files = [], sha = null;
      const ignored = [];
      try { ({ files, sha } = await scan(p.dir)); await listFiles(p.dir, ignored); } catch (e) { problems.push(e.message); }
      const installed = fs.existsSync(path.join(DIR, p.id));
      res.push({ id: p.id, name: m.name || p.id, version: m.version || '', description: m.description || '', permissions: m.permissions || [], problems, files, ignored, sha, installed });
    }
    return res;
  }
  async function get(id) {
    const p = (await list()).find((x) => x.id === id);
    if (!p) throw err(404, 'Không có plugin này');
    return p;
  }
  // Nội dung file của plugin (đã cài hoặc đề xuất) để người dùng đọc trước khi duyệt.
  async function files(id, { proposed = false } = {}) {
    if (!ID_RE.test(id)) throw err(400, 'id không hợp lệ');
    const dir = proposed ? path.join(PROPOSED, id) : (await get(id)).dir;
    const res = [];
    // sha là của đúng nội dung trả về đây: người dùng duyệt sha này, file đổi sau khi xem thì phải xem lại.
    const { sha, files: names } = await scan(dir);
    for (const f of names) {
      const b = await fsp.readFile(path.join(dir, f));
      const text = b.includes(0) ? null : b.toString('utf8');
      res.push({ path: f, size: b.length, text: text && text.length < 200000 ? text : null });
    }
    // Bản đang cài (nếu có) để so sánh khi đây là bản cập nhật.
    let current = null;
    if (proposed && fs.existsSync(path.join(DIR, id))) {
      current = {};
      for (const f of await listFiles(path.join(DIR, id))) current[f] = await fsp.readFile(path.join(DIR, id, f), 'utf8').catch(() => null);
    }
    if ((await scan(dir)).sha !== sha) throw err(409, 'Plugin vừa bị sửa, hãy xem lại');
    return { files: res, current, sha };
  }
  // sha: mã băm của bản người dùng vừa xem. Bản trên đĩa khác (agent sửa sau khi xem) thì không duyệt.
  async function approve(id, { fromInstalled = false, sha } = {}) {
    if (!ID_RE.test(id)) throw err(400, 'id không hợp lệ');
    const src = fromInstalled ? path.join(DIR, id) : path.join(PROPOSED, id);
    if (!/^[0-9a-f]{64}$/.test(sha || '')) throw err(400, 'Thiếu mã băm của bản đã xem');
    if (!fs.existsSync(src)) throw err(404, 'Không có plugin này');
    const changed = () => err(409, 'Plugin đã bị sửa sau khi bạn xem. Hãy xem lại mã rồi duyệt.');
    if (await hashDir(src) !== sha) throw changed();
    const m = await readManifest(src);
    const problems = m._error ? [m._error] : validateManifest(m, id);
    if (problems.length) throw err(400, `Plugin chưa hợp lệ: ${problems.join('; ')}`);
    const dest = path.join(DIR, id);
    stop(id);
    if (!fromInstalled) {
      await fsp.mkdir(DIR, { recursive: true });
      if (fs.existsSync(dest)) {
        // Bản cũ vào thùng rác, giữ lại data/ của plugin.
        const trash = path.join(root, '.trash', 'plugins', `${id}.${new Date().toISOString().replace(/[:.]/g, '-')}`);
        await fsp.mkdir(path.dirname(trash), { recursive: true });
        const data = path.join(dest, 'data');
        const keepData = fs.existsSync(data);
        // data/ của bản đề xuất (tạo khi chạy thử) nhường chỗ cho data/ thật của bản đang cài.
        if (keepData && fs.existsSync(path.join(src, 'data'))) await io.rename(path.join(src, 'data'), `${trash}-proposed-data`);
        if (keepData) await io.rename(data, `${src}/.data-keep`);
        await io.rename(dest, trash);
        await io.rename(src, dest);
        if (keepData) await io.rename(path.join(dest, '.data-keep'), path.join(dest, 'data'));
      } else await io.rename(src, dest);
    }
    if (await hashDir(dest) !== sha) throw changed();
    const reg = readReg();
    reg.approved[id] = { sha, permissions: m.permissions || [], at: new Date().toISOString(), version: m.version || '' };
    reg.disabled = reg.disabled.filter((x) => x !== id);
    writeReg(reg);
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

  // ---- chạy mã plugin trong tiến trình con bị giới hạn quyền ----
  // Dữ liệu riêng của plugin luôn nằm trong Wishbench/plugins/_data/<id>/ (kể cả plugin có sẵn trong mã nguồn).
  const dataDir = (id) => path.join(DIR, '_data', id);
  function spawnArgs(p, files) {
    const args = ['--permission', ...files.map((f) => `--allow-fs-read=${path.join(p.dir, f)}`), `--allow-fs-read=${HOST}`, `--allow-fs-read=${NET_GUARD}`, `--allow-fs-read=${YAML_DIR}`, `--allow-fs-read=${PKG}`, `--allow-fs-read=${dataDir(p.id)}`, `--allow-fs-write=${dataDir(p.id)}`, '--max-old-space-size=128'];
    for (const perm of p.permissions) {
      const [kind, area] = perm.split(':');
      if (kind === 'read' && READ_AREAS.includes(area)) args.push(`--allow-fs-read=${path.join(root, area)}`);
      if (kind === 'write' && WRITE_AREAS[area]) args.push(`--allow-fs-read=${path.join(root, WRITE_AREAS[area])}`, `--allow-fs-write=${path.join(root, WRITE_AREAS[area])}`);
    }
    const net = p.permissions.includes('net');
    if (net && HAS_ALLOW_NET) args.push('--allow-net');
    return [...args, HOST, p.dir, root, dataDir(p.id), net ? 'net' : ''];
  }
  function start(p) {
    if (!starting.has(p.id)) starting.set(p.id, launch(p).finally(() => starting.delete(p.id)));
    return starting.get(p.id);
  }
  async function launch(p) {
    const recent = (crashes.get(p.id) || []).filter((t) => t > Date.now() - 60000);
    crashes.set(p.id, recent);
    if (recent.length >= 5) throw err(503, `Plugin ${p.id} dừng liên tục. Thử lại sau một phút.`);
    const { sha, files } = await scan(p.dir);
    if (p.sha && p.sha !== sha) throw err(403, `Plugin ${p.id} chưa chạy được: ${statusText('changed')}`);
    await fsp.mkdir(dataDir(p.id), { recursive: true });
    const child = spawn(process.execPath, spawnArgs(p, files), { cwd: p.dir, env: { PATH: '/usr/bin:/bin', LANG: process.env.LANG || 'C.UTF-8', TZ: process.env.TZ || '', ...baseEnv() }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const st = { child, pending: new Map(), seq: 0, stderr: '', ready: null };
    st.ready = new Promise((ok, no) => {
      const t = setTimeout(() => no(err(500, `Plugin ${p.id} không khởi động được`)), 8000);
      st.onReady = () => { clearTimeout(t); ok(); };
      st.onFatal = (e) => { clearTimeout(t); no(err(500, e)); };
    });
    let buf = '';
    child.stdout.setEncoding('utf8').on('data', (d) => {
      buf += d;
      const lines = buf.split('\n');
      buf = lines.pop();
      if (buf.length > MAX_LINE) { buf = ''; st.stderr += '\nTrả lời quá lớn'; child.kill(); }
      lines.forEach(onLine);
    });
    const onLine = (line) => {
      let m; try { m = JSON.parse(line); } catch { return; }
      if (m.type === 'ready') return st.onReady();
      if (m.type === 'fatal') return st.onFatal(m.error);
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
    procs.set(p.id, st);
    await st.ready;
    return st;
  }
  function stop(id) { const st = procs.get(id); if (st) { procs.delete(id); st.child.kill(); } }
  function stopAll() { for (const id of [...procs.keys()]) stop(id); }
  async function rpc(id, msg, { allowUnapproved = false, timeoutMs = 20000 } = {}) {
    const p = await get(id);
    if (p.status !== 'ok' && !allowUnapproved) stop(id); // bản đang chạy có thể không còn là bản đã duyệt
    if (!p.server) throw err(404, 'Plugin này không có phần chạy (server)');
    if (p.status !== 'ok' && !(allowUnapproved && ['unapproved', 'changed', 'ok', 'disabled'].includes(p.status))) throw err(403, `Plugin ${id} chưa chạy được: ${statusText(p.status)}`);
    let st = procs.get(id);
    if (!st) st = await start(p);
    return new Promise((ok) => {
      const mid = ++st.seq;
      const t = setTimeout(() => { st.pending.delete(mid); ok({ ok: false, status: 504, error: 'Plugin trả lời quá chậm' }); }, timeoutMs);
      st.pending.set(mid, { ok, t });
      st.child.stdin.write(JSON.stringify({ ...msg, id: mid }) + '\n');
    });
  }
  // Chạy thử một plugin (kể cả bản đề xuất) một lần rồi tắt: dùng cho `mynas plugin check`.
  async function check(id, { proposed = true } = {}) {
    const dir = proposed ? path.join(PROPOSED, id) : (await get(id)).dir;
    const m = await readManifest(dir);
    const problems = m._error ? [m._error] : validateManifest(m, id);
    const report = { id, problems, describe: null, test: null };
    if (problems.length || !m.server) return report;
    let st;
    try {
      st = await start({ id: `check-${id}`, dir, permissions: m.permissions || [] });
      const call = (msg) => new Promise((ok) => { const mid = ++st.seq; const t = setTimeout(() => ok({ ok: false, error: 'quá chậm' }), 20000); st.pending.set(mid, { ok, t }); st.child.stdin.write(JSON.stringify({ ...msg, id: mid }) + '\n'); });
      report.describe = await call({ type: 'describe' });
      report.test = await call({ type: 'test' });
    } catch (e) { report.problems.push(e.message); }
    finally {
      if (st) { procs.delete(`check-${id}`); st.child.kill(); }
      await fsp.rmdir(dataDir(`check-${id}`)).catch(() => {}); // chỉ gỡ khi còn rỗng
    }
    return report;
  }
  return { DIR, PROPOSED, list, proposals, get, files, approve, reject, setEnabled, rpc, check, stop, stopAll };
}

export const statusText = (s) => ({ ok: 'đang bật', disabled: 'đã tắt', unapproved: 'chưa duyệt', changed: 'đã bị sửa sau khi duyệt, cần duyệt lại', invalid: 'lỗi' }[s] || s);
