// Khác biệt Linux/macOS/Windows ở một chỗ.
// - which(): tìm lệnh trong PATH (Windows: theo PATHEXT, .exe/.cmd/...), không gọi shell.
// - spawnable(): Node không chạy thẳng được .cmd/.bat nếu không bật shell (CVE-2024-27980), mà bật shell thì
//   prompt của người dùng thành lệnh cmd.exe. Với shim npm (claude.cmd, codex.cmd) ta đọc shim để chạy
//   `node <script.js>` trực tiếp; .exe chạy thẳng. Shim lạ thì báo lỗi thay vì đoán.
// - badSegment(): một phần của đường dẫn tương đối không được chứa \ hay : trên Windows (path.resolve coi \ là
//   phân cách, nên "papers/a\..\..\private" lọt qua kiểm tra tách theo "/"; ":" mở luồng dữ liệu phụ NTFS / ổ đĩa).
import fs from 'node:fs';
import path from 'node:path';

export const isWin = process.platform === 'win32';

const exts = () => (isWin ? ['', ...(process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean).map((e) => e.toLowerCase())] : ['']);
const cache = new Map();
export function which(cmd, { fresh = false } = {}) {
  if (!cmd || /[\0\n]/.test(cmd)) return null;
  if (!fresh && cache.has(cmd)) return cache.get(cmd);
  let hit = null;
  const cands = path.isAbsolute(cmd) || cmd.includes('/') || (isWin && cmd.includes('\\')) ? [path.resolve(cmd)] : (process.env.PATH || '').split(path.delimiter).filter(Boolean).map((d) => path.join(d, cmd));
  outer: for (const base of cands) {
    for (const e of exts()) {
      const f = base + e;
      try {
        const st = fs.statSync(f);
        if (!st.isFile()) continue;
        if (!isWin) fs.accessSync(f, fs.constants.X_OK);
        else if (!/\.(exe|com|cmd|bat)$/i.test(f)) continue; // Windows: file không đuôi (script sh của npm) không chạy được
        hit = f; break outer;
      } catch {}
    }
  }
  if (hit) cache.set(cmd, hit); // không nhớ lần tìm hụt: cài CLI xong là Hub thấy ngay
  return hit;
}
export const hasCmd = (cmd) => !!which(cmd);

/** [file, args] chạy được bằng spawn/execFile không cần shell. Ném lỗi nếu không chạy an toàn được. */
export function spawnable(cmd, args = []) {
  if (!isWin) return [cmd, args];
  const f = which(cmd) || cmd;
  if (!/\.(cmd|bat)$/i.test(f)) return [f, args];
  let text = '';
  try { text = fs.readFileSync(f, 'utf8'); } catch {}
  return windowsShim(f, args, text);
}

export function windowsShim(f, args, text) {
  // Shim của npm (cmd-shim): ... "%_prog%"  "%dp0%\node_modules\<gói>\<file>.js" %*
  // Older npm shims end the node fallback with the closing line of an IF/ELSE block.
  const line = text.trimEnd().replace(/\r?\n\)$/, '').split(/\r?\n/).at(-1).trim()
    .replace(/^endLocal & goto #_undefined_# 2>NUL \|\| title %COMSPEC% &\s+/i, '');
  const target = /^@?(?:(node(?:\.exe)?|"%_prog%")\s+)?"(?:%dp0%\\|%~dp0\\?)([^"%\r\n]+)"\s+%\*$/i.exec(line);
  if (target) {
    const entry = path.win32.join(path.win32.dirname(f), target[2]);
    if (!target[1] && /\.exe$/i.test(entry)) return [entry, args];
    const usesNode = /^node(?:\.exe)?$/i.test(target[1]) || /^\s*SET "_prog=node(?:\.exe)?"\s*$/im.test(text);
    if (target[1] && usesNode) return [process.execPath, [entry, ...args]];
  }
  throw new Error(`${path.win32.basename(f)}: cannot run a .cmd/.bat file safely without a shell; install the .exe build or an npm package`);
}

/** true nếu một phần đường dẫn tương đối không an toàn trên hệ điều hành này (ngoài các luật chung của từng nơi). */
export const badSegment = (s, windows = isWin) => s.includes('\0') || (windows &&
  (/[\\:<>"|?*\x01-\x1f]|[. ]$/.test(s) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(s)));

/** Biến môi trường tối thiểu để Node chạy được trên Windows (crypto, DNS cần SystemRoot). */
export const baseEnv = () => (isWin ? { SystemRoot: process.env.SystemRoot || 'C:\\Windows', TEMP: process.env.TEMP || '', TMP: process.env.TMP || '' } : {});
