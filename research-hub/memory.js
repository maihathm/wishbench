// Kho memory chung cho mọi agent (Claude, Codex, Antigravity): Wishbench/memory/.
//   memory/<slug>.md            ghi nhớ đã duyệt (front matter: name, description, type, updated)
//   memory/MEMORY.md            mục lục, Hub tự sinh, agent đọc đầu mỗi phiên
//   memory/_proposed/<slug>.md  agent đề xuất; chỉ người dùng duyệt trên Hub mới vào kho
// Không xóa file: bỏ thì chuyển vào .trash/memory/.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';
import os from 'node:os';
import crypto from 'node:crypto';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;
export const TYPES = { user: 'Về bạn', feedback: 'Cách làm việc', project: 'Dự án & quyết định', reference: 'Tham chiếu' };
const err = (status, message) => Object.assign(new Error(message), { status });

function parse(text) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  let fm = {};
  if (m) { try { fm = YAML.parse(m[1]) || {}; } catch {} }
  return { fm: typeof fm === 'object' ? fm : {}, body: (m ? m[2] : text).trim() };
}
function render({ name, description, type, updated, source }, body) {
  const fm = { name, description, type, updated, ...(source ? { source } : {}) };
  return `---\n${YAML.stringify(fm).trim()}\n---\n\n${String(body).trim()}\n`;
}
const clean = (s, n) => String(s ?? '').replace(/[\r\u0000]/g, '').trim().slice(0, n);

// Sổ duyệt nằm NGOÀI Wishbench (agent không ghi được): slug -> sha256 nội dung đã duyệt.
// File trong memory/ không khớp sổ (agent tự chép vào bằng mv/cp, hay Codex ghi thẳng) không vào mục lục và không vào prompt.
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

