#!/usr/bin/env node
// mynas — CLI cho người và agent làm việc với Wishbench bằng bash (tầng 1, rẻ nhất về token).
// Đọc/ghi thẳng file trong Wishbench, không gọi API của Hub. Không bao giờ đọc private/ hay .share/.
// Kết quả gọn dạng văn bản; thêm --json để lấy JSON.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import YAML from 'yaml';
import { search, fold } from '../core/search.mjs';
import { writeBibtex } from '../core/citations.mjs';
import { pluginManager, statusText, PERM_LABEL, ID_RE } from '../core/plugins.mjs';
import { research } from '../research.js';
import { claudeUsage, codexUsage, agyUsage } from '../core/usage.mjs';
import { gpuStatus, duration as gpuDuration } from '../core/gpu.mjs';
import { visitorI18n } from '../../share-service/visitor-i18n.js';
import { serverTranslator } from '../public/server-text.js';
import { localizePlugin } from '../public/plugin-review.js';
import os from 'node:os';

const english = visitorI18n('en');
const tr = serverTranslator(english.dictionary, english.__);
const ROOT = path.resolve(process.env.HUB_ROOT || path.join(import.meta.dirname, '../../..'));
const argv = process.argv.slice(2);
const flags = {}, pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--') { pos.push(...argv.slice(i + 1)); break; }
  if (a.startsWith('--')) { const [k, v] = a.slice(2).split('=', 2); if (v !== undefined) flags[k] = v; else if (argv[i + 1] && !argv[i + 1].startsWith('--')) flags[k] = argv[++i]; else flags[k] = true; }
  else pos.push(a);
}
const JSON_OUT = !!flags.json;
const AGENT = String(flags.agent || process.env.MYNAS_AGENT || 'agent');
const today = () => new Date().toISOString().slice(0, 10);
const die = (msg, code = 1) => { process.stderr.write(`mynas: ${msg}\n`); process.exit(code); };
const print = (text, json) => { process.stdout.write(JSON_OUT ? JSON.stringify(json ?? text, null, 1) + '\n' : String(text).replace(/\n*$/, '\n')); };
const cut = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;
async function stdinText() { if (process.stdin.isTTY) return ''; let s = ''; for await (const c of process.stdin) s += c; return s; }
async function appendLog(who, msg) { await fsp.appendFile(path.join(ROOT, 'activity.log'), `${new Date().toISOString()} | ${who} | ${String(msg).replace(/\s+/g, ' ').slice(0, 300)}\n`); }

