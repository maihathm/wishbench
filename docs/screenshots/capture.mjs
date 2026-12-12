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

const PORT = Number(process.env.SHOTS_PORT || 8801), SHARE_PORT = PORT + 1;
const HUB = `http://127.0.0.1:${PORT}`;
const OUT = path.resolve(process.env.SHOTS_OUT || import.meta.dirname);
const MAX_BYTES = Number(process.env.SHOTS_MAX_KB || 400) * 1024;
const ALL_LANGS = ['en', 'vi', 'zh-CN', 'ja', 'ko', 'es'];
const langArg = (process.argv.find((x) => x.startsWith('--lang=')) || '--lang=' + (process.env.SHOTS_LANGS || 'en')).slice(7);
const LANGS = langArg === 'all' ? ALL_LANGS : langArg.split(',').map((x) => x.trim()).filter(Boolean);
for (const l of LANGS) if (!ALL_LANGS.includes(l)) { console.error(`Unknown language ${l}. Use one of: ${ALL_LANGS.join(', ')} or all`); process.exit(1); }
// A separate Hub per locale keeps persisted chats, diffs and search results in the same language.
if (!LANGS.length) throw Error('Select at least one screenshot language');
if (LANGS.length > 1) {
  for (const lang of LANGS) {
    execFileSync(process.execPath, [import.meta.filename, '--lang=' + lang], { stdio: 'inherit' });
  }
  process.exit(0);
}
const lang = LANGS[0];
const { t, answer, files, citation, memory, pipeline } = demo.workspace(lang);
const TMP = fs.mkdtempSync(path.join(process.env.SHOTS_TMP || os.tmpdir(), 'mynas-shots-'));
const ROOT = path.join(TMP, 'workspace');
const demoHome = path.join(TMP, 'home');
const FAKE = path.join(TMP, 'fakebin');
const REMOTE = path.join(TMP, 'remotebin');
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
  const mamba = p.slug === '2023-gu-mamba';
  w(`papers/${p.slug}/meta.yaml`, demo.metaYaml({ ...p, summary: mamba ? t.summary : '' }));
  w(`papers/${p.slug}/notes.md`, mamba ? `## ${p.last_read} · ${t.page} 14\n${t.note}\n\n${t.next}\n` : '');
}
for (const [rel, text] of Object.entries(files)) w(rel, text);
const LAB = 'research/ssm-sweep';
w(`${LAB}/status.json`, JSON.stringify(pipeline));
w(`${LAB}/docs/FINDINGS.md`, files['notes/reading-plan.md']);
w(`${LAB}/papers.json`, JSON.stringify(demo.PAPERS.slice(0, 2).map(p => ({
  id: p.arxiv, title: p.title, authors: p.authors.join(', '), year: p.year,
  venue: p.venue, area: 'SSM', verified: true, ideas: ['I2'],
}))));

// Emit the same stream events as the CLI, and edit a tracked file for the review.
exe(path.join(FAKE, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
if (process.argv.includes('--version')) { console.log('2.4.1 (Claude Code)'); process.exit(0); }
let input = '';
process.stdin.on('data', d => input += d).on('end', () => {
  const out = o => console.log(JSON.stringify(o));
  const message = content => out({ type: 'assistant', message: { content: [content] } });
  const tool = (name, file_path) => message({ type: 'tool_use', name, input: { file_path } });
  const session_id = 'northstar-' + Date.now().toString(36);
  out({ type: 'system', subtype: 'init', session_id, model: 'claude-sonnet-4-6' });
  const task = input.includes('notes/reading-plan.md');
  if (task) {
    tool('Read', 'notes/reading-plan.md');
    fs.appendFileSync('notes/reading-plan.md', ${JSON.stringify('- [ ] ' + t.next + '\n')});
    tool('Edit', 'notes/reading-plan.md');
  } else {
    tool('Read', 'papers/2021-gu-s4/meta.yaml');
    tool('Read', 'papers/2023-gu-mamba/notes.md');
  }
  message({ type: 'text', text: task ? ${JSON.stringify(t.added)} : ${JSON.stringify(answer)} });
  out({ type: 'result', subtype: 'success', session_id, is_error: false, result: 'ok',
    total_cost_usd: task ? 0.012 : 0.018,
    usage: { input_tokens: task ? 2500 : 4000, output_tokens: task ? 300 : 400 } });
});
`);
exe(path.join(FAKE, 'codex'), '#!/usr/bin/env sh\n[ "$1" = "--version" ] && echo "codex-cli 0.98.0"\nexit 0\n');
exe(path.join(FAKE, 'agy'), `#!/usr/bin/env sh
case "$1" in
  --version) echo "antigravity 1.5.22" ;;
  usage) echo '{"windows":[{"name":"Gemini Pro","used_percent":18}]}' ;;
