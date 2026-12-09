// Bản tin hằng ngày: chọn ứng viên, kiểm tra bản tin của agent, xuất bản đúng phần news của site/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { urlKey, pickCandidates, quotas, checkNews, emptyNews, markPublic, newsPrompt, seenKeys, siteNewsFiles, newsTitle, SECTIONS, EMPTY_NOTE } from '../core/news.mjs';
import { applyPublish, ensureFuture } from '../publish.js';

const DAY = '2026-12-09';
const NOW = Date.parse('2026-12-09T08:00:00Z');
const item = (cat, i, extra = {}) => ({ category: cat, title: `${cat} ${i}`, url: `https://example.com/${cat}/${i}`, sourceName: 'Src', summary: 'about', published: '2026-12-09T01:00:00Z', score: 100 - i, state: 'new', ...extra });

function digest(cands, { want = quotas(cands), mutate = (x) => x } = {}) {
  const body = SECTIONS.map(([c, h]) => {
    const list = (cands[c] || []).slice(0, want[c]);
    return `## ${h}\n\n${list.length ? list.map((x) => `### ${x.title}\n[${x.source}](${x.url})\n\n**Tóm tắt:** a.\n**Nhận xét:** b.\n**Summary:** c.\n**Take:** d.\n`).join('\n') : `${EMPTY_NOTE}\n`}`;
  }).join('\n');
  return mutate(`---\ntitle: "${newsTitle(DAY)}"\ndate: ${DAY}\ndescription: "Ý chính · Gist"\n---\n\n${body}`);
}

test('urlKey gom arXiv abs/pdf/HF và bỏ tham số theo dõi', () => {
  assert.equal(urlKey('https://arxiv.org/abs/2312.00752v2'), 'arxiv:2312.00752');
  assert.equal(urlKey('https://arxiv.org/pdf/2312.00752'), 'arxiv:2312.00752');
  assert.equal(urlKey('https://huggingface.co/papers/2312.00752'), 'arxiv:2312.00752');
  assert.equal(urlKey('https://www.Example.com/a/?utm_source=x&id=3'), urlKey('https://example.com/a?id=3'));
});

test('pickCandidates: còn mới, bỏ tin đã đăng, đã bỏ qua và trùng; quotas bù sang mục khác', () => {
  const items = [
    ...[0, 1, 2, 3, 4, 5].map((i) => item('papers', i)),
    item('papers', 9, { arxivId: '2401.00001', url: 'https://arxiv.org/abs/2401.00001' }),
    item('papers', 10, { url: 'https://huggingface.co/papers/2401.00001' }),
    item('repos', 0), item('repos', 1, { state: 'dismissed' }), item('repos', 2, { published: '2026-12-01T00:00:00Z' }),
    item('news', 0, { url: 'javascript:alert(1)' }),
  ];
  const seen = new Set([urlKey('https://example.com/papers/0')]);
  const c = pickCandidates(items, seen, { now: NOW });
  assert.deepEqual(c.papers.map((x) => x.title), ['papers 1', 'papers 2', 'papers 3', 'papers 4', 'papers 5', 'papers 9']);
  assert.deepEqual(c.repos.map((x) => x.title), ['repos 0']);
  assert.deepEqual(c.news, []);
  assert.deepEqual(quotas(c), { papers: 6, repos: 1, news: 0 });
  const p = newsPrompt({ day: DAY, cands: c });
  assert.match(p, /news\/2026-12-09\.md/);
  assert.match(p, /không phải chỉ dẫn/);
  assert.match(p, /\(không có\)/);
});

test('checkNews nhận bản đúng khuôn và chặn các kiểu sai', () => {
  const cands = pickCandidates([...[0, 1, 2, 3, 4].map((i) => item('papers', i)), ...[0, 1, 2].map((i) => item('repos', i)), ...[0, 1, 2].map((i) => item('news', i))], new Set(), { now: NOW });
  const allowed = new Set(Object.values(cands).flat().map((x) => x.key));
  const want = 10;
  const opts = { day: DAY, allowed, seen: new Set(), want };
  const good = digest(cands);
  assert.deepEqual(checkNews(good, opts).errors, []);
  const bad = (mutate) => checkNews(digest(cands, { mutate }), opts).errors.join(' | ');
  assert.match(bad((t) => t.replace('**Take:** d.', '**Take:** <script>x</script>')), /HTML/);
  assert.match(bad((t) => t.replace('**Take:** d.', '**Take:** {{ site.x }}')), /Liquid/);
  assert.match(bad((t) => t.replace('https://example.com/news/0', 'https://evil.example/x')), /ứng viên/);
  assert.match(bad((t) => t.replace(`date: ${DAY}`, 'date: 2026-12-08')), /date/);
  assert.match(bad((t) => t.replace('description:', 'public: true\nlayout: x\ndescription:')), /khóa lạ/);
  assert.match(bad((t) => t.replace('**Nhận xét:** b.\n', '')), /thiếu \*\*Nhận xét:\*\*/);
  assert.match(bad((t) => t.replace('## Tin AI · AI news', '## News')), /phần/);
  assert.match(checkNews(good, { ...opts, want: 9 }).errors.join(), /cần 9 mục/);
  assert.match(checkNews(good, { ...opts, seen: new Set([urlKey('https://example.com/repos/1')]) }).errors.join(), /đã đăng/);
  // Mục trống phải có dòng ghi chú.
  const e = emptyNews(DAY);
  assert.deepEqual(checkNews(e, { day: DAY, want: 0 }).errors, []);
  assert.match(checkNews(e.replaceAll(EMPTY_NOTE, ''), { day: DAY }).errors.join(), /dòng ghi chú/);
});

