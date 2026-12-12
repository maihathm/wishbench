// Sổ dùng quota của các agent, đọc từ log cục bộ của từng CLI. Chỉ lấy số liệu token/giới hạn, không đọc nội dung hội thoại.
// - Claude Code: <config>/projects/**/*.jsonl, dòng assistant có message.usage. Không có % giới hạn, nên tính token theo
//   khung 5 giờ (khung bắt đầu ở giờ tròn của tin đầu tiên, giống cách Claude tính) và theo ngày.
// - Codex: $CODEX_HOME/sessions/YYYY/MM/DD/rollout-*.jsonl, sự kiện token_count có rate_limits (% đã dùng thật, giờ reset).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { statVersion } from './file-version.mjs';
import { spawnable } from './platform.mjs';
const execFileP = promisify(execFile);

const DAY = 86400e3, BLOCK = 5 * 3600e3;
const cache = new Map(); // file -> { key, entries }

async function walk(dir, depth, since, out = []) {
  let ents;
  try { ents = await fsp.readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth > 0) await walk(p, depth - 1, since, out);
    else if (e.isFile() && e.name.endsWith('.jsonl')) {
      try { const st = await fsp.stat(p, { bigint: true }); if (st.mtimeMs >= since) out.push({ p, st }); } catch {}
    }
  }
  return out;
}

async function parsed(file, st, marker, parse) {
  const key = statVersion(st);
  const c = cache.get(file);
  if (c?.key === key) return c.entries;
  if (st.size > 200 * 1024 * 1024) return [];
  const entries = [];
  const text = await fsp.readFile(file, 'utf8').catch(() => '');
  for (const line of text.split('\n')) {
    if (!line.includes(marker)) continue;
    try { const e = parse(JSON.parse(line)); if (e) entries.push(e); } catch {}
  }
  cache.set(file, { key, entries });
  return entries;
}

const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function lastDays(n, now) {
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (n - 1 - i));
    return dayKey(d);
  });
}

export async function claudeUsage(configDir, { now = Date.now(), days = 7 } = {}) {
  const since = now - (days + 1) * DAY;
  const files = await walk(path.join(configDir, 'projects'), 3, since);
  if (!files.length && !fs.existsSync(path.join(configDir, 'projects'))) return { available: false };
  const seen = new Set();
  const all = [];
  for (const { p, st } of files) {
    for (const e of await parsed(p, st, '"usage"', (o) => {
      const u = o.type === 'assistant' && o.message?.usage;
      if (!u || !o.timestamp) return null;
      return { id: `${o.message.id || ''}:${o.requestId || ''}`, t: Date.parse(o.timestamp), model: o.message.model || '', in: u.input_tokens || 0, out: u.output_tokens || 0, cw: u.cache_creation_input_tokens || 0, cr: u.cache_read_input_tokens || 0 };
    })) {
      if (e.t < since || (e.id !== ':' && seen.has(e.id))) continue;
      seen.add(e.id); all.push(e);
    }
  }
  all.sort((a, b) => a.t - b.t);
  // Token "nặng" = vào + ra + ghi cache; đọc cache rẻ hơn nhiều nên tách riêng.
  const w = (e) => e.in + e.out + e.cw;
  let block = null;
  for (const e of all) {
    if (!block || e.t >= block.start + BLOCK) block = { start: Math.floor(e.t / 3600e3) * 3600e3, tokens: 0, out: 0, cacheRead: 0, messages: 0, last: 0 };
    block.tokens += w(e); block.out += e.out; block.cacheRead += e.cr; block.messages++; block.last = e.t;
  }
  const active = block && now < block.start + BLOCK ? { ...block, end: block.start + BLOCK } : null;
  const keys = lastDays(days, now);
  const per = Object.fromEntries(keys.map((k) => [k, 0]));
  const models = {};
  for (const e of all) { const k = dayKey(e.t); if (k in per) per[k] += w(e); if (e.t >= now - DAY && e.model && !e.model.startsWith('<')) models[e.model] = (models[e.model] || 0) + w(e); }
  return {
    available: true,
    block: active,
    lastAt: all.length ? all.at(-1).t : null,
    day: all.filter((e) => e.t >= now - DAY).reduce((n, e) => n + w(e), 0),
    week: all.filter((e) => e.t >= now - 7 * DAY).reduce((n, e) => n + w(e), 0),
    days: keys.map((k) => ({ date: k, tokens: per[k] })),
    models: Object.entries(models).sort((a, b) => b[1] - a[1]).map(([model, tokens]) => ({ model, tokens })),
  };
}

