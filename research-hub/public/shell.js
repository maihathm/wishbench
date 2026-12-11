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

export function mountDialog(dialog) {
  const opener = document.activeElement;
  document.body.append(dialog);
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (opener?.isConnected) opener.focus({ preventScroll: true });
  }, { once: true });
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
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

export function keyboardNav({ __, esc, palette, pages }) {
  function help() {
    const d = document.createElement('dialog');
    d.className = 'shell-dialog';
    d.setAttribute('aria-labelledby', 'shortcut-title');
    const rows = [['Ctrl / ⌘ + K', __("Tìm nhanh")], ['?', __("Phím tắt")], ...Object.entries(goKeys).map(([k, h]) => ['g ' + k, pages().find(([href]) => h === href)?.[1]])];
    d.innerHTML = `<h2 id="shortcut-title">${__("Phím tắt")}</h2><dl class="shortcut-list">${rows.map(([k, v]) => `<div><dt><kbd>${k}</kbd></dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <form method="dialog" class="dialog-actions"><button autofocus>${__("Đóng")}</button></form>`;
    mountDialog(d);
  }
  let prefixUntil = 0;
  document.addEventListener('focusin', () => { prefixUntil = 0; });
  window.addEventListener('blur', () => { prefixUntil = 0; });
  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.isComposing || e.repeat || document.body.classList.contains('authmode')) return;
    const k = e.key.toLowerCase(), modal = document.querySelector('dialog[open], .dlgwrap, [role="dialog"]:not([hidden])');
    if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'k') {
      if (modal && modal.id !== 'pal') return;
      e.preventDefault(); modal ? modal.close() : palette(); return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey || modal || e.target.closest?.('input,textarea,select,[contenteditable]:not([contenteditable=false])')) { prefixUntil = 0; return; }
    if (k === '?') { e.preventDefault(); prefixUntil = 0; help(); return; }
    if (k === 'g') { prefixUntil = performance.now() + 1400; return; }
    if (prefixUntil > performance.now() && Object.hasOwn(goKeys, k)) { e.preventDefault(); location.hash = goKeys[k]; }
    prefixUntil = 0;
  });
  return help;
}
