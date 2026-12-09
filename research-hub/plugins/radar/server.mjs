// Radar arXiv: lấy bài mới theo từ khóa, chấm điểm theo số từ khóa khớp, lưu bài chọn vào inbox/radar-<id>.md.
// Dữ liệu: @data/config.json (từ khóa, chuyên mục), @data/items.json (bài đã thấy và trạng thái).
const DEFAULT = { keywords: ['liquid neural network', 'state space model', 'keyword spotting', 'edge AI'], categories: ['cs.LG', 'cs.AI'], max: 60 };
const dec = (s) => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function parseAtom(xml) {
  return [...String(xml).matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const get = (t) => dec((new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`).exec(e) || [])[1]);
    const id = (/arxiv\.org\/abs\/([^<\s]+?)(v\d+)?</.exec(e) || [])[1] || '';
    return { id, title: get('title'), summary: get('summary'), published: get('published'), authors: [...e.matchAll(/<name>([\s\S]*?)<\/name>/g)].map((m) => dec(m[1])) };
  }).filter((x) => x.id);
}
export function score(item, keywords, fold) {
  const t = fold(item.title), s = fold(item.summary);
  let n = 0; const hit = [];
  for (const k of keywords) { const f = fold(k); if (t.includes(f)) { n += 3; hit.push(k); } else if (s.includes(f)) { n += 1; hit.push(k); } }
  return { score: n, hit };
}
async function config(ctx) { return { ...DEFAULT, ...(await ctx.readJson('@data/config.json', {})) }; }
async function items(ctx) { return ctx.readJson('@data/items.json', []); }

async function fetchNew(ctx) {
  const c = await config(ctx);
  const kw = c.keywords.filter(Boolean).slice(0, 12);
  if (!kw.length) throw new Error('Chưa có từ khóa');
  const q = `(${kw.map((k) => `all:"${k.replace(/"/g, '')}"`).join(' OR ')})${c.categories.length ? ` AND (${c.categories.map((x) => `cat:${x}`).join(' OR ')})` : ''}`;
  const url = `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(q)}&sortBy=submittedDate&sortOrder=descending&max_results=${Math.min(Number(c.max) || 60, 100)}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`arXiv trả ${r.status}`);
  const got = parseAtom(await r.text());
  const old = await items(ctx);
  const seen = new Set(old.map((x) => x.id));
  let added = 0;
  for (const it of got) {
    if (seen.has(it.id)) continue;
    const sc = score(it, kw, ctx.fold);
    old.unshift({ ...it, summary: it.summary.slice(0, 1200), ...sc, state: 'new', found: new Date().toISOString() });
    added++;
  }
  await ctx.writeJson('@data/items.json', old.slice(0, 400));
  await ctx.writeJson('@data/last.json', { at: new Date().toISOString(), added, total: got.length });
  if (added) ctx.log(`Radar: ${added} bài mới`);
  return { added, total: got.length };
}
async function setState(ctx, id, state) {
  const list = await items(ctx);
  const it = list.find((x) => x.id === id);
  if (!it) throw Object.assign(new Error('Không có bài này'), { status: 404 });
  it.state = state;
  if (state === 'saved') {
    const file = `inbox/radar-${id.replace(/[^\w.-]/g, '_')}.md`;
    await ctx.write(file, `---\nsource: radar\narxiv: ${id}\nurl: https://arxiv.org/abs/${id}\nadded: ${ctx.today()}\n---\n\n# ${it.title}\n\n${it.authors.join(', ')} · ${it.published.slice(0, 10)}\n\nKhớp: ${it.hit.join(', ')}\n\n${it.summary}\n\nAgent: thêm vào thư viện bằng \`mynas paper add ${id} --pdf\`.\n`);
    it.inbox = file;
  }
  await ctx.writeJson('@data/items.json', list);
  return it;
}

export default {
  routes: {
    'GET /items': async (req, ctx) => {
      const st = req.query.state || 'new';
      const list = (await items(ctx)).filter((x) => st === 'all' || x.state === st);
      return { items: list.sort((a, b) => b.score - a.score || b.published.localeCompare(a.published)).slice(0, 100), config: await config(ctx), last: await ctx.readJson('@data/last.json', null) };
    },
    'POST /fetch': async (req, ctx) => fetchNew(ctx),
    'POST /config': async (req, ctx) => {
      const b = req.body || {};
      const c = { keywords: (Array.isArray(b.keywords) ? b.keywords : []).map(String).map((s) => s.trim()).filter(Boolean).slice(0, 12), categories: (Array.isArray(b.categories) ? b.categories : []).map(String).filter((x) => /^[a-z-]+(\.[A-Za-z-]+)?$/.test(x)).slice(0, 8), max: Math.min(Number(b.max) || 60, 100) };
      await ctx.writeJson('@data/config.json', c);
      return c;
    },
    'POST /items/:id/state': async (req, ctx) => setState(ctx, req.params.id, ['saved', 'dismissed', 'new'].includes(req.body?.state) ? req.body.state : 'dismissed'),
  },
  commands: {
    fetch: { description: 'Lấy bài mới từ arXiv theo từ khóa', run: async (a, ctx) => { const r = await fetchNew(ctx); return `Có ${r.added} bài mới (arXiv trả ${r.total}).`; } },
    list: { description: 'Liệt kê bài mới điểm cao nhất: list [số lượng]', run: async (a, ctx) => (await items(ctx)).filter((x) => x.state === 'new').sort((x, y) => y.score - x.score).slice(0, Number(a[0]) || 15).map((x) => `${x.id} [${x.score}] ${x.title} (${x.hit.join(', ')})`).join('\n') || 'Không có bài mới.' },
    save: { description: 'Lưu bài vào inbox/: save <arxiv-id>', run: async (a, ctx) => { const it = await setState(ctx, a[0], 'saved'); return `Đã lưu ${it.inbox}`; } },
    keywords: { description: 'Đặt từ khóa: keywords "a" "b" … (không có tham số: in từ khóa hiện tại)', run: async (a, ctx) => { const c = await config(ctx); if (a.length) { c.keywords = a.slice(0, 12); await ctx.writeJson('@data/config.json', c); } return `Từ khóa: ${c.keywords.join('; ')}`; } },
  },
  async test(ctx) {
    const xml = '<feed><entry><id>http://arxiv.org/abs/2501.00001v1</id><published>2026-01-01T00:00:00Z</published><title>Liquid Neural Network for Keyword Spotting</title><summary>We study edge AI.</summary><author><name>A B</name></author></entry></feed>';
    const [it] = parseAtom(xml);
    if (it?.id !== '2501.00001') throw new Error('parseAtom sai id');
    const s = score(it, DEFAULT.keywords, ctx.fold);
    if (s.score < 7) throw new Error(`score sai: ${s.score}`);
    return 'parseAtom và score đúng.';
  },
};
