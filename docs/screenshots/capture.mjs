#!/usr/bin/env node
// Reproducible README screenshots with invented demo data only.
//
//   node docs/screenshots/capture.mjs            (from the repo root, after `npm ci` + `npx playwright install chromium` in research-hub/)
//
// What it does:
//   1. builds a throwaway workspace in a temp dir from examples/workspace + docs/screenshots/demo/data.mjs;
//   2. puts fake `claude`, `codex`, `agy`, `nvidia-smi`, `ssh`, `tailscale` on PATH (no real agent or GPU is used);
//   3. starts research-hub/server.js on :8801 and share-service on :8802 with HOME and every state path in the temp dir;
//   4. drives a chat and an agent task through the Hub API, so the task board shows a real before/after diff;
//   5. captures every page in light and dark at 1440×900 (@2x), two phone shots, the login screens and a hero image;
//   6. writes WebP files into docs/screenshots/<lang>/ (hero.webp/hero.png from English into docs/screenshots/)
//      and removes the temp dir.
//
//   --lang=en          UI language(s) to capture, comma-separated, or "all" (en, vi, zh-CN, ja, ko, es). Default: en.
//                      Each README shows the screenshots of its own language.
//
// Env: SHOTS_TMP (parent of the temp dir), SHOTS_OUT (output dir), SHOTS_KEEP=1 (keep the temp dir),
//      SHOTS_ONLY=overview,library (capture a subset), SHOTS_MAX_KB (target size per image, default 400).
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as demo from './demo/data.mjs';

const REPO = path.resolve(import.meta.dirname, '../..');
const HUB_DIR = path.join(REPO, 'research-hub');
const { chromium } = await import(path.join(HUB_DIR, 'node_modules/playwright/index.mjs')).catch(() => {
  console.error('Playwright not found. Run: cd research-hub && npm ci && npx playwright install chromium');
  process.exit(1);
});

