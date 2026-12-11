// Bản chụp trước/sau mỗi lần agent chạy, bằng một kho git ẩn nằm NGOÀI Wishbench (mặc định ~/.config/mynas-hub/shadow.git).
// Chỉ theo dõi các vùng văn bản agent hay sửa; private/, .share/, chats/, research/, ảnh, PDF không bao giờ vào kho.
// Dùng để xem diff của từng lần chạy và hoàn tác từng file (bản hiện tại chuyển vào .trash/, không xóa).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { badSegment, baseEnv } from './platform.mjs';

export const TRACKED = ['papers', 'notes', 'inbox', 'news', 'skills', 'prompts', 'blog', 'cv', 'views', 'shares', 'memory', 'plugins', 'apps', 'CLAUDE.md', 'README.md'];
const BIN_EXT = 'pdf png jpg jpeg gif webp heic svgz ico mp3 mp4 mov webm zip gz tgz tar 7z rar pt pth ckpt safetensors bin npy npz h5 parquet onnx sqlite db'.split(' ');
const SHA_RE = /^[0-9a-f]{40}$/;
const MAX_PATCH = 300 * 1024;

export function snapshots({ root, io = fsp, gitDir = process.env.SHADOW_GIT || path.join(os.homedir(), '.config/mynas-hub/shadow.git') }) {
  const base = ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', '-c', 'core.quotepath=false', '-c', 'core.autocrlf=false',
    '-c', 'user.name=Wishbench Hub', '-c', 'user.email=hub@localhost', '-c', 'gc.auto=0', `--git-dir=${gitDir}`, `--work-tree=${root}`];
  const env = { PATH: process.env.PATH, HOME: os.homedir(), LANG: 'C.UTF-8', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', ...baseEnv() };
  const git = (args, { buffer = false, input } = {}) => new Promise((resolve, reject) => {
    const p = execFile('git', [...base, ...args], { cwd: root, env, maxBuffer: 64 * 1024 * 1024, timeout: 30000, encoding: buffer ? 'buffer' : 'utf8' }, (err, out, errOut) => {
      if (err) { err.message = `git ${args[0]}: ${String(errOut || err.message).trim().split('\n').pop()}`; reject(err); } else resolve(out);
    });
    if (input != null) p.stdin.end(input);
  });

  let ready = null;
  function init() {
    ready ||= (async () => {
      if (!fs.existsSync(path.join(gitDir, 'HEAD'))) {
        await fsp.mkdir(path.dirname(gitDir), { recursive: true, mode: 0o700 });
        await new Promise((res, rej) => execFile('git', ['init', '-q', '--bare', gitDir], { env }, (e) => (e ? rej(e) : res())));
        await git(['config', 'core.bare', 'false']);
      }
      // Danh sách trắng: bỏ hết, chỉ mở các vùng theo dõi. Ghi lại mỗi lần khởi động để luật luôn mới.
      const ex = ['/*', ...TRACKED.map((t) => `!/${t}${t.includes('.') ? '' : '/'}`), '/plugins/_data/', 'node_modules/', '_site/', '.git', '.jekyll-cache/',
        ...BIN_EXT.map((e) => `*.${e}`), ...BIN_EXT.map((e) => `*.${e.toUpperCase()}`)].join('\n') + '\n';
      await fsp.mkdir(path.join(gitDir, 'info'), { recursive: true });
      await fsp.writeFile(path.join(gitDir, 'info/exclude'), ex);
      await git(['rm', '-rq', '--cached', '--ignore-unmatch', '--', '.tmp']);
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }

  // Các lần chụp chạy nối tiếp nhau để hai job song song không giẫm lên index.
  let chain = Promise.resolve();
  const serial = (fn) => { const r = chain.then(fn, fn); chain = r.catch(() => {}); return r; };

  // Git ignores common binary formats. Keep a lightweight manifest so rehearsal can name them.
  async function uncovered() {
    const files = new Map();
    const skip = new Set(['node_modules', '_site', '.git', '.tmp', '.jekyll-cache']);
    async function visit(rel) {
      const abs = path.join(root, rel);
      const st = await fsp.lstat(abs).catch(e => { if (e.code !== 'ENOENT') throw e; });
      if (!st || st.isSymbolicLink()) return;
      if (st.isDirectory()) {
        for (const name of await fsp.readdir(abs)) {
          const child = rel + '/' + name;
          if (!skip.has(name) && !['plugins/_data', 'shares/.comments', 'shares/.versions'].includes(child)) await visit(child);
        }
      } else if (st.isFile() && (st.size > 16 * 1024 * 1024 || BIN_EXT.includes(path.extname(rel).slice(1).toLowerCase()))) {
        files.set(rel, st.size + ':' + st.mtimeMs + ':' + st.ctimeMs);
      }
    }
    for (const name of TRACKED) await visit(name);
    return files;
  }

  // Either side can be opaque, e.g. a formerly large file rewritten as short text.
  function rehearsalPlan(changes, before, after, touched, shared) {
    const names = new Set([...before.keys(), ...after.keys()]);
    const uncovered = [], removed = [], files = [];
    for (const name of names) {
      if (before.get(name) === after.get(name) || touched(name)) continue;
      if (after.has(name) || fs.existsSync(path.join(root, name))) uncovered.push(name);
      else removed.push(name);
    }
    for (const file of changes) {
      const p = file.path;
      if (names.has(p) || touched(p) || p.startsWith('shares/.versions/') || p.startsWith('shares/.comments/')) continue;
      if (file.binary || shared.has(p)) (file.status === 'D' ? removed : uncovered).push(p);
      else files.push(file);
    }
    return { files, uncovered, removed };
  }

  function snap(label, omitted) {
    return serial(async () => {
      await init();
      if (omitted?.size) {
        const candidates = (await git(['ls-files', '-coz', '--exclude-standard', '--', '.', ':(top,glob,exclude)**/.tmp/**'])).split('\0');
        const specs = candidates.filter(p => p && !omitted.has(p)).map(p => ':(literal)' + p);
        if (specs.length) await git(['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'], { input: specs.join('\0') + '\0' });
      } else await git(['add', '-A', '--', '.', ':(top,glob,exclude)**/.tmp/**']);
      await git(['commit', '-q', '--allow-empty', '--no-verify', '-m', String(label).slice(0, 200)]);
      return (await git(['rev-parse', 'HEAD'])).trim();
    });
  }

  const okPath = (p) => typeof p === 'string' && p && !p.startsWith('/') && !p.split('/').some((s) => s === '..' || s === '' || badSegment(s)) && TRACKED.includes(p.split('/')[0]);

  async function changes(a, b) {
    if (!SHA_RE.test(a) || !SHA_RE.test(b)) throw Object.assign(new Error('Mã bản chụp không hợp lệ'), { status: 400 });
    await init();
    const ns = (await git(['diff', '--name-status', '-z', '--no-renames', a, b])).split('\0');
    const st = {};
    for (let i = 0; i + 1 < ns.length; i += 2) st[ns[i + 1]] = ns[i][0];
    const num = (await git(['diff', '--numstat', '-z', '--no-renames', a, b])).split('\0').filter(Boolean);
    return num.map((l) => {
      const [add, del, ...rest] = l.split('\t');
      const p = rest.join('\t');
      return { path: p, status: st[p] || 'M', add: add === '-' ? null : +add, del: del === '-' ? null : +del, binary: add === '-' };
    }).filter((f) => okPath(f.path));
  }

  async function patch(a, b, p) {
    if (!SHA_RE.test(a) || !SHA_RE.test(b) || !okPath(p)) throw Object.assign(new Error('Tham số không hợp lệ'), { status: 400 });
    await init();
    const out = await git(['diff', '--no-renames', '--no-color', '-U3', a, b, '--', p]);
    return out.length > MAX_PATCH ? out.slice(0, MAX_PATCH) + '\n… (cắt bớt)\n' : out;
  }

  async function show(sha, p) {
    try { return await git(['show', `${sha}:${p}`], { buffer: true }); } catch (error) {
      if (await git(['ls-tree', '-z', sha, '--', p])) throw error;
      return null;
    }
  }

  // Hoàn tác: chỉ khi file hiện tại còn y như bản agent để lại (b). Nếu sau đó đã có ai sửa thì báo xung đột, không đụng.
  async function revert(a, b, paths, { trash }) {
    const list = await changes(a, b);
    const allowed = new Set(list.map((f) => f.path));
    const done = [], conflicts = [];
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    for (const p of paths) {
      if (!allowed.has(p)) { conflicts.push({ path: p, reason: 'không thuộc lần chạy này' }); continue; }
      const abs = path.resolve(root, p);
      if (!abs.startsWith(root + path.sep)) { conflicts.push({ path: p, reason: 'đường dẫn lạ' }); continue; }
      const st = await fsp.lstat(abs).catch(() => null);
      if (st && !st.isFile()) { conflicts.push({ path: p, reason: 'không phải file thường' }); continue; }
      const cur = st ? await fsp.readFile(abs) : null;
      const atB = await show(b, p);
      if ((cur == null) !== (atB == null) || (cur && !cur.equals(atB))) { conflicts.push({ path: p, reason: 'file đã đổi sau lần chạy' }); continue; }
      const atA = await show(a, p);
      if (cur) {
        const dest = path.join(trash, stamp, p);
        await fsp.mkdir(path.dirname(dest), { recursive: true });
        await io.rename(abs, dest);
      }
      if (atA) {
        await fsp.mkdir(path.dirname(abs), { recursive: true });
        await io.writeFile(abs, atA);
      }
      done.push(p);
    }
    return { done, conflicts };
  }

  // ---- Hoàn tác từng đoạn (hunk) ----
  // Chia diff -U3 của một file thành các đoạn. Mỗi đoạn được thử ngược (git apply -R --check) trên file HIỆN TẠI:
  // 'present' = đoạn còn nguyên như agent để lại, 'reverted' = đã về như trước, 'changed' = có người sửa chỗ đó sau.
  const MAX_HUNKS = 80;
  async function splitHunks(a, b, p) {
    if (!SHA_RE.test(a) || !SHA_RE.test(b) || !okPath(p)) throw Object.assign(new Error('Tham số không hợp lệ'), { status: 400 });
    await init();
    const out = await git(['diff', '--no-renames', '--no-color', '-U3', a, b, '--', p]);
    if (/^(new file|deleted file)/m.test(out) || /^Binary files/m.test(out)) return null;
    const lines = (out.endsWith('\n') ? out.slice(0, -1) : out).split('\n');
    const first = lines.findIndex((l) => l.startsWith('@@'));
    if (first < 0) return null;
    const header = lines.slice(0, first).join('\n') + '\n';
    const hunks = [];
    for (let i = first; i < lines.length; i++) {
      if (lines[i].startsWith('@@')) hunks.push([lines[i]]); else hunks.at(-1).push(lines[i]);
    }
    return { header, hunks: hunks.map((h) => h.join('\n') + '\n') };
  }
  // Chạy git apply trên một bản sao tạm của file hiện tại; trả nội dung mới, hoặc null nếu đoạn không khớp.
  async function applyOn(cur, p, patchText, { reverse = true, check = false } = {}) {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'hub-hunk-'));
    try {
      const f = path.join(tmp, 'w', p);
      await fsp.mkdir(path.dirname(f), { recursive: true });
      await fsp.writeFile(f, cur);
      await fsp.writeFile(path.join(tmp, 'p.diff'), patchText);
      const ok = await new Promise((res) => execFile('git', ['apply', ...(reverse ? ['-R'] : []), ...(check ? ['--check'] : []), '--whitespace=nowarn', path.join(tmp, 'p.diff')],
        { cwd: path.join(tmp, 'w'), env, timeout: 15000 }, (e) => res(!e)));
      if (!ok) return null;
      return check ? true : await fsp.readFile(f);
    } finally { await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {}); }
  }
  async function hunks(a, b, p) {
    const sp = await splitHunks(a, b, p);
    if (!sp) return null;
    const abs = path.resolve(root, p);
    const cur = abs.startsWith(root + path.sep) ? await fsp.readFile(abs).catch(() => null) : null;
    const list = [];
    for (const [i, text] of sp.hunks.entries()) {
      let state = 'changed';
      if (cur && i < MAX_HUNKS) {
        if (await applyOn(cur, p, sp.header + text, { check: true })) state = 'present';
        else if (await applyOn(cur, p, sp.header + text, { reverse: false, check: true })) state = 'reverted';
      } else if (i >= MAX_HUNKS) state = 'unknown';
      list.push({ i, text, state });
    }
    return list;
  }
  // Hoàn tác các đoạn đã chọn trên file hiện tại. Đoạn nào không còn khớp (đã sửa sau) thì báo, không ghi gì.
  async function revertHunks(a, b, p, idx, { trash }) {
    const list = await changes(a, b);
    if (!list.some((f) => f.path === p)) throw Object.assign(new Error('File không thuộc lần chạy này'), { status: 404 });
    const sp = await splitHunks(a, b, p);
    if (!sp) throw Object.assign(new Error('File mới, đã xóa hoặc nhị phân: hãy hoàn tác cả file'), { status: 400 });
    const sel = [...new Set(idx.map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < sp.hunks.length).sort((x, y) => x - y);
    if (!sel.length) throw Object.assign(new Error('Chưa chọn đoạn nào'), { status: 400 });
    const abs = path.resolve(root, p);
    if (!abs.startsWith(root + path.sep)) throw Object.assign(new Error('Đường dẫn lạ'), { status: 400 });
    const st = await fsp.lstat(abs).catch(() => null);
    if (!st?.isFile()) throw Object.assign(new Error('File không còn'), { status: 409 });
    const cur = await fsp.readFile(abs);
    // Đoạn nào còn khớp thì làm; đoạn đã hoàn tác hoặc đã bị sửa sau thì báo lại.
    const ok = [], conflicts = [];
    for (const i of sel) {
      if (await applyOn(cur, p, sp.header + sp.hunks[i], { check: true })) ok.push(i);
      else conflicts.push({ hunk: i, reason: (await applyOn(cur, p, sp.header + sp.hunks[i], { reverse: false, check: true })) ? 'đã hoàn tác rồi' : 'đoạn đã đổi sau lần chạy' });
    }
    const next = ok.length ? await applyOn(cur, p, sp.header + ok.map((i) => sp.hunks[i]).join('')) : null;
    if (!next) return { done: [], conflicts: ok.length ? sel.map((i) => ({ hunk: i, reason: 'các đoạn chồng lên nhau, hãy hoàn tác từng đoạn' })) : conflicts };
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(trash, stamp, p);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.copyFile(abs, dest);
    await io.writeFile(abs, next);
    return { done: ok, conflicts };
  }

  return { gitDir, init, snap, uncovered, rehearsalPlan, changes, patch, show, revert, okPath, hunks, revertHunks };
}