// ---------------- trợ giúp (tải lười: chỉ in phần được hỏi) ----------------
const HELP = {
  '': `mynas <command> [--json]   (workspace: ${ROOT})
Read:   status | search <terms…> [--in papers,notes] | papers [--status reading] [--tag x] [-q term]
        paper <slug> | bib [slug…] | context [pipeline] | ideas [pipeline] [--status kill] | rejected [pipeline]
        memory | inbox | gpu | usage
Write:  note <slug> <text|-> | paper add <arxiv-id|url> [--pdf] | memory propose <slug> --type project --desc "…" (body from stdin)
        log "<activity>" [--agent codex]
Plugin: plugin list | plugin new <id> | plugin check <id> | plugin run <id> <command> [args] | plugin show <id>
Help:   mynas help <command> (e.g. mynas help plugin or mynas help layers)`,
  search: 'mynas search <terms…> [--in notes,papers,research,inbox,blog,cv,views,shares,memory,plugins] [--limit 20]\nMatches all terms, ignoring case and accents. Prints path:line and matching text.',
  papers: 'mynas papers [--status todo|reading|done] [--tag ssm] [-q term] [--star]\nPrints slug, year, status, title and tags.',
  paper: 'mynas paper <slug>          show metadata, summary and the three latest notes\nmynas paper add <arxiv-id|https://arxiv.org/abs/…> [--pdf] [--tags a,b]\nmynas paper add <url> --title "…" --authors "A, B" --year 2024 [--venue …]\nCreates papers/<slug>/ using the CLAUDE.md format. --pdf downloads the PDF via apps/tools/fetch-file.mjs.',
  bib: 'mynas bib [slug…]             export BibTeX for selected papers or the entire library',
  note: 'mynas note <slug> "<text>"   or   … | mynas note <slug> -\nAppends a "## <date> · agent" entry to papers/<slug>/notes.md.',
  context: 'mynas context [pipeline]\nShow status, active lanes, blockers, open questions, positive results and recent decisions in research/<id>/. Read before proposing a new direction.',
  ideas: 'mynas ideas [pipeline] [--status run|pos|kill|stop|hold] [-q term] [--limit 50]',
  rejected: 'mynas rejected [pipeline] [-q term]\nList ideas marked KILL or STOP with their reasons. Check before proposing similar work.',
  memory: 'mynas memory                      print approved memory/MEMORY.md\nmynas memory propose <slug> --type user|feedback|project|reference --desc "one line" [--source "chat …"] < body\nWrites to memory/_proposed/ for review in the Hub.',
  log: 'mynas log "<activity>" [--agent claude|codex|agy]   append a line to activity.log',
  gpu: 'mynas gpu [--json]   inspect local GPUs and SSH hosts in ~/.config/mynas-hub/gpu-hosts.json (env GPU_HOSTS)\nShows utilization, VRAM, temperature, idle GPUs (<10% load and VRAM), and jobs (user, PID, elapsed time). Read-only.\nHosts: [{"name":"server-a","ssh":"user@host","port":22}] (requires key-based SSH).',
  usage: 'mynas usage   show Claude usage in the five-hour window by account, remaining Codex five-hour and weekly quota, and Antigravity limits.',
  plugin: `mynas plugin list                  list installed plugins, status and commands
mynas plugin new <id> [--name "…"]  scaffold plugins/_proposed/<id>/
mynas plugin check <id>            validate the manifest, load the sandbox and run test()
mynas plugin run <id> <command> [args]  run an approved plugin command
mynas plugin show <id>             inspect manifest, permissions, routes and commands
See apps/docs/PLUGINS.md. Agents edit plugins/_proposed/ and users approve changes on the Plugins page.`,
  layers: `Agent tools, in order of cost:
1. Files, shell and mynas CLI (read/write according to CLAUDE.md; use mynas for search, context, notes and plugins).
2. Browser via CLI/DevTools for dynamic pages, using a separate profile.
3. Desktop control when a structured interface is unavailable.
4. MCP when the agent lacks shell access (e.g. web/mobile chat). Wishbench MCP exposes one tool that calls this CLI.
For large results, write a file and return its path and a summary.`,
};

