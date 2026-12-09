// Xuất bản từ Wishbench sang site/ (al-folio, GitHub Pages).
// Chỉ những gì được đánh dấu công khai mới được chép sang:
//   blog/*.md            front matter có `public: true` (và title, date)  -> site/_posts/
//   papers/*/meta.yaml   có `public: true`                                -> site/_data/reading.yml + trang /reading/
//   cv/cv.yml, cv/cv.pdf (CV vốn công khai)                               -> site/_data/cv.yml, site/assets/pdf/cv.pdf
//   news/<ngày>.md       `public: true` (Hub đặt sau khi kiểm tra) và qua checkNews -> site/_news/ + trang /news/
// Ghi chú, ảnh vở, PDF paper, nháp và mọi thứ khác KHÔNG bao giờ được chép.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import YAML from 'yaml';
import { siteNewsFiles } from './core/news.mjs';

// Danh sách file đã xuất bản, lưu ngoài site/ để không lên repo công khai.
const MANIFEST = '.publish-manifest.json';
// Tác giả commit trên repo công khai: đặt SITE_AUTHOR_NAME/SITE_AUTHOR_EMAIL (nên dùng tài khoản GitHub + email noreply)
// để không lộ tên máy hay email riêng.
const SITE_AUTHOR = { name: process.env.SITE_AUTHOR_NAME || 'Wishbench', email: process.env.SITE_AUTHOR_EMAIL || 'mynas@localhost' };
const FM = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

function slugify(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

async function readIf(p) {
  try { return await fsp.readFile(p); } catch { return null; }
}

// Tính danh sách file sẽ có trong site/ (đường dẫn tương đối -> nội dung).
async function desiredFiles(root) {
  const files = new Map();
  const warnings = [];

  const blogDir = path.join(root, 'blog');
  for (const name of fs.existsSync(blogDir) ? await fsp.readdir(blogDir) : []) {
    if (!name.endsWith('.md')) continue;
    const src = await fsp.readFile(path.join(blogDir, name), 'utf8');
    const m = src.match(FM);
    if (!m) continue;
    let fm;
    try { fm = YAML.parse(m[1]) || {}; } catch { warnings.push(`blog/${name}: front matter lỗi`); continue; }
    if (fm.public !== true) continue;
    if (!fm.title || !fm.date) { warnings.push(`blog/${name}: cần title và date để xuất bản`); continue; }
    const date = new Date(fm.date);
    if (isNaN(date)) { warnings.push(`blog/${name}: date không hợp lệ`); continue; }
    const day = date.toISOString().slice(0, 10);
    const { public: _p, ...rest } = fm;
    const out = `---\n${YAML.stringify({ layout: 'post', ...rest, date: fm.date instanceof Date ? day : String(fm.date) }).trim()}\n---\n${src.slice(m[0].length)}`;
    files.set(`_posts/${day}-${slugify(name.replace(/\.md$/, '')) || 'post'}.md`, Buffer.from(out));
  }

  const reading = [];
  const papersDir = path.join(root, 'papers');
  for (const d of fs.existsSync(papersDir) ? await fsp.readdir(papersDir) : []) {
    const raw = await readIf(path.join(papersDir, d, 'meta.yaml'));
    if (!raw) continue;
    let meta;
    try { meta = YAML.parse(raw.toString()) || {}; } catch { warnings.push(`papers/${d}: meta.yaml lỗi`); continue; }
    if (meta.public !== true) continue;
    reading.push({
      title: meta.title, authors: meta.authors || [], year: meta.year ?? null, venue: meta.venue || '',
      url: meta.url || '', tags: meta.tags || [], status: meta.status || 'todo', summary: meta.public_summary || meta.summary || '',
    });
  }
  if (reading.length) {
    reading.sort((a, b) => (b.year || 0) - (a.year || 0));
    files.set('_data/reading.yml', Buffer.from(YAML.stringify(reading)));
    files.set('_pages/reading.md', Buffer.from(`---
layout: page
permalink: /reading/
title: reading
description: Những paper mình đã và đang đọc.
nav: true
nav_order: 4
---

{% for p in site.data.reading %}
<div style="margin-bottom:1.2rem">
  <b>{% if p.url != "" %}<a href="{{ p.url }}">{{ p.title }}</a>{% else %}{{ p.title }}{% endif %}</b><br>
  <span style="opacity:.75">{{ p.authors | join: ", " }}{% if p.venue != "" %} · {{ p.venue }}{% endif %}{% if p.year %} {{ p.year }}{% endif %}</span>
  {% if p.summary != "" %}<br>{{ p.summary }}{% endif %}
</div>
{% endfor %}
`));
  }

  for (const [rel, buf] of await siteNewsFiles(root, warnings)) files.set(rel, buf);

  const cvYml = await readIf(path.join(root, 'cv', 'cv.yml'));
  if (cvYml) files.set('_data/cv.yml', cvYml);
  const cvPdf = await readIf(path.join(root, 'cv', 'cv.pdf'));
  if (cvPdf) files.set('assets/pdf/cv.pdf', cvPdf);

  return { files, warnings };
}

export async function planPublish(root) {
  const site = path.join(root, 'site');
  if (!fs.existsSync(site)) throw Object.assign(new Error('Chưa có thư mục site/'), { status: 400 });
  const { files, warnings } = await desiredFiles(root);
  let prev = [];
  try { prev = JSON.parse(await fsp.readFile(path.join(root, MANIFEST), 'utf8')); } catch {}
  const add = [], update = [], same = [];
  for (const [rel, buf] of files) {
    const cur = await readIf(path.join(site, rel));
    if (!cur) add.push(rel); else if (!cur.equals(buf)) update.push(rel); else same.push(rel);
  }
  const remove = prev.filter((rel) => !files.has(rel) && fs.existsSync(path.join(site, rel)));
  return { add, update, remove, same, warnings, git: gitInfo(site), files };
}

// only: chỉ xuất bản các đường dẫn bắt đầu bằng một trong các tiền tố (vd. bản tin tự đăng), không đụng phần khác của site/.
export async function applyPublish(root, { only = null } = {}) {
  const site = path.join(root, 'site');
  const plan = await planPublish(root);
  if (only) {
    const inScope = (rel) => only.some((p) => rel.startsWith(p));
    for (const k of ['add', 'update', 'remove', 'same']) plan[k] = plan[k].filter(inScope);
    let prev = [];
    try { prev = JSON.parse(await fsp.readFile(path.join(root, MANIFEST), 'utf8')); } catch {}
    plan.manifest = [...new Set([...prev.filter((r) => !inScope(r)), ...[...plan.files.keys()].filter(inScope)])].sort();
  }
  for (const rel of [...plan.add, ...plan.update]) {
    const dest = path.join(site, rel);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, plan.files.get(rel));
  }
  for (const rel of plan.remove) await fsp.unlink(path.join(site, rel)).catch(() => {});
  await fsp.writeFile(path.join(root, MANIFEST), JSON.stringify(plan.manifest || [...plan.files.keys()].sort(), null, 2));
  const extra = [];
  plan.future = [...plan.add, ...plan.update, ...plan.same].some((r) => r.startsWith('_news/')) ? await ensureFuture(site) : null;
  if (plan.future === 'added') extra.push('_config.yml');
  else if (plan.future === 'off') plan.warnings.push('site/_config.yml đặt future: false: bản tin đăng trước 0 giờ UTC sẽ không có trang (404) cho tới lần build sau');
  else if (plan.future === 'dirty') plan.warnings.push('site/_config.yml đang có thay đổi chưa commit nên Hub không thêm future: true; bản tin đăng trước 0 giờ UTC có thể bị 404');
  const changed = plan.add.length + plan.update.length + plan.remove.length + extra.length;
  let commit = null;
  if (changed) {
    const paths = only ? [...plan.add, ...plan.update, ...plan.remove, ...extra] : null;
    git(site, paths ? ['add', '-A', '--', ...paths] : ['add', '-A']);
    git(site, ['-c', `user.name=${SITE_AUTHOR.name}`, '-c', `user.email=${SITE_AUTHOR.email}`, 'commit', '-q', '-m', only ? `News: +${plan.add.length} ~${plan.update.length} -${plan.remove.length}` : `Update content: +${plan.add.length} ~${plan.update.length} -${plan.remove.length}`, ...(paths ? ['--', ...paths] : [])]);
    commit = git(site, ['rev-parse', '--short', 'HEAD']).trim();
  }
  const { files, manifest, ...rest } = plan;
  return { ...rest, commit, git: gitInfo(site) };
}

