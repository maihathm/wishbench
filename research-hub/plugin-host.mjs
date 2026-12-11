// Tiến trình con chạy MỘT plugin, dưới Node permission model (--permission):
// chỉ đọc/ghi được những thư mục plugin đã khai trong plugin.json và người dùng đã duyệt; không chạy được lệnh con.
// Giao tiếp với Hub/CLI qua stdin/stdout, mỗi dòng một JSON:
//   vào:  {id, type: 'route', method, path, query, body} | {id, type: 'command', name, args} | {id, type: 'test'}
//   ra:   {id, ok, status, json?, text?, error?} | {type: 'log', msg}
// console.log của plugin được chuyển sang stderr để không làm hỏng giao thức.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { pathToFileURL } from 'node:url';
import YAML from 'yaml';
import { guardNet } from './core/net-guard.mjs';

const [, , PLUGIN_DIR, ROOT, DATA_DIR, HOSTS, NET] = process.argv;
guardNet(NET === 'net', JSON.parse(HOSTS));
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
console.log = console.info = (...a) => process.stderr.write(a.map(String).join(' ') + '\n');

const manifest = JSON.parse(fs.readFileSync(path.join(PLUGIN_DIR, 'plugin.json'), 'utf8'));
const DATA = DATA_DIR;

// Đường dẫn tương đối với gốc Wishbench; '@data/...' là thư mục dữ liệu riêng của plugin (plugins/_data/<id>/).
function resolve(rel) {
  rel = String(rel || '').replace(/^\/+/, '');
  const abs = rel.startsWith('@data') ? path.resolve(DATA, rel.slice(5).replace(/^\/+/, '')) : path.resolve(ROOT, rel);
  const base = rel.startsWith('@data') ? DATA : ROOT;
  if (abs !== base && !abs.startsWith(base + path.sep)) throw Object.assign(new Error('Đường dẫn ra ngoài phạm vi'), { status: 400 });
  if (path.relative(base, abs).split(path.sep).some((x) => x.startsWith('.'))) throw Object.assign(new Error('Không truy cập file ẩn'), { status: 403 });
  return abs;
}
const ctx = {
  id: manifest.id,
  root: ROOT,
  yaml: { parse: (t) => YAML.parse(t), stringify: (o) => YAML.stringify(o) },
  today: () => new Date().toISOString().slice(0, 10),
  fold: (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase(),
  async read(rel) { return fsp.readFile(resolve(rel), 'utf8'); },
  async readJson(rel, fallback = null) { try { return JSON.parse(await fsp.readFile(resolve(rel), 'utf8')); } catch { return fallback; } },
  async exists(rel) { try { await fsp.access(resolve(rel)); return true; } catch { return false; } },
  async list(rel) {
    const abs = resolve(rel);
    const ents = await fsp.readdir(abs, { withFileTypes: true });
    const res = [];
    for (const e of ents) {
      if (e.name.startsWith('.') || e.isSymbolicLink()) continue;
      const st = await fsp.stat(path.join(abs, e.name)).catch(() => null);
      if (st) res.push({ name: e.name, dir: e.isDirectory(), size: st.size, mtime: st.mtime.toISOString() });
    }
    return res;
  },
  async write(rel, text) {
    const abs = resolve(rel);
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, String(text));
    await fsp.rename(tmp, abs);
  },
  async writeJson(rel, obj) { return ctx.write(rel, JSON.stringify(obj, null, 2)); },
  async append(rel, text) { const abs = resolve(rel); await fsp.mkdir(path.dirname(abs), { recursive: true }); await fsp.appendFile(abs, String(text)); },
  log(msg) { out({ type: 'log', msg: String(msg).slice(0, 300) }); },
};

let mod = {};
try {
  if (manifest.server) mod = (await import(pathToFileURL(path.join(PLUGIN_DIR, manifest.server)).href)).default || {};
} catch (e) {
  out({ type: 'fatal', error: `Không nạp được ${manifest.server}: ${e.message}` });
  process.exit(2);
}

// 'GET /items/:id' khớp với method + path, trả params.
function match(method, p) {
  for (const [key, fn] of Object.entries(mod.routes || {})) {
    const [m, pat] = key.split(/\s+/, 2);
    if (m.toUpperCase() !== method && m !== '*') continue;
    const a = pat.split('/').filter(Boolean), b = p.split('/').filter(Boolean);
    if (a.length !== b.length) continue;
    const params = {};
    if (a.every((x, i) => (x.startsWith(':') ? ((params[x.slice(1)] = decodeURIComponent(b[i])), true) : x === b[i]))) return { fn, params };
  }
  return null;
}

async function handle(msg) {
  if (msg.type === 'route') {
    const r = match(String(msg.method || 'GET').toUpperCase(), String(msg.path || '/'));
    if (!r) return { status: 404, error: 'Plugin không có route này' };
    const v = await r.fn({ method: msg.method, path: msg.path, params: r.params, query: msg.query || {}, body: msg.body }, ctx);
    if (v && typeof v === 'object' && ('status' in v || 'json' in v || 'text' in v) && Object.keys(v).every((k) => ['status', 'json', 'text'].includes(k))) return { status: v.status || 200, json: v.json, text: v.text };
    return typeof v === 'string' ? { status: 200, text: v } : { status: 200, json: v ?? null };
  }
  if (msg.type === 'command') {
    const c = (mod.commands || {})[msg.name];
    if (!c) return { status: 404, error: `Không có lệnh ${msg.name}. Lệnh có: ${Object.keys(mod.commands || {}).join(', ') || '(không có)'}` };
    const v = await (typeof c === 'function' ? c : c.run)(Array.isArray(msg.args) ? msg.args : [], ctx);
    return typeof v === 'string' ? { status: 200, text: v } : { status: 200, json: v ?? null };
  }
  if (msg.type === 'test') {
    if (typeof mod.test !== 'function') return { status: 200, text: 'Plugin không có test.' };
    const v = await mod.test(ctx);
    return { status: 200, text: typeof v === 'string' ? v : 'Test đạt.' };
  }
  if (msg.type === 'describe') {
    return { status: 200, json: { routes: Object.keys(mod.routes || {}), commands: Object.fromEntries(Object.entries(mod.commands || {}).map(([k, c]) => [k, typeof c === 'function' ? '' : c.description || ''])) } };
  }
  return { status: 400, error: 'Loại yêu cầu không hỗ trợ' };
}

out({ type: 'ready' });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  try { out({ id: msg.id, ok: true, ...(await handle(msg)) }); }
  catch (e) { out({ id: msg.id, ok: false, status: e.status || 500, error: String(e.message || e).slice(0, 500) }); }
});
rl.on('close', () => process.exit(0));
