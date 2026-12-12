// Share service: cổng DUY NHẤT được mở ra internet (qua Tailscale Funnel).
// Chỉ đọc artifact trong Wishbench/shares/ theo link có token, hạn dùng, mật khẩu, thu hồi.
// Không có trang quản trị ở đây: tạo và thu hồi link làm trong Wishbench (chỉ qua Tailscale).
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { shareStore } from './links.js';
import { mdToHtml, mdBlocks } from './render.js';
import { commentStore, blockHash, COMMENT_MAX } from './comments.js';
import { versionStore } from './versions.js';
import { diffHtml } from './diff.js';
import { visitorI18n } from './visitor-i18n.js';

const ROOT = path.resolve(process.env.HUB_ROOT || path.join(import.meta.dirname, '../..'));
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 8788);
const store = shareStore(ROOT);
const versions = versionStore(store.SHARES);
const comments = commentStore(store.SHARES);
const commentHits = new Map(); // ip -> [thời điểm], token -> [thời điểm]
const saves = new Map(); // token -> [thời điểm lưu] để giới hạn số lần lưu

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/plain; charset=utf-8', '.pdf': 'application/pdf',
};

// CSP cho nội dung artifact: chạy được JS nội tuyến và thư viện từ CDN phổ biến,
// nhưng không gọi mạng ra ngoài (connect-src 'none') và luôn bị sandbox (origin riêng, không cookie).
const CDN = 'https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com https://esm.sh';
const ARTIFACT_CSP = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${CDN}`, `style-src 'self' 'unsafe-inline' ${CDN} https://fonts.googleapis.com`,
  "img-src 'self' data: blob: https:", `font-src 'self' data: ${CDN} https://fonts.gstatic.com`, "connect-src 'none'",
  "frame-ancestors 'self'", "base-uri 'none'", "form-action 'none'", 'sandbox allow-scripts allow-popups allow-modals allow-downloads',
].join('; ');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const attempts = new Map(); // ip|token -> {n, until}

// IP thật: chỉ tin X-Forwarded-For khi request đến từ proxy trên chính máy này (Tailscale Funnel),
// và lấy giá trị CUỐI (do proxy thêm vào). Giá trị đầu do client tự gửi, giả được.
function clientIp(req) {
  const remote = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const fromProxy = remote === '127.0.0.1' || remote === '::1';
  const xff = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  return (fromProxy && xff.length ? xff.at(-1) : remote).slice(0, 64);
}

// ---- Chống spam / DoS đơn giản (trong bộ nhớ) ----
// Mỗi IP: tối đa 600 request/phút (artifact dạng thư mục có thể tải nhiều file). Mỗi link: tối đa 40 lần sai mật khẩu/giờ (mọi IP cộng lại).
const hits = new Map(); // ip -> {n, t}
function tooMany(ip) {
  const now = Date.now(), h = hits.get(ip);
  if (!h || now - h.t > 60000) { hits.set(ip, { n: 1, t: now }); return false; }
  return ++h.n > 600;
}
const tokenFails = new Map(); // token -> [thời điểm sai]
let scryptBusy = 0;
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of hits) if (now - v.t > 60000) hits.delete(k);
  for (const [k, v] of attempts) if (v.until < now && !v.n) attempts.delete(k);
  for (const [k, v] of tokenFails) { const r = v.filter((t) => t > now - 3600000); if (r.length) tokenFails.set(k, r); else tokenFails.delete(k); }
  for (const [k, v] of saves) { const r = v.filter((t) => t > now - 3600000); if (r.length) saves.set(k, r); else saves.delete(k); }
  for (const [k, v] of commentHits) { const r = v.filter((t) => t > now - 86400000); if (r.length) commentHits.set(k, r); else commentHits.delete(k); }
  if (attempts.size > 50000) attempts.clear();
}, 60000).unref();
const html = (res, status, title, body, lang) => send(res, status, page(title, body, lang), { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PAGE_CSP });
async function readBody(req, max) {
  let body = '';
  for await (const c of req) { body += c; if (body.length > max) return null; }
  return body;
}
const sameOrigin = (req) => { const o = req.headers.origin; try { return !o || o === 'null' || new URL(o).host === req.headers.host; } catch { return false; } };

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'X-Robots-Tag': 'noindex, nofollow, noarchive, noai, noimageai',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

const PAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; frame-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
function page(title, body, lang = 'vi') {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)}</title>
<style>
:root{color-scheme:light dark;--bg:#f7f6f3;--fg:#1f1e1c;--mut:#6b6a66;--bd:rgba(0,0,0,.1)}
@media(prefers-color-scheme:dark){:root{--bg:#1a1a19;--fg:#ecebe6;--mut:#a3a29b;--bd:rgba(255,255,255,.1)}}
html,body{margin:0;height:100%;background:var(--bg);color:var(--fg);font:15px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans","Helvetica Neue",Arial,"PingFang SC","Hiragino Sans","Microsoft YaHei","Noto Sans CJK SC","Noto Sans CJK JP","Malgun Gothic","Segoe UI Emoji","Apple Color Emoji",sans-serif}
.bar{display:flex;gap:10px;align-items:center;padding:8px 14px;border-bottom:1px solid var(--bd);font-size:14px}
.bar b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mut{color:var(--mut);font-size:13px}
iframe{display:block;width:100%;height:calc(100% - 42px);border:0;background:#fff}
.box{max-width:380px;margin:12vh auto;padding:24px;border:1px solid var(--bd);border-radius:12px}
input,button{font:inherit;padding:8px 10px;border-radius:8px;border:1px solid var(--bd)}input{width:100%;box-sizing:border-box;margin:10px 0}
button,.btn{background:var(--fg);color:var(--bg);cursor:pointer;text-decoration:none;font-size:13px;padding:5px 12px;border-radius:8px}.err{color:#c0392b;font-size:13px}.ok{color:#1d9e75;font-size:14px;margin:0 0 8px}
.ed{max-width:1100px;margin:0 auto;padding:12px 14px;display:grid;gap:10px}.ed textarea{width:100%;box-sizing:border-box;height:calc(100vh - 210px);min-height:300px;font:13.5px/1.6 ui-monospace,"Cascadia Mono",Menlo,Consolas,"Noto Sans Mono","Noto Sans Mono CJK SC","Microsoft YaHei",monospace;padding:12px;border-radius:8px;border:1px solid var(--bd);background:transparent;color:var(--fg);resize:vertical}
.diff{border:1px solid var(--bd);border-radius:8px;overflow:auto;max-height:60vh;font:12.5px/1.55 ui-monospace,Menlo,Consolas,"Noto Sans Mono CJK SC",monospace}.dl{white-space:pre-wrap;overflow-wrap:anywhere;padding:0 10px}.dl span{display:inline-block;width:14px;color:var(--mut)}.dl.ad{background:rgba(29,158,117,.16)}.dl.de{background:rgba(192,57,43,.16)}.dl.sk{color:var(--mut);font-family:inherit;padding:3px 10px;background:rgba(127,127,127,.08)}details textarea{height:50vh!important}.edrow{display:flex;gap:8px;flex-wrap:wrap}.edrow input{flex:1;min-width:160px;width:auto;margin:0}.hist{font-size:13px;color:var(--mut)}a{color:inherit}
</style></head><body>${body}</body></html>`;
}

function gone(res, state) {
  const msg = { revoked: 'Link này đã bị thu hồi.', expired: 'Link này đã hết hạn.', 'used-up': 'Link này đã hết lượt xem.', missing: 'Không tìm thấy nội dung.' }[state];
  send(res, state === 'missing' ? 404 : 410, page('Không truy cập được', `<div class="box"><b>Không truy cập được</b><p class="mut">${msg} Hãy liên hệ người đã gửi link.</p></div>`), { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PAGE_CSP });
}

function cookieName(token) { return `sv_${token.slice(0, 10)}`; }
function readCookie(req, name) {
  const m = String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const parts = url.pathname.split('/').filter(Boolean);
  const ip = clientIp(req);
  const ua = String(req.headers['user-agent'] || '');

  if (tooMany(ip)) return send(res, 429, 'Quá nhiều request, thử lại sau một phút.', { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '60' });
  if (url.pathname === '/robots.txt') return send(res, 200, 'User-agent: *\nDisallow: /\n', { 'Content-Type': 'text/plain' });
  if (parts[0] !== 's' || !parts[1] || !/^[A-Za-z0-9_-]{20,40}$/.test(parts[1])) return send(res, 404, 'Not found', { 'Content-Type': 'text/plain' });

  const token = parts[1];
  const links = await store.load();
  const link = links.find((l) => l.token === token);
  const state = store.linkState(link);

  // Nội dung trong iframe: /s/<token>/r/<key>/<đường dẫn>
  if (parts[2] === 'r') {
    if (state !== 'active' && !(state === 'used-up' && store.checkRawKey(token, parts[3]))) return gone(res, state);
    if (!store.checkRawKey(token, parts[3])) return send(res, 403, 'Phiên xem đã hết, hãy mở lại link.', { 'Content-Type': 'text/plain; charset=utf-8' });
    let file = await store.servable(link.artifact);
    const st = file && await fsp.stat(file).catch(() => null);
    if (!st) return gone(res, 'missing');
    if (st.isDirectory()) {
      let rel;
      try { rel = parts.slice(4).map(decodeURIComponent).join('/') || 'index.html'; } catch { return send(res, 400, 'Bad path'); }
      file = await store.servable(link.artifact, rel);
    } else if (parts.length > 4) {
      return send(res, 404, 'Not found');
    }
    if (!file || !(await fsp.stat(file).catch(() => null))?.isFile()) return send(res, 404, 'Not found');
    const ext = path.extname(file).toLowerCase();
    const headers = { 'Content-Security-Policy': ARTIFACT_CSP };
    if (ext === '.md') return send(res, 200, mdToHtml(await fsp.readFile(file, 'utf8'), link.title), { ...headers, 'Content-Type': 'text/html; charset=utf-8' });
    // PDF: trình xem PDF của trình duyệt không chạy trong sandbox, nên PDF đi riêng (không script của mình, chỉ cho nhúng cùng origin).
    if (ext === '.pdf') {
      const buf = await fsp.readFile(file);
      if (buf.subarray(0, 5).toString() !== '%PDF-') return send(res, 403, 'File không phải PDF');
      return send(res, 200, buf, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${path.basename(file).replace(/[^\w.-]/g, '_')}"`, 'X-Frame-Options': 'SAMEORIGIN' });
    }
    if (!TYPES[ext]) return send(res, 403, 'Loại file không được phép');
    return send(res, 200, await fsp.readFile(file), { ...headers, 'Content-Type': TYPES[ext] });
  }

  if (state !== 'active') {
    // Token không tồn tại thì không ghi nhật ký (tránh bị spam làm đầy ổ).
    if (link) await store.logAccess({ token, result: state, ip, ua, title: link.title });
    return gone(res, state);
  }

  // Nhập mật khẩu
  if (parts[2] === 'auth' && req.method === 'POST') {
    const k = `${ip}|${token}`;
    const a = attempts.get(k) || { n: 0, until: 0 };
    const fails = (tokenFails.get(token) || []).filter((t) => t > Date.now() - 3600000);
    if (a.until > Date.now() || fails.length >= 40) return html(res, 429, 'Thử lại sau', '<div class="box"><b>Sai quá nhiều lần</b><p class="mut">Thử lại sau ít phút.</p></div>');
    if (scryptBusy >= 8) return send(res, 429, 'Máy chủ đang bận, thử lại sau.', { 'Content-Type': 'text/plain; charset=utf-8', 'Retry-After': '5' });
    const body = await readBody(req, 2000);
    if (body === null) return send(res, 413, 'Quá lớn');
    const pw = new URLSearchParams(body).get('pw') || '';
    let ok = false;
    scryptBusy++;
    try { ok = !!link.password && await store.checkPassword(link.password, pw); } finally { scryptBusy--; }
    if (ok) {
      attempts.delete(k);
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.setHeader('Set-Cookie', `${cookieName(token)}=${encodeURIComponent(store.authCookie(token))}; Path=/s/${token}; HttpOnly; SameSite=Lax; Max-Age=43200${secure}`);
      await store.logAccess({ token, result: 'password-ok', ip, ua, title: link.title });
      return send(res, 303, '', { Location: `/s/${token}` });
    }
    a.n += 1;
    if (a.n >= 8) { a.until = Date.now() + 15 * 60000; a.n = 0; }
    attempts.set(k, a);
    fails.push(Date.now()); tokenFails.set(token, fails);
    await store.logAccess({ token, result: 'password-wrong', ip, ua, title: link.title });
    return send(res, 303, '', { Location: `/s/${token}?wrong=1` });
  }

  // Sửa artifact (chỉ link có editable và đã nhập mật khẩu). Trang không có script: form HTML thuần.
  const editPage = ['edit', 'save', 'restore'].includes(parts[2]) && parts.length === 3 || (parts[2] === 'v' && /^\d{1,5}$/.test(parts[3] || '') && parts.length === 4);
  if (editPage) {
    if (!link.editable || !link.password || !store.checkAuthCookie(token, readCookie(req, cookieName(token)))) return send(res, 303, '', { Location: `/s/${token}` });
    const file = await store.servable(link.artifact);
    if (!file) return gone(res, 'missing');
    // Xem một phiên bản cũ: nội dung và thay đổi so với bản hiện tại, có nút khôi phục.
    if (parts[2] === 'v') {
      const v = Number(parts[3]);
      const old = await versions.read(link.artifact, v).catch(() => null);
      const now = await fsp.readFile(file, 'utf8').catch(() => null);
      if (old === null || now === null) return html(res, 404, 'Không có bản này', '<div class="box"><b>Không có phiên bản này</b></div>');
      const h = (await versions.list(link.artifact)).find((x) => x.v === v);
      return html(res, 200, `Bản ${v}: ${link.title}`, `<div class="bar"><b>${esc(link.title)} · bản ${v}</b><span class="mut">${esc(new Date(h.at).toLocaleString('vi-VN'))} · ${esc(h.by)}${h.note ? ` · ${esc(h.note)}` : ''}</span><a class="mut" href="/s/${token}/edit" style="margin-left:auto">← Quay lại sửa</a></div>
        <div class="ed">
          <form class="edrow" method="post" action="/s/${token}/restore"><input type="hidden" name="v" value="${v}"><input name="by" placeholder="Tên của bạn" maxlength="60" required><button>Khôi phục bản ${v}</button></form>
          <p class="mut">Khôi phục tạo một phiên bản mới có nội dung của bản ${v}; không bản nào bị mất.</p>
          <h3 style="margin:6px 0 0;font-size:15px">Thay đổi từ bản ${v} đến bản hiện tại</h3>${diffHtml(old, now)}
          <details><summary class="mut">Toàn bộ nội dung bản ${v}</summary><textarea readonly spellcheck="false">${esc(old)}</textarea></details>
        </div>`);
    }
    if ((parts[2] === 'save' || parts[2] === 'restore') && req.method === 'POST') {
      // Chống gửi chéo trang: chỉ nhận form từ chính trang này.
      if (!sameOrigin(req)) return send(res, 403, 'Sai nguồn gửi', { 'Content-Type': 'text/plain; charset=utf-8' });
      const recent = (saves.get(token) || []).filter((t) => t > Date.now() - 3600000);
      if (recent.length >= 60) return send(res, 429, 'Lưu quá nhiều lần trong một giờ', { 'Content-Type': 'text/plain; charset=utf-8' });
      const body = await readBody(req, 6 * 1024 * 1024);
      if (body === null) return send(res, 413, 'Quá lớn');
      const f = new URLSearchParams(body);
      try {
        let text = f.get('text') || '', note = f.get('note') || '';
        if (parts[2] === 'restore') {
          const v = Number(f.get('v'));
          text = await versions.read(link.artifact, v);
          note = `Khôi phục từ bản ${v}`;
        }
        const r = await versions.save(link.artifact, text, { by: f.get('by') || '', note });
        recent.push(Date.now()); saves.set(token, recent);
        await store.logAccess({ token, result: r.unchanged ? 'edit-nochange' : `edit-v${r.v}`, ip, ua, title: link.title });
        return send(res, 303, '', { Location: `/s/${token}/edit?saved=${r.v}${r.unchanged ? '&same=1' : ''}` });
      } catch (e) { return send(res, e.status || 500, e.message, { 'Content-Type': 'text/plain; charset=utf-8' }); }
    }
    const text = await fsp.readFile(file, 'utf8').catch(() => null);
    if (text === null) return gone(res, 'missing');
    const hist = await versions.list(link.artifact);
    const saved = url.searchParams.get('saved');
    const msg = saved ? `<p class="ok">${url.searchParams.get('same') ? 'Không có gì thay đổi.' : `Đã lưu thành bản ${esc(saved)}.`}</p>` : '';
    return send(res, 200, page(`Sửa: ${link.title}`, `<div class="bar"><b>${esc(link.title)}</b><span class="mut">Đang sửa · ${hist.length ? `${hist.length} phiên bản` : 'chưa có phiên bản'}</span><a class="mut" href="/s/${token}" style="margin-left:auto">← Xem</a></div>
      <form class="ed" method="post" action="/s/${token}/save">${msg}
        <textarea name="text" spellcheck="false" required>${esc(text)}</textarea>
        <div class="edrow"><input name="by" placeholder="Tên của bạn" maxlength="60" required><input name="note" placeholder="Ghi chú cho lần sửa (không bắt buộc)" maxlength="300"><button>Lưu bản mới</button></div>
        <p class="mut">Mỗi lần lưu tạo một phiên bản mới. Người chia sẻ xem được thay đổi và khôi phục bản cũ.</p>
        ${hist.length ? `<details open><summary class="mut">Lịch sử (bấm một bản để xem thay đổi và khôi phục)</summary><ul class="hist">${hist.slice().reverse().slice(0, 50).map((h, i) => `<li><a href="/s/${token}/v/${h.v}">Bản ${h.v}</a>${i === 0 ? ' (hiện tại)' : ''} · ${esc(new Date(h.at).toLocaleString('vi-VN'))} · ${esc(h.by)}${h.note ? ` · ${esc(h.note)}` : ''}</li>`).join('')}</ul></details>` : ''}
      </form>`), { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PAGE_CSP });
  }

  // Góp ý cạnh từng đoạn (chỉ link bật góp ý, có mật khẩu, file .md). Trang không có script: form HTML thuần.
  if (parts[2] === 'c' && parts.length === 3) {
    if (!link.comments || !link.password || !store.checkAuthCookie(token, readCookie(req, cookieName(token)))) return send(res, 303, '', { Location: `/s/${token}` });
    const file = await store.servable(link.artifact);
    if (!file) return gone(res, 'missing');
    const src = await fsp.readFile(file, 'utf8').catch(() => null);
    if (src === null) return gone(res, 'missing');
    const blocks = mdBlocks(src);
    if (req.method === 'POST') {
      if (!sameOrigin(req)) return send(res, 403, 'Sai nguồn gửi', { 'Content-Type': 'text/plain; charset=utf-8' });
      // Mỗi IP: 10 góp ý / 10 phút; mỗi link: 100 góp ý / ngày.
      const now = Date.now();
      const byIp = (commentHits.get(`ip:${ip}`) || []).filter((t) => t > now - 600000);
      const byTok = (commentHits.get(`t:${token}`) || []).filter((t) => t > now - 86400000);
      if (byIp.length >= 10 || byTok.length >= 100) return html(res, 429, 'Thử lại sau', `<div class="box"><b>Gửi quá nhiều góp ý</b><p class="mut">Thử lại sau ít phút.</p><a href="/s/${token}/c">← Quay lại</a></div>`);
      const body = await readBody(req, 16 * 1024);
      if (body === null) return send(res, 413, 'Quá lớn');
      const f = new URLSearchParams(body);
      const b = Number(f.get('block'));
      try {
        if (!Number.isInteger(b) || b < 0 || b >= blocks.length) throw Object.assign(new Error('Đoạn không còn trong file'), { status: 400 });
        await comments.add(link.artifact, { block: b, hash: blockHash(blocks[b]), by: f.get('by'), text: f.get('text'), link: token });
      } catch (e) { return html(res, e.status || 400, 'Không gửi được', `<div class="box"><b>Không gửi được góp ý</b><p class="err">${esc(e.message)}</p><a href="/s/${token}/c#b${Number.isInteger(b) ? b : 0}">← Quay lại</a></div>`); }
      byIp.push(now); byTok.push(now); commentHits.set(`ip:${ip}`, byIp); commentHits.set(`t:${token}`, byTok);
      await store.logAccess({ token, result: 'comment', ip, ua, title: link.title });
      const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
      res.setHeader('Set-Cookie', `cn_${token.slice(0, 10)}=${encodeURIComponent(String(f.get('by') || '').trim().slice(0, 60))}; Path=/s/${token}; HttpOnly; SameSite=Lax; Max-Age=2592000${secure}`);
      return send(res, 303, '', { Location: `/s/${token}/c?sent=1#b${b}` });
    }
    const all = await comments.list(link.artifact);
    const name = readCookie(req, `cn_${token.slice(0, 10)}`).slice(0, 60);
    const by = new Map();
    const stale = [];
    for (const c of all) {
      if (c.block < blocks.length && (!c.hash || c.hash === blockHash(blocks[c.block]))) by.set(c.block, [...(by.get(c.block) || []), c]);
      else stale.push(c);
    }
    const one = (c) => `<div class="cmt${c.resolved ? ' done' : ''}"><b>${esc(c.by)}</b> <span class="mut">${esc(new Date(c.at).toLocaleString('vi-VN'))}${c.resolved ? ' · đã xử lý' : ''}</span><div class="ctext">${esc(c.text)}</div></div>`;
    const sent = url.searchParams.get('sent') ? '<p class="ok">Đã gửi góp ý. Cảm ơn bạn!</p>' : '';
    const rows = blocks.map((h, i) => {
      const cs = by.get(i) || [];
      return `<section class="cb${cs.length ? ' has' : ''}" id="b${i}"><div class="doc">${h}</div><aside class="cside">${cs.map(one).join('')}
        <details${cs.length ? '' : ' class="add"'}><summary>${cs.length ? 'Trả lời / góp thêm' : '+ Góp ý'}</summary><form method="post" action="/s/${token}/c"><input type="hidden" name="block" value="${i}">
          <textarea name="text" rows="3" maxlength="${COMMENT_MAX}" required placeholder="Góp ý cho đoạn này"></textarea>
          <div class="edrow"><input name="by" maxlength="60" required placeholder="Tên của bạn" value="${esc(name)}"><button>Gửi</button></div></form></details></aside></section>`;
    }).join('');
    const css = `<style>.cm{max-width:1180px;margin:0 auto;padding:10px 14px 60px}.cb{display:grid;grid-template-columns:minmax(0,1fr) 320px;gap:18px;padding:2px 0;border-radius:8px}.cb:target{background:rgba(127,127,127,.08)}
.doc{font-size:16px;line-height:1.75;overflow-wrap:anywhere}.doc img{max-width:100%}.doc pre{background:rgba(127,127,127,.12);padding:10px 12px;overflow-x:auto;border-radius:8px}.doc code{font:13.5px ui-monospace,Menlo,Consolas,monospace}.doc blockquote{margin:1em 0;padding:4px 14px;border-left:3px solid var(--bd);color:var(--mut)}.doc table{border-collapse:collapse;font-size:14px}.doc th,.doc td{border:1px solid var(--bd);padding:5px 9px}.doc .tw{overflow-x:auto}
.cside{font-size:13.5px;padding-top:12px}.cmt{border:1px solid var(--bd);border-radius:8px;padding:6px 9px;margin-bottom:6px;background:var(--bg)}.cmt.done{opacity:.6}.ctext{white-space:pre-wrap;overflow-wrap:anywhere;margin-top:2px}
details.add summary{opacity:0}.cb:hover details.add summary,details.add[open] summary,details.add summary:focus{opacity:1}summary{cursor:pointer;color:var(--mut);font-size:13px}
.cside textarea{width:100%;box-sizing:border-box;margin:6px 0;font:inherit;padding:6px 8px;border-radius:8px;border:1px solid var(--bd);background:transparent;color:var(--fg)}.cside .edrow input{min-width:0}
@media(max-width:820px){.cb{grid-template-columns:1fr;gap:4px}.cside{padding-top:0;margin-bottom:10px}details.add summary{opacity:1}}</style>`;
    const total = all.length;
    return send(res, 200, page(`Góp ý: ${link.title}`, `${css}<div class="bar"><b>${esc(link.title)}</b><span class="mut">Góp ý${total ? ` · ${total}` : ''}</span><a class="mut" href="/s/${token}" style="margin-left:auto">← Xem</a></div>
      <div class="cm">${sent}<p class="mut">Bấm “+ Góp ý” cạnh một đoạn để nhận xét. Người chia sẻ thấy mọi góp ý kèm tên bạn.</p>${rows}
      ${stale.length ? `<h3 style="font-size:15px;margin-top:28px">Góp ý cho đoạn đã được sửa (${stale.length})</h3>${stale.map((c) => `<div style="max-width:780px">${one(c)}</div>`).join('')}` : ''}</div>`),
      { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" });
  }

  if (parts.length > 2) return send(res, 404, 'Not found');

  const { lang, __ } = visitorI18n(req.headers['accept-language']);
  res.setHeader('Content-Language', lang);
  res.setHeader('Vary', 'Accept-Language');
  if (link.password && !store.checkAuthCookie(token, readCookie(req, cookieName(token)))) {
    const wrong = url.searchParams.get('wrong') ? `<p class="err">${esc(__("Mật khẩu không đúng."))}</p>` : '';
    return html(res, 200, __("Cần mật khẩu"), `<form class="box" method="post" action="/s/${token}/auth"><b>${esc(link.title)}</b><p class="mut">${esc(__("Nội dung này được chia sẻ riêng. Nhập mật khẩu người gửi đã cho bạn."))}</p>${wrong}<input type="password" name="pw" aria-label="${esc(__("Mật khẩu"))}" autofocus autocomplete="current-password" required><button>${esc(__("Mở bản chia sẻ"))}</button></form>`, lang);
  }

  await store.countView(token);
  await store.logAccess({ token, result: 'view', ip, ua, title: link.title });
  const exp = link.expires ? __("Hết hạn {0}", [new Date(link.expires).toLocaleDateString(lang)]) : '';
  const src = `/s/${token}/r/${store.rawKey(token)}/`;
  const isPdf = /\.pdf$/i.test(link.artifact);
  const frame = isPdf
    ? `<iframe src="${src}" referrerpolicy="no-referrer" title="${esc(link.title)}"></iframe>`
    : `<iframe src="${src}" sandbox="allow-scripts allow-popups allow-modals allow-downloads" referrerpolicy="no-referrer" title="${esc(link.title)}"></iframe>`;
  // Điện thoại thường chỉ hiện trang đầu PDF trong iframe, nên có nút mở toàn màn hình.
  const open = isPdf ? `<a class="mut" href="${src}" target="_blank" rel="noopener noreferrer" style="margin-left:auto">${esc(__("Mở toàn màn hình"))}</a>`
    : (link.comments || link.editable) ? `<span style="margin-left:auto;display:flex;gap:6px">${link.comments ? `<a class="btn" href="/s/${token}/c">${esc(__("Góp ý"))}</a>` : ''}${link.editable ? `<a class="btn" href="/s/${token}/edit">${esc(__("Sửa"))}</a>` : ''}</span>` : '';
  return html(res, 200, link.title, `<div class="bar"><b>${esc(link.title)}</b><span class="mut">${esc(__("Chia sẻ riêng"))}${exp ? ' · ' + esc(exp) : ''}</span>${open}</div>${frame}`, lang);
}

const server = http.createServer({ maxHeaderSize: 16 * 1024 }, (req, res) => {
  handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) send(res, 500, 'Lỗi máy chủ'); else res.end(); });
});
// Chống slowloris: header phải tới trong 10 giây, cả request trong 60 giây; giới hạn số kết nối.
server.headersTimeout = 10000;
server.requestTimeout = 60000;
server.keepAliveTimeout = 5000;
server.maxConnections = 300;
server.listen(PORT, HOST, () => console.log(`Share service: http://${HOST}:${PORT} (shares: ${store.SHARES})`));