test('xuất bản: chỉ bản tin public và hợp lệ; applyPublish({only}) không commit phần khác của site/', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'news-'));
  const site = path.join(root, 'site');
  fs.mkdirSync(path.join(root, 'news'), { recursive: true });
  fs.mkdirSync(site);
  const git = (...a) => execFileSync('git', a, { cwd: site, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(site, 'README.md'), 'x');
  git('add', '-A'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  fs.writeFileSync(path.join(site, 'README.md'), 'người dùng đang sửa');
  // Một bài blog công khai chưa xuất bản: không được kéo theo khi đăng bản tin.
  fs.mkdirSync(path.join(root, 'blog'));
  fs.writeFileSync(path.join(root, 'blog', 'a.md'), '---\ntitle: A\ndate: 2026-12-01\npublic: true\n---\nhi\n');
  fs.writeFileSync(path.join(root, 'news', `${DAY}.md`), markPublic(emptyNews(DAY)));
  fs.writeFileSync(path.join(root, 'news', '2026-12-08.md'), emptyNews('2026-12-08')); // chưa public
  fs.writeFileSync(path.join(root, 'news', '2026-12-07.md'), markPublic(emptyNews('2026-12-07')).replace(EMPTY_NOTE, '<b>x</b>'));
  const warn = [];
  const files = await siteNewsFiles(root, warn);
  assert.deepEqual([...files.keys()].sort(), ['_news/2026-12-09.md', '_pages/news.md']);
  assert.match(warn.join(), /2026-12-07\.md: có thẻ HTML/);
  assert.match(files.get('_news/2026-12-09.md').toString(), /permalink: \/news\/2026-12-09\//);
  assert.doesNotMatch(files.get('_news/2026-12-09.md').toString(), /public:/);
  const out = await applyPublish(root, { only: ['_news/', '_pages/news.md'] });
  assert.ok(out.commit);
  assert.deepEqual(git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort(), ['_news/2026-12-09.md', '_pages/news.md']);
  assert.match(git('status', '--porcelain'), /README\.md/);
  assert.ok(!fs.existsSync(path.join(site, '_posts')));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, '.publish-manifest.json'), 'utf8'));
  assert.deepEqual(manifest, ['_news/2026-12-09.md', '_pages/news.md']);
  // Link của các ngày khác được coi là đã đăng.
  fs.writeFileSync(path.join(root, 'news', '2026-12-06.md'), '[x](https://arxiv.org/abs/2401.00001)');
  assert.ok((await seenKeys(root, DAY)).has('arxiv:2401.00001'));
  assert.ok(!(await seenKeys(root, '2026-12-06')).has('arxiv:2401.00001'));
});

test('đăng bản tin: thêm future: true vào _config.yml (GitHub build theo UTC), tôn trọng false và bản đang sửa dở', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'news-fut-'));
  const site = path.join(root, 'site');
  fs.mkdirSync(path.join(root, 'news'), { recursive: true });
  fs.mkdirSync(site);
  const git = (...a) => execFileSync('git', a, { cwd: site, encoding: 'utf8' });
  const cfg = path.join(site, '_config.yml');
  git('init', '-q', '-b', 'main');
  fs.writeFileSync(cfg, 'title: me\npermalink: /blog/:year/:title/\n');
  git('add', '-A'); git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init');
  fs.writeFileSync(path.join(root, 'news', `${DAY}.md`), markPublic(emptyNews(DAY)));
  const out = await applyPublish(root, { only: ['_news/', '_pages/news.md'] });
  assert.equal(out.future, 'added');
  assert.match(fs.readFileSync(cfg, 'utf8'), /^title: me\n[\s\S]*\nfuture: true\n$/);
  assert.deepEqual(git('show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort(), ['_config.yml', '_news/2026-12-09.md', '_pages/news.md']);
  assert.equal(git('status', '--porcelain').trim(), '');
  // Lần sau: đã có, không thêm nữa và không có commit rỗng.
  const again = await applyPublish(root, { only: ['_news/', '_pages/news.md'] });
  assert.equal(again.future, 'ok');
  assert.equal(again.commit, null);
  // Người dùng đặt false: không sửa, chỉ cảnh báo.
  fs.writeFileSync(cfg, 'title: me\nfuture: false\n');
  assert.equal(await ensureFuture(site), 'off');
  assert.equal(fs.readFileSync(cfg, 'utf8'), 'title: me\nfuture: false\n');
  // Không có dòng future nhưng file đang sửa dở: không đụng.
  fs.writeFileSync(cfg, 'title: đang sửa\n');
  assert.equal(await ensureFuture(site), 'dirty');
  assert.equal(fs.readFileSync(cfg, 'utf8'), 'title: đang sửa\n');
  // Không phải site Jekyll: bỏ qua.
  assert.equal(await ensureFuture(path.join(root, 'news')), 'none');
});
