// Kết quả pipeline nghiên cứu do server khác đẩy sang Wishbench/research/<id>/ (rsync, khóa SSH chỉ ghi được vào đó).
// Hub chỉ đọc: chuẩn hóa status.json, liệt kê docs/*.md, tìm trong papers.json, và ghi thay đổi vào activity.log.
// Dữ liệu đến từ máy khác nên coi là không tin cậy: không theo symlink, giới hạn kích thước, cắt chuỗi, chỉ giữ trường đã biết.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const DOC_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.md$/;
const PDF_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.pdf$/;
const err = (status, message) => Object.assign(new Error(message), { status });
const STATUSES = ['run', 'pos', 'kill', 'stop', 'hold'];
const KINDS = ['res', 'quota', 'nas', 'user', ''];
const STALE_MS = 2 * 60 * 60 * 1000;
const MB = 1024 * 1024;

const str = (v, n = 600) => (v == null ? '' : String(v).replace(/\u0000/g, '').slice(0, n));
const list = (v, n) => (Array.isArray(v) ? v.slice(0, n).filter((x) => x && typeof x === 'object') : []);

function normalize(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const state = s.state || {};
  return {
    schema: Number(s.schema) || 1,
    name: str(s.name || s.pipeline, 120),
    updated: str(s.updated || s.generated, 40),
    state: { level: ['ok', 'warn', 'bad'].includes(state.level) ? state.level : 'ok', text: str(state.text, 400) },
    summary: str(s.summary, 2000),
    blockers: list(s.blockers, 30).map((b, i) => ({ id: str(b.id, 40) || `b${i}`, who: str(b.who, 30), title: str(b.title, 200), detail: str(b.detail, 1200) })),
    // Câu hỏi chờ người dùng chọn trên Hub; câu trả lời đi về server qua inbox.
    questions: list(s.questions, 20).map((q) => ({
      id: str(q.id, 40), title: str(q.title, 300), detail: str(q.detail, 1500),
      options: (Array.isArray(q.options) ? q.options : []).slice(0, 8).map((o) => str(o, 200)).filter(Boolean), default: str(q.default, 200),
    })).filter((q) => q.id && q.title),
    milestones: list(s.milestones, 20).map((m) => ({ what: str(m.what, 200), at: str(m.at, 40), note: str(m.note, 300) })),
    lanes: list(s.lanes, 30).map((l) => ({
      lane: str(l.lane, 20), account: str(l.account, 80), idea: str(l.idea, 20), title: str(l.title, 300),
      stage: Math.max(0, Math.min(5, parseInt(l.stage, 10) || 0)), now: str(l.now, 800), next: str(l.next, 300),
    })),
    stats: list(s.stats, 12).map((x) => ({ label: str(x.label, 80), value: str(x.value, 30) })),
    ideas: list(s.ideas, 3000).map((i) => ({
      id: str(i.id, 20), at: str(i.at, 40), status: STATUSES.includes(i.status) ? i.status : 'hold',
      title: str(i.title, 300), idea: str(i.idea, 1500), result: str(i.result, 1500),
      cost: i.cost && typeof i.cost === 'object' ? Object.fromEntries(['gpu_h', 'cpu_h', 'colab_cu', 'claude', 'codex'].map((k) => [k, Number(i.cost[k])]).filter(([, v]) => Number.isFinite(v) && v > 0)) : {},
    })).filter((i) => i.id),
    // Biểu đồ cột nhóm tổng quát: nhãn trục x, nhiều chuỗi số.
    charts: list(s.charts, 8).map((c) => {
      const labels = (Array.isArray(c.labels) ? c.labels : []).slice(0, 24).map((x) => str(x, 30));
      return {
        title: str(c.title, 160), unit: str(c.unit, 12), note: str(c.note, 400), lower_better: !!c.lower_better,
        labels,
        series: list(c.series, 4).map((x) => ({ name: str(x.name, 80), values: labels.map((_, i) => { const v = Number(x.values?.[i]); return Number.isFinite(v) ? v : null; }) })),
      };
    }).filter((c) => c.labels.length && c.series.length),
    sections: list(s.sections, 12).map((x) => ({ title: str(x.title, 160), markdown: str(x.markdown, 20000) })).filter((x) => x.title || x.markdown),
    replies: list(s.replies, 500).map((x) => ({ to: str(x.to, 40), at: str(x.at, 40), text: str(x.text, 3000) })).filter((x) => x.to),
    timeline: list(s.timeline, 1000).map((t) => ({
      at: str(t.at, 40), kind: KINDS.includes(t.kind) ? t.kind : '', title: str(t.title, 200), text: str(t.text, 1500),
    })),
  };
}