esac
`);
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
case "$*" in *4242*) echo "   4242 demo        5400 python train.py";; esac
case "$*" in *5150*) echo "   5150 demo        2100 python sweep.py";; esac
exit 0
`);
exe(path.join(FAKE, 'ssh'), `#!/usr/bin/env bash
PATH="${REMOTE}:$PATH" exec sh -c "\${@: -1}"
`);
w('gpu-hosts.json', JSON.stringify([{ name: 'gpu-box', ssh: 'demo@gpu-box' }]), TMP);

// Local logs of Claude Code / Codex for the quota ledger.
const nowIso = new Date().toISOString();
w('claude-home/projects/demo/s.jsonl', [1, 2, 3, 4, 5].map((i) => JSON.stringify({ type: 'assistant', timestamp: nowIso, requestId: `r${i}`, message: { id: `m${i}`, model: 'claude-sonnet-4-6', usage: { input_tokens: 4200 * i, output_tokens: 900 * i, cache_creation_input_tokens: 0, cache_read_input_tokens: 30000 } } })).join('\n') + '\n', TMP);
const d0 = new Date();
w(`codex-home/sessions/${d0.getFullYear()}/${String(d0.getMonth() + 1).padStart(2, '0')}/${String(d0.getDate()).padStart(2, '0')}/rollout-demo.jsonl`, JSON.stringify({ timestamp: nowIso, type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 8000, cached_input_tokens: 6000, output_tokens: 700 } }, rate_limits: { primary: { used_percent: 34, window_minutes: 300, resets_at: Math.floor(Date.now() / 1000) + 5400 }, secondary: { used_percent: 61, window_minutes: 10080, resets_at: Math.floor(Date.now() / 1000) + 3 * 86400 }, plan_type: 'plus' } } }) + '\n', TMP);
w('claude-home/.credentials.json', '{"claudeAiOauth":{"accessToken":"demo","refreshToken":"demo"}}', TMP);
w('codex-home/auth.json', '{"OPENAI_API_KEY":"demo"}', TMP);
w('claude-home/wishbench-rate-limits.json', JSON.stringify({
  at: nowIso, rate_limits: {
    five_hour: { used_percentage: 23, resets_at: Math.floor(Date.now() / 1000) + 7200 },
    seven_day: { used_percentage: 41, resets_at: Math.floor(Date.now() / 1000) + 2 * 86400 },
  },
}), TMP);
fs.mkdirSync(demoHome, { recursive: true });

w('plugins/_proposed/reading-queue/plugin.json', JSON.stringify({
  id: 'reading-queue', name: t.plugin, description: t.description, version: '0.3.0',
  icon: 'book', permissions: ['read:papers'], server: 'server.mjs',
}, null, 2));
w('plugins/_proposed/reading-queue/server.mjs', `export default {
  commands: {
    list: {
      description: ${JSON.stringify(t.description)},
      async run([tag = 'ssm'], ctx) {
        const titles = [];
        for (const paper of await ctx.list('papers')) {
          if (!paper.dir) continue;
          const meta = ctx.yaml.parse(await ctx.read('papers/' + paper.name + '/meta.yaml'));
          if (meta.tags?.includes(tag)) titles.push(meta.title);
        }
        return titles.join('\\n');
      },
    },
  },
  async test(ctx) { return Array.isArray(await ctx.list('papers')); },
};
`);

