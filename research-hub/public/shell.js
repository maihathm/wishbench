// Keep the created chat across a failed first message. Ignore a second submit while either request is pending.
export function firstMessage(api) {
  let busy = false, pending = null;
  return async (pick, text) => {
    if (busy) return null;
    busy = true;
    try {
      const key = JSON.stringify(pick);
      if (pending?.key !== key) {
        const chat = await api('/api/chats', { method: 'POST', json: pick });
        pending = { key, id: chat.id };
      }
      const id = pending.id;
      await api(`/api/chats/${id}/messages`, { method: 'POST', json: { text } });
      pending = null;
      return id;
    } finally { busy = false; }
  };
}

// Keep optimistic patches in submission order. A failed write only rolls back its own patch.
export function preferenceWrites(initial, changed) {
  let saved = initial, queue = Promise.resolve();
  const pending = [];
  const value = () => pending.reduce((p, patch) => ({ ...p, ...patch, bg: { ...p.bg, ...patch.bg } }), saved);
  function write(patch, request) {
    pending.push(patch);
    changed(value(), true);
    const result = queue.then(request);
    queue = result.then((data) => { saved = data; }, () => {}).then(() => {
      pending.shift();
      changed(value(), pending.length > 0, saved);
    });
    return queue.then(() => result);
  }
  return { value, write };
}

export function mountDialog(dialog) {
  const opener = document.activeElement;
  const focusable = () => [...dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, a[href], [tabindex]')].filter(el => el.tabIndex >= 0 && el.getClientRects().length && !el.closest('[inert]'));
  document.body.append(dialog);
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (document.activeElement === document.body && opener?.isConnected) opener.focus({ preventScroll: true });
  }, { once: true });
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  });
  dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'Tab') return;
    const nodes = focusable();
    if (!nodes.length) { event.preventDefault(); return; }
    const first = nodes[0], last = nodes.at(-1);
    if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  });
  dialog.showModal();
  return dialog;
}

export function shellUI(__, esc) {
  const empty = (message, action = '') => `<div class="shell-empty"><span>${esc(message)}</span>${action}</div>`;
  const loading = () => `<div class="shell-loading" role="status">${__("Đang tải…")}</div>`;
  function ask(message, { label = __("Tiếp tục"), initial, destructive = false } = {}) {
    const d = document.createElement('dialog');
    d.className = 'shell-dialog';
    d.setAttribute('aria-label', message);
    d.innerHTML = `<form method="dialog"><p>${esc(message)}</p>${initial === undefined ? '' : `<input autofocus aria-label="${esc(message)}" value="${esc(initial)}">`}
      <div class="dialog-actions"><button value="cancel" type="button" ${initial === undefined ? 'autofocus' : ''}>${__("Hủy")}</button>
      <button value="accept" class="${destructive ? 'danger' : 'primary'}">${esc(label)}</button></div></form>`;
    d.querySelector('[value=cancel]').onclick = () => d.close();
    return new Promise((resolve) => {
      d.addEventListener('close', () => resolve(d.returnValue === 'accept' ? (initial === undefined ? true : d.querySelector('input').value) : null), { once: true });
      mountDialog(d);
    });
  }
  return { empty, loading, ask };
}

export const goKeys = { o: '#/', l: '#/library', f: '#/files', c: '#/chat', t: '#/tasks', p: '#/plugins', s: '#/settings' };

export function keyboardNav({ __, esc, palette }) {
  const shortcutKey = 'hub.characterShortcuts';
  const shortcutsOn = () => localStorage.getItem(shortcutKey) !== 'off';
  function help() {
    const d = document.createElement('dialog');
    d.className = 'shell-dialog';
    d.setAttribute('aria-labelledby', 'shortcut-title');
    const names = { o: __("Tổng quan"), l: __("Thư viện"), f: __("Tệp"), c: __("Chat mới"), t: __("Việc agent"), p: __("Tiện ích"), s: __("Cài đặt") };
    const rows = [['Ctrl / ⌘ + K', __("Tìm nhanh")], ['?', __("Phím tắt")], ...Object.keys(goKeys).map((k) => ['g ' + k, names[k]])];
    d.innerHTML = `<h2 id="shortcut-title">${__("Phím tắt")}</h2><dl class="shortcut-list">${rows.map(([k, v]) => `<div><dt><kbd>${k}</kbd></dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <label><input type="checkbox" data-shortcuts ${shortcutsOn() ? 'checked' : ''}> ${__("Phím tắt một ký tự")}</label>
      <form method="dialog" class="dialog-actions"><button autofocus>${__("Đóng")}</button></form>`;
    d.querySelector('[data-shortcuts]').onchange = (event) => localStorage.setItem(shortcutKey, event.target.checked ? 'on' : 'off');
    mountDialog(d);
  }
  let prefixUntil = 0;
  document.addEventListener('focusin', () => { prefixUntil = 0; });
  window.addEventListener('blur', () => { prefixUntil = 0; });
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.repeat || document.body.classList.contains('authmode')) return;
    const k = e.key.toLowerCase(), modal = document.querySelector('dialog[open], [role="dialog"]:not([hidden])');
    if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'k') {
      if (modal && modal.id !== 'pal') return;
      e.preventDefault(); modal ? modal.close() : palette(); return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey || modal || e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])')) { prefixUntil = 0; return; }
    if (!shortcutsOn()) return;
    if (k === '?') { e.preventDefault(); prefixUntil = 0; help(); return; }
    if (k === 'g') { prefixUntil = performance.now() + 1400; return; }
    if (prefixUntil > performance.now() && Object.hasOwn(goKeys, k)) { e.preventDefault(); location.hash = goKeys[k]; }
    prefixUntil = 0;
  });
  return help;
}
