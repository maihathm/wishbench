export function mountCosts(details, { __, api, esc, usd, fmtTime }) {
  const body = details.querySelector('div');
  const outcomes = { success: __("Hoàn tất"), failed: __("Lỗi"), interrupted: __("Gián đoạn"), stopped: __("Đã dừng") };
  const missing = __("Nhà cung cấp không báo mức sử dụng");
  details.ontoggle = async () => {
    if (!details.open) return;
    body.textContent = __("Đang tải…");
    try {
      const rows = await api('/api/run-costs');
      body.innerHTML = rows.length ? rows.map(r => {
        const u = r.usage;
        const tokens = u && (u.reported !== false || u.input || u.output)
          ? __("Token vào {0}, ra {1}", [(u.input || 0) + (u.cacheWrite || 0), u.output || 0]) : '';
        const price = u?.usd != null ? (u.est ? __("Ước tính theo giá API") : __("Chi phí API")) + ' ' + usd(u.usd) : '';
        const usage = [tokens, u?.cacheRead ? __("đọc cache {0}", [u.cacheRead]) : '', price, !u || u.reported === false ? missing : ''].filter(Boolean);
        return `<article class="run-cost"><a href="#/chat/${encodeURIComponent(r.chat)}">${esc(r.title)}</a>
          <span class="small">${esc(outcomes[r.outcome] || __("Chưa hoàn tất"))}</span>
          <div class="small muted">${[fmtTime(r.at), r.agent, r.model, ...usage].filter(Boolean).map(esc).join(' · ')}</div></article>`;
      }).join('') : esc(__("Chưa có lượt chạy trong tháng này."));
    } catch (e) { body.textContent = e.message; }
  };
}