export async function codexUsage(home = process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), { now = Date.now(), days = 7 } = {}) {
  const root = path.join(home, 'sessions');
  if (!fs.existsSync(root)) return { available: false };
  const since = now - (days + 1) * DAY;
  const files = await walk(root, 3, since);
  let limits = null;
  const keys = lastDays(days, now);
  const per = Object.fromEntries(keys.map((k) => [k, 0]));
  let day = 0, week = 0;
  for (const { p, st } of files) {
    for (const e of await parsed(p, st, '"token_count"', (o) => {
      const pl = o.payload;
      if (pl?.type !== 'token_count' || !o.timestamp) return null;
      const u = pl.info?.last_token_usage;
      return { t: Date.parse(o.timestamp), tokens: u ? (u.input_tokens || 0) - (u.cached_input_tokens || 0) + (u.output_tokens || 0) : 0, rl: pl.rate_limits || null };
    })) {
      if (e.rl?.primary && (!limits || e.t > limits.at)) limits = { at: e.t, ...e.rl };
      const k = dayKey(e.t); if (k in per) per[k] += e.tokens;
      if (e.t >= now - DAY) day += e.tokens;
      if (e.t >= now - 7 * DAY) week += e.tokens;
    }
  }
  const win = (x) => x && { usedPercent: x.used_percent, windowMinutes: x.window_minutes, resetsAt: x.resets_at ? x.resets_at * 1000 : null,
    // Đã qua giờ reset thì số % cũ không còn đúng.
    stale: !!(x.resets_at && x.resets_at * 1000 < now) };
  return {
    available: true,
    limits: limits ? { at: limits.at, plan: limits.plan_type || null, primary: win(limits.primary), secondary: win(limits.secondary), reached: limits.rate_limit_reached_type || null } : null,
    day, week,
    days: keys.map((k) => ({ date: k, tokens: per[k] })),
  };
}

// ---------- Antigravity: `agy usage --json` (agy ≥ 1.5.22) ----------
// Định dạng JSON chưa được công bố, nên đọc mềm: mọi object có trường phần trăm (used/remaining/utilization)
// thành một dòng, kèm thời điểm reset nếu có. Gọi tối đa 5 phút một lần; lỗi (chưa đăng nhập…) trả về nguyên văn ngắn.
let agyCache = null;
const pctKey = /^(used_?)?(percent(age)?|pct)$|used_?percent|usage_?percent|utiliz|^used_?fraction$/i;
const remKey = /remaining_?(percent|pct|fraction)|percent_?remaining/i;
const resetKey = /reset/i;
const toMs = (v) => (typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v) || null);
export function parseAgyUsage(json, now = Date.now()) {
  const out = [];
  const walk = (o, label, depth) => {
    if (!o || typeof o !== 'object' || depth > 6 || out.length >= 12) return;
    if (Array.isArray(o)) { o.forEach((x, i) => walk(x, x?.name || x?.label || x?.model || x?.id || `${label} ${i + 1}`, depth + 1)); return; }
    let used = null, reset = null;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'number' && used == null && pctKey.test(k)) used = /fraction|utiliz/i.test(k) && v <= 1 ? v * 100 : v;
      else if (typeof v === 'number' && used == null && remKey.test(k)) used = 100 - (/fraction/i.test(k) && v <= 1 ? v * 100 : v);
      else if (resetKey.test(k) && (typeof v === 'number' || typeof v === 'string') && reset == null) reset = toMs(v);
    }
    if (used != null && used >= 0 && used <= 1000) {
      const name = String(o.name || o.label || o.display_name || o.model || o.window || label || 'quota').slice(0, 60);
      out.push({ label: name, usedPercent: Math.round(used * 10) / 10, resetsAt: reset, stale: !!(reset && reset < now) });
    }
    for (const [k, v] of Object.entries(o)) if (v && typeof v === 'object') walk(v, k.replace(/_/g, ' '), depth + 1);
  };
  walk(json, 'quota', 0);
  return out;
}
export async function agyUsage({ bin = 'agy', now = Date.now(), maxAge = 300000, run } = {}) {
  if (agyCache && now - agyCache.at < maxAge) return agyCache.data;
  let data;
  try {
    const { stdout } = await (run || ((b, args) => { const [f, a] = spawnable(b, args); return execFileP(f, a, { timeout: 10000, maxBuffer: 1 << 20, windowsHide: true }); }))(bin, ['usage', '--json']);
    const json = JSON.parse(stdout);
    data = { available: true, at: now, windows: parseAgyUsage(json, now), plan: json?.plan || json?.tier || json?.subscription || null };
  } catch (e) {
    const msg = String(e.stderr || e.stdout || e.message || '').trim().split('\n').filter(Boolean).pop() || 'agy usage failed';
    data = { available: false, at: now, error: msg.replace(/^Error:\s*/i, '').slice(0, 200), missing: e.code === 'ENOENT' };
  }
  agyCache = { at: now, data };
  return data;
}