// ---------- 2. services ----------
// Pick a fixed-offset time zone where it is about 10:00 now, so greetings and timestamps look like a work day.
const DEMO_TZ = (() => { let off = (10 - new Date().getUTCHours() + 24) % 24; if (off > 12) off -= 24; return off === 0 ? 'UTC' : `Etc/GMT${off > 0 ? '-' : '+'}${Math.abs(off)}`; })();
const baseEnv = {
  PATH: `${FAKE}:${process.env.PATH}`, HOME: demoHome, LANG: 'C.UTF-8', TZ: process.env.SHOTS_TZ || DEMO_TZ,
  HUB_ROOT: ROOT, HUB_MODE: 'user', HUB_PLUGIN_MARKETS: 'off', HOST: '127.0.0.1', HUB_OWNER_NAME: demo.OWNER, HUB_AUTH: 'none',
  SHADOW_GIT: path.join(TMP, 'shadow.git'), CLAUDE_CONFIG_DIR: path.join(TMP, 'claude-home'), CODEX_HOME: path.join(TMP, 'codex-home'),
  PLUGIN_REGISTRY: path.join(TMP, 'plugins-approved.json'), MEMORY_REGISTRY: path.join(TMP, 'memory-approved.json'),
  CLAUDE_ACCOUNTS_DIR: path.join(TMP, 'claude-accounts'), GPU_HOSTS: path.join(TMP, 'gpu-hosts.json'),
  HUB_USERS: path.join(TMP, 'users.json'), HUB_SESSIONS: path.join(TMP, 'sessions.json'), HUB_SECRETS: path.join(TMP, 'secrets.json'),
  SHARE_INTERNAL_URL: `http://127.0.0.1:${SHARE_PORT}`, SHARE_BASE_URL: `http://127.0.0.1:${SHARE_PORT}`, RESEARCH_WATCH_MS: '600000',
  DEMO_SHARE_PORT: String(SHARE_PORT),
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
async function stop(p) { if (p.exitCode !== null || p.signalCode) return; p.kill(); await new Promise((r) => p.once('exit', r)); }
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
  { name: 'overview', hash: '#/', ready: '#attn .attit', action: async page => { await page.locator('#askText').fill(t.ask); await page.locator('#askText').blur(); } },
  { name: 'library', hash: '#/library', ready: '.prow', action: async page => {
    await page.locator('#addBtn').click();
    await page.locator('#addCitation').fill(citation);
    await page.locator('#previewCitation').click();
    await page.locator('#citationRows [data-cite]').waitFor();
  } },
  { name: 'paper', hash: '#/p/2023-gu-mamba', ready: '.paper .msg.ai .musage' },
  { name: 'research', hash: '#/research/ssm-sweep', ready: '#qs [data-choice]' },
  { name: 'chat', hash: `#/chat/${ids.chat}`, ready: '.msg.ai .musage',
    action: page => page.locator('.msg.ai .musage').hover(),
  },
  { name: 'tasks', hash: '#/tasks', ready: '.bcard' },
  {
    name: 'task-diff', hash: '#/tasks', ready: '.bcard',
    action: async (page) => {
      await page.locator(`.bcard[data-id="${ids.task}"]`).first().click();
      const row = page.locator('.tfile[data-path="notes/reading-plan.md"]');
      await row.locator('[data-show]').click();
      await row.locator('[data-hundo]').waitFor();
      await row.scrollIntoViewIfNeeded();
    },
  },
  { name: 'files', hash: `#/files/${encodeURIComponent('notes/reading-plan.md')}`, ready: '#emode', action: page => page.locator('#emode [data-m="split"]').click() },
  { name: 'memory', hash: '#/memory', ready: '#mlist article' },
  { name: 'quota', hash: '#/', ready: '#usage .urow', clip: '#usage' },
  { name: 'gpu', hash: '#/gpu', ready: '#gpuFree' },
  { name: 'plugins', hash: '#/plugins', ready: '[data-prop]', action: async page => {
    await page.locator('#pluginFilter').selectOption('prop');
    await page.locator('[data-code="reading-queue"]').click();
    await page.locator('.plugin-digest').waitFor();
  } },
  { name: 'shares', hash: '#/shares', ready: '#art:has(option)' },
  { name: 'connections', hash: '#/connections', ready: '#runCosts', action: async page => {
    await page.locator('#runCosts summary').click();
    await page.locator('.run-cost').first().waitFor();
  } },

  {
    name: 'palette', hash: '#/', ready: '.hero h1',
    action: async (page) => { await page.keyboard.press('Control+k'); await page.locator('#palq').fill('Mamba'); await page.locator('.palit').first().waitFor(); await sleep(400); },
  },
];

