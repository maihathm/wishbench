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
import os from 'node:os';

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
  '': `mynas <lệnh> [--json]   (gốc: ${ROOT})
Đọc:   status | search <từ…> [--in papers,notes] | papers [--status reading] [--tag x] [-q từ]
       paper <slug> | bib [slug…] | context [pipeline] | ideas [pipeline] [--status kill] | rejected [pipeline]
       memory | inbox | gpu | usage
Ghi:   note <slug> <văn bản|-> | paper add <arxiv-id|url> [--pdf] | memory propose <slug> --type project --desc "…" (thân từ stdin)
       log "<việc đã làm>" [--agent codex]
Plugin: plugin list | plugin new <id> | plugin check <id> | plugin run <id> <lệnh> [args] | plugin show <id>
Chi tiết: mynas help <lệnh>   (ví dụ: mynas help plugin, mynas help layers)`,
  search: 'mynas search <từ…> [--in notes,papers,research,inbox,blog,cv,views,shares,memory,plugins] [--limit 20]\nKhông dấu, không phân biệt hoa thường, mọi từ phải có. In: đường dẫn:dòng  đoạn khớp.',
  papers: 'mynas papers [--status todo|reading|done] [--tag ssm] [-q từ] [--star]\nIn: slug  năm  trạng thái  tiêu đề  [tag]',
  paper: 'mynas paper <slug>          xem meta, tóm tắt, 3 ghi chú gần nhất\nmynas paper add <arxiv-id|https://arxiv.org/abs/…> [--pdf] [--tags a,b]\nmynas paper add <url> --title "…" --authors "A, B" --year 2024 [--venue …]\nTạo papers/<slug>/ đúng định dạng CLAUDE.md; --pdf tải PDF qua apps/tools/fetch-file.mjs.',
  bib: 'mynas bib [slug…]             xuất BibTeX cho các paper đã chọn, hoặc toàn bộ thư viện',
  note: 'mynas note <slug> "<văn bản>"   hoặc   … | mynas note <slug> -\nThêm mục "## <ngày> · agent" vào cuối papers/<slug>/notes.md. Không sửa mục cũ.',
  context: 'mynas context [pipeline]\nBối cảnh một pipeline nghiên cứu (research/<id>/): trạng thái, lane đang chạy, việc chặn, câu hỏi chờ, idea dương tính, quyết định gần đây. Đọc cái này trước khi đề xuất hướng mới.',
  ideas: 'mynas ideas [pipeline] [--status run|pos|kill|stop|hold] [-q từ] [--limit 50]',
  rejected: 'mynas rejected [pipeline] [-q từ]\nKết quả âm tính: idea đã KILL/STOP kèm lý do. Kiểm tra trước khi đề xuất ý tưởng để không lặp lại hướng đã thất bại.',
  memory: 'mynas memory                      in memory/MEMORY.md (đã duyệt)\nmynas memory propose <slug> --type user|feedback|project|reference --desc "một dòng" [--source "chat …"]  < thân\nChỉ ghi vào memory/_proposed/; người dùng duyệt trên Hub.',
  log: 'mynas log "<việc đã làm>" [--agent claude|codex|agy]   thêm một dòng vào activity.log',
  gpu: 'mynas gpu [--json]   GPU trên máy này và các máy SSH trong ~/.config/mynas-hub/gpu-hosts.json (env GPU_HOSTS):\nmức dùng, VRAM, nhiệt độ, GPU rảnh (tải < 10% và VRAM < 10%), job đang chạy (user, pid, thời gian). Chỉ đọc.\nFile máy: [{"name":"server-a","ssh":"user@host","port":22}] (cần khóa SSH, không hỏi mật khẩu).',
  usage: 'mynas usage   Quota còn lại của Claude (token khung 5 giờ, theo tài khoản), Codex (% còn của 5 giờ và tuần) và Antigravity. Xem trước khi giao việc lớn hoặc bàn giao.',
  plugin: `mynas plugin list                  plugin đã cài, trạng thái, lệnh
mynas plugin new <id> [--name "…"]  tạo khung plugin trong plugins/_proposed/<id>/
mynas plugin check <id>            kiểm tra manifest, nạp mã trong sandbox, chạy test()
mynas plugin run <id> <lệnh> [args]  chạy lệnh của plugin (đã duyệt) — agent dùng tính năng plugin qua đây
mynas plugin show <id>             manifest, quyền, route, lệnh
Viết plugin: đọc apps/docs/PLUGINS.md. Agent chỉ tạo/sửa trong plugins/_proposed/; người dùng duyệt trên Hub (trang Tiện ích).`,
  layers: `Thứ tự công cụ cho agent (rẻ → đắt):
1. File + bash + mynas CLI   (đọc/ghi file theo CLAUDE.md; mynas cho tìm kiếm, bối cảnh, ghi chú, plugin)
2. Trình duyệt qua CLI/DevTools khi thật cần web động (profile riêng, không dùng profile cá nhân)
3. Điều khiển desktop (computer use) khi không có cách có cấu trúc
4. MCP: chỉ khi agent không chạy được shell (app chat trên web/điện thoại). Wishbench MCP chỉ có 1 tool gọi lại CLI này.
Kết quả lớn: ghi ra file rồi trả đường dẫn + tóm tắt, đừng in cả khối vào hội thoại.`,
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
  if (!r.ok) throw new Error(`arXiv trả ${r.status}`);
  const x = await r.text();
  const entry = /<entry>([\s\S]*?)<\/entry>/.exec(x)?.[1];
  if (!entry) throw new Error('Không tìm thấy bài trên arXiv');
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
  if (!ids.length) die('Chưa có pipeline nào trong research/');
  const pid = id || ids[0];
  if (!ids.includes(pid)) die(`Không có pipeline "${pid}". Có: ${ids.join(', ')}`);
  const d = await lab.detail(pid);
  if (!d.data) die(`Pipeline ${pid} chưa có status.json hợp lệ${d.error ? `: ${d.error}` : ''}`);
  return { id: pid, ...d };
}
const ST = { run: 'đang chạy', pos: 'dương tính', kill: 'KILL', stop: 'STOP', hold: 'tạm dừng' };

