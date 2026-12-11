// Skill viết plugin: file Markdown mô tả cách code mà agent làm theo khi viết hoặc sửa plugin.
// Có sẵn: apps/research-hub/skills/plugin/*.md. Của người dùng: <workspace>/skills/plugin/*.md (sửa được trên trang Tệp).
// Skill của người dùng trùng id thì thay skill có sẵn. Front matter: name, description.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const BUILTIN = path.join(import.meta.dirname, '..', 'skills', 'plugin');
const ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
const MAX = 20000;
const err = (status, message) => Object.assign(new Error(message), { status });

export function parseSkill(text) {
  text = text.replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  const meta = {};
  if (m) for (const line of m[1].split('\n')) {
    const k = /^(\w+):\s*(.*)$/.exec(line);
    if (k) meta[k[1]] = k[2].replace(/^["']|["']$/g, '').trim();
  }
  return { name: meta.name || '', description: meta.description || '', body: (m ? text.slice(m[0].length) : text).trim() };
}

export function skillManager({ root, io = fsp }) {
  const USER = path.join(root, 'skills', 'plugin');
  const rel = (id) => `skills/plugin/${id}.md`;

  async function readDir(dir, builtin) {
    let names = [];
    try { names = await fsp.readdir(dir, { withFileTypes: true }); } catch { return []; }
    const out = [];
    for (const e of names) {
      if (!e.isFile() || e.isSymbolicLink() || !e.name.endsWith('.md')) continue;
      const id = e.name.slice(0, -3);
      if (!ID_RE.test(id)) continue;
      const text = (await fsp.readFile(path.join(dir, e.name), 'utf8')).slice(0, MAX);
      const s = parseSkill(text);
      out.push({ id, name: s.name || id, description: s.description, builtin, path: builtin ? null : rel(id), body: s.body });
    }
    return out;
  }
  async function all() {
    const user = await readDir(USER, false);
    const res = [...user];
    for (const b of await readDir(BUILTIN, true)) {
      const u = res.find((x) => x.id === b.id);
      if (u) u.overrides = true; else res.push(b);
    }
    const order = ['chuan', 'pdca-hop-dong', 'nhanh'];
    const rank = (s) => (s.builtin ? 100 + (order.indexOf(s.id) + 1 || 50) : 0);
    return res.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }
  async function list() { return (await all()).map(({ body, ...s }) => s); }
  async function get(id) {
    const s = (await all()).find((x) => x.id === id);
    if (!s) throw err(404, 'Không có skill này');
    return s;
  }
  // Chép một skill ra skills/plugin/ để người dùng sửa. Trả về đường dẫn file mới.
  async function customize(id) {
    const s = await get(id);
    await fsp.mkdir(USER, { recursive: true });
    // Luôn tạo bản mới bên cạnh, để bản gốc vẫn còn để tham khảo.
    const base = (s.builtin ? `${s.id}-cua-toi` : s.id).slice(0, 36);
    let nid = s.builtin ? base : `${base}-2`;
    for (let i = 2; fs.existsSync(path.join(USER, `${nid}.md`)); i++) nid = `${base}-${i}`;
    const name = s.builtin ? `${s.name} (của tôi)` : `${s.name} (${nid.split('-').pop()})`;
    const text = `---\nname: ${name}\ndescription: ${s.description}\n---\n\n${s.body}\n`;
    await io.writeFile(path.join(USER, `${nid}.md`), text, { flag: 'wx' });
    return { id: nid, path: rel(nid) };
  }
  // Đoạn chèn vào lời giao việc cho agent.
  async function promptFor(id) {
    if (!id) return '';
    const s = await get(id);
    return `\n\nCách code phải theo (skill "${s.name}"${s.path ? `, file ${s.path}` : ''}, do người dùng chọn):\n\n${s.body}\n`;
  }
  return { USER, list, get, customize, promptFor };
}
