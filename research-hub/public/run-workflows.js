// Slash commands only fill the composer. File contents are always editable before sending.
export function mountTemplates(input, menu, { __, api, esc }) {
  const defaults = [
    __("Rà soát các thay đổi và chỉ ra lỗi có thể xảy ra."),
    __("Tóm tắt các quyết định và việc cần làm tiếp theo."),
    __("So sánh hai phương án, nêu ưu và nhược điểm."),
    __("Lập kế hoạch thực hiện và cách kiểm tra kết quả."),
  ];
  let request = 0;
  let items = [];
  const hide = () => { menu.hidden = true; request++; };
  async function choose(item) {
    const original = input.value;
    try {
      const value = item.path ? (await api('/api/file?path=' + encodeURIComponent(item.path))).text : item.name;
      if (input.value !== original) return;
      input.value = value;
      input.focus();
      input.dispatchEvent(new Event('input'));
    } catch (error) { menu.textContent = error.message; }
  }
  input.addEventListener('input', async () => {
    const token = ++request;
    if (!/^\/[^\n]*$/.test(input.value)) { hide(); return; }
    const query = input.value.slice(1).toLocaleLowerCase();
    const list = defaults.map(name => ({ name }));
    try {
      const dir = await api('/api/fs?path=prompts');
      for (const f of dir.entries || []) if (!f.dir && /\.md$/i.test(f.name)) list.push({ name: f.name.slice(0, -3), path: 'prompts/' + f.name });
    } catch { /* A workspace can start without a prompts directory. */ }
    if (token !== request) return;
    items = list.filter(x => x.name.toLocaleLowerCase().includes(query)).slice(0, 12);
    menu.innerHTML = items.map((x, i) => `<button type="button" data-template="${i}">${esc(x.name)}</button>`).join('');
    menu.hidden = !items.length;
  });
  menu.addEventListener('click', e => {
    const b = e.target.closest('[data-template]');
    if (b) choose(items[Number(b.dataset.template)]);
  });
  input.addEventListener('keydown', e => {
    if (menu.hidden || e.isComposing) return;
    if (e.key === 'Escape') hide();
    else if (e.key === 'ArrowDown') menu.querySelector('button')?.focus();
    else if (e.key === 'Enter' && !e.shiftKey) choose(items[0]);
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  menu.addEventListener('keydown', e => {
    if (e.key === 'Escape') { hide(); input.focus(); }
    if (e.key === 'ArrowDown') e.target.nextElementSibling?.focus();
    if (e.key === 'ArrowUp') (e.target.previousElementSibling || input).focus();
  });
}

export function runNotifications({ __, user, announce }) {
  const key = 'hub.notify.' + user;
  const base = document.title;
  const unread = new Map();
  let known;
  const seenChat = () => {
    if (document.hidden) return;
    const chat = location.hash.match(/^#\/chat\/([^/?]+)/)?.[1];
    for (const [id, c] of unread) if (c === chat) unread.delete(id);
    document.title = unread.size ? '(' + unread.size + ') ' + base : base;
  };
  addEventListener('hashchange', seenChat);
  document.addEventListener('visibilitychange', seenChat);
  function update(list) {
    if (!known) { known = new Set(list.map(x => x.id)); return; }
    const messages = [];
    for (const x of list) {
      if (known.has(x.id)) continue;
      known.add(x.id);
      if (!document.hidden && location.hash === '#/chat/' + x.chat) continue;
      unread.set(x.id, x.chat);
      const title = x.review || x.outcome !== 'success' ? __("Việc cần bạn xem") : __("Agent đã hoàn tất");
      messages.push(title + ' · ' + x.title);
      if (localStorage.getItem(key) === '1' && window.Notification?.permission === 'granted') {
        try {
          const n = new Notification(title, { body: x.title, tag: x.id });
          n.onclick = () => { window.focus(); location.hash = '#/chat/' + x.chat; n.close(); };
        } catch { /* Some mobile browsers only support service-worker notifications. */ }
      }
    }
    if (messages.length && !document.hidden) announce(messages.join('. '));
    if (known.size > 500) known = new Set(list.map(x => x.id));
    seenChat();
    if (document.hidden && unread.size) document.title = '(' + unread.size + ') ' + base;
  }
  function settings(el) {
    const input = el.querySelector('input');
    input.checked = window.Notification?.permission === 'granted' && localStorage.getItem(key) === '1';
    input.disabled = !window.Notification;
    input.onchange = async () => {
      try { if (input.checked) input.checked = await Notification.requestPermission() === 'granted'; }
      catch { input.checked = false; }
      localStorage.setItem(key, input.checked ? '1' : '0');
    };
  }
  return { update, settings };
}
