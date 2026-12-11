// Chợ plugin. Sổ đăng ký (registry) là một file JSON công khai; mỗi mục trỏ tới MỘT commit cố định trên GitHub.
// Không ai kiểm duyệt nội dung chợ: mọi plugin từ chợ đều mang nhãn "chưa kiểm duyệt" (untrusted), kể cả sau khi bật.
// Cài = tải đúng commit đó, lấy thư mục plugin, kiểm tra rồi đặt vào plugins/_proposed/<id>/. Từ đây đi qua luồng
// duyệt có sẵn: người dùng đọc mã và quyền rồi mới bật. Chợ không bao giờ tự bật hay tự cập nhật plugin.
//
// Định dạng sổ đăng ký:
// { "version": 1, "plugins": [ { "id", "name", "description", "author", "repo": "owner/name",
//   "commit": "<40 ký tự hex>", "path": "thư-mục/trong/repo (tùy chọn)", "version", "permissions": [] } ] }
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { ID_RE, PERM_LABEL, validateManifest } from './plugins.mjs';

export const DEFAULT_MARKET = 'https://raw.githubusercontent.com/maihathm/wishbench/main/registry/plugins.json';
const MAX_INDEX = 1024 * 1024, MAX_TGZ = 5 * 1024 * 1024, MAX_TAR = 20 * 1024 * 1024;
const MAX_FILES = 200, MAX_BYTES = 2 * 1024 * 1024;
const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const SHA_RE = /^[0-9a-f]{40}$/;
const err = (status, message) => Object.assign(new Error(message), { status });

// Danh sách chợ từ HUB_PLUGIN_MARKETS (cách nhau bằng dấu phẩy). "off" tắt chợ. Chỉ https, trừ localhost.
export function marketUrls(env = process.env.HUB_PLUGIN_MARKETS) {
  if (env === undefined) return [DEFAULT_MARKET];
  if (/^\s*(off|none|0)?\s*$/i.test(env)) return [];
  return env.split(',').map((s) => s.trim()).filter(Boolean).filter(okUrl);
}
function okUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || (x.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(x.hostname));
  } catch { return false; }
}
const safeRel = (p) => typeof p === 'string' && !p.startsWith('/') && !p.split('/').some((s) => s === '..' || s === '.' || s === '' || /[\\:\0]/.test(s)) && p.length < 200;

async function fetchCapped(url, max, fetchImpl, timeoutMs = 15000) {
  if (!okUrl(url)) throw err(400, 'Nguồn chợ phải là https');
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, { signal: ctl.signal, redirect: 'follow', headers: { 'user-agent': 'wishbench-market' } });
    if (!r.ok) throw err(502, `Chợ trả về HTTP ${r.status}`);
    const len = Number(r.headers.get('content-length') || 0);
    if (len > max) throw err(413, 'Tệp từ chợ quá lớn');
    const chunks = [];
    let total = 0;
    for await (const c of r.body) {
      total += c.length;
      if (total > max) throw err(413, 'Tệp từ chợ quá lớn');
      chunks.push(Buffer.from(c));
    }
    return Buffer.concat(chunks);
  } catch (e) {
    if (e.name === 'AbortError') throw err(504, 'Chợ phản hồi quá chậm');
    if (e.status) throw e;
    throw err(502, `Không tải được từ chợ: ${e.message}`);
  } finally { clearTimeout(t); }
}

export function normalizeEntry(x) {
  if (!x || typeof x !== 'object') return null;
  if (!ID_RE.test(x.id || '') || !REPO_RE.test(x.repo || '') || !SHA_RE.test(x.commit || '')) return null;
  if (x.path !== undefined && x.path !== '' && !safeRel(x.path)) return null;
  const perms = Array.isArray(x.permissions) ? x.permissions.filter((p) => typeof p === 'string') : [];
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  return {
    id: x.id, name: str(x.name, 80) || x.id, description: str(x.description, 400), author: str(x.author, 80),
    repo: x.repo, commit: x.commit, path: x.path || '', version: str(x.version, 30), permissions: perms,
    unknownPermissions: perms.filter((p) => !PERM_LABEL[p]),
  };
}

// Đọc tar (ustar + pax). Trả về [{name, type, data}]; không bao giờ ghi ra đĩa ở đây.
export function parseTar(buf) {
  const out = [];
  let off = 0, paxPath = null;
  const str = (b) => b.toString('utf8').replace(/\0.*$/s, '');
  while (off + 512 <= buf.length) {
    const h = buf.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const size = parseInt(str(h.subarray(124, 136)).trim() || '0', 8);
    const type = String.fromCharCode(h[156] || 48);
    const prefix = str(h.subarray(345, 500));
    let name = str(h.subarray(0, 100));
    if (prefix) name = `${prefix}/${name}`;
    const data = buf.subarray(off + 512, off + 512 + size);
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === 'x') {
      const m = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(data.toString('utf8'));
      paxPath = m ? m[1] : null;
      continue;
    }
    if (type === 'g') continue;
    if (paxPath) { name = paxPath; paxPath = null; }
    out.push({ name, type, data });
  }
  return out;
}