// Đọc file thường trong thư mục nguồn; từ chối symlink và file quá lớn.
async function readSafe(dir, rel, maxBytes) {
  const p = path.join(dir, rel);
  if (!p.startsWith(dir + path.sep)) return null;
  let st;
  try { if ((await fsp.lstat(dir)).isSymbolicLink()) return null; st = await fsp.lstat(p); } catch { return null; }
  if (!st.isFile() || st.size > maxBytes) return null;
  for (let d = path.dirname(p); d !== dir; d = path.dirname(d)) if ((await fsp.lstat(d)).isSymbolicLink()) return null;
  return { text: await fsp.readFile(p, 'utf8'), mtime: st.mtimeMs, size: st.size };
}

export function research({ root, appendLog }) {
  const BASE = path.join(root, 'research');
  const STATE = path.join(BASE, '.hub');
  fs.mkdirSync(STATE, { recursive: true });
  const cache = new Map(); // id -> { mtime, data }
  const paperCache = new Map();

  function dirOf(id) {
    if (!ID_RE.test(id)) { const e = new Error('Nguồn không hợp lệ'); e.status = 400; throw e; }
    return path.join(BASE, id);
  }

  async function ids() {
    let ents = [];
    try { ents = await fsp.readdir(BASE, { withFileTypes: true }); } catch {}
    return ents.filter((d) => d.isDirectory() && !d.isSymbolicLink() && ID_RE.test(d.name)).map((d) => d.name).sort();
  }

  async function docs(dir) {
    let ents = [];
    try { ents = await fsp.readdir(path.join(dir, 'docs'), { withFileTypes: true }); } catch { return []; }
    const out = [];
    for (const d of ents) {
      if (!d.isFile() || !DOC_RE.test(d.name)) continue;
      const st = await fsp.lstat(path.join(dir, 'docs', d.name));
      out.push({ name: d.name, size: st.size, mtime: new Date(st.mtimeMs).toISOString() });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  async function pdfs(dir) {
    let ents = [];
    try { if ((await fsp.lstat(path.join(dir, 'pdf'))).isSymbolicLink()) return []; ents = await fsp.readdir(path.join(dir, 'pdf'), { withFileTypes: true }); } catch { return []; }
    const out = [];
    for (const d of ents) {
      if (!d.isFile() || !PDF_RE.test(d.name)) continue;
      const st = await fsp.lstat(path.join(dir, 'pdf', d.name));
      out.push({ name: d.name, size: st.size, mtime: new Date(st.mtimeMs).toISOString() });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  async function hasNote(id, pid) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(pid || '')) return false;
    const st = await fsp.lstat(path.join(dirOf(id), 'paper-notes', `${pid}.md`)).catch(() => null);
    return !!st?.isFile();
  }
  // Ghi chú đầy đủ của từng paper: research/<id>/paper-notes/<paper-id>.md
  async function paperNote(id, pid) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(pid || '')) throw err(400, 'Mã paper không hợp lệ');
    if ((await fsp.lstat(path.join(dirOf(id), 'paper-notes')).catch(() => null))?.isSymbolicLink()) throw err(404, 'Không có note');
    const f = await readSafe(dirOf(id), path.join('paper-notes', `${pid}.md`), MB);
    if (!f) throw err(404, 'Chưa có note đầy đủ cho paper này');
    return f.text;
  }

  async function pdfPath(id, name) {
    if (!PDF_RE.test(name)) throw err(400, 'Tên PDF không hợp lệ');
    const dir = dirOf(id);
    const p = path.join(dir, 'pdf', name);
    for (const q of [dir, path.join(dir, 'pdf'), p]) {
      let st; try { st = await fsp.lstat(q); } catch { throw err(404, 'Không tìm thấy PDF'); }
      if (st.isSymbolicLink()) throw err(404, 'Không tìm thấy PDF');
    }
    return p;
  }

  // ---- góp ý gửi ngược cho researcher (server kéo về qua /ingest) ----
  // Mỗi tin một file research/.hub/outbox/<id>/<msg>.json; server xác nhận thì có thêm <msg>.ack.
  const OUT = path.join(STATE, 'outbox');
  async function messages(id) {
    const dir = path.join(OUT, dirOf(id) && id);
    let names = [];
    try { names = await fsp.readdir(dir); } catch { return []; }
    const acks = new Set(names.filter((n) => n.endsWith('.ack')).map((n) => n.slice(0, -4)));
    const out = [];
    for (const n of names.filter((x) => x.endsWith('.json'))) {
      try { const m = JSON.parse(await fsp.readFile(path.join(dir, n), 'utf8')); out.push({ ...m, received: acks.has(m.id) }); } catch {}
    }
    return out.sort((a, b) => b.at.localeCompare(a.at));
  }
  // kind: suggest | question | info | priority (góp ý tự do), answer (trả lời câu hỏi), done (blocker đã xong),
  // read (nhờ đọc một paper theo link), seed (gợi ý idea từ một paper). ref mang chi tiết tương ứng.
  async function sendMessage(id, { kind, idea, text, ref = {} }) {
    if (!(await ids()).includes(id)) throw err(404, 'Không có pipeline này');
    const KIND = ['suggest', 'question', 'info', 'priority', 'answer', 'done', 'read', 'seed'];
    kind = KIND.includes(kind) ? kind : 'suggest';
    const r = {};
    if (ref.question) r.question = str(ref.question, 40);
    if (ref.choice) r.choice = str(ref.choice, 200);
    if (ref.blocker) r.blocker = str(ref.blocker, 40);
    if (ref.paper) r.paper = str(ref.paper, 60);
    if (/^https?:\/\/\S+$/.test(ref.url || '')) r.url = str(ref.url, 500);
    if (PDF_RE.test(ref.pdf || '')) { r.pdf = ref.pdf; const pg = parseInt(ref.page, 10); if (pg > 0 && pg < 10000) r.page = pg; }
    if (kind === 'answer' && !(r.question && r.choice)) throw err(400, 'Thiếu câu hỏi hoặc lựa chọn');
    if (kind === 'done' && !r.blocker) throw err(400, 'Thiếu blocker');
    if (kind === 'read' && !r.url) throw err(400, 'Cần link http(s) của paper');
    if (kind === 'seed' && !r.paper) throw err(400, 'Thiếu paper');
    const DEF = { answer: `Chọn: ${r.choice}`, done: 'Đã xong', read: `Đọc bài này: ${r.url}`, seed: `Gợi ý idea từ paper ${r.paper}` };
    const t = str(text, 5000).trim() || DEF[kind] || '';
    if (!t) throw err(400, 'Nội dung trống');
    const m = { id: `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`, at: new Date().toISOString(),
      kind, idea: /^I\d{1,4}$/.test(idea || '') ? idea : '', text: t, ...(Object.keys(r).length ? { ref: r } : {}) };
    const dir = path.join(OUT, id);
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(path.join(dir, `${m.id}.json`), JSON.stringify(m));
    await appendLog('hub', `Góp ý gửi pipeline ${id}${m.idea ? ` (${m.idea})` : ''}: ${t}`);
    return m;
  }

  async function load(id) {
    const dir = dirOf(id);
    const f = await readSafe(dir, 'status.json', 10 * MB);
    if (!f) return { id, data: null, received: null, error: 'Chưa nhận được status.json' };
    const hit = cache.get(id);
    if (hit && hit.mtime === f.mtime) return hit.value;
    let value;
    try { value = { id, data: normalize(JSON.parse(f.text)), received: new Date(f.mtime).toISOString(), error: null }; }
    catch (e) { value = { id, data: null, received: new Date(f.mtime).toISOString(), error: `status.json lỗi: ${e.message.slice(0, 200)}` }; }
    cache.set(id, { mtime: f.mtime, value });
    return value;
  }

  const stale = (received) => !received || Date.now() - Date.parse(received) > STALE_MS;

  // Tóm tắt cho danh sách nguồn và trang Tổng quan.
  async function summaries() {
    const out = [];
    for (const id of await ids()) {
      const r = await load(id);
      const d = r.data;
      const count = (s) => d?.ideas.filter((i) => i.status === s).length || 0;
      out.push({
        id, name: d?.name || id, updated: d?.updated || null, received: r.received, stale: stale(r.received), error: r.error,
        state: d?.state || null,
        lanes: d?.lanes.map(({ lane, idea, title, stage }) => ({ lane, idea, title, stage })) || [],
        counts: { ideas: d?.ideas.length || 0, run: count('run'), pos: count('pos'), kill: count('kill'), stop: count('stop'), hold: count('hold') },
        blockers: d?.blockers.length || 0,
        questions: d?.questions.length || 0,
        latest: d ? [...d.timeline].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 3) : [],
      });
    }
    return out;
  }

  async function detail(id) {
    const r = await load(id);
    const dir = dirOf(id);
    let papers = null;
    try { const st = await fsp.lstat(path.join(dir, 'papers.json')); if (st.isFile()) papers = { size: st.size }; } catch {}
    return { ...r, stale: stale(r.received), docs: await docs(dir), pdfs: await pdfs(dir), papers, messages: await messages(id) };
  }

  async function doc(id, name) {
    if (!DOC_RE.test(name)) { const e = new Error('Tên tài liệu không hợp lệ'); e.status = 400; throw e; }
    const f = await readSafe(dirOf(id), path.join('docs', name), 4 * MB);
    if (!f) { const e = new Error('Không tìm thấy tài liệu'); e.status = 404; throw e; }
    return f.text;
  }

  // papers.json: mảng {id,title,authors,year,area,venue,summary,limits,code,url,verified,ideas[]}. Lọc phía server để không gửi vài chục MB xuống điện thoại.
  async function papers(id, { q = '', area = '', used = false, year = '', code = false, verified = false, sort = 'used', offset = 0, limit = 40 } = {}) {
    const f = await readSafe(dirOf(id), 'papers.json', 80 * MB);
    if (!f) { const e = new Error('Pipeline này chưa gửi papers.json'); e.status = 404; throw e; }
    let hit = paperCache.get(id);
    if (!hit || hit.mtime !== f.mtime) {
      let arr = [];
      try { arr = JSON.parse(f.text); } catch {}
      const rows = (Array.isArray(arr) ? arr : []).slice(0, 50000).filter((p) => p && typeof p === 'object').map((p) => {
        const row = {
          id: str(p.id, 60), title: str(p.title, 400), authors: str(p.authors, 200), year: str(p.year, 8), area: str(p.area, 60),
          venue: str(p.venue, 200), summary: str(p.summary, 3000), limits: str(p.limits, 1500), code: str(p.code, 600),
          url: /^https?:\/\//.test(p.url || '') ? str(p.url, 400) : '', verified: !!p.verified,
          ideas: Array.isArray(p.ideas) ? p.ideas.slice(0, 20).map((x) => str(x, 20)) : [],
        };
        row._t = [row.id, row.title, row.authors, row.venue, row.summary, row.limits, row.area, row.ideas.join(' ')].join(' ').toLowerCase();
        return row;
      });
      const areas = {};
      for (const r of rows) areas[r.area] = (areas[r.area] || 0) + 1;
      // areas: [tên, tổng, số đã kiểm] để vẽ biểu đồ theo lĩnh vực.
      const ver = {};
      for (const r of rows) if (r.verified) ver[r.area] = (ver[r.area] || 0) + 1;
      hit = { mtime: f.mtime, rows, areas: Object.entries(areas).sort((a, b) => b[1] - a[1]).map(([a, n]) => [a, n, ver[a] || 0]),
        verified: rows.filter((r) => r.verified).length, withCode: rows.filter((r) => r.code).length };
      paperCache.set(id, hit);
    }
    const words = String(q).toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const yr = (r) => parseInt(r.year, 10) || 0;
    const SORT = {
      used: (a, b) => b.ideas.length - a.ideas.length || yr(b) - yr(a),
      new: (a, b) => yr(b) - yr(a) || String(b.id).localeCompare(String(a.id)),
      title: (a, b) => a.title.localeCompare(b.title),
    };
    const found = hit.rows.filter((r) => (!area || r.area === area) && (!used || r.ideas.length) && (!code || r.code) && (!verified || r.verified)
      && (!year || (year === 'old' ? yr(r) && yr(r) <= 2024 : String(r.year) === year)) && words.every((w) => r._t.includes(w)))
      .sort(SORT[sort] || SORT.used);
    const o = Math.max(0, parseInt(offset, 10) || 0);
    const n = Math.min(100, Math.max(1, parseInt(limit, 10) || 40));
    return { total: hit.rows.length, matched: found.length, areas: hit.areas, verified: hit.verified, withCode: hit.withCode, items: await Promise.all(found.slice(o, o + n).map(async ({ _t, ...r }) => ({ ...r, note: await hasNote(id, r.id) }))) };
  }

  // Đồ thị paper–idea: các paper có ideas[] nối với idea tương ứng (kèm trạng thái idea từ status.json).
  async function graph(id) {
    await papers(id, { limit: 1 });
    const rows = paperCache.get(id).rows.filter((r) => r.ideas.length);
    const st = (await load(id)).data;
    const info = Object.fromEntries((st?.ideas || []).map((i) => [i.id, i]));
    const ideaIds = [...new Set(rows.flatMap((r) => r.ideas))];
    return {
      ideas: ideaIds.map((i) => ({ id: i, title: info[i]?.title || '', status: info[i]?.status || '', result: info[i]?.result || '' })),
      papers: rows.slice(0, 1500).map(({ _t, ...r }) => ({ id: r.id, title: r.title, year: r.year, area: r.area, verified: r.verified, url: r.url, summary: r.summary.slice(0, 600), ideas: r.ideas })),
    };
  }

  // So với lần xem trước, ghi các thay đổi đáng chú ý vào activity.log.
  async function watch() {
    for (const id of await ids()) {
      const r = await load(id);
      if (!r.data) continue;
      const snapFile = path.join(STATE, `${id}.json`);
      let prev = null;
      try { prev = JSON.parse(await fsp.readFile(snapFile, 'utf8')); } catch {}
      if (prev?.received === r.received) continue;
      const d = r.data;
      const snap = {
        received: r.received,
        ideas: Object.fromEntries(d.ideas.map((i) => [i.id, i.status])),
        events: d.timeline.map((t) => `${t.at}|${t.title}`).slice(-400),
        lanes: Object.fromEntries(d.lanes.map((l) => [l.lane, `${l.idea}:${l.stage}`])),
        replies: d.replies.map((x) => x.to),
        questions: d.questions.map((q) => q.id),
        blockers: d.blockers.map((b) => b.id),
      };
      const who = `pipeline:${id}`;
      const lines = [];
      if (!prev) lines.push(`Bắt đầu nhận kết quả từ pipeline "${d.name || id}": ${d.ideas.length} idea, ${d.lanes.length} lane`);
      else {
        const NAME = { run: 'đang chạy', pos: 'DƯƠNG TÍNH', kill: 'KILL', stop: 'STOP', hold: 'tạm dừng' };
        for (const i of d.ideas) {
          const before = prev.ideas?.[i.id];
          if (!before) lines.push(`Idea mới ${i.id}: ${i.title}`);
          else if (before !== i.status) lines.push(`${i.id} → ${NAME[i.status]}: ${i.result || i.title}`);
        }
        const seen = new Set(prev.events || []);
        for (const t of d.timeline) if (!seen.has(`${t.at}|${t.title}`) && t.kind === 'res') lines.push(`Kết quả: ${t.title}`);
        const oldQ = new Set(prev.questions || []);
        for (const q of d.questions) if (!oldQ.has(q.id)) lines.push(`Câu hỏi chờ bạn: ${q.title}`);
        const oldB = new Set(prev.blockers || []);
        for (const b of d.blockers) if (['me', 'user'].includes(b.who) && !oldB.has(b.id)) lines.push(`Cần bạn: ${b.title}`);
        const answered = new Set(prev.replies || []);
        for (const x of d.replies) if (!answered.has(x.to)) lines.push(`Researcher trả lời góp ý: ${x.text}`);
      }
      const MAX = 8;
      for (const l of lines.slice(0, MAX)) await appendLog(who, l);
      if (lines.length > MAX) await appendLog(who, `và ${lines.length - MAX} thay đổi khác, xem trang Nghiên cứu`);
      await fsp.writeFile(snapFile, JSON.stringify(snap));
    }
  }

  return { ids, summaries, detail, doc, papers, graph, watch, pdfPath, paperNote, sendMessage, messages };
}
