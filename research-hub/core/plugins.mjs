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
import readline from 'node:readline';
import { baseEnv } from './platform.mjs';

export const ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
export const READ_AREAS = ['papers', 'notes', 'research', 'inbox', 'blog', 'cv', 'views', 'shares', 'memory'];
export const WRITE_AREAS = { notes: 'notes', inbox: 'inbox', views: 'views', drafts: 'blog/_drafts', papers: 'papers' };
export const PERM_LABEL = {
  net: 'Gọi mạng ra internet (Node chưa chặn được mạng: chỉ nên duyệt plugin bạn đọc mã)',
  ...Object.fromEntries(READ_AREAS.map((a) => [`read:${a}`, `Đọc ${a}/`])),
  ...Object.fromEntries(Object.entries(WRITE_AREAS).map(([k, d]) => [`write:${k}`, `Ghi vào ${d}/${k === 'papers' ? ' (kể cả ghi chú của bạn)' : ''}`])),
};
const HOST = path.join(import.meta.dirname, '..', 'plugin-host.mjs');
const YAML_DIR = path.join(import.meta.dirname, '..', 'node_modules', 'yaml');
const PKG = path.join(import.meta.dirname, '..', 'package.json');
const BUILTIN = path.join(import.meta.dirname, '..', 'plugins');
const MAX_FILES = 200, MAX_BYTES = 2 * 1024 * 1024;
const err = (status, message) => Object.assign(new Error(message), { status });

export function validateManifest(m, dirName) {
  const problems = [];
  if (!m || typeof m !== 'object') return ['plugin.json không phải object JSON'];
  if (!ID_RE.test(m.id || '')) problems.push('id phải gồm a-z, 0-9, gạch nối (2–41 ký tự)');
  if (dirName && m.id !== dirName) problems.push(`id "${m.id}" phải trùng tên thư mục "${dirName}"`);
  if (!m.name || typeof m.name !== 'string') problems.push('thiếu name');
  if (m.permissions && !Array.isArray(m.permissions)) problems.push('permissions phải là mảng');
  for (const p of m.permissions || []) if (!PERM_LABEL[p]) problems.push(`quyền không hỗ trợ: ${p} (có: ${Object.keys(PERM_LABEL).join(', ')})`);
  for (const k of ['server', 'ui']) if (m[k] && (typeof m[k] !== 'string' || m[k].includes('..') || m[k].startsWith('/'))) problems.push(`${k} phải là đường dẫn tương đối trong thư mục plugin`);
  if (!m.server && !m.ui) problems.push('cần ít nhất server (mã chạy) hoặc ui (trang web)');
  return problems;
}

