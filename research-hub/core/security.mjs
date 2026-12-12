// Nhật ký bảo mật (đăng nhập, duyệt plugin, tạo link…) và bài kiểm tra cấu hình cho trang Cài đặt.
// Nhật ký nằm cạnh users.json, NGOÀI workspace: agent ghi được activity.log nhưng không ghi được file này.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { usersFile } from './auth.mjs';
import { fileMode, CONFIG_DIR } from './secure-json.mjs';

const MAX = 1024 * 1024;
export function auditStore(file = path.join(path.dirname(usersFile()), 'security.jsonl')) {
  let queue = Promise.resolve();
  function serialized(fn) {
    const result = queue.then(fn);
    queue = result.catch(() => {});
    return result;
  }
  const readLog = async name => {
    try { return (await fsp.readFile(name, 'utf8')).trimEnd().split('\n').reverse(); }
    catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  };
  return {
    file,
    add(event, { who = '', ip = '', detail = '' } = {}) {
      return serialized(async () => {
        await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        const st = await fsp.stat(file).catch(() => null);
        if (st?.size > MAX) await fsp.rename(file, `${file}.1`);
        const cut = (s) => String(s ?? '').slice(0, 120);
        await fsp.appendFile(file, JSON.stringify({ ts: new Date().toISOString(), event, who: cut(who), ip: cut(ip), detail: cut(detail) }) + '\n', { mode: 0o600 });
      });
    },
    list(limit = 100) {
      if (limit <= 0) return Promise.resolve([]);
      return serialized(async () => {
        const records = [];
        for (const name of [file, file + '.1']) {
          for (const line of await readLog(name)) {
            if (!line) continue;
            try { records.push(JSON.parse(line)); } catch { continue; }
            if (records.length >= limit) return records;
          }
        }
        return records;
      });
    },
  };
}

// Việc nhạy cảm cần ghi lại khi thành công. Nhóm bắt đầu tiên của mẫu là đối tượng (tên plugin, người dùng…).
const AUDITED = [
  [/^POST \/api\/plugins\/([^/]+)\/approve$/i, 'plugin-approve'],
  [/^POST \/api\/market\/install$/i, 'plugin-download', (b) => b.id],
  [/^POST \/api\/users$/i, 'user-add', (b) => b.name],
  [/^POST \/api\/users\/([^/]+)\/(?:password|remove)$/i, 'user-change'],
  [/^POST \/api\/shares\/links$/i, 'share-create', (b) => b.artifact],
  [/^POST \/api\/shares\/links\/([^/]+)\/revoke$/i, 'share-revoke', null, (x) => `${x.slice(0, 6)}…`],
  [/^(?:POST|PUT) \/api\/mode$/i, 'mode-change', (b) => b.mode],
  [/^(?:POST|PUT) \/api\/providers(?:\/([^/]+))?(?:\/remove)?$/i, 'provider-change', (b) => b.id],
  [/^POST \/api\/connections\/.*accounts/i, 'account-change'],
  [/^POST \/api\/publish\/apply$/i, 'publish'],
];
export const auditMiddleware = (audit, clientIp) => (req, res, next) => {
  const key = `${req.method} ${req.path.replace(/\/$/, '')}`;
  for (const [re, event, fromBody, show = (x) => x] of req.method === 'GET' ? [] : AUDITED) {
    const m = re.exec(key);
    if (m) res.on('finish', () => { if (res.statusCode < 400) audit.add(event, { who: req.user?.name, ip: clientIp(req), detail: m[1] ? show(decodeURIComponent(m[1])) : fromBody?.(req.body || {}) }).catch(() => {}); });
  }
  next();
};

/** [{id, level: ok|warn|bad, n?}]. Chữ hiện ở public/security.js theo id. */
export function securityChecks({ authMode, loopback, https, totp, devMode, links, plugins, files = [] }) {
  const out = [];
  const add = (id, level, n) => out.push({ id, level, ...(n === undefined ? {} : { n }) });
  if (authMode === 'none') add('auth-none', loopback ? 'warn' : 'bad');
  else add('auth', 'ok');
  if (authMode === 'password') add(totp ? 'totp-on' : 'totp-off', totp ? 'ok' : 'warn');
  add(https ? 'https' : 'http', https ? 'ok' : 'warn');
  const open = links.filter((l) => l.state === 'active' && !l.password && !l.expires).length;
  add(open ? 'links-open' : 'links', open ? 'warn' : 'ok', open);
  const risky = plugins.filter((p) => p.status === 'ok' && !p.builtin && p.permissions.includes('net')
    && p.hosts?.length !== 0 && p.permissions.some((x) => /^(read|write):/.test(x))).length;
  add(risky ? 'plugins-risky' : 'plugins', risky ? 'warn' : 'ok', risky);
  if (devMode) add('dev', 'warn');
  if (process.getuid?.() === 0) add('root', 'warn');
  if (process.platform !== 'win32') {
    const loose = [CONFIG_DIR, ...files].filter((f) => { const m = fileMode(f); return m !== null && m & 0o077; }).length;
    add(loose ? 'files-loose' : 'files', loose ? 'bad' : 'ok', loose);
  }
  return out;
}
