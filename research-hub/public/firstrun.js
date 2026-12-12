// A null starterNotes means the workspace is already past the first-run threshold.
export function firstRunState({ agents, papers, starterNotes, chats, version }, prefs) {
  const steps = [agents.some(a => a.available), papers.total > 0, starterNotes > 0, chats.length > 0];
  return {
    steps: Number.isInteger(starterNotes) && !prefs.checklistDismissed && !steps.every(Boolean) ? steps : null,
    release: version && version !== prefs.seenVersion ? version : null,
  };
}

export function renderFirstRun(box, overview, { prefs, save, __, esc }) {
  const { steps, release } = firstRunState(overview, prefs);
  const state = JSON.stringify([steps, release]);
  if (box.dataset.state === state) return;
  box.dataset.state = state;
  const links = [
    ['#/connections', __("Kết nối agent")],
    ['#/library?add=1', __("Thêm paper")],
    ['#/files/notes', __("Viết một ghi chú")],
    ['#/chat', __("Bắt đầu một tác vụ")],
  ];
  const close = label => `<button type="button" class="ghost" aria-label="${esc(label)}" title="${esc(label)}">×</button>`;
  box.innerHTML = (steps ? `<section class="card starter" aria-labelledby="starterTitle">
    <div class="row"><h2 class="grow" id="starterTitle">${__("Bắt đầu với Wishbench")}</h2>${close(__("Ẩn danh sách bắt đầu"))}</div>
    <ul>${links.map(([href, label], i) => `<li><a href="${href}"${steps[i] ? ` aria-label="${esc(label + ' · ' + __("Đã xong"))}"` : ''}><span class="starter-mark" aria-hidden="true">${steps[i] ? '✓' : ''}</span>${esc(label)}</a></li>`).join('')}</ul>
  </section>` : '') + (release ? `<div class="release-line"><a href="#/changelog">${esc(__("Có gì mới trong Wishbench {0}?", [release]))}</a>${close(__("Ẩn thông báo phiên bản"))}</div>` : '');
  box.onclick = async event => {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    const card = button.closest('.starter, .release-line');
    button.disabled = true;
    if (await save(card.classList.contains('starter') ? { checklistDismissed: true } : { seenVersion: release })) card.remove();
    else button.disabled = false;
    delete box.dataset.state;
  };
}

export async function renderChangelog({ view, live, api, md, ui, __, prefs, save }) {
  view.innerHTML = ui.loading();
  try {
    const { markdown, version } = await api('/api/changelog');
    if (!live()) return;
    view.innerHTML = `<article class="doc mdreader release-notes"><a class="small" href="#/">← ${__("Tổng quan")}</a>${md(markdown)}</article>`;
    if (prefs.seenVersion !== version) await save({ seenVersion: version });
  } catch (err) {
    if (live()) view.innerHTML = ui.empty(err.message, `<a href="#/">${__("Tổng quan")}</a>`);
  }
}
