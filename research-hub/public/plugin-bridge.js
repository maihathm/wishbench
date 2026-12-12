// Cầu nối cho giao diện plugin (chạy trong iframe sandbox, origin riêng, không gọi mạng trực tiếp được).
// Trong trang plugin:  <script src="/plugin-bridge.js"></script>
//   await mynas.api('/items')                 GET  /api/plugins/<id>/x/items   (chỉ route của chính plugin)
//   await mynas.api('/items', {method: 'POST', json: {...}})
//   await mynas.cmd('fetch', ['arg'])         chạy lệnh của plugin
//   mynas.toast('Đã lưu');  mynas.go('#/p/2023-gu-mamba')
// Màu theo giao diện Hub có sẵn qua biến CSS: var(--bg) var(--surface) var(--text) var(--muted) var(--border) var(--accent) var(--font)
(() => {
  const pending = new Map();
  let seq = 0;
  const params = new URLSearchParams(location.search);
  const call = (msg, { timeoutMs = 30000 } = {}) => new Promise((ok, no) => {
    const id = ++seq;

    parent.postMessage({ mynas: 1, id, ...msg }, '*');
    const timer = timeoutMs > 0 && setTimeout(() => {
      pending.delete(id);
      no(new Error(params.get('timeout') || 'ETIMEDOUT'));
    }, timeoutMs);
    pending.set(id, { ok, no, timer });
  });
  let lang = params.get('lang') || navigator.language.split('-')[0] || 'en';
  let theme = null;
  const listeners = new Set();
  window.mynas = {
    get lang() { return lang; },
    onTheme(fn) { listeners.add(fn); if (theme) fn(theme); return () => listeners.delete(fn); },
    api: (path, { method = 'GET', json } = {}) => call({ op: 'api', path: String(path), method, json }),
    cmd: (name, args = []) => call({ op: 'cmd', name, args }),
    agents: () => call({ op: 'agents' }),
    models: (agent) => call({ op: 'models', agent: String(agent || '') }),
    ask: ({ title = '', text = '', agent = '', model = null, effort = null, context = '', direct = false } = {}) => call(
      { op: 'ask', title: String(title), text: String(text), agent: String(agent || ''), model: model ? String(model) : null, effort: effort ? String(effort) : null, context: String(context || ''), direct: !!direct },
      { timeoutMs: 0 },
    ),
    toast: (text) => parent.postMessage({ mynas: 1, op: 'toast', text: String(text) }, '*'),
    go: (hash) => parent.postMessage({ mynas: 1, op: 'go', hash: String(hash) }, '*'),
  };
  addEventListener('message', (e) => {
    if (e.source !== parent) return;
    const d = e.data || {};
    if (d.theme) {
      lang = d.lang || lang;
      document.documentElement.lang = lang;
      const r = document.documentElement.style;
      for (const [k, v] of Object.entries(d.theme)) r.setProperty(k, v);
      document.documentElement.style.colorScheme = d.dark ? 'dark' : 'light';
      if (!document.getElementById('mynas-base')) {
        const st = document.createElement('style'); st.id = 'mynas-base';
        st.textContent = 'body{margin:0;padding:14px;background:var(--surface);color:var(--text);font:14px/1.6 var(--font)}button,input,select,textarea{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--border);border-radius:8px;padding:6px 10px}button{cursor:pointer}a{color:var(--accent)}';
        document.head.prepend(st);
      }
      theme = { dark: !!d.dark, vars: d.theme };
      for (const fn of listeners) fn(theme);
    }
    const w = pending.get(d.id);
    if (!w || !d.mynasReply) return;
    clearTimeout(w.timer);
    pending.delete(d.id);
    d.ok ? w.ok(d.data) : w.no(new Error(d.error || params.get('error') || 'EIO'));
  });
  const report = () => parent.postMessage({ mynas: 1, op: 'height', h: document.documentElement.scrollHeight }, '*');
  addEventListener('load', () => { report(); new ResizeObserver(report).observe(document.body); });
  parent.postMessage({ mynas: 1, op: 'hello' }, '*');
})();
