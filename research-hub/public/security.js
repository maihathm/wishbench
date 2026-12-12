// Cài đặt → Bảo mật: kiểm tra cấu hình, xác thực hai bước, phiên đăng nhập, nhật ký bảo mật.
// Nhận mọi thứ cần dùng từ app.js (không import ngược lại).
import { qrSvg } from './qr.js';

export function mountSecurity(box, { __, api, esc, toast, icon, ago, fmtTime, formDialog, auth, isOwner, trServer }) {
  const CHECK = {
    auth: __("Cần đăng nhập mới vào được Hub"),
    'auth-none': __("Hub không cần đăng nhập (HUB_AUTH=none): ai mở được địa chỉ này đều có toàn quyền"),
    'totp-on': __("Tài khoản của bạn có xác thực hai bước"), 'totp-off': __("Chưa bật xác thực hai bước cho tài khoản của bạn"),
    https: __("Kết nối được mã hóa hoặc chỉ ở trong máy này"), http: __("Bạn đang vào bằng HTTP: mật khẩu đi qua mạng không mã hóa. Dùng Tailscale Serve hoặc HTTPS."),
    links: __("Mọi link chia sẻ đang mở đều có mật khẩu hoặc hạn dùng"), 'links-open': __("{0} link chia sẻ không có mật khẩu và không bao giờ hết hạn"),
    plugins: __("Không có tiện ích nào vừa đọc dữ liệu của bạn vừa gọi mạng"), 'plugins-risky': __("{0} tiện ích vừa dùng dữ liệu của bạn vừa gọi mạng"),
    dev: __("Đang ở chế độ DEV: agent sửa được mã của Hub"), root: __("Hub đang chạy bằng quyền root"),
    files: __("File bí mật chỉ tài khoản chạy Hub đọc được"), 'files-loose': __("{0} file bí mật người khác trên máy đọc được (cần quyền 600)"),
  };
  const FIX = { 'links-open': '#/shares', 'plugins-risky': '#/plugins' };
  const EVENT = {
    login: __("Đăng nhập"), 'login-recovery': __("Đăng nhập bằng mã dự phòng"), 'login-failed': __("Sai tên hoặc mật khẩu"), 'login-code-failed': __("Đúng mật khẩu, sai mã hai bước"), 'login-locked': __("Bị chặn vì sai quá nhiều lần"),
    'password-change': __("Đổi mật khẩu"), 'totp-on': __("Bật xác thực hai bước"), 'totp-off': __("Tắt xác thực hai bước"), 'session-revoke': __("Đăng xuất phiên khác"),
    'user-add': __("Thêm người dùng"), 'user-change': __("Sửa hoặc bỏ người dùng"), 'plugin-approve': __("Duyệt tiện ích"), 'plugin-download': __("Tải tiện ích từ chợ"),
    'share-create': __("Tạo link chia sẻ"), 'share-revoke': __("Thu hồi link chia sẻ"), 'mode-change': __("Đổi chế độ USER/DEV"), 'provider-change': __("Sửa khóa API"), 'account-change': __("Sửa tài khoản agent"), publish: __("Xuất bản web"),
  };
  const ALERT = new Set(['login-failed', 'login-code-failed', 'login-locked', 'totp-off', 'login-recovery']);
  const LEVEL = { ok: ['ok', __("Tốt")], warn: ['warn', __("Nên sửa")], bad: ['bad', __("Nguy hiểm")] };
  const account = auth.mode === 'password' && auth.user;
  const live = () => box.isConnected;

  const device = (ua) => {
    const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
    const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
    return [br, os].filter(Boolean).join(' · ') || __("Thiết bị không rõ");
  };

  box.innerHTML = `<h3 class="sech">${__("Bảo mật")}</h3>
    ${isOwner ? `<div class="card setsec" id="secChecks"><p class="muted small">${__("Đang kiểm tra…")}</p></div>` : ''}
    ${account ? `<div class="card setsec" id="secTotp"></div><div class="card setsec" id="secSess"></div>` : ''}`;
  const $ = (s) => box.querySelector(s);

  async function loadChecks() {
    let d;
    try { d = await api('/api/security'); } catch (e) { if (live()) $('#secChecks').innerHTML = `<p class="errtext small">${esc(e.message)}</p>`; return; }
    if (!live()) return;
    const order = { bad: 0, warn: 1, ok: 2 };
    const list = d.checks.slice().sort((a, b) => order[a.level] - order[b.level]);
    const open = list.filter((c) => c.level !== 'ok').length;
    $('#secChecks').innerHTML = `<div class="row"><b class="grow">${__("Kiểm tra bảo mật")}</b><span class="pill ${open ? 'warn' : 'ok'}">${open ? __("{0} việc nên xem", [open]) : __("Không có gì đáng lo")}</span></div>
      <ul class="seclist">${list.map((c) => `<li><span class="pill ${LEVEL[c.level][0]}">${LEVEL[c.level][1]}</span><span class="grow">${__(CHECK[c.id] || c.id, [c.n])}${FIX[c.id] ? ` <a href="${FIX[c.id]}">${__("Xem")}</a>` : ''}</span></li>`).join('')}</ul>
      <details class="seclog"><summary>${__("Nhật ký bảo mật")} <span class="muted small">${d.log.length ? ago(d.log[0].ts) : ''}</span></summary>
        ${d.log.length ? `<ul>${d.log.map((x) => `<li><span class="muted small nowrap" title="${esc(x.ts)}">${esc(fmtTime(x.ts))}</span><span class="grow ${ALERT.has(x.event) ? 'errtext' : ''}">${esc(EVENT[x.event] || x.event)}${x.detail ? ` · <span class="mono small">${esc(x.detail)}</span>` : ''}</span><span class="muted small">${esc([x.who, x.ip].filter(Boolean).join(' · '))}</span></li>`).join('')}</ul>` : `<p class="muted small">${__("Chưa có gì.")}</p>`}</details>`;
  }

  function drawTotp() {
    const on = !!auth.user.totp;
    $('#secTotp').innerHTML = `<div class="row"><b class="grow">${__("Xác thực hai bước")}</b><span class="pill ${on ? 'ok' : ''}">${on ? __("Đang bật") : __("Đang tắt")}</span></div>
      <p class="small muted">${on ? __("Mỗi lần đăng nhập cần thêm mã 6 số từ app xác thực trên điện thoại.") : __("Thêm một lớp khóa: ngoài mật khẩu cần mã 6 số từ app xác thực (Google Authenticator, Aegis, 1Password…). Lộ mật khẩu vẫn chưa vào được.")}</p>
      <div class="row"><button class="small ${on ? 'errtext' : 'primary'}" data-totp="${on ? 'off' : 'on'}">${on ? __("Tắt") : __("Bật xác thực hai bước")}</button></div>
      <div id="totpSetup"></div>`;
  }
  function totpSetup({ secret, uri }) {
    const el = $('#totpSetup');
    el.innerHTML = `<form class="totp"><div class="qrbox">${qrSvg(uri, __("Mã QR để quét bằng app xác thực")) || __("Không thể tạo mã QR. Hãy nhập khóa bên cạnh.")}</div>
      <div class="grow"><ol class="small"><li>${__("Quét mã này bằng app xác thực. Đang dùng điện thoại? <a href=\"{0}\">Mở trong app</a>.", [esc(uri)])}</li><li>${__("Hoặc nhập tay khóa này:")} <code class="totpkey">${esc(secret.match(/.{1,4}/g).join(' '))}</code></li><li>${__("Nhập mã 6 số app đang hiện:")}</li></ol>
      <div class="row"><input id="totpCode" class="mono" inputmode="numeric" autocomplete="one-time-code" maxlength="7" aria-label="${esc(__("Mã 6 số"))}" placeholder="123456"><button class="primary small">${__("Xác nhận")}</button></div><div class="err small" role="alert"></div></div></form>`;
    const form = el.querySelector('form');
    form.querySelector('#totpCode').focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const btn = form.querySelector('button');
      btn.disabled = true;
      try {
        const { recovery } = await api('/api/auth/totp/enable', { method: 'POST', json: { code: form.querySelector('#totpCode').value } });
        auth.user.totp = true;
        drawTotp();
        const text = recovery.join('\n');
        $('#totpSetup').innerHTML = `<div class="callout"><b tabindex="-1" id="recoveryHeading">${__("Cất 8 mã dự phòng này ngay, chỉ hiện một lần")}</b><p class="small">${__("Mất điện thoại thì dùng một mã thay cho mã 6 số. Mỗi mã dùng một lần.")}</p><pre class="code totpcodes">${esc(text)}</pre><div class="row"><button type="button" class="small" id="totpCopy">${__("Chép")}</button><button type="button" class="small" id="totpSave">${__("Tải file .txt")}</button></div></div>`;
        $('#recoveryHeading').focus();
        $('#totpCopy').hidden = !navigator.clipboard?.writeText;
        $('#totpCopy').onclick = () => navigator.clipboard.writeText(text).then(() => toast(__("Đã chép")), () => toast(__("Không chép được")));
        $('#totpSave').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`Wishbench · ${auth.user.name}\n\n${text}\n`], { type: 'text/plain' })); a.download = 'wishbench-recovery-codes.txt'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
        if (isOwner) loadChecks();
        loadSessions();
      } catch (x) { form.querySelector('.err').textContent = x.message; btn.disabled = false; form.querySelector('#totpCode').select(); }
    };
  }

  async function loadSessions() {
    let list;
    try { list = (await api('/api/auth/sessions')).sessions; } catch (e) { if (live()) $('#secSess').innerHTML = `<p class="errtext small">${esc(e.message)}</p>`; return; }
    if (!live()) return;
    const others = list.filter((s) => !s.current).length;
    $('#secSess').innerHTML = `<div class="row"><b class="grow">${__("Phiên đăng nhập")} <span class="muted small">${list.length}</span></b>${others ? `<button class="small" data-sess="others">${__("Đăng xuất mọi máy khác")}</button>` : ''}</div>
      <ul class="seclist">${list.map((s) => `<li><span class="grow"><b>${esc(device(s.ua))}</b>${s.current ? ` <span class="pill ok">${__("Máy này")}</span>` : ''}<br><span class="small muted">${[s.ip && esc(s.ip), __("dùng {0}", [esc(ago(s.seen))]), __("đăng nhập {0}", [esc(fmtTime(s.created))])].filter(Boolean).join(' · ')}</span></span>${s.current ? '' : `<button class="small ghost" data-sess="${esc(s.id)}">${__("Đăng xuất")}</button>`}</li>`).join('')}</ul>`;
  }

  box.onclick = async (e) => {
    const t = e.target.closest('[data-totp]'), s = e.target.closest('[data-sess]');
    const pw = { id: 'pw', label: __("Mật khẩu hiện tại"), type: 'password', ac: 'current-password' };
    if (t?.dataset.totp === 'on') formDialog(__("Bật xác thực hai bước"), [pw], async (v) => totpSetup(await api('/api/auth/totp/start', { method: 'POST', json: { password: v.pw } })), __("Tiếp tục"));
    if (t?.dataset.totp === 'off') formDialog(__("Tắt xác thực hai bước"), [pw, { id: 'code', label: __("Mã 6 số hoặc mã dự phòng"), ac: 'one-time-code' }], async (v) => {
      await api('/api/auth/totp/disable', { method: 'POST', json: { password: v.pw, code: v.code } });
      auth.user.totp = false;
      drawTotp(); toast(__("Đã tắt xác thực hai bước"));
      loadSessions();
      if (isOwner) loadChecks();
    }, __("Tắt"));
    if (s) {
      s.disabled = true;
      try { await api('/api/auth/sessions/revoke', { method: 'POST', json: s.dataset.sess === 'others' ? { others: true } : { id: s.dataset.sess } }); toast(__("Đã đăng xuất")); } catch (x) { toast(x.message); }
      loadSessions();
      if (isOwner) loadChecks();
    }
  };
  if (isOwner) loadChecks();
  if (account) { drawTotp(); loadSessions(); }
  return { loadChecks, loadSessions };
}
