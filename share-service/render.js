// Dựng trang xem cho file Markdown khi chia sẻ. Dùng chung cho share-service và phần xem trước trong Wishbench.
// Mọi chữ đều được escape; chỉ giữ link/ảnh http(s).
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function inline(t) {
  const codes = [];
  let s = esc(t).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0001${codes.length - 1}\u0001`; });
  s = s.replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, '<img src="$2" alt="$1" loading="lazy">')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>');
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => `<code>${codes[i]}</code>`);
}

const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

// Các khối (tiêu đề, đoạn, danh sách, bảng, code…) đã dựng thành HTML, theo thứ tự. Trang góp ý dùng để gắn góp ý vào từng khối.
export function mdBlocks(src) {
  const blocks = [];
  const s = String(src).replace(/\r/g, '').replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/```[^\n]*\n([\s\S]*?)```/g, (_, c) => { blocks.push(c); return `\n\n\u0000${blocks.length - 1}\u0000\n\n`; });
  const out = [];
  for (const para of s.split(/\n{2,}/)) {
    const lines = para.split('\n').filter((l) => l.trim());
    if (!lines.length) continue;
    const p = lines.join('\n');
    if (/^\u0000\d+\u0000$/.test(p.trim())) { out.push(p.trim()); continue; }
    if (/^(-{3,}|\*{3,})$/.test(p.trim())) { out.push('<hr>'); continue; }
    // Có thể nhiều tiêu đề liền nhau hoặc tiêu đề + đoạn văn không cách dòng.
    const rest = [];
    for (const l of lines) {
      const h = /^(#{1,6})\s+(.*)$/.exec(l);
      if (h && !rest.length) out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`);
      else rest.push(l);
    }
    if (!rest.length) continue;
    if (rest.length >= 2 && rest.every((l) => l.trim().startsWith('|')) && /^\s*\|?\s*:?-{2,}/.test(rest[1])) {
      const head = cells(rest[0]);
      out.push(`<div class="tw"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rest.slice(2).map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    } else if (rest.every((l) => /^\s*>/.test(l))) out.push(`<blockquote>${rest.map((l) => inline(l.replace(/^\s*>\s?/, ''))).join('<br>')}</blockquote>`);
    else if (rest.every((l) => /^\s*([-*+]|\d+\.)\s+/.test(l) || /^\s{2,}\S/.test(l))) {
      const ordered = /^\s*\d+\./.test(rest[0]);
      const items = [];
      for (const l of rest) {
        if (/^\s*([-*+]|\d+\.)\s+/.test(l)) items.push({ sub: /^\s{2,}/.test(l), t: l.replace(/^\s*([-*+]|\d+\.)\s+/, '').replace(/^\[ \]\s/, '☐ ').replace(/^\[x\]\s/i, '☑ ') });
        else if (items.length) items[items.length - 1].t += ` ${l.trim()}`;
      }
      const tag = ordered ? 'ol' : 'ul';
      out.push(`<${tag}>${items.map((x) => `<li${x.sub ? ' class="sub"' : ''}>${inline(x.t)}</li>`).join('')}</${tag}>`);
    } else out.push(`<p>${rest.map(inline).join('<br>')}</p>`);
  }
  return out.map((h) => h.replace(/\u0000(\d+)\u0000/g, (_, i) => `<pre><code>${esc(blocks[i])}</code></pre>`));
}
export const mdBody = (src) => mdBlocks(src).join('\n');

export function mdToHtml(src, title = '') {
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><style>
:root{color-scheme:light dark;--bg:#fff;--fg:#222;--mut:#666;--bd:#e4e2dc;--code:#f4f3ef;--a:#2563c9}
@media(prefers-color-scheme:dark){:root{--bg:#1c1c1b;--fg:#e9e8e3;--mut:#a3a29b;--bd:#3a3a37;--code:#2a2a28;--a:#7aa7ff}}
body{max-width:780px;margin:0 auto;padding:28px 18px 60px;font:16px/1.75 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans","Helvetica Neue",Arial,"PingFang SC","Hiragino Sans","Microsoft YaHei","Noto Sans CJK SC","Noto Sans CJK JP","Malgun Gothic","Segoe UI Emoji","Apple Color Emoji",sans-serif;color:var(--fg);background:var(--bg)}
h1,h2,h3,h4,h5,h6{font-family:inherit;line-height:1.3;margin:1.6em 0 .5em}h1{font-size:1.8em;margin-top:.4em}
a{color:var(--a)}img{max-width:100%}hr{border:0;border-top:1px solid var(--bd);margin:2em 0}
pre{background:var(--code);padding:12px 14px;overflow-x:auto;border-radius:8px}code{font:13.5px/1.5 ui-monospace,"Cascadia Mono",Menlo,Consolas,"Noto Sans Mono","Noto Sans Mono CJK SC","Microsoft YaHei",monospace;background:var(--code);padding:1px 4px;border-radius:4px}pre code{padding:0;background:none}
blockquote{margin:1em 0;padding:4px 16px;border-left:3px solid var(--bd);color:var(--mut)}li.sub{margin-left:1.4em}
.tw{overflow-x:auto}table{border-collapse:collapse;font-size:14px;line-height:1.5;margin:1em 0}th,td{border:1px solid var(--bd);padding:6px 10px;text-align:left;vertical-align:top}th{background:var(--code)}
</style></head><body>${mdBody(src)}</body></html>`;
}