export function createMarket({ proposedDir, io = fsp, installedDir, appendLog = async () => {}, fetchImpl = fetch,
  sourcesFile = process.env.PLUGIN_SOURCES || path.join(os.homedir(), '.config/mynas-hub/plugin-sources.json'),
  tarballBase = process.env.HUB_MARKET_TARBALL_BASE || 'https://codeload.github.com' } = {}) {
  let cache = null; // {at, data}
  const readSources = () => { try { return JSON.parse(fs.readFileSync(sourcesFile, 'utf8')); } catch { return {}; } };
  const writeSources = (s) => {
    fs.mkdirSync(path.dirname(sourcesFile), { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${sourcesFile}.tmp`, JSON.stringify(s, null, 1), { mode: 0o600 });
    fs.renameSync(`${sourcesFile}.tmp`, sourcesFile);
  };

  async function list({ fresh = false } = {}) {
    if (!fresh && cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.data;
    const urls = marketUrls();
    const plugins = [], errors = [];
    for (const url of urls) {
      try {
        const j = JSON.parse((await fetchCapped(url, MAX_INDEX, fetchImpl)).toString('utf8'));
        const items = Array.isArray(j?.plugins) ? j.plugins : [];
        for (const raw of items) {
          const e = normalizeEntry(raw);
          if (e && !plugins.some((p) => p.id === e.id)) plugins.push({ ...e, market: url });
        }
      } catch (e) { errors.push({ market: url, error: e.message }); }
    }
    const data = { markets: urls, plugins, errors };
    cache = { at: Date.now(), data };
    return data;
  }

  async function install({ market, id }, by = '') {
    if (!ID_RE.test(String(id || ''))) throw err(400, 'id không hợp lệ');
    const { plugins } = await list();
    const e = plugins.find((p) => p.id === id && (!market || p.market === market));
    if (!e) throw err(404, 'Chợ không có plugin này');
    if (e.unknownPermissions.length) throw err(400, `Plugin xin quyền không hỗ trợ: ${e.unknownPermissions.join(', ')}`);
    const dest = path.join(proposedDir, id);
    if (fs.existsSync(dest)) throw err(409, 'Đã có đề xuất cùng id trong Chờ duyệt');

    const [owner, repo] = e.repo.split('/');
    const tgz = await fetchCapped(`${tarballBase}/${owner}/${repo}/tar.gz/${e.commit}`, MAX_TGZ, fetchImpl, 30000);
    let tar;
    try { tar = zlib.gunzipSync(tgz, { maxOutputLength: MAX_TAR }); } catch { throw err(400, 'Gói tải về không đọc được (cần .tar.gz)'); }
    const entries = parseTar(tar);
    // Tarball của GitHub có một thư mục gốc "<repo>-<commit>/"; plugin nằm ở <gốc>/<path>/.
    const top = entries.find((x) => x.name.includes('/'))?.name.split('/')[0];
    if (!top) throw err(400, 'Gói trống');
    const base = e.path ? `${top}/${e.path}/` : `${top}/`;
    const files = [];
    let total = 0;
    for (const x of entries) {
      if (!x.name.startsWith(base)) continue;
      const rel = x.name.slice(base.length).replace(/\/$/, '');
      if (!rel) continue;
      if (x.type === '2' || x.type === '1') throw err(400, `Plugin không được chứa symlink (${rel})`);
      if (x.type === '5') continue;
      if (x.type !== '0' && x.type !== '\0' && x.type !== '7') continue;
      if (!safeRel(rel)) throw err(400, `Đường dẫn lạ trong gói: ${rel}`);
      if (rel.split('/').some((s) => s.startsWith('.')) || rel === 'data' || rel.startsWith('data/')) continue;
      total += x.data.length;
      if (files.length >= MAX_FILES) throw err(400, `Plugin quá ${MAX_FILES} file`);
      if (total > MAX_BYTES) throw err(400, 'Plugin quá 2 MB');
      files.push({ rel, data: x.data });
    }
    const mf = files.find((f) => f.rel === 'plugin.json');
    if (!mf) throw err(400, 'Không thấy plugin.json ở thư mục đã khai');
    let m;
    try { m = JSON.parse(mf.data.toString('utf8')); } catch (x) { throw err(400, `plugin.json lỗi: ${x.message}`); }
    const problems = validateManifest(m, id);
    if (problems.length) throw err(400, `Plugin chưa hợp lệ: ${problems.join('; ')}`);
    const declared = [...e.permissions].sort().join(',');
    const actual = [...(m.permissions || [])].sort().join(',');
    if (declared !== actual) throw err(400, `Quyền trong chợ (${declared || 'không'}) khác plugin.json (${actual || 'không'})`);

    // Ghi vào thư mục tạm rồi đổi tên một lần, để Chờ duyệt không bao giờ thấy bản dở dang.
    await fsp.mkdir(proposedDir, { recursive: true });
    const tmp = path.join(proposedDir, `.market-${id}-${process.pid}-${Date.now()}`);
    try {
      for (const f of files) {
        const p = path.join(tmp, f.rel);
        if (!p.startsWith(tmp + path.sep)) throw err(400, `Đường dẫn lạ trong gói: ${f.rel}`);
        await fsp.mkdir(path.dirname(p), { recursive: true });
        await io.writeFile(p, f.data, { mode: 0o644 });
      }
      await io.rename(tmp, dest);
    } catch (x) {
      await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
      throw x;
    }
    const s = readSources();
    s[id] = { market: e.market, repo: e.repo, commit: e.commit, path: e.path, version: e.version, author: e.author, at: new Date().toISOString(), by };
    writeSources(s);
    await appendLog(by || 'Bạn', `Tải plugin ${id} từ chợ (${e.repo}@${e.commit.slice(0, 7)}, chưa kiểm duyệt) vào Chờ duyệt`);
    return { id, files: files.length };
  }

  // Nguồn gốc chỉ còn ý nghĩa khi plugin còn trên đĩa (đã cài hoặc đang chờ duyệt).
  function sources() {
    const s = readSources();
    return Object.fromEntries(Object.entries(s).filter(([id]) => fs.existsSync(path.join(proposedDir, id)) || fs.existsSync(path.join(installedDir, id))));
  }

  return { list, install, sources };
}