async function checkFrame(page) {
  await page.evaluate(() => document.fonts.ready);
  if (await page.locator('html').getAttribute('lang') !== lang) throw Error('Incorrect UI language');
  if (await page.locator('#toast.show, .msg.error:visible').count()) throw Error('Unexpected message on ' + page.url());
}

async function capturePage(page, spec, theme) {
  await page.goto(`${HUB}/${spec.hash}`);
  if (spec.ready) await page.locator(spec.ready).first().waitFor({ timeout: 8000 });
  if (spec.action) await spec.action(page);
  await sleep(250);
  await checkFrame(page);
  const target = spec.clip ? page.locator(spec.clip) : page;
  // Let the context and usage wrap in the fixed-width export, including the narrower paper pane.
  const style = ['paper', 'chat'].includes(spec.name) ? `
    .paper .chathead { flex-wrap: wrap; }
    .paper .chathead > .grow { flex: 1 0 75%; }
    .paper .chatacts { max-width: 100%; }
    .chathead .chatsub { flex-wrap: wrap; }
    .chathead .chatsub .ctx { flex: 1 1 100%; white-space: normal; padding: 0; border: 0; }
  ` : undefined;
  let png = await target.screenshot({ animations: 'disabled', caret: 'hide', style });
  if (spec.clip) {
    const background = await page.locator('body').evaluate(el => getComputedStyle(el).backgroundColor);
    png = await frameQuota(png, background);
  }
  await save(`${spec.name}-${theme}`, png);
}