// ---------------- lệnh ----------------
const [cmd = 'help', sub, ...rest] = pos;
const plugins = () => pluginManager({ root: ROOT, appendLog });

switch (cmd) {
  case 'help': case '-h': print(HELP[sub || ''] || HELP['']); break;

  case 'status': {
    const ps = await allPapers();
    const by = (s) => ps.filter((p) => p.status === s).length;
    const lines = [`Paper: ${ps.length} (đang đọc ${by('reading')}, chưa đọc ${by('todo')}, xong ${by('done')})`];
    for (const p of ps.filter((x) => x.status === 'reading').slice(0, 5)) lines.push(`  đang đọc: ${p.slug}  ${cut(p.title, 70)}${p.progress?.page ? `  (tr. ${p.progress.page}/${p.progress.total || '?'})` : ''}`);
    for (const s of await openLab().summaries()) lines.push(`Pipeline ${s.id}: ${s.error ? `lỗi: ${s.error}` : `${s.counts.run} đang chạy, ${s.counts.pos} dương tính, ${s.blockers} việc chặn${s.state?.text ? ` — ${cut(s.state.text, 120)}` : ''}`}`);
    const prop = await fsp.readdir(path.join(ROOT, 'memory/_proposed')).catch(() => []);
    if (prop.filter((f) => f.endsWith('.md')).length) lines.push(`Memory chờ duyệt: ${prop.filter((f) => f.endsWith('.md')).length}`);
    const pp = await plugins().proposals();
    if (pp.length) lines.push(`Plugin chờ duyệt: ${pp.map((x) => x.id).join(', ')}`);
    const inbox = (await fsp.readdir(path.join(ROOT, 'inbox')).catch(() => [])).filter((f) => !f.startsWith('.'));
    if (inbox.length) lines.push(`Inbox: ${inbox.length} mục chờ xử lý`);
    print(lines.join('\n'), { papers: ps.length, reading: by('reading'), inbox: inbox.length, pluginProposals: pp.map((x) => x.id) });
    break;
  }

  case 'search': {
    const q = [sub, ...rest].filter(Boolean).join(' ');
    if (!q) die('cần từ khóa. Ví dụ: mynas search liquid time constant');
    const roots = flags.in ? String(flags.in).split(',') : undefined;
    const r = await search(ROOT, q, { roots, limit: Number(flags.limit) || 20 });
    print(r.hits.length ? r.hits.map((h) => `${h.path}${h.line ? `:${h.line}` : ''}  ${h.kind === 'name' ? '(tên file)' : cut(h.text, 150)}`).join('\n') + (r.truncated ? '\n(đã dừng sớm vì quá nhiều file; thu hẹp bằng --in)' : '') : 'Không thấy kết quả.', r);
    break;
  }

  case 'papers': {
    let ps = await allPapers();
    if (flags.status) ps = ps.filter((p) => p.status === flags.status);
    if (flags.tag) ps = ps.filter((p) => p.tags.includes(String(flags.tag)));
    if (flags.star) ps = ps.filter((p) => p.star);
    const q = flags.q || sub;
    if (q) { const t = fold(q); ps = ps.filter((p) => fold(`${p.title} ${p.slug} ${p.tags.join(' ')} ${p.summary}`).includes(t)); }
    print(ps.length ? ps.map((p) => `${p.slug}  ${p.year}  ${p.status}${p.star ? ' ★' : ''}  ${cut(p.title, 80)}${p.tags.length ? `  [${p.tags.join(', ')}]` : ''}`).join('\n') : 'Không có paper khớp.', ps);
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
        if (!flags.title) die('link không phải arXiv: cần --title, --authors, --year');
        meta = { title: String(flags.title), authors: String(flags.authors || '').split(',').map((s) => s.trim()).filter(Boolean), year: Number(flags.year) || null, venue: String(flags.venue || ''), url: src };
      }
      const slug = flags.slug || makeSlug(meta.year, meta.authors, meta.title);
      if (!SLUG_RE.test(slug)) die(`slug không hợp lệ: ${slug}`);
      const dir = path.join(ROOT, 'papers', slug);
      if (fs.existsSync(dir)) die(`papers/${slug}/ đã có. Xem: mynas paper ${slug}`);
      await fsp.mkdir(dir, { recursive: true });
      const doc = { title: meta.title, authors: meta.authors, year: meta.year, venue: meta.venue, url: meta.url, tags: flags.tags ? String(flags.tags).split(',').map((s) => s.trim()) : [], status: 'todo', star: false, progress: { page: 0, total: 0 }, added: today(), last_read: '', summary: '' };
      await fsp.writeFile(path.join(dir, 'meta.yaml'), YAML.stringify(doc));
      await fsp.writeFile(path.join(dir, 'notes.md'), '');
      let pdf = '';
      if (flags.pdf && ax) {
        const r = spawnSync(process.execPath, [path.join(ROOT, 'apps/tools/fetch-file.mjs'), `https://arxiv.org/pdf/${ax[1]}`, `papers/${slug}/paper.pdf`], { encoding: 'utf8', timeout: 180000 });
        pdf = r.status === 0 ? ' + paper.pdf' : ` (tải PDF lỗi: ${cut(r.stderr, 120)})`;
      }
      await appendLog(AGENT, `Thêm paper ${slug}${pdf}`);
      print(`Đã tạo papers/${slug}/${pdf}\n${meta.title} (${meta.year})${meta.abstract ? `\nTóm tắt arXiv: ${cut(meta.abstract, 400)}` : ''}`, { slug, ...doc });
      break;
    }
    if (!sub) die(HELP.paper);
    const m = await readMeta(sub);
    if (!m) die(`Không có papers/${sub}/meta.yaml. Tìm: mynas papers -q <từ>`);
    const notes = parseNotes(await fsp.readFile(path.join(ROOT, 'papers', sub, 'notes.md'), 'utf8').catch(() => ''));
    const files = (await fsp.readdir(path.join(ROOT, 'papers', sub)).catch(() => [])).filter((f) => !f.startsWith('.'));
    const lines = [`${m.title} (${m.year || '?'}, ${m.venue || '?'})`, `Tác giả: ${(m.authors || []).join(', ')}`, `Trạng thái: ${m.status || 'todo'}${m.progress?.page ? `, tr. ${m.progress.page}/${m.progress.total || '?'}` : ''} · tag: ${(m.tags || []).join(', ') || '-'} · ${m.url || ''}`, `File: ${files.join(', ')}`];
    if (m.summary) lines.push(`Tóm tắt: ${m.summary}`);
    lines.push(`Ghi chú: ${notes.length} mục${notes.length > 3 ? ' (3 mục cuối)' : ''}`);
    for (const n of notes.slice(-3)) lines.push(`## ${n.head}\n${cut(n.text.replace(/!\[[^\]]*\]\([^)]*\)/g, '[ảnh]'), 600)}`);
    print(lines.join('\n'), { slug: sub, meta: m, notes, files });
    break;
  }

  case 'note': {
    if (!sub || !SLUG_RE.test(sub)) die(HELP.note);
    if (!(await readMeta(sub))) die(`Không có paper ${sub}`);
    let text = rest.join(' ');
    if (text === '-' || (!text && !process.stdin.isTTY)) text = await stdinText();
    text = text.trim();
    if (!text) die('ghi chú rỗng');
    const file = path.join(ROOT, 'papers', sub, 'notes.md');
    const old = await fsp.readFile(file, 'utf8').catch(() => '');
    await fsp.appendFile(file, `${old && !old.endsWith('\n') ? '\n' : ''}${old.trim() ? '\n' : ''}## ${today()} · agent\n${text}\n`);
    await appendLog(AGENT, `Thêm ghi chú agent vào papers/${sub}/notes.md`);
    print(`Đã thêm mục "## ${today()} · agent" vào papers/${sub}/notes.md`);
    break;
  }

  case 'context': {
    const p = await pipeline(sub);
    const d = p.data;
    const L = [`Pipeline ${p.id}${d.name ? ` (${d.name})` : ''} · cập nhật ${d.updated || p.received || '?'}${p.stale ? ' · CŨ (>2 giờ chưa nhận bản mới)' : ''}`];
    if (d.state.text) L.push(`Trạng thái: ${d.state.text}`);
    if (d.summary) L.push(`Tóm tắt: ${cut(d.summary, 600)}`);
    if (d.lanes.length) { L.push('Lane đang chạy:'); for (const l of d.lanes) L.push(`  ${l.lane} ${l.idea} ${cut(l.title, 80)} — bước ${l.stage}/5${l.now ? `; đang: ${cut(l.now, 120)}` : ''}${l.next ? `; tiếp: ${cut(l.next, 80)}` : ''}`); }
    if (d.blockers.length) { L.push('Việc chặn:'); for (const b of d.blockers) L.push(`  [${b.who || '?'}] ${b.title}${b.detail ? ` — ${cut(b.detail, 150)}` : ''}`); }
    if (d.questions.length) { L.push('Câu hỏi chờ người dùng:'); for (const q of d.questions) L.push(`  ${q.id}: ${q.title}${q.options.length ? ` (${q.options.join(' / ')})` : ''}`); }
    const count = (s) => d.ideas.filter((i) => i.status === s).length;
    L.push(`Idea: ${d.ideas.length} (đang chạy ${count('run')}, dương tính ${count('pos')}, KILL ${count('kill')}, STOP ${count('stop')}, tạm dừng ${count('hold')})`);
    for (const i of d.ideas.filter((x) => x.status === 'pos').slice(0, 8)) L.push(`  + ${i.id} ${cut(i.title, 80)}: ${cut(i.result, 140)}`);
    const dec = d.timeline.filter((t) => t.kind === 'decision').slice(-6);
    if (dec.length) { L.push('Quyết định gần đây:'); for (const t of dec) L.push(`  ${String(t.at).slice(0, 10)} ${cut(t.title, 90)}${t.text ? ` — ${cut(t.text, 140)}` : ''}`); }
    if (p.docs?.length) L.push(`Tài liệu: ${p.docs.map((x) => x.name || x).slice(0, 12).join(', ')} (đọc: research/${p.id}/docs/<tên>)`);
    L.push(`Âm tính: mynas rejected ${p.id} · Tất cả idea: mynas ideas ${p.id}`);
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
    print((shown.length ? shown.map((i) => `${i.id} [${ST[i.status]}] ${cut(i.title, 90)}${i.result ? `\n    → ${cut(i.result, cmd === 'rejected' ? 260 : 140)}` : ''}`).join('\n') : 'Không có idea khớp.') + (ideas.length > shown.length ? `\n(${ideas.length - shown.length} idea cũ hơn bị ẩn; dùng --limit hoặc -q)` : ''), shown);
    break;
  }

  case 'memory': {
    if (sub === 'propose') {
      const slug = rest[0];
      if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(slug || '')) die(HELP.memory);
      if (!['user', 'feedback', 'project', 'reference'].includes(flags.type)) die('--type phải là user | feedback | project | reference');
      if (!flags.desc) die('cần --desc "mô tả một dòng"');
      const body = (flags.body ? String(flags.body) : await stdinText()).trim();
      if (!body) die('thân rỗng: đưa qua stdin hoặc --body');
      if (/(password|mật khẩu|token|secret|api[_-]?key)\s*[:=]/i.test(body)) die('không đưa mật khẩu/token vào memory');
      const file = path.join(ROOT, 'memory/_proposed', `${slug}.md`);
      if (fs.existsSync(file)) die(`memory/_proposed/${slug}.md đã có`);
      await fsp.mkdir(path.dirname(file), { recursive: true });
      await fsp.writeFile(file, `---\n${YAML.stringify({ name: slug, description: String(flags.desc), type: flags.type, source: String(flags.source || AGENT) }).trim()}\n---\n\n${body}\n`);
      await appendLog(AGENT, `Đề xuất memory ${slug}`);
      print(`Đã đề xuất memory/_proposed/${slug}.md — người dùng duyệt trên Hub.`);
      break;
    }
    print(await fsp.readFile(path.join(ROOT, 'memory/MEMORY.md'), 'utf8').catch(() => 'Chưa có memory đã duyệt.'));
    break;
  }

  case 'inbox': {
    const ents = (await fsp.readdir(path.join(ROOT, 'inbox'), { withFileTypes: true }).catch(() => [])).filter((e) => !e.name.startsWith('.'));
    print(ents.length ? ents.map((e) => `inbox/${e.name}${e.isDirectory() ? '/' : ''}`).join('\n') : 'Inbox trống.', ents.map((e) => e.name));
    break;
  }

  case 'log': {
    const msg = [sub, ...rest].join(' ').trim();
    if (!msg) die(HELP.log);
    await appendLog(AGENT, msg);
    print('Đã ghi activity.log');
    break;
  }

  case 'usage': {
    const k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
    const t = (ms) => new Date(ms).toLocaleString('vi-VN', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    const accDir = process.env.CLAUDE_ACCOUNTS_DIR || path.join(os.homedir(), '.config/mynas-hub/claude-accounts');
    const dirs = [['claude', process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')]];
    try { for (const e of fs.readdirSync(accDir, { withFileTypes: true })) if (e.isDirectory()) dirs.push([`claude@${e.name}`, path.join(accDir, e.name)]); } catch {}
    const data = {}, L = [];
    // Phần CÒN LẠI của từng khung (giống Codex, Antigravity tự hiển thị); khung đã qua giờ reset là còn 100%.
    const left = (x) => (x ? (x.stale ? '100% (đã reset)' : `${Math.max(0, 100 - Math.round(x.usedPercent))}%${x.resetsAt ? ` (reset ${t(x.resetsAt)})` : ''}`) : '?');
    for (const [id, dir] of dirs) {
      const u = await claudeUsage(dir); data[id] = u;
      if (!u.available) continue;
      L.push(`${id}: khung 5 giờ ${u.block ? `${k(u.block.tokens)} token, ${u.block.messages} lượt, hết lúc ${t(u.block.end)}` : 'chưa dùng'} · 24 giờ ${k(u.day)} · 7 ngày ${k(u.week)}`);
    }
    const c = await codexUsage(); data.codex = c;
    if (c.available) {
      L.push(`codex: ${c.limits ? `còn 5 giờ ${left(c.limits.primary)} · tuần ${left(c.limits.secondary)}` : 'chưa có số liệu giới hạn'} · 24 giờ ${k(c.day)} token`);
    }
    const a = await agyUsage(); data.agy = a;
    L.push(a.available ? `agy: ${a.windows.length ? `còn ${a.windows.slice(0, 6).map((x) => `${x.label} ${left(x)}`).join(' · ')}` : 'chưa có số liệu'}` : `agy: ${a.missing ? 'chưa cài' : a.error}`);
    print(L.join('\n'), data);
    break;
  }

  case 'gpu': {
    const d = await gpuStatus({ fresh: true });
    const L = [`GPU rảnh: ${d.summary.free}/${d.summary.total} · ${d.summary.jobs} job`];
    for (const h of d.hosts) {
      L.push(`\n${h.kind === 'local' ? `local (${h.target})` : `${h.name} (${h.target})`}: ${h.state === 'ok' ? `${h.gpus.filter((g) => g.free).length}/${h.gpus.length} rảnh` : h.message}`);
      for (const g of h.gpus) L.push(`  GPU${g.index} ${g.name}: ${g.util}% · ${g.used}/${g.total} MiB · ${g.temp}°C${g.free ? ' · RẢNH' : ''}`);
      for (const j of h.jobs) L.push(`  job GPU${j.gpu ?? '?'} ${j.user} pid ${j.pid} ${j.used} MiB ${gpuDuration(j.elapsed)}: ${cut(j.args || j.process, 100)}`);
    }
    if (!d.config.exists) L.push(`\nChưa khai báo máy SSH. Tạo ${d.config.path}: [{"name":"server-a","ssh":"user@host","port":22}]`);
    for (const s of d.config.skipped) L.push(`Bỏ qua mục «${s.name}»: ${s.reason}`);
    if (d.config.error) L.push(`${d.config.path}: ${d.config.error}`);
    print(L.join('\n'), d);
    break;
  }

  case 'plugin': {
    const pm = plugins();
    const id = rest[0];
    if (!sub || sub === 'list') {
      const ls = await pm.list(), pp = await pm.proposals();
      const L = ls.map((p) => `${p.id}  ${p.name}${p.version ? ` v${p.version}` : ''}  [${statusText(p.status)}]${p.builtin ? ' (có sẵn)' : ''}  ${cut(p.description, 80)}`);
      if (pp.length) L.push('Chờ duyệt:', ...pp.map((p) => `  ${p.id}  ${p.name}${p.problems.length ? `  LỖI: ${p.problems.join('; ')}` : ''}`));
      print(L.length ? L.join('\n') : 'Chưa có plugin. Tạo: mynas plugin new <id>', { installed: ls, proposed: pp });
      break;
    }
    if (!ID_RE.test(id || '')) die(`cần <id> hợp lệ (a-z, 0-9, gạch nối). ${HELP.plugin}`);
    if (sub === 'new') {
      const dir = path.join(pm.PROPOSED, id);
      if (fs.existsSync(dir)) die(`plugins/_proposed/${id}/ đã có`);
      const tpl = path.join(import.meta.dirname, '..', 'plugins', '_template');
      await fsp.cp(tpl, dir, { recursive: true });
      const mf = JSON.parse(await fsp.readFile(path.join(dir, 'plugin.json'), 'utf8'));
      mf.id = id; mf.name = String(flags.name || id);
      await fsp.writeFile(path.join(dir, 'plugin.json'), JSON.stringify(mf, null, 2) + '\n');
      await appendLog(AGENT, `Tạo khung plugin ${id} trong plugins/_proposed/`);
      print(`Đã tạo plugins/_proposed/${id}/ (plugin.json, server.mjs, ui/index.html).\nSửa xong chạy: mynas plugin check ${id}\nHướng dẫn: apps/docs/PLUGINS.md`);
      break;
    }
    if (sub === 'check') {
      const proposed = fs.existsSync(path.join(pm.PROPOSED, id));
      const r = await pm.check(id, { proposed });
      const L = [`Kiểm tra ${proposed ? 'đề xuất' : 'plugin đã cài'} ${id}:`];
      if (r.problems.length) L.push(...r.problems.map((x) => `  LỖI: ${x}`));
      if (r.describe?.json) L.push(`  route: ${r.describe.json.routes.join(', ') || '-'}`, `  lệnh: ${Object.keys(r.describe.json.commands).join(', ') || '-'}`);
      if (r.test) L.push(r.test.ok && r.test.status < 400 ? `  test: ${r.test.text || 'đạt'}` : `  test LỖI: ${r.test.error}`);
      const bad = r.problems.length || (r.test && (!r.test.ok || r.test.status >= 400));
      L.push(bad ? 'KHÔNG ĐẠT' : 'ĐẠT — người dùng có thể duyệt trên Hub (Tiện ích).');
      print(L.join('\n'), r);
      if (bad) process.exitCode = 1;
      break;
    }
    if (sub === 'show') {
      const p = await pm.get(id);
      const d = p.server && p.status === 'ok' ? await pm.rpc(id, { type: 'describe' }) : null;
      print([`${p.name} (${p.id}) ${p.version ? `v${p.version}` : ''} [${statusText(p.status)}]`, p.description, `Quyền: ${p.permissions.map((x) => PERM_LABEL[x] || x).join('; ') || 'không'}`, d?.json ? `Lệnh: ${Object.entries(d.json.commands).map(([k, v]) => `${k}${v ? ` — ${v}` : ''}`).join('; ') || '-'}` : '', p.problems.length ? `Lỗi: ${p.problems.join('; ')}` : ''].filter(Boolean).join('\n'), { ...p, describe: d?.json });
      pm.stopAll();
      break;
    }
    if (sub === 'run') {
      const name = rest[1];
      if (!name) die('cần tên lệnh: mynas plugin run <id> <lệnh> [args]');
      const r = await pm.rpc(id, { type: 'command', name, args: rest.slice(2) });
      pm.stopAll();
      if (!r.ok || r.status >= 400) die(r.error || `lỗi ${r.status}`);
      print(r.text ?? JSON.stringify(r.json, null, 1), r.json ?? r.text);
      break;
    }
    die(HELP.plugin);
    break;
  }

  default: die(`không có lệnh "${cmd}".\n${HELP['']}`);
}