// ---------------- paper ----------------
async function readMeta(slug) {
  try { return YAML.parse(await fsp.readFile(path.join(ROOT, 'papers', slug, 'meta.yaml'), 'utf8')) || {}; } catch { return null; }
}
async function allPapers() {
  const out = [];
  for (const d of await fsp.readdir(path.join(ROOT, 'papers'), { withFileTypes: true }).catch(() => [])) {
    if (!d.isDirectory() || !SLUG_RE.test(d.name)) continue;
    const m = await readMeta(d.name);
    if (m) out.push({ slug: d.name, title: String(m.title || d.name), authors: Array.isArray(m.authors) ? m.authors.map(String) : m.authors ? [String(m.authors)] : [], year: m.year ?? '', venue: m.venue || '', doi: m.doi || '', arxiv: m.arxiv || '', abstract: m.abstract || '', status: ['todo', 'reading', 'done'].includes(m.status) ? m.status : 'todo', tags: Array.isArray(m.tags) ? m.tags.map(String) : [], star: !!m.star, summary: m.summary || '', url: m.url || '', progress: m.progress || null });
  }
  return out.sort((a, b) => String(b.year).localeCompare(String(a.year)) || a.slug.localeCompare(b.slug));
}
function parseNotes(md) {
  const entries = []; let cur = null;
  for (const line of md.split(/\r?\n/)) {
    const h = /^##\s+(.+)$/.exec(line);
    if (h) { cur = { head: h[1].trim(), body: [] }; entries.push(cur); } else if (cur) cur.body.push(line);
  }
  return entries.map((e) => ({ head: e.head, text: e.body.join('\n').trim() }));
}
async function arxivMeta(id) {
  const r = await fetch(`https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`arXiv returned ${r.status}`);
  const x = await r.text();
  const entry = /<entry>([\s\S]*?)<\/entry>/.exec(x)?.[1];
  if (!entry) throw new Error('Paper not found on arXiv');
  const get = (t) => (new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(entry) || [])[1]?.replace(/\s+/g, ' ').trim() || '';
  const authors = [...entry.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map((m) => m[1].trim());
  const dec = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  return { title: dec(get('title')), authors, year: Number(get('published').slice(0, 4)) || null, abstract: dec(get('summary')) };
}
const STOP = new Set(['a', 'an', 'the', 'on', 'of', 'for', 'and', 'in', 'to', 'with', 'via', 'is', 'are', 'towards', 'toward', 'from', 'by', 'at', 'as', 'learning', 'deep', 'neural', 'using']);
function makeSlug(year, authors, title) {
  const last = fold(String(authors[0] || 'unknown').trim().split(/\s+/).pop()).replace(/[^a-z0-9]/g, '') || 'unknown';
  const words = fold(title).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !STOP.has(w));
  const kw = (words.find((w) => w.length > 3) || words[0] || 'paper').slice(0, 24);
  return `${year || 'nd'}-${last}-${kw}`;
}

// ---------------- pipeline nghiên cứu ----------------
const openLab = () => research({ root: ROOT, appendLog: async () => {} });
async function pipeline(id) {
  const lab = openLab();
  const ids = await lab.ids();
  if (!ids.length) die('No pipelines in research/');
  const pid = id || ids[0];
  if (!ids.includes(pid)) die(`Pipeline "${pid}" not found. Available: ${ids.join(', ')}`);
  const d = await lab.detail(pid);
  if (!d.data) die(`Pipeline ${pid} has no valid status.json${d.error ? `: ${tr(d.error)}` : ''}`);
  return { id: pid, ...d };
}
const ST = { run: 'running', pos: 'positive', kill: 'KILL', stop: 'STOP', hold: 'paused' };

// ---------------- lệnh ----------------
const [cmd = 'help', sub, ...rest] = pos;
const plugins = () => pluginManager({ root: ROOT, appendLog });

switch (cmd) {
  case 'help': case '-h': print(HELP[sub || ''] || HELP['']); break;

  case 'status': {
    const ps = await allPapers();
    const by = (s) => ps.filter((p) => p.status === s).length;
    const lines = [`Paper: ${ps.length} (reading ${by('reading')}, unread ${by('todo')}, finished ${by('done')})`];
    for (const p of ps.filter((x) => x.status === 'reading').slice(0, 5)) lines.push(`  reading: ${p.slug}  ${cut(p.title, 70)}${p.progress?.page ? `  (p. ${p.progress.page}/${p.progress.total || '?'})` : ''}`);
    for (const s of await openLab().summaries()) lines.push(`Pipeline ${s.id}: ${s.error ? `error: ${tr(s.error)}` : `${s.counts.run} running, ${s.counts.pos} positive, ${s.blockers} blockers${s.state?.text ? ` — ${cut(s.state.text, 120)}` : ''}`}`);
    const prop = await fsp.readdir(path.join(ROOT, 'memory/_proposed')).catch(() => []);
    if (prop.filter((f) => f.endsWith('.md')).length) lines.push(`Memories awaiting review: ${prop.filter((f) => f.endsWith('.md')).length}`);
    const pp = await plugins().proposals();
    if (pp.length) lines.push(`Plugins awaiting review: ${pp.map((x) => x.id).join(', ')}`);
    const inbox = (await fsp.readdir(path.join(ROOT, 'inbox')).catch(() => [])).filter((f) => !f.startsWith('.'));
    if (inbox.length) lines.push(`Inbox: ${inbox.length} pending`);
    print(lines.join('\n'), { papers: ps.length, reading: by('reading'), inbox: inbox.length, pluginProposals: pp.map((x) => x.id) });
    break;
  }

  case 'search': {
    const q = [sub, ...rest].filter(Boolean).join(' ');
    if (!q) die('Enter search terms, e.g. mynas search liquid time constant');
    const roots = flags.in ? String(flags.in).split(',') : undefined;
    const r = await search(ROOT, q, { roots, limit: Number(flags.limit) || 20 });
    print(r.hits.length ? r.hits.map((h) => `${h.path}${h.line ? `:${h.line}` : ''}  ${h.kind === 'name' ? '(filename)' : cut(h.text, 150)}`).join('\n') + (r.truncated ? '\n(too many files; narrow the search with --in)' : '') : 'No results.', r);
    break;
  }

  case 'papers': {
    let ps = await allPapers();
    if (flags.status) ps = ps.filter((p) => p.status === flags.status);
    if (flags.tag) ps = ps.filter((p) => p.tags.includes(String(flags.tag)));
    if (flags.star) ps = ps.filter((p) => p.star);
    const q = flags.q || sub;
    if (q) { const t = fold(q); ps = ps.filter((p) => fold(`${p.title} ${p.slug} ${p.tags.join(' ')} ${p.summary}`).includes(t)); }
    print(ps.length ? ps.map((p) => `${p.slug}  ${p.year}  ${p.status}${p.star ? ' ★' : ''}  ${cut(p.title, 80)}${p.tags.length ? `  [${p.tags.join(', ')}]` : ''}`).join('\n') : 'No matching papers.', ps);
    break;
  }

  case 'bib': {
    const ps = await allPapers();
    const chosen = pos.slice(1).filter((s) => SLUG_RE.test(s));
    const out = chosen.length ? ps.filter((p) => chosen.includes(p.slug)) : ps;
    print(writeBibtex(out), { bibtex: writeBibtex(out), count: out.length });
    break;
  }

  case 'paper': {
    if (sub === 'add') {
      const src = rest[0];
      if (!src) die(HELP.paper);
      const ax = /(?:arxiv\.org\/(?:abs|pdf)\/)?(\d{4}\.\d{4,5})(v\d+)?/.exec(src);
      let meta;
      if (ax && !flags.title) {
        const a = await arxivMeta(ax[1]);
        meta = { title: a.title, authors: a.authors, year: a.year, venue: 'arXiv', url: `https://arxiv.org/abs/${ax[1]}`, abstract: a.abstract };
      } else {
        if (!flags.title) die('For non-arXiv links, supply --title, --authors and --year');
        meta = { title: String(flags.title), authors: String(flags.authors || '').split(',').map((s) => s.trim()).filter(Boolean), year: Number(flags.year) || null, venue: String(flags.venue || ''), url: src };
      }
      const slug = flags.slug || makeSlug(meta.year, meta.authors, meta.title);
      if (!SLUG_RE.test(slug)) die(`Invalid slug: ${slug}`);
      const dir = path.join(ROOT, 'papers', slug);
      if (fs.existsSync(dir)) die(`papers/${slug}/ already exists. See: mynas paper ${slug}`);
      await fsp.mkdir(dir, { recursive: true });
      const doc = { title: meta.title, authors: meta.authors, year: meta.year, venue: meta.venue, url: meta.url, tags: flags.tags ? String(flags.tags).split(',').map((s) => s.trim()) : [], status: 'todo', star: false, progress: { page: 0, total: 0 }, added: today(), last_read: '', summary: '' };
      await fsp.writeFile(path.join(dir, 'meta.yaml'), YAML.stringify(doc));
      await fsp.writeFile(path.join(dir, 'notes.md'), '');
      let pdf = '', pdfError = '';
      if (flags.pdf && ax) {
        const r = spawnSync(process.execPath, [path.join(ROOT, 'apps/tools/fetch-file.mjs'), `https://arxiv.org/pdf/${ax[1]}`, `papers/${slug}/paper.pdf`], { encoding: 'utf8', timeout: 180000 });
        if (r.status === 0) pdf = ' + paper.pdf';
        else { pdfError = cut(r.stderr, 120) || 'unknown error'; pdf = ` (PDF download failed: ${pdfError})`; }
      }
      await appendLog(AGENT, pdfError ? `Thêm paper ${slug} (tải PDF lỗi: ${pdfError})` : `Thêm paper ${slug}${pdf}`);
      print(`Created papers/${slug}/${pdf}\n${meta.title} (${meta.year})${meta.abstract ? `\narXiv abstract: ${cut(meta.abstract, 400)}` : ''}`, { slug, ...doc });
      break;
    }
    if (!sub) die(HELP.paper);
    const m = await readMeta(sub);
    if (!m) die(`Missing papers/${sub}/meta.yaml. Search: mynas papers -q <term>`);
    const notes = parseNotes(await fsp.readFile(path.join(ROOT, 'papers', sub, 'notes.md'), 'utf8').catch(() => ''));
    const files = (await fsp.readdir(path.join(ROOT, 'papers', sub)).catch(() => [])).filter((f) => !f.startsWith('.'));
    const lines = [`${m.title} (${m.year || '?'}, ${m.venue || '?'})`, `Authors: ${(m.authors || []).join(', ')}`, `Status: ${m.status || 'todo'}${m.progress?.page ? `, p. ${m.progress.page}/${m.progress.total || '?'}` : ''} · tag: ${(m.tags || []).join(', ') || '-'} · ${m.url || ''}`, `File: ${files.join(', ')}`];
    if (m.summary) lines.push(`Summary: ${m.summary}`);
    lines.push(`Notes: ${notes.length}${notes.length > 3 ? ' (last 3)' : ''}`);
    for (const n of notes.slice(-3)) lines.push(`## ${n.head}\n${cut(n.text.replace(/!\[[^\]]*\]\([^)]*\)/g, '[image]'), 600)}`);
    print(lines.join('\n'), { slug: sub, meta: m, notes, files });
    break;
  }

  case 'note': {
    if (!sub || !SLUG_RE.test(sub)) die(HELP.note);
    if (!(await readMeta(sub))) die(`Paper not found: ${sub}`);
    let text = rest.join(' ');
    if (text === '-' || (!text && !process.stdin.isTTY)) text = await stdinText();
    text = text.trim();
    if (!text) die('Empty note');
    const file = path.join(ROOT, 'papers', sub, 'notes.md');
    const old = await fsp.readFile(file, 'utf8').catch(() => '');
    await fsp.appendFile(file, `${old && !old.endsWith('\n') ? '\n' : ''}${old.trim() ? '\n' : ''}## ${today()} · agent\n${text}\n`);
    await appendLog(AGENT, `Thêm ghi chú agent vào papers/${sub}/notes.md`);
    print(`Added entry "## ${today()} · agent" to papers/${sub}/notes.md`);
    break;
  }

  case 'context': {
    const p = await pipeline(sub);
    const d = p.data;
    const L = [`Pipeline ${p.id}${d.name ? ` (${d.name})` : ''} · updated ${d.updated || p.received || '?'}${p.stale ? ' · STALE (no update for over 2 hours)' : ''}`];
    if (d.state.text) L.push(`Status: ${d.state.text}`);
    if (d.summary) L.push(`Summary: ${cut(d.summary, 600)}`);
    if (d.lanes.length) { L.push('Active lanes:'); for (const l of d.lanes) L.push(`  ${l.lane} ${l.idea} ${cut(l.title, 80)} — stage ${l.stage}/5${l.now ? `; current: ${cut(l.now, 120)}` : ''}${l.next ? `; next: ${cut(l.next, 80)}` : ''}`); }
    if (d.blockers.length) { L.push('Blockers:'); for (const b of d.blockers) L.push(`  [${b.who || '?'}] ${b.title}${b.detail ? ` — ${cut(b.detail, 150)}` : ''}`); }
    if (d.questions.length) { L.push('Questions for the user:'); for (const q of d.questions) L.push(`  ${q.id}: ${q.title}${q.options.length ? ` (${q.options.join(' / ')})` : ''}`); }
    const count = (s) => d.ideas.filter((i) => i.status === s).length;
    L.push(`Idea: ${d.ideas.length} (running ${count('run')}, positive ${count('pos')}, KILL ${count('kill')}, STOP ${count('stop')}, paused ${count('hold')})`);
    for (const i of d.ideas.filter((x) => x.status === 'pos').slice(0, 8)) L.push(`  + ${i.id} ${cut(i.title, 80)}: ${cut(i.result, 140)}`);
    const dec = d.timeline.filter((t) => t.kind === 'decision').slice(-6);
    if (dec.length) { L.push('Recent decisions:'); for (const t of dec) L.push(`  ${String(t.at).slice(0, 10)} ${cut(t.title, 90)}${t.text ? ` — ${cut(t.text, 140)}` : ''}`); }
    if (p.docs?.length) L.push(`Documents: ${p.docs.map((x) => x.name || x).slice(0, 12).join(', ')} (read: research/${p.id}/docs/<name>)`);
    L.push(`Negative results: mynas rejected ${p.id} · All ideas: mynas ideas ${p.id}`);
    print(L.join('\n'), { id: p.id, state: d.state, summary: d.summary, lanes: d.lanes, blockers: d.blockers, questions: d.questions, positives: d.ideas.filter((x) => x.status === 'pos'), decisions: dec });
    break;
  }

  case 'ideas': case 'rejected': {
    const p = await pipeline(sub);
    let ideas = p.data.ideas;
    if (cmd === 'rejected') ideas = ideas.filter((i) => i.status === 'kill' || i.status === 'stop');
    if (flags.status) ideas = ideas.filter((i) => i.status === flags.status);
    if (flags.q) { const t = fold(flags.q); ideas = ideas.filter((i) => fold(`${i.title} ${i.idea} ${i.result}`).includes(t)); }
    const lim = Number(flags.limit) || (cmd === 'rejected' ? 200 : 60);
    const shown = ideas.slice(-lim);
    print((shown.length ? shown.map((i) => `${i.id} [${ST[i.status]}] ${cut(i.title, 90)}${i.result ? `\n    → ${cut(i.result, cmd === 'rejected' ? 260 : 140)}` : ''}`).join('\n') : 'No matching ideas.') + (ideas.length > shown.length ? `\n(${ideas.length - shown.length} older ideas hidden; use --limit or -q)` : ''), shown);
    break;
  }

  case 'memory': {
    if (sub === 'propose') {
      const slug = rest[0];
      if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug || '')) die(HELP.memory);
      if (!['user', 'feedback', 'project', 'reference'].includes(flags.type)) die('--type must be user | feedback | project | reference');
      if (!flags.desc) die('Supply --desc "one-line description"');
      const body = (flags.body ? String(flags.body) : await stdinText()).trim();
      if (!body) die('Empty body: use stdin or --body');
      if (/(password|mật khẩu|token|secret|api[_-]?key)\s*[:=]/i.test(body)) die('Keep passwords and tokens out of memory');
      const file = path.join(ROOT, 'memory/_proposed', `${slug}.md`);
      if (fs.existsSync(file)) die(`memory/_proposed/${slug}.md already exists`);
      await fsp.mkdir(path.dirname(file), { recursive: true });
      await fsp.writeFile(file, `---\n${YAML.stringify({ name: slug, description: String(flags.desc), type: flags.type, source: String(flags.source || AGENT) }).trim()}\n---\n\n${body}\n`);
      await appendLog(AGENT, `Đề xuất memory ${slug}`);
      print(`Proposed memory/_proposed/${slug}.md — awaiting review in the Hub.`);
      break;
    }
    print(await fsp.readFile(path.join(ROOT, 'memory/MEMORY.md'), 'utf8').catch(() => 'No approved memories.'));
    break;
  }

  case 'inbox': {
    const ents = (await fsp.readdir(path.join(ROOT, 'inbox'), { withFileTypes: true }).catch(() => [])).filter((e) => !e.name.startsWith('.'));
    print(ents.length ? ents.map((e) => `inbox/${e.name}${e.isDirectory() ? '/' : ''}`).join('\n') : 'Inbox is empty.', ents.map((e) => e.name));
    break;
  }

  case 'log': {
    const msg = [sub, ...rest].join(' ').trim();
    if (!msg) die(HELP.log);
    await appendLog(AGENT, msg);
    print('Updated activity.log');
    break;
  }

  case 'usage': {
    const k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
    const t = (ms) => new Date(ms).toLocaleString('en', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    const accDir = process.env.CLAUDE_ACCOUNTS_DIR || path.join(os.homedir(), '.config/mynas-hub/claude-accounts');
    const dirs = [['claude', process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')]];
    try { for (const e of fs.readdirSync(accDir, { withFileTypes: true })) if (e.isDirectory()) dirs.push([`claude@${e.name}`, path.join(accDir, e.name)]); } catch {}
    const data = {}, L = [];
    // Phần CÒN LẠI của từng khung (giống Codex, Antigravity tự hiển thị); khung đã qua giờ reset là còn 100%.
    const left = (x) => (x ? (x.stale ? '100% (reset)' : `${Math.max(0, 100 - Math.round(x.usedPercent))}%${x.resetsAt ? ` (reset ${t(x.resetsAt)})` : ''}`) : '?');
    for (const [id, dir] of dirs) {
      const u = await claudeUsage(dir); data[id] = u;
      if (!u.available) continue;
      L.push(`${id}: 5-hour window ${u.block ? `${k(u.block.tokens)} token, ${u.block.messages} messages, ends at ${t(u.block.end)}` : 'unused'} · 24 hours ${k(u.day)} · 7 days ${k(u.week)}`);
    }
    const c = await codexUsage(); data.codex = c;
    if (c.available) {
      L.push(`codex: ${c.limits ? `5-hour quota left: ${left(c.limits.primary)} · weekly ${left(c.limits.secondary)}` : 'no limit data'} · 24 hours ${k(c.day)} token`);
    }
    const a = await agyUsage(); data.agy = a;
    L.push(a.available ? `agy: ${a.windows.length ? `remaining: ${a.windows.slice(0, 6).map((x) => `${x.label} ${left(x)}`).join(' · ')}` : 'no data'}` : `agy: ${a.missing ? 'not installed' : tr(a.error)}`);
    print(L.join('\n'), data);
    break;
  }

  case 'gpu': {
    const d = await gpuStatus({ fresh: true });
    const L = [`Idle GPUs: ${d.summary.free}/${d.summary.total} · ${d.summary.jobs} job`];
    for (const h of d.hosts) {
      L.push(`\n${h.kind === 'local' ? `local (${h.target})` : `${h.name} (${h.target})`}: ${h.state === 'ok' ? `${h.gpus.filter((g) => g.free).length}/${h.gpus.length} idle` : tr(h.message)}`);
      for (const g of h.gpus) L.push(`  GPU${g.index} ${g.name}: ${g.util}% · ${g.used}/${g.total} MiB · ${g.temp}°C${g.free ? ' · IDLE' : ''}`);
      for (const j of h.jobs) L.push(`  job GPU${j.gpu ?? '?'} ${j.user} pid ${j.pid} ${j.used} MiB ${gpuDuration(j.elapsed, english.__)}: ${cut(j.args || j.process, 100)}`);
    }
    if (!d.config.exists) L.push(`\nNo SSH hosts configured. Create ${d.config.path}: [{"name":"server-a","ssh":"user@host","port":22}]`);
    for (const s of d.config.skipped) L.push(`Skipping entry «${s.name}»: ${tr(s.reason)}`);
    if (d.config.error) L.push(`${d.config.path}: ${tr(d.config.error)}`);
    print(L.join('\n'), d);
    break;
  }

  case 'plugin': {
    const pm = plugins();
    const id = rest[0];
    if (!sub || sub === 'list') {
      const ls = await pm.list(), pp = await pm.proposals();
      const L = ls.map(p => localizePlugin(p, 'en', english.__)).map((p) => `${p.id}  ${p.name}${p.version ? ` v${p.version}` : ''}  [${tr(statusText(p.status))}]${p.builtin ? ' (built-in)' : ''}  ${cut(p.description, 80)}`);
      if (pp.length) L.push('Awaiting approval:', ...pp.map((p) => `  ${p.id}  ${p.name}${p.problems.length ? `  ERROR: ${p.problems.map(tr).join('; ')}` : ''}`));
      print(L.length ? L.join('\n') : 'No plugins. Create one: mynas plugin new <id>', { installed: ls, proposed: pp });
      break;
    }
    if (!ID_RE.test(id || '')) die(`Use a valid <id> (a-z, 0-9 and hyphens). ${HELP.plugin}`);
    if (sub === 'new') {
      const dir = path.join(pm.PROPOSED, id);
      if (fs.existsSync(dir)) die(`plugins/_proposed/${id}/ already exists`);
      const tpl = path.join(import.meta.dirname, '..', 'plugins', '_template');
      await fsp.cp(tpl, dir, { recursive: true });
      const mf = JSON.parse(await fsp.readFile(path.join(dir, 'plugin.json'), 'utf8'));
      mf.id = id; mf.name = String(flags.name || id);
      await fsp.writeFile(path.join(dir, 'plugin.json'), JSON.stringify(mf, null, 2) + '\n');
      await appendLog(AGENT, `Tạo khung plugin ${id} trong plugins/_proposed/`);
      print(`Created plugins/_proposed/${id}/ (plugin.json, server.mjs, ui/index.html).\nAfter editing, run: mynas plugin check ${id}\nGuide: apps/docs/PLUGINS.md`);
      break;
    }
    if (sub === 'check') {
      const proposed = fs.existsSync(path.join(pm.PROPOSED, id));
      const r = await pm.check(id, { proposed });
      const L = [`Checking ${proposed ? 'proposal' : 'installed plugin'} ${id}:`];
      if (r.problems.length) L.push(...r.problems.map((x) => `  ERROR: ${tr(x)}`));
      if (r.describe?.json) L.push(`  route: ${r.describe.json.routes.join(', ') || '-'}`, `  commands: ${Object.keys(r.describe.json.commands).join(', ') || '-'}`);
      if (r.test) L.push(r.test.ok && r.test.status < 400 ? `  test: ${tr(r.test.text) || 'passed'}` : `  test ERROR: ${tr(r.test.error)}`);
      const bad = r.problems.length || (r.test && (!r.test.ok || r.test.status >= 400));
      L.push(bad ? 'FAIL' : 'PASS — ready for review on the Plugins page.');
      print(L.join('\n'), r);
      if (bad) process.exitCode = 1;
      break;
    }
    if (sub === 'show') {
      const manifest = await pm.get(id);
      const p = localizePlugin(manifest, 'en', english.__);
      const d = p.server && p.status === 'ok' ? await pm.rpc(id, { type: 'describe' }) : null;
      print([`${p.name} (${p.id}) ${p.version ? `v${p.version}` : ''} [${tr(statusText(p.status))}]`, p.description, `Permissions: ${p.permissions.map((x) => tr(PERM_LABEL[x] || x)).join('; ') || 'none'}`, d?.json ? `Commands: ${Object.entries(d.json.commands).map(([k, v]) => `${k}${v ? ` — ${tr(v)}` : ''}`).join('; ') || '-'}` : '', p.problems.length ? `Errors: ${p.problems.map(tr).join('; ')}` : ''].filter(Boolean).join('\n'), { ...manifest, describe: d?.json });
      pm.stopAll();
      break;
    }
    if (sub === 'run') {
      const name = rest[1];
      if (!name) die('Specify a command: mynas plugin run <id> <command> [args]');
      const r = await pm.rpc(id, { type: 'command', name, args: rest.slice(2) });
      pm.stopAll();
      if (!r.ok || r.status >= 400) die(tr(r.error) || `error ${r.status}`);
      print(tr(r.text) ?? JSON.stringify(r.json, null, 1), r.json ?? r.text);
      break;
    }
    die(HELP.plugin);
    break;
  }

  default: die(`Unknown command "${cmd}".\n${HELP['']}`);
}
