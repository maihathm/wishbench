// Bản chụp trước/sau mỗi lần agent chạy, bằng một kho git ẩn nằm NGOÀI Wishbench (mặc định ~/.config/mynas-hub/shadow.git).
// Chỉ theo dõi các vùng văn bản agent hay sửa; private/, .share/, chats/, research/, ảnh, PDF không bao giờ vào kho.
// Dùng để xem diff của từng lần chạy và hoàn tác từng file (bản hiện tại chuyển vào .trash/, không xóa).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const TRACKED = ['papers', 'notes', 'inbox', 'blog', 'cv', 'views', 'shares', 'memory', 'plugins', 'apps', 'CLAUDE.md', 'README.md'];
const BIN_EXT = 'pdf png jpg jpeg gif webp heic svgz ico mp3 mp4 mov webm zip gz tgz tar 7z rar pt pth ckpt safetensors bin npy npz h5 parquet onnx sqlite db'.split(' ');
const SHA_RE = /^[0-9a-f]{40}$/;
const MAX_PATCH = 300 * 1024;

export function snapshots({ root, gitDir = process.env.SHADOW_GIT || path.join(os.homedir(), '.config/mynas-hub/shadow.git') }) {
  const base = ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', '-c', 'core.quotepath=false', '-c', 'core.autocrlf=false',
    '-c', 'user.name=Wishbench Hub', '-c', 'user.email=hub@localhost', '-c', 'gc.auto=0', `--git-dir=${gitDir}`, `--work-tree=${root}`];
  const env = { PATH: process.env.PATH, HOME: os.homedir(), LANG: 'C.UTF-8', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' };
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
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }

  // Các lần chụp chạy nối tiếp nhau để hai job song song không giẫm lên index.
  let chain = Promise.resolve();
  const serial = (fn) => { const r = chain.then(fn, fn); chain = r.catch(() => {}); return r; };

  function snap(label) {
    return serial(async () => {
      await init();
      await git(['add', '-A']);
      await git(['commit', '-q', '--allow-empty', '--no-verify', '-m', String(label).slice(0, 200)]);
      return (await git(['rev-parse', 'HEAD'])).trim();
    });
  }

  const okPath = (p) => typeof p === 'string' && p && !p.startsWith('/') && !p.split('/').some((s) => s === '..' || s === '') && TRACKED.includes(p.split('/')[0]);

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
    try { return await git(['show', `${sha}:${p}`], { buffer: true }); } catch { return null; }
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
        await fsp.rename(abs, dest);
      }
      if (atA) {
        await fsp.mkdir(path.dirname(abs), { recursive: true });
        await fsp.writeFile(abs, atA);
      }
      done.push(p);
    }
    return { done, conflicts };
  }

  return { gitDir, init, snap, changes, patch, show, revert, okPath };
}
