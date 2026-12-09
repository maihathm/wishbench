#!/usr/bin/env node
// Claude Code status line that also records the plan's rate limits for Wishbench.
//
// Claude Code has no command that prints quota as JSON. Its status line script, however, receives
// `rate_limits.five_hour` / `seven_day` (used_percentage, resets_at in epoch seconds) on stdin for
// Pro/Max/Ultra plans after the first reply of a session. This script saves that to
// <config dir>/wishbench-rate-limits.json, where the Hub's quota card reads it, and prints a short line.
//
//   node apps/tools/claude-statusline.mjs --install [--dir ~/.claude]    add to settings.json (keeps an existing status line)
//   node apps/tools/claude-statusline.mjs --uninstall [--dir ~/.claude]  restore what was there before
//   (used by Claude Code)  node claude-statusline.mjs [--then "<previous status line command>"]
//
// No network, no dependencies; works on Linux, macOS and Windows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const LIMITS_FILE = 'wishbench-rate-limits.json';
const SELF = fileURLToPath(import.meta.url);
const MARK = 'claude-statusline.mjs';

export const configDir = (dir) => path.resolve(dir || process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'));
const q = (s) => (process.platform === 'win32' ? `"${s}"` : `'${String(s).replace(/'/g, `'\\''`)}'`);
const ourCommand = (then) => `node ${q(SELF)}${then ? ` --then ${q(then)}` : ''}`;

function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; } }
function writeJson(f, obj) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  fs.renameSync(tmp, f);
}

/** Status of the status line in one Claude config dir: {installed, other, limits}. */
export function statuslineState(dir) {
  const d = configDir(dir);
  let s = {};
  try { s = readJson(path.join(d, 'settings.json')); } catch {}
  const cmd = s.statusLine?.command || '';
  return { installed: cmd.includes(MARK), other: !!cmd && !cmd.includes(MARK), limits: readLimits(d) };
}

/** Adds (or keeps) the status line in settings.json. An existing command keeps running after ours (--then). */
export function install(dir) {
  const d = configDir(dir), f = path.join(d, 'settings.json');
  const s = readJson(f);
  const cur = s.statusLine?.type === 'command' ? s.statusLine.command || '' : '';
  if (cur.includes(MARK)) return { changed: false, file: f };
  if (s.statusLine && s.statusLine.type !== 'command') throw new Error(`${f}: statusLine is not a command; edit it by hand`);
  if (cur && process.platform === 'win32' && cur.includes('"')) throw new Error(`${f}: the existing status line has quotes; on Windows chain it by hand: node "${SELF}" --then "<your command>"`);
  s.statusLine = { ...(s.statusLine || {}), type: 'command', command: ourCommand(cur) };
  writeJson(f, s);
  return { changed: true, file: f, chained: !!cur };
}

/** Removes our status line and restores the previous command, if any. */
export function uninstall(dir) {
  const d = configDir(dir), f = path.join(d, 'settings.json');
  const s = readJson(f);
  const cur = s.statusLine?.command || '';
  if (!cur.includes(MARK)) return { changed: false, file: f };
  const prev = parseThen(cur);
  if (prev) s.statusLine.command = prev; else delete s.statusLine;
  writeJson(f, s);
  return { changed: true, file: f, restored: !!prev };
}
function parseThen(cmd) {
  const m = cmd.match(/--then (['"])([\s\S]*)\1\s*$/);
  if (!m) return '';
  return m[1] === "'" ? m[2].replace(/'\\''/g, "'") : m[2];
}

/** Saved limits, normalized like the Codex ones: {at, primary, secondary, spend} with usedPercent, windowMinutes, resetsAt (ms), stale. */
export function readLimits(dir, now = Date.now()) {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(path.join(configDir(dir), LIMITS_FILE), 'utf8')); } catch { return null; }
  const w = (x, minutes) => {
    if (!x || typeof x.used_percentage !== 'number') return null;
    const resetsAt = Number(x.resets_at) > 0 ? Number(x.resets_at) * 1000 : null;
    return { usedPercent: x.used_percentage, windowMinutes: minutes, resetsAt, stale: !!(resetsAt && resetsAt < now) };
  };
  const r = raw.rate_limits || {};
  const out = { at: Date.parse(raw.at) || null, primary: w(r.five_hour, 300), secondary: w(r.seven_day, 10080), spend: w(r.spend_limit, 0) };
  return out.primary || out.secondary || out.spend ? out : null;
}

function record(input) {
  const r = input?.rate_limits;
  if (!r || typeof r !== 'object') return;
  const keep = {};
  for (const k of ['five_hour', 'seven_day', 'spend_limit']) {
    const x = r[k];
    if (x && typeof x.used_percentage === 'number') keep[k] = { used_percentage: x.used_percentage, ...(Number(x.resets_at) > 0 ? { resets_at: Number(x.resets_at) } : {}) };
  }
  if (!Object.keys(keep).length) return;
  try { writeJson(path.join(configDir(), LIMITS_FILE), { at: new Date().toISOString(), model: input.model?.id || null, rate_limits: keep }); } catch {}
}

function line(input) {
  const r = input?.rate_limits || {};
  const pct = (x) => (typeof x?.used_percentage === 'number' ? `${Math.round(x.used_percentage)}%` : null);
  const parts = [input?.model?.display_name || input?.model?.id || 'Claude'];
  if (pct(r.five_hour)) parts.push(`5h ${pct(r.five_hour)}`);
  if (pct(r.seven_day)) parts.push(`7d ${pct(r.seven_day)}`);
  const ctx = input?.context_window?.used_percentage;
  if (typeof ctx === 'number') parts.push(`ctx ${Math.round(ctx)}%`);
  return parts.join(' · ');
}

function main(argv) {
  const dirAt = argv.indexOf('--dir');
  const dir = dirAt >= 0 ? argv[dirAt + 1] : undefined;
  if (argv.includes('--install')) {
    const r = install(dir);
    console.log(r.changed ? `Status line added to ${r.file}${r.chained ? ' (your previous status line still runs after it)' : ''}. Restart Claude Code; the Hub shows 5-hour/7-day % after the next reply.` : `Already installed in ${r.file}.`);
    return;
  }
  if (argv.includes('--uninstall')) {
    const r = uninstall(dir);
    console.log(r.changed ? `Removed from ${r.file}${r.restored ? '; previous status line restored' : ''}.` : `Not installed in ${r.file}.`);
    return;
  }
  if (argv.includes('--help') || argv.includes('-h')) { console.log(fs.readFileSync(SELF, 'utf8').split('\n').slice(1, 12).map((l) => l.replace(/^\/\/ ?/, '')).join('\n')); return; }
  // Status line mode: stdin is Claude Code's session JSON.
  let text = '';
  try { text = fs.readFileSync(0, 'utf8'); } catch {}
  let input = null;
  try { input = JSON.parse(text); } catch {}
  record(input);
  const thenAt = argv.indexOf('--then');
  if (thenAt >= 0 && argv[thenAt + 1]) {
    const r = spawnSync(argv[thenAt + 1], { shell: true, input: text, encoding: 'utf8', timeout: 4000 });
    if (r.stdout) { process.stdout.write(r.stdout); return; }
  }
  process.stdout.write(line(input) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) main(process.argv.slice(2));