// Bản tin ghi ngày theo giờ máy (date: YYYY-MM-DD), còn GitHub Pages build theo UTC. Ở múi giờ phía đông UTC,
// bản tin đăng trước 0 giờ UTC bị Jekyll coi là "tương lai": có trong danh sách nhưng không có trang (404).
// Nếu _config.yml chưa nói gì về `future` thì thêm `future: true`; đã đặt false thì tôn trọng; đang sửa dở thì không đụng.
export async function ensureFuture(site) {
  const p = path.join(site, '_config.yml');
  const src = await fsp.readFile(p, 'utf8').catch(() => null);
  if (src == null) return 'none';
  const m = src.match(/^future:[ \t]*([^\s#]*)/m);
  if (m) return /^(true|yes|on)$/i.test(m[1]) ? 'ok' : 'off';
  try { if (git(site, ['status', '--porcelain', '--', '_config.yml']).trim()) return 'dirty'; } catch {}
  await fsp.writeFile(p, `${src.replace(/\s*$/, '')}\n\n# Added by Wishbench: news items are dated in local time and GitHub builds in UTC,\n# so without this a news item published before 00:00 UTC is listed but has no page.\nfuture: true\n`);
  return 'added';
}

export function pushSite(root) {
  const site = path.join(root, 'site');
  const info = gitInfo(site);
  if (!info.origin) throw Object.assign(new Error('Chưa nối site/ với repo GitHub (remote "origin"). Xem hướng dẫn ở trang Xuất bản.'), { status: 400 });
  try {
    return git(site, ['push', 'origin', `HEAD:${info.branch || 'main'}`], 120000);
  } catch (e) {
    const detail = String(e.stderr || e.message).trim().split('\n').slice(-4).join(' ');
    throw Object.assign(new Error(`git push lỗi: ${detail}`), { status: 502 });
  }
}

function git(cwd, args, timeout = 30000) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', timeout, stdio: ['ignore', 'pipe', 'pipe'] });
}

function gitInfo(site) {
  const info = { origin: null, branch: null, ahead: null, dirty: false };
  try {
    info.branch = git(site, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
    try { info.origin = git(site, ['remote', 'get-url', 'origin']).trim(); } catch {}
    info.dirty = git(site, ['status', '--porcelain']).trim().length > 0;
    if (info.origin) { try { info.ahead = Number(git(site, ['rev-list', '--count', `origin/${info.branch}..HEAD`]).trim()); } catch {} }
  } catch {}
  return info;
}