async function listFiles(dir) {
  const files = [];
  async function walk(rel) {
    for (const e of await fsp.readdir(path.join(dir, rel), { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink()) throw err(400, `Plugin không được chứa symlink (${r})`);
      if (e.isDirectory()) { if (!(rel === '' && e.name === 'data')) await walk(r); }
      else if (e.isFile()) files.push(r);
      if (files.length > MAX_FILES) throw err(400, `Plugin quá ${MAX_FILES} file`);
    }
  }
  await walk('');
  return files.sort();
}
export async function hashDir(dir) {
  const h = crypto.createHash('sha256');
  let total = 0;
  for (const f of await listFiles(dir)) {
    const b = await fsp.readFile(path.join(dir, f));
    total += b.length;
    if (total > MAX_BYTES) throw err(400, 'Plugin quá 2 MB');
    h.update(f).update('\0').update(b).update('\0');
  }
  return h.digest('hex');
}

export function pluginManager({ root, appendLog = async () => {}, registry = process.env.PLUGIN_REGISTRY || path.join(os.homedir(), '.config/mynas-hub/plugins-approved.json') }) {
  const DIR = path.join(root, 'plugins');
  const PROPOSED = path.join(DIR, '_proposed');
  const readReg = () => { try { return JSON.parse(fs.readFileSync(registry, 'utf8')); } catch { return { approved: {}, disabled: [] }; } };
  const writeReg = (r) => { fs.mkdirSync(path.dirname(registry), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${registry}.tmp`, JSON.stringify(r, null, 1), { mode: 0o600 }); fs.renameSync(`${registry}.tmp`, registry); };
  const procs = new Map(); // id -> {child, pending, ready}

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
      res.push({ id: p.id, builtin: p.builtin, name: m.name || p.id, version: m.version || '', description: m.description || '', icon: m.icon || '', nav: m.nav !== false && !!m.ui, ui: m.ui || null, server: !!m.server, permissions: m.permissions || [], status, problems, dir: p.dir, approvedAt: reg.approved[p.id]?.at || null });
    }
    return res.sort((a, b) => a.name.localeCompare(b.name));
  }
  async function proposals() {
    const res = [];
    for (const p of await entriesIn(PROPOSED, false)) {
      const m = p.manifest;
      const problems = m._error ? [m._error] : validateManifest(m, p.id);
      let files = [];
      try { files = await listFiles(p.dir); } catch (e) { problems.push(e.message); }
      const installed = fs.existsSync(path.join(DIR, p.id));
      res.push({ id: p.id, name: m.name || p.id, version: m.version || '', description: m.description || '', permissions: m.permissions || [], problems, files, installed });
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
    for (const f of await listFiles(dir)) {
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
    return { files: res, current };
  }
  async function approve(id, { fromInstalled = false } = {}) {
    if (!ID_RE.test(id)) throw err(400, 'id không hợp lệ');
    const src = fromInstalled ? path.join(DIR, id) : path.join(PROPOSED, id);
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
        if (keepData && fs.existsSync(path.join(src, 'data'))) await fsp.rename(path.join(src, 'data'), `${trash}-proposed-data`);
        if (keepData) await fsp.rename(data, `${src}/.data-keep`);
        await fsp.rename(dest, trash);
        await fsp.rename(src, dest);
        if (keepData) await fsp.rename(path.join(dest, '.data-keep'), path.join(dest, 'data'));
      } else await fsp.rename(src, dest);
    }
    const reg = readReg();
    reg.approved[id] = { sha: await hashDir(dest), permissions: m.permissions || [], at: new Date().toISOString(), version: m.version || '' };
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
    await fsp.rename(src, trash);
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
  function spawnArgs(p) {
    const args = ['--permission', `--allow-fs-read=${p.dir}`, `--allow-fs-read=${HOST}`, `--allow-fs-read=${YAML_DIR}`, `--allow-fs-read=${PKG}`, `--allow-fs-read=${dataDir(p.id)}`, `--allow-fs-write=${dataDir(p.id)}`, '--max-old-space-size=128'];
    for (const perm of p.permissions) {
      const [kind, area] = perm.split(':');
      if (kind === 'read' && READ_AREAS.includes(area)) args.push(`--allow-fs-read=${path.join(root, area)}`);
      if (kind === 'write' && WRITE_AREAS[area]) args.push(`--allow-fs-read=${path.join(root, WRITE_AREAS[area])}`, `--allow-fs-write=${path.join(root, WRITE_AREAS[area])}`);
    }
    return [...args, HOST, p.dir, root, dataDir(p.id)];
  }
  async function start(p) {
    await fsp.mkdir(dataDir(p.id), { recursive: true });
    const child = spawn(process.execPath, spawnArgs(p), { cwd: p.dir, env: { PATH: '/usr/bin:/bin', LANG: process.env.LANG || 'C.UTF-8', TZ: process.env.TZ || '', ...baseEnv() }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const st = { child, pending: new Map(), seq: 0, stderr: '', ready: null };
    st.ready = new Promise((ok, no) => {
      const t = setTimeout(() => no(err(500, `Plugin ${p.id} không khởi động được`)), 8000);
      st.onReady = () => { clearTimeout(t); ok(); };
      st.onFatal = (e) => { clearTimeout(t); no(err(500, e)); };
    });
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      let m; try { m = JSON.parse(line); } catch { return; }
      if (m.type === 'ready') return st.onReady();
      if (m.type === 'fatal') return st.onFatal(m.error);
      if (m.type === 'log') return appendLog(`plugin:${p.id}`, m.msg).catch(() => {});
      const w = st.pending.get(m.id);
      if (w) { st.pending.delete(m.id); clearTimeout(w.t); w.ok(m); }
    });
    child.stderr.on('data', (d) => { st.stderr = (st.stderr + d).slice(-4000); });
    child.on('exit', (code) => {
      if (procs.get(p.id) === st) procs.delete(p.id);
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