async function frameQuota(png, background) {
  // Preserve the standalone card dimensions used by earlier releases.
  const height = ['en', 'es', 'ko'].includes(lang) ? 1668 : 1666;
  const out = await conv.evaluate(async ({ src, height, background }) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = 1228; c.height = height;
    const g = c.getContext('2d');
    g.fillStyle = background; g.fillRect(0, 0, c.width, height);
    const scale = Math.min((c.width - 64) / img.width, (height - 64) / img.height);
    const w = img.width * scale, h = img.height * scale;
    g.drawImage(img, (c.width - w) / 2, (height - h) / 2, w, h);
    return c.toDataURL('image/png').split(',')[1];
  }, { src: 'data:image/png;base64,' + png.toString('base64'), height, background });
  return Buffer.from(out, 'base64');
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
    .l{left:60px;top:36px}.d{left:400px;top:98px}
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
  // Full Chromium honors the browser locale for native controls such as file inputs.
  browser = await chromium.launch({
    channel: 'chromium',
    env: { ...process.env, LANGUAGE: lang, LANG: LOCALE[lang].replace('-', '_') + '.UTF-8',
      XDG_CONFIG_HOME: path.join(TMP, 'browser-config'), XDG_CACHE_HOME: path.join(TMP, 'browser-cache') },
    args: ['--lang=' + lang, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  conv = await (await browser.newContext()).newPage();
  fs.mkdirSync(OUT, { recursive: true });

  console.log('Seeding demo data through the Hub API');
  const post = (route, json) => api(route, { method: 'POST', body: JSON.stringify(json) });
  await post('/api/memory', { ...memory, slug: 'northstar' });
  await post('/api/shares/links', { artifact: 'reading-group-ssm.md', title: 'Northstar · ' + t.group, expiresDays: 7 });
  await post('/api/providers', { kind: 'openai', label: 'Northstar · Ollama', baseURL: 'http://127.0.0.1:11434/v1', key: 'demo', model: 'qwen3:14b' });
  const run = async (title, prompt, context) => {
    const c = await post('/api/chats', { agent: 'claude', context, title });
    await post(`/api/chats/${c.id}/messages`, { text: prompt });
    await idle(c.id);
    return c;
  };
  const chat = await run('S4 × Mamba', t.ask, '2023-gu-mamba');
  const task = await run(t.plan + ' · 4K', t.prompt, '');
  const changes = await api(`/api/chats/${task.id}/changes`);
  if (!changes.runs.some(r => r.files.some(f => f.path === 'notes/reading-plan.md'))) throw Error('Missing demo diff');
  await api('/api/usage?fresh=1').catch(() => {});
  await api('/api/gpu?fresh=1').catch(() => {});

  const ids = { chat: chat.id, task: task.id };
  DIR = path.join(OUT, lang);
  for (const theme of ['light', 'dark']) {
    console.log(`[${lang}] Desktop ${VIEW.width}×${VIEW.height} @2x, ${theme}`);
    const desktop = { viewport: VIEW, deviceScaleFactor: 2, colorScheme: theme, locale: LOCALE[lang], timezoneId: baseEnv.TZ };
    const ctx = await browser.newContext(desktop);
    // The memory API returns display labels alongside the entries. Localize that
    // demo metadata too, so the category matches the proposal and project text.
    await ctx.route('**/api/memory', async route => {
      const response = await route.fetch();
      const data = await response.json();
      await route.fulfill({ response, json: { ...data, types: { ...data.types, ...t.memoryTypes } } });
    });
    const page = await ctx.newPage();
    for (const spec of pages(ids)) {
      if (ONLY && !ONLY.has(spec.name)) continue;
      // Give the research chart room for its axes while keeping the same 2880×1800 export.
      if (spec.name === 'research') {
        const wide = await browser.newPage({ ...desktop, viewport: { width: 1800, height: 1125 }, deviceScaleFactor: 1.6 });
        await capturePage(wide, spec, theme);
        await wide.close();
      } else {
        await capturePage(page, spec, theme);
      }
    }
    await ctx.close();
  }

  if (!ONLY || ONLY.has('phone')) {
    console.log(`[${lang}] Phone 390×844`);
    for (const [name, hash, theme] of [['phone-overview', '#/', 'light'], ['phone-paper', '#/p/2023-gu-mamba', 'dark']]) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, colorScheme: theme, locale: LOCALE[lang], timezoneId: baseEnv.TZ });
      const p = await ctx.newPage();
      await p.goto(`${HUB}/${hash}`);
      if (name === 'phone-overview') {
        await p.locator('#attn .attit').first().waitFor();
        await p.locator('#askText').waitFor();
      } else await p.locator('.paper h1').waitFor();
      await checkFrame(p);
      await save(name, await p.screenshot({ animations: 'disabled', caret: 'hide' }));
      await ctx.close();
    }
  }

  if ((!ONLY || ONLY.has('hero')) && lang === 'en') { console.log('Hero'); await heroImage(); }

  if (!ONLY || ONLY.has('login') || ONLY.has('settings')) {
    // Second short run with password login: first-run setup screen (no users), then the login screen (one owner).
    console.log('Login (HUB_AUTH=password)');
    await stop(hub);
    const { userStore } = await import(path.join(HUB_DIR, 'core/auth.mjs'));
    const shots = [['login-setup', null], ['login', 'northstar']];
    for (const [name, user] of shots) {
      if (user) {
        await userStore(baseEnv.HUB_USERS).add({ name: user, role: 'owner', password: 'demo-password-123' });
      }
      if (!user && ONLY && !ONLY.has('login')) continue;
      hub = startHub({ HUB_AUTH: 'password' });
      await waitUp(`${HUB}/api/status`);
      for (const theme of ['light', 'dark']) {
        DIR = path.join(OUT, lang);
        const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 2, colorScheme: theme, locale: LOCALE[lang], timezoneId: baseEnv.TZ });
        const p = await ctx.newPage();
        await p.goto(HUB);
        await p.locator('input[type=password]').first().waitFor();
        if (!ONLY || ONLY.has('login')) {
          await checkFrame(p);
          await save(`${name}-${theme}`, await p.screenshot({ animations: 'disabled', caret: 'hide' }));
        }
        if (user && (!ONLY || ONLY.has('settings'))) {
          const login = await ctx.request.post(HUB + '/api/auth/login', {
            headers: { 'x-hub': '1' }, data: { name: user, password: 'demo-password-123' },
          });
          if (!login.ok()) throw Error('Demo owner login failed');
          await p.reload();
          await capturePage(p, {
            name: 'settings', hash: '#/settings', ready: '#secChecks .seclist',
            action: page => page.locator('#secBox').evaluate(el => {
              el.scrollIntoView({ block: 'start' });
              window.scrollBy(0, -20);
            }),
          }, theme);
          await ctx.request.post(HUB + '/api/auth/logout', { headers: { 'x-hub': '1' } });
        }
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
  process.exit(code || Number(skipped.length > 0));
}
