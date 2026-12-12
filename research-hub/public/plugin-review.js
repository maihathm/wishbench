export function localizePlugin(p, lang, translate = text => text) {
  const fields = p.i18n?.[lang] || {};
  return { ...p, name: typeof fields.name === 'string' && fields.name || translate(p.name), description: typeof fields.description === 'string' && fields.description || translate(p.description) };
}

export function pluginApiPath(id, route) {
  if (typeof route !== 'string' || !/^\/[\w\-./%?=&:,+]*$/.test(route) || route.includes('..')) return null;
  const prefix = '/api/plugins/' + encodeURIComponent(id) + '/x/';
  const url = new URL(prefix + route.slice(1), 'https://hub.invalid');
  return url.pathname.startsWith(prefix) ? url.pathname + url.search : null;
}

export function pluginReviewUI(__, esc) {
  function origin(source, builtin) {
    if (builtin) return '';
    if (!source) return '<span class="pill">' + __("Cục bộ") + '</span>';
    const label = source.tier === 'maintainer' ? __("Nhà phát hành: nhóm phát triển Wishbench") : __("Nhà phát hành: cộng đồng");
    const url = 'https://github.com/' + source.repo + '/tree/' + source.commit + (source.path ? '/' + source.path : '');
    return `<div class="row small mkt-src"><span class="pill">${label}</span><span class="pill warn">${__("Chợ không thẩm định mã nguồn")}</span><a class="mono" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(source.repo)}@${esc(source.commit.slice(0, 7))}</a></div>`;
  }
  function facts(f, sha) {
    const found = [f.fetch && __("Có lời gọi fetch"), f.evaluate && __("Có eval hoặc new Function"), f.dynamicImport && __("Có import động"), f.noTests && __("Không thấy hàm test trong file server"), f.inline && __("Giao diện dùng script nội tuyến (CSP tương thích)")].filter(Boolean);
    return `<p class="small">${found.join(' · ')}</p><p class="small muted plugin-digest">SHA-256 <code>${esc(sha)}</code></p>`;
  }
  function scope(p) {
    if (!p.permissions.includes('net')) return '';
    return `<p class="small">${__("Mạng (giới hạn trong tiến trình): {0}", [Array.isArray(p.hosts) ? esc(p.hosts.join(', ') || '∅') : __("Mọi trang công khai")])}</p>`;
  }
  function delta(p, old, perm) {
    if (!old) return '';
    const added = p.permissions.filter(x => !old.permissions.includes(x));
    const removed = old.permissions.filter(x => !p.permissions.includes(x));
    const previous = old.version + (old.source ? ' @' + old.source.commit.slice(0, 7) : '');
    const next = p.version + (p.source ? ' @' + p.source.commit.slice(0, 7) : '');
    const lines = [__("Đã cài {0} → đề xuất {1}", [esc(previous), esc(next)])];
    if (added.length) lines.push(__("Quyền mới: {0}", [added.map(perm).join(' ')]));
    if (removed.length) lines.push(__("Quyền đã bỏ: {0}", [removed.map(perm).join(' ')]));
    if (p.permissions.includes('net') && old.permissions.includes('net')) {
      const hosts = pkg => Array.isArray(pkg.hosts) ? pkg.hosts.map(String).sort().join(', ') || '∅' : __("Mọi trang công khai");
      if (hosts(old) !== hosts(p)) lines.push(__("Phạm vi mạng: {0} → {1}", [esc(hosts(old)), esc(hosts(p))]));
    }
    return lines.map(line => `<p class="small">${line}</p>`).join('');
  }
  return { origin, facts, scope, delta };
}
