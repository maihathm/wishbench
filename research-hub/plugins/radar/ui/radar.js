const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const en = mynas.lang !== 'vi';
const t = (vi, english) => en ? english : vi;
for (const [selector, english] of Object.entries({
  '[data-s=new]': 'New', '[data-s=saved]': 'Saved', '[data-s=dismissed]': 'Dismissed', '#fetch': 'Fetch new papers',
  summary: 'Keywords and categories', 'details p': 'Enter one keyword per line. Separate arXiv categories with commas (cs.LG, cs.SD, eess.AS…).',
  '#savecfg': 'Save', '#list': 'Loading…',
})) if (en) $(selector).textContent = english;
let st = 'new';
async function load() {
  const d = await mynas.api(`/items?state=${st}`);
  $('#kw').value = d.config.keywords.join('\n'); $('#cat').value = d.config.categories.join(', ');
  $('#last').textContent = d.last ? `${t('Lần lấy gần nhất', 'Last checked')}: ${new Date(d.last.at).toLocaleString(mynas.lang)} · ${d.last.added} ${t('bài mới', 'new')}` : t('Chưa lấy lần nào', 'No fetches yet');
  $('#list').innerHTML = d.items.length ? d.items.map((x) => `<div class="it"><h4><span class="sc">${x.score}</span><a href="https://arxiv.org/abs/${esc(x.id)}" target="_blank" rel="noopener">${esc(x.title)}</a></h4>
    <div class="muted">${esc(x.authors.slice(0, 4).join(', '))}${x.authors.length > 4 ? '…' : ''} · ${esc(x.published.slice(0, 10))} · ${t('khớp', 'matched')}: ${esc(x.hit.join(', ') || '-')}</div>
    <p>${esc(x.summary)}</p>
    <div>${x.state !== 'saved' ? `<button data-save="${esc(x.id)}">${t('Lưu vào inbox', 'Save to inbox')}</button> ` : `<span class="muted">${t('Đã lưu', 'Saved')}: ${esc(x.inbox || '')}</span> `}${x.state === 'new' ? `<button data-dis="${esc(x.id)}">${t('Bỏ qua', 'Dismiss')}</button>` : ''}</div></div>`).join('') : `<p class="muted">${t('Không có bài nào ở mục này.', 'No papers in this view.')}</p>`;
}
$('#tabs').onclick = (e) => { const b = e.target.closest('[data-s]'); if (!b) return; st = b.dataset.s; document.querySelectorAll('[data-s]').forEach((x) => x.setAttribute('aria-pressed', x === b)); load(); };
$('#fetch').onclick = async () => { $('#fetch').disabled = true; try { const r = await mynas.api('/fetch', { method: 'POST' }); mynas.toast(`${r.added} ${t('bài mới', 'new papers')}`); await load(); } catch (e) { mynas.toast(e.message); } $('#fetch').disabled = false; };
$('#savecfg').onclick = async () => { await mynas.api('/config', { method: 'POST', json: { keywords: $('#kw').value.split('\n'), categories: $('#cat').value.split(',').map((s) => s.trim()).filter(Boolean) } }); mynas.toast(t('Đã lưu từ khóa', 'Keywords saved')); };
$('#list').onclick = async (e) => {
  const p = e.target.closest('p'); if (p) p.classList.toggle('open');
  const b = e.target.closest('button'); if (!b) return;
  const id = b.dataset.save || b.dataset.dis;
  await mynas.api(`/items/${encodeURIComponent(id)}/state`, { method: 'POST', json: { state: b.dataset.save ? 'saved' : 'dismissed' } });
  if (b.dataset.save) mynas.toast(t('Đã lưu vào inbox/. Agent có thể thêm vào thư viện.', 'Saved to inbox. An agent can add it to your library.'));
  load();
};
load().catch((e) => { $('#list').textContent = e.message; });
