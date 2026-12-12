export function renderBackground({ view, api, __, esc, fmtTime, trServer, live, every, cleanup, openPalette, status }) {
  const labels = {
    agent: __("Lượt chạy agent"), routine: __("Lịch chạy"), watch: __("Theo dõi pipeline"),
    plugin: __("Tác vụ tiện ích"), radar: __("Radar arXiv"), quota: __("Cập nhật quota"),
    search: __("Chỉ mục tìm kiếm"), share: __("Dịch vụ chia sẻ"), snapshot: __("Bản chụp file"),
    notice: __("Thông báo hoàn tất"),
  };
  const states = {
    running: __("Đang chạy"), waiting: __("Chờ"), idle: __("Đang rảnh"), ok: __("Đã xong"), failed: __("Lỗi"),
    offline: __("Mất kết nối"), online: __("Sẵn sàng"), off: __("Đã tắt"), skipped: __("Đã bỏ qua"), stale: __("Chậm cập nhật"),
  };
  const headings = [__("Hoạt động"), __("Trạng thái"), __("Lần gần nhất"), __("Lần tiếp theo"), __("Lỗi gần nhất")];
  view.innerHTML = `<section class="rhead"><div class="grow"><a class="small" href="#/">← ${__("Tổng quan")}</a><h1>${__("Hoạt động nền")}</h1></div><button class="small" data-refresh>${__("Làm mới")}</button></section>
    <p class="small muted">${__("Thời điểm của các tác vụ nội bộ được ghi từ khi Hub khởi động.")}</p>
    <div class="list bg-activity" aria-live="polite">${__("Đang tải…")}</div>`;
  const box = view.querySelector('.bg-activity');
  const refresh = view.querySelector('[data-refresh]');
  async function load() {
    if (refresh.disabled) return;
    refresh.disabled = true;
    try {
      const [{ jobs, schedules }, board, pipelines] = await Promise.all([api('/api/background'), api('/api/board'), api('/api/research')]);
      if (!live()) return;
      const rows = [];
      const demand = __("Theo yêu cầu");
      function row(id, info, href, name = labels[id], next = demand) {
        const time = value => value ? esc(fmtTime(value)) : '—';
        const link = href ? `<a href="${esc(href)}">${esc(name)}</a>` : `<button class="ghost small" data-search>${esc(name)}</button>`;
        const cells = [link, esc(states[info.state] || info.state), time(info.last), info.next ? time(info.next) : esc(next),
          info.error ? esc(trServer(info.error)) : '—'];
        rows.push(`<tr data-activity="${id}">${cells.map((c, i) => `<td data-label="${esc(headings[i])}"${i === 4 && info.error ? ' class="errtext"' : ''}>${c}</td>`).join('')}</tr>`);
      }
      const nextFor = predicate => schedules.filter(r => r.next && predicate(r)).map(r => r.next).sort()[0];
      const all = Object.values(board).flat().filter(c => c.lastRunAt).sort((a, b) => b.lastRunAt.localeCompare(a.lastRunAt));
      const latest = all[0];
      row('agent', { state: board.running.length ? 'running' : latest?.column === 'error' ? 'failed' : 'idle',
        last: latest?.lastRunAt, next: nextFor(r => r.kind !== 'plugin'), error: all.find(c => c.error)?.error }, '#/tasks');
      for (const c of board.running) row('agent', { state: 'running', last: c.lastRunAt }, '#/chat/' + encodeURIComponent(c.id), c.title, '—');
      if (!schedules.length) row('routine', { state: 'idle' }, '#/tasks/routines', labels.routine, '—');
      for (const r of schedules) row('routine', r, '#/tasks/routines', `${labels.routine} · ${r.name}`, '—');
      row('watch', jobs.watch, '#/research');
      for (const p of pipelines) row('watch', { state: p.error ? 'failed' : p.stale ? 'stale' : 'ok', last: p.received, error: p.error },
        '#/research/' + encodeURIComponent(p.id), p.name, __("Lịch bên ngoài"));
      row('radar', { ...jobs.radar, next: nextFor(r => r.radar) }, '#/plugins/radar');
      row('plugin', { ...jobs.plugin, next: nextFor(r => r.kind === 'news' || (r.kind === 'plugin' && !r.radar)) }, '#/plugins');
      row('quota', jobs.quota, '#/connections');
      row('search', jobs.search, null);
      row('share', jobs.share, '#/shares');
      row('snapshot', jobs.snapshot, '#/tasks', labels.snapshot, __("Khi agent chạy"));
      row('notice', { state: 'waiting', last: status().notices?.at(-1)?.at }, '#/settings', labels.notice, __("Khi agent hoàn tất"));
      const html = `<table><thead><tr>${headings.map(h => `<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
      if (box.innerHTML !== html) box.innerHTML = html;
    } catch (e) { if (live()) box.textContent = e.message; }
    finally { refresh.disabled = false; }
  }
  refresh.onclick = load;
  box.onclick = e => { if (e.target.closest('[data-search]')) openPalette(); };
  const timer = every(load, 15000);
  cleanup.push(() => clearInterval(timer));
  load();
}