export function memoryStore({ root, appendLog, today, registry = process.env.MEMORY_REGISTRY || path.join(os.homedir(), '.config/mynas-hub/memory-approved.json') }) {
  const DIR = path.join(root, 'memory');
  const readReg = () => { try { return JSON.parse(fs.readFileSync(registry, 'utf8')); } catch { return {}; } };
  const writeReg = (r) => { fs.mkdirSync(path.dirname(registry), { recursive: true, mode: 0o700 }); fs.writeFileSync(`${registry}.tmp`, JSON.stringify(r, null, 1), { mode: 0o600 }); fs.renameSync(`${registry}.tmp`, registry); };
  async function register(slug) {
    const r = readReg();
    const p = path.join(DIR, `${slug}.md`);
    if (fs.existsSync(p)) r[slug] = sha(await fsp.readFile(p, 'utf8')); else delete r[slug];
    writeReg(r);
  }
  const PROP = path.join(DIR, '_proposed');
  const TRASH = path.join(root, '.trash', 'memory');
  fs.mkdirSync(PROP, { recursive: true });

  async function readDir(dir, proposed) {
    const reg = proposed ? {} : readReg();
    let names = [];
    try { names = await fsp.readdir(dir, { withFileTypes: true }); } catch { return []; }
    const out = [];
    for (const d of names) {
      if (!d.isFile() || !d.name.endsWith('.md') || d.name === 'MEMORY.md') continue;
      const slug = d.name.slice(0, -3);
      if (!SLUG_RE.test(slug)) continue;
      const st = await fsp.lstat(path.join(dir, d.name));
      if (st.isSymbolicLink()) continue;
      const text = await fsp.readFile(path.join(dir, d.name), 'utf8').catch(() => '');
      if (text.length > 64 * 1024) continue;
      const { fm, body } = parse(text);
      out.push({
        slug, proposed, name: clean(fm.name || slug, 120), description: clean(fm.description, 300),
        type: TYPES[fm.type] ? fm.type : 'project', updated: clean(fm.updated, 20), source: clean(fm.source, 200), body: body.slice(0, 20000),
        exists: proposed ? fs.existsSync(path.join(DIR, d.name)) : undefined,
        verified: proposed ? false : reg[slug] === sha(text),
      });
    }
    return out.sort((a, b) => b.updated.localeCompare(a.updated) || a.slug.localeCompare(b.slug));
  }

  // Mục lục ngắn: mỗi ghi nhớ một dòng, nhóm theo loại. Agent đọc file này đầu phiên.
  async function writeIndex() {
    const items = (await readDir(DIR, false)).filter((x) => x.verified);
    const owner = String(process.env.HUB_OWNER_NAME || '').trim();
    const lines = [owner ? `# Memory của ${owner}` : '# Memory', '', 'Mục lục do Wishbench sinh ra, đừng sửa tay. Mỗi dòng trỏ tới một file trong memory/. Đọc file đó khi cần chi tiết.', ''];
    for (const [t, label] of Object.entries(TYPES)) {
      const g = items.filter((x) => x.type === t);
      if (!g.length) continue;
      lines.push(`## ${label}`, '', ...g.map((x) => `- [${x.name}](${x.slug}.md): ${x.description}`), '');
    }
    const tmp = path.join(DIR, `.MEMORY.${process.pid}.tmp`);
    await fsp.writeFile(tmp, lines.join('\n'));
    await fsp.rename(tmp, path.join(DIR, 'MEMORY.md'));
    return items;
  }

  async function list() {
    const all = await readDir(DIR, false);
    // File lạ trong memory/ (không qua Hub) hiện như đề xuất, cần duyệt.
    return { items: all.filter((x) => x.verified), proposed: [...await readDir(PROP, true), ...all.filter((x) => !x.verified).map((x) => ({ ...x, outside: true }))], types: TYPES };
  }

  function file(slug, proposed = false) {
    if (!SLUG_RE.test(slug || '')) throw err(400, 'Tên ghi nhớ không hợp lệ');
    return path.join(proposed ? PROP : DIR, `${slug}.md`);
  }

  async function toTrash(p, sub) {
    const dest = path.join(TRASH, sub, `${path.basename(p, '.md')}.${new Date().toISOString().replace(/[:.]/g, '-')}.md`);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.rename(p, dest);
  }

  // Người dùng tạo hoặc sửa một ghi nhớ trong kho.
  async function save({ slug, name, description, type, body, source }, { create = false } = {}) {
    const p = file(slug);
    if (create && fs.existsSync(p)) throw err(409, 'Đã có ghi nhớ cùng tên');
    if (!clean(body, 20000)) throw err(400, 'Nội dung trống');
    if (fs.existsSync(p)) await toTrash(p, 'old');
    await fsp.writeFile(p, render({ name: clean(name, 120) || slug, description: clean(description, 300), type: TYPES[type] ? type : 'project', updated: today(), source: clean(source, 200) }, clean(body, 20000)));
    await register(slug);
    await writeIndex();
    await appendLog('hub', `${create ? 'Thêm' : 'Sửa'} memory ${slug}`);
  }

  async function approve(slug, edits = {}) {
    // File lạ nằm thẳng trong memory/: duyệt = ghi nhận nội dung hiện tại (có thể kèm sửa).
    if (!fs.existsSync(file(slug, true)) && fs.existsSync(file(slug))) {
      const { fm, body } = parse(await fsp.readFile(file(slug), 'utf8'));
      await save({ slug, name: edits.name ?? fm.name, description: edits.description ?? fm.description, type: edits.type ?? fm.type, body: edits.body ?? body, source: fm.source });
      return;
    }
    const p = file(slug, true);
    const text = await fsp.readFile(p, 'utf8').catch(() => { throw err(404, 'Không thấy đề xuất'); });
    const { fm, body } = parse(text);
    const m = { slug, name: edits.name ?? fm.name, description: edits.description ?? fm.description, type: edits.type ?? fm.type, body: edits.body ?? body, source: fm.source };
    const target = file(slug);
    if (fs.existsSync(target)) await toTrash(target, 'old');
    await fsp.writeFile(target, render({ name: clean(m.name, 120) || slug, description: clean(m.description, 300), type: TYPES[m.type] ? m.type : 'project', updated: today(), source: clean(m.source, 200) }, clean(m.body, 20000)));
    await toTrash(p, 'approved-proposals');
    await register(slug);
    await writeIndex();
    await appendLog('hub', `Duyệt memory ${slug}`);
  }

  async function reject(slug) {
    const p = fs.existsSync(file(slug, true)) ? file(slug, true) : file(slug);
    if (p === file(slug) && readReg()[slug]) throw err(400, 'Ghi nhớ này đã duyệt; dùng Bỏ');
    await toTrash(p, 'rejected');
    await appendLog('hub', `Bỏ đề xuất memory ${slug}`);
  }

  async function remove(slug) {
    await toTrash(file(slug), 'removed');
    await register(slug);
    await writeIndex();
    await appendLog('hub', `Bỏ memory ${slug} (chuyển vào .trash/memory/)`);
  }

  // Nội dung chèn vào tin nhắn đầu của mỗi phiên agent mới (giới hạn để không tốn token).
  // Dựng lại từ các ghi nhớ đã duyệt, không đọc MEMORY.md (agent có thể đã sửa file đó).
  async function indexText() {
    const items = (await readDir(DIR, false)).filter((x) => x.verified);
    if (!items.length) return '';
    return items.map((x) => `- [${TYPES[x.type]}] ${x.name}: ${x.description}${x.body.length <= 400 ? `\n  ${x.body.replace(/\n+/g, ' ')}` : ` (chi tiết: memory/${x.slug}.md)`}`).join('\n').slice(0, 6000);
  }

  return { list, save, approve, reject, remove, writeIndex, indexText, pendingCount: async () => (await list()).proposed.length };
}