const PORT = 8801, SHARE_PORT = 8802;
const HUB = `http://127.0.0.1:${PORT}`;
const OUT = path.resolve(process.env.SHOTS_OUT || import.meta.dirname);
const TMP = fs.mkdtempSync(path.join(process.env.SHOTS_TMP || os.tmpdir(), 'mynas-shots-'));
const ROOT = path.join(TMP, 'workspace');
const HOME = path.join(TMP, 'home');
const FAKE = path.join(TMP, 'fakebin');
const REMOTE = path.join(TMP, 'remotebin');
const MAX_BYTES = Number(process.env.SHOTS_MAX_KB || 400) * 1024;
const ALL_LANGS = ['en', 'vi', 'zh-CN', 'ja', 'ko', 'es'];
const langArg = (process.argv.find((x) => x.startsWith('--lang=')) || '--lang=' + (process.env.SHOTS_LANGS || 'en')).slice(7);
const LANGS = langArg === 'all' ? ALL_LANGS : langArg.split(',').map((x) => x.trim()).filter(Boolean);
for (const l of LANGS) if (!ALL_LANGS.includes(l)) { console.error(`Unknown language ${l}. Use one of: ${ALL_LANGS.join(', ')} or all`); process.exit(1); }
// Browser locale per UI language (the Hub picks its language from navigator.languages).
const LOCALE = { en: 'en-US', vi: 'vi-VN', 'zh-CN': 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', es: 'es-ES' };
let DIR = OUT; // where save() writes; set per language
const ONLY = process.env.SHOTS_ONLY ? new Set(process.env.SHOTS_ONLY.split(',')) : null;
const VIEW = { width: 1440, height: 900 };
const written = [], skipped = [];
const warn = (m) => { console.warn(`  ! ${m}`); skipped.push(m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const w = (rel, text, base = ROOT) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const exe = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text, { mode: 0o755 }); };

// ---------- 1. demo workspace ----------
fs.cpSync(path.join(REPO, 'examples/workspace'), ROOT, { recursive: true });
for (const p of demo.PAPERS) {
  w(`papers/${p.slug}/meta.yaml`, demo.metaYaml(p));
  w(`papers/${p.slug}/notes.md`, demo.notesMd(p));
}
for (const [rel, text] of Object.entries(demo.FILES)) w(rel, text);
w('activity.log', demo.ACTIVITY.map((a) => a.join(' | ')).join('\n') + '\n');
const LAB = 'research/ssm-sweep';
w(`${LAB}/status.json`, JSON.stringify(demo.pipelineStatus(new Date().toISOString()), null, 1));
w(`${LAB}/papers.json`, JSON.stringify(demo.PIPELINE_PAPERS, null, 1));
for (const [n, t] of Object.entries(demo.PIPELINE_DOCS)) w(`${LAB}/docs/${n}`, t);
w(`${LAB}/paper-notes/2312.00752.md`, '# Mamba\n\nSelection = input-dependent Δ, B, C. See FINDINGS.md for what replicated at 130M.\n');

// Fake agent CLI: answers in Claude Code's stream-json format. A prompt mentioning "related-work"
// edits files, so the Hub's before/after snapshot has something to show.
const today = new Date().toLocaleDateString('sv-SE');
exe(path.join(FAKE, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
if (process.argv.includes('--version')) { console.log('2.4.1 (Claude Code)'); process.exit(0); }
let input = ''; process.stdin.on('data', (d) => input += d).on('end', main);
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tool = (name, input) => out({ type: 'assistant', message: { content: [{ type: 'tool_use', name, input }] } });
const say = (text) => out({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
async function main() {
  const sid = 'demo-' + Date.now().toString(36);
  out({ type: 'system', subtype: 'init', session_id: sid });
  await wait(200);
  if (/related-work/.test(input)) {
    tool('Read', { file_path: 'papers/2023-gu-mamba/notes.md' });
    tool('Read', { file_path: 'papers/2023-peng-rwkv/meta.yaml' });
    await wait(200);
    fs.writeFileSync('notes/related-work-ssm.md', ${JSON.stringify(`# Related work: Mamba vs RWKV

Both replace attention with a linear-time recurrence. They differ in *what* decides how much to forget.

| | Mamba (arXiv:2312.00752) | RWKV (arXiv:2305.13048) |
|---|---|---|
| Forgetting | input-dependent Δ (selection) | learned per-channel decay w |
| Training | parallel selective scan | parallel over time (WKV) |
| Inference | O(1) state per token | O(1) state per token |

Open question for the pipeline: does a token-shift (RWKV) help on top of selective Δ (Mamba)? Logged as I13 in IDEAS.md.
`)});
    tool('Write', { file_path: 'notes/related-work-ssm.md' });
    fs.appendFileSync('papers/2023-gu-mamba/notes.md', ${JSON.stringify(`\n## ${today} · agent\nComparison with RWKV written to notes/related-work-ssm.md. Key difference: Mamba's forgetting rate Δ depends on the input, RWKV's decay w does not.\n`)});
    tool('Edit', { file_path: 'papers/2023-gu-mamba/notes.md' });
    const ideas = fs.readFileSync('notes/ssm-ideas.md', 'utf8');
    fs.writeFileSync('notes/ssm-ideas.md', ideas.replace('3. **Hybrid layer ratio.**', '3. **Token shift + selective Δ.** RWKV-style shift before the SSM; see notes/related-work-ssm.md.\\n4. **Hybrid layer ratio.**'));
    tool('Edit', { file_path: 'notes/ssm-ideas.md' });
    await wait(200);
    say('Done. I wrote **notes/related-work-ssm.md** (comparison table), appended an agent entry to the Mamba notes and added idea 3 to notes/ssm-ideas.md. Your own notes were not changed.');
  } else {
    tool('Read', { file_path: 'papers/2023-gu-mamba/notes.md' });
    tool('Read', { file_path: 'papers/2021-gu-s4/meta.yaml' });
    await wait(300);
    say(${JSON.stringify(demo.CHAT_ANSWER)});
  }
  out({ type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: sid, usage: { input_tokens: 5200, output_tokens: 640 } });
}
`);
exe(path.join(FAKE, 'codex'), '#!/usr/bin/env sh\n[ "$1" = "--version" ] && echo "codex-cli 0.98.0"\nexit 0\n');
exe(path.join(FAKE, 'agy'), '#!/usr/bin/env sh\n[ "$1" = "--version" ] && echo "antigravity 1.4.0"\nexit 0\n');
exe(path.join(FAKE, 'tailscale'), '#!/usr/bin/env sh\necho \'{"BackendState":"Running","Self":{"Online":true}}\'\n');
// nvidia-smi: prints exactly the columns asked for in --query-gpu / --query-compute-apps (same approach as tests/e2e.mjs).
const fakeSmi = (gpus, apps) => `#!${process.execPath}
const G = ${JSON.stringify(gpus)}, A = ${JSON.stringify(apps)};
const q = process.argv.find((x) => /^--query-(gpu|compute-apps)=/.test(x));
if (q) { const keys = q.split('=')[1].split(','); const rows = q.includes('compute-apps') ? A : G; if (rows.length) console.log(rows.map((r) => keys.map((k) => r[k]).join(', ')).join('\\n')); }
`;
const gpu = (host, i, name, util, used, total, temp) => ({ index: i, uuid: `GPU-${host}-${i}`, name, 'utilization.gpu': util, 'memory.used': used, 'memory.total': total, 'temperature.gpu': temp });
exe(path.join(FAKE, 'nvidia-smi'), fakeSmi([gpu('local', 0, 'NVIDIA GeForce RTX 4090', 12, 2100, 24564, 41)], []));
const rg = [0, 1, 2, 3].map((i) => gpu('box', i, 'NVIDIA A100-SXM4-80GB', [96, 88, 0, 0][i], [61000, 52000, 4, 4][i], 81920, [71, 66, 31, 30][i]));
exe(path.join(REMOTE, 'nvidia-smi'), fakeSmi(rg, [
  { gpu_uuid: rg[0].uuid, pid: 4242, process_name: 'python3', used_memory: 60500 },
  { gpu_uuid: rg[1].uuid, pid: 5150, process_name: 'python3', used_memory: 51500 },
]));
exe(path.join(REMOTE, 'ps'), `#!/usr/bin/env sh
case "$*" in *4242*) echo "   4242 alex        5400 python train.py --config ssm-130m.yaml --idea I10";; esac
case "$*" in *5150*) echo "   5150 sam         2100 python sweep.py --idea I12 --seed 2";; esac
exit 0
`);
exe(path.join(FAKE, 'ssh'), `#!/usr/bin/env bash
PATH="${REMOTE}:$PATH" exec sh -c "\${@: -1}"
`);
w('gpu-hosts.json', JSON.stringify([{ name: 'gpu-box', ssh: 'alex@gpu-box' }]), TMP);

// Local logs of Claude Code / Codex for the quota ledger.
const nowIso = new Date().toISOString();
w('claude-home/projects/demo/s.jsonl', [1, 2, 3, 4, 5].map((i) => JSON.stringify({ type: 'assistant', timestamp: nowIso, requestId: `r${i}`, message: { id: `m${i}`, model: 'claude-opus-5-5', usage: { input_tokens: 4200 * i, output_tokens: 900 * i, cache_creation_input_tokens: 0, cache_read_input_tokens: 30000 } } })).join('\n') + '\n', TMP);
const d0 = new Date();
w(`codex-home/sessions/${d0.getFullYear()}/${String(d0.getMonth() + 1).padStart(2, '0')}/${String(d0.getDate()).padStart(2, '0')}/rollout-demo.jsonl`, JSON.stringify({ timestamp: nowIso, type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 8000, cached_input_tokens: 6000, output_tokens: 700 } }, rate_limits: { primary: { used_percent: 34, window_minutes: 300, resets_at: Math.floor(Date.now() / 1000) + 5400 }, secondary: { used_percent: 61, window_minutes: 10080, resets_at: Math.floor(Date.now() / 1000) + 3 * 86400 }, plan_type: 'plus' } } }) + '\n', TMP);
w('claude-accounts/work/.credentials.json', '{"claudeAiOauth":{"accessToken":"demo","refreshToken":"demo"}}', TMP);
fs.mkdirSync(HOME, { recursive: true });

// ---------- 2. services ----------
// Pick a fixed-offset time zone where it is about 10:00 now, so greetings and timestamps look like a work day.
const DEMO_TZ = (() => { let off = (10 - new Date().getUTCHours() + 24) % 24; if (off > 12) off -= 24; return off === 0 ? 'UTC' : `Etc/GMT${off > 0 ? '-' : '+'}${Math.abs(off)}`; })();
const baseEnv = {
  PATH: `${FAKE}:${process.env.PATH}`, HOME, LANG: 'C.UTF-8', TZ: process.env.SHOTS_TZ || DEMO_TZ,
  HUB_ROOT: ROOT, HOST: '127.0.0.1', HUB_OWNER_NAME: demo.OWNER, HUB_AUTH: 'none',
  SHADOW_GIT: path.join(TMP, 'shadow.git'), CLAUDE_CONFIG_DIR: path.join(TMP, 'claude-home'), CODEX_HOME: path.join(TMP, 'codex-home'),
  PLUGIN_REGISTRY: path.join(TMP, 'plugins-approved.json'), MEMORY_REGISTRY: path.join(TMP, 'memory-approved.json'),
  CLAUDE_ACCOUNTS_DIR: path.join(TMP, 'claude-accounts'), GPU_HOSTS: path.join(TMP, 'gpu-hosts.json'),
  HUB_USERS: path.join(TMP, 'users.json'), HUB_SESSIONS: path.join(TMP, 'sessions.json'), HUB_SECRETS: path.join(TMP, 'secrets.json'),
  SHARE_BASE_URL: `http://127.0.0.1:${SHARE_PORT}`, RESEARCH_WATCH_MS: '600000',
  DEMO_SHARE_PORT: String(SHARE_PORT), DEMO_HOSTNAME: 'mynas-demo',
};
const procs = [];
let hubLog = '';
function startHub(extra = {}) {
  const p = spawn(process.execPath, ['--import', path.join(import.meta.dirname, 'demo/preload.mjs'), 'server.js'],
    { cwd: HUB_DIR, env: { ...baseEnv, PORT: String(PORT), ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', (d) => { hubLog += d; }); p.stderr.on('data', (d) => { hubLog += d; });
  procs.push(p);
  return p;
}
function startShare() {
  const p = spawn(process.execPath, ['server.js'], { cwd: path.join(REPO, 'share-service'), env: { ...baseEnv, PORT: String(SHARE_PORT) }, stdio: 'ignore' });
  procs.push(p);
}
async function stop(p) { if (p.exitCode !== null) return; p.kill(); await new Promise((r) => p.once('exit', r)); }
async function waitUp(url) {
  for (let i = 0; i < 75; i++) { try { await fetch(url); return; } catch { await sleep(200); } }
  throw new Error(`${url} did not start.\n${hubLog.slice(-1500)}`);
}
const api = async (p, opts = {}) => {
  const r = await fetch(HUB + p, { ...opts, headers: { 'x-hub': '1', 'content-type': 'application/json', ...(opts.headers || {}) } });
  if (!r.ok) throw new Error(`${opts.method || 'GET'} ${p}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return r.json();
};
const idle = async (id) => { for (let i = 0; i < 100; i++) { const c = await api(`/api/chats/${id}`); if (!c.running) return c; await sleep(150); } throw new Error('agent kept running'); };

// ---------- 3. image helpers ----------
let browser, conv;
async function toWebp(png, maxBytes = MAX_BYTES) {
  // Encode in Chromium (no image tools needed): lower quality, then scale, until under the size target.
  return Buffer.from(await conv.evaluate(async ({ b64, maxBytes }) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    let best = null;
    for (const scale of [1, 0.85, 0.7]) {
      const c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
      for (const q of [0.9, 0.82, 0.74, 0.66, 0.58]) {
        const url = c.toDataURL('image/webp', q); const b = url.slice(url.indexOf(',') + 1);
        best = b;
        if (b.length * 0.75 <= maxBytes) return b;
      }
    }
    return best;
  }, { b64: png.toString('base64'), maxBytes }), 'base64');
}
async function save(name, png, { webp = true } = {}) {
  fs.mkdirSync(DIR, { recursive: true });
  const file = path.join(DIR, webp ? `${name}.webp` : `${name}.png`);
  fs.writeFileSync(file, webp ? await toWebp(png) : png);
  written.push(file);
  console.log(`  ✓ ${path.relative(OUT, file)} (${Math.round(fs.statSync(file).size / 1024)} KB)`);
}

// ---------- 4. pages ----------
// Each entry: name, hash, optional ready selector, optional action (run after load), optional element to clip.
const pages = (ids) => [
  { name: 'overview', hash: '#/', ready: '.hero h1' },
  { name: 'library', hash: '#/library', ready: '.prow' },
  { name: 'paper', hash: '#/p/2023-gu-mamba', ready: 'h1' },
  { name: 'research', hash: '#/research/ssm-sweep', wait: 1200 },
  { name: 'chat', hash: `#/chat/${ids.chat}`, ready: '.msg.ai' },
  { name: 'tasks', hash: '#/tasks', ready: '.bcard' },
  {
    name: 'task-diff', hash: '#/tasks', ready: '.bcard',
    action: async (page) => {
      await page.locator(`.bcard[data-id="${ids.task}"]`).first().click();
      const row = page.locator('.tfile[data-path="notes/ssm-ideas.md"]');
      await row.locator('[data-show]').click();
      await row.locator('.tdiff').waitFor();
      await row.scrollIntoViewIfNeeded();
    },
  },
  { name: 'files', hash: `#/files/${encodeURIComponent('notes/reading-plan.md')}`, wait: 1200 },
  { name: 'memory', hash: '#/memory', wait: 900 },
  { name: 'quota', hash: '#/usage', fallback: { hash: '#/', clip: '#usage' } },
  { name: 'gpu', hash: '#/gpu', ready: '#gpuFree' },
  { name: 'plugins', hash: '#/plugins', ready: '.pcard' },
  { name: 'shares', hash: '#/shares', wait: 900 },
  { name: 'connections', hash: '#/connections', wait: 1200 },
  { name: 'settings', hash: '#/settings', wait: 900 },
  {
    name: 'palette', hash: '#/', ready: '.hero h1',
    action: async (page) => { await page.keyboard.press('Control+k'); await page.locator('#palq').fill('selective'); await page.locator('.palit').first().waitFor(); await sleep(400); },
  },
];

// The router falls back to the overview for unknown routes (sometimes with the new menu item already highlighted):
// treat "overview content on a non-overview route" as "page does not exist yet".
const missingRoute = (page, hash) => hash !== '#/' && page.evaluate(() => !!document.querySelector('[data-nav="home"].on, main .hero h1'));

async function capturePage(page, spec, theme) {
  await page.goto(`${HUB}/${spec.hash}`);
  await page.waitForLoadState('networkidle').catch(() => {});
  await sleep(500);
  if (await missingRoute(page, spec.hash)) {
    if (!spec.fallback) { if (theme === 'light') warn(`${spec.name}: route ${spec.hash} does not exist yet, skipped`); return; }
    await page.goto(`${HUB}/${spec.fallback.hash}`);
    await sleep(900);
    const el = page.locator(spec.fallback.clip).first();
    if (!(await el.count())) { if (theme === 'light') warn(`${spec.name}: no ${spec.fallback.clip} on ${spec.fallback.hash}, skipped`); return; }
    if (theme === 'light') console.log(`  · ${spec.name}: ${spec.hash} not found, using ${spec.fallback.clip} on ${spec.fallback.hash}`);
    await el.scrollIntoViewIfNeeded();
    const box = await el.boundingBox();
    const pad = 24;
    const clip = { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), width: Math.min(VIEW.width, box.width + 2 * pad), height: Math.min(VIEW.height, box.height + 2 * pad) };
    return save(`${spec.name}-${theme}`, await page.screenshot({ clip, animations: 'disabled', caret: 'hide' }));
  }
  if (spec.ready) await page.locator(spec.ready).first().waitFor({ timeout: 8000 });
  if (spec.wait) await sleep(spec.wait);
  if (spec.action) await spec.action(page);
  await sleep(250);
  await save(`${spec.name}-${theme}`, await page.screenshot({ animations: 'disabled', caret: 'hide' }));
}

async function heroImage() {
  const src = path.join(OUT, 'en');
  const read = (n) => fs.existsSync(path.join(src, n)) ? `data:image/webp;base64,${fs.readFileSync(path.join(src, n)).toString('base64')}` : null;
  DIR = OUT;
  const [light, dark] = [read('overview-light.webp'), read('overview-dark.webp')];
  if (!light || !dark) return warn('hero: overview screenshots missing');
  const html = `<!doctype html><meta charset="utf-8"><style>
    html,body{margin:0;width:1280px;height:640px;overflow:hidden}
    body{background:radial-gradient(1200px 600px at 20% 0%,#e9eefc 0%,transparent 60%),radial-gradient(900px 500px at 100% 100%,#f3e8ff 0%,transparent 55%),linear-gradient(135deg,#f6f7fb,#eceff6);position:relative}
    img{position:absolute;width:820px;border-radius:14px;box-shadow:0 30px 60px -20px rgba(20,24,40,.35),0 12px 24px -12px rgba(20,24,40,.25),0 0 0 1px rgba(20,24,40,.08)}
    .l{left:60px;top:70px}.d{left:400px;top:150px}
  </style><img class="l" src="${light}"><img class="d" src="${dark}">`;
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 2 });
  const p = await ctx.newPage();
  await p.setContent(html);
  await p.waitForFunction(() => [...document.images].every((i) => i.complete));
  const png = await p.screenshot();
  await save('hero', png, { webp: true });
  // hero.png at 1x (1280×640): GitHub social preview size.
  await p.setViewportSize({ width: 1280, height: 640 });
  const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 1 });
  const p1 = await ctx1.newPage(); await p1.setContent(html); await p1.waitForFunction(() => [...document.images].every((i) => i.complete));
  await save('hero', await p1.screenshot(), { webp: false });
  await ctx.close(); await ctx1.close();
}

// ---------- 5. run ----------
let code = 0;
try {
  startShare();
  let hub = startHub();
  await waitUp(`${HUB}/api/status`);
  browser = await chromium.launch();
  conv = await (await browser.newContext()).newPage();
  fs.mkdirSync(OUT, { recursive: true });

  console.log('Seeding demo data through the Hub API');
  for (const m of demo.MEMORIES) await api('/api/memory', { method: 'POST', body: JSON.stringify(m) });
  // API providers for the Connections page (keys are obviously fake; nothing is called during capture).
  for (const p of [
    { kind: 'anthropic', label: 'Anthropic', key: 'sk-ant-demo-0000000000000000', model: 'claude-sonnet-5-5' },
    { kind: 'openai', label: 'Ollama (local)', baseURL: 'http://127.0.0.1:11434/v1', key: 'ollama', model: 'qwen3:14b' },
    { kind: 'openai', label: 'OpenRouter', baseURL: 'https://openrouter.ai/api/v1', key: 'sk-or-demo-0000000000000000', model: 'deepseek/deepseek-chat' },
  ]) await api('/api/providers', { method: 'POST', body: JSON.stringify(p) }).catch((e) => warn(`provider ${p.label}: ${e.message.split('\n')[0]}`));
  const cli = (...a) => execFileSync(process.execPath, [path.join(HUB_DIR, 'bin/mynas.mjs'), ...a], { env: { ...baseEnv, MYNAS_AGENT: 'claude' }, encoding: 'utf8' });
  try {
    cli('plugin', 'new', 'deadlines', '--name', 'Conference deadlines');
    const pj = path.join(ROOT, 'plugins/_proposed/deadlines/plugin.json');
    const m = JSON.parse(fs.readFileSync(pj, 'utf8'));
    fs.writeFileSync(pj, JSON.stringify({ ...m, description: 'Countdown to submission deadlines listed in notes/deadlines.md.', icon: 'clock', permissions: ['read:notes'] }, null, 2));
  } catch (e) { warn(`plugin proposal: ${e.message.split('\n')[0]}`); }
  const chat = await api('/api/chats', { method: 'POST', body: JSON.stringify({ agent: 'claude', context: '2023-gu-mamba', title: 'Compare Mamba and S4' }) });
  await api(`/api/chats/${chat.id}/messages`, { method: 'POST', body: JSON.stringify({ text: 'Compare Mamba and S4 in a short table. Use my notes.' }) });
  await idle(chat.id);
  const task = await api('/api/chats', { method: 'POST', body: JSON.stringify({ agent: 'claude', context: '', title: 'Related-work note: Mamba vs RWKV' }) });
  await api(`/api/chats/${task.id}/messages`, { method: 'POST', body: JSON.stringify({ text: demo.TASK_PROMPT }) });
  await idle(task.id);
  const ch = await api(`/api/chats/${task.id}/changes`).catch(() => null);
  if (!ch?.runs?.[0]?.files?.length) warn('task-diff: the agent run recorded no file changes');
  const side = await api('/api/chats', { method: 'POST', body: JSON.stringify({ agent: 'claude@work', context: 'research:ssm-sweep', title: 'What should I11 sweep?' }) }).catch(() => null);
  if (side) { await api(`/api/chats/${side.id}/messages`, { method: 'POST', body: JSON.stringify({ text: 'Summarize where the pipeline stands.' }) }); await idle(side.id); }
  await api('/api/usage?fresh=1').catch(() => {});
  await api('/api/gpu?fresh=1').catch(() => {});

  const ids = { chat: chat.id, task: task.id };
  for (const lang of LANGS) {
  DIR = path.join(OUT, lang);
  for (const theme of ['light', 'dark']) {
    console.log(`[${lang}] Desktop ${VIEW.width}×${VIEW.height} @2x, ${theme}`);
    const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2, colorScheme: theme, locale: LOCALE[lang], timezoneId: baseEnv.TZ });
    const page = await ctx.newPage();
    for (const spec of pages(ids)) {
      if (ONLY && !ONLY.has(spec.name)) continue;
      try { await capturePage(page, spec, theme); } catch (e) { warn(`${spec.name} (${theme}): ${e.message.split('\n')[0]}`); }
    }
    await ctx.close();
  }

  if (!ONLY || ONLY.has('phone')) {
    console.log(`[${lang}] Phone 390×844`);
    for (const [name, hash, theme] of [['phone-overview', '#/', 'light'], ['phone-paper', '#/p/2023-gu-mamba', 'dark']]) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, colorScheme: theme, locale: LOCALE[lang], timezoneId: baseEnv.TZ });
      const p = await ctx.newPage();
      await p.goto(`${HUB}/${hash}`); await p.waitForLoadState('networkidle').catch(() => {}); await sleep(900);
      await save(name, await p.screenshot({ animations: 'disabled', caret: 'hide' }));
      await ctx.close();
    }
  }

  }

  if ((!ONLY || ONLY.has('hero')) && LANGS.includes('en')) { console.log('Hero'); await heroImage(); }

  if (!ONLY || ONLY.has('login')) {
    // Second short run with password login: first-run setup screen (no users), then the login screen (one owner).
    console.log('Login (HUB_AUTH=password)');
    await stop(hub);
    const auth = await import(path.join(HUB_DIR, 'core/auth.mjs')).catch(() => null);
    const shots = [['login-setup', null], ['login', 'alex']];
    for (const [name, user] of shots) {
      if (user) {
        if (!auth?.userStore) { warn(`${name}: research-hub/core/auth.mjs not available, skipped`); continue; }
        await auth.userStore(baseEnv.HUB_USERS).add({ name: user, role: 'owner', password: 'demo-password-123' }).catch((e) => { if (e.status !== 409) throw e; });
      }
      hub = startHub({ HUB_AUTH: 'password' });
      await waitUp(`${HUB}/api/status`);
      for (const lang of LANGS) for (const theme of ['light', 'dark']) {
        DIR = path.join(OUT, lang);
        const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2, colorScheme: theme, locale: LOCALE[lang], timezoneId: baseEnv.TZ });
        const p = await ctx.newPage();
        await p.goto(`${HUB}/`); await p.waitForLoadState('networkidle').catch(() => {}); await sleep(700);
        if (!(await p.locator('input[type="password"]').count())) { if (theme === 'light') warn(`${name}: no password form with HUB_AUTH=password (login not implemented yet?), skipped`); await ctx.close(); break; }
        await save(`${name}-${theme}`, await p.screenshot({ animations: 'disabled', caret: 'hide' }));
        await ctx.close();
      }
      await stop(hub);
    }
  }
} catch (e) {
  console.error('FAILED:', e.stack || e.message);
  if (hubLog) console.error(hubLog.slice(-2000));
  code = 1;
} finally {
  await browser?.close();
  for (const p of procs) await stop(p).catch(() => {});
  if (process.env.SHOTS_KEEP) console.log(`Temp workspace kept: ${TMP}`); else fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`\n${written.length} images written to ${OUT}`);
  if (skipped.length) console.log(`Skipped / warnings:\n${skipped.map((s) => `  - ${s}`).join('\n')}`);
  process.exit(code);
}
