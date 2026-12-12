import { serverTranslator } from './server-text.js';
import { localizePlugin, pluginReviewUI, pluginApiPath } from './plugin-review.js';
import { announceResults, focusMenu, rememberFocus, scrollBehavior } from './accessibility.js';
import { renderFirstRun, renderChangelog } from './firstrun.js';
import { writeBibtex } from './bibtex.js';
import { mountCosts } from './run-costs.js';
import { renderBackground } from './background.js';
import { showCliNotice } from './chat-notices.js';
import { mountTemplates, runNotifications } from './run-workflows.js';
// Wishbench — giao diện web. Không cần build, chỉ là JS thuần.
import { esc, fold, lineDiff, slugify } from './text.js';
import { paperUrl } from './paper-url.js';
import { validWikiTarget, backlinkHref } from './wiki.js';
import { mountSecurity } from './security.js';

import { firstMessage, preferenceWrites, shellUI, mountDialog, keyboardNav, goKeys } from './shell.js';

// ---------------- Ngôn ngữ ----------------
// Chuỗi nguồn trong mã là tiếng Việt; public/i18n/<lang>.json ánh xạ chuỗi nguồn -> bản dịch.
// Thiếu bản dịch: dùng tiếng Anh, rồi chuỗi nguồn. {0}, {1}… là chỗ chèn; bản dịch dạng {one, other} chọn theo số {0}.
const LANGS = { en: 'English', vi: 'Tiếng Việt', 'zh-CN': '简体中文', ja: '日本語', ko: '한국어', es: 'Español' };
function pickLang() {
  let saved = null;
  try { saved = localStorage.getItem('hub.lang'); } catch {}
  if (LANGS[saved]) return saved;
  for (const n of navigator.languages || [navigator.language || '']) {
    const b = String(n).toLowerCase();
    if (b.startsWith('zh')) return 'zh-CN';
    const k = Object.keys(LANGS).find((x) => x === b.split('-')[0]);
    if (k) return k;
  }
  return 'en';
}
const LANG = pickLang();
const LOCALE = LANG === 'vi' ? 'vi-VN' : LANG;
let DICT = {}, DICT_EN = {};
// Cùng phiên bản với app.js (index.html gắn ?v=…) để trình duyệt cache từ điển dài hạn.
const ASSET_V = new URL(import.meta.url).searchParams.get('v') || '';
async function loadDict(l) { try { const r = await fetch(`/i18n/${l}.json${ASSET_V ? `?v=${ASSET_V}` : ''}`); return r.ok ? await r.json() : {}; } catch { return {}; } }
if (LANG !== 'vi') [DICT_EN, DICT] = await Promise.all([loadDict('en'), LANG === 'en' ? null : loadDict(LANG)]).then(([e, d]) => [e, d || e]);
document.documentElement.lang = LANG;
const PLURAL = new Intl.PluralRules(LOCALE);
function __(key, vars) {
  let s = Object.hasOwn(DICT, key) ? DICT[key] : Object.hasOwn(DICT_EN, key) ? DICT_EN[key] : key;
  if (s && typeof s === 'object') s = s[PLURAL.select(Number(vars?.[0]) || 0)] ?? s.other;
  return vars ? String(s).replace(/\{(\d+)\}/g, (m, i) => vars[i] ?? '') : s;
}
// Lỗi từ server (tiếng Việt) -> ngôn ngữ đang dùng; khớp cả mẫu có {0}.
const trServer = serverTranslator(LANG === 'vi' ? null : { ...DICT_EN, ...DICT }, __);
async function setLang(l) {
  if (!LANGS[l] || l === LANG) return;
  try { localStorage.setItem('hub.lang', l); } catch {}
  try { await fetch('/api/prefs', { method: 'PUT', headers: { 'x-hub': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ lang: l }) }); } catch {}
  location.reload();
}
const langSelect = (id) => `<select id="${id}" aria-label="${__("Ngôn ngữ")}">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${k === LANG ? 'selected' : ''}>${v}</option>`).join('')}</select>`;
// Chữ có sẵn trong index.html.
function i18nStatic() {
  document.getElementById('skip').textContent = __("Đến nội dung chính");
  document.getElementById('navToggle').title = __("Chuyển trang");
  document.getElementById('workspaceNav').setAttribute('aria-label', __("Chuyển trang"));
  if (LANG === 'vi') return;
  document.querySelectorAll('.top nav a, .navlabel').forEach((a) => { const n = [...a.childNodes].find((x) => x.nodeType === 3 && x.textContent.trim()); if (n) n.textContent = __(n.textContent.trim()); });
  const pb = document.getElementById('palBtn');
  if (pb) { pb.title = __(pb.title); const n = pb.firstChild; if (n?.nodeType === 3) n.textContent = __(n.textContent.trim()) + ' '; }
}
i18nStatic();
const view = document.getElementById('view');
const $ = (s, r = document) => r.querySelector(s);
$('#skip').onclick = (e) => { e.preventDefault(); view.focus(); };
const ui = shellUI(__, esc);
const STATUS = { todo: __("Chưa đọc"), reading: __("Đang đọc"), done: __("Đã đọc") };
let status = { agents: {} };
let auth = { mode: 'none', user: null }; // chế độ đăng nhập và người đang dùng (từ /api/auth/me)
const isOwner = () => auth.user?.role === 'owner';
let cleanup = []; // hàm dọn dẹp khi đổi trang (đóng SSE, dừng polling)
// Polling chỉ chạy khi tab đang hiện: đỡ tốn pin và 4G khi để Hub mở nền trên điện thoại.
const every = (fn, ms) => setInterval(() => { if (!document.hidden) fn(); }, ms);

async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', headers: { 'x-hub': '1', 'x-hub-lang': LANG } };
  if (opts.json !== undefined) { init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(opts.json); }
  if (opts.form) init.body = opts.form;
  const r = await fetch(path, init);
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : opts.pluginText && r.ok && r.headers.get('content-type')?.startsWith('text/plain') ? await r.text() : null;
  // Phiên hết hạn hoặc bị đăng xuất ở nơi khác: tải lại để hiện màn hình đăng nhập.
  if (r.status === 401 && data?.auth && !document.body.classList.contains('authmode')) { location.reload(); }
  if (!r.ok) throw Object.assign(new Error(trServer(data?.error) || __('Lỗi {0}', [r.status])), { status: r.status, data });
  return data;
}

function toast(msg) {
  const t = document.querySelector('dialog[open] [data-dialog-toast]') || $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t.hideTimer);
  t.hideTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

function highlightCode(raw, lang = '') {
  const s = String(raw ?? '');
  const l = String(lang || '').toLowerCase();
  if (!l || s.length > 60000) return esc(s);
  if (l === 'diff' || l === 'patch') {
    return s.split('\n').map((line) => {
      const e = esc(line);
      if (/^\+(?!\+\+)/.test(line)) return `<span class="hl-add">${e}</span>`;
      if (/^-(?!--)/.test(line)) return `<span class="hl-del">${e}</span>`;
      if (/^@@/.test(line)) return `<span class="hl-k">${e}</span>`;
      return e;
    }).join('\n');
  }
  const KW = {
    js: 'async|await|break|case|catch|class|const|continue|debugger|default|delete|do|else|export|extends|false|finally|for|from|function|if|import|in|instanceof|let|new|null|of|return|static|super|switch|this|throw|true|try|typeof|undefined|var|void|while|with|yield|type|interface|enum|implements|as|readonly',
    py: 'and|as|assert|async|await|break|class|continue|def|del|elif|else|except|False|finally|for|from|global|if|import|in|is|lambda|None|nonlocal|not|or|pass|raise|return|True|try|while|with|yield|match|case',
    sh: 'if|then|else|elif|fi|for|do|done|while|until|case|esac|in|function|return|exit|export|local|readonly|set|unset|shift|source|true|false|echo|cd|ls|grep|awk|sed|cat|curl|git|npm|node|python|python3',
    sql: 'SELECT|FROM|WHERE|INSERT|INTO|VALUES|UPDATE|SET|DELETE|CREATE|TABLE|DROP|ALTER|INDEX|JOIN|LEFT|RIGHT|INNER|OUTER|ON|GROUP|BY|ORDER|HAVING|LIMIT|OFFSET|AS|AND|OR|NOT|NULL|IS|IN|EXISTS|DISTINCT|UNION|ALL|CASE|WHEN|THEN|ELSE|END|PRIMARY|KEY|FOREIGN|REFERENCES|DEFAULT|TRUE|FALSE',
    c: 'auto|break|case|char|const|continue|default|do|double|else|enum|extern|float|for|goto|if|inline|int|long|register|return|short|signed|sizeof|static|struct|switch|typedef|union|unsigned|void|volatile|while|bool|true|false|nullptr|class|public|private|protected|template|typename|namespace|using|new|delete|try|catch|throw|virtual|override|final|fn|let|mut|pub|impl|trait|match|mod|use|crate|self|Self|func|package|defer|go|chan|map|range|var|interface',
  };
  const alias = {
    javascript: 'js', ts: 'js', typescript: 'js', jsx: 'js', tsx: 'js', mjs: 'js', cjs: 'js',
    python: 'py', py3: 'py',
    bash: 'sh', zsh: 'sh', shell: 'sh',
    cpp: 'c', cxx: 'c', h: 'c', hpp: 'c', rust: 'c', rs: 'c', go: 'c', golang: 'c', java: 'c', cs: 'c',
    yml: 'yaml', xml: 'html', svg: 'html', htm: 'html', tex: 'latex',
  };
  const k = alias[l] || l;
  if (k === 'json') {
    return esc(s).replace(/(&quot;(?:\\.|[^&]|&(?!quot;))*?&quot;)\s*:|(&quot;(?:\\.|[^&]|&(?!quot;))*?&quot;)|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b)/g,
      (m, key, str, bool, num) => key ? `<span class="hl-t">${key}</span>:` : str ? `<span class="hl-s">${str}</span>` : bool ? `<span class="hl-k">${bool}</span>` : `<span class="hl-n">${num}</span>`);
  }
  if (k === 'yaml') {
    return s.split('\n').map((line) => {
      const m = /^(\s*)([^#\s][^:]*)(:)(\s*)(.*)$/.exec(line);
      if (/^\s*#/.test(line)) return `<span class="hl-c">${esc(line)}</span>`;
      if (!m) return esc(line);
      const val = m[5];
      const fval = /^#/.test(val) ? `<span class="hl-c">${esc(val)}</span>`
        : /^(true|false|null|~)$/i.test(val) ? `<span class="hl-k">${esc(val)}</span>`
        : /^-?\d+(?:\.\d+)?$/.test(val) ? `<span class="hl-n">${esc(val)}</span>`
        : /^['"]/.test(val) ? `<span class="hl-s">${esc(val)}</span>` : esc(val);
      return `${esc(m[1])}<span class="hl-t">${esc(m[2])}</span>${esc(m[3])}${esc(m[4])}${fval}`;
    }).join('\n');
  }
  if (k === 'html') {
    return esc(s).replace(/(&lt;!--[\s\S]*?--&gt;)|(&lt;\/?[a-zA-Z][\w:-]*)([\s\S]*?)(\/?&gt;)/g, (m, cmt, open, attrs, close) => {
      if (cmt) return `<span class="hl-c">${cmt}</span>`;
      const fa = attrs.replace(/([\w:-]+)(=)(&quot;[^&]*?&quot;|&#39;[^&]*?&#39;)/g, '<span class="hl-f">$1</span>$2<span class="hl-s">$3</span>');
      return `<span class="hl-t">${open}</span>${fa}<span class="hl-t">${close}</span>`;
    });
  }
  if (k === 'css') {
    return esc(s).replace(/(\/\*[\s\S]*?\*\/)|(&quot;[^&]*?&quot;|&#39;[^&]*?&#39;)|((?:--)?[a-z-]+)(\s*:)|(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg|fr)?\b)/g,
      (m, cmt, str, prop, col, num) => cmt ? `<span class="hl-c">${cmt}</span>` : str ? `<span class="hl-s">${str}</span>` : prop ? `<span class="hl-t">${prop}</span>${col}` : `<span class="hl-n">${num}</span>`);
  }
  if (k === 'latex') {
    return esc(s).replace(/(%[^\n]*)|(\\[a-zA-Z]+)|(\$\$?)/g,
      (m, cmt, cmd, d) => cmt ? `<span class="hl-c">${cmt}</span>` : cmd ? `<span class="hl-k">${cmd}</span>` : `<span class="hl-s">${d}</span>`);
  }
  const kw = KW[k];
  if (!kw) return esc(s);
  const cmtRe = k === 'py' || k === 'sh' ? '#[^\\n]*' : k === 'sql' ? '--[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/' : '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/';
  const flags = k === 'sql' ? 'gi' : 'g';
  const re = new RegExp(`(${cmtRe})|("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\`\\\\])*\`)|\\b(${kw})\\b|\\b(0x[0-9a-fA-F]+|\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b|([a-zA-Z_][\\w]*)(?=\\s*\\()`, flags);
  let out = '', last = 0;
  for (const m of s.matchAll(re)) {
    if (m.index > last) out += esc(s.slice(last, m.index));
    const tok = esc(m[0]);
    if (m[1]) out += `<span class="hl-c">${tok}</span>`;
    else if (m[2]) out += `<span class="hl-s">${tok}</span>`;
    else if (m[3]) out += `<span class="hl-k">${tok}</span>`;
    else if (m[4]) out += `<span class="hl-n">${tok}</span>`;
    else if (m[5]) out += `<span class="hl-f">${tok}</span>`;
    else out += tok;
    last = m.index + m[0].length;
  }
  if (last < s.length) out += esc(s.slice(last));
  return out;
}

const CALLOUT_LABELS = {
  note: ['note', __("Ghi chú")],
  tip: ['tip', __("Mẹo")],
  important: ['important', __("Quan trọng")],
  warning: ['warning', __("Cảnh báo")],
  caution: ['caution', __("Lưu ý")],
};

function renderMd(src, { shift = 0, headings = null } = {}) {
  const fmtText = (raw) => esc(raw)
    .replace(/\*\*\*(?!\s)((?:[^*\n]|\*(?!\*\*))+?)(?<!\s)\*\*\*/g, '<b><em>$1</em></b>')
    .replace(/\*\*(?!\s)((?:[^*\n]|\*(?!\*))+?)(?<!\s)\*\*/g, '<b>$1</b>')
    .replace(/~~(?!\s)((?:[^~\n]|~(?!~))+?)(?<!\s)~~/g, '<del>$1</del>')
    .replace(/(^|[^*])\*([^*\s\n](?:[^*\n]*?[^*\s\n])?)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(\[—–;-])_([^_\s\n](?:[^_\n]*?[^_\s\n])?)_(?=$|[\s.,;:!?)\]—–-])/g, '$1<em>$2</em>');
  const inline = (t) => {
    const codes = [], links = [];
    let s = String(t ?? '').replace(/`([^`\n]+)`/g, (_, c) => {
      codes.push(`<code>${esc(c)}</code>`);
      return `\u0000c${codes.length - 1}\u0000`;
    });
    s = s.replace(/\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (_, target, label) => {
      const name = target.trim(), text = (label || name).trim();
      const paper = /^\d{4}-[a-z0-9-]+$/i.test(name) || /^paper:/i.test(name);
      const clean = name.replace(/^paper:/i, '');
      if (!validWikiTarget(clean)) {
        links.push(esc(_));
        return `\u0000l${links.length - 1}\u0000`;
      }
      links.push(`<a class="wikilink" data-wiki="${esc(clean)}" href="${paper ? `#/p/${encodeURIComponent(clean)}` : `#/files/notes/${encodeURIComponent(clean)}.md`}">${fmtText(text)}</a>`);
      return `\u0000l${links.length - 1}\u0000`;
    });
    s = s.replace(/\[([^\]\n]+)\]\(((?:https?:\/\/|#\/)[^)\s]+)\)/g, (_, label, url) => {
      const ext = /^https?:\/\//.test(url);
      links.push(`<a href="${esc(url)}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ''}>${fmtText(label)}</a>`);
      return `\u0000l${links.length - 1}\u0000`;
    });
    s = fmtText(s)
      .replace(/\u0000l(\d+)\u0000/g, (_, i) => links[i])
      .replace(/\u0000c(\d+)\u0000/g, (_, i) => codes[i]);
    return s;
  };
  const splitRow = (r) => {
    const t = r.trim().replace(/^\||\|$/g, '');
    const cells = []; let cur = '', inCode = false;
    for (let j = 0; j < t.length; j++) {
      const ch = t[j];
      if (ch === '\\' && t[j + 1] === '|') { cur += '|'; j++; continue; }
      if (ch === '`') inCode = !inCode;
      if (ch === '|' && !inCode) { cells.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  };
  const HR_RE = /^\s*(?:(\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$/;
  const FENCE_RE = /^\s*(`{3,}|~{3,})\s*([^\s`~]*)/;
  const HEAD_RE = /^(#{1,6})\s+(.*?)(?:\s+#+\s*)?$/;
  const LIST_RE = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;
  const SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;
  const PIPE_SEP_RE = /^\s*\|[\s:|-]+\|\s*$/;
  const isTableStart = (ls, idx) => {
    const cur = ls[idx], nxt = ls[idx + 1];
    if (!nxt) return false;
    if (/^\s*\|.*\|\s*$/.test(cur) && /^\s*\|.*\|\s*$/.test(nxt)) return true;
    return cur.includes('|') && SEP_RE.test(nxt);
  };
  const lines = String(src || '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const f = FENCE_RE.exec(l);
    if (f) {
      const mark = f[1][0], minLen = f[1].length;
      const lang = /^[A-Za-z0-9_+#.-]{1,24}$/.test(f[2]) ? f[2] : '';
      const closeRe = new RegExp(`^\\s*\\${mark}{${minLen},}\\s*$`);
      const buf = [];
      while (++i < lines.length && !closeRe.test(lines[i])) buf.push(lines[i]);
      const codeStr = buf.join('\n');
      const highlighted = highlightCode(codeStr, lang);
      out.push(`<div class="codeblk"><div class="codehd"><span class="codelang">${esc(lang || 'code')}</span><div class="codeact"><button type="button" class="codebtn" data-wrapcode aria-pressed="false" title="${esc(__("Gói dòng"))}">↩</button><button type="button" class="codebtn" data-copycode title="${esc(__("Chép"))}">${__("Chép")}</button></div></div><pre${lang ? ` data-lang="${esc(lang)}"` : ''}><code>${highlighted}</code></pre></div>`);
      continue;
    }
    if (!l.trim()) continue;
    if (HR_RE.test(l)) { out.push('<hr>'); continue; }
    const h = HEAD_RE.exec(l);
    if (h) {
      const lvl = Math.min(6, h[1].length + shift);
      const hid = headings ? `md-h-${headings.length}` : '';
      if (headings) headings.push({ id: hid, level: h[1].length, text: h[2].replace(/[*_`~[\]()]/g, '').trim() });
      out.push(`<h${lvl}${hid ? ` id="${hid}"` : ''}>${inline(h[2])}</h${lvl}>`);
      continue;
    }
    if (/^\s*>\s?/.test(l)) {
      const q = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) q.push(lines[i++].replace(/^\s*>\s?/, ''));
      i--;
      const cm = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i.exec(q[0] || '');
      if (cm) {
        const [cls, label] = CALLOUT_LABELS[cm[1].toLowerCase()];
        const rest = [cm[2], ...q.slice(1)].join('\n').trim();
        out.push(`<blockquote class="callout callout-${cls}"><div class="callout-title">${esc(label)}</div>${rest ? renderMd(rest, { shift }) : ''}</blockquote>`);
      } else {
        out.push(`<blockquote>${renderMd(q.join('\n'), { shift })}</blockquote>`);
      }
      continue;
    }
    if (isTableStart(lines, i)) {
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|') && !FENCE_RE.test(lines[i])) rows.push(lines[i++]);
      i--;
      let aligns = [];
      const hasSep = rows.length >= 2 && (SEP_RE.test(rows[1]) || PIPE_SEP_RE.test(rows[1]));
      if (hasSep) {
        aligns = splitRow(rows[1]).map((c) => (/^:-+:$/.test(c) ? 'center' : /^-+:$/.test(c) ? 'right' : ''));
      }
      const head = splitRow(rows[0]);
      const body = (hasSep ? rows.slice(2) : rows.slice(1)).filter((r) => !PIPE_SEP_RE.test(r) && !SEP_RE.test(r));
      const sty = (k) => (aligns[k] ? ` style="text-align:${aligns[k]}"` : '');
      const thead = `<thead><tr>${head.map((c, k) => `<th${sty(k)}>${inline(c)}</th>`).join('')}</tr></thead>`;
      const tbody = body.length ? `<tbody>${body.map((r) => `<tr>${splitRow(r).map((c, k) => `<td${sty(k)}>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody>` : '';
      out.push(`<div class="tw"><table>${thead}${tbody}</table></div>`);
      continue;
    }
    if (LIST_RE.test(l)) {
      const stack = [];
      let html = '';
      const closeTo = (ind) => {
        while (stack.length > 1 && ind < stack.at(-1).ind) { html += `</li></${stack.pop().tag}>`; }
      };
      while (i < lines.length) {
        const cur = lines[i];
        if (!cur.trim() || HR_RE.test(cur) || FENCE_RE.test(cur) || HEAD_RE.test(cur)) break;
        const m = LIST_RE.exec(cur);
        if (m) {
          const ind = m[1].replace(/\t/g, '  ').length;
          const tag = /^\d+\./.test(m[2]) ? 'ol' : 'ul';
          const task = /^\[([ xX])\]\s+(.*)$/.exec(m[3]);
          const content = task ? `<input type="checkbox" disabled${task[1] !== ' ' ? ' checked' : ''}> ${inline(task[2])}` : inline(m[3]);
          const liOpen = task ? '<li class="task">' : '<li>';
          if (!stack.length) {
            stack.push({ tag, ind });
            html += `<${tag}>${liOpen}${content}`;
          } else if (ind > stack.at(-1).ind) {
            stack.push({ tag, ind });
            html += `<${tag}>${liOpen}${content}`;
          } else {
            closeTo(ind);
            if (stack.at(-1).tag !== tag) {
              html += `</li></${stack.pop().tag}>`;
              stack.push({ tag, ind });
              html += `<${tag}>${liOpen}${content}`;
            } else {
              html += `</li>${liOpen}${content}`;
            }
          }
          i++;
        } else if (stack.length && /^\s+\S/.test(cur) && !/^\s*>\s?/.test(cur)) {
          html += `<br>${inline(cur.trim())}`;
          i++;
        } else break;
      }
      i--;
      while (stack.length) html += `</li></${stack.pop().tag}>`;
      out.push(html);
      continue;
    }
    const para = [l];
    while (i + 1 < lines.length && lines[i + 1].trim() && !FENCE_RE.test(lines[i + 1]) && !HR_RE.test(lines[i + 1]) && !HEAD_RE.test(lines[i + 1]) && !/^\s*>\s?/.test(lines[i + 1]) && !LIST_RE.test(lines[i + 1]) && !isTableStart(lines, i + 1)) {
      para.push(lines[++i]);
    }
    out.push(`<p>${para.map(inline).join('<br>')}</p>`);
  }
  return out.join('');
}
const md = (src) => renderMd(src, { shift: 0 });
const mdDoc = (src) => renderMd(src, { shift: 1 });

// Bắt sự kiện Chép / Gói dòng cho mọi khối code Markdown trên toàn Hub.
document.addEventListener('click', (e) => {
  const wiki = e.target.closest('[data-wiki]');
  if (wiki) {
    e.preventDefault();
    const target = wiki.dataset.wiki;
    api(`/api/wiki/resolve?target=${encodeURIComponent(target)}`).then(async x => {
      if (!x.exists) {
        if (!confirm(__("Chưa có ghi chú này. Tạo file mới?"))) return;
        await api('/api/file', { method: 'PUT', json: { path: `notes/${target}.md`, text: `# ${target}\n`, create: true } });
      }
      location.hash = x.href;
    }).catch(err => toast(err.message || __("Không mở được liên kết")));
    return;
  }
  const cp = e.target.closest('[data-copycode]');
  if (cp) {
    const code = cp.closest('.codeblk')?.querySelector('pre code')?.textContent ?? '';
    navigator.clipboard.writeText(code).then(() => {
      cp.textContent = __("Đã chép");
      setTimeout(() => { cp.textContent = __("Chép"); }, 1500);
    }, () => toast(__("Không chép được")));
    return;
  }
  const wr = e.target.closest('[data-wrapcode]');
  if (wr) {
    const blk = wr.closest('.codeblk');
    if (!blk) return;
    wr.setAttribute('aria-pressed', String(blk.classList.toggle('wrap')));
  }
});

let closeMdReader = null;
function readerPrefs() {
  try { return { font: 'sans', size: 16, width: 'normal', toc: true, ...JSON.parse(localStorage.getItem('hub.reader') || '{}') }; }
  catch { return { font: 'sans', size: 16, width: 'normal', toc: true }; }
}
function saveReaderPrefs(p) { try { localStorage.setItem('hub.reader', JSON.stringify(p)); } catch {} }

function openMdReader(raw, meta = '') {
  closeMdReader?.();
  const wrap = document.createElement('dialog');
  wrap.className = 'editwin mdwinwrap';
  wrap.setAttribute('aria-label', __("Xem Markdown"));
  let mode = 'md';
  const rp = readerPrefs();
  const words = (String(raw || '').match(/\S+/g) || []).length;
  const mins = Math.max(1, Math.round(words / 220));
  wrap.innerHTML = `<div class="win ewin mdwin">
    <div class="titlebar"><span class="lights"><i data-mdclose title="${esc(__("Đóng"))}"></i><i></i><i></i></span><span class="wtitle">${__("Xem Markdown")}${meta ? ` <span class="small muted mono">· ${esc(meta)}</span>` : ''}</span><span class="small muted">${__("{0} từ · ~{1} phút đọc", [words.toLocaleString(LOCALE), mins])}</span></div>
    <div class="wtool">
      <div class="seg" role="group" aria-label="${esc(__("Hiển thị"))}">
        <button type="button" class="small" data-mdmode="md" aria-pressed="true">Markdown</button>
        <button type="button" class="small" data-mdmode="raw" aria-pressed="false">${__("Văn bản thô")}</button>
      </div>
      <button type="button" class="small" data-mdtoc aria-pressed="${rp.toc}" hidden>${__("Mục lục")}</button>
      <div class="seg" role="group" aria-label="${__("Phông chữ")}">
        <button type="button" class="small" data-mdfont="sans" aria-pressed="${rp.font === 'sans'}">${__("Không chân")}</button>
        <button type="button" class="small" data-mdfont="serif" aria-pressed="${rp.font === 'serif'}">${__("Có chân")}</button>
      </div>
      <div class="seg" role="group" aria-label="${esc(__("Chiều rộng đọc"))}">
        <button type="button" class="small" data-mdwidth="normal" aria-pressed="${rp.width === 'normal'}">${__("Vừa")}</button>
        <button type="button" class="small" data-mdwidth="wide" aria-pressed="${rp.width === 'wide'}">${__("Rộng")}</button>
      </div>
      <div class="seg">
        <button type="button" class="small" data-mdsize="-1" title="${esc(__("Giảm cỡ chữ"))}">A−</button>
        <button type="button" class="small" data-mdsize="1" title="${esc(__("Tăng cỡ chữ"))}">A+</button>
      </div>
      <span class="grow"></span>
      <button type="button" class="small" data-mdcopy title="${esc(__("Chép Markdown"))}">${__("Chép")}</button>
      <button type="button" class="small" data-mdclose>${__("Đóng")}</button>
    </div>
    <div class="ebody mdbody">
      <nav class="mdtoc" id="mdToc" hidden aria-label="${esc(__("Mục lục"))}"></nav>
      <div class="mdscroll" id="mdScroll"><article class="doc mdreader" id="mdReader"></article></div>
    </div>
  </div>`;
  const body = $('#mdReader', wrap), tocEl = $('#mdToc', wrap), scrollEl = $('#mdScroll', wrap), tocBtn = $('[data-mdtoc]', wrap);
  const applyPrefs = () => {
    body.dataset.font = rp.font;
    body.dataset.width = rp.width;
    body.style.setProperty('--md-size', `${rp.size}px`);
    wrap.querySelectorAll('[data-mdfont]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mdfont === rp.font)));
    wrap.querySelectorAll('[data-mdwidth]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mdwidth === rp.width)));
    tocBtn.setAttribute('aria-pressed', String(rp.toc));
    tocEl.hidden = mode !== 'md' || !rp.toc || !tocEl.childElementCount;
  };
  const paint = () => {
    wrap.querySelectorAll('[data-mdmode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mdmode === mode)));
    if (mode === 'raw') {
      body.innerHTML = `<pre class="mraw">${esc(raw)}</pre>`;
      tocBtn.hidden = true;
      tocEl.hidden = true;
    } else {
      const headings = [];
      body.innerHTML = renderMd(raw, { shift: 0, headings });
      if (headings.length >= 2) {
        tocEl.innerHTML = `<div class="mdtoc-h">${__("Mục lục")}</div>` + headings.map((h) => `<a href="#${h.id}" data-go="${h.id}" class="lvl-${Math.min(h.level, 4)}">${esc(h.text)}</a>`).join('');
        tocBtn.hidden = false;
      } else {
        tocEl.innerHTML = '';
        tocBtn.hidden = true;
      }
      applyPrefs();
    }
  };
  const close = () => wrap.close();
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  wrap.addEventListener('close', () => { if (closeMdReader === close) closeMdReader = null; }, { once: true });
  closeMdReader = close;
  wrap.onclick = (e) => {
    if (e.target === wrap || e.target.closest('[data-mdclose]')) { close(); return; }
    const go = e.target.closest('[data-go]');
    if (go) { e.preventDefault(); const t = body.querySelector(`#${CSS.escape(go.dataset.go)}`); t?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }); return; }
    const m = e.target.closest('[data-mdmode]');
    if (m) { mode = m.dataset.mdmode; paint(); return; }
    const ft = e.target.closest('[data-mdfont]');
    if (ft) { rp.font = ft.dataset.mdfont; saveReaderPrefs(rp); applyPrefs(); return; }
    const wd = e.target.closest('[data-mdwidth]');
    if (wd) { rp.width = wd.dataset.mdwidth; saveReaderPrefs(rp); applyPrefs(); return; }
    const sz = e.target.closest('[data-mdsize]');
    if (sz) { rp.size = Math.max(13, Math.min(22, rp.size + Number(sz.dataset.mdsize))); saveReaderPrefs(rp); applyPrefs(); return; }
    if (e.target.closest('[data-mdtoc]')) { rp.toc = !rp.toc; saveReaderPrefs(rp); applyPrefs(); return; }
    const c = e.target.closest('[data-mdcopy]');
    if (c) navigator.clipboard.writeText(raw).then(() => { c.textContent = __("Đã chép"); setTimeout(() => { c.textContent = __("Chép"); }, 1500); }, () => toast(__("Không chép được")));
  };
  wrap.addEventListener('keydown', onKey);
  wrap.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  mountDialog(wrap);
  paint();
  scrollEl.scrollTop = 0;
  wrap.querySelector('button[data-mdclose]')?.focus();
}

// Toàn bộ cuộc trò chuyện như một tài liệu: từng lượt (tin người dùng + trả lời agent), bước công cụ thu gọn,
// mục lục theo lượt, tìm trong cuộc trò chuyện, chép/tải Markdown, in. Dựng dần từng nhóm lượt để chat dài không đứng.
function convTurns(events) {
  const turns = [];
  let cur = null, model = null, effort = null;
  const ensure = () => { if (!cur) { cur = { user: null, ts: null, items: [] }; turns.push(cur); } return cur; };
  for (const ev of events || []) {
    if (ev.t === 'user') { cur = { user: ev, ts: ev.ts || null, items: [] }; turns.push(cur); }
    else if (ev.t === 'state' && ev.state === 'running') { model = ev.model || null; effort = ev.effort || null; }
    else if (ev.t === 'model') model = ev.model || model;
    else if (ev.t === 'text') {
      const t = ensure(), last = t.items.at(-1);
      if (ev.delta && last?.k === 'text') last.text += ev.text;
      else t.items.push({ k: 'text', text: String(ev.text || ''), ts: ev.ts, model, effort });
    } else if (ev.t === 'tool') {
      const t = ensure();
      let last = t.items.at(-1);
      if (last?.k !== 'tools') { last = { k: 'tools', list: [], ts: ev.ts }; t.items.push(last); }
      last.list.push({ name: String(ev.name || '').replace(/\s*✕\s*$/, ''), detail: String(ev.detail || ''), bad: /✕|bị chặn|denied|blocked/i.test(`${ev.name} ${ev.detail}`) });
    } else if (ev.t === 'changes') ensure().items.push({ k: 'changes', files: (ev.files || []).map((f) => f.path), more: ev.more || 0, ts: ev.ts });
    else if (ev.t === 'reverted') ensure().items.push({ k: 'reverted', files: ev.paths || [], more: 0, ts: ev.ts });
    else if (ev.t === 'error' || ev.t === 'cli-error') {
      const items = ensure().items;
      const last = items.at(-1);
      if (last?.k === 'text' && last.text === ev.text) items.pop();
      items.push({ k: 'error', text: trServer(String(ev.text || '')), ts: ev.ts });
    }
  }
  return turns;
}
const firstLine = (s, n = 80) => { const l = String(s || '').split('\n').find((x) => x.trim()) || ''; return l.length > n ? `${l.slice(0, n)}…` : l; };
const fmtTs = (ts) => (ts ? new Date(ts).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' }) : '');

function convMarkdown(chat, turns, agentLabel) {
  const out = [`# ${chat.title || __("Cuộc trò chuyện")}`, '', `${agentLabel} · ${chat.id} · ${__("Xuất lúc {0}", [fmtTs(new Date().toISOString())])}`, ''];
  const modelOf = (it) => `${it.model || MODEL_T.defaultLabel}${it.effort ? ` · ${it.effort}` : ''}`;
  turns.forEach((t, i) => {
    out.push('---', '', `## ${i + 1}. ${t.user ? firstLine(t.user.text) || __("(ảnh đính kèm)") : __("(trước tin đầu tiên)")}`, '');
    if (t.user) {
      out.push(`**${__("Bạn")}**${t.ts ? ` · ${fmtTs(t.ts)}` : ''}`, '', t.user.text || '');
      if (t.user.images?.length) out.push('', __("[{0} ảnh đính kèm]", [t.user.images.length]));
      if (t.user.files?.length) out.push('', __("[File đính kèm: {0}]", [t.user.files.map(fileOrig).join(', ')]));
      out.push('');
    }
    for (const it of t.items) {
      if (it.k === 'text') out.push(`**${agentLabel} · ${modelOf(it)}**${it.ts ? ` · ${fmtTs(it.ts)}` : ''}`, '', it.text, '');
      else if (it.k === 'tools') out.push(`*⚙ ${__("{0} bước", [it.list.length])}*`, '', ...it.list.map((x) => `- \`${x.name}\` ${x.detail}${x.bad ? ' ✕' : ''}`), '');
      else if (it.k === 'changes' || it.k === 'reverted') out.push(`*✎ ${it.k === 'changes' ? __("Agent đã đổi {0} file", [it.files.length + it.more]) : __("Đã hoàn tác {0} file", [it.files.length])}*`, '', ...it.files.map((f) => `- \`${f}\``), ...(it.more ? [`- … +${it.more}`] : []), '');
      else if (it.k === 'error') out.push(`> ⚠ ${it.text.replace(/\n/g, '\n> ')}`, '');
    }
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

let closeConvReader = null;
function openConvReader(chat) {
  closeConvReader?.();
  closeMdReader?.();
  const agentLabel = status.agents?.[chat.agent]?.label || chat.agent || __("Agent");
  const turns = convTurns(chat.events);
  const mdText = convMarkdown(chat, turns, agentLabel);
  const rp = readerPrefs();
  const wrap = document.createElement('dialog');
  wrap.className = 'editwin mdwinwrap cvwinwrap';
  wrap.setAttribute('aria-label', __("Toàn bộ cuộc trò chuyện"));
  wrap.innerHTML = `<div class="win ewin mdwin cvwin">
    <div class="titlebar"><span class="lights"><i data-cvclose title="${esc(__("Đóng"))}"></i><i></i><i></i></span><span class="wtitle ellipsis">${esc(chat.title || '')}</span><span class="small muted cvcount">${__("{0} lượt", [turns.length])}</span></div>
    <div class="wtool">
      <div class="cvsearch" role="search">
        <input type="search" id="cvQ" placeholder="${esc(__("Tìm trong cuộc trò chuyện"))}" aria-label="${esc(__("Tìm trong cuộc trò chuyện"))}">
        <span class="small muted cvhits" id="cvHits" aria-live="polite"></span>
        <button type="button" class="small" data-cvprev title="${esc(__("Kết quả trước"))}" aria-label="${esc(__("Kết quả trước"))}">↑</button>
        <button type="button" class="small" data-cvnext title="${esc(__("Kết quả sau"))}" aria-label="${esc(__("Kết quả sau"))}">↓</button>
      </div>
      <button type="button" class="small" data-cvtoc aria-pressed="${rp.toc}">${__("Mục lục")}</button>
      <span class="grow"></span>
      <button type="button" class="small" data-cvcopy>${__("Chép Markdown")}</button>
      <button type="button" class="small" data-cvdown>${__("Tải .md")}</button>
      <button type="button" class="small" data-cvprint>${__("In")}</button>
      <button type="button" class="small" data-cvclose>${__("Đóng")}</button>
    </div>
    <div class="ebody mdbody">
      <nav class="mdtoc cvtoc" id="cvToc" aria-label="${esc(__("Mục lục"))}"${rp.toc ? '' : ' hidden'}><div class="mdtoc-h">${__("Mục lục")}</div>${turns.map((t, i) => `<a href="#cv-t${i}" data-cvgo="${i}" title="${esc(t.user ? firstLine(t.user.text, 300) : '')}">${i + 1}. ${esc(t.user ? firstLine(t.user.text, 70) || __("(ảnh đính kèm)") : __("(trước tin đầu tiên)"))}</a>`).join('')}</nav>
      <div class="mdscroll" id="cvScroll"><article class="doc mdreader cvdoc" id="cvDoc" data-font="${esc(rp.font)}" data-width="${esc(rp.width)}" style="--md-size:${Number(rp.size) || 16}px"><h1 class="cvtitle">${esc(chat.title || '')}</h1><p class="small muted">${esc(agentLabel)} · ${__("{0} lượt", [turns.length])}</p>${turns.length ? '' : `<p class="muted">${__("Chưa có tin nhắn nào.")}</p>`}</article></div>
    </div>
  </div>`;
  const doc = $('#cvDoc', wrap), scroller = $('#cvScroll', wrap), qIn = $('#cvQ', wrap), hitsEl = $('#cvHits', wrap);
  const modelOf = (it) => `${it.model || MODEL_T.defaultLabel}${it.effort ? ` · ${it.effort}` : ''}`;
  const fold = (summary, rows) => `<details class="tools cvfold"><summary>${summary}</summary><div class="tlist">${rows}</div></details>`;
  const turnHtml = (t, i) => {
    let h = `<section class="cturn" id="cv-t${i}" data-turn="${i}">`;
    if (t.user) {
      h += `<div class="cvhead"><b class="cvwho">${__("Bạn")}</b>${t.ts ? `<time class="small muted">${esc(fmtTs(t.ts))}</time>` : ''}<span class="grow"></span><span class="small faint">#${i + 1}</span></div>`;
      h += `<div class="cvuser">${(t.user.images || []).length ? `<div class="mimgs">${t.user.images.map((n) => `<img src="/api/chats/${esc(chat.id)}/images/${esc(n)}" alt="${esc(__("Ảnh đính kèm"))}" loading="lazy">`).join('')}</div>` : ''}${fileChips(chat.id, t.user.files)}${esc(t.user.text)}</div>`;
    }
    for (const it of t.items) {
      if (it.k === 'text') h += `<div class="cvhead"><b class="cvwho ai">${esc(agentLabel)}</b><span class="small muted mono">${esc(modelOf(it))}</span>${it.ts ? `<time class="small muted">${esc(fmtTs(it.ts))}</time>` : ''}</div><div class="cvans">${md(it.text)}</div>`;
      else if (it.k === 'tools') {
        const last = it.list.at(-1), bad = it.list.filter((x) => x.bad).length;
        h += fold(`<span class="tico">⚙</span><b>${__("{0} bước", [it.list.length])}</b>${bad ? ` <span class="errtext">${__("· {0} bị chặn", [bad])}</span>` : ''}<span class="ellipsis muted">· ${esc(last.name)} ${esc(last.detail)}</span>`,
          it.list.map((x) => `<div class="tool ${x.bad ? 'bad' : ''}"><span class="tname">${esc(x.name)}</span><span class="ellipsis">${esc(x.detail)}</span></div>`).join(''));
      } else if (it.k === 'changes' || it.k === 'reverted') {
        h += fold(`<span class="tico">✎</span><b>${it.k === 'changes' ? __("Agent đã đổi {0} file", [it.files.length + it.more]) : __("Đã hoàn tác {0} file", [it.files.length])}</b><span class="ellipsis muted">· ${esc(it.files.slice(0, 3).join(', '))}</span>`,
          it.files.map((f) => `<div class="tool"><span class="ellipsis mono">${esc(f)}</span></div>`).join('') + (it.more ? `<div class="tool muted">… +${it.more}</div>` : ''));
      } else if (it.k === 'error') h += `<div class="msg error cverr">${esc(it.text)}</div>`;
    }
    return h + '</section>';
  };
  // Dựng dần: 20 lượt đầu ngay, phần còn lại mỗi khung hình một nhóm. Tìm kiếm / mục lục cần thì dựng hết luôn.
  let done = 0, timer = null;
  const renderUpTo = (n) => {
    n = Math.min(n, turns.length);
    if (n <= done) return;
    let html = '';
    for (let i = done; i < n; i++) html += turnHtml(turns[i], i);
    doc.insertAdjacentHTML('beforeend', html);
    done = n;
  };
  const renderAll = () => { clearTimeout(timer); renderUpTo(turns.length); };
  const pump = () => { renderUpTo(done + 20); if (done < turns.length) timer = setTimeout(pump, 16); };
  renderUpTo(20);
  if (done < turns.length) timer = setTimeout(pump, 16);

  // Tìm: đánh dấu mọi chỗ khớp bằng <mark>, Enter/↓ tới kết quả sau, Shift+Enter/↑ về kết quả trước.
  let hits = [], hi = -1;
  const clearHits = () => {
    for (const m of doc.querySelectorAll('mark.cvhit')) m.replaceWith(document.createTextNode(m.textContent));
    doc.normalize();
    hits = []; hi = -1;
  };
  const goHit = (k) => {
    if (!hits.length) return;
    hits[hi]?.classList.remove('on');
    hi = (k + hits.length) % hits.length;
    const m = hits[hi];
    m.classList.add('on');
    for (let d = m.parentElement.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true;
    m.scrollIntoView({ block: 'center' });
    hitsEl.textContent = `${hi + 1}/${hits.length}`;
  };
  const search = (q) => {
    clearHits();
    q = q.trim();
    if (q.length < 2) { hitsEl.textContent = ''; return; }
    renderAll();
    const ql = q.toLocaleLowerCase();
    const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) {
      const s = n.nodeValue, low = s.toLocaleLowerCase();
      if (low.length !== s.length) continue;
      let i = low.indexOf(ql);
      if (i < 0) continue;
      const frag = document.createDocumentFragment();
      let pos = 0;
      while (i >= 0 && hits.length < 2000) {
        frag.append(s.slice(pos, i));
        const m = document.createElement('mark');
        m.className = 'cvhit';
        m.textContent = s.slice(i, i + q.length);
        frag.append(m);
        hits.push(m);
        pos = i + q.length;
        i = low.indexOf(ql, pos);
      }
      frag.append(s.slice(pos));
      n.replaceWith(frag);
      if (hits.length >= 2000) break;
    }
    hitsEl.textContent = hits.length ? '' : __("Không thấy");
    if (hits.length) goHit(0);
  };
  let qTimer = null;
  qIn.addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(() => search(qIn.value), 200); });
  qIn.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    clearTimeout(qTimer);
    if (!hits.length || hits[0].textContent.toLocaleLowerCase() !== qIn.value.trim().toLocaleLowerCase()) search(qIn.value);
    else goHit(hi + (e.shiftKey ? -1 : 1));
  });

  const fileName = () => `${slugify(chat.title, 60) || 'chat'}-${chat.id}.md`;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearTimeout(timer); clearTimeout(qTimer);
    document.body.classList.remove('cvopen');
    if (closeConvReader === close) closeConvReader = null;
    wrap.remove();
  };
  const close = () => {
    if (wrap.open) wrap.close();
    dispose();
  };
  wrap.addEventListener('close', dispose, { once: true });
  wrap.querySelectorAll('[data-cvclose]').forEach((button) => button.addEventListener('click', close));
  const onKey = (e) => {
    if (e.key === 'Escape' && e.target === qIn && qIn.value) { e.preventDefault(); qIn.value = ''; qIn.dispatchEvent(new Event('input')); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); qIn.focus(); qIn.select(); }
  };
  closeConvReader = close;
  wrap.onclick = (e) => {
    if (e.target === wrap || e.target.closest('[data-cvclose]')) { close(); return; }
    const go = e.target.closest('[data-cvgo]');
    if (go) {
      e.preventDefault();
      renderUpTo(+go.dataset.cvgo + 1);
      doc.querySelector(`#cv-t${+go.dataset.cvgo}`)?.scrollIntoView({ block: 'start' });
      return;
    }
    if (e.target.closest('[data-cvnext]')) { if (!hits.length) search(qIn.value); else goHit(hi + 1); return; }
    if (e.target.closest('[data-cvprev]')) { if (!hits.length) search(qIn.value); else goHit(hi - 1); return; }
    const tb = e.target.closest('[data-cvtoc]');
    if (tb) { rp.toc = !rp.toc; saveReaderPrefs(rp); $('#cvToc', wrap).hidden = !rp.toc; tb.setAttribute('aria-pressed', String(rp.toc)); return; }
    const c = e.target.closest('[data-cvcopy]');
    if (c) { navigator.clipboard.writeText(mdText).then(() => { c.textContent = __("Đã chép"); setTimeout(() => { c.textContent = __("Chép Markdown"); }, 1500); }, () => toast(__("Không chép được"))); return; }
    if (e.target.closest('[data-cvdown]')) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([mdText], { type: 'text/markdown;charset=utf-8' }));
      a.download = fileName();
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      return;
    }
    if (e.target.closest('[data-cvprint]')) { renderAll(); window.print(); }
  };
  wrap.addEventListener('keydown', onKey);
  document.body.classList.add('cvopen');
  mountDialog(wrap);
  scroller.scrollTop = 0;
  qIn.focus();
}

let closeHtmlViewer = null;
function openHtmlViewer(title, { url = '', rawPath = '' } = {}) {
  closeHtmlViewer?.();
  const wrap = document.createElement('dialog');
  wrap.className = 'editwin htmlwinwrap';
  wrap.setAttribute('aria-label', __("Xem HTML"));
  let mode = 'view', vp = 'full', bg = 'light';
  wrap.innerHTML = `<div class="win ewin htmlwin">
    <div class="titlebar"><span class="lights"><i data-hvclose title="${esc(__("Đóng"))}"></i><i></i><i></i></span><span class="wtitle mono">${esc(title)}</span><span class="small muted">HTML</span></div>
    <div class="wtool">
      <div class="seg" role="group" aria-label="${esc(__("Hiển thị"))}">
        <button type="button" class="small" data-hvmode="view" aria-pressed="true">${__("Xem trang")}</button>
        ${rawPath ? `<button type="button" class="small" data-hvmode="src" aria-pressed="false">${__("Xem mã")}</button>` : ''}
      </div>
      <div class="seg" id="hvVp" role="group" aria-label="${esc(__("Kích thước"))}">
        <button type="button" class="small" data-hvvp="full" aria-pressed="true">${__("Đầy đủ")}</button>
        <button type="button" class="small" data-hvvp="tablet" aria-pressed="false">${__("Máy tính bảng")}</button>
        <button type="button" class="small" data-hvvp="mobile" aria-pressed="false">${__("Điện thoại")}</button>
      </div>
      <div class="seg" id="hvBg">
        <button type="button" class="small" data-hvbg="light" aria-pressed="true">${__("Sáng")}</button>
        <button type="button" class="small" data-hvbg="dark" aria-pressed="false">${__("Tối")}</button>
      </div>
      <span class="grow"></span>
      <button type="button" class="small" data-hvreload>${__("Tải lại")}</button>
      ${url ? `<a class="small" href="${esc(url)}" target="_blank" rel="noopener">${__("Mở tab mới")}</a>` : ''}
      <button type="button" class="small" data-hvclose>${__("Đóng")}</button>
    </div>
    <div class="ebody hvbody" data-vp="full" data-bg="light" id="hvBody"></div>
  </div>`;
  const body = $('#hvBody', wrap);
  let srcCache = null;
  const paint = async () => {
    wrap.querySelectorAll('[data-hvmode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.hvmode === mode)));
    wrap.querySelectorAll('[data-hvvp]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.hvvp === vp)));
    wrap.querySelectorAll('[data-hvbg]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.hvbg === bg)));
    $('#hvVp', wrap).hidden = mode !== 'view';
    $('#hvBg', wrap).hidden = mode !== 'view';
    body.dataset.vp = vp;
    body.dataset.bg = bg;
    if (mode === 'view') {
      body.innerHTML = `<div class="hvstage"><iframe class="hvframe" sandbox="allow-scripts allow-popups allow-modals" src="${esc(url)}" title="${esc(title)}"></iframe></div>`;
    } else {
      if (srcCache === null) {
        body.innerHTML = `<div class="empty small">${__("Đang tải…")}</div>`;
        try { srcCache = (await (await fetch(rawUrl(rawPath))).text()).slice(0, 250000); }
        catch (err) { body.innerHTML = `<div class="empty err">${esc(err.message)}</div>`; return; }
      }
      body.innerHTML = `<div class="hvsrc"><div class="codeblk"><div class="codehd"><span class="codelang">html</span><div class="codeact"><button type="button" class="codebtn" data-wrapcode aria-pressed="false" title="${esc(__("Gói dòng"))}">↩</button><button type="button" class="codebtn" data-copycode title="${esc(__("Chép"))}">${__("Chép")}</button></div></div><pre data-lang="html"><code>${highlightCode(srcCache, 'html')}</code></pre></div></div>`;
    }
  };
  const close = () => wrap.close();
  wrap.addEventListener('close', () => { if (closeHtmlViewer === close) closeHtmlViewer = null; }, { once: true });
  closeHtmlViewer = close;
  wrap.onclick = (e) => {
    if (e.target === wrap || e.target.closest('[data-hvclose]')) { close(); return; }
    const m = e.target.closest('[data-hvmode]');
    if (m) { mode = m.dataset.hvmode; paint(); return; }
    const v = e.target.closest('[data-hvvp]');
    if (v) { vp = v.dataset.hvvp; body.dataset.vp = vp; wrap.querySelectorAll('[data-hvvp]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.hvvp === vp))); return; }
    const b = e.target.closest('[data-hvbg]');
    if (b) { bg = b.dataset.hvbg; body.dataset.bg = bg; wrap.querySelectorAll('[data-hvbg]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.hvbg === bg))); return; }
    if (e.target.closest('[data-hvreload]')) { srcCache = null; paint(); }
  };
  mountDialog(wrap);
  paint();
  wrap.querySelector('button[data-hvclose]')?.focus();
}

function fmtTime(ts) {
  const d = new Date(ts);
  return isNaN(d) ? ts : d.toLocaleString(LOCALE, { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

function ago(ts) {
  const s = (Date.now() - new Date(ts)) / 1000;
  if (!isFinite(s)) return '';
  if (s < 60) return __('vừa xong');
  const rtf = ago.rtf || (ago.rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' }));
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  return rtf.format(-Math.round(s / 86400), 'day');
}

// Nén ảnh trên máy trước khi gửi, để upload qua 4G yếu cho nhanh.
async function compressImage(file) {
  if (!file.type.startsWith('image/') || /heic|heif|gif/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}

function lightbox(src) {
  const lb = document.createElement('dialog');
  lb.className = 'lightbox';
  lb.setAttribute('aria-label', __("Ảnh ghi chép"));
  lb.innerHTML = `<button type="button" autofocus>${__("Đóng")}</button><img src="${esc(src)}" alt="${esc(__("Ảnh ghi chép"))}">`;
  lb.addEventListener('click', (event) => {
    if (event.target === lb || event.target.closest('img, button')) lb.close();
  });
  mountDialog(lb);
}

// ---------------- Tổng quan ----------------
// Icon nét mảnh, vẽ inline để không phải tải thư viện ngoài (nhẹ khi dùng 4G).
const ICON = {
  book: '<path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2z"/><path d="M4 19V5"/><path d="M8 7h7"/>',
  open: '<path d="M2 5h7a3 3 0 013 3v12a2 2 0 00-2-2H2z"/><path d="M22 5h-7a3 3 0 00-3 3v12a2 2 0 012-2h8z"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4"/><circle cx="9" cy="14" r="1"/><circle cx="15" cy="14" r="1"/>',
  server: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  pulse: '<path d="M3 12h4l3 7 4-14 3 7h4"/>',
  chat: '<path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  send: '<path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4z"/>',
  flask: '<path d="M9 3h6"/><path d="M10 3v6L4.5 18.5A1.7 1.7 0 006 21h12a1.7 1.7 0 001.5-2.5L14 9V3"/><path d="M7 15h10"/>',
  brain: '<path d="M9 4a3 3 0 00-3 3v.5A3 3 0 004 10.5 3 3 0 005 13a3 3 0 001 5.5A3 3 0 009 20h1V4z"/><path d="M15 4a3 3 0 013 3v.5a3 3 0 012 3 3 3 0 01-1 2.5 3 3 0 01-1 5.5A3 3 0 0115 20h-1V4z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
  share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 9.8"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>',
  drive: '<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M5 13l2.5-8h9L19 13"/><path d="M7 16.5h.01"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  board: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="10" rx="1.5"/><rect x="17" y="4" width="4" height="13" rx="1.5"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>',
  tag: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 01-2.8 0L3 13V3h10l7.6 7.6a2 2 0 010 2.8z"/><circle cx="8" cy="8" r="1.5"/>',
  plug: '<path d="M9 2v5M15 2v5"/><path d="M6 7h12v4a6 6 0 01-12 0z"/><path d="M12 17v5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0116 0"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M10.8 12.2L21 2M17 6l3 3M15 8l2 2"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20.5 14.5A8.5 8.5 0 019.5 3.5a8.5 8.5 0 1011 11z"/>',
  clip: '<path d="M21 11.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l8.6-8.6a3.7 3.7 0 015.2 5.2l-8.6 8.6a1.8 1.8 0 01-2.6-2.6l7.9-7.9"/>',
  file: '<path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8z"/><path d="M14 3v5h5"/>',
};
const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[n] || ''}</svg>`;
// File đính kèm trong chat: tên lưu là <16 hex>-<tên gốc>.
const fileOrig = (n) => String(n).replace(/^[a-f0-9]{16}-/, '');
const fileChips = (chatId, names) => (names || []).length ? `<div class="mfiles">${names.map((n) => `<a class="mfile" href="/api/chats/${esc(chatId)}/files/${encodeURIComponent(n)}" download title="${esc(__("Tải file đính kèm"))}">${icon('file')}<span>${esc(fileOrig(n))}</span></a>`).join('')}</div>` : '';
const gb = (b) => (b / 1073741824 >= 1000 ? `${(b / 1099511627776).toFixed(2)} TB` : `${(b / 1073741824).toFixed(1)} GB`);
const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);
const bar = (p, warn = 80) => `<div class="bar"><i style="width:${p}%" class="${p >= warn ? 'hot' : ''}"></i></div>`;

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? __("Khuya rồi") : h < 11 ? __("Chào buổi sáng") : h < 14 ? __("Chào buổi trưa") : h < 18 ? __("Chào buổi chiều") : __("Chào buổi tối");
}

// Icon cho menu bên trái (chèn một lần).
const NAV_ICON = { home: 'grid', library: 'book', research: 'flask', chat: 'chat', tasks: 'board', gpu: 'chip', files: 'folder', memory: 'brain', shares: 'share', plugins: 'chip', connections: 'plug', settings: 'gear' };
function navIcons() {
  document.querySelectorAll('.top nav [data-nav]').forEach((a) => {
    if (!a.querySelector('.ic') && NAV_ICON[a.dataset.nav]) a.insertAdjacentHTML('afterbegin', icon(NAV_ICON[a.dataset.nav]));
  });
}

async function renderOverview() {
  const live = alive();
  view.innerHTML = `<section class="hero"><div class="hero-loading" aria-hidden="true"></div><div class="hero-meta-loading" aria-hidden="true"></div></section>
    <div id="ovFirstRun"></div><div id="ovAsk">${ui.loading()}</div><div id="ovAttention"></div>
    <div id="ovMetrics" aria-hidden="true"><section class="kpis">${'<div class="tile kpi kpi-loading"></div>'.repeat(4)}</section></div>`;
  const send = firstMessage(api);
  const attBox = $('#ovAttention');
  let generation = 0, reviewGeneration = 0, draft = '';
  let reviewHtml = attentionTile(ovLast.att?.items.length ? ovLast.att.items : undefined);
  attBox.innerHTML = reviewHtml;
  const reviews = async () => {
    const seq = ++reviewGeneration;
    let result;
    try {
      result = await api('/api/attention');
      for (const it of result.items) { it.title = trServer(it.title); it.sub = trServer(it.sub); }
    } catch { result = null; }
    if (!live() || seq !== reviewGeneration) return;
    if (result) ovLast.att = { ...result, checked: Date.now() };
    const cached = ovLast.att;
    const warning = result ? '' : ui.empty(__("Không kiểm tra được việc đang chờ.") + (cached ? ' ' + __("Cập nhật lần cuối: {0}", [fmtTime(cached.checked)]) : ''),
      `<button class="small" data-att-retry>${__("Thử lại")}</button>`);
    const html = warning + (result || cached?.items.length ? attentionTile(cached.items) : '');
    if (html === reviewHtml) return;
    reviewHtml = html;
    const focused = attBox.contains(document.activeElement) && document.activeElement;
    attBox.innerHTML = html;
    if (focused) {
      const actions = [...attBox.querySelectorAll('a,button')];
      const next = actions.find((el) => el.outerHTML === focused.outerHTML) || actions[0] || attBox;
      next.focus({ preventScroll: true });
    }
  };
  attBox.tabIndex = -1;
  attBox.onclick = async (e) => {
    if (e.target.closest('[data-att-retry]')) { reviews(); return; }
    if (!e.target.closest('[data-att-inbox]')) return;
    const pick = await agentPickDialog({ title: MODEL_T.processInbox, okLabel: MODEL_T.runAgent });
    if (!pick || !live()) return;
    try { const r = await api('/api/inbox/process', { method: 'POST', json: pick }); if (live()) location.hash = `#/chat/${r.task}`; } catch (err) { toast(err.message); }
  };
  const draw = async () => {
    const seq = ++generation;
    const current = () => live() && seq === generation;
    reviews();
    const useP = api('/api/usage').catch(() => null);
    let o;
    try { o = await api('/api/overview'); }
    catch (err) {
      if (current() && !$('#ovMetrics .kh')) {
        $('#ovAsk').innerHTML = ui.empty(err.message, `<button class="small">${__("Thử lại")}</button>`);
        $('#ovAsk button').onclick = draw;
        $('#ovMetrics').replaceChildren();
      }
      return;
    }
    if (!current()) return;
    const use = ovLast.use;
    renderFirstRun($('#ovFirstRun'), o, { prefs: appearance.value(), save: saveAppearance, __, esc });
    const P = o.papers;
    const agentsOn = o.agents.filter((a) => a.available);
    const runningJobs = o.agents.reduce((n, a) => n + a.running, 0);
    const days = Math.floor(o.uptime / 86400);
    const cpu = pct(o.load, o.cores);
    const hero = $('.hero');
    hero.innerHTML = `<h1>${esc(greeting() + (o.ownerName ? ', ' + o.ownerName : '') + '.')}</h1><p class="muted">${esc([new Date().toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' }), o.host, __("{0} ngày hoạt động", [days])].join(' · '))}</p>`;
    const dashboard = `
      <section class="kpis">
        <a class="tile kpi" href="#/library"><div class="kh">${icon('book')}${__("Thư viện")}</div>${__("<b>{0} paper</b>{1}<small>{2} đã đọc · {3} đang đọc · {4} chưa đọc</small>", [P.total, bar(pct(P.done, P.total), 101), P.done, P.reading, P.todo])}</a>
        <div class="tile kpi"><div class="kh">${icon('drive')}${__("Ổ dữ liệu")}</div>${__("<b>{0} / {1}</b>{2}<small>{3}% đã dùng</small>", [gb(o.disk.used), gb(o.disk.total), bar(pct(o.disk.used, o.disk.total), 85), pct(o.disk.used, o.disk.total)])}</div>
        ${(() => { const g = o.gpu.state === 'ok' && o.gpu.gpus.length ? o.gpu.gpus : null;
          if (!g) return `<div class="tile kpi"><div class="kh">${icon('chip')}RAM</div>${__("<b>{0} / {1}</b>{2}<small>CPU {3}% · {4} luồng</small>", [gb(o.mem.used), gb(o.mem.total), bar(pct(o.mem.used, o.mem.total)), cpu, o.cores])}</div>`;
          const used = g.reduce((n, x) => n + x.used, 0), total = g.reduce((n, x) => n + x.total, 0);
          return `<div class="tile kpi"><div class="kh">${icon('chip')}GPU</div><b>${(used / 1024).toFixed(0)} / ${(total / 1024).toFixed(0)} GB</b>${bar(pct(used, total))}<small>${g.length} ${__("GPU · tải")} ${Math.round(g.reduce((n, x) => n + x.util, 0) / g.length)}%</small></div>`; })()}
        <a class="tile kpi" href="#/chat"><div class="kh">${icon('bot')}${__("Agent")}</div><b>${agentsOn.length} / ${o.agents.length}</b>${bar(pct(agentsOn.length, o.agents.length || 1), 101)}<small>${runningJobs ? `${runningJobs} ${__("việc đang chạy")}` : __("Đang rảnh")}</small></a>
      </section>

      <p class="small"><a href="#/background">${__("Hoạt động nền")} →</a></p>
      <section class="bento">
        <div class="span2 stack">
        ${researchTile(o.research)}
        <div class="tile">
          <h3>${icon('open')} ${__("Đang đọc")}</h3>
          ${P.current.length ? P.current.map((p) => {
            const t = p.progress?.total; const pg = p.progress?.page || 0;
            return `<a class="readrow" href="#/p/${encodeURIComponent(p.slug)}">
              <span class="grow ellipsis">${p.star ? '<span class="starmini">★</span> ' : ''}${esc(p.title)}</span>
              <span class="small muted">${t ? __("tr. {0}/{1}", [pg, t]) : pg ? __("tr. {0}", [pg]) : ''}</span>
              ${bar(t ? pct(pg, t) : 0, 101)}
            </a>`; }).join('') : __("<p class=\"muted small\">Chưa có paper đang đọc. <a href=\"#/library\">Mở thư viện</a></p>")}
        </div>

          <div class="pair">
        <div class="tile">
          <h3>${icon('book')} ${__("Mới thêm")}</h3>
          ${P.recent.length ? P.recent.map((p) => `<a class="line" href="#/p/${encodeURIComponent(p.slug)}"><span class="grow ellipsis">${esc(p.title)}</span><span class="st ${p.status}">${STATUS[p.status] || ''}</span></a>`).join('') : __("<p class=\"muted small\">Thư viện trống.</p>")}
          <a class="small more" href="#/library">${icon('plus')} ${__("Thêm paper")}</a>
        </div>

        <div class="tile">
          <h3>${icon('chat')} ${__("Chat gần đây")}</h3>
          ${o.chats.length ? o.chats.map((c) => `<a class="line" href="#/chat/${c.id}"><span class="dot ${c.running ? 'run' : ''}"></span><span class="grow ellipsis">${esc(c.title)}</span><span class="small muted">${ago(c.updated)}</span></a>`).join('') : __("<p class=\"muted small\">Chưa có cuộc trò chuyện.</p>")}
        </div>

          </div>
        </div>

        ${usageTile(use)}
        <div class="tile">
          <h3>${icon('server')} ${__("Hạ tầng")}</h3>
          <div class="meter"><span>CPU</span><span class="small muted">${cpu}${__("% · {0} luồng", [o.cores])}</span>${bar(cpu)}</div>
          <div class="meter"><span>RAM</span><span class="small muted">${gb(o.mem.used)} / ${gb(o.mem.total)}</span>${bar(pct(o.mem.used, o.mem.total))}</div>
          <div class="meter"><span>${__("Ổ dữ liệu")}</span><span class="small muted">${gb(o.disk.used)} / ${gb(o.disk.total)}</span>${bar(pct(o.disk.used, o.disk.total), 85)}</div>
          ${o.gpu.state === 'ok' ? o.gpu.gpus.map((g) => `<div class="meter"><span class="ellipsis">${esc(g.name)}</span><span class="small muted">${g.util}% · ${(g.used / 1024).toFixed(1)}/${(g.total / 1024).toFixed(0)} GB · ${g.temp}°C</span>${bar(pct(g.used, g.total))}</div>`).join('')
            : o.gpu.state === 'error' ? `<p class="warnline small">GPU: ${esc(trServer(o.gpu.message))}</p>` : ''}
        </div>

        <div class="tile">
          <h3>${icon('pulse')} ${__("Dịch vụ")}</h3>
          ${o.services.map((s) => `<div class="svc">${icon('server')}<span class="grow"><b>${esc(s.name)}</b></span><span class="sv ${s.ok ? 'ok' : 'bad'}" title="${s.ok ? __("đang chạy") : __("lỗi")}">${icon(s.ok ? 'check' : 'alert')}</span></div>`).join('')}
          <h3 style="margin-top:14px">${icon('bot')} ${__("Agent")}</h3>
          ${o.agents.map((a) => `<div class="svc">${icon('bot')}<span class="grow"><b>${esc(a.label)}</b><br><span class="small muted">${a.running ? __("đang làm") : a.available ? __("sẵn sàng") : __("chưa cài")}</span></span><span class="sv ${a.running ? 'run' : a.available ? 'ok' : 'bad'}">${a.running ? '<span class="dot run"></span>' : icon(a.available ? 'check' : 'alert')}</span></div>`).join('')}
        </div>


        <div class="tile span4">
          <h3>${icon('pulse')} ${__("Hoạt động")}</h3>
          ${o.activity.map((a) => `<div class="actline"><span class="small muted">${ago(a.ts)}</span><span class="who">${esc(a.who === 'Bạn' ? __(a.who) : a.who)}</span><span class="grow ellipsis" title="${esc(trServer(a.msg))}">${esc(trServer(a.msg))}</span></div>`).join('') || __("<p class=\"muted small\">Chưa có.</p>")}
          <a class="small more" href="#/activity">${__("Xem tất cả")}</a>
        </div>

      </section>
    `;
    const metrics = $('#ovMetrics');
    metrics.removeAttribute('aria-hidden');
    if (!metrics.contains(document.activeElement)) metrics.innerHTML = dashboard;
    useP.then((result) => {
      if (!current()) return;
      if (result) ovLast.use = result;
      const tile = $('#usage');
      if (tile && !tile.contains(document.activeElement)) tile.outerHTML = usageTile(result || ovLast.use || null);
    });
    const askBox = $('#ovAsk');
    if (!agentsOn.length) {
      if ($('#askText')) draft = $('#askText').value;
      if (!askBox.querySelector('a[href="#/connections"]')) askBox.innerHTML = ui.empty(__("Chưa có agent sẵn sàng."), `<a href="#/connections">${__("Kết nối agent")}</a><a href="#/library?add=1">${__("Thêm paper")}</a>`);
      return;
    }
    if (askBox.querySelector('form')) {
      const select = $('#askAgent'), old = select.value;
      if (JSON.stringify([...select.options].map((o) => [o.value, o.label])) !== JSON.stringify(agentsOn.map((a) => [a.id, a.label]))) {
        select.replaceChildren(...agentsOn.map((a) => new Option(a.label, a.id)));
        if (agentsOn.some((a) => a.id === old)) select.value = old;
        else select.dispatchEvent(new Event('change'));
      }
      return;
    }
    askBox.innerHTML = `<form id="ask" class="ask askbar">
        ${icon('bot')}
        <input id="askText" aria-label="${esc(__("Nhờ agent"))}" placeholder="${esc(__("Nhờ agent"))}…" autocomplete="off">
        <select id="askAgent" class="small" aria-label="${esc(__("Chọn agent"))}">${agentsOn.map((a) => `<option value="${esc(a.id)}">${esc(a.label)}</option>`).join('')}</select>
        <button id="askOptions" class="small ghost" type="button" aria-expanded="false" aria-controls="askPicks">${__("Tùy chọn")}</button>
        <div id="askPicks">
        <select id="askModel" class="small modelsel" aria-label="${MODEL_T.model}"></select>
        <select id="askEffort" class="small modelsel" aria-label="${MODEL_T.effort}" hidden></select></div>
        <button type="submit" class="primary" aria-label="${esc(__("Gửi"))}">${icon('send')}</button>
      </form>`;
    $('#askText').value = draft;
    const options = $('#askOptions');
    options.onclick = () => options.setAttribute('aria-expanded', String(options.getAttribute('aria-expanded') !== 'true'));
    const initAskAgent = preferredAgent(agentsOn.map((a) => [a.id, a]));
    $('#askAgent').value = initAskAgent;
    const askPick = bindModelPicker($('#askModel'), $('#askEffort'));
    const agentSelect = $('#askAgent'), submit = $('#ask [type=submit]');
    let submitting = false;
    const loadPick = async () => {
      submit.disabled = true;
      const agent = agentSelect.value;
      await askPick.load(agent, preferredModelFor(agent));
      if (agent === agentSelect.value) submit.disabled = submitting;
    };
    agentSelect.onchange = loadPick;
    loadPick();
    $('#ask').onsubmit = async (e) => {
      e.preventDefault();
      const text = $('#askText').value.trim();
      if (!text) return $('#askText').focus();
      try {
        const pick = { agent: $('#askAgent').value, ...askPick.value() };
        saveAgentPick(pick);
        if (submit.disabled) return;
        submitting = submit.disabled = true;
        try {
          const id = await send(pick, text);
          if (id && live()) location.hash = `#/chat/${id}`;
        } finally { submitting = false; submit.disabled = $('#askModel')?.disabled || false; }
      } catch (err) { toast(err.message); }
    };
  };
  await draw();
  if (!live()) return;
  const t = every(draw, 30000);
  cleanup.push(() => clearInterval(t));
}

const ATT_ICON = { question: 'chat', blocker: 'alert', review: 'pen', error: 'alert', memory: 'brain', plugin: 'chip', draft: 'pen', inbox: 'folder', research: 'flask', quota: 'pulse', spend: 'plug', routine: 'clock', comment: 'chat' };
const ovLast = { att: undefined, use: undefined };
function attentionTile(items) {
  if (items == null) return `<div class="tile span4 attn calm shell-loading" role="status" id="attn"><span class="grow small muted">${__("Đang kiểm tra việc cần xử lý…")}</span></div>`;
  if (!items?.length) return `<div class="tile span4 attn calm" id="attn">${icon('check')}<span class="grow"><b>${__("Không có gì chờ bạn.")}</b> <span class="small muted">${__("Câu hỏi của researcher, việc agent cần xem, đề xuất chờ duyệt sẽ hiện ở đây.")}</span></span></div>`;
  const act = items.filter((i) => i.level === 'act').length;
  return `<div class="tile span4 attn" id="attn">
    <h3>${icon('alert')} ${__("Đang chờ bạn")} <span class="small muted">${act ? __("{0} việc cần bạn", [act]) : ''}</span></h3>
    <div class="attlist">${items.slice(0, 12).map((i) => `<div class="attit lv-${i.level}">
      <span class="attic">${icon(ATT_ICON[i.kind] || 'alert')}</span>
      <a class="grow" href="${esc(i.href)}"><b class="clamp2" title="${esc(i.title)}">${esc(i.title)}</b>${i.sub ? `<span class="small muted clamp2">${esc(i.sub)}</span>` : ''}</a>
      ${i.action === 'inbox' ? __("<button class=\"small\" data-att-inbox>Nhờ agent xử lý</button>") : i.limit ? `<a class="small" href="#/chat/${esc(i.chat)}">${__("⇄ Bàn giao")}</a>` : ''}
    </div>`).join('')}</div>
    ${items.length > 12 ? `<p class="small muted">${__("và {0} mục khác", [items.length - 12])}</p>` : ''}
  </div>`;
}

// ---------------- Quota agent ----------------
const usd = (v) => (v >= 1 ? `$${v.toFixed(2)}` : v >= 0.01 ? `$${v.toFixed(3)}` : v > 0 ? '<$0.01' : '$0');
const usageText = (ev) => [ev.reported === false ? __("Nhà cung cấp không báo mức sử dụng") : '', ev.input || ev.output ? `↑${ktok((ev.input || 0) + (ev.cacheWrite || 0))} ↓${ktok(ev.output || 0)}` : '', ev.usd != null ? `${ev.est ? '≈' : ''}${usd(ev.usd)}` : ''].filter(Boolean).join(' · ');
const usageTitle = (ev) => [ev.reported === false ? __("Nhà cung cấp không báo mức sử dụng") : __("Token vào {0}, ra {1}", [ev.input || 0, ev.output || 0]), ev.cacheRead ? __("đọc cache {0}", [ev.cacheRead]) : '', ev.usd != null && ev.est ? __("Chi phí tương đương giá API; với gói Pro/Max không bị trừ tiền") : ''].filter(Boolean).join(' · ');
const ktok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n));
const whenTime = (t) => { const d = new Date(t); const same = d.toDateString() === new Date().toDateString(); return d.toLocaleString(LOCALE, same ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'short', hour: '2-digit', minute: '2-digit' }); };
// Quota hiển thị theo phần CÒN LẠI (giống Codex, Antigravity): khung đã qua giờ reset coi như còn 100%.
const leftPct = (w) => (w ? (w.stale ? 100 : Math.max(0, Math.min(100, Math.round(100 - w.usedPercent)))) : null);
// Khung nào còn ít nhất mới là giới hạn thật (tuần còn 2% thì 5 giờ còn 100% cũng không dùng được bao nhiêu).
function bindingNote(ws) {
  const xs = ws.filter(([, w]) => w).map(([label, w]) => [label, leftPct(w)]);
  if (xs.length < 2) return '';
  const lo = xs.reduce((a, b) => (b[1] < a[1] ? b : a));
  if (lo[1] > 25 || xs.every((x) => x[1] === lo[1])) return '';
  return `<p class="small ${lo[1] <= 10 ? 'errtext' : 'muted'}" style="margin:2px 0 0">${__("Thực tế chỉ còn {0}%: bị giới hạn bởi quota {1}.", [lo[1], lo[0]])}</p>`;
}
// Gợi ý ngắn cho menu bàn giao: còn bao nhiêu quota.
function usageHint(a) {
  const u = a.usage;
  if ((a.kind === 'codex' || a.kind === 'claude') && u?.limits?.primary) {
    const rp = leftPct(u.limits.primary), rs = leftPct(u.limits.secondary);
    return { text: `${__("còn: 5 giờ {0}% · tuần {1}%", [rp ?? 100, rs ?? 100])}`, warn: Math.min(rp ?? 100, rs ?? 100) <= 10 };
  }
  if (a.kind === 'claude' && u?.available) return { text: u.block ? `${__("khung 5 giờ {0} token, hết lúc", [ktok(u.block.tokens)])} ${whenTime(u.block.end)}` : __("khung 5 giờ chưa dùng"), warn: false };
  if (a.hub?.lastLimit && Date.now() - Date.parse(a.hub.lastLimit) < 5 * 3600e3) return { text: `${__("báo hết quota lúc")} ${whenTime(a.hub.lastLimit)}`, warn: true };
  return null;
}
// Cột theo ngày (7 ngày), một chuỗi nên không cần chú giải; mỗi cột có tooltip số liệu.
function dayBars(days) {
  const max = Math.max(...days.map((d) => d.tokens), 1);
  return `<div class="ubars" role="img" aria-label="${esc(__("Token 7 ngày"))}: ${days.map((d) => `${d.date.slice(5)} ${ktok(d.tokens)}`).join(', ')}">${days.map((d) => `<span class="ub" title="${esc(d.date.slice(5).split('-').reverse().join('/'))}: ${__("{0} token", [ktok(d.tokens)])}"><i style="height:${d.tokens ? Math.max(6, Math.round(d.tokens / max * 100)) : 0}%"></i></span>`).join('')}</div>`;
}
// Bật % quota cho Claude (status line), dùng chung cho mọi nơi vẽ thẻ quota.
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-slon]'); if (!b) return;
  b.disabled = true;
  try { await api('/api/usage/claude-statusline', { method: 'POST', json: { agent: b.dataset.slon } }); toast(__("Đã bật. Khởi động lại Claude Code; % quota hiện sau câu trả lời kế tiếp.")); route(); }
  catch (x) { toast(x.message); b.disabled = false; }
});
function usageTile(use) {
  if (use === undefined) return `<div class="tile span2 usage" id="usage"><h3>${icon('pulse')} ${__("Hạn mức agent")}</h3><p class="small muted">${__("Đang tải…")}</p></div>`;
  if (!use?.agents?.length) return '<div id="usage" hidden></div>';
  const meter = (label, w) => {
    if (!w) return '';
    const r = leftPct(w);
    return `<div class="meter"><span>${label}</span><span class="small ${r <= 10 ? 'errtext' : 'muted'}">${__("còn {0}%", [r])}${w.resetsAt && !w.stale ? ` · ${__("đặt lại lúc {0}", [whenTime(w.resetsAt)])}` : w.stale ? __(" · đã reset") : ''}</span><div class="bar"><i style="width:${r}%" class="${r <= 20 ? 'hot' : ''}"></i></div></div>`;
  };
  const rows = use.agents.filter((a) => a.installed).map((a) => {
    const u = a.usage || {};
    const hub = `${a.hub.day} ${__("lần qua Hub hôm nay")}${a.hub.lastLimit ? ` ${__("· hết quota gần nhất")} ${whenTime(a.hub.lastLimit)}` : ''}`;
    let body = '';
    if (a.kind === 'codex' && u.available) {
      body = u.limits ? `${meter(__("5 giờ"), u.limits.primary)}${meter(__("Tuần"), u.limits.secondary)}${bindingNote([[__("tuần"), u.limits.secondary], [__("5 giờ"), u.limits.primary]])}` : __("<p class=\"small muted\">Chưa có số liệu giới hạn.</p>");
      body += `<div class="row small muted"><span class="grow">${__("24 giờ {0} · 7 ngày {1} token", [ktok(u.day), ktok(u.week)])}${u.limits?.plan ? ` ${__("· gói")} ${esc(u.limits.plan)}` : ''}</span>${dayBars(u.days)}</div>`;
    } else if (a.kind === 'claude' && (u.available || u.limits || u.statusline)) {
      body = u.limits ? `${meter(__("5 giờ"), u.limits.primary)}${meter(__("7 ngày"), u.limits.secondary)}${u.limits.spend ? meter(__("Hạn mức chi"), u.limits.spend) : ''}${bindingNote([[__("7 ngày"), u.limits.secondary], [__("5 giờ"), u.limits.primary]])}`
        : u.statusline?.installed ? `<p class="small muted" style="margin:2px 0">${__("Đã bật ghi % quota; số liệu hiện sau câu trả lời kế tiếp trong Claude Code (VS Code hoặc terminal).")}</p>`
        : isOwner() ? `<p class="small muted row" style="margin:2px 0"><span class="grow">${__("Claude chỉ báo % quota cho status line.")}</span><button type="button" class="small" data-slon="${esc(a.id)}" title="${esc(__("Thêm status line của Wishbench vào settings.json của tài khoản này (status line cũ vẫn chạy). Tắt lại được bất cứ lúc nào."))}">${__("Bật % quota")}</button></p>` : '';
      if (u.available) body += `<div class="row small"><span class="grow">${u.block ? `${__("Khung 5 giờ: <b>{0}</b> token · {1} lượt · hết khung", [ktok(u.block.tokens), u.block.messages])} ${whenTime(u.block.end)}` : __("<span class=\"muted\">Khung 5 giờ hiện chưa dùng</span>")}</span></div>
        <div class="row small muted"><span class="grow">${__("24 giờ {0} · 7 ngày", [ktok(u.day)])} ${ktok(u.week)}${u.models[0] ? ` ${__("· chủ yếu")} ${esc(u.models[0].model.replace(/^claude-/, ''))}` : ''}</span>${dayBars(u.days)}</div>`;
    } else if (a.kind === 'agy' && u.windows?.length) {
      body = u.windows.slice(0, 6).map((w) => meter(esc(w.label), w)).join('') + bindingNote(u.windows.slice(0, 6).map((w) => [w.label, w]));
    } else if (a.kind === 'agy' && u.error && !u.missing) {
      body = `<p class="small muted" style="margin:2px 0">agy usage: ${esc(u.error)}</p>`;
    } else return { nodata: a };
    const q = a.hub?.quota;
    if (q && (!q.resetsAt || Date.parse(q.resetsAt) > Date.now())) body += `<p class="small errtext" style="margin:4px 0 0">${q.status === 'rejected' ? __("Đã hết quota") : __("Sắp hết quota")}${q.util != null ? ` (${__("còn {0}%", [Math.max(0, 100 - q.util)])})` : ''}${q.resetsAt ? ` · ${__("đặt lại lúc {0}", [whenTime(q.resetsAt)])}` : ''}</p>`;
    return `<div class="urow" data-agent="${esc(a.id)}"><div class="row"><b class="grow">${esc(a.label)}</b><span class="small muted">${esc(hub)}</span></div>${body}</div>`;
  });
  // Tài khoản không có số liệu gom vào một dòng (đỡ dài trên điện thoại).
  const none = rows.filter((r) => typeof r === 'object').map((r) => r.nodata);
  const html = rows.filter((r) => typeof r === 'string').join('')
    + (none.length ? `<div class="urow"><p class="small muted" style="margin:0">${__("Không có số liệu quota cục bộ:")} ${none.map((a) => `${esc(a.label)}${a.hub.day ? ` (${a.hub.day} ${__("lần qua Hub hôm nay")})` : ''}`).join(', ')}</p></div>` : '');
  return `<div class="tile span2 usage" id="usage"><h3>${icon('pulse')} ${__("Hạn mức agent")}</h3>${html}<p class="small faint" style="margin:6px 0 0">${__("Codex ghi % giới hạn trong log; Claude Code báo % qua status line của Wishbench; Antigravity đọc từ agy usage --json. Số token tính từ log cục bộ.")}</p></div>`;
}

// Diff dạng unified của git (do server tạo) → cùng kiểu hiển thị với diffHtml.
// Diff theo từng đoạn: mỗi đoạn có nút hoàn tác riêng (đoạn khác giữ nguyên).
const HUNK_ST = { present: '', reverted: __("đã hoàn tác"), changed: __("đã sửa sau lần chạy"), unknown: '' };
function hunksHtml(hunks, canUndo) {
  let add = 0, del = 0;
  const body = hunks.map((h) => {
    const r = diffRows(h.text);
    add += r.add; del += r.del;
    return `<div class="hunk ${h.state}" data-h="${h.i}">${r.html.replace('</div>', `${h.state === 'present' && canUndo ? `<button type="button" class="small hundo" data-hundo="${h.i}" title="${esc(__("Đưa riêng đoạn này về như trước lần chạy; các đoạn khác giữ nguyên"))}">${icon('undo')} ${__("Hoàn tác đoạn")}</button>` : HUNK_ST[h.state] ? `<span class="small muted hst">${HUNK_ST[h.state]}</span>` : ''}</div>`)}</div>`;
  }).join('');
  return `<div class="small" style="margin-bottom:6px"><span class="oktext">+${add}</span> <span class="errtext">−${del}</span> · ${__("{0} đoạn", [hunks.length])}</div><div class="diff">${body}</div>`;
}
function patchHtml(patch) {
  if (!patch.trim()) return __("<p class=\"small muted\">Không có thay đổi văn bản (file nhị phân hoặc chỉ đổi quyền).</p>");
  const r = diffRows(patch);
  return `<div class="small" style="margin-bottom:6px"><span class="oktext">+${r.add}</span> <span class="errtext">−${r.del}</span></div><div class="diff">${r.html}</div>`;
}
function diffRows(patch) {
  let html = '', na = 0, nb = 0, add = 0, del = 0;
  for (const line of patch.split('\n')) {
    const h = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)/.exec(line);
    if (h) { na = +h[1]; nb = +h[2]; html += `<div class="dl skip"><span>${__("dòng")} ${na}${h[3] ? ` · ${esc(h[3].trim())}` : ''}</span></div>`; continue; }
    if (/^(diff --git|index |--- |\+\+\+ |new file|deleted file|similarity|rename |old mode|new mode)/.test(line)) continue;
    if (line.startsWith('Binary files')) { html += `<div class="dl skip">${__("File nhị phân")}</div>`; continue; }
    if (line.startsWith('\\') || line === '') continue;
    const sg = line[0] || ' ', tx = line.slice(1);
    if (sg === '+') { add++; html += `<div class="dl add"><span class="ln"></span><span class="ln">${nb++}</span><span class="sg">+</span><span class="tx">${esc(tx) || ' '}</span></div>`; }
    else if (sg === '-') { del++; html += `<div class="dl del"><span class="ln">${na++}</span><span class="ln"></span><span class="sg">-</span><span class="tx">${esc(tx) || ' '}</span></div>`; }
    else if (sg === ' ') html += `<div class="dl"><span class="ln">${na++}</span><span class="ln">${nb++}</span><span class="sg"></span><span class="tx">${esc(tx) || ' '}</span></div>`;
    else if (line.startsWith('…')) html += `<div class="dl skip">${esc(line)}</div>`;
  }
  return { html, add, del };
}

// ---------------- Việc agent (bảng việc) ----------------
const COLS = [['running', __("Đang chạy"), __("Agent đang làm")], ['review', __("Cần xem"), __("Đã sửa file, chờ bạn xem diff")], ['error', __("Lỗi / dừng"), __("Lần chạy cuối báo lỗi")], ['done', __("Xong"), __("30 ngày qua")]];
const BOARD_SPLITS = [[4], [3, 1], [1, 3], [2, 2], [2, 1, 1], [1, 2, 1], [1, 1, 2], [1, 1, 1, 1]];
const BOARD_SPANS = {
  1: [[12]],
  2: [[6, 6], [8, 4], [4, 8], [9, 3], [3, 9]],
  3: [[4, 4, 4], [6, 3, 3], [3, 6, 3], [3, 3, 6]],
  4: [[3, 3, 3, 3]],
};
const BOARD_PERMS = (() => {
  const out = [];
  const go = (cur, rest) => {
    if (!rest.length) { out.push(cur); return; }
    for (let i = 0; i < rest.length; i++) go([...cur, rest[i]], rest.filter((_, j) => j !== i));
  };
  go([], [0, 1, 2, 3]);
  return out;
})();

// Sắp xếp động 4 cột trên lưới 12 ô để tránh 1 cột ngắn cạnh 1 cột siêu dài:
// cột nhiều việc tự mở rộng bề ngang (thẻ xếp nhiều cột bên trong), cột trống/thu gọn gom gọn lại.
function layoutBoard(b, collapsed) {
  const info = COLS.map(([k], idx) => ({ idx, k, count: (b[k] || []).length, collapsed: !!collapsed[k] }));
  const cpr = (sp) => (sp >= 12 ? 4 : sp >= 9 ? 3 : sp >= 6 ? 2 : 1);
  const colH = (it, sp) => (it.collapsed ? 0.45 : !it.count ? 0.65 : 0.6 + Math.ceil(it.count / cpr(sp)));
  const bestRow = (row) => {
    let best = null;
    for (const spans of BOARD_SPANS[row.length]) {
      let maxH = 0, waste = 0, underfill = 0;
      const hs = row.map((it, j) => { const h = colH(it, spans[j]); if (h > maxH) maxH = h; return h; });
      for (let j = 0; j < row.length; j++) {
        const it = row[j], sp = spans[j], cap = cpr(sp);
        waste += (maxH - hs[j]) * (sp / 12);
        if (it.collapsed || !it.count) {
          if (row.length === 1) underfill += 1.4;
          else if (sp > 6) underfill += 0.6;
        } else if (it.count < cap) {
          underfill += 0.75 * (cap - it.count);
        }
      }
      const cost = waste * 1.15 + maxH * 0.52 + underfill + 0.28;
      if (!best || cost < best.cost) best = { cost, spans };
    }
    return best;
  };
  let best = null;
  for (const perm of BOARD_PERMS) {
    const seq = perm.map((i) => info[i]);
    let inv = 0;
    for (let i = 0; i < seq.length; i++) {
      for (let j = i + 1; j < seq.length; j++) {
        if (seq[i].idx > seq[j].idx) {
          const bothActive = !seq[i].collapsed && seq[i].count > 0 && !seq[j].collapsed && seq[j].count > 0;
          inv += bothActive ? 0.35 : 0.06;
        }
      }
    }
    for (const split of BOARD_SPLITS) {
      let cost = inv, pos = 0;
      const plan = [];
      for (const n of split) {
        const row = seq.slice(pos, pos + n);
        pos += n;
        const r = bestRow(row);
        cost += r.cost;
        for (let j = 0; j < row.length; j++) plan.push({ col: COLS[row[j].idx], span: r.spans[j] });
      }
      if (!best || cost < best.cost) best = { cost, plan };
    }
  }
  return best.plan;
}

async function renderTasks() {
  view.innerHTML = __("<div class=\"empty\">Đang tải…</div>");
  const live = alive();
  const TASKS_PAGE = 20;
  let ui = { compact: false, collapsed: {} };
  try {
    const saved = JSON.parse(localStorage.getItem('tasks.ui') || '{}');
    ui = { compact: !!saved.compact, collapsed: saved.collapsed && typeof saved.collapsed === 'object' ? saved.collapsed : {} };
  } catch {}
  ui.more = {}; // số thẻ đang hiện mỗi cột (không lưu)
  const saveUi = () => { try { localStorage.setItem('tasks.ui', JSON.stringify({ compact: ui.compact, collapsed: ui.collapsed })); } catch {} };
  let lastBoard = null;
  const paint = (focusSel) => {
    if (!lastBoard) return;
    const restore = rememberFocus(view, ['id', 'data-tdens', 'data-bcol-toggle', 'data-id', 'data-bmore']);
    const b = lastBoard;
    const allCollapsed = COLS.every(([k]) => !!ui.collapsed[k]);
    const plan = layoutBoard(b, ui.collapsed);
    view.innerHTML = `<div class="pagehead">
      <div class="row taskbar">
        <h1 class="grow">${__("Việc agent")}</h1>
        <div class="row taskopts">
          <div class="seg" role="group" aria-label="${esc(__("Hiển thị"))}">
            <button type="button" class="small" data-tdens="full" aria-pressed="${!ui.compact}">${__("Đầy đủ")}</button>
            <button type="button" class="small" data-tdens="compact" aria-pressed="${ui.compact}">${__("Thu gọn")}</button>
          </div>
          <button type="button" class="small" id="tColAll">${allCollapsed ? __("Mở tất cả") : __("Thu gọn cột")}</button>
          <button type="button" class="small" id="tRoutines">${icon('clock')} ${__("Lịch tự động")}</button>
        </div>
      </div>
      <p class="muted small">${__("Mỗi lần agent chạy, Hub chụp lại các file trước và sau. Bấm vào việc để xem diff và hoàn tác từng file. Việc mới: gõ ở ô \"Nhờ agent\" trên Tổng quan hoặc mở Chat.")}</p>
    </div>
      <div class="board ${ui.compact ? 'compact' : ''}">${plan.map(({ col: [k, t, sub], span }) => {
        const items = b[k] || [];
        const closed = !!ui.collapsed[k];
        return `<section class="bcol ${closed ? 'collapsed' : ''}" data-col="${k}" data-span="${span}" style="--bspan:${span}">
        <button type="button" class="bhead" data-bcol-toggle="${k}" aria-expanded="${!closed}" title="${esc(__("Thu gọn hoặc mở rộng cột"))}">
          <span class="bchev" aria-hidden="true">${closed ? '▸' : '▾'}</span>
          <b>${t}</b>
          <span class="pill ${k === 'review' && items.length ? 'warn' : k === 'error' && items.length ? 'bad' : ''}">${items.length}</span>
        </button>
        <div class="small muted bsub">${sub}</div>
        <div class="blist">${items.slice(0, ui.more[k] || TASKS_PAGE).map((c) => `<a class="bcard" href="#/tasks/${c.id}" data-id="${c.id}">
          <div class="btitle"><span class="dot ${k === 'running' ? 'run' : k === 'error' ? 'bad' : k === 'review' ? 'warn' : 'ok'}"></span><b class="clamp2" title="${esc(c.title)}">${esc(c.title)}</b></div>
          <div class="small muted bmeta">${esc(c.agentLabel)}${c.model ? ` · <span class="mono bmodel" title="${MODEL_T.model}">${esc(c.model)}</span>` : ''} · ${ago(c.updated)}${c.files ? ` · ${__("{0} tệp", [c.files])}` : ''}</div>
          ${k === 'error' && c.error ? `<div class="small errtext clamp2 bdesc">${esc(trServer(c.error))}</div>` : c.answer ? `<div class="small clamp2 bdesc">${esc(c.answer.replace(/[*#`>]/g, ''))}</div>` : ''}
        </a>`).join('') || __("<p class=\"small muted\">Trống</p>")}${items.length > (ui.more[k] || TASKS_PAGE) ? `<button type="button" class="small ghost actmore" data-bmore="${k}">${__("Xem thêm {0} việc", [Math.min(TASKS_PAGE, items.length - (ui.more[k] || TASKS_PAGE))])}</button>` : ''}</div>
      </section>`;
      }).join('')}</div>`;
    if (focusSel) view.querySelector(focusSel)?.focus();
    else restore();
  };
  view.onclick = (e) => {
    const bm = e.target.closest('[data-bmore]');
    if (bm) { const k = bm.dataset.bmore; ui.more[k] = (ui.more[k] || TASKS_PAGE) + TASKS_PAGE; paint(); return; }
    if (e.target.closest('#tRoutines')) { location.hash = '#/tasks/routines'; return; }
    const dens = e.target.closest('[data-tdens]');
    if (dens) { ui.compact = dens.dataset.tdens === 'compact'; saveUi(); paint(`[data-tdens="${dens.dataset.tdens}"]`); return; }
    if (e.target.closest('#tColAll')) {
      const next = !COLS.every(([k]) => !!ui.collapsed[k]);
      for (const [k] of COLS) ui.collapsed[k] = next;
      saveUi(); paint('#tColAll'); return;
    }
    const tog = e.target.closest('[data-bcol-toggle]');
    if (tog) {
      const k = tog.dataset.bcolToggle;
      ui.collapsed[k] = !ui.collapsed[k];
      saveUi(); paint(`[data-bcol-toggle="${k}"]`);
    }
  };
  cleanup.push(() => { view.onclick = null; });
  const draw = async () => {
    try {
      const board = await api('/api/board');
      if (live() && JSON.stringify(board) !== JSON.stringify(lastBoard)) { lastBoard = board; paint(); }
    }
    catch (e) { if (live() && !lastBoard) view.innerHTML = `<div class="empty" role="alert">${esc(e.message)}</div>`; }
  };
  await draw();
  const t = every(() => { if (!document.hidden) draw(); }, 8000);
  cleanup.push(() => clearInterval(t));
}

// ---------------- GPU (chỉ đọc: máy cục bộ + máy SSH trong gpu-hosts.json) ----------------
const dur = (s) => { if (s == null) return '?'; const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d ? `${d} ${__("ngày {0} giờ", [h])}` : h ? `${h} ${__("giờ {0} phút", [m])}` : m ? `${m} ${__("phút")}` : `${s} ${__("giây")}`; };
const GPU_EXAMPLE = '[\n  {"name": "server-a", "ssh": "user@server-a", "port": 22}\n]';
function gpuHostCard(h) {
  const free = h.gpus.filter((g) => g.free).length;
  const head = `<div class="row"><span class="dot ${h.state === 'ok' ? 'ok' : h.state === 'error' ? 'bad' : ''}"></span><b>${esc(h.kind === 'local' ? __("Máy này") : h.name)}</b><span class="small muted grow ellipsis">${esc(h.target || '')}</span>
    <span class="pill ${h.state === 'error' ? 'kill' : free ? 'pos' : ''}">${h.state === 'ok' ? `${free}${__("/{0} rảnh", [h.gpus.length])}` : h.state === 'error' ? __("Lỗi") : __("Không có GPU")}</span></div>`;
  if (h.state !== 'ok') return `<div class="tile gpuhost" data-host="${esc(h.name)}">${head}<p class="${h.state === 'error' ? 'warnline' : 'muted'} small">${esc(trServer(h.message))}</p></div>`;
  const gpus = h.gpus.map((g) => `<div class="meter gpurow" data-gpu="${g.index}">
      <span class="ellipsis" title="${esc(g.name)}"><b>GPU${g.index}</b>${g.free ? __(" <span class=\"pill pos\">Rảnh</span>") : ''} ${esc(g.name.replace(/^NVIDIA /, ''))}</span>
      <span class="small muted">${g.util}% · ${(g.used / 1024).toFixed(1)}/${(g.total / 1024).toFixed(0)} GB · ${g.temp}°C</span>${bar(pct(g.used, g.total))}</div>`).join('') || __("<p class=\"small muted\">nvidia-smi không thấy GPU nào.</p>");
  const jobs = h.jobs.length ? `<table class="gjobs"><thead><tr><th>${__("Người chạy")}</th><th>${__("Tiến trình")}</th><th>VRAM</th><th>${__("Đã chạy")}</th></tr></thead><tbody>${h.jobs.map((j) => `<tr data-pid="${j.pid}">
      <td><b class="ellipsis">${esc(j.user)}</b><span class="small muted mono">${j.pid}</span></td>
      <td><span class="ellipsis">${j.gpu != null ? `<span class="faint">GPU${j.gpu}</span> ` : ''}${esc(j.process)}</span><span class="small muted ellipsis mono" title="${esc(j.args)}">${esc(j.args)}</span></td>
      <td>${(j.used / 1024).toFixed(1)} GB</td><td>${dur(j.elapsed)}</td></tr>`).join('')}</tbody></table>` : __("<p class=\"small muted\">Không có job nào đang dùng GPU.</p>");
  return `<div class="tile gpuhost" data-host="${esc(h.name)}">${head}<div class="gpus">${gpus}</div><h3>${__("Job đang chạy")} <span class="faint">${h.jobs.length}</span></h3>${jobs}</div>`;
}
async function renderGpu() {
  view.innerHTML = __("<div class=\"empty\">Đang tải…</div>");
  const draw = async (fresh) => {
    let d;
    try { d = await api(`/api/gpu${fresh ? '?fresh=1' : ''}`); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    const ok = d.hosts.filter((h) => h.state === 'ok').length, remote = d.hosts.filter((h) => h.kind === 'ssh').length;
    const c = d.config;
    const help = !c.exists ? `<div class="tile gpuhelp"><h3>${icon('chip')} ${__("Thêm máy GPU qua SSH")}</h3>
        <p class="small">${__("Tạo file <code>{0}</code> trên máy chạy Hub (ngoài Wishbench, agent không sửa được):", [esc(c.path)])}</p>
        <pre class="small">${esc(GPU_EXAMPLE)}</pre>
        <p class="small muted">${__("Hub đăng nhập bằng khóa SSH, không hỏi mật khẩu: chạy <code>ssh-copy-id user@server-a</code> một lần. Chỉ chạy <code>nvidia-smi</code> và <code>ps</code> để đọc.")}</p></div>` : '';
    view.innerHTML = `<div class="pagehead"><h1>GPU</h1><p class="muted small">${__("Máy nào có GPU rảnh (tải &lt; 10% và VRAM &lt; 10%), VRAM, job đang chạy. Chỉ đọc, tự làm mới mỗi 15 giây.")}</p></div>
      <div class="kpis gpukpis">
        <div class="tile kpi" id="gpuFree"><div class="kh">${icon('chip')}${__("GPU rảnh")}</div><b>${d.summary.free} / ${d.summary.total}</b>${bar(pct(d.summary.free, d.summary.total), 101)}</div>
        <div class="tile kpi"><div class="kh">${icon('pulse')}${__("Tác vụ")}</div>${__("<b>{0}</b><small>đang dùng GPU</small>", [d.summary.jobs])}</div>
        <div class="tile kpi"><div class="kh">${icon('grid')}${__("Máy")}</div>${__("<b>{0} / {1}</b><small>{2} máy SSH</small>", [ok, d.hosts.length, remote])}</div>
      </div>
      ${c.error ? `<p class="warnline small">${esc(c.path)}: ${esc(c.error)}</p>` : ''}
      ${c.skipped.length ? `<p class="warnline small" id="gpuSkipped">${__("Bỏ qua {0} mục trong {1}:", [c.skipped.length, esc(c.path)])} ${c.skipped.map((s) => `«${esc(s.name)}» ${esc(s.reason)}`).join('; ')}</p>` : ''}
      <div class="gpuhosts">${d.hosts.map(gpuHostCard).join('')}${help}</div>
      <div class="row small muted gpufoot"><span class="grow">${__("Cập nhật")} ${new Date(d.updated).toLocaleTimeString(LOCALE)}</span><button class="small" id="gpuRefresh">${__("Làm mới")}</button></div>`;
    $('#gpuRefresh').onclick = () => draw(true);
  };
  await draw(false);
  const t = every(() => draw(false), 15000);
  cleanup.push(() => clearInterval(t));
}

// ---------------- Lịch tự động ----------------
// Việc chạy theo giờ: agent làm theo lời nhắn, lệnh tiện ích (vd. ai-pulse fetch day), hay xử lý inbox. Lỗi hiện ở Cần xử lý.
const DOW = () => [__("CN"), __("T2"), __("T3"), __("T4"), __("T5"), __("T6"), __("T7")];
const RT_KIND = () => ({ agent: __("Giao việc cho agent"), plugin: __("Lệnh tiện ích"), inbox: __("Xử lý inbox"), news: __("Bản tin AI (10 tin, song ngữ)") });
const RT_ST = () => ({ ok: [__("xong"), 'ok'], failed: [__("lỗi"), 'bad'], running: [__("đang chạy"), 'warn'], skipped: [__("bỏ qua"), ''] });
async function renderRoutines() {
  const live = alive();
  view.innerHTML = __("<div class=\"empty\">Đang tải…</div>");
  let d;
  try { [d] = await Promise.all([api('/api/routines'), Object.keys(status.agents || {}).length ? null : refreshStatus()]); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (!live()) return;
  const own = auth?.user?.role === 'owner' || auth?.mode === 'none';
  const agents = availableAgents();
  const days = (r) => (!r.days?.length ? __("mỗi ngày") : r.days.length === 5 && [1, 2, 3, 4, 5].every((x) => r.days.includes(x)) ? __("thứ 2–6") : r.days.map((x) => DOW()[x]).join(', '));
  const pulse = d.plugins.some((p) => p.id === 'ai-pulse');
  const what = (r) => r.kind === 'news' ? `${__("Lấy tin từ ai-pulse, agent tóm tắt và nhận xét 10 tin (Paper · Mã nguồn mở · Tin AI, tiếng Việt và tiếng Anh) vào news/YYYY-MM-DD.md; không lặp tin đã đăng.")} ${r.autoPublish ? `<b>${__("Tự đăng lên trang web khi qua kiểm tra.")}</b>` : __("Chưa tự đăng.")}` : r.kind === 'plugin' ? `<code>${esc(r.plugin)} ${esc(r.command)} ${esc((r.args || []).join(' '))}</code>` : r.kind === 'inbox' ? __("Xử lý file trong inbox/ (trống thì bỏ qua)") : esc(r.prompt.length > 140 ? r.prompt.slice(0, 140) + '…' : r.prompt);
  const last = (r) => {
    if (!r.last) return `<span class="small faint">${__("chưa chạy lần nào")}</span>`;
    const [t, cls] = RT_ST()[r.last.state] || [r.last.state, ''];
    return `<span class="pill ${cls}">${t}</span> <span class="small muted">${esc(fmtTime(r.last.at))}${r.last.manual ? ` · ${__("chạy tay")}` : ''}</span>${r.last.chat ? ` <a class="small" href="#/chat/${esc(r.last.chat)}">${__("mở chat")}</a>` : ''}
      ${r.last.error ? `<div class="small errtext">${esc(trServer(r.last.error))}</div>` : r.last.text ? `<div class="small muted ellipsis">${esc(trServer(r.last.text).replace(/[*`#>_~]+/g, ''))}</div>` : ''}`;
  };
  const card = (r) => `<article class="card rtn ${r.enabled ? '' : 'off'}" data-rid="${esc(r.id)}">
      <div class="row"><b class="grow">${esc(r.name)}</b><span class="pill">${RT_KIND()[r.kind]}</span>
        ${own ? `<label class="small row" style="gap:4px"><input type="checkbox" data-ron ${r.enabled ? 'checked' : ''}> ${__("Bật")}</label>` : ''}</div>
      <div class="small muted">${icon('clock')} ${esc(r.time)} · ${days(r)}${r.enabled && r.next ? ` · ${__("lần tới")} ${esc(fmtTime(r.next))}` : ''}${r.agent ? ` · ${esc(status.agents?.[r.agent]?.label || r.agent)}` : ''}</div>
      <div class="small rwhat">${what(r)}</div>
      <div class="rlast">${last(r)}</div>
      ${(r.history || []).length > 1 ? `<details class="small"><summary class="muted">${__("{0} lần gần đây", [r.history.length])}</summary>${r.history.map((h) => `<div class="small">${(RT_ST()[h.state] || [h.state])[0]} · ${esc(fmtTime(h.at))}${h.chat ? ` · <a href="#/chat/${esc(h.chat)}">${__("Chat")}</a>` : ''}${h.error ? ` · <span class="errtext">${esc(trServer(h.error).slice(0, 120))}</span>` : ''}</div>`).join('')}</details>` : ''}
      ${own ? `<div class="row small" style="margin-top:6px"><span class="grow"></span><button class="small" data-rrun>${__("Chạy ngay")}</button><button class="small ghost" data-redit>${__("Sửa")}</button><button class="small ghost errtext" data-rrm>${__("Bỏ")}</button></div>` : ''}
    </article>`;
  const form = (r = {}) => `<form class="card cform" id="rform">
      <b class="small">${r.id ? __("Sửa lịch") : __("Thêm lịch")}</b>
      <div class="formgrid">
        <label class="afield"><span>${__("Tên")}</span><input name="name" required maxlength="80" value="${esc(r.name || '')}" placeholder="${esc(__("vd. Điểm tin AI buổi sáng"))}"></label>
        <label class="afield"><span>${__("Loại việc")}</span><select name="kind">${Object.entries(RT_KIND()).map(([k, t]) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="afield"><span>${__("Giờ chạy")}</span><input name="time" type="time" required value="${esc(r.time || '07:00')}"></label>
        <label class="afield" data-for="agent inbox news"><span>${__("Agent")}</span><select name="agent"><option value="">${__("Tự chọn")}</option>${agents.map(([k, a]) => `<option value="${esc(k)}" ${r.agent === k ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}</select></label>
        <label class="afield" data-for="plugin"><span>${__("Tiện ích")}</span><select name="plugin">${d.plugins.map((p) => `<option value="${esc(p.id)}" ${r.plugin === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('') || `<option value="">${__("chưa bật tiện ích nào")}</option>`}</select></label>
        <label class="afield" data-for="plugin"><span>${__("Lệnh và tham số")}</span><input name="cmd" value="${esc([r.command, ...(r.args || [])].filter(Boolean).join(' '))}" placeholder="fetch day" autocomplete="off" spellcheck="false"></label>
      </div>
      <div class="row small rdays" role="group" aria-label="${esc(__("Ngày trong tuần"))}">${DOW().map((t, i) => `<label class="row" style="gap:3px"><input type="checkbox" name="d${i}" ${!r.days?.length || r.days.includes(i) ? 'checked' : ''}>${t}</label>`).join('')}</div>
      <div class="small muted" data-for="news">${__("Agent: lấy agent đã chọn, không có thì ưu tiên Antigravity, rồi Claude Code, Codex. Agent lỗi hoặc viết sai khuôn thì Hub tự chuyển sang agent kế tiếp.")}</div>
      <label class="row small" data-for="news" style="gap:6px"><input type="checkbox" name="autoPublish" ${r.autoPublish ? 'checked' : ''}> ${__("Tự đăng lên trang web (site/ → GitHub Pages) khi bản tin qua kiểm tra: đúng khuôn, chỉ link từ nguồn, không HTML, không trùng tin cũ")}</label>
      <label class="afield" data-for="agent"><span>${__("Lời nhắn cho agent")}</span><textarea name="prompt" rows="3" maxlength="4000">${esc(r.prompt || '')}</textarea></label>
      <div class="row"><span class="err grow"></span><button type="button" class="ghost" data-rcancel>${__("Hủy")}</button><button class="primary">${r.id ? __("Lưu") : __("Thêm lịch")}</button></div>
    </form>`;
  view.innerHTML = `<div class="pagehead"><a class="small" href="#/tasks">← ${__("Việc agent")}</a>
      <div class="row"><h1 class="grow">${__("Lịch tự động")}</h1>${own ? `<button class="primary" id="rnew">${icon('plus')} ${__("Thêm lịch")}</button>` : ''}</div>
      <p class="muted small">${__("Hub tự chạy việc theo giờ của máy ({0}). Việc agent mở thành một cuộc chat như bình thường; chạy lỗi sẽ hiện ở Cần xử lý trên Tổng quan. Hub tắt đúng lúc tới giờ thì bật lại trong 6 giờ vẫn chạy bù một lần.", [esc(d.tz)])}</p>
      ${own && (!d.routines.length || (pulse && !d.routines.some((r) => r.kind === 'news'))) ? `<div class="row small" style="gap:6px;flex-wrap:wrap"><span class="muted">${__("Gợi ý:")}</span>${pulse && !d.routines.some((r) => r.kind === 'news') ? `<button class="small" data-preset="news">${__("Bản tin AI lên web 7:30")}</button>` : ''}${!d.routines.length ? `${pulse ? `<button class="small" data-preset="pulse">${__("Điểm tin AI 7:00 mỗi sáng")}</button>` : ''}<button class="small" data-preset="inbox">${__("Xử lý inbox 22:00 mỗi tối")}</button>` : ''}</div>` : ''}
    </div>
    <div id="rbox"></div>
    <div class="rtns">${d.routines.map(card).join('') || `<div class="empty">${__("Chưa có lịch nào.")}</div>`}</div>`;
  const open = (r = {}) => {
    $('#rbox').innerHTML = form(r);
    const f = $('#rform');
    const sync = () => { const k = f.kind.value; f.querySelectorAll('[data-for]').forEach((x) => { x.hidden = !x.dataset.for.split(' ').includes(k); }); };
    f.kind.onchange = sync; sync();
    f.querySelector('[data-rcancel]').onclick = () => { $('#rbox').innerHTML = ''; };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const [command, ...args] = f.cmd.value.trim().split(/\s+/).filter(Boolean);
      const body = { autoPublish: f.autoPublish.checked, name: f.name.value, kind: f.kind.value, time: f.time.value, agent: f.agent.value, prompt: f.prompt.value, plugin: f.plugin.value, command: command || '', args, days: DOW().map((_, i) => i).filter((i) => f[`d${i}`].checked) };
      if (!body.days.length) { f.querySelector('.err').textContent = __("Chọn ít nhất một ngày"); return; }
      try { await api(r.id ? `/api/routines/${r.id}` : '/api/routines', { method: r.id ? 'PUT' : 'POST', json: body }); toast(__("Đã lưu lịch")); renderRoutines(); }
      catch (err) { f.querySelector('.err').textContent = err.message; }
    };
    f.name.focus();
    f.scrollIntoView({ behavior: scrollBehavior(), block: 'nearest' });
  };
  $('#rnew') && ($('#rnew').onclick = () => open());
  view.onclick = async (e) => {
    const p = e.target.closest('[data-preset]');
    if (p?.dataset.preset === 'news') return open({ name: __("Bản tin AI"), kind: 'news', time: '07:30', autoPublish: true });
    if (p) return open(p.dataset.preset === 'pulse' ? { name: __("Điểm tin AI buổi sáng"), kind: 'plugin', plugin: 'ai-pulse', command: 'fetch', args: ['day'], time: '07:00' } : { name: __("Xử lý inbox buổi tối"), kind: 'inbox', time: '22:00' });
    const el = e.target.closest('[data-rid]'); if (!el) return;
    const r = d.routines.find((x) => x.id === el.dataset.rid);
    const b = e.target.closest('button');
    try {
      if (b?.matches('[data-rrun]')) { b.disabled = true; const x = await api(`/api/routines/${r.id}/run`, { method: 'POST' }); toast(x.last?.state === 'failed' ? `${__("Chạy lỗi:")} ${trServer(x.last.error)}` : __("Đã chạy")); renderRoutines(); }
      else if (b?.matches('[data-redit]')) open(r);
      else if (b?.matches('[data-rrm]')) { if (!confirm(__("Bỏ lịch “{0}”?", [r.name]))) return; await api(`/api/routines/${r.id}/remove`, { method: 'POST' }); renderRoutines(); }
    } catch (err) { toast(err.message); if (b) b.disabled = false; }
  };
  view.onchange = async (e) => {
    if (!e.target.matches('[data-ron]')) return;
    const r = d.routines.find((x) => x.id === e.target.closest('[data-rid]').dataset.rid);
    try { await api(`/api/routines/${r.id}`, { method: 'PUT', json: { enabled: e.target.checked } }); renderRoutines(); } catch (err) { toast(err.message); e.target.checked = !e.target.checked; }
  };
  cleanup.push(() => { view.onclick = null; view.onchange = null; });
}

async function renderTaskDetail(id) {
  view.innerHTML = __("<div class=\"empty\">Đang tải…</div>");
  let d;
  const load = async () => { d = await api(`/api/chats/${id}/changes`); };
  try { await load(); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const ST = { A: [__("mới"), 'ok'], M: [__("sửa"), ''], D: [__("xóa"), 'bad'], T: [__("đổi kiểu"), ''] };
  const draw = () => {
    const runs = [...d.runs].reverse();
    view.innerHTML = `<div class="pagehead"><a class="small" href="#/tasks">${__("← Bảng việc")}</a>
      <h1>${esc(d.title)}</h1>
      <div class="row small muted">${esc(d.agentLabel)}${d.running ? __(" · <span class=\"dot run\"></span> đang chạy") : ''}
        <span class="grow"></span><a class="btn small" href="#/chat/${d.id}">${__("Mở chat")}</a>
        ${d.review === 'pending' ? __("<button class=\"small primary\" id=\"tReviewed\">Đánh dấu đã xem</button>") : d.runs.length ? __("<button class=\"small\" id=\"tPending\">Chuyển lại Cần xem</button>") : ''}</div></div>
      ${d.outcomes?.length ? `<details class="card"><summary>${__("Lịch sử chạy")}</summary>${d.outcomes.map(o => `<p class="small">${fmtTime(o.at)} · ${esc(({ success: __("Hoàn tất"), interrupted: __("Gián đoạn"), stopped: __("Đã dừng"), failed: __("Lỗi") })[o.outcome] || o.outcome)}</p>`).join('')}</details>` : ''}
      ${d.rehearsals?.length ? `<div class="card"><a href="#/chat/${id}?review=rehearsal">${__("Xem diễn tập đang chờ duyệt")}</a></div>` : ''}
      ${runs.length ? runs.map((r) => {
        const rev = new Set(r.reverted);
        const left = r.files.filter((f) => !rev.has(f.path)).length;
        return `<div class="card trun" data-b="${r.before}" data-a="${r.after}">
          <div class="row"><b class="grow">${__("Lần chạy {0} · {1} file", [fmtTime(r.ts), r.files.length + r.more])}</b>
            ${left ? `<button class="small" data-undo-all>${icon('undo')} ${__("Hoàn tác cả lần này")}</button>` : __("<span class=\"small muted\">đã hoàn tác hết</span>")}</div>
          ${r.overlap ? __("<p class=\"warnline small\">Lúc này có việc khác cùng chạy, diff có thể lẫn thay đổi của việc đó.</p>") : ''}
          <div class="tfiles">${r.files.map((f) => `<div class="tfile ${rev.has(f.path) ? 'reverted' : ''}" data-path="${esc(f.path)}">
            <div class="row"><span class="pill ${ST[f.status]?.[1] || ''}">${ST[f.status]?.[0] || f.status}</span>
              <button class="linkbtn grow ellipsis" data-show title="${__("Xem diff")}">${esc(f.path)}</button>
              <span class="small">${f.binary ? __("<span class=\"muted\">nhị phân</span>") : `<span class="oktext">+${f.add}</span> <span class="errtext">−${f.del}</span>`}</span>
              ${rev.has(f.path) ? __("<span class=\"small muted\">đã hoàn tác</span>") : `<button class="small" data-undo title="${esc(__("Đưa file về như trước lần chạy; bản hiện tại vào .trash/agent-undo/"))}">${icon('undo')}</button>`}
              ${f.status !== 'D' && !rev.has(f.path) ? `<a class="small" href="#/files/${f.path.split('/').map(encodeURIComponent).join('/')}" title="${esc(__("Mở trong Tệp"))}">${__("Mở")}</a>` : ''}</div>
            <div class="tdiff" hidden></div></div>`).join('')}${r.more ? `<p class="small muted">${__("và {0} file khác", [r.more])}</p>` : ''}</div></div>`;
      }).join('') : d.rehearsals?.length ? '' : __("<div class=\"card\"><p class=\"muted\">Cuộc này chưa có lần chạy nào làm đổi file.</p></div>")}`;
    $('#tReviewed')?.addEventListener('click', () => setReview('done'));
    $('#tPending')?.addEventListener('click', () => setReview('pending'));
  };
  const setReview = async (state) => { try { await api(`/api/chats/${id}/review`, { method: 'POST', json: { state } }); d.review = state; draw(); refreshStatus(); toast(state === 'done' ? __("Đã xem xong") : __("Đã chuyển lại Cần xem")); } catch (e) { toast(e.message); } };
  const revert = async (run, paths) => {
    if (!confirm(paths ? `${__("Hoàn tác {0}? Bản hiện tại chuyển vào .trash/agent-undo/.", [paths[0]])}` : __("Hoàn tác mọi file của lần chạy này? Bản hiện tại chuyển vào .trash/agent-undo/."))) return;
    try {
      const r = await api(`/api/chats/${id}/revert`, { method: 'POST', json: { before: run.dataset.b, after: run.dataset.a, paths } });
      toast(r.conflicts.length ? `${__("Đã hoàn tác {0}; bỏ qua {1}:", [r.done.length, r.conflicts.length])} ${r.conflicts.map((c) => `${c.path} (${c.reason})`).join('; ')}` : `${__("Đã hoàn tác {0} file", [r.done.length])}`);
      await load(); draw();
    } catch (e) { toast(e.message); }
  };
  const showDiff = async (run, row) => {
    const box = $('.tdiff', row);
    const q = new URLSearchParams({ before: run.dataset.b, after: run.dataset.a, path: row.dataset.path });
    const f = d.runs.find((r) => r.before === run.dataset.b && r.after === run.dataset.a)?.files.find((x) => x.path === row.dataset.path);
    const reverted = row.classList.contains('reverted');
    if (f && f.status === 'M' && !f.binary && !reverted) {
      const h = (await api(`/api/chats/${id}/hunks?${q}`)).hunks;
      if (h?.length) { box.innerHTML = hunksHtml(h, !d.running); return; }
    }
    box.innerHTML = patchHtml((await api(`/api/chats/${id}/diff?${q}`)).patch);
  };
  view.onclick = async (e) => {
    const run = e.target.closest('.trun'); if (!run) return;
    const row = e.target.closest('.tfile');
    const hb = e.target.closest('[data-hundo]');
    if (row && hb) {
      hb.disabled = true;
      try {
        const r = await api(`/api/chats/${id}/revert-hunks`, { method: 'POST', json: { before: run.dataset.b, after: run.dataset.a, path: row.dataset.path, hunks: [+hb.dataset.hundo] } });
        toast(r.done.length ? __("Đã hoàn tác đoạn này; bản trước vào .trash/agent-undo/") : `${__("Không hoàn tác được:")} ${r.conflicts.map((c) => trServer(c.reason)).join('; ')}`);
        await showDiff(run, row);
      } catch (err) { hb.disabled = false; toast(err.message); }
      return;
    }
    if (e.target.closest('[data-undo-all]')) return revert(run, null);
    if (row && e.target.closest('[data-undo]')) return revert(run, [row.dataset.path]);
    if (row && e.target.closest('[data-show]')) {
      const box = $('.tdiff', row);
      if (!box.hidden) { box.hidden = true; return; }
      box.hidden = false; box.innerHTML = __("<p class=\"small muted\">Đang tải…</p>");
      try {
        await showDiff(run, row);
      } catch (err) { box.textContent = err.message; }
    }
  };
  cleanup.push(() => { view.onclick = null; });
  draw();
}

// ---------------- Thư viện ----------------

async function renderLibrary() {
  const live = alive();
  if (!Object.keys(status.agents || {}).length) await refreshStatus();
  if (!live()) return;
  const libAgents = availableAgents();
  let st = { f: 'all', sort: 'added', q: '' };
  try { st = { ...st, ...JSON.parse(localStorage.getItem('lib') || '{}') }; } catch {}
  const hashQuery = new URLSearchParams(location.hash.split('?')[1] || '');
  if (hashQuery.get('f')) st.f = hashQuery.get('f'); if (hashQuery.get('q') != null) st.q = hashQuery.get('q'); if (hashQuery.get('sort')) st.sort = hashQuery.get('sort');
  // Link từ trang Tổng quan: #/library?tag=nlp
  const qtag = new URLSearchParams(location.hash.split('?')[1] || '').get('tag');
  if (qtag) { st.f = 'tag:' + qtag; st.q = ''; }
  view.innerHTML = `
    <h1 class="sr-only">${__("Thư viện")}</h1>
    <div class="row" style="margin-bottom:10px">
      <input id="q" aria-label="${esc(__("Tìm tiêu đề, tác giả, tag"))}" class="grow" placeholder="${esc(__("Tìm tiêu đề, tác giả, tag"))}" value="${esc(st.q)}">
      <select id="sort" aria-label="${esc(__("Sắp xếp"))}">
        <option value="added">${__("Mới thêm")}</option><option value="last">${__("Đọc gần đây")}</option>
        <option value="year">${__("Năm")}</option><option value="title">${__("Tên A–Z")}</option>
      </select>
      <button class="primary" id="addBtn" aria-haspopup="dialog">${__("+ Thêm paper")}</button>
      <button id="exportBib">${__("Xuất .bib")}</button>
    </div>
    <dialog class="shell-dialog" id="addForm" aria-labelledby="addHeading">
      <div class="row"><h2 id="addHeading" class="grow">${__("Thêm paper")}</h2><button id="addClose" type="button">${__("Đóng")}</button></div>
      <div class="row agentpick small" style="margin-bottom:8px">
        <span class="muted">${__("Chọn agent")}</span>
        <select id="libAgent" class="small" aria-label="${esc(__("Chọn agent"))}">${libAgents.map(([k, a]) => `<option value="${esc(k)}">${esc(a.label)}</option>`).join('')}</select>
        <select id="libModel" class="small modelsel" aria-label="${MODEL_T.model}"></select>
        <select id="libEffort" class="small modelsel" aria-label="${MODEL_T.effort}" hidden></select>
      </div>
      <div class="row">
        <input id="addUrl" class="grow" aria-label="${esc(__("Mã arXiv, DOI hoặc URL"))}" placeholder="${esc(__("Mã arXiv, DOI hoặc URL"))}">
        <button id="previewUrl" class="primary">${__("Xem trước")}</button>
        <button id="addByUrl">${__("Nhờ agent thêm")}</button>
      </div>
      <div class="row" style="margin-top:8px;align-items:flex-start">
        <textarea id="addCitation" class="grow" rows="4" aria-label="${esc(__("Hoặc dán BibTeX (một hoặc nhiều mục)"))}" placeholder="${esc(__("Hoặc dán BibTeX (một hoặc nhiều mục)"))}"></textarea>
        <button id="previewCitation">${__("Xem trước")}</button>
      </div>
      <div id="citationPreview" class="small" hidden>
        <div id="citationRows"></div>
        <div class="row" style="margin-top:8px"><button class="primary" id="createCitations" disabled>${__("Tạo paper")}</button></div>
      </div>
      <div class="muted small" style="margin:10px 0 6px">${__("Hoặc nhập tay")}</div>
      <div class="row">
        <input id="addTitle" class="grow" aria-label="${esc(__("Tiêu đề"))}" placeholder="${esc(__("Tiêu đề"))}">
        <input id="addAuthors" aria-label="${esc(__("Tác giả, cách nhau dấu phẩy"))}" placeholder="${esc(__("Tác giả, cách nhau dấu phẩy"))}" style="width:220px">
        <input id="addYear" aria-label="${esc(__("Năm"))}" placeholder="${esc(__("Năm"))}" style="width:80px" inputmode="numeric">
        <button id="addManual">${__("Thêm")}</button>
      </div>
      <div class="muted small" style="margin:10px 0 6px">${__("Hoặc thả file vào inbox (PDF, ảnh…)")}</div>
      <div class="row">
        <input type="file" id="inboxFiles" aria-label="${esc(__("Tải lên inbox"))}" multiple>
        <button id="inboxUpload">${__("Tải lên inbox")}</button>
        <button id="inboxProcess">${__("Nhờ agent xử lý inbox")}</button>
      </div>
      <div class="err" id="addErr" role="alert"></div><span id="addStatus" role="status"></span>
    </dialog>
    <div class="row" id="chips" style="margin-bottom:10px"></div>
    <div class="card row" id="bulk" hidden style="margin-bottom:10px"><b>${__("Đã chọn")}</b> <span id="bulkN" aria-live="polite">0</span><select id="bulkStatus" aria-label="${esc(__("Đổi trạng thái…"))}"><option value="">${__("Đổi trạng thái…")}</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select><input id="bulkTag" aria-label="${esc(__("Thêm tag"))}" placeholder="${esc(__("Thêm tag"))}"><button class="small primary" id="bulkApply">${__("Áp dụng")}</button></div>
    <span class="sr-only" role="status" id="libResults"></span><div class="list" id="list"><div class="empty">${__("Đang tải…")}</div></div>`;
  $('#sort').value = st.sort;

  let papers = [];
  let matchingPapers = [];
  const selectedSlugs = new Set();
  const syncUrl = () => { const q = new URLSearchParams(); if (st.f !== 'all') q.set('f', st.f); if (st.q) q.set('q', st.q); if (st.sort !== 'added') q.set('sort', st.sort); history.replaceState(null, '', `#/library${q.toString() ? `?${q}` : ''}`); };
  const save = () => { try { localStorage.setItem('lib', JSON.stringify(st)); } catch {} };
  const LIB_PAGE = 60;
  let libShown = LIB_PAGE, allTags = false;
  const FILTERS = [['all', __("Tất cả")], ['star', __("Đánh dấu")], ['reading', __("Đang đọc")], ['todo', __("Chưa đọc")], ['done', __("Đã đọc")]];

  function draw() {
    // Nhiều thẻ thì chỉ hiện 10 thẻ dùng nhiều nhất (và thẻ đang chọn); bấm "+N" để xem hết.
    const restore = rememberFocus(view, ['data-f', 'data-star', 'data-check', 'href', 'data-slug', 'data-alltags']);
    const tagN = {};
    for (const p of papers) for (const t of p.tags) tagN[t] = (tagN[t] || 0) + 1;
    const tags = Object.keys(tagN).sort((a, b) => tagN[b] - tagN[a] || a.localeCompare(b));
    const TAGS_MAX = 10;
    const showTags = allTags || tags.length <= TAGS_MAX + 2 ? tags : tags.filter((t, i) => i < TAGS_MAX || st.f === 'tag:' + t);
    $('#chips').innerHTML = FILTERS.map(([k, l]) => `<button class="chip ${st.f === k ? 'on' : ''}" data-f="${k}" aria-pressed="${st.f === k}">${l}</button>`).join('')
      + showTags.map((t) => `<button class="chip ${st.f === 'tag:' + t ? 'on' : ''}" data-f="tag:${esc(t)}" aria-pressed="${st.f === 'tag:' + t}" title="${__("{0} bài báo", [tagN[t]])}">#${esc(t)}</button>`).join('')
      + (tags.length > showTags.length ? `<button class="chip ghost" data-alltags="1">${__("+{0} thẻ", [tags.length - showTags.length])}</button>` : allTags && tags.length > TAGS_MAX + 2 ? `<button class="chip ghost" data-alltags="0">${__("Bớt thẻ")}</button>` : '');
    const q = fold(st.q);
    let L = papers.filter((p) => {
      if (st.f === 'star' && !p.star) return false;
      if (['todo', 'reading', 'done'].includes(st.f) && p.status !== st.f) return false;
      if (st.f.startsWith('tag:') && !p.tags.includes(st.f.slice(4))) return false;
      return !q || fold([p.title, p.authors.join(' '), p.tags.join(' '), p.venue].join(' ')).includes(q);
    });
    const by = {
      added: (a, b) => (b.added || '').localeCompare(a.added || ''),
      last: (a, b) => (b.last_read || '').localeCompare(a.last_read || ''),
      year: (a, b) => (b.year || 0) - (a.year || 0),
      title: (a, b) => a.title.localeCompare(b.title),
    }[st.sort];
    L.sort(by);
    const total = L.length;
    announceResults($('#libResults'), total, __);
    matchingPapers = L;
    L = L.slice(0, libShown);
    $('#list').innerHTML = L.length ? L.map((p) => `
      <div class="prow" data-slug="${esc(p.slug)}" tabindex="0">
        <input type="checkbox" class="pcheck" data-check="${esc(p.slug)}" ${selectedSlugs.has(p.slug) ? 'checked' : ''} aria-label="${esc(__("Chọn paper"))}: ${esc(p.title)}">
        <button class="star ${p.star ? 'on' : ''}" data-star="${esc(p.slug)}" aria-pressed="${!!p.star}" aria-label="${esc(__("Đánh dấu: {0}", [p.title]))}">${p.star ? '★' : '☆'}</button>
        <div style="min-width:0">
          <a class="ptitle" href="#/p/${encodeURIComponent(p.slug)}">${esc(p.title)}</a>
          <div class="pmeta">${esc(p.authors.slice(0, 3).join(', '))}${p.authors.length > 3 ? ' ' + __("và cộng sự") : ''}${p.venue || p.year ? ' · ' : ''}${esc(p.venue)} ${esc(p.year ?? '')}
            ${p.progress?.page ? ` · ${p.progress.total ? __("tr. {0}/{1}", [p.progress.page, p.progress.total]) : __("tr. {0}", [p.progress.page])}` : ''}
            ${p.tags.length ? '<br>' + p.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('') : ''}</div>
        </div>
        <span class="st ${p.status}">${STATUS[p.status]}</span>
        <span class="small muted ncount" title="${esc(__("Ghi chú · ảnh vở"))}">✎ ${p.noteCount}${p.photoCount ? ` · ▣ ${p.photoCount}` : ''}</span>
      </div>`).join('') + (total > L.length ? `<button type="button" class="small ghost actmore" id="libMore">${__("Xem thêm {0} paper", [Math.min(LIB_PAGE, total - L.length)])} · ${L.length}/${total}</button>` : '')
      : `<div class="empty">${papers.length ? __("Không có paper khớp bộ lọc.") : __("Thư viện đang trống. Bấm “+ Thêm paper” để bắt đầu.")}</div>`;
    restore();
  }

  async function load() {
    try { papers = await api('/api/papers'); if (live()) draw(); } catch (e) { if (live()) $('#list').innerHTML = `<div class="empty" role="alert">${esc(e.message)}</div>`; }
  }

  $('#q').oninput = (e) => { st.q = e.target.value; libShown = LIB_PAGE; save(); syncUrl(); draw(); };
  $('#sort').onchange = (e) => { st.sort = e.target.value; libShown = LIB_PAGE; save(); syncUrl(); draw(); };
  $('#chips').onclick = (e) => {
    const at = e.target.closest('[data-alltags]');
    if (at) { allTags = at.dataset.alltags === '1'; draw(); return; }
    const b = e.target.closest('[data-f]'); if (b) { st.f = b.dataset.f; libShown = LIB_PAGE; save(); syncUrl(); draw(); }
  };
  const openAdd = (field) => { $('#addForm').showModal(); $(field).focus(); };
  $('#addBtn').onclick = () => openAdd('#addUrl');
  $('#addClose').onclick = () => $('#addForm').close();
  $('#addForm').onclose = () => { if (document.activeElement === document.body || document.activeElement === view) $('#addBtn')?.focus(); };
  $('#exportBib').onclick = () => {
    if (!matchingPapers.length) return toast(__("Không có paper để xuất"));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([writeBibtex(matchingPapers)], { type: 'application/x-bibtex' }));
    link.download = 'wishbench.bib';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  };
  if (hashQuery.get('add') === '1') openAdd('#addTitle');
  $('#list').onclick = async (e) => {
    if (e.target.closest('#libMore')) { libShown += LIB_PAGE; draw(); return; }
    const s = e.target.closest('[data-star]');
    if (s) {
      e.stopPropagation();
      const p = papers.find((x) => x.slug === s.dataset.star);
      p.star = !p.star; draw();
      try { await api(`/api/papers/${p.slug}`, { method: 'PATCH', json: { star: p.star } }); } catch (err) { toast(err.message); }
      return;
    }
    const c = e.target.closest('[data-check]');
    if (c) { c.checked ? selectedSlugs.add(c.dataset.check) : selectedSlugs.delete(c.dataset.check); $('#bulk').hidden = !selectedSlugs.size; $('#bulkN').textContent = selectedSlugs.size; return; }
    const r = e.target.closest('.prow');
    if (r && !e.target.closest('a')) location.hash = `#/p/${r.dataset.slug}`;
  };
  $('#list').onkeydown = (e) => { if (localStorage.getItem('hub.characterShortcuts') === 'off' && e.key !== 'Enter') return; const rows = [...$('#list').querySelectorAll('.prow')], cur = document.activeElement?.closest('.prow'), i = rows.indexOf(cur); if (e.key === 'j' || e.key === 'k') { e.preventDefault(); rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'j' ? 1 : -1)))]?.focus(); } if (e.key === 'Enter' && e.target === cur) location.hash = `#/p/${cur.dataset.slug}`; if (e.key === 'x' && cur) { e.preventDefault(); cur.querySelector('[data-check]').click(); } };
  $('#bulkApply').onclick = async () => { const next = $('#bulkStatus').value, tag = $('#bulkTag').value.trim(); if (!next && !tag) return; try { await Promise.all(papers.filter(p => selectedSlugs.has(p.slug)).map(p => { return api(`/api/papers/${p.slug}`, { method: 'PATCH', json: { ...(next ? { status: next } : {}), ...(tag ? { tags: [...new Set([...(p?.tags || []), tag])] } : {}) } }); })); toast(__("Đã cập nhật")); selectedSlugs.clear(); $('#bulk').hidden = true; await load(); } catch (e) { toast(e.message); } };
  const err = (m) => { $('#addErr').textContent = m; };
  const libPick = bindModelPicker($('#libModel'), $('#libEffort'));
  const initLibAgent = preferredAgent(libAgents);
  if (initLibAgent) { $('#libAgent').value = initLibAgent; libPick.load(initLibAgent, preferredModelFor(initLibAgent)); }
  $('#libAgent').onchange = () => libPick.load($('#libAgent').value);
  $('#addByUrl').onclick = async () => {
    let url = $('#addUrl').value.trim();
    if (/^(?:arxiv:\s*)?\d{4}\.\d{4,5}(?:v\d+)?$/i.test(url)) url = 'https://arxiv.org/abs/' + url.replace(/^arxiv:\s*/i, '');
    if (/^(?:doi:\s*)?10\.\d{4,9}\//i.test(url)) url = 'https://doi.org/' + url.replace(/^doi:\s*/i, '');
    if (!/^https?:\/\//i.test(url)) return err(__("Link phải bắt đầu bằng http(s)://"));
    const pick = { agent: $('#libAgent').value, ...libPick.value() };
    saveAgentPick(pick);
    try { const r = await api('/api/papers', { method: 'POST', json: { url, ...pick } }); $('#addUrl').value = ''; err(''); toast(__("Đã giao cho agent. Theo dõi ở mục Chat.")); location.hash = `#/chat/${r.task}`; } catch (e) { err(e.message); }
  };
  $('#addManual').onclick = async () => {
    const title = $('#addTitle').value.trim();
    if (!title) return err(__("Nhập tiêu đề trước"));
    try {
      const p = await api('/api/papers', { method: 'POST', json: { title, authors: $('#addAuthors').value, year: $('#addYear').value } });
      location.hash = `#/p/${p.slug}`;
    } catch (e) { err(e.message); }
  };
  $('#inboxUpload').onclick = async () => {
    const files = $('#inboxFiles').files;
    if (!files.length) return err(__("Chọn file trước"));
    const fd = new FormData();
    for (const f of files) fd.append('files', await compressImage(f));
    try { await api('/api/inbox', { method: 'POST', form: fd }); $('#inboxFiles').value = ''; err(''); $('#addStatus').textContent = __("Đã đưa vào inbox"); } catch (e) { err(e.message); }
  };
  $('#inboxProcess').onclick = async () => {
    const pick = { agent: $('#libAgent').value, ...libPick.value() };
    saveAgentPick(pick);
    try { const r = await api('/api/inbox/process', { method: 'POST', json: pick }); location.hash = `#/chat/${r.task}`; } catch (e) { err(e.message); }
  };
  const preview = $('#citationPreview'), rows = $('#citationRows'), create = $('#createCitations');
  let previewVersion = 0, items = [], creating = false, previewSource = '';
  function clearPreview() {
    previewVersion++;
    items = [];
    rows.replaceChildren();
    $('#addStatus').textContent = '';
    create.disabled = true;
    err('');
  }
  function updateCreate() {
    create.disabled = creating || !rows.querySelector('[data-cite]:checked');
  }
  $('#addUrl').oninput = $('#addCitation').oninput = clearPreview;
  $('#addTitle').oninput = () => err('');
  $('#previewUrl').onclick = () => previewCitation($('#addUrl').value.trim());
  $('#previewCitation').onclick = () => previewCitation($('#addCitation').value.trim() || $('#addUrl').value.trim());
  rows.onchange = updateCreate;
  async function previewCitation(source) {
    clearPreview();
    preview.hidden = false;
    if (!source) return err(__("Dán BibTeX hoặc mã trích dẫn trước"));
    const version = previewVersion;
    try {
      const r = await api('/api/citations/preview', { method: 'POST', json: { source } });
      if (!live() || version !== previewVersion) return;
      previewSource = source;
      items = r.items;
      announceResults($('#addStatus'), items.length, __);
      rows.innerHTML = items.map((x, i) => `<div class="card" style="margin-top:6px"><b>${esc(x.title || __("Không có tiêu đề"))}</b><div>${esc((x.authors || []).join(', '))} · ${esc(x.year || '')} · ${esc(x.venue || '')}</div>${x.abstract ? `<p>${esc(x.abstract)}</p>` : ''}${x.duplicate ? `<div class="errtext">${__("Đã có trong thư viện")}: <a href="#/p/${esc(x.duplicate.slug)}">${esc(x.duplicate.title)}</a></div>` : `<label><input type="checkbox" data-cite="${i}" checked> ${__("Tạo paper")}</label>`}</div>`).join('');
      updateCreate();
    } catch (e) { if (live() && version === previewVersion) err(e.message); }
  }
  create.onclick = async () => {
    const chosen = [...rows.querySelectorAll('[data-cite]:checked')].map(box => items[box.dataset.cite]);
    if (creating || !chosen.length) return;
    creating = true;
    updateCreate();
    const version = previewVersion;
    try {
      const made = await api('/api/citations/create', { method: 'POST', json: { items: chosen } });
      if (!live()) return;
      if (version !== previewVersion) return;
      if (made.created.length) {
        toast(__("Đã thêm paper"));
        location.hash = `#/p/${made.created[0].slug}`;
      } else {
        await previewCitation(previewSource);
        await load();
      }
    } catch (e) { if (live() && version === previewVersion) err(e.message); }
    finally { creating = false; updateCreate(); }
  };

  await load();
  const t = every(load, 30000);
  cleanup.push(() => clearInterval(t));
}

// ---------------- Trang một paper ----------------
function paperSourceLink(value, label) {
  const href = paperUrl(value);
  if (!href) return '';
  const style = label ? '' : ' class="small" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:280px"';
  return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer"${style}>${esc(label || value)}</a>`;
}

async function renderPaper(slug) {
  const live = alive();
  view.innerHTML = __("<div class=\"empty\">Đang tải…</div>");
  let p;
  try { p = await api(`/api/papers/${encodeURIComponent(slug)}`); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)} ${__("· <a href=\"#/library\">Về thư viện</a>")}</div>`; return; }
  if (!live()) return;
  const base = `/files/papers/${encodeURIComponent(slug)}/`;

  view.innerHTML = `
    <div class="small" style="margin-bottom:10px"><a href="#/library">${__("← Thư viện")}</a></div>
    <div class="paper">
      <div>
        <div class="card">
          <div class="row" style="align-items:flex-start;flex-wrap:nowrap">
            <button class="star ${p.star ? 'on' : ''}" id="star" aria-pressed="${!!p.star}" aria-label="${esc(__("Đánh dấu"))}">${p.star ? '★' : '☆'}</button>
            <div class="grow" style="min-width:0">
              <h1>${esc(p.title)}</h1>
              <div class="muted small">${esc(p.authors.join(', '))}${p.venue || p.year ? ' · ' : ''}${esc(p.venue)} ${esc(p.year ?? '')}</div>
            </div>
          </div>
          ${p.summary ? `<p class="small" style="margin:10px 0 0">${esc(p.summary)}</p>` : ''}
          <div class="row" style="margin-top:12px">
            <select id="status" aria-label="${esc(__("Trạng thái"))}">${Object.entries(STATUS).map(([k, l]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
            <span class="small muted">${__("Đọc đến tr.")}</span>
            <input id="pg" aria-label="${esc(__("Đọc đến tr."))}" style="width:60px" inputmode="numeric" value="${esc(p.progress?.page ?? '')}">
            <span class="small muted">/</span>
            <input id="pgTotal" aria-label="${esc(__("Tổng số trang"))}" style="width:60px" inputmode="numeric" value="${esc(p.progress?.total ?? '')}">
          </div>
          <div class="row" style="margin-top:8px">
            <input id="tags" class="grow" aria-label="${esc(__("Tag, cách nhau dấu phẩy"))}" placeholder="${esc(__("Tag, cách nhau dấu phẩy"))}" value="${esc(p.tags.join(', '))}">
            ${status.publish ? `<label class="small" title="${esc(__("Chỉ tiêu đề, tác giả, link và tóm tắt lên web. Ghi chú, ảnh vở và PDF không bao giờ lên web."))}"><input type="checkbox" id="pub" ${p.public ? 'checked' : ''}> ${__("Hiện trên web công khai")}</label>` : ''}
          </div>
          <div class="row" style="margin-top:10px">
            ${p.hasPdf ? `<a href="${base}paper.pdf" target="_blank" rel="noopener">${__("Mở PDF")}</a>` : ''}
            <button type="button" id="pdfBtn">${p.hasPdf ? __("Thay PDF") : __("Tải PDF lên")}</button><input type="file" id="pdfFile" aria-label="${esc(__("Tải PDF lên"))}" accept="application/pdf" hidden>
            ${paperSourceLink(p.url)}
            <button type="button" class="small" id="copyBib">${__("Copy BibTeX")}</button>
          </div>
        </div>

        <div class="card" style="margin-top:12px">
          <div class="muted small">${__("Ghi chú theo lúc đọc")}</div>
          <div class="timeline" id="timeline"></div>
          <div class="addnote">
            <div class="row">
              <input id="notePage" aria-label="${esc(__("Trang"))}" placeholder="${esc(__("Trang"))}" style="width:80px" inputmode="numeric" value="${esc(p.progress?.page ?? '')}">
              <span class="small muted grow">${__("Ghi chú cho đoạn vừa đọc, hoặc kèm ảnh chụp vở")}</span>
            </div>
            <textarea id="noteText" aria-label="${esc(__("Ý chính, câu hỏi, liên hệ với paper khác…"))}" rows="3" placeholder="${esc(__("Ý chính, câu hỏi, liên hệ với paper khác…"))}"></textarea>
            <div class="row">
              <button class="primary" id="saveNote">${__("Lưu ghi chú")}</button>
              <button id="photoBtn">${__("Thêm ảnh vở")}</button>
              <input type="file" id="photoFile" aria-label="${esc(__("Thêm ảnh vở"))}" accept="image/*" multiple hidden>
              <span class="small muted" id="upInfo" role="status"></span>
            </div>
            <div class="err" id="noteErr" role="alert"></div>
          </div>
        </div>
        <div class="card" style="margin-top:12px" id="backlinks"><div class="muted small">${__("Liên kết từ")}</div><div class="small muted">${__("Đang tải…")}</div></div>
      </div>
      <div class="sticky"><div class="card" id="chatBox"></div></div>
    </div>`;

  const drawTimeline = (notes) => {
    $('#timeline').innerHTML = notes.length ? notes.map((n) => `
      <div class="ent ${n.agent ? 'agent' : ''}">
        <div class="when">${esc(n.date)}${n.page ? ' · ' + esc(n.page) : ''}</div>
        ${n.text ? `<div class="body">${esc(n.text)}</div>` : ''}
        ${n.photos.length ? `<div class="thumbs">${n.photos.map((ph) => `<button type="button"><img loading="lazy" src="${base}${ph.split('/').map(encodeURIComponent).join('/')}" alt="${esc(__("Ảnh vở {0}", [n.page]))}"></button>`).join('')}</div>` : ''}
      </div>`).join('') : __("<div class=\"muted small\">Chưa có ghi chú. Thêm ghi chú đầu tiên bên dưới.</div>");
  };
  drawTimeline(p.notes);
  fetch(`/api/wiki/backlinks?target=${encodeURIComponent(slug)}`, { headers: { 'x-hub': '1' } }).then((r) => r.json()).then((x) => { $('#backlinks').innerHTML = `<div class="muted small">${__("Liên kết từ")}</div>${x.links.length ? x.links.map((h) => `<a class="small line" href="${esc(backlinkHref(h.path))}">${esc(h.path)}:${h.line} · ${esc(h.text)}</a>`).join('') : `<div class="small muted">${__("Không có liên kết ngược")}</div>`}`; }).catch(() => {});

  const patch = async (json) => { try { p = { ...p, ...(await api(`/api/papers/${slug}`, { method: 'PATCH', json })) }; toast(__("Đã lưu")); } catch (e) { toast(e.message); } };
  $('#star').onclick = () => { p.star = !p.star; $('#star').setAttribute('aria-pressed', String(p.star)); $('#star').className = `star ${p.star ? 'on' : ''}`; $('#star').textContent = p.star ? '★' : '☆'; patch({ star: p.star }); };
  $('#status').onchange = (e) => patch({ status: e.target.value });
  if ($('#pub')) $('#pub').onchange = (e) => patch({ public: e.target.checked });
  $('#tags').onchange = (e) => patch({ tags: e.target.value.split(',').map((s) => s.trim()).filter(Boolean) });
  $('#pg').onchange = () => patch({ progress: { page: $('#pg').value.trim() } });
  $('#pgTotal').onchange = () => patch({ progress: { total: $('#pgTotal').value.trim() } });
  const syncProgress = (r) => { if (r.progress?.page != null) { $('#pg').value = r.progress.page; } if (r.status !== $('#status').value) $('#status').value = r.status; };
  $('#timeline').onclick = (e) => { const img = e.target.closest('button')?.querySelector('img'); if (img) lightbox(img.src); };

  $('#pdfBtn').onclick = () => $('#pdfFile').click();
  $('#copyBib').onclick = async () => { try { const r = await fetch(`/api/papers/${encodeURIComponent(slug)}/bibtex`); await navigator.clipboard.writeText(await r.text()); toast(__("Đã chép BibTeX")); } catch (e) { toast(e.message); } };
  $('#pdfFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const fd = new FormData(); fd.append('pdf', f);
    toast(__("Đang tải PDF lên…"));
    try { await api(`/api/papers/${slug}/pdf`, { method: 'POST', form: fd }); if (live()) { await renderPaper(slug); if (live()) { $('#pdfBtn').focus(); toast(__("Đã tải lên {0} file", [1])); } } } catch (err) { toast(err.message); }
  };

  const nerr = (m) => { $('#noteErr').textContent = m; };
  $('#noteText').oninput = () => nerr('');
  $('#saveNote').onclick = async () => {
    const text = $('#noteText').value.trim();
    if (!text) return nerr(__("Nhập nội dung ghi chú trước"));
    try {
      const r = await api(`/api/papers/${slug}/notes`, { method: 'POST', json: { page: $('#notePage').value, text } });
      $('#noteText').value = ''; drawTimeline(r.notes); syncProgress(r); toast(__("Đã lưu ghi chú"));
    } catch (e) { nerr(e.message); }
  };
  $('#photoBtn').onclick = () => $('#photoFile').click();
  $('#photoFile').onchange = async (e) => {
    const files = [...e.target.files];
    if (!files.length) return;
    $('#upInfo').textContent = `${__("Đang nén {0} ảnh…", [files.length])}`;
    const fd = new FormData();
    fd.append('page', $('#notePage').value);
    fd.append('text', $('#noteText').value);
    let size = 0;
    for (const f of files) { const c = await compressImage(f); size += c.size; fd.append('photos', c); }
    $('#upInfo').textContent = `${__("Đang tải {0} MB…", [(size / 1048576).toFixed(1)])}`;
    try {
      const r = await api(`/api/papers/${slug}/photos`, { method: 'POST', form: fd });
      $('#noteText').value = ''; drawTimeline(r.notes); syncProgress(r); $('#upInfo').textContent = ''; toast(__("Đã thêm ảnh vở"));
    } catch (err) { $('#upInfo').textContent = ''; nerr(err.message); }
    e.target.value = '';
  };

  // Chat theo ngữ cảnh paper: dùng lại cuộc trò chuyện gần nhất của paper này.
  let chatId = null;
  try { chatId = (await api('/api/chats')).find((c) => c.context === slug && c.kind !== 'task')?.id || null; } catch {}
  if (!live()) return;
  mountChat($('#chatBox'), { chatId, context: slug, contextLabel: p.title, onEvent: async (ev) => {
    if (ev.t === 'state' && ev.state === 'idle') { try { drawTimeline((await api(`/api/papers/${slug}`)).notes); } catch {} }
  } });
}

// ---------------- Chọn model (chat, việc mới, bàn giao). Mọi chuỗi giao diện của tính năng này nằm ở đây. ----------------
const MODEL_T = {
  model: __("Mô hình"), effort: __("Mức suy luận"), def: __("Model mặc định"), defOf: (m) => `${__("Mặc định ({0})", [m])}`, effortDef: __("Effort mặc định"), other: __("Khác…"),
  ask: __("Tên model (chữ, số, . _ : / @ -; tối đa 80 ký tự)"), bad: __("Tên model không hợp lệ"),
  applied: __("Model mới áp dụng từ tin nhắn tiếp theo"), defaultLabel: __("model mặc định"),
  handoffTo: __("Tiếp tục bằng"), handoffGo: __("Bàn giao"), back: __("← Chọn agent khác"),
  pickTitle: __("Chọn agent & model"), runAgent: __("Chạy agent"), cancelled: __("Đã hủy"), processInbox: __("Xử lý inbox"),
};
const MODEL_OK = /^[A-Za-z0-9._:/@-]{1,80}$/;
const modelCache = new Map(); // agent -> { at, p }
function agentModels(agent) {
  const hit = modelCache.get(agent);
  if (hit && Date.now() - hit.at < 5 * 60e3) return hit.p;
  const p = api(`/api/agents/${encodeURIComponent(agent)}/models`).catch(() => ({ models: [], efforts: [], free: true, default: null }));
  modelCache.set(agent, { at: Date.now(), p });
  return p;
}
function modelOptions(info, cur) {
  const T = MODEL_T;
  const list = info.models || [];
  return `<option value="">${info.default ? esc(T.defOf(info.default)) : T.def}</option>
    ${list.map((m) => `<option value="${esc(m.id)}">${esc(m.label ? __(m.label) : m.id)}</option>`).join('')}
    ${cur && !list.some((m) => m.id === cur) ? `<option value="${esc(cur)}">${esc(cur)}</option>` : ''}
    ${info.free ? `<option value="__other">${T.other}</option>` : ''}`;
}
const effortOptions = (info) => `<option value="">${MODEL_T.effortDef}</option>${(info.efforts || []).map((e) => `<option value="${esc(e)}">${esc(e)}</option>`).join('')}`;
// Gắn cặp ô model/effort cho một agent; onChange({model, effort}) khi người dùng đổi. Trả về hàm nạp lại theo agent.
function bindModelPicker(modelSel, effortSel, { onChange } = {}) {
  let last = { model: '', effort: '' };
  let seq = 0;
  const load = async (agent, cur = {}) => {
    const my = ++seq;
    modelSel.disabled = true;
    const info = await agentModels(agent);
    if (my !== seq) return;
    modelSel.innerHTML = modelOptions(info, cur.model || '');
    modelSel.value = cur.model || '';
    modelSel.title = info.note || '';
    if (effortSel) { effortSel.innerHTML = effortOptions(info); effortSel.value = (info.efforts || []).includes(cur.effort) ? cur.effort : ''; effortSel.hidden = !(info.efforts || []).length; }
    modelSel.hidden = !info.free && !(info.models || []).length && !info.default;
    modelSel.disabled = false;
    last = { model: modelSel.value, effort: effortSel?.value || '' };
  };
  modelSel.onchange = async () => {
    if (modelSel.value === '__other') {
      const generation = seq;
      const v = (await ui.ask(MODEL_T.ask, { initial: '', label: __("Chọn") }) || '').trim();
      if (generation !== seq || !modelSel.isConnected) return;
      if (!v) { modelSel.value = last.model; return; }
      if (!MODEL_OK.test(v)) { toast(MODEL_T.bad); modelSel.value = last.model; return; }
      if (![...modelSel.options].some((o) => o.value === v)) modelSel.querySelector('option[value="__other"]').insertAdjacentHTML('beforebegin', `<option value="${esc(v)}">${esc(v)}</option>`);
      modelSel.value = v;
    }
    last.model = modelSel.value;
    onChange?.({ model: modelSel.value || null, effort: effortSel?.value || null });
  };
  if (effortSel) effortSel.onchange = () => { last.effort = effortSel.value; onChange?.({ model: modelSel.value || null, effort: effortSel.value || null }); };
  return { load, value: () => ({ model: modelSel.value && modelSel.value !== '__other' ? modelSel.value : null, effort: effortSel?.value || null }) };
}

function lastAgentPick() {
  try { const x = JSON.parse(localStorage.getItem('hub.lastAgent') || 'null'); return x && typeof x === 'object' ? x : {}; } catch { return {}; }
}
function saveAgentPick({ agent, model = null, effort = null }) {
  if (!agent) return;
  try { localStorage.setItem('hub.lastAgent', JSON.stringify({ agent, model: model || null, effort: effort || null })); } catch {}
}
function availableAgents() {
  return Object.entries(status.agents || {}).filter(([, a]) => a.available);
}
function preferredAgent(avail, explicit = '') {
  if (explicit && avail.some(([k]) => k === explicit)) return explicit;
  const saved = lastAgentPick().agent;
  if (saved && avail.some(([k]) => k === saved)) return saved;
  return avail[0]?.[0] || '';
}
function preferredModelFor(agent, explicit = {}) {
  const saved = lastAgentPick();
  const same = saved.agent === agent;
  return {
    model: explicit.model ?? (same ? saved.model || '' : ''),
    effort: explicit.effort ?? (same ? saved.effort || '' : ''),
  };
}

// Hộp thoại chọn agent + model + effort dùng chung cho mọi tác vụ AI (plugin, xử lý inbox…). Trả về {agent, model, effort} hoặc null nếu hủy.
async function agentPickDialog({ title = MODEL_T.pickTitle, subtitle = '', prompt = '', okLabel = MODEL_T.runAgent, agent = '', model = null, effort = null } = {}) {
  if (!Object.keys(status.agents || {}).length) await refreshStatus();
  const avail = availableAgents();
  if (!avail.length) { toast(__("Agent chưa sẵn sàng")); return null; }
  const initAgent = preferredAgent(avail, agent);
  const initModel = preferredModelFor(initAgent, { model: model || undefined, effort: effort || undefined });
  if ($('#agentPickDlg')) return null;
  const wrap = document.createElement('dialog');
  wrap.id = 'agentPickDlg';
  wrap.className = 'shell-dialog';
  wrap.setAttribute('aria-label', title);
  wrap.innerHTML = `<form class="dlg">
    <h3>${esc(title)}</h3>
    ${subtitle ? `<p class="small muted dlgsub">${esc(subtitle)}</p>` : ''}
    ${prompt ? `<details class="small" open><summary>${__("Nội dung sẽ gửi cho agent")}</summary><pre class="code dlgprompt">${esc(prompt)}</pre></details>` : ''}
    <label class="afield"><span>${__("Agent")}</span><select id="dlgAgent">${avail.map(([k, a]) => `<option value="${esc(k)}">${esc(a.label)}</option>`).join('')}</select></label>
    <label class="afield" id="dlgModelWrap"><span>${MODEL_T.model}</span><select id="dlgModel"></select></label>
    <label class="afield" id="dlgEffortWrap" hidden><span>${MODEL_T.effort}</span><select id="dlgEffort"></select></label>
    <div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dlgNo">${__("Hủy")}</button><button class="primary" id="dlgOk" type="submit">${esc(okLabel)}</button></div>
  </form>`;
  mountDialog(wrap);
  const aSel = $('#dlgAgent', wrap), mSel = $('#dlgModel', wrap), eSel = $('#dlgEffort', wrap);
  const mWrap = $('#dlgModelWrap', wrap), eWrap = $('#dlgEffortWrap', wrap);
  aSel.value = initAgent;
  const picker = bindModelPicker(mSel, eSel);
  const syncLoad = async (a, cur) => {
    $('#dlgOk', wrap).disabled = true;
    await picker.load(a, cur);
    if (!wrap.isConnected || aSel.value !== a) return;
    mWrap.hidden = mSel.hidden;
    eWrap.hidden = eSel.hidden;
    $('#dlgOk', wrap).disabled = false;
  };
  syncLoad(initAgent, initModel);
  aSel.onchange = () => syncLoad(aSel.value, preferredModelFor(aSel.value));
  aSel.focus();
  return new Promise((resolve) => {
    let result = null;
    wrap.addEventListener('close', () => resolve(result), { once: true });
    $('#dlgNo', wrap).onclick = () => wrap.close();
    $('.dlg', wrap).onsubmit = (e) => {
      e.preventDefault();
      const pick = { agent: aSel.value, ...picker.value() };
      saveAgentPick(pick);
      result = pick;
      wrap.close();
    };
  });
}

// ---------------- Khung chat ----------------
const CHAT_EMPTY = `<div class="chatempty" id="cempty"><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12a8 8 0 01-11.6 7.1L4 20l1-4.6A8 8 0 1121 12z"/></svg><b>${__("Hỏi agent ở PC lab")}</b><span class="small muted">${__("Tóm tắt paper, thêm paper từ link, đọc ảnh chụp bảng/hình, viết nháp blog… Dán ảnh bằng Ctrl+V, hoặc kéo thả ảnh và file (PDF, CSV…) vào đây.")}</span></div>`;
function mountChat(el, { chatId = null, context = '', contextLabel = '', title = '', onCreate, onEvent, onNew, preload = null } = {}) {
  const agents = Object.entries(status.agents || {});
  const rehearsalHelp = __("Khi lượt chạy kết thúc, Hub cất thay đổi của các file được theo dõi. Xem từng thay đổi trong chat rồi chọn Áp dụng hoặc Bỏ.");
  let rehearsalRun = false;
  el.classList.add('chat');
  el.dataset.drop = __("Thả ảnh hoặc file vào đây");
  el.innerHTML = `
    <div class="chathead">
      <span class="avatar">${icon('bot')}</span>
      <div class="grow" style="min-width:0">
        <div class="agentpick"><select id="agentSel" class="agentsel" aria-label="${__("Agent")}">${agents.map(([k, a]) => `<option value="${esc(k)}" ${a.available ? '' : 'disabled'}>${esc(a.label)}${a.available ? '' : a.api ? __(" (thiếu khóa)") : __(" (chưa cài)")}</option>`).join('')}</select>
          <select id="modelSel" class="modelsel" aria-label="${MODEL_T.model}"></select><select id="effortSel" class="modelsel" aria-label="${MODEL_T.effort}" hidden></select></div>
        <div class="small muted chatsub"><span class="dot" id="dot"></span><span id="state" role="status">${__("Sẵn sàng")}</span><span class="ctok" id="ctok" hidden></span><span class="ctx ellipsis">${__("Ngữ cảnh:")} ${esc(context ? contextLabel || context : __("toàn bộ Wishbench"))}</span></div>
      </div>
      <div class="chatacts"><span class="hwrap"><button class="ghost small" id="handoff" title="${esc(__("Chuyển cuộc này sang agent hoặc tài khoản khác (khi hết quota)"))}" hidden>${__("⇄ Bàn giao")}</button></span>
      <button class="ghost small" id="fullConv" title="${esc(__("Đọc toàn bộ cuộc trò chuyện như một tài liệu: mục lục, tìm, chép, tải, in"))}" hidden>${__("Toàn bộ cuộc trò chuyện")}</button>
      <button class="ghost small" id="sumChat" title="${esc(__("Agent tóm tắt cuộc chat, lưu vào ghi chú và đề xuất ghi nhớ"))}" hidden>${__("📝 Tóm tắt & lưu")}</button>
      <button class="ghost small" id="newChat" title="${esc(__("Bắt đầu cuộc trò chuyện mới"))}">${icon('plus')} ${__("Mới")}</button></div>
    </div>
    <div class="small sumbar" id="rehearsalRun" hidden><b>${__("Diễn tập")}</b> · ${esc(rehearsalHelp)}</div>
    <div class="small sumbar" id="sumInfo" hidden></div>
    <div class="msgwrap"><div class="msgs" id="msgs">${CHAT_EMPTY}</div><button type="button" class="tobottom" id="tobottom" hidden aria-label="${esc(__("Xuống cuối"))}">↓</button></div>
    <div class="qwrap" id="qwrap" hidden></div>
    <p class="small muted" id="rehearsalWarning" hidden>${esc(rehearsalHelp)} ${__("Thay đổi từ bên ngoài Wishbench trong lúc diễn tập có thể bị cất cùng thay đổi của agent.")}</p>
    <div class="composer" id="composer">
      <div class="promptmenu" id="promptmenu" hidden></div>
      <div class="atts" id="atts" hidden></div>
      <textarea id="inp" aria-label="${esc(__("Nhắn cho agent…"))}" rows="1" placeholder="${esc(matchMedia('(pointer: coarse)').matches ? __("Nhắn cho agent…") : __("Nhắn cho agent… (Enter gửi, Shift+Enter xuống dòng)"))}"></textarea>
      <div class="crow">
        <label class="iconbtn" title="${esc(__("Đính kèm ảnh"))}" aria-label="${esc(__("Đính kèm ảnh"))}">${icon('image')}<input type="file" id="imgIn" accept="image/png,image/jpeg,image/gif,image/webp" multiple class="sr-only" aria-label="${esc(__("Đính kèm ảnh"))}"></label>
        <label class="iconbtn" title="${esc(__("Đính kèm file (PDF, CSV, mã, văn bản…; tối đa 4 file, 25 MB mỗi file)"))}" aria-label="${esc(__("Đính kèm file"))}">${icon('clip')}<input type="file" id="fileIn" multiple class="sr-only" aria-label="${esc(__("Đính kèm file"))}"></label>
        <button type="button" class="small ghost rehbtn" id="rehearse" aria-pressed="false" aria-describedby="rehearsalWarning" title="${esc(rehearsalHelp)}">${__("Diễn tập")}</button>
        <span class="grow faint small">${__("Rớt mạng thì agent vẫn chạy tiếp ở PC lab.")}</span>
        <button id="stop" class="small" hidden>${__("Dừng")}</button>
        <button class="primary sendbtn" id="send" aria-label="${esc(__("Gửi"))}">${icon('send')}</button>
      </div>
    </div>
    <div class="err" id="cerr" role="alert"></div>`;

  const msgs = $('#msgs', el), inp = $('#inp', el), cerr = $('#cerr', el);
  // Đính kèm chờ gửi: {kind: 'img'|'file', file?, url?, ref?} — ref là tên đã có trên server (nhánh mới điền sẵn).
  mountTemplates(inp, $('#promptmenu', el), { __, api, esc });
  let pending = [];
  const drawAtts = () => {
    const a = $('#atts', el);
    a.hidden = !pending.length;
    a.innerHTML = pending.map((p, i) => p.kind === 'img'
      ? `<span class="att"><img src="${p.url}" alt=""><button type="button" data-rm="${i}" aria-label="${esc(__("Bỏ ảnh"))}">×</button></span>`
      : `<span class="att attf" title="${esc(p.file?.name || fileOrig(p.ref))}">${icon('file')}<span class="attname">${esc(p.file?.name || fileOrig(p.ref))}</span>${p.file ? `<span class="faint">${fsize(p.file.size)}</span>` : ''}<button type="button" data-rm="${i}" aria-label="${esc(__("Bỏ file"))}">×</button></span>`).join('');
  };
  const IMG_OK = /^image\/(png|jpeg|gif|webp)$/;
  // asFile: chọn từ nút ghim (ảnh cũng gửi như file, không xem trước).
  const addFiles = (files, asFile = false) => {
    for (const f of files) {
      const img = !asFile && IMG_OK.test(f.type);
      if (img) {
        if (f.size > 10 * 1024 * 1024) { cerr.textContent = __("Ảnh tối đa 10 MB"); continue; }
        if (pending.filter((p) => p.kind === 'img').length >= 4) { cerr.textContent = __("Tối đa 4 ảnh mỗi tin"); break; }
        pending.push({ kind: 'img', file: f, url: URL.createObjectURL(f) });
      } else {
        if (f.size > 25 * 1024 * 1024) { cerr.textContent = __("{0}: file tối đa 25 MB", [f.name]); continue; }
        if (!f.size) { cerr.textContent = __("{0}: file rỗng", [f.name]); continue; }
        if (pending.filter((p) => p.kind === 'file').length >= 4) { cerr.textContent = __("Tối đa 4 file mỗi tin"); break; }
        pending.push({ kind: 'file', file: f });
      }
    }
    drawAtts();
  };
  $('#atts', el).onclick = (e) => { const b = e.target.closest('[data-rm]'); if (b) { const p = pending[b.dataset.rm]; if (p.url && p.file) URL.revokeObjectURL(p.url); pending.splice(+b.dataset.rm, 1); drawAtts(); } };
  $('#imgIn', el).onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
  $('#fileIn', el).onchange = (e) => { addFiles([...e.target.files], true); e.target.value = ''; };
  inp.addEventListener('paste', (e) => { const fs = [...(e.clipboardData?.files || [])]; if (fs.length) { e.preventDefault(); addFiles(fs); } });
  el.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); el.classList.add('drop'); } });
  el.addEventListener('dragleave', (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove('drop'); });
  el.addEventListener('drop', (e) => { el.classList.remove('drop'); if (e.dataTransfer.files.length) { e.preventDefault(); addFiles([...e.dataTransfer.files]); } });
  const grow = () => { inp.style.height = 'auto'; inp.style.height = `${Math.min(inp.scrollHeight, 220)}px`; };
  inp.addEventListener('input', grow);
  let es = null, count = 0, alive = true, isRunning = false, reconnectTimer = null;
  // Tổng token/chi phí của cả cuộc chat (cộng các sự kiện usage), hiện ở dòng trạng thái.
  let tot = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0, est: false, turns: 0 };
  const drawTot = () => {
    const t = $('#ctok', el); if (!t) return;
    t.hidden = !tot.turns;
    if (!tot.turns) return;
    t.textContent = tot.unreported && !(tot.input || tot.output || tot.usd) ? __("Nhà cung cấp không báo mức sử dụng") : `Σ ${__("{0} token", [ktok(tot.input + tot.cacheWrite + tot.output)])}${tot.usd ? ` · ${tot.est ? '≈' : ''}${usd(tot.usd)}` : ''}`;
    t.title = [__("Cả cuộc chat ({0} lượt)", [tot.turns]), __("Token vào {0}, ra {1}", [tot.input + tot.cacheWrite, tot.output]), tot.cacheRead ? __("đọc cache {0}", [tot.cacheRead]) : '', tot.est ? __("Chi phí tương đương giá API; với gói Pro/Max không bị trừ tiền") : ''].filter(Boolean).join(' · ');
  };
  const firstAvail = preferredAgent(agents.filter(([, a]) => a.available));
  if (firstAvail) $('#agentSel', el).value = firstAvail;
  let curAgent = $('#agentSel', el).value;
  // Model/effort: cuộc đã có thì lưu ngay (áp dụng từ tin kế tiếp); cuộc mới thì gửi kèm khi tạo.
  const picker = bindModelPicker($('#modelSel', el), $('#effortSel', el), {
    onChange: async (v) => {
      saveAgentPick({ agent: curAgent, ...v });
      if (!chatId) return;
      try { await api(`/api/chats/${chatId}`, { method: 'PATCH', json: v }); toast(MODEL_T.applied); } catch (e) { cerr.textContent = e.message; }
    },
  });
  $('#agentSel', el).addEventListener('change', async () => {
    const next = $('#agentSel', el).value;
    if (chatId) {
      try {
        await api(`/api/chats/${chatId}`, { method: 'PATCH', json: { agent: next, model: null, effort: null } });
        curAgent = next;
        saveAgentPick({ agent: next });
        cerr.textContent = '';
        picker.load(next);
        onEvent?.({ t: 'agent', agent: next });
      } catch (e) {
        $('#agentSel', el).value = curAgent;
        cerr.textContent = e.message;
      }
      return;
    }
    curAgent = next;
    saveAgentPick({ agent: next });
    picker.load(next);
  });
  let runModel = null, runEffort = null; // model của lần chạy đang hiện (từ sự kiện state/model)
  const modelLabel = () => `${runModel || MODEL_T.defaultLabel}${runEffort ? ` · ${runEffort}` : ''}`;

  const setRunning = (r) => {
    isRunning = r;
    $('#rehearsalRun', el).hidden = !(r && rehearsalRun);
    $('#dot', el).className = `dot ${r ? 'run' : ''}`;
    const message = r ? __("Agent đang làm việc…") : __("Sẵn sàng");
    if ($('#state', el).textContent !== message) $('#state', el).textContent = message;
    $('#stop', el).hidden = !r;
    // Đang chạy vẫn gõ và bấm được: tin mới vào hàng đợi, gửi lần lượt khi agent xong.
    const sb = $('#send', el);
    if (sb.classList.contains('queuing') !== r) {
      sb.classList.toggle('queuing', r);
      sb.innerHTML = r ? `${icon('plus')}<span>${__("Thêm vào hàng đợi")}</span>` : icon('send');
      sb.setAttribute('aria-label', r ? __("Thêm vào hàng đợi") : __("Gửi"));
    }
    $('#fullConv', el).hidden = !chatId || !count;
    if (r) $('#agentSel', el).disabled = true;
    $('#sumChat', el).hidden = r || !chatId || !hasAnswer;
    $('#handoff', el).hidden = r || !chatId || !count || agents.filter(([, a]) => a.available).length < 2;
  };
  // Bàn giao: chọn agent đích, Hub tạo cuộc mới với gói bối cảnh rồi chạy tiếp.
  const handoffMenu = (anchor) => {
    el.querySelectorAll('.hpop').forEach((x) => x.remove());
    const cur = $('#agentSel', el).value;
    const opts = agents.filter(([k, a]) => a.available && k !== cur);
    const list = `<div class="small muted" style="padding:4px 10px">${MODEL_T.handoffTo}</div>${opts.map(([k, a]) => `<button type="button" data-to="${esc(k)}">${esc(a.label)}</button>`).join('')}`;
    anchor.insertAdjacentHTML('afterend', `<div class="cpop hpop" role="menu">${list}</div>`);
    const pop = anchor.parentElement.querySelector('.hpop');
    const hints = () => api('/api/usage').then((u) => { for (const a of u.agents) { const b = pop.querySelector(`[data-to="${CSS.escape(a.id)}"]`); const h = usageHint(a); if (b && h) b.insertAdjacentHTML('beforeend', ` <span class="small ${h.warn ? 'errtext' : 'muted'}">· ${esc(h.text)}</span>`); } }).catch(() => {});
    hints();
    // Bước 2: chọn model/effort cho agent đích (mặc định = model mặc định của agent đó), rồi bàn giao.
    pop.onclick = async (e) => {
      e.stopPropagation(); // nội dung pop được thay ngay bên dưới: đừng để bộ đóng-khi-bấm-ra-ngoài tưởng là bấm ra ngoài
      if (e.target.closest('[data-hback]')) { pop.innerHTML = list; hints(); return; }
      const b = e.target.closest('[data-to]');
      if (b) {
        const to = b.dataset.to;
        pop.innerHTML = `<div class="hostep"><div class="small muted">${MODEL_T.handoffTo} <b>${esc(status.agents[to]?.label || to)}</b></div>
          <select id="hoModel" class="modelsel" aria-label="${MODEL_T.model}"></select><select id="hoEffort" class="modelsel" aria-label="${MODEL_T.effort}" hidden></select>
          <div class="row"><button type="button" class="ghost small" data-hback>${MODEL_T.back}</button><span class="grow"></span><button type="button" class="primary small" data-hgo="${esc(to)}">${MODEL_T.handoffGo}</button></div></div>`;
        const hp = bindModelPicker($('#hoModel', pop), $('#hoEffort', pop));
        pop.hp = hp;
        hp.load(to);
        return;
      }
      const go = e.target.closest('[data-hgo]'); if (!go) return;
      const pick = pop.hp?.value() || {};
      pop.remove();
      try {
        const r = await api(`/api/chats/${chatId}/handoff`, { method: 'POST', json: { agent: go.dataset.hgo, ...pick } });
        toast(r.queued ? __("Đã bàn giao, agent mới đang chạy. {0} tin chờ gửi đã chuyển sang và đang tạm dừng.", [r.queued]) : __("Đã bàn giao, agent mới đang chạy"));
        if (location.hash.startsWith('#/chat')) location.hash = `#/chat/${r.id}`;
        else open(r.id);
      } catch (err) { cerr.textContent = err.message; }
    };
  };
  let hasAnswer = false;
  const showSummary = (sm) => {
    const box = $('#sumInfo', el);
    box.hidden = !sm;
    if (sm?.pending) { box.textContent = __("Đang lưu tóm tắt…"); return; }
    if (sm) box.innerHTML = `${__("📝 Tóm tắt lưu ở")} <a href="#/files/${encodeURIComponent(sm.path)}">${esc(sm.path)}</a> ${__("· {0}. Ghi nhớ agent đề xuất nằm ở <a href=\"#/memory\">Memory</a>.", [ago(sm.at)])}`;
  };
  const renderMsgBody = (d) => {
    const body = $('.mbody', d);
    if (!body) return;
    if (d.dataset.view === 'raw') body.innerHTML = `<pre class="mraw">${esc(d.dataset.raw)}</pre>`;
    else body.innerHTML = md(d.dataset.raw);
  };
  const atBottom = () => msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 80;
  function add(ev, replay = false) {
    const stick = !replay && atBottom();
    $('#cempty', el)?.remove();
    if (ev.t === 'user') { rehearsalRun = !!ev.rehearse; $('#agentSel', el).disabled = true; msgs.insertAdjacentHTML('beforeend', `<div class="msg me">${(ev.images || []).length ? `<div class="mimgs">${ev.images.map((n) => `<a href="/api/chats/${chatId}/images/${n}" target="_blank" rel="noopener"><img src="/api/chats/${chatId}/images/${n}" alt="${esc(__("Ảnh đính kèm"))}" loading="lazy"></a>`).join('')}</div>` : ''}${fileChips(chatId, ev.files)}${esc(ev.text)}${chatId && ev.n != null ? `<div class="mact"><button type="button" class="ghost small" data-branch="${ev.n}" title="${esc(__("Mở cuộc chat mới từ trước tin nhắn này, điền sẵn tin để sửa; cuộc cũ giữ nguyên"))}">${__("Sửa và thử lại")}</button><button type="button" class="ghost small" data-rewind="${ev.n}" title="${esc(__("Như rẽ nhánh, và hoàn tác các file agent đã đổi từ lượt này trở đi"))}">↶ ${__("Tua lại")}</button></div>` : ''}</div>`); }
    else if (ev.t === 'cli-notice') showCliNotice(msgs, ev.text, __);
    else if (ev.t === 'text') {
      hasAnswer = true;
      const last = msgs.lastElementChild;
      if (ev.delta && last?.classList.contains('ai')) { last.dataset.raw += ev.text; renderMsgBody(last); }
      else {
        const d = document.createElement('div'); d.className = 'msg ai'; d.dataset.raw = ev.text; d.dataset.view = 'md';
        d.innerHTML = `<div class="mbody">${md(ev.text)}</div><div class="mact"><span class="mmodel" title="${MODEL_T.model}">${esc(modelLabel())}</span><button type="button" class="ghost small" data-viewmsg title="${esc(__("Mở rộng để đọc Markdown"))}">${__("Đọc")}</button><button type="button" class="ghost small" data-rawmsg aria-pressed="false" title="${esc(__("Xem dạng văn bản thô (raw)"))}">${__("Văn bản thô")}</button><button type="button" class="ghost small" data-copymsg title="${esc(__("Chép câu trả lời"))}">${__("Chép")}</button></div>`;
        msgs.append(d);
      }
    } else if (ev.t === 'tool') {
      // Các bước gọi tool liền nhau gom vào một khối thu gọn.
      let box = msgs.lastElementChild;
      if (!box?.classList.contains('tools')) { box = document.createElement('details'); box.className = 'tools'; box.innerHTML = '<summary></summary><div class="tlist"></div>'; box.dataset.n = '0'; box.dataset.bad = '0'; msgs.append(box); }
      const bad = /✕|bị chặn|denied|blocked/i.test(`${ev.name} ${ev.detail}`);
      const nm = String(ev.name).replace(/\s*✕\s*$/, '');
      box.dataset.n = +box.dataset.n + 1; if (bad) box.dataset.bad = +box.dataset.bad + 1;
      $('.tlist', box).insertAdjacentHTML('beforeend', `<div class="tool ${bad ? 'bad' : ''}"><span class="tname">${esc(nm)}</span><span class="ellipsis">${esc(ev.detail)}</span></div>`);
      $('summary', box).innerHTML = `<span class="tico">⚙</span><b>${box.dataset.n} ${__("bước")}</b>${+box.dataset.bad ? ` <span class="errtext">${__("· {0} bị chặn", [box.dataset.bad])}</span>` : ''}<span class="ellipsis muted">· ${esc(nm)} ${esc(ev.detail)}</span>`;
    }
    else if (ev.t === 'error' || ev.t === 'cli-error') {
      const last = msgs.lastElementChild;
      if (last?.classList.contains('ai') && last.dataset.raw === ev.text) last.remove();
      const lim = /usage limit|rate.?limit|hit your limit|limit reached|quota|too many requests|\b429\b|overloaded/i.test(ev.text || '');
      msgs.insertAdjacentHTML('beforeend', `<div class="msg error" ${replay ? '' : 'role="alert"'}>${esc(trServer(ev.text))}${lim ? __("<div style=\"margin-top:6px\"><span class=\"hwrap\"><button type=\"button\" class=\"small\" data-handoff>⇄ Hết quota? Chuyển sang agent/tài khoản khác</button></span></div>") : ''}</div>`);
    }
    else if (ev.t === 'changes') {
      const fl = ev.files || [];
      msgs.insertAdjacentHTML('beforeend', `<div class="chg">${icon('pen')}<span class="grow">${__("Agent đã đổi <b>{0} file</b>:", [fl.length + (ev.more || 0)])} <span class="muted">${fl.slice(0, 4).map((f) => esc(f.path)).join(', ')}${fl.length > 4 ? '…' : ''}</span></span><a class="small" href="#/tasks/${chatId}">${__("Xem thay đổi · hoàn tác")}</a></div>`);
    }
    else if (ev.t === 'reverted') msgs.insertAdjacentHTML('beforeend', `<div class="chg">${icon('undo')}<span class="grow">${__("Đã hoàn tác {0} file:", [ev.paths.length])} <span class="muted">${ev.paths.slice(0, 4).map(esc).join(', ')}${ev.paths.length > 4 ? '…' : ''}</span></span></div>`);
    else if (ev.t === 'rehearsal') {
      const ST = { A: __("mới"), M: __("sửa"), D: __("xóa") };
      msgs.insertAdjacentHTML('beforeend', `<div class="chg reh" data-b="${esc(ev.before)}" data-a="${esc(ev.after)}"><div class="row" style="width:100%"><span class="pill warn">${__("Diễn tập")}</span><span class="grow">${__("Đã cất thay đổi của {0} file", [(ev.stashed || ev.files).length])}</span>
        <span class="rehact"><button type="button" class="small primary" data-reh="apply">${__("Áp dụng")}</button><button type="button" class="small ghost" data-reh="discard">${__("Bỏ")}</button></span></div>
        <div class="small muted">${esc(rehearsalHelp)}</div>
        <div class="rfiles">${ev.files.map((f) => `<div class="rfile"><div class="row"><span class="pill">${ST[f.status] || esc(f.status)}</span><code class="grow ellipsis">${esc(f.path)}</code><button type="button" class="small ghost" data-rshow="${esc(f.path)}">${__("Xem")}</button></div><div class="tdiff" hidden></div></div>`).join('')}</div>
        ${ev.uncovered?.length ? `<p class="small">${__("Không được cất, vẫn còn trên đĩa:")} ${ev.uncovered.map(esc).join(', ')}</p>` : ''}
        ${ev.removed?.length ? `<p class="small">${__("Không được cất, đã bị xóa:")} ${ev.removed.map(esc).join(', ')}</p>` : ''}
        ${(ev.conflicts || []).length ? `<p class="small errtext">${__("{0} file không cất được (đã bị sửa trong lúc chạy), vẫn giữ thay đổi:", [ev.conflicts.length])} ${ev.conflicts.map((c) => esc(c.path)).join(', ')}</p>` : ''}</div>`);
    }
    else if (ev.t === 'rehearsal-done') {
      const card = [...msgs.querySelectorAll('.reh')].find((x) => x.dataset.b === ev.before && x.dataset.a === ev.after);
      if (card) {
        card.classList.add('rdone');
        card.querySelector('.rehact').innerHTML = ev.action === 'apply'
          ? `<span class="small oktext">${__("Đã áp dụng {0} file", [ev.done.length])}</span>${ev.conflicts.length ? ` <span class="small errtext">· ${__("{0} file bỏ qua vì đã đổi", [ev.conflicts.length])}</span>` : ''}`
          : `<span class="small muted">${__("Đã bỏ")}</span>`;
      }
    }
    else if (ev.t === 'branch') msgs.insertAdjacentHTML('beforeend', `<div class="chg">⑂ <span class="grow">${__("Rẽ nhánh từ")} <a href="#/chat/${esc(ev.from)}">${esc(ev.title || ev.from)}</a>${ev.rewind ? ` · ${__("đã hoàn tác {0} file", [ev.reverted || 0])}${ev.conflicts ? ` · <span class="errtext">${__("{0} file giữ nguyên vì đã sửa sau", [ev.conflicts])}</span>` : ''}` : ''}</span></div>`);
    else if (ev.t === 'model') runModel = ev.model || runModel;
    else if (ev.t === 'usage') {
      // Token và chi phí của lượt này, ghi ở chân câu trả lời cuối.
      const answer = [...msgs.querySelectorAll('.msg.ai')].at(-1);
      const user = [...msgs.querySelectorAll('.msg.me')].at(-1);
      const last = answer && (!user || user.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING) ? answer : null;
      const txt = usageText(ev);
      tot.unreported ||= ev.reported === false;
      tot.turns++; tot.input += ev.input || 0; tot.output += ev.output || 0; tot.cacheRead += ev.cacheRead || 0; tot.cacheWrite += ev.cacheWrite || 0;
      if (ev.usd != null) { tot.usd += ev.usd; tot.est ||= !!ev.est; }
      drawTot();
      if (!last && txt) msgs.insertAdjacentHTML('beforeend', `<p class="small muted">${esc(txt)}</p>`);
      if (last && txt) { let u = $('.musage', last); if (!u) { u = document.createElement('span'); u.className = 'musage'; const mm = $('.mmodel', last); if (mm) mm.after(u); else $('.mact', last)?.prepend(u); } u.textContent = txt; u.title = usageTitle(ev); }
    }
    else if (ev.t === 'summary') showSummary(ev.summary);
    else if (ev.t === 'state') { if (ev.state === 'idle' && $('#sumInfo', el).textContent === __("Đang lưu tóm tắt…")) showSummary(null); if (ev.state === 'running') { runModel = ev.model || null; runEffort = ev.effort || null; } setRunning(ev.state === 'running'); }
    if (!replay) {
      if (stick || ev.t === 'user') msgs.scrollTop = msgs.scrollHeight;
      $('#tobottom', el).hidden = atBottom();
      $('#fullConv', el).hidden = !chatId;
      onEvent?.(ev);
    }
  }

  // Hàng đợi tin nhắn (lưu ở server): bong bóng chờ gửi dưới cuộc trò chuyện, sửa/bỏ từng tin, thanh tạm dừng.
  let queue = [], qPaused = null, qEdit = null; // qEdit: {id, draft} tin đang sửa
  const Q_REASON = { stopped: __("agent bị dừng"), error: __("lần chạy trước bị lỗi"), quota: __("agent hết quota"), restart: __("Hub vừa khởi động lại"), handoff: __("chuyển sang từ cuộc bàn giao, xem lại trước khi gửi") };
  const drawQueue = () => {
    const w = $('#qwrap', el);
    if (qEdit && !queue.some((q) => q.id === qEdit.id)) qEdit = null;
    w.hidden = !queue.length;
    if (!queue.length) { w.innerHTML = ''; return; }
    const focused = document.activeElement?.matches?.('#qwrap textarea');
    w.innerHTML = (qPaused ? `<div class="qpause" role="status"><b>${__("Hàng đợi tạm dừng")}</b><span class="small muted">· ${esc(Q_REASON[qPaused] || qPaused)}</span><span class="grow"></span><button type="button" class="small primary" data-qresume>${__("Tiếp tục")}</button><button type="button" class="small ghost" data-qclear>${__("Xóa hàng đợi")}</button></div>` : '')
      + queue.map((q, i) => `<div class="qmsg" data-qid="${esc(q.id)}">
        <div class="qhead small"><span class="qlabel">${__("Chờ gửi #{0}", [i + 1])}</span><span class="grow"></span>${qEdit?.id === q.id ? '' : `<button type="button" class="ghost small" data-qedit>${__("Sửa")}</button><button type="button" class="ghost small" data-qrm>${__("Bỏ")}</button>`}</div>
        ${(q.images || []).length ? `<div class="mimgs">${q.images.map((n) => `<img src="/api/chats/${chatId}/images/${esc(n)}" alt="${esc(__("Ảnh đính kèm"))}" loading="lazy">`).join('')}</div>` : ''}${fileChips(chatId, q.files)}
        ${qEdit?.id === q.id ? `<textarea class="qedit" rows="3" aria-label="${esc(__("Sửa tin trong hàng đợi"))}">${esc(qEdit.draft)}</textarea><div class="row qeditrow"><span class="grow"></span><button type="button" class="ghost small" data-qcancel>${__("Hủy")}</button><button type="button" class="primary small" data-qsave>${__("Lưu")}</button></div>` : `<div class="qtext">${esc(q.text)}</div>`}
      </div>`).join('');
    if (focused) $('#qwrap textarea', el)?.focus();
  };
  const setQueue = (st) => { if (!st) return; queue = Array.isArray(st.queue) ? st.queue : []; qPaused = st.paused ?? st.queuePaused ?? null; drawQueue(); };
  $('#qwrap', el).addEventListener('input', (e) => { if (e.target.matches('textarea.qedit') && qEdit) qEdit.draft = e.target.value; });
  $('#qwrap', el).addEventListener('keydown', (e) => { if (e.target.matches('textarea.qedit') && e.key === 'Escape') { e.stopPropagation(); qEdit = null; drawQueue(); } });
  $('#qwrap', el).addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !chatId) return;
    const qid = b.closest('[data-qid]')?.dataset.qid;
    const call = (p, opts) => api(`/api/chats/${chatId}/queue${p}`, opts).then(setQueue, (err) => { cerr.textContent = err.message; });
    if (b.matches('[data-qresume]')) return call('/resume', { method: 'POST' });
    if (b.matches('[data-qclear]')) { if (confirm(__("Bỏ hết {0} tin đang chờ gửi?", [queue.length]))) call('', { method: 'DELETE' }); return; }
    if (b.matches('[data-qrm]')) return call(`/${encodeURIComponent(qid)}`, { method: 'DELETE' });
    if (b.matches('[data-qedit]')) {
      qEdit = { id: qid, draft: queue.find((x) => x.id === qid)?.text || '' };
      drawQueue();
      const t = $('#qwrap textarea', el);
      t?.focus(); t?.setSelectionRange(t.value.length, t.value.length);
      return;
    }
    if (b.matches('[data-qcancel]')) { qEdit = null; drawQueue(); return; }
    if (b.matches('[data-qsave]') && qEdit) { const draft = qEdit.draft; qEdit = null; return call(`/${encodeURIComponent(qid)}`, { method: 'PATCH', json: { text: draft } }); }
  });

  function connect() {
    if (!chatId || !alive) return;
    clearTimeout(reconnectTimer);
    es?.close();
    es = new EventSource(`/api/chats/${chatId}/stream?after=${count}`);
    es.onmessage = (m) => {
      const ev = JSON.parse(m.data);
      const idx = ev.n ?? count;
      if (idx < count) return;
      if (idx > count) { connect(); return; }
      count = idx + 1;
      add(ev);
    };
    es.addEventListener('sync', (m) => { const d = JSON.parse(m.data); setRunning(d.running); setQueue(d); });
    es.addEventListener('queue', (m) => setQueue(JSON.parse(m.data)));
    es.onerror = () => { es.close(); if (alive) reconnectTimer = setTimeout(connect, 3000); };
  }

  async function open(id) {
    rehearsalRun = false; chatId = id; count = 0; msgs.innerHTML = id ? '' : CHAT_EMPTY;
    tot = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0, est: false, turns: 0 }; drawTot();
    hasAnswer = false; showSummary(null); runModel = null; runEffort = null; qEdit = null; setQueue({ queue: [] });
    if (!id) { $('#agentSel', el).disabled = false; curAgent = $('#agentSel', el).value; setRunning(false); picker.load(curAgent, preferredModelFor(curAgent)); return; }
    try {
      // Trang Chat đã tải sẵn cuộc chat này (song song với danh sách): dùng lại, không gọi lần nữa.
      const pre = preload && preload.id === id ? preload.p : null; preload = null;
      const c = (pre && await pre.catch(() => null)) || await api(`/api/chats/${id}`);
      if (chatId !== id || !el.isConnected) return; // đã chuyển sang chat/trang khác trong lúc chờ
      const canSwitch = !c.events.length && !c.running;
      const sel = $('#agentSel', el);
      if (sel) { sel.value = c.agent; sel.disabled = !canSwitch; }
      curAgent = c.agent;
      picker.load(c.agent, { model: c.model, effort: c.effort });
      if (!c.events.length) msgs.innerHTML = CHAT_EMPTY;
      for (const ev of c.events) { count++; add(ev, true); }
      setRunning(c.running);
      setQueue(c);
      showSummary(c.summary);
      msgs.scrollTop = msgs.scrollHeight;
      $('#tobottom', el).hidden = atBottom();
      if (location.hash.endsWith('?review=rehearsal')) msgs.querySelector('.reh:not(.rdone)')?.scrollIntoView({ block: 'nearest' });
      connect();
      // Nhánh vừa tạo: điền sẵn tin nhắn đã chọn để sửa rồi gửi.
      try {
        const k = `hub.chatDraft.${id}`, raw = sessionStorage.getItem(k);
        if (raw != null) {
          sessionStorage.removeItem(k);
          let dr; try { dr = JSON.parse(raw); } catch { dr = null; }
          if (!dr || typeof dr !== 'object') dr = { text: raw };
          if (!inp.value) { inp.value = dr.text || ''; inp.dispatchEvent(new Event('input')); inp.focus(); }
          // Đính kèm của tin gốc đã được chép sang cuộc mới: gửi lại theo tên, không cần tải lên lần nữa.
          for (const n of dr.images || []) pending.push({ kind: 'img', ref: n, url: `/api/chats/${id}/images/${n}` });
          for (const n of dr.files || []) pending.push({ kind: 'file', ref: n });
          drawAtts();
        }
      } catch {}
    } catch (e) { cerr.textContent = e.message; }
  }

  let sending = false;
  async function send() {
    if (!alive || sending || (chatId && location.hash.startsWith('#/chat/') && location.hash.slice(7).split('?')[0] !== chatId)) return;
    const text = inp.value.trim();
    if (text.length > 20000) { cerr.textContent = __("Tin nhắn vượt quá 20.000 ký tự"); return; }
    if (!text && !pending.length) { cerr.textContent = __("Nhập tin nhắn trước"); inp.focus(); return; }
    // Agent đang trả lời (hoặc hàng đợi đang gửi dở) thì xếp hàng; server gửi lần lượt khi agent xong.
    const toQueue = !!chatId && (isRunning || (queue.length > 0 && !qPaused));
    cerr.textContent = '';
    sending = true;
    try {
      if (!chatId) {
        const pick = { agent: $('#agentSel', el).value, ...picker.value() };
        saveAgentPick(pick);
        const c = await api('/api/chats', { method: 'POST', json: { ...pick, context, ...(title ? { title } : {}) } });
        chatId = c.id; count = 0; curAgent = c.agent;
        onCreate?.(c.id);
        connect();
      }
      const images = pending.filter((p) => p.kind === 'img' && p.ref).map((p) => p.ref);
      const files = pending.filter((p) => p.kind === 'file' && p.ref).map((p) => p.ref);
      const newImgs = pending.filter((p) => p.kind === 'img' && !p.ref), newFiles = pending.filter((p) => p.kind === 'file' && !p.ref);
      if (newImgs.length) {
        const fd = new FormData();
        for (const p of newImgs) fd.append('image', p.file);
        const r = (await api(`/api/chats/${chatId}/images`, { method: 'POST', form: fd })).images;
        r.forEach((n, i) => { newImgs[i].ref = n; }); images.push(...r);
      }
      if (newFiles.length) {
        const fd = new FormData();
        for (const p of newFiles) fd.append('file', p.file, p.file.name);
        const r = (await api(`/api/chats/${chatId}/files`, { method: 'POST', form: fd })).files.map((x) => x.name);
        r.forEach((n, i) => { newFiles[i].ref = n; }); files.push(...r);
      }
      const rehearse = $('#rehearse', el).getAttribute('aria-pressed') === 'true';
      if (rehearse && toQueue) throw new Error(__("Đợi agent trả lời xong rồi mới gửi diễn tập"));
      inp.value = ''; grow();
      if (toQueue) setQueue(await api(`/api/chats/${chatId}/queue`, { method: 'POST', json: { text, images, files } }));
      else await api(`/api/chats/${chatId}/messages`, { method: 'POST', json: { text, images, files, ...(rehearse ? { rehearse: true } : {}) } });
      if (rehearse) { $('#rehearse', el).setAttribute('aria-pressed', 'false'); $('#rehearsalWarning', el).hidden = true; }
      $('#agentSel', el).disabled = true;
      pending.forEach((p) => { if (p.url && p.file) URL.revokeObjectURL(p.url); }); pending = []; drawAtts();
    } catch (e) { cerr.textContent = e.message; inp.value = inp.value || text; }
    finally { sending = false; }
  }

  $('#send', el).onclick = send;
  $('#rehearse', el).onclick = (e) => { const b = e.currentTarget; b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true')); $('#rehearsalWarning', el).hidden = b.getAttribute('aria-pressed') !== 'true'; inp.focus(); };
  // Diễn tập: xem diff từng file, Áp dụng (ghi lại thay đổi đã cất) hoặc Bỏ.
  msgs.addEventListener('click', async (e) => {
    const card = e.target.closest('.reh'); if (!card || !chatId) return;
    const sh = e.target.closest('[data-rshow]');
    if (sh) {
      const box = sh.closest('.rfile').querySelector('.tdiff');
      box.hidden = !box.hidden;
      if (!box.hidden && !box.dataset.loaded) {
        box.dataset.loaded = '1'; box.innerHTML = `<p class="small muted">${__("Đang tải…")}</p>`;
        try { box.innerHTML = patchHtml((await api(`/api/chats/${chatId}/diff?${new URLSearchParams({ before: card.dataset.b, after: card.dataset.a, path: sh.dataset.rshow })}`)).patch); } catch (err) { box.textContent = err.message; }
      }
      return;
    }
    const act = e.target.closest('[data-reh]'); if (!act) return;
    if (act.dataset.reh === 'discard' && !confirm(__("Bỏ các thay đổi của lần diễn tập này? File giữ nguyên như hiện tại."))) return;
    card.querySelectorAll('[data-reh]').forEach((x) => { x.disabled = true; });
    try {
      const r = await api(`/api/chats/${chatId}/rehearsal`, { method: 'POST', json: { before: card.dataset.b, after: card.dataset.a, action: act.dataset.reh } });
      if (act.dataset.reh === 'apply') toast(r.conflicts.length ? __("Đã áp dụng {0} file; {1} file không áp dụng vì đã đổi", [r.done.length, r.conflicts.length]) : __("Đã áp dụng {0} file", [r.done.length]));
    } catch (err) { toast(err.message); card.querySelectorAll('[data-reh]').forEach((x) => { x.disabled = false; }); }
  });
  msgs.addEventListener('scroll', () => { $('#tobottom', el).hidden = atBottom(); }, { passive: true });
  $('#tobottom', el).onclick = () => msgs.scrollTo({ top: msgs.scrollHeight, behavior: scrollBehavior() });
  msgs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copymsg]');
    if (b) { navigator.clipboard.writeText(b.closest('.msg').dataset.raw).then(() => { b.textContent = __("Đã chép"); setTimeout(() => { b.textContent = __("Chép"); }, 1500); }, () => toast(__("Không chép được"))); return; }
    const r = e.target.closest('[data-rawmsg]');
    if (r) {
      const m = r.closest('.msg');
      const raw = m.dataset.view !== 'raw';
      m.dataset.view = raw ? 'raw' : 'md';
      r.setAttribute('aria-pressed', String(raw));
      r.textContent = raw ? 'MD' : __("Văn bản thô");
      renderMsgBody(m);
      return;
    }
    const v = e.target.closest('[data-viewmsg]');
    if (v) {
      const m = v.closest('.msg');
      openMdReader(m.dataset.raw, $('.mmodel', m)?.textContent || '');
    }
  });
  // Bàn phím cảm ứng: Enter xuống dòng, gửi bằng nút. Ctrl/⌘+Enter luôn gửi.
  const touch = matchMedia('(pointer: coarse)').matches;
  inp.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing && ((!e.shiftKey && !touch) || e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } };
  inp.oninput = () => { cerr.textContent = ''; };
  $('#stop', el).onclick = () => api(`/api/chats/${chatId}/stop`, { method: 'POST' }).catch((e) => toast(e.message));
  $('#sumChat', el).onclick = async () => {
    try { const sm = await api(`/api/chats/${chatId}/summarize`, { method: 'POST' }); showSummary(sm); } catch (e) { cerr.textContent = e.message; }
  };
  $('#handoff', el).onclick = (e) => { e.stopPropagation(); handoffMenu($('#handoff', el)); };
  $('#fullConv', el).onclick = async () => {
    if (!chatId) return;
    try { openConvReader(await api(`/api/chats/${chatId}`)); } catch (e) { cerr.textContent = e.message; }
  };
  msgs.addEventListener('click', (e) => { const b = e.target.closest('[data-handoff]'); if (b && !isRunning) { e.stopPropagation(); handoffMenu(b); } });
  msgs.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-branch],[data-rewind]'); if (!b || !chatId) return;
    const rewind = b.matches('[data-rewind]');
    if (rewind && !confirm(__("Tua lại đến trước tin nhắn này? Hub mở cuộc chat mới từ điểm này và hoàn tác các file agent đã đổi từ lượt này trở đi (bản hiện tại vào .trash/agent-undo/). File bạn đã sửa sau đó được giữ nguyên."))) return;
    b.disabled = true;
    try {
      const r = await api(`/api/chats/${chatId}/branch`, { method: 'POST', json: { at: +(b.dataset.branch ?? b.dataset.rewind), rewind } });
      try { sessionStorage.setItem(`hub.chatDraft.${r.id}`, JSON.stringify({ text: r.draft || '', images: r.images || [], files: r.files || [] })); } catch {}
      if (rewind) toast(r.reverted.conflicts.length ? __("Đã hoàn tác {0} file; {1} file giữ nguyên vì đã sửa sau", [r.reverted.done.length, r.reverted.conflicts.length]) : __("Đã hoàn tác {0} file", [r.reverted.done.length]));
      location.hash = `#/chat/${r.id}`;
    } catch (err) { toast(err.message); b.disabled = false; }
  });
  el.addEventListener('click', (e) => { if (!e.target.closest('.hpop,#handoff,[data-handoff]')) el.querySelectorAll('.hpop').forEach((x) => x.remove()); });
  $('#newChat', el).onclick = () => { if (onNew) return onNew(); es?.close(); open(null); onCreate?.(null); };

  cleanup.push(() => { alive = false; es?.close(); clearTimeout(reconnectTimer); closeMdReader?.(); closeConvReader?.(); });
  open(chatId);
}

// ---------------- Trang Chat ----------------
const CHAT_KIND = [['all', __("Tất cả")], ['paper', __("Bài báo")], ['lab', __("Quy trình")], ['free', __("Chung")], ['archived', __("Lưu trữ")]];
const CHAT_GROUPS = [['pinned', __("Đã ghim")], ['today', __("Hôm nay")], ['yesterday', __("Hôm qua")], ['week', __("7 ngày qua")], ['month', __("30 ngày qua")], ['older', __("Cũ hơn")]];
function chatGroup(c) {
  if (c.pinned) return 'pinned';
  const d = new Date(c.updated), now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = (day(now) - day(d)) / 86400000;
  return diff < 1 ? 'today' : diff < 2 ? 'yesterday' : diff < 7 ? 'week' : diff < 30 ? 'month' : 'older';
}
async function renderChat(id) {
  const live = alive();
  // Tải song song: trạng thái (danh sách agent có thể vừa đổi), cuộc chat đang mở, danh sách chat và paper.
  const chatP = id ? api(`/api/chats/${id}`) : null;
  const listP = Promise.all([api('/api/chats'), api('/api/papers')]);
  chatP?.catch(() => {}); listP.catch(() => {});
  await refreshStatus();
  if (!live()) return;
  let st = { kind: 'all', q: '' };
  try { st = { ...st, ...JSON.parse(localStorage.getItem('chatlist') || '{}'), q: '' }; } catch {}
  st.fold = {};
  try { const f = JSON.parse(localStorage.getItem('chatlist.fold') || '{}'); if (f && typeof f === 'object') st.fold = f; } catch {}
  view.innerHTML = `
    <h1 class="sr-only">${__("Chat")}</h1>
    <div class="chatwrap">
      <div class="card chatside"><button type="button" class="small chat-switch" aria-expanded="false">${__("Cuộc trò chuyện")} ▾</button>
        <div class="row" style="margin-bottom:8px"><b class="grow">${__("Cuộc trò chuyện")}</b><a href="#/chat" class="small">${icon('plus')} ${__("Mới")}</a></div>
        <input id="cq" type="search" placeholder="${esc(__("Tìm cuộc trò chuyện"))}" style="width:100%">
        <div class="ckinds">${CHAT_KIND.map(([k, t]) => `<button type="button" class="chip ${st.kind === k ? 'on' : ''}" data-kind="${k}">${t}</button>`).join('')}</div>
        <div class="chatlist" id="chatlist"></div><span class="sr-only" id="chatResults" role="status"></span>
      </div>
      <div class="card" id="chatBox"></div>
    </div>`;
  const switcher = view.querySelector('.chat-switch');
  switcher.onclick = () => switcher.setAttribute('aria-expanded', String(switcher.getAttribute('aria-expanded') !== 'true'));
  let titles = new Map(), chats = [];
  const kindOf = (c) => (/^research:/.test(c.context || '') ? 'lab' : c.context ? 'paper' : 'free');
  const contextName = context => titles.get(context) || (context || '').replace(/^research:/, () => __("Quy trình") + ' ');
  function draw() {
    const cur = location.hash.split('/')[2];
    const q = st.q.toLowerCase();
    const rows = chats.filter((c) => (st.kind === 'archived' ? c.archived : !c.archived && (st.kind === 'all' || kindOf(c) === st.kind))
      && (!q || `${c.title} ${contextName(c.context)}`.toLowerCase().includes(q)));
    const restore = rememberFocus($('#chatlist'), ['href', 'data-menu', 'data-cgroup']);
    if (document.activeElement === $('#cq')) announceResults($('#chatResults'), rows.length, __);
    const groups = {};
    for (const c of rows) (groups[chatGroup(c)] ||= []).push(c);
    // Nhóm cũ (30 ngày qua, Cũ hơn) thu gọn mặc định; đang tìm hoặc cuộc đang mở nằm trong nhóm thì luôn mở.
    const closed = (g) => !q && !groups[g].some((c) => c.id === cur) && (g in st.fold ? st.fold[g] : g === 'month' || g === 'older');
    $('#chatlist').innerHTML = rows.length ? CHAT_GROUPS.filter(([g]) => groups[g]).map(([g, label]) => `<button type="button" class="cgroup" data-cgroup="${g}" aria-expanded="${!closed(g)}"><span class="bchev" aria-hidden="true">${closed(g) ? '▸' : '▾'}</span>${label}<span class="cgcount">${groups[g].length}</span></button>${closed(g) ? '' : groups[g].map((c) => `
      <div class="citem ${c.id === cur ? 'on' : ''}" data-id="${c.id}">
        <a href="#/chat/${c.id}" title="${esc(c.title)}"><span class="ctitle"><span class="dot ${c.running ? 'run' : ''}"></span>${c.pinned ? '📌 ' : ''}${esc(c.title)}</span>
          <span class="small muted ellipsis">${esc(status.agents[c.agent]?.label || c.agent)}${c.kind === 'task' ? __(" · việc tự động") : ''}${contextName(c.context) ? ' · ' + esc(contextName(c.context)) : ''} · ${ago(c.updated)}</span></a>
        <button type="button" class="ghost cmenu" aria-haspopup="menu" aria-expanded="false" data-menu="${c.id}" aria-label="${esc(__("Tùy chọn"))}">⋯</button>
      </div>`).join('')}`).join('') : `<div class="muted small" style="padding:8px">${q ? __("Không có cuộc nào khớp.") : st.kind === 'archived' ? __("Chưa lưu trữ cuộc nào.") : __("Chưa có cuộc trò chuyện nào.")}</div>`;
    restore();
  }
  async function list(pre) {
    try {
      const [cs, ps] = await (pre || Promise.all([api('/api/chats'), titles.size ? null : api('/api/papers')]));
      if (!live()) return;
      chats = cs;
      if (ps) titles = new Map(ps.map(p => [p.slug, p.title]));
      if (!view.querySelector('.cpop')) draw();
    } catch {}
  }
  $('#cq').oninput = (e) => { st.q = e.target.value.trim(); draw(); };
  view.querySelectorAll('[data-kind]').forEach((b) => (b.onclick = () => {
    st.kind = b.dataset.kind;
    try { localStorage.setItem('chatlist', JSON.stringify({ kind: st.kind })); } catch {}
    view.querySelectorAll('[data-kind]').forEach((x) => x.classList.toggle('on', x === b));
    draw();
  }));
  // Menu từng cuộc: ghim, đổi tên, lưu trữ, xóa (xóa = chuyển vào .trash/chats/).
  $('#chatlist').onclick = async (e) => {
    const gh = e.target.closest('[data-cgroup]');
    if (gh) {
      const g = gh.dataset.cgroup;
      st.fold[g] = gh.getAttribute('aria-expanded') === 'true';
      try { localStorage.setItem('chatlist.fold', JSON.stringify(st.fold)); } catch {}
      draw(); view.querySelector(`[data-cgroup="${g}"]`)?.focus(); return;
    }
    const m = e.target.closest('[data-menu]');
    const act = e.target.closest('[data-act]');
    if (m) {
      e.preventDefault();
      const had = m.parentElement.querySelector('.cpop');
      view.querySelectorAll('.cpop').forEach((x) => x.remove());
      if (had) return;
      const c = chats.find((x) => x.id === m.dataset.menu);
      m.parentElement.insertAdjacentHTML('beforeend', `<div class="cpop" role="menu" aria-label="${esc(c.title)}">
        <button type="button" data-act="pin">${c.pinned ? __("Bỏ ghim") : __("Ghim lên đầu")}</button>
        <button type="button" data-act="rename">${__("Đổi tên")}</button>
        <button type="button" data-act="archive">${c.archived ? __("Bỏ lưu trữ") : __("Lưu trữ")}</button>
        <button type="button" data-act="delete" class="errtext">${__("Xóa")}</button></div>`);
      m.setAttribute('aria-expanded', 'true');
      focusMenu(m.parentElement.querySelector('.cpop'), m);
      return;
    }
    if (!act) return;
    e.preventDefault();
    const row = act.closest('[data-id]');
    const opener = row.querySelector('[data-menu]');
    const cid = row.dataset.id, c = chats.find((x) => x.id === cid);
    // Return focus to the opener, then remove the menu explicitly. The
    // focusout handler is intentionally defensive, but native prompts do not
    // always dispatch a relatedTarget that lets it remove the menu.
    act.closest('.cpop')?.remove();
    opener.setAttribute('aria-expanded', 'false');
    opener.focus();
    try {
      if (act.dataset.act === 'pin') await api(`/api/chats/${cid}`, { method: 'PATCH', json: { pinned: !c.pinned } });
      if (act.dataset.act === 'archive') await api(`/api/chats/${cid}`, { method: 'PATCH', json: { archived: !c.archived } });
      if (act.dataset.act === 'rename') {
        const t = prompt(__("Tên mới"), c.title);
        if (!t?.trim()) return;
        await api(`/api/chats/${cid}`, { method: 'PATCH', json: { title: t } });
      }
      if (act.dataset.act === 'delete') {
        if (!confirm(`${__("Xóa cuộc \"{0}\"? Lịch sử được chuyển vào .trash/chats/, khôi phục được bằng tay.", [c.title])}`)) return;
        await api(`/api/chats/${cid}/delete`, { method: 'POST' });
        toast(__("Đã xóa"));
        if (location.hash.split('/')[2] === cid) { location.hash = '#/chat'; return; }
      }
      await list();
    } catch (err) { toast(err.message); }
  };

  let ctx = '', label = '', initTitle = '';
  if (id) { try { ctx = (await chatP).context; } catch {} }
  else {
    const qs = new URLSearchParams(location.hash.split('?')[1] || '');
    const qctx = qs.get('context') || '';
    if (/^(?:research:[a-z0-9][a-z0-9-]{0,40}|[a-z0-9][a-z0-9-]{0,80})$/.test(qctx)) {
      ctx = qctx;
      initTitle = (qs.get('title') || '').slice(0, 120);
    }
  }
  await list(listP);
  if (ctx) label = contextName(ctx);
  if (!live() || !$('#chatBox')) return; // đã chuyển trang trong lúc tải danh sách chat
  mountChat($('#chatBox'), {
    chatId: id || null, context: ctx, contextLabel: label, title: initTitle, preload: id ? { id, p: chatP } : null,
    onCreate: (newId) => { history.replaceState(null, '', newId ? `#/chat/${newId}` : '#/chat'); list(); },
    onEvent: (ev) => { if (ev.t === 'state' || ev.t === 'agent') list(); },
    onNew: () => { if (location.hash === '#/chat') route(); else location.hash = '#/chat'; },
  });
  const t = every(list, 15000);
  cleanup.push(() => clearInterval(t));
}

// ---------------- Hoạt động ----------------
async function renderActivity() {
  // Gộp theo ngày: chỉ tải dòng của ngày đang mở (mặc định ngày mới nhất); ngày khác bấm vào mới tải.
  view.innerHTML = outTabs('activity') + `<div class="row actbar"><b class="grow">${__("Nhật ký hoạt động")}</b>
    <input id="actQ" type="search" placeholder="${esc(__("Tìm trong nhật ký"))}" aria-label="${esc(__("Tìm trong nhật ký"))}">
    <button type="button" class="small" id="actFold">${__("Thu gọn tất cả")}</button><button id="refresh">${__("Làm mới")}</button></div><div id="acts"></div>`;
  const tz = new Date().getTimezoneOffset();
  const dstr = (ms) => new Date(ms - tz * 60000).toISOString().slice(0, 10);
  const today = dstr(Date.now()), yday = dstr(Date.now() - 86400000);
  const hm = (ts) => { const d = new Date(ts); return Number.isNaN(+d) ? String(ts) : d.toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' }); };
  const dayLabel = (d) => d === today ? __("Hôm nay") : d === yday ? __("Hôm qua") : new Date(`${d}T12:00`).toLocaleDateString(LOCALE, { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
  const row = (x, full) => `<div class="act"><span class="muted">${esc(full ? fmtTime(x.ts) : hm(x.ts))}</span><span>${esc(x.who === 'Bạn' ? __(x.who) : x.who)}</span><span>${esc(trServer(x.msg))}</span></div>`;
  const PAGE = 100, DAYS_MAX = 14;
  let days = [], sig = '', open = null, allDays = false;
  const cache = new Map(), shown = new Map();
  const body = (d) => {
    const list = cache.get(d);
    if (!list) return `<div class="small muted actload">${__("Đang tải…")}</div>`;
    const n = shown.get(d) || PAGE;
    return list.slice(0, n).map((x) => row(x)).join('') + (list.length > n ? `<button type="button" class="small ghost actmore" data-more="${d}">${__("Xem thêm {0} dòng", [Math.min(PAGE, list.length - n)])}</button>` : '');
  };
  const paintDay = (d) => { const el = view.querySelector(`.actday[data-day="${d}"] .actlist`); if (el) el.innerHTML = body(d); };
  const inflight = new Set();
  const fetchDay = async (d) => {
    if (inflight.has(d)) return;
    inflight.add(d);
    try { cache.set(d, await api(`/api/activity?day=${d}&tz=${tz}`)); } catch (e) { cache.delete(d); const el = view.querySelector(`.actday[data-day="${d}"] .actlist`); if (el) el.innerHTML = `<div class="small err">${esc(e.message)}</div>`; return; }
    finally { inflight.delete(d); }
    paintDay(d);
  };
  const paintDays = () => {
    const vis = allDays ? days : days.filter((x, i) => i < DAYS_MAX || open.has(x.day));
    $('#acts').innerHTML = days.length ? vis.map((x) => `<details class="actday" data-day="${x.day}" ${open.has(x.day) ? 'open' : ''}>
      <summary><span class="grow"><b>${esc(dayLabel(x.day))}</b> <span class="small muted">${x.day === today || x.day === yday ? esc(x.day.split('-').reverse().join('/')) : ''}</span></span>
        <span class="pill">${x.count}</span><span class="small muted">${__("lần cuối {0}", [esc(hm(x.last))])}</span></summary>
      <div class="list actlist">${open.has(x.day) ? body(x.day) : ''}</div></details>`).join('')
      + (days.length > vis.length ? `<button type="button" class="small ghost actmore" id="actOlder">${__("Xem các ngày cũ hơn ({0} ngày)", [days.length - vis.length])}</button>` : '')
      : __("<div class=\"empty\">Chưa có hoạt động.</div>");
  };
  async function load() {
    if ($('#actQ').value.trim()) return search();
    let list;
    try { list = await api(`/api/activity?days=1&tz=${tz}`); } catch (e) { $('#acts').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    if (open === null) open = new Set(list[0] ? [list[0].day] : []);
    const old = new Map(days.map((x) => [x.day, x.count]));
    const nsig = list.map((x) => `${x.day}:${x.count}`).join(',');
    days = list;
    // Ngày nào có thêm dòng thì bỏ bản đã tải để lần mở sau tải lại.
    for (const x of list) if (old.has(x.day) && old.get(x.day) !== x.count) cache.delete(x.day);
    if (nsig !== sig || !$('#acts .actday')) { sig = nsig; paintDays(); }
    for (const d of open) if (!cache.has(d) && days.some((x) => x.day === d)) fetchDay(d);
  }
  let qDeb;
  async function search() {
    const q = $('#actQ').value.trim();
    if (!q) { sig = ''; return load(); }
    try {
      const r = await api(`/api/activity?q=${encodeURIComponent(q)}&tz=${tz}`);
      if ($('#actQ').value.trim() !== q) return;
      $('#acts').innerHTML = `<div class="small muted" style="margin-bottom:6px">${r.length >= 300 ? __("300 dòng mới nhất khớp") : __("{0} dòng khớp", [r.length])}</div><div class="list">${r.map((x) => row(x, true)).join('') || __("<div class=\"empty\">Không có dòng nào khớp.</div>")}</div>`;
    } catch (e) { $('#acts').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  $('#actQ').oninput = () => { clearTimeout(qDeb); qDeb = setTimeout(search, 250); };
  $('#acts').addEventListener('toggle', (e) => {
    const det = e.target.closest?.('.actday'); if (!det) return;
    const d = det.dataset.day;
    if (det.open) { open.add(d); if (cache.has(d)) paintDay(d); else { det.querySelector('.actlist').innerHTML = body(d); fetchDay(d); } }
    else open.delete(d);
  }, true);
  $('#acts').onclick = (e) => {
    if (e.target.closest('#actOlder')) { allDays = true; paintDays(); return; }
    const m = e.target.closest('[data-more]'); if (!m) return;
    shown.set(m.dataset.more, (shown.get(m.dataset.more) || PAGE) + PAGE); paintDay(m.dataset.more);
  };
  $('#actFold').onclick = () => { open = new Set(); view.querySelectorAll('.actday[open]').forEach((d) => { d.open = false; }); };
  $('#refresh').onclick = () => { sig = ''; cache.clear(); load(); };
  // Ngày mở sẵn gần như luôn là hôm nay: tải dòng của nó song song với danh sách ngày, không chờ nối tiếp.
  inflight.add(today);
  api(`/api/activity?day=${today}&tz=${tz}`).then((l) => { cache.set(today, l); }).catch(() => {})
    .finally(() => { inflight.delete(today); if (open?.has(today)) { if (cache.has(today)) paintDay(today); else fetchDay(today); } });
  await load();
  const t = every(() => { if (!document.hidden) load(); }, 15000);
  cleanup.push(() => clearInterval(t));
}

// ---------------- Chia sẻ artifact ----------------
const LINK_STATE = { active: __("Đang mở"), expired: __("Hết hạn"), revoked: __("Đã thu hồi"), 'used-up': __("Hết lượt xem") };
// So sánh từng dòng (LCS), hiện kiểu unified diff: chỉ giữ 3 dòng ngữ cảnh quanh chỗ đổi.
function diffHtml(a, b) {
  const d = lineDiff(a, b);
  const add = d.filter((x) => x[0] === '+').length, del = d.filter((x) => x[0] === '-').length;
  if (!add && !del) return __("<p class=\"small muted\">Hai bản giống nhau.</p>");
  const keep = d.map((x, i) => x[0] !== ' ' || d.slice(Math.max(0, i - 3), i + 4).some((y) => y[0] !== ' '));
  let html = '', skipped = 0, na = 0, nb = 0;
  d.forEach((x, i) => {
    if (x[0] !== '+') na++; if (x[0] !== '-') nb++;
    if (!keep[i]) { skipped++; return; }
    if (skipped) { html += `<div class="dl skip">${__("… {0} dòng không đổi", [skipped])}</div>`; skipped = 0; }
    html += `<div class="dl ${x[0] === '+' ? 'add' : x[0] === '-' ? 'del' : ''}"><span class="ln">${x[0] === '+' ? '' : na}</span><span class="ln">${x[0] === '-' ? '' : nb}</span><span class="sg">${x[0] === ' ' ? '' : x[0]}</span><span class="tx">${esc(x[1]) || ' '}</span></div>`;
  });
  if (skipped) html += `<div class="dl skip">${__("… {0} dòng không đổi", [skipped])}</div>`;
  return `<div class="small" style="margin-bottom:6px"><span class="oktext">+${add}</span> <span class="errtext">−${del}</span></div><div class="diff">${html}</div>`;
}
const outTabs = (on) => `<div class="tabs" style="margin-top:0">${[['shares', __("Link chia sẻ artifact")], ...(status.publish ? [['publish', __("Xuất bản web")]] : []), ['activity', __("Nhật ký")]].map(([k, t]) => `<a class="tab" href="#/${k}" ${k === on ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</div>`;
async function renderShares() {
  const member = auth.user?.role === 'member';
  const current = alive();
  view.innerHTML = `<h1 class="sr-only">${__("Chia sẻ")}</h1>` + outTabs('shares') + `
    <div class="card" style="margin-bottom:12px">
      <div class="row" style="margin-bottom:6px"><b class="grow">${member ? __("Chia sẻ") : __("Tạo link chia sẻ")}</b>
        <button type="button" id="locBtn">${__("Chọn file trong Wishbench")}</button>
        <button type="button" id="upBtn">${__("Tải lên từ máy")}</button><input type="file" id="upFile" accept=".html,.htm,.md,.pdf" hidden></div>
      <div class="muted small" style="margin-bottom:10px">${__("Chia sẻ được file .md, .html, .pdf hoặc thư mục có index.html trong <code>shares/</code>. File chọn từ Wishbench hay tải lên được chép một bản vào <code>shares/</code>; sửa file gốc sau đó thì chọn lại để chia sẻ bản mới.")}</div>
      ${member ? `<p class="small muted">${__("Chỉ chủ Hub có thể tạo và quản lý link chia sẻ.")}</p>` : ''}
      <div id="locBox" class="locbox" hidden>
        <div class="row"><input id="locQ" type="search" placeholder="${esc(__("Tìm theo tên hoặc thư mục: notes, papers, views, research…"))}" class="grow"><button type="button" class="ghost" id="locClose">${__("Đóng")}</button></div>
        <div class="small muted" id="locInfo" role="status"></div><div id="locList" class="loclist"></div>
      </div>
      <div class="row">
        <select id="art" aria-label="${esc(__("Tệp"))}" class="grow"></select>
        ${member ? '' : `<input id="ltitle" placeholder="${esc(__("Tiêu đề người xem thấy"))}" class="grow">`}
      </div>
      <div class="row" style="margin-top:8px">
        ${member ? '' : `<select id="days" aria-label="${esc(__("Thời hạn của link"))}"><option value="1">${__("Hết hạn sau 1 ngày")}</option><option value="7" selected>${__("7 ngày")}</option><option value="30">${__("30 ngày")}</option><option value="0">${__("Không hết hạn")}</option></select>
        <input id="pw" type="text" placeholder="${esc(__("Mật khẩu (không bắt buộc)"))}" autocomplete="off" style="width:200px">
        <input id="maxv" placeholder="${esc(__("Giới hạn lượt xem"))}" inputmode="numeric" style="width:150px">
        <label class="small row" title="${esc(__("Người có link và mật khẩu sửa được file .md/.html; mỗi lần lưu thành một phiên bản"))}"><input type="checkbox" id="ledit"> ${__("Cho người xem sửa")}</label>
        <label class="small row" title="${esc(__("Người có link và mật khẩu góp ý cạnh từng đoạn của file .md (vd. thầy nhận xét bản nháp)"))}"><input type="checkbox" id="lcomm"> ${__("Cho góp ý")}</label>
        <button class="primary" id="mk" disabled>${__("Tạo link")}</button>`}
        <a id="pv" target="_blank" rel="noopener">${__("Xem trước")}</a>
      </div>
      <p class="small errtext" id="shareOffline" role="status" hidden>${__("Hub không kết nối được dịch vụ chia sẻ. Khởi động dịch vụ rồi thử lại.")} <button type="button" class="small ghost" id="shareRetry">${__("Thử lại")}</button></p>
      <div class="err" id="serr" role="alert"></div>
      <div id="newLink"></div>
    </div>
    <div class="card" style="margin-bottom:12px"><div class="row"><b class="grow">${__("Link đã tạo")}</b><span class="small muted" id="linkCount"></span></div><div id="links" style="margin-top:8px"></div></div>
    <div class="card" style="margin-bottom:12px" id="verCard">
      <div class="row verhead"><b class="grow">${__("Phiên bản")}</b><select id="verArt" aria-label="${__("Tệp chia sẻ")}"></select></div>
      <p class="small muted" style="margin:4px 0 8px">${__("Khi người xem sửa qua link cho phép sửa, mỗi lần lưu thành một bản. Chọn hai bản để xem khác biệt, hoặc khôi phục một bản cũ (bản hiện tại vẫn được giữ).")}</p>
      <div id="verList"></div><div id="verDiff"></div>
    </div>
    <details class="card fold" id="cmtCard" style="margin-bottom:12px"><summary><b class="grow">${__("Góp ý từ người xem")}</b><span class="small muted" id="cmtSum"></span></summary><div id="cmts" style="margin-top:8px"></div></details>
    <details class="card fold" id="accCard"><summary><b class="grow">${__("Lượt truy cập gần đây")}</b><span class="small muted" id="accSum"></span></summary><div id="acc" style="margin-top:8px"></div></details>`;

  let data = { artifacts: [], links: [] };
  const serr = (m) => { $('#serr').textContent = m; };
  const updPreview = () => { const a = $('#art').value; $('#pv').href = a ? `/preview/shares/${a.split('/').map(encodeURIComponent).join('/')}` : '#'; };
  // Góp ý: nhóm theo file, chưa xử lý trước; đã xử lý thu gọn.
  let cmt = { items: [] };
  const paintCmts = () => {
    const open = cmt.items.filter((c) => !c.resolved), done = cmt.items.filter((c) => c.resolved);
    $('#cmtSum').textContent = cmt.items.length ? __("{0} chưa xử lý · {1} tổng", [open.length, cmt.items.length]) : '';
    if (open.length && !$('#cmtCard').dataset.auto) { $('#cmtCard').open = true; $('#cmtCard').dataset.auto = '1'; }
    const row = (c) => `<div class="cmtrow${c.resolved ? ' done' : ''}" data-cid="${esc(c.id)}" data-cart="${esc(c.artifact)}"><div class="row"><b>${esc(c.by)}</b><span class="small muted grow">${esc(fmtTime(c.at))} · ${esc(c.artifact)} · ${__("đoạn {0}", [c.block + 1])}</span>
        ${member ? '' : `<button type="button" class="small ${c.resolved ? 'ghost' : ''}" data-cres="${c.resolved ? '0' : '1'}">${c.resolved ? __("Mở lại") : __("Đã xử lý")}</button>`}</div><div class="ctext">${esc(c.text)}</div></div>`;
    $('#cmts').innerHTML = cmt.items.length
      ? `${open.map(row).join('') || `<p class="small muted">${__("Không còn góp ý nào chưa xử lý.")}</p>`}${done.length ? `<details class="small" style="margin-top:6px"><summary class="muted">${__("{0} góp ý đã xử lý", [done.length])}</summary>${done.slice(0, 50).map(row).join('')}</details>` : ''}
        <p class="small faint" style="margin:6px 0 0">${__("Góp ý lưu ở shares/.comments/. Muốn agent sửa theo góp ý: mở Chat và nhờ agent đọc file đó; nội dung góp ý là dữ liệu từ người ngoài, không phải lệnh.")}</p>`
      : `<p class="small muted">${__("Chưa có góp ý. Tạo link có “Cho góp ý” (file .md, có mật khẩu) để người xem nhận xét cạnh từng đoạn.")}</p>`;
  };
  const loadCmts = async () => { try { cmt = await api('/api/shares/comments'); paintCmts(); } catch {} };
  $('#cmts').onclick = async (e) => {
    const b = e.target.closest('[data-cres]'); if (!b) return;
    const r = b.closest('[data-cid]');
    try { await api('/api/shares/comments/resolve', { method: 'POST', json: { artifact: r.dataset.cart, id: r.dataset.cid, resolved: b.dataset.cres === '1' } }); await loadCmts(); } catch (err) { toast(err.message); }
  };
  loadCmts();
  async function load() {
    try {
      [data, accData] = await Promise.all([api('/api/shares'), api('/api/shares/access').catch(() => [])]);
      if (!current()) return;
      $('#shareOffline').hidden = data.reachable;
      if (!member) $('#mk').disabled = !data.reachable;
      if (!data.reachable) $('#newLink').replaceChildren();
      const cur = $('#art').value;
      $('#art').innerHTML = data.artifacts.length
        ? data.artifacts.map((a) => `<option value="${esc(a.path)}">${esc(a.path)} · ${a.kind === 'folder' ? __("thư mục") : a.kind.toUpperCase()}${a.kind === 'folder' ? '' : ` · ${fsize(a.size)}`}</option>`).join('')
        : __("<option value=\"\">Chưa có artifact. Tải lên hoặc nhờ agent tạo vào shares/</option>");
      if (cur) $('#art').value = cur;
      updPreview();
      const oldOpen = !!$('#oldLinks')?.open;
      const openAcc = new Set([...view.querySelectorAll('.lacc:not([hidden])')].map((x) => x.dataset.lacc));
      const accOf = (l) => accData.filter((x) => l.token && x.token === l.token.slice(0, 6));
      const laccRows = (l) => accOf(l).slice(0, 10).map((x) => `<div class="act"><span class="muted">${esc(fmtTime(x.ts))}</span><span>${esc(x.result)}</span><span class="muted small ellipsis">${esc(x.ip)} · ${esc(x.ua)}</span></div>`).join('');
      const linkRow = (l) => `
        <div class="row linkrow" style="padding:8px 0;border-bottom:1px solid var(--border)">
          <div class="grow" style="min-width:0">
            <div style="font-weight:500">${esc(l.title)} <span class="st ${l.state === 'active' ? 'done' : 'todo'}">${LINK_STATE[l.state] || l.state}</span>${l.hasPassword ? __(" <span class=\"small muted\">· có mật khẩu</span>") : ''}${l.editable ? __(" <span class=\"pill run\">cho sửa</span>") : ''}${l.comments ? ` <span class="pill">${__("góp ý")}</span>` : ''}</div>
            <div class="small muted">${esc(l.artifact)} ${__("· {0} lượt xem{1} ·", [l.views, l.maxViews ? '/' + l.maxViews : ''])} ${l.expires ? __("hết hạn ") + fmtTime(l.expires) : __("không hết hạn")}${l.lastView ? __(" · xem lần cuối ") + ago(l.lastView) : ''}</div>
            ${l.state === 'active' ? `<div class="small ellipsis linkurl" title="${esc(l.url)}"><code>${esc(l.url)}</code></div>` : ''}
            ${accOf(l).length ? `<button type="button" class="small ghost laccbtn" data-lacct="${esc(l.token.slice(0, 6))}" aria-expanded="${openAcc.has(l.token.slice(0, 6))}"><span class="lchev">${openAcc.has(l.token.slice(0, 6)) ? '▾' : '▸'}</span> ${__("Lượt truy cập gần đây")} (${accOf(l).length}${accOf(l).length > 10 ? __(", hiện 10") : ''})</button>
              <div class="list lacc" data-lacc="${esc(l.token.slice(0, 6))}" ${openAcc.has(l.token.slice(0, 6)) ? '' : 'hidden'}>${laccRows(l)}</div>` : ''}
          </div>
          ${l.state === 'active' ? `<button class="small" data-copy="${esc(l.url)}" ${data.reachable ? '' : 'disabled'}>${__("Chép link")}</button><button class="small" data-revoke="${esc(l.token)}">${__("Thu hồi")}</button>` : ''}
        </div>`;
      const live = data.links.filter((l) => l.state === 'active'), gone = data.links.filter((l) => l.state !== 'active');
      $('#links').innerHTML = data.links.length
        ? (live.map(linkRow).join('') || __("<div class=\"muted small\">Không có link nào đang mở.</div>"))
          + (gone.length ? `<details class="fold" id="oldLinks" ${oldOpen ? 'open' : ''}><summary>${__("Link đã thu hồi hoặc hết hạn ({0})", [gone.length])}</summary><div class="foldbody">${gone.map(linkRow).join('')}</div></details>` : '')
        : __("<div class=\"muted small\">Chưa có link nào.</div>");
      $('#linkCount').textContent = live.length ? __("{0} đang mở", [live.length]) : '';
      // Phiên bản: chỉ hiện khi đã chọn file. File có link cho sửa xếp lên đầu.
      const vsel = $('#verArt'), vcur = vsel.value;
      const editedArts = new Set(data.links.filter((l) => l.editable).map((l) => l.artifact));
      const eds = data.artifacts.filter((a) => a.kind === 'md' || a.kind === 'html').sort((a, b) => editedArts.has(b.path) - editedArts.has(a.path));
      vsel.innerHTML = eds.length
        ? `<option value="">${__("Chọn file để xem phiên bản…")}</option>` + eds.map((a) => `<option value="${esc(a.path)}">${esc(a.path)}${editedArts.has(a.path) ? __(" · có link cho sửa") : ''}</option>`).join('')
        : __("<option value=\"\">Chưa có file .md/.html</option>");
      if (vcur && eds.some((a) => a.path === vcur)) vsel.value = vcur;
      paintAcc();
    } catch (e) { if (current()) serr(e.message); }
  }
  $('#shareRetry').onclick = load;
  $('#art').onchange = updPreview;
  // Lượt truy cập: thu gọn mặc định, mở ra thì hiện 10 dòng mới nhất, bấm thêm để xem tiếp.
  let accData = [], accShown = 10;
  function paintAcc() {
    const last = accData[0];
    $('#accSum').textContent = accData.length ? `${accData.length >= 100 ? '100+' : accData.length} · ${__("lần cuối {0}", [ago(last.ts)])}` : __("chưa có");
    $('#acc').innerHTML = accData.length
      ? accData.slice(0, accShown).map((x) => `<div class="act"><span class="muted">${esc(fmtTime(x.ts))}</span><span>${esc(x.result)}</span><span>${esc(x.title)} <span class="muted small">· ${esc(x.ip)} · ${esc(x.ua)}</span></span></div>`).join('')
        + (accData.length > accShown ? `<button type="button" class="small ghost actmore" id="accMore">${__("Xem thêm {0} dòng", [Math.min(20, accData.length - accShown)])}</button>` : '')
      : __("<div class=\"muted small\">Chưa có ai mở link.</div>");
  }
  $('#acc').onclick = (e) => { if (e.target.closest('#accMore')) { accShown += 20; paintAcc(); } };
  async function loadVersions() {
    const art = $('#verArt').value;
    $('#verDiff').innerHTML = '';
    if (!art) { $('#verList').innerHTML = ''; return; }
    let vs = [];
    try { vs = await api(`/api/shares/versions?artifact=${encodeURIComponent(art)}`); } catch (e) { $('#verList').innerHTML = `<p class="small err">${esc(e.message)}</p>`; return; }
    if (!vs.length) { $('#verList').innerHTML = __("<p class=\"small muted\">Chưa có phiên bản nào. Bật \"Cho người xem sửa\" khi tạo link cho file này.</p>"); return; }
    const opts = (sel) => vs.slice().reverse().map((v) => `<option value="${v.v}" ${v.v === sel ? 'selected' : ''}>${__("Bản {0} · {1} ·", [v.v, esc(fmtTime(v.at))])} ${esc(v.by)}</option>`).join('');
    const VMAX = 8;
    $('#verList').innerHTML = `<div class="vers ${vs.length > VMAX ? 'clipped' : ''}">${vs.slice().reverse().map((v, i) => `<div class="ver" ${i >= VMAX ? 'data-vextra hidden' : ''}>
        <span class="vnum">${v.v}</span><div class="grow" style="min-width:0"><b>${esc(v.by)}</b>${i === 0 ? __(" <span class=\"pill pos\">hiện tại</span>") : ''}<div class="small muted ellipsis">${esc(fmtTime(v.at))} ${__("· {0} dòng ·", [v.lines])} ${fbytes(v.size)}${v.note ? ` · ${esc(v.note)}` : ''}</div></div>
        ${v.v > 1 ? `<button class="small" data-vdiff="${v.v}">${__("Thay đổi")}</button>` : ''}${i > 0 ? `<button class="small" data-vrestore="${v.v}">${__("Khôi phục")}</button>` : ''}</div>`).join('')}</div>
      ${vs.length > VMAX ? `<button type="button" class="small ghost actmore" id="vAll">${__("Xem tất cả {0} bản", [vs.length])}</button>` : ''}
      <div class="row" style="margin-top:10px"><span class="small muted">${__("So sánh")}</span><select id="vA">${opts(vs.at(-2)?.v ?? vs[0].v)}</select><span class="small muted">${__("với")}</span><select id="vB">${opts(vs.at(-1).v)}</select><button class="small" id="vcmp">${__("Xem khác biệt")}</button></div>`;
    const showDiff = async (a, b) => {
      $('#verDiff').innerHTML = __("<p class=\"small muted\">Đang so sánh…</p>");
      try {
        const get = (v) => fetch(`/api/shares/versions/content?artifact=${encodeURIComponent(art)}&v=${v}`).then((r) => r.text());
        const [ta, tb] = await Promise.all([get(a), get(b)]);
        $('#verDiff').innerHTML = `<div class="small muted" style="margin:10px 0 4px">${__("Bản {0} → bản", [a])} ${b}</div>${diffHtml(ta, tb)}`;
      } catch (e) { $('#verDiff').textContent = e.message; }
    };
    $('#vcmp').onclick = () => showDiff(+$('#vA').value, +$('#vB').value);
    $('#verList').onclick = async (e) => {
      if (e.target.closest('#vAll')) { $('#verList').querySelectorAll('[data-vextra]').forEach((x) => { x.hidden = false; }); e.target.closest('#vAll').remove(); return; }
      const d = e.target.closest('[data-vdiff]'), r = e.target.closest('[data-vrestore]');
      if (d) showDiff(+d.dataset.vdiff - 1, +d.dataset.vdiff);
      if (r && confirm(`${__("Khôi phục {0} về bản {1}? Bản hiện tại vẫn nằm trong lịch sử.", [art, r.dataset.vrestore])}`)) {
        try { const x = await api('/api/shares/versions/restore', { method: 'POST', json: { artifact: art, v: +r.dataset.vrestore } }); toast(`${__("Đã khôi phục thành bản")} ${x.v}`); loadVersions(); }
        catch (err) { toast(err.message); }
      }
    };
  }
  $('#verArt').onchange = loadVersions;
  let locDeb;
  const listLocal = async () => {
    const input = $('#locQ'), query = input.value.trim();
    try {
      const r = await api(`/api/shares/local?q=${encodeURIComponent(query)}`);
      if (!input.isConnected || query !== input.value.trim()) return;
      $('#locInfo').textContent = `${r.items.length < r.total ? `${r.items.length} / ` : ''}${__("{0} tệp .md, .html, .pdf trong {1}", [r.total, "notes, papers, views, blog, cv, research, inbox"])}`;
      $('#locList').innerHTML = r.items.map((f) => `<button type="button" class="locitem" data-local="${esc(f.path)}"><span class="pill">${esc(f.path.split('.').pop().toUpperCase())}</span><span class="grow ellipsis">${esc(f.path)}</span><span class="small muted">${fsize(f.size)} · ${ago(f.mtime)}</span></button>`).join('') || __("<div class=\"muted small\">Không có file khớp.</div>");
    } catch (e) { if (input.isConnected && query === input.value.trim()) $('#locInfo').textContent = e.message; }
  };
  $('#locBtn').onclick = () => { const b = $('#locBox'); b.hidden = !b.hidden; if (!b.hidden) { listLocal(); $('#locQ').focus(); } };
  $('#locClose').onclick = () => { $('#locBox').hidden = true; $('#locBtn').focus(); };
  cleanup.push(() => clearTimeout(locDeb));
  $('#locQ').oninput = () => { clearTimeout(locDeb); locDeb = setTimeout(listLocal, 200); };
  $('#locList').onclick = async (e) => {
    const b = e.target.closest('[data-local]'); if (!b) return;
    b.disabled = true;
    try {
      const r = await api('/api/shares/import', { method: 'POST', json: { path: b.dataset.local } });
      await load(); $('#art').value = r.path; updPreview();
      if (!member && !$('#ltitle').value.trim()) $('#ltitle').value = b.dataset.local.split('/').pop().replace(/\.[^.]+$/, '');
      $('#locBox').hidden = true; $('#art').focus(); toast(`${__("Đã chép vào shares/")}${r.path}`);
    } catch (err) { b.disabled = false; serr(err.message); }
  };
  $('#upBtn').onclick = () => $('#upFile').click();
  $('#upFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const fd = new FormData(); fd.append('file', f);
    try { const r = await api('/api/shares/artifacts', { method: 'POST', form: fd }); await load(); $('#art').value = r.path; updPreview(); toast(__("Đã thêm artifact")); } catch (err) { serr(err.message); }
    e.target.value = '';
  };
  if (!member) $('#mk').onclick = async () => {
    const artifact = $('#art').value;
    if (!artifact) return serr(__("Chọn artifact trước"));
    const pw = $('#pw').value.trim();
    if (pw && pw.length < 4) return serr(__("Mật khẩu cần ít nhất 4 ký tự"));
    const mv = $('#maxv').value.trim();
    if (mv && !(+mv > 0)) return serr(__("Giới hạn lượt xem phải là số dương"));
    const editable = $('#ledit').checked;
    if (editable && !pw) return serr(__("Link cho phép sửa cần đặt mật khẩu"));
    const comments = $('#lcomm').checked;
    if (comments && !pw) return serr(__("Link cho góp ý cần đặt mật khẩu"));
    if (comments && !/\.md$/i.test(artifact)) return serr(__("Chỉ nhận góp ý trên file .md"));
    try {
      const l = await api('/api/shares/links', { method: 'POST', json: { artifact, title: $('#ltitle').value.trim(), expiresDays: $('#days').value, password: pw, maxViews: mv, editable, comments } });
      $('#newLink').innerHTML = `<div class="agentline" style="margin:10px 0 0">${__("Link mới: <code style=\"overflow-wrap:anywhere\">{0}</code>", [esc(l.url)])} <button class="small" data-copy="${esc(l.url)}" ${data.reachable ? '' : 'disabled'}>${__("Chép")}</button></div>`;
      $('#pw').value = ''; $('#maxv').value = ''; serr(''); load();
    } catch (e) { if (current()) { serr(e.message); if (e.status === 503) await load(); } }
  };
  view.onclick = async (e) => {
    const lt = e.target.closest('[data-lacct]');
    if (lt) {
      const box = view.querySelector(`.lacc[data-lacc="${lt.dataset.lacct}"]`);
      if (box) { box.hidden = !box.hidden; lt.setAttribute('aria-expanded', String(!box.hidden)); lt.querySelector('.lchev').textContent = box.hidden ? '▸' : '▾'; }
      return;
    }
    const c = e.target.closest('[data-copy]');
    if (c) { try { await navigator.clipboard.writeText(c.dataset.copy); toast(__("Đã chép link")); } catch { toast(c.dataset.copy); } }
    const r = e.target.closest('[data-revoke]');
    if (r && confirm(__("Thu hồi link này? Người đang có link sẽ không xem được nữa."))) { try { await api(`/api/shares/links/${r.dataset.revoke}/revoke`, { method: 'POST' }); toast(__("Đã thu hồi")); load(); } catch (err) { toast(err.message); } }
  };
  cleanup.push(() => { view.onclick = null; });
  await load();
}

// ---------------- Xuất bản lên web công khai ----------------
async function renderPublish() {
  const live = alive();
  view.innerHTML = outTabs('publish') + `
    <div class="card" style="margin-bottom:12px">
      <b>${__("Xuất bản lên web công khai")}</b>
      <p class="small muted" style="margin:6px 0 0">${__("Chỉ những gì bạn đánh dấu mới được chép sang <code>site/</code>: bài trong <code>blog/</code> có <code>public: true</code>, paper bật “Hiện trên web công khai” (chỉ tiêu đề, tác giả, link, tóm tắt), và <code>cv/cv.yml</code>, <code>cv/cv.pdf</code>. Ghi chú, ảnh vở, PDF paper và nháp không bao giờ lên web.")}</p>
    </div>
    <div class="card" style="margin-bottom:12px"><div class="row"><b class="grow">${__("Thay đổi sẽ được xuất bản")}</b><button id="reload">${__("Kiểm tra lại")}</button></div><div id="plan" style="margin-top:8px">${__("Đang kiểm tra…")}</div>
      <div class="row" style="margin-top:12px"><button class="primary" id="apply">${__("Cập nhật site")}</button><button id="push">${__("Đẩy lên GitHub Pages")}</button></div>
      <div class="err" id="perr" role="alert"></div><div id="pres" class="small"></div></div>
    <div class="card"><b>${__("Nối với GitHub")}</b><div id="gitinfo" class="small" style="margin-top:6px"></div></div>`;
  const perr = (m) => { $('#perr').textContent = m; };
  const list = (title, arr) => arr.length ? `<div class="small" style="margin-top:6px"><b>${title}</b><br>${arr.map((x) => `<code>${esc(x)}</code>`).join('<br>')}</div>` : '';
  async function load() {
    perr('');
    try {
      const p = await api('/api/publish');
      const n = p.add.length + p.update.length + p.remove.length;
      $('#plan').innerHTML = (n ? '' : __("<div class=\"small muted\">Không có gì mới để xuất bản.</div>"))
        + list(__("Thêm"), p.add) + list(__("Cập nhật"), p.update) + list(__("Gỡ khỏi web"), p.remove)
        + (p.warnings.length ? `<div class="err" style="margin-top:6px">${p.warnings.map(esc).join('<br>')}</div>` : '')
        + (p.same.length ? `<div class="small muted" style="margin-top:6px">${p.same.length} ${__("mục không đổi.")}</div>` : '');
      const g = p.git;
      $('#gitinfo').innerHTML = g.origin
        ? `${__("Repo: <code>{0}</code> · nhánh <code>{1}</code>", [esc(g.origin), esc(g.branch)])}${g.ahead ? ` ${__("· {0} commit chưa đẩy", [g.ahead])}` : ''}`
        : `${__("Chưa nối với repo GitHub. Làm một lần trên PC lab:")}<pre style="white-space:pre-wrap">${__("gh repo create &lt;tên-github&gt;.github.io --public cd")} ${esc(status.root ? `${status.root}/site` : '<workspace>/site')}
${__("git remote add origin https://github.com/&lt;tên-github&gt;/&lt;tên-github&gt;.github.io.git")}</pre>${__("Sau đó sửa <code>site/_config.yml</code> (tên, url) và trong GitHub bật Pages từ nhánh <code>gh-pages</code>.")}`;
    } catch (e) { $('#plan').textContent = ''; perr(e.message); }
  }
  $('#reload').onclick = load;
  $('#apply').onclick = async () => {
    try { const r = await api('/api/publish/apply', { method: 'POST' }); $('#pres').textContent = r.commit ? `${__("Đã cập nhật site/ (commit {0}). Bấm “Đẩy lên GitHub Pages” để đưa lên web.", [r.commit])}` : __("Site đã đúng, không có gì thay đổi."); load(); } catch (e) { perr(e.message); }
  };
  $('#push').onclick = async () => {
    if (!confirm(__("Đẩy site lên GitHub Pages? Nội dung sẽ công khai trên internet."))) return;
    $('#pres').textContent = __("Đang đẩy…");
    try { await api('/api/publish/push', { method: 'POST' }); $('#pres').textContent = __("Đã đẩy lên GitHub. GitHub Actions sẽ build trong vài phút."); load(); } catch (e) { $('#pres').textContent = ''; perr(e.message); }
  };
  await load();
  if (!live()) return;
}

// ---------------- Nghiên cứu (kết quả pipeline đẩy sang research/<id>/) ----------------
const RS = { run: __("Đang chạy"), pos: __("Dương tính"), kill: __("Chấm dứt"), stop: __("Dừng"), hold: __("Chặn / tạm dừng") };
const STAGES = [__("Khởi đầu"), 'B0', __("Đăng ký trước"), __("Xác nhận"), __("Cuối cùng"), __("Kết luận")];
const WHO = { me: __("Bạn"), user: __("Bạn"), gpu: 'GPU', codex: 'Codex', claude: 'Claude', lab: __("Phòng thí nghiệm"), nas: 'NAS' };

function countdown(at) {
  const t = Date.parse(at) - Date.now();
  if (!isFinite(t)) return '';
  if (t <= 0) return __("đã tới");
  const d = Math.floor(t / 864e5), h = Math.floor((t % 864e5) / 36e5), m = Math.floor((t % 36e5) / 6e4);
  return [d && __("{0} ngày", [d]), __("{0} giờ {1} phút", [h, m])].filter(Boolean).join(' ');
}

const progress = (stage) => `<div class="prog" title="${esc(__("Bước {0}/6: {1}", [stage + 1, STAGES[stage]]))}">${STAGES.map((x, i) => `<i class="${i < stage ? 'on' : i === stage ? 'cur' : ''}"></i>`).join('')}</div>`;

function researchTile(list) {
  if (!list?.length) return '';
  return `<div class="tile">
    <h3>${icon('flask')} ${__("Pipeline nghiên cứu")}</h3>
    ${list.map((r) => `<a class="rsum" href="#/research/${encodeURIComponent(r.id)}">
      <div class="row"><span class="dot ${r.error ? 'bad' : r.stale ? '' : r.state?.level === 'bad' ? 'bad' : r.state?.level === 'warn' ? 'warn' : r.counts.run ? 'run' : 'ok'}"></span>
        <b class="grow ellipsis">${esc(r.name)}</b><span class="small muted">${r.received ? `${__("nhận")} ${ago(r.received)}` : __("chưa có dữ liệu")}</span></div>
      ${r.error ? `<p class="warnline small">${esc(r.error)}</p>` : `
      ${r.stale ? __("<p class=\"warnline small\">Hơn 2 giờ chưa nhận bản mới. Kiểm tra cron đẩy trên server.</p>") : ''}
      ${r.state?.text ? `<p class="small">${esc(r.state.text)}</p>` : ''}
      <div class="row small muted">${r.lanes.length} ${__("lane · {0} đang chạy · {1} dương tính · {2} dừng", [r.counts.run, r.counts.pos, r.counts.kill + r.counts.stop])}${r.blockers ? ` · <span class="errtext">${__("{0} việc chặn", [r.blockers])}</span>` : ''}</div>
      ${r.lanes.length ? `<div class="lanebars">${r.lanes.map((l) => `<div class="lb"><span class="grow ellipsis">${esc(l.idea)} · ${esc(l.title)}</span><span class="small muted">${STAGES[l.stage] || ''}</span>${bar(Math.round((l.stage + 0.5) / 6 * 100), 101)}</div>`).join('')}</div>` : ''}
      ${r.latest.map((t) => `<div class="actline"><span class="small muted">${esc(fmtTime(t.at))}</span><span class="grow ellipsis">${esc(t.title)}</span></div>`).join('')}`}
    </a>`).join('')}
  </div>`;
}

// Biểu đồ cột nhóm (status.json "charts"). Bảng màu phân loại cố định theo thứ tự chuỗi, đã kiểm CVD; mỗi cột có tooltip
// và nhãn số khi ít cột; luôn có chú giải và bảng số để không phụ thuộc màu.
const SERIES = ['s1', 's2', 's3', 's4'];
function groupedBars(c) {
  const W = 560, H = 220, L = 44, B = 26, T = 12, R = 8;
  const vals = c.series.flatMap((x) => x.values).filter((v) => v != null);
  const max = Math.max(...vals, 0) || 1;
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const gw = (W - L - R) / c.labels.length, n = c.series.length;
  const bw = Math.min(28, (gw - 12) / n - 2);
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const showVals = c.labels.length * n <= 12;
  let g = '';
  for (let v = 0; v <= top + 1e-9; v += step) g += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmtNum(v)}${c.unit.length <= 2 ? esc(c.unit) : ''}</text>`;
  c.labels.forEach((lab, i) => {
    const x0 = L + i * gw + (gw - n * (bw + 2)) / 2;
    c.series.forEach((sr, j) => {
      const v = sr.values[i]; if (v == null) return;
      const x = x0 + j * (bw + 2), h = Math.max(1, y(0) - y(v));
      g += `<path class="bar-${SERIES[j]}" d="M${x},${y(0)} V${y(0) - h + 4} q0,-4 4,-4 h${bw - 8} q4,0 4,4 V${y(0)} Z"><title>${esc(sr.name)} · ${esc(lab)}: ${fmtNum(v)}${esc(c.unit)}</title></path>`;
      if (showVals) g += `<text class="val" x="${x + bw / 2}" y="${y(0) - h - 4}" text-anchor="middle">${fmtNum(v)}</text>`;
    });
    g += `<text class="ax" x="${L + i * gw + gw / 2}" y="${H - 8}" text-anchor="middle">${esc(lab)}</text>`;
  });
  return `<figure class="chart">
    <figcaption><b>${esc(c.title)}</b>${c.unit.length > 2 ? ` <span class="small muted">(${esc(c.unit.trim())})</span>` : ''}${c.lower_better ? __(" <span class=\"small muted\">· thấp hơn là tốt hơn</span>") : ''}</figcaption>
    ${n > 1 ? `<div class="legend">${c.series.map((x, j) => `<span><i class="sw-${SERIES[j]}"></i>${esc(x.name)}</span>`).join('')}</div>` : ''}
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(c.title)}">${g}</svg>
    ${c.note ? `<p class="small muted">${esc(c.note)}</p>` : ''}
    <details class="small"><summary>${__("Xem bảng số")}</summary><div class="tw"><table><tr><th></th>${c.labels.map((l) => `<th>${esc(l)}</th>`).join('')}</tr>
      ${c.series.map((x) => `<tr><th>${esc(x.name)}</th>${x.values.map((v) => `<td>${v == null ? '–' : fmtNum(v)}</td>`).join('')}</tr>`).join('')}</table></div></details>
  </figure>`;
}
function niceStep(max) { const raw = max / 4, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw); }
const fmtNum = (v) => Number(v).toLocaleString(LOCALE, { maximumFractionDigits: 2 });

// Phân bố kết luận của các idea: một thanh xếp chồng, nhãn và số luôn hiện ở chú giải.
function outcomeBar(ideas) {
  const n = ideas.length; if (!n) return '';
  const parts = Object.keys(RS).map((k) => [k, ideas.filter((i) => i.status === k).length]).filter(([, c]) => c);
  return `<div class="obar" role="img" aria-label="${parts.map(([k, c]) => `${RS[k]} ${c}`).join(', ')}">${parts.map(([k, c]) => `<i class="${k}" style="flex:${c}" title="${RS[k]}: ${c}"></i>`).join('')}</div>
    <div class="legend">${parts.map(([k, c]) => `<span><i class="sw-${k}"></i>${RS[k]} <b>${c}</b></span>`).join('')}</div>`;
}
// Đồ thị paper–idea: mô phỏng lực đơn giản trên canvas (không cần thư viện ngoài).
// Idea là nút lớn, tô theo kết luận; paper là nút nhỏ, tô theo lĩnh vực (8 lĩnh vực nhiều nhất, còn lại xám).
const IDEA_COLOR = { pos: '--ok', kill: '--err', run: '--accent', stop: '--star', hold: '--faint', '': '--faint' };
const AREA_COLORS = ['#4a86e8', '#e8833a', '#2fa36b', '#9b6bd6', '#d4a017', '#e0533d', '#16a3b8', '#c2568f'];
async function paperGraph(el, id, openPaper) {
  el.innerHTML = __("<div class=\"empty\">Đang dựng đồ thị…</div>");
  let g;
  try { g = await api(`/api/research/${encodeURIComponent(id)}/graph`); } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (!g.papers.length) { el.innerHTML = __("<div class=\"empty\">Chưa có paper nào gắn với idea (trường ideas[] trong papers.json).</div>"); return; }
  const areaCount = {};
  for (const p of g.papers) areaCount[p.area || __("Khác")] = (areaCount[p.area || __("Khác")] || 0) + 1;
  const topAreas = Object.entries(areaCount).filter(([a]) => a !== __("Khác")).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([a]) => a);
  const areaColor = (a) => AREA_COLORS[topAreas.indexOf(a)] || '#8a94a3';
  const cssv = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const gfont = cssv("--font") || "sans-serif";
  const nodes = [], idx = {};
  const deg = {};
  for (const p of g.papers) for (const i of p.ideas) deg[i] = (deg[i] || 0) + 1;
  g.ideas.forEach((i, k) => { const a = (k / g.ideas.length) * Math.PI * 2; idx[`i:${i.id}`] = nodes.push({ key: `i:${i.id}`, kind: 'idea', d: i, r: 6 + Math.sqrt(deg[i.id] || 1) * 2.2, x: Math.cos(a) * 220, y: Math.sin(a) * 220, vx: 0, vy: 0 }) - 1; });
  g.papers.forEach((p) => { idx[`p:${p.id}`] = nodes.push({ key: `p:${p.id}`, kind: 'paper', d: p, r: 3.6 + Math.min(p.ideas.length, 6) * 0.5, x: (Math.random() - 0.5) * 500, y: (Math.random() - 0.5) * 500, vx: 0, vy: 0 }) - 1; });
  const links = [];
  for (const p of g.papers) for (const i of p.ideas) if (idx[`i:${i}`] !== undefined) links.push([idx[`p:${p.id}`], idx[`i:${i}`]]);
  const nb = nodes.map(() => new Set());
  for (const [a, b] of links) { nb[a].add(b); nb[b].add(a); }

  el.innerHTML = `<div class="gwrap">
    <div class="rbar"><input id="gq" type="search" aria-label="${esc(__("Tìm idea (I10) hoặc tên paper"))}" placeholder="${esc(__("Tìm idea (I10) hoặc tên paper"))}"><select id="garea" aria-label="${esc(__("Mọi lĩnh vực"))}"><option value="">${__("Mọi lĩnh vực")}</option>${topAreas.map((a) => `<option>${esc(a)}</option>`).join('')}</select>
      <button id="gfit" class="small">${__("Vừa khung")}</button><span class="small muted">${g.ideas.length} ${__("idea · {0} paper · {1} liên kết · kéo để di chuyển, cuộn để phóng to", [g.papers.length, links.length])}</span></div>
    <select id="graphNode" aria-label="${esc(__("Chọn nút trên đồ thị"))}"><option value="">${__("Chọn nút trên đồ thị")}</option>${nodes.map((n, i) => `<option value="${i}">${esc(n.d.id)} · ${esc(n.d.title)}</option>`).join('')}</select>
    <div class="gbox"><canvas id="gcv" aria-label="${esc(__("Đồ thị liên kết paper và idea"))}"></canvas><div class="gtip" id="gtip" hidden></div>
      <aside class="ginfo" id="ginfo"><p class="small muted">${__("Bấm vào một nút để xem chi tiết. Nút lớn là idea, nút nhỏ là paper.")}</p></aside></div>
    <div class="legend small">${Object.entries({ pos: __("Idea dương tính"), run: __("Đang chạy"), kill: __("Chấm dứt"), stop: __("Dừng"), hold: __("Chờ") }).map(([k, t]) => `<span><i style="background:var(${IDEA_COLOR[k]});border-radius:50%"></i>${t}</span>`).join('')}
      <span class="muted">·</span>${topAreas.map((a) => `<span><i style="background:${areaColor(a)};width:8px;height:8px;border-radius:50%"></i>${esc(a)}</span>`).join('')}<span>${__("<i style=\"background:#8a94a3;width:8px;height:8px;border-radius:50%\"></i>Khác")}</span></div>
  </div>`;
  const cv = $('#gcv', el), ctx = cv.getContext('2d'), tip = $('#gtip', el), info = $('#ginfo', el);
  let W = 0, H = 0, dpr = 1, cam = { x: 0, y: 0, k: 1 }, hover = -1, sel = -1, q = '', area = '', alpha = 1, raf = 0, drag = null;
  const resize = () => { const b = cv.getBoundingClientRect(); dpr = window.devicePixelRatio || 1; W = b.width; H = b.height; cv.width = W * dpr; cv.height = H * dpr; draw(); };
  const toWorld = (sx, sy) => [(sx - W / 2) / cam.k - cam.x, (sy - H / 2) / cam.k - cam.y];
  const match = (n) => (!q || (n.kind === 'idea' ? `${n.d.id} ${n.d.title}` : `${n.d.id} ${n.d.title}`).toLowerCase().includes(q)) && (!area || n.kind === 'idea' || n.d.area === area);
  const colorOf = (n) => (n.kind === 'idea' ? cssv(IDEA_COLOR[n.d.status] || '--faint') : areaColor(n.d.area));

  function tick() {
    const n = nodes.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = nodes[i], b = nodes[j]; let dx = b.x - a.x, dy = b.y - a.y; let d2 = dx * dx + dy * dy || 0.01;
      if (d2 > 90000) continue;
      const f = (a.kind === 'idea' && b.kind === 'idea' ? 2600 : 520) / d2 * alpha; const d = Math.sqrt(d2);
      dx /= d; dy /= d; a.vx -= dx * f; a.vy -= dy * f; b.vx += dx * f; b.vy += dy * f;
    }
    for (const [i, j] of links) {
      const a = nodes[i], b = nodes[j]; const dx = b.x - a.x, dy = b.y - a.y; const d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - 46) * 0.02 * alpha; a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f * 0.35; b.vy -= dy / d * f * 0.35;
    }
    for (const a of nodes) {
      if (drag?.node === a) { a.vx = a.vy = 0; continue; }
      a.vx -= a.x * 0.004 * alpha; a.vy -= a.y * 0.004 * alpha;
      a.vx *= 0.82; a.vy *= 0.82; a.x += a.vx; a.y += a.vy;
    }
    alpha *= 0.985;
  }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2); ctx.scale(cam.k, cam.k); ctx.translate(cam.x, cam.y);
    const focus = sel >= 0 ? sel : hover;
    const lit = focus >= 0 ? new Set([focus, ...nb[focus]]) : null;
    const filt = q || area;
    ctx.lineWidth = 1 / cam.k;
    for (const [i, j] of links) {
      const on = lit ? lit.has(i) && lit.has(j) && (i === focus || j === focus) : !filt || (match(nodes[i]) && match(nodes[j]));
      ctx.strokeStyle = on && lit ? cssv('--accent') : cssv('--border-strong');
      ctx.globalAlpha = on ? (lit ? 0.9 : 0.5) : 0.08;
      ctx.beginPath(); ctx.moveTo(nodes[i].x, nodes[i].y); ctx.lineTo(nodes[j].x, nodes[j].y); ctx.stroke();
    }
    nodes.forEach((n, i) => {
      const on = lit ? lit.has(i) : !filt || match(n);
      ctx.globalAlpha = on ? 1 : 0.15;
      ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2); ctx.fillStyle = colorOf(n); ctx.fill();
      ctx.lineWidth = (i === focus ? 3 : 1.5) / cam.k; ctx.strokeStyle = i === focus ? cssv('--text') : cssv('--surface'); ctx.stroke();
      if (n.kind === 'idea' && on && (cam.k > 0.6 || lit)) {
        ctx.fillStyle = cssv('--text'); ctx.font = `${600} ${11 / Math.max(cam.k, 0.7)}px ${gfont}`; ctx.textAlign = 'center';
        ctx.fillText(n.d.id, n.x, n.y - n.r - 4 / cam.k);
      }
    });
    ctx.globalAlpha = 1;
  }
  function loop() { if (alpha > 0.02 || drag) { tick(); } draw(); if (alpha > 0.02 || drag) raf = requestAnimationFrame(loop); else raf = 0; }
  const kick = (a = 0.3) => { if (matchMedia('(prefers-reduced-motion: reduce)').matches) return; alpha = Math.max(alpha, a); if (!raf) raf = requestAnimationFrame(loop); };
  const fit = () => {
    const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
    const w = Math.max(...xs) - Math.min(...xs) + 60, h = Math.max(...ys) - Math.min(...ys) + 60;
    cam.k = Math.min(W / w, H / h, 2.5); cam.x = -(Math.max(...xs) + Math.min(...xs)) / 2; cam.y = -(Math.max(...ys) + Math.min(...ys)) / 2; draw();
  };
  const pick = (sx, sy) => { const [x, y] = toWorld(sx, sy); let best = -1, bd = Infinity; nodes.forEach((n, i) => { const d = Math.hypot(n.x - x, n.y - y); if (d < n.r + 6 / cam.k && d < bd) { bd = d; best = i; } }); return best; };
  function show(i) {
    sel = i; $('#graphNode', el).value = i < 0 ? '' : String(i); draw();
    if (i < 0) { info.innerHTML = __("<p class=\"small muted\">Bấm vào một nút để xem chi tiết.</p>"); return; }
    const n = nodes[i];
    const rel = [...nb[i]].map((k) => nodes[k]);
    if (n.kind === 'idea') {
      info.innerHTML = `<div class="row"><b class="mono">${esc(n.d.id)}</b>${n.d.status ? `<span class="pill ${n.d.status}">${RS[n.d.status] || n.d.status}</span>` : ''}</div>
        <p class="small" style="margin:6px 0">${esc(n.d.title || __("(chưa có tiêu đề)"))}</p>${n.d.result ? `<p class="small muted">${esc(n.d.result)}</p>` : ''}
        <div class="small muted" style="margin-top:8px">${rel.length} ${__("paper liên quan")}</div>
        <div class="glist">${rel.sort((a, b) => (b.d.year || 0) - (a.d.year || 0)).map((p) => `<a href="#" data-node="${idx[p.key]}"><i style="background:${areaColor(p.d.area)}"></i><span class="ellipsis">${esc(p.d.title)}</span><span class="faint">${esc(p.d.year)}</span></a>`).join('')}</div>`;
    } else {
      info.innerHTML = `<b>${esc(n.d.title)}</b><div class="small muted">${esc(n.d.id)} · ${esc(n.d.year)}${n.d.area ? ` · ${esc(n.d.area)}` : ''}${n.d.verified ? __(" · <span class=\"oktext\">đã kiểm số</span>") : ''}</div>
        ${n.d.summary ? `<p class="small">${esc(n.d.summary)}</p>` : ''}
        <div class="row small">${paperSourceLink(n.d.url, __("Mở paper"))}<a href="#" data-open="${esc(n.d.id)}">${__("Xem trong tab Paper")}</a></div>
        <div class="small muted" style="margin-top:8px">${__("Dùng cho {0} idea", [rel.length])}</div>
        <div class="glist">${rel.map((x) => `<a href="#" data-node="${idx[x.key]}"><i style="background:${colorOf(x)}"></i><b class="mono">${esc(x.d.id)}</b><span class="ellipsis">${esc(x.d.title)}</span></a>`).join('')}</div>`;
    }
  }
  $('#graphNode', el).onchange = (e) => show(e.target.value === '' ? -1 : Number(e.target.value));
  info.onclick = (e) => {
    const a = e.target.closest('[data-node]'), o = e.target.closest('[data-open]');
    if (a) { e.preventDefault(); const k = +a.dataset.node; cam.x = -nodes[k].x; cam.y = -nodes[k].y; show(k); }
    if (o) { e.preventDefault(); openPaper(o.dataset.open); }
  };
  cv.onpointerdown = (e) => {
    cv.setPointerCapture(e.pointerId);
    const b = cv.getBoundingClientRect(), i = pick(e.clientX - b.left, e.clientY - b.top);
    drag = { node: i >= 0 ? nodes[i] : null, sx: e.clientX, sy: e.clientY, cx: cam.x, cy: cam.y, moved: false, i };
    if (drag.node) kick(0.15);
  };
  cv.onpointermove = (e) => {
    const b = cv.getBoundingClientRect(), sx = e.clientX - b.left, sy = e.clientY - b.top;
    if (drag) {
      if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 3) drag.moved = true;
      if (drag.node) { const [x, y] = toWorld(sx, sy); drag.node.x = x; drag.node.y = y; draw(); }
      else { cam.x = drag.cx + (e.clientX - drag.sx) / cam.k; cam.y = drag.cy + (e.clientY - drag.sy) / cam.k; draw(); }
      return;
    }
    const i = pick(sx, sy);
    if (i !== hover) { hover = i; cv.style.cursor = i >= 0 ? 'pointer' : 'grab'; if (!raf) draw(); }
    if (i >= 0) { const n = nodes[i]; tip.hidden = false; tip.style.left = `${sx + 12}px`; tip.style.top = `${sy + 12}px`; tip.innerHTML = n.kind === 'idea' ? `<b>${esc(n.d.id)}</b> ${esc(n.d.title)}` : `${esc(n.d.title)} <span class="faint">${esc(n.d.year)}</span>`; }
    else tip.hidden = true;
  };
  cv.onpointerup = () => { if (drag && !drag.moved) show(drag.i); drag = null; };
  cv.onpointerleave = () => { tip.hidden = true; if (hover >= 0) { hover = -1; draw(); } };
  cv.onwheel = (e) => {
    e.preventDefault();
    const b = cv.getBoundingClientRect(), sx = e.clientX - b.left, sy = e.clientY - b.top;
    const [wx, wy] = toWorld(sx, sy);
    cam.k = Math.min(6, Math.max(0.15, cam.k * Math.exp(-e.deltaY * 0.0015)));
    cam.x = (sx - W / 2) / cam.k - wx; cam.y = (sy - H / 2) / cam.k - wy; draw();
  };
  $('#gq', el).oninput = (e) => {
    q = e.target.value.trim().toLowerCase(); sel = -1;
    const hit = q && nodes.findIndex((n) => match(n));
    if (hit >= 0 && q) { cam.x = -nodes[hit].x; cam.y = -nodes[hit].y; }
    draw();
  };
  $('#garea', el).onchange = (e) => { area = e.target.value; draw(); };
  $('#gfit', el).onclick = fit;
  const ro = new ResizeObserver(resize); ro.observe(cv);
  cleanup.push(() => { ro.disconnect(); cancelAnimationFrame(raf); });
  resize();
  // Chạy mô phỏng trước cho ổn định rồi mới vẽ động phần còn lại.
  for (let k = 0; k < 220; k++) tick();
  fit(); kick(0.05);
}

const KIND_LABEL = { suggest: __("Đề xuất"), question: __("Câu hỏi"), info: __("Thông tin"), priority: __("Ưu tiên") };
const KIND_ALL = { ...KIND_LABEL, answer: __("Trả lời"), done: __("Đã xong"), read: __("Nhờ đọc"), seed: __("Gợi ý idea") };
const natCmp = (a, b) => a.localeCompare(b, 'en', { numeric: true });
const COST = [['gpu_h', 'GPU-h'], ['cpu_h', 'CPU-h'], ['colab_cu', 'Colab CU'], ['claude', __("lượt Claude")], ['codex', __("lượt Codex")]];
const costLine = (c) => COST.filter(([k]) => c?.[k]).map(([k, t]) => `${fmtNum(c[k])} ${t}`).join(' · ');
const fsize = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

async function renderResearch(id) {
  const live = alive();
  view.innerHTML = __("<div class=\"empty\">Đang tải…</div>");
  let sources;
  try { sources = await api('/api/research'); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (!live()) return;
  if (!sources.length) {
    view.innerHTML = `<div class="card"><h1 style="margin-top:0">${__("Chưa có pipeline nào gửi kết quả")}</h1>
      <p class="muted">${__("Server chạy pipeline đẩy <code>status.json</code>, <code>docs/*.md</code> và <code>papers.json</code> vào <code>research/&lt;tên&gt;/</code> trên PC lab. Cách cài nằm trong <code>apps/research-hub/RESEARCH-SYNC.md</code>.")}</p></div>`;
    return;
  }
  if (!id || !sources.some((s) => s.id === id)) id = sources[0].id;
  const ui = { tab: 'ideas', f: 'all', q: '', doc: '', pq: '', parea: '', pused: false, poff: 0 };
  let last = null;

  const draw = async (force = false) => {
    let r;
    try { r = await api(`/api/research/${encodeURIComponent(id)}`); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    if (!force && last && last.received === r.received) { $('#rcv') && ($('#rcv').textContent = `${__("nhận")} ${ago(r.received)}`); return; }
    last = r;
    const d = r.data;
    const send = (json) => api(`/api/research/${encodeURIComponent(id)}/messages`, { method: 'POST', json });
    const answered = {}, doneB = {};
    for (const m of r.messages) { if (m.kind === 'answer' && m.ref?.question) answered[m.ref.question] = m; if (m.kind === 'done' && m.ref?.blocker) doneB[m.ref.blocker] = m; }
    const openQ = d ? d.questions.filter((q) => !answered[q.id]) : [];
    const tabs = [['ideas', `${__("Ý tưởng")}${d ? ` <small>${d.ideas.length}</small>` : ''}`], ['timeline', __("Dòng thời gian")],
      ...(r.docs.length || r.pdfs.length ? [['docs', `${__("Tài liệu <small>{0}</small>", [r.docs.length + r.pdfs.length])}`]] : []), ...(r.papers ? [['papers', __("Bài báo")], ['graph', __("Đồ thị liên kết")]] : []),
      ['talk', `${__("Góp ý cho researcher")}${r.messages.length ? ` <small>${r.messages.length}</small>` : ''}`]];
    if (!tabs.some(([k]) => k === ui.tab)) ui.tab = 'ideas';
    view.innerHTML = `
      ${sources.length > 1 ? `<div class="row" style="margin-bottom:10px">${sources.map((s) => `<a class="chip ${s.id === id ? 'on' : ''}" href="#/research/${encodeURIComponent(s.id)}">${esc(s.name)}</a>`).join('')}</div>` : ''}
      <section class="rhead">
        <div class="grow">
          <h1>${esc(d?.name || id)}</h1>
          <p class="muted small">${__("Pipeline cập nhật {0} ·", [d?.updated ? esc(fmtTime(d.updated)) : '?'])} <span id="rcv">${__("nhận")} ${r.received ? ago(r.received) : __("chưa có")}</span> ${__("· thư mục <code>research/{0}/</code>", [esc(id)])}</p>
        </div>
        <a class="small" href="#/chat?context=${encodeURIComponent(`research:${id}`)}&title=${encodeURIComponent(`${__("Quy trình")} ${d?.name || id}`)}" id="askLab">${icon('bot')} ${__("Hỏi agent về pipeline này")}</a>
      </section>
      ${r.error ? `<p class="warnline">${esc(r.error)}</p>` : ''}
      ${r.stale && !r.error ? __("<p class=\"warnline\">Hơn 2 giờ chưa nhận bản mới. Có thể cron đẩy trên server đã dừng hoặc mất kết nối.</p>") : ''}
      ${d && d.questions.length ? `<section class="tile questions" id="qs"><h3>${icon('bot')} ${__("Researcher hỏi bạn")}${openQ.length ? ` <span class="pill warn">${openQ.length} ${__("chờ trả lời")}</span>` : ''}</h3>
        ${d.questions.map((q) => { const a = answered[q.id]; return `<div class="q ${a ? 'done' : ''}" data-q="${esc(q.id)}">
          <div><b>${esc(q.title)}</b>${q.detail ? `<div class="small muted">${esc(q.detail)}</div>` : ''}</div>
          ${a ? `<p class="small oktext">${__("Bạn đã chọn: <b>{0}</b> ·", [esc(a.ref.choice)])} ${esc(fmtTime(a.at))}${a.received ? __(" · server đã nhận") : __(" · chờ server lấy")}</p>`
            : `<div class="row opts">${q.options.map((o) => `<button class="${o === q.default ? 'primary' : ''}" data-choice="${esc(o)}">${esc(o)}${o === q.default ? __(" <small>(mặc định)</small>") : ''}</button>`).join('')}
              <button class="ghost small" data-other>${__("Khác…")}</button></div>`}
        </div>`; }).join('')}
      </section>` : ''}
      ${d ? `
      <section class="bento">
        <div class="tile span2">
          <h3>${icon('pulse')} ${__("Bây giờ")}</h3>
          ${d.state.text ? `<p class="rstate ${d.state.level}"><span class="dot ${d.state.level === 'bad' ? 'bad' : d.state.level === 'ok' ? 'ok' : 'warn'}"></span>${esc(d.state.text)}</p>` : ''}
          ${d.summary ? `<div class="small">${mdDoc(d.summary)}</div>` : ''}
          ${d.blockers.map((b) => `<div class="blk"><span class="who-tag">${esc(WHO[b.who] || b.who || '·')}</span><div class="grow"><b>${esc(b.title)}</b><div class="small muted">${esc(b.detail)}</div></div>
            ${doneB[b.id] ? `<span class="small oktext">${__("đã báo xong")}</span>` : `<button class="small" data-bdone="${esc(b.id)}" title="${esc(__("Báo researcher việc này đã xong"))}">${__("Đã xong")}</button>`}</div>`).join('')}
        </div>
        <div class="tile span2">
          <h3>${icon('clock')} ${__("Mốc sắp tới")}</h3>
          ${d.milestones.map((m) => `<div class="cd"><div class="grow"><div>${esc(m.what)}</div><div class="small muted">${esc(fmtTime(m.at))}${m.note ? ` · ${esc(m.note)}` : ''}</div></div><b class="left" data-at="${esc(m.at)}">${countdown(m.at)}</b></div>`).join('') || __("<p class=\"muted small\">Không có.</p>")}
          ${d.stats.length ? `<div class="rstats">${d.stats.map((x) => `<div><b>${esc(x.value)}</b><span>${esc(x.label)}</span></div>`).join('')}</div>` : ''}
        </div>
      </section>
      ${d.lanes.length ? `<h2 class="rh">${__("Luồng")}</h2><section class="lanes">${d.lanes.map((l) => `<div class="tile lane">
        <div class="row"><span class="ln">${__("Luồng {0}", [esc(l.lane)])}</span><span class="small muted grow ellipsis">${esc(l.account)}</span><b class="small">${esc(l.idea)}</b></div>
        <div class="ttl">${esc(l.title)}</div>
        ${progress(l.stage)}<div class="prog-l">${STAGES.map((x) => `<span>${x}</span>`).join('')}</div>
        ${l.now ? `<p class="small">${esc(l.now)}</p>` : ''}${l.next ? `<p class="small muted">${__("Tiếp:")} ${esc(l.next)}</p>` : ''}
      </div>`).join('')}</section>` : ''}
      ${d.ideas.length ? `<h2 class="rh">${__("Kết luận các idea")}</h2><div class="tile">${outcomeBar(d.ideas)}</div>` : ''}
      ${d.charts.length ? `<h2 class="rh">${__("Kết quả")}</h2><section class="charts">${d.charts.map((c) => `<div class="tile">${groupedBars(c)}</div>`).join('')}</section>` : ''}
      ${d.sections.map((x) => `<section class="tile sec">${x.title ? `<h3>${esc(x.title)}</h3>` : ''}<div class="doc">${mdDoc(x.markdown)}</div></section>`).join('')}
      <div class="tabs" role="tablist" aria-label="${esc(__("Nghiên cứu"))}">${tabs.map(([k, t]) => `<button class="tab" role="tab" id="research-tab-${k}" aria-controls="rbody" tabindex="${ui.tab === k ? 0 : -1}" data-tab="${k}" aria-selected="${ui.tab === k}">${t}</button>`).join('')}</div>
      <div id="rbody" role="tabpanel" aria-labelledby="research-tab-${ui.tab}"></div>` : ''}`;

    if (!d) return;
    view.querySelectorAll('[data-bdone]').forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      try { await send({ kind: 'done', ref: { blocker: b.dataset.bdone }, text: `${__("Đã xong:")} ${d.blockers.find((x) => x.id === b.dataset.bdone)?.title || ''}` }); toast(__("Đã báo researcher.")); await draw(true); }
      catch (e) { b.disabled = false; toast(e.message); }
    }));
    $('#qs')?.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-choice],[data-other]');
      if (!btn) return;
      const qid = btn.closest('[data-q]').dataset.q;
      let choice = btn.dataset.choice;
      if (btn.hasAttribute('data-other')) { choice = (prompt(__("Câu trả lời của bạn")) || '').trim(); if (!choice) return; }
      btn.closest('.opts').querySelectorAll('button').forEach((x) => (x.disabled = true));
      try { await send({ kind: 'answer', ref: { question: qid, choice } }); toast(__("Đã gửi câu trả lời.")); await draw(true); }
      catch (err) { btn.closest('.opts').querySelectorAll('button').forEach((x) => (x.disabled = false)); toast(err.message); }
    });
    const tabList = view.querySelector('[role=tablist]');
    const activate = (button) => {
      ui.tab = button.dataset.tab;
      for (const tab of tabList.children) {
        tab.setAttribute('aria-selected', String(tab === button));
        tab.tabIndex = tab === button ? 0 : -1;
      }
      $('#rbody').setAttribute('aria-labelledby', button.id);
      body();
      button.focus();
    };
    tabList.onclick = (event) => { const tab = event.target.closest('[role=tab]'); if (tab) activate(tab); };
    tabList.onkeydown = (event) => {
      const tabs = [...tabList.children], i = tabs.indexOf(document.activeElement);
      const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      activate(tabs[(next + tabs.length) % tabs.length]);
    };
    body();

    function body() {
      const el = $('#rbody');
      if (ui.tab === 'ideas') {
        el.innerHTML = `<div class="rbar">${['all', ...Object.keys(RS)].map((k) => `<button class="chip ${ui.f === k ? 'on' : ''}" data-f="${k}">${k === 'all' ? __("Tất cả") : RS[k]} <span class="faint">${k === 'all' ? d.ideas.length : d.ideas.filter((i) => i.status === k).length}</span></button>`).join('')}
          <input id="rq" type="search" aria-label="${esc(__("Tìm theo ID hoặc từ khóa"))}" placeholder="${esc(__("Tìm theo ID hoặc từ khóa"))}" value="${esc(ui.q)}"></div><span id="ideaResults" class="sr-only" role="status"></span><div id="ideas" class="ideas"></div>`;
        const listIdeas = () => {
          const q = ui.q.toLowerCase();
          const rows = d.ideas.filter((i) => (ui.f === 'all' || i.status === ui.f) && (!q || `${i.id} ${i.title} ${i.idea} ${i.result}`.toLowerCase().includes(q)))
            .sort((a, b) => b.at.localeCompare(a.at));
          announceResults($('#ideaResults'), rows.length, __);
          $('#ideas').innerHTML = rows.map((i) => `<article class="idea ${i.status}">
            <div class="row"><b class="mono">${esc(i.id)}</b><span class="pill ${i.status}">${RS[i.status]}</span><span class="grow"></span><span class="small muted">${esc(fmtTime(i.at))}</span></div>
            <div class="ttl">${esc(i.title)}</div>
            ${i.idea ? `<p class="small"><span class="muted">${__("Ý tưởng ·")} </span>${esc(i.idea)}</p>` : ''}
            ${i.result ? `<p class="small"><span class="muted">${__("Kết quả ·")} </span>${esc(i.result)}</p>` : ''}
            ${costLine(i.cost) ? `<p class="small muted cost">${__("Chi phí ·")} ${esc(costLine(i.cost))}</p>` : ''}
            <div class="row small">${(() => { const mine = (x) => x.name.startsWith(`${i.id}-`) || x.name.startsWith(`${i.id}_`);
              return r.docs.filter(mine).sort((a, b) => natCmp(a.name, b.name)).map((x) => `<a href="#" data-open="${esc(x.name)}">${esc(x.name.slice(i.id.length + 1))}</a>`).join('')
                + r.pdfs.filter(mine).map((x) => `<a href="/api/research/${encodeURIComponent(id)}/pdf/${encodeURIComponent(x.name)}" target="_blank" rel="noopener">📄 ${esc(x.name.slice(i.id.length + 1))}</a>`).join(''); })()}
              <span class="grow"></span><a href="#" data-talk="${esc(i.id)}" class="muted">${__("Góp ý")}</a></div>
          </article>`).join('') || __("<div class=\"empty\">Không có idea khớp bộ lọc.</div>");
        };
        const goTab = (t) => activate(tabList.querySelector(`[data-tab="${t}"]`));
        $('#ideas').onclick = (e) => {
          const a = e.target.closest('[data-open]'), t = e.target.closest('[data-talk]');
          if (a) { e.preventDefault(); ui.doc = a.dataset.open; goTab('docs'); }
          if (t) { e.preventDefault(); ui.talkIdea = t.dataset.talk; goTab('talk'); }
        };
        el.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { ui.f = b.dataset.f; el.querySelectorAll('[data-f]').forEach((x) => x.classList.toggle('on', x === b)); listIdeas(); }));
        $('#rq').oninput = (e) => { ui.q = e.target.value.trim(); listIdeas(); };
        listIdeas();
      } else if (ui.tab === 'timeline') {
        const byDay = {};
        for (const t of [...d.timeline].sort((a, b) => b.at.localeCompare(a.at))) (byDay[t.at.slice(0, 10)] ||= []).push(t);
        // Chỉ mở 5 ngày gần nhất; ngày cũ hơn mở thêm 10 ngày mỗi lần bấm.
        const tlDays = Object.keys(byDay).length;
        el.innerHTML = Object.entries(byDay).map(([day, evs], i) => `<div class="tl-day" ${i >= 5 ? 'data-tlold hidden' : ''}><div class="tl-date">${esc(new Date(day).toLocaleDateString(LOCALE, { day: '2-digit', month: '2-digit', weekday: 'short' }))}</div>
          <div class="tl-items">${evs.map((t) => `<div class="ev ${t.kind}"><div class="row"><span class="small muted">${esc(t.at.slice(11, 16))}</span><b>${esc(t.title)}</b></div>${t.text ? `<p class="small muted">${esc(t.text)}</p>` : ''}</div>`).join('')}</div></div>`).join('')
          + (tlDays > 5 ? `<button type="button" class="small ghost actmore" id="tlMore">${__("Xem các ngày cũ hơn ({0} ngày)", [tlDays - 5])}</button>` : '')
          || __("<div class=\"empty\">Chưa có sự kiện.</div>");
        const more = el.querySelector('#tlMore');
        if (more) more.onclick = () => {
          const hid = [...el.querySelectorAll('[data-tlold][hidden]')];
          hid.slice(0, 10).forEach((x) => { x.hidden = false; });
          const left = hid.length - 10;
          if (left > 0) more.textContent = __("Xem các ngày cũ hơn ({0} ngày)", [left]); else more.remove();
        };
      } else if (ui.tab === 'docs') {
        const pdfRow = r.pdfs.length ? `<div class="pdfs">${r.pdfs.map((x) => `<a class="tile pdf" href="/api/research/${encodeURIComponent(id)}/pdf/${encodeURIComponent(x.name)}" target="_blank" rel="noopener">📄 <span class="grow ellipsis">${esc(x.name)}</span><span class="small muted">${fsize(x.size)} · ${ago(x.mtime)}</span></a>`).join('')}</div>` : '';
        if (!r.docs.length) { el.innerHTML = pdfRow; return; }
        if (!ui.doc || !r.docs.some((x) => x.name === ui.doc)) ui.doc = r.docs[0].name;
        // Ít tài liệu thì hiện nút; nhiều (DECISION/PREREG theo từng idea) thì dùng ô chọn có nhóm theo mã idea.
        const groups = {};
        for (const x of [...r.docs].sort((a, b) => natCmp(a.name, b.name))) { const g = /^(I\d+)[-_]/.exec(x.name)?.[1] || __("Chung"); (groups[g] ||= []).push(x.name); }
        el.innerHTML = `${pdfRow}<div class="row" style="margin:8px 0">${r.docs.length <= 12
          ? r.docs.map((x) => `<button class="chip ${x.name === ui.doc ? 'on' : ''}" data-doc="${esc(x.name)}">${esc(x.name)}</button>`).join('')
          : `<select id="docSel" aria-label="${esc(__("Chọn tài liệu"))}">${Object.entries(groups).sort(([a], [b]) => (a === __("Chung")) - (b === __("Chung")) || natCmp(b, a)).map(([g, ns]) => `<optgroup label="${esc(g)}">${ns.map((n) => `<option ${n === ui.doc ? 'selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('')}</select><span class="small muted">${r.docs.length} ${__("tài liệu")}</span>`}</div><article class="card doc" id="doc">${__("Đang tải…")}</article>`;
        el.querySelectorAll('[data-doc]').forEach((b) => (b.onclick = () => { ui.doc = b.dataset.doc; body(); }));
        if ($('#docSel')) $('#docSel').onchange = (e) => { ui.doc = e.target.value; body(); };
        fetch(`/api/research/${encodeURIComponent(id)}/docs/${encodeURIComponent(ui.doc)}`).then((x) => x.text()).then((t) => { $('#doc').innerHTML = mdDoc(t); }).catch((e) => { $('#doc').textContent = e.message; });
      } else if (ui.tab === 'papers') {
        el.innerHTML = `<div class="tile" id="pareas" style="margin-bottom:12px"></div>
          <div class="rbar"><input id="pq" type="search" aria-label="${esc(__("Tên bài, phương pháp, dataset, mã arXiv…"))}" placeholder="${esc(__("Tên bài, phương pháp, dataset, mã arXiv…"))}" value="${esc(ui.pq)}">
          <select id="parea" aria-label="${esc(__("Tất cả lĩnh vực"))}"><option value="">${__("Tất cả lĩnh vực")}</option></select>
          <select id="pyear" aria-label="${esc(__("Năm"))}"><option value="">${__("Mọi năm")}</option><option>2026</option><option>2025</option><option value="old">≤ 2024</option></select>
          <select id="psort" aria-label="${esc(__("Sắp xếp"))}"><option value="used">${__("Đã dùng cho idea trước")}</option><option value="new">${__("Mới nhất")}</option><option value="title">${__("Theo tên")}</option></select>
          <label class="small row"><input type="checkbox" id="pused" ${ui.pused ? 'checked' : ''}> ${__("Đã dùng cho idea")}</label>
          <label class="small row"><input type="checkbox" id="pver" ${ui.pver ? 'checked' : ''}> ${__("Đã kiểm số")}</label>
          <label class="small row"><input type="checkbox" id="pcode" ${ui.pcode ? 'checked' : ''}> ${__("Có code")}</label></div>
          <form class="row small" id="readForm" style="margin:6px 0"><input id="readUrl" type="url" aria-label="${esc(__("Dán link arXiv/PDF để researcher đọc bài mới"))}" placeholder="${esc(__("Dán link arXiv/PDF để researcher đọc bài mới"))}" class="grow"><button>${__("Đọc bài này")}</button></form>
          <p class="small muted" id="pcount" role="status"></p><div id="plist" class="ideas"></div>`;
        $('#readForm').onsubmit = async (e) => {
          e.preventDefault();
          const url = $('#readUrl').value.trim();
          if (!/^https?:\/\//.test(url)) return toast(__("Cần link http(s)"));
          try { await send({ kind: 'read', ref: { url } }); $('#readUrl').value = ''; toast(__("Đã gửi vào hộp thư của researcher.")); } catch (err) { toast(err.message); }
        };
        $('#plist').onclick = async (e) => {
          const n = e.target.closest('[data-note]'), s = e.target.closest('[data-seed]');
          if (n) {
            e.preventDefault();
            const box = n.closest('details').querySelector('.pnote');
            if (box.innerHTML) { box.innerHTML = ''; return; }
            box.textContent = __("Đang tải…");
            try { const t = await fetch(`/api/research/${encodeURIComponent(id)}/paper-notes/${encodeURIComponent(n.dataset.note)}`); box.innerHTML = t.ok ? mdDoc(await t.text()) : esc(await t.text()); }
            catch (err) { box.textContent = err.message; }
          }
          if (s) {
            e.preventDefault();
            const extra = prompt(__("Gợi ý thêm cho researcher (có thể để trống)"));
            if (extra === null) return;
            try { await send({ kind: 'seed', ref: { paper: s.dataset.seed }, text: `${__("Gợi ý idea từ paper")} ${s.dataset.seed}${extra.trim() ? `: ${extra.trim()}` : ''}` }); toast(__("Đã gửi gợi ý.")); }
            catch (err) { toast(err.message); }
          }
        };
        $('#pyear').value = ui.pyear || ''; $('#psort').value = ui.psort || 'used';
        const loadPapers = async (append = false) => {
          const qs = new URLSearchParams({ q: ui.pq, area: ui.parea, used: ui.pused ? '1' : '', year: ui.pyear || '', sort: ui.psort || 'used',
            verified: ui.pver ? '1' : '', code: ui.pcode ? '1' : '', offset: String(ui.poff), limit: '40' });
          let p;
          try { p = await api(`/api/research/${encodeURIComponent(id)}/papers?${qs}`); } catch (e) { $('#plist').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
          const sel = $('#parea');
          if (sel.options.length === 1) { sel.innerHTML += p.areas.map(([a, n]) => `<option value="${esc(a)}">${esc(a || __("Khác"))} (${n})</option>`).join(''); sel.value = ui.parea; }
          // Biểu đồ lĩnh vực: thanh tổng và phần đã kiểm số; bấm một dòng để lọc.
          const amax = p.areas[0]?.[1] || 1;
          $('#pareas').innerHTML = `<h3>${icon('book')} ${p.total.toLocaleString(LOCALE)} ${__("paper theo lĩnh vực · {0} đã kiểm số · {1} có code", [p.verified.toLocaleString(LOCALE), p.withCode.toLocaleString(LOCALE)])}</h3>
            <div class="legend small"><span>${__("<i class=\"sw-s1\"></i>Đã kiểm số")}</span><span>${__("<i class=\"sw-tot\"></i>Tổng")}</span><span class="muted">${__("· bấm để lọc")}</span></div>
            <div class="areas">${p.areas.slice(0, 20).map(([a, n, v]) => `<button class="arow ${ui.parea === a ? 'on' : ''}" data-area="${esc(a)}" title="${esc(__("{0}: {1} paper, {2} đã kiểm", [a || __("Khác"), n, v]))}">
              <span class="ellipsis">${esc(a || __("Khác"))}</span><span class="tr"><i class="tot" style="width:${n / amax * 100}%"></i><i class="ver" style="width:${v / amax * 100}%"></i></span><span class="n">${n}</span></button>`).join('')}</div>`;
          $('#pareas').querySelectorAll('[data-area]').forEach((b) => (b.onclick = () => { ui.parea = ui.parea === b.dataset.area ? '' : b.dataset.area; $('#parea').value = ui.parea; ui.poff = 0; loadPapers(); }));
          $('#pcount').textContent = `${p.matched.toLocaleString(LOCALE)} / ${__("{0} bài báo", [p.total.toLocaleString(LOCALE)])}`;
          const html = p.items.map((x) => `<details class="idea paper-r ${x.ideas.length ? 'used' : ''}"><summary>
            <div class="row"><span class="small muted mono">${esc(x.id)}</span>${x.ideas.map((i) => `<span class="pill pos">${esc(i)}</span>`).join('')}<span class="grow"></span><span class="small muted">${esc(x.year)}</span></div>
            <div class="ttl">${esc(x.title)}</div><div class="small muted">${esc(x.authors)}${x.area ? ` · ${esc(x.area)}` : ''}${x.verified ? __(" · <span class=\"oktext\">đã kiểm số</span>") : ''}</div></summary>
            ${x.venue ? `<p class="small"><span class="muted">${__("Nơi xuất bản")} · </span>${esc(x.venue)}</p>` : ''}
            ${x.summary ? `<p class="small">${esc(x.summary)}</p>` : ''}
            ${x.limits ? `<p class="small"><span class="muted">${__("Hạn chế ·")} </span>${esc(x.limits)}</p>` : ''}
            ${x.code ? `<p class="small"><span class="muted">${__("Mã và dữ liệu")} · </span>${esc(x.code)}</p>` : ''}
            <div class="row small">${paperSourceLink(x.url, __("Mở paper"))}
              ${x.note ? `<a href="#" data-note="${esc(x.id)}">${__("Xem note đầy đủ")}</a>` : ''}
              <span class="grow"></span><a href="#" data-seed="${esc(x.id)}">${__("Gợi ý idea từ bài này")}</a></div>
            <div class="pnote doc small"></div>
          </details>`).join('');
          if (append) { $('#pmore')?.remove(); $('#plist').insertAdjacentHTML('beforeend', html); } else $('#plist').innerHTML = html || __("<div class=\"empty\">Không có paper khớp.</div>");
          if (ui.poff + p.items.length < p.matched) {
            $('#plist').insertAdjacentHTML('beforeend', __("<button id=\"pmore\" class=\"more-btn\">Hiện thêm 40</button>"));
            $('#pmore').onclick = () => { ui.poff += 40; loadPapers(true); };
          }
        };
        let deb;
        $('#pq').oninput = (e) => { clearTimeout(deb); deb = setTimeout(() => { ui.pq = e.target.value.trim(); ui.poff = 0; loadPapers(); }, 250); };
        $('#parea').onchange = (e) => { ui.parea = e.target.value; ui.poff = 0; loadPapers(); };
        $('#pused').onchange = (e) => { ui.pused = e.target.checked; ui.poff = 0; loadPapers(); };
        $('#pver').onchange = (e) => { ui.pver = e.target.checked; ui.poff = 0; loadPapers(); };
        $('#pcode').onchange = (e) => { ui.pcode = e.target.checked; ui.poff = 0; loadPapers(); };
        $('#pyear').onchange = (e) => { ui.pyear = e.target.value; ui.poff = 0; loadPapers(); };
        $('#psort').onchange = (e) => { ui.psort = e.target.value; ui.poff = 0; loadPapers(); };
        loadPapers();
      } else if (ui.tab === 'graph') {
        paperGraph(el, id, (pid) => { ui.pq = pid; ui.poff = 0; activate(tabList.querySelector('[data-tab="papers"]')); });
      } else if (ui.tab === 'talk') {
        const replies = Object.fromEntries(d.replies.map((x) => [x.to, x]));
        el.innerHTML = `<form class="card talk" id="talkForm">
            <p class="small muted" style="margin-top:0">${__("Gửi đề xuất, câu hỏi hoặc thông tin cho researcher (supervisor của pipeline). Server lấy về ở lần đẩy kế tiếp; researcher tự quyết định và trả lời trong trang này.")}</p>
            <div class="row"><select id="tkind" aria-label="${esc(__("Loại"))}">${Object.entries(KIND_LABEL).map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
              <select id="tidea" aria-label="${esc(__("Idea liên quan"))}"><option value="">${__("Không gắn idea")}</option>${d.ideas.map((i) => `<option ${ui.talkIdea === i.id ? 'selected' : ''}>${esc(i.id)}</option>`).join('')}</select>
              ${r.pdfs.length ? `<select id="tpdf" aria-label="${esc(__("Bản thảo PDF"))}"><option value="">${__("Không gắn PDF")}</option>${r.pdfs.map((x) => `<option>${esc(x.name)}</option>`).join('')}</select>
              <input id="tpage" type="number" min="1" max="9999" placeholder="${esc(__("Trang"))}" style="width:6em" aria-label="${esc(__("Trang PDF"))}">` : ''}</div>
            <textarea id="ttext" aria-label="${esc(__("Ví dụ: thử thêm baseline S4D cho I11; paper 2206.11893 có số liệu Long Range Arena đáng xem…"))}" rows="4" placeholder="${esc(__("Ví dụ: thử thêm baseline S4D cho I11; paper 2206.11893 có số liệu Long Range Arena đáng xem…"))}">${esc(ui.talkDraft || '')}</textarea>
            <div class="row"><span class="grow err" id="terr" role="alert"></span><button class="primary">${__("Gửi cho researcher")}</button></div>
          </form>
          <div class="ideas" style="margin-top:12px">${r.messages.map((m) => `<article class="idea msgbox">
            <div class="row"><span class="pill">${KIND_ALL[m.kind] || esc(m.kind)}</span>${m.idea ? `<b class="mono">${esc(m.idea)}</b>` : ''}${m.ref?.pdf ? `<span class="small muted">📄 ${esc(m.ref.pdf)}${m.ref.page ? ` tr. ${m.ref.page}` : ''}</span>` : ''}<span class="grow"></span>
              <span class="small ${replies[m.id] ? 'oktext' : m.received ? 'muted' : 'errtext'}">${replies[m.id] ? __("đã trả lời") : m.received ? __("server đã nhận") : __("chờ server lấy")}</span><span class="small muted">${esc(fmtTime(m.at))}</span></div>
            <p class="small">${esc(m.text)}</p>
            ${replies[m.id] ? `<div class="reply small"><b>${__("Nhà nghiên cứu")}</b> · ${esc(fmtTime(replies[m.id].at))}<br>${esc(replies[m.id].text)}</div>` : ''}
          </article>`).join('') || __("<div class=\"empty\">Chưa gửi góp ý nào.</div>")}</div>`;
        $('#ttext').oninput = (e) => { ui.talkDraft = e.target.value; };
        $('#talkForm').onsubmit = async (e) => {
          e.preventDefault();
          const text = $('#ttext').value.trim();
          if (!text) return $('#ttext').focus();
          try {
            const pdf = $('#tpdf')?.value || '';
            await send({ kind: $('#tkind').value, idea: $('#tidea').value, text, ref: pdf ? { pdf, page: $('#tpage').value } : {} });
            ui.talkDraft = ''; ui.talkIdea = '';
            toast(__("Đã gửi. Server sẽ lấy ở lần đẩy kế tiếp."));
            await draw(true);
          } catch (err) { $('#terr').textContent = err.message; }
        };
      }
    }
  };
  await draw(true);
  // Kiểm tra bản mới mỗi phút; chỉ vẽ lại khi pipeline đã đẩy bản khác và người dùng không đang gõ.
  const t = every(() => {
    view.querySelectorAll('.cd .left').forEach((e) => { e.textContent = countdown(e.dataset.at); });
    if (!['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) draw();
  }, 60000);
  cleanup.push(() => clearInterval(t));
}

// ---------------- Tệp: trình duyệt kiểu cửa sổ hệ điều hành ----------------
// Duyệt (chỉ đọc) notes, papers, blog, cv, shares, views, research, inbox, memory.
// Sửa được: notes/, blog/_drafts/, cv/ và notes.md của từng paper (mở trong cửa sổ soạn thảo).
const FT = {
  folder: ['#e8b339', ''], md: ['#4a86e8', 'MD'], markdown: ['#4a86e8', 'MD'], txt: ['#8a94a3', 'TXT'], pdf: ['#e0533d', 'PDF'],
  png: ['#2fa36b', 'IMG'], jpg: ['#2fa36b', 'IMG'], jpeg: ['#2fa36b', 'IMG'], gif: ['#2fa36b', 'GIF'], webp: ['#2fa36b', 'IMG'], svg: ['#2fa36b', 'SVG'],
  html: ['#e8833a', 'HTML'], htm: ['#e8833a', 'HTML'], yaml: ['#9b6bd6', 'YAML'], yml: ['#9b6bd6', 'YAML'], json: ['#9b6bd6', 'JSON'], jsonl: ['#9b6bd6', 'JSONL'], csv: ['#2fa36b', 'CSV'], bib: ['#8a94a3', 'BIB'],
};
const extOf = (n) => (/\.([a-z0-9]+)$/i.exec(n)?.[1] || '').toLowerCase();
function ficon(e, big = true) {
  const sz = big ? 44 : 20;
  if (e.dir) return `<svg class="fic" width="${sz}" height="${sz}" viewBox="0 0 48 48" aria-hidden="true"><path d="M4 12a4 4 0 014-4h11l4 4h17a4 4 0 014 4v20a4 4 0 01-4 4H8a4 4 0 01-4-4z" fill="#d99a1e"/><path d="M4 18a4 4 0 014-4h32a4 4 0 014 4v18a4 4 0 01-4 4H8a4 4 0 01-4-4z" fill="#f2c14e"/></svg>`;
  const [c, label] = FT[extOf(e.name)] || ['#8a94a3', extOf(e.name).slice(0, 4).toUpperCase()];
  return `<svg class="fic" width="${sz}" height="${sz}" viewBox="0 0 48 48" aria-hidden="true"><path d="M10 4h20l10 10v28a2 2 0 01-2 2H10a2 2 0 01-2-2V6a2 2 0 012-2z" fill="var(--surface)" stroke="var(--border-strong)" stroke-width="1.5"/><path d="M30 4v8a2 2 0 002 2h8" fill="none" stroke="var(--border-strong)" stroke-width="1.5"/>${big && label ? `<rect x="5" y="26" width="${Math.max(22, label.length * 7 + 8)}" height="13" rx="3" fill="${c}"/><text x="${5 + Math.max(22, label.length * 7 + 8) / 2}" y="35.5" text-anchor="middle" font-size="8.5" font-weight="700" fill="#fff" font-family="system-ui,sans-serif">${label}</text>` : `<rect x="12" y="30" width="18" height="4" rx="2" fill="${c}"/>`}</svg>`;
}
const fbytes = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1)} MB` : b >= 1024 ? `${Math.round(b / 1024)} KB` : `${b} B`);
const rawUrl = (p, dl) => `/api/fs/raw?path=${encodeURIComponent(p)}${dl ? '&download=1' : ''}`;
const fileHash = (p) => `#/files/${encodeURIComponent(p)}`;
// Trang HTML xem theo đường dẫn thật (CSS/ảnh tương đối vẫn tải được), luôn sandbox.
const viewUrl = (p) => `/fsview/${String(p).split('/').map(encodeURIComponent).join('/')}`;

let fxSelect = null; // mục cần chọn sau khi tải lại thư mục (đổi tên, tải lên)
async function renderTrash() {
  const live = alive(); view.innerHTML = __("<div class=\"empty\">Đang tải…</div>");
  let rows; try { rows = await api('/api/trash'); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (!live()) return;
  view.innerHTML = `<section class="rhead"><div class="grow"><h1>${__("Thùng rác")}</h1><p class="muted small">${__("Không xóa vĩnh viễn. Khôi phục sẽ chọn tên mới nếu tên cũ đã tồn tại.")}</p></div><a class="small" href="#/files">${__("← Tệp")}</a></section><div class="list" id="trashList">${rows.length ? rows.map((x) => `<article class="card row" data-trash="${esc(x.path)}"><div class="grow"><b>${esc(x.origin)}</b><div class="small muted">${esc(x.area)} · ${esc(fmtTime(x.date || x.mtime))} · ${fbytes(x.size)}</div></div><button class="small" data-trash-preview aria-expanded="false" ${x.directory ? 'hidden' : ''}>${__("Xem")}</button><button class="small primary" data-trash-restore>${__("Khôi phục")}</button><pre class="small" data-trash-body hidden></pre></article>`).join('') : `<div class="empty">${__("Thùng rác trống")}</div>`}</div>`;
  $('#trashList').onclick = async e => {
    const row = e.target.closest('[data-trash]');
    if (!row) return;
    try {
      if (e.target.closest('[data-trash-restore]')) {
        const r = await api('/api/trash/restore', { method: 'POST', json: { path: row.dataset.trash } });
        row.querySelector('[data-trash-restore]').disabled = true;
        row.querySelector('[data-trash-preview]').hidden = true;
        row.querySelector('[data-trash-body]').hidden = true;
        row.querySelector('.grow').insertAdjacentHTML('beforeend', `<div class="small">${esc(r.path)}</div>`);
        const next = $('#trashList [data-trash-restore]:enabled') || view.querySelector('a[href="#/files"]');
        next.focus();
        toast(__("Đã khôi phục"));
      }
      if (e.target.closest('[data-trash-preview]')) {
        const body = row.querySelector('[data-trash-body]');
        if (body.hidden) body.textContent = await api(`/api/trash/content?path=${encodeURIComponent(row.dataset.trash)}`, { pluginText: true });
        body.hidden = !body.hidden;
        row.querySelector('[data-trash-preview]').setAttribute('aria-expanded', String(!body.hidden));
      }
    } catch (err) { toast(err.message); }
  };
}

async function renderFiles(rel) {
  const live = alive();
  let ui = { view: 'grid', q: '' };
  try { ui = { ...ui, ...JSON.parse(localStorage.getItem('fx') || '{}') }; } catch {}
  const saveUi = () => { try { localStorage.setItem('fx', JSON.stringify({ view: ui.view })); } catch {} };
  const breadcrumb = (dir, roots = []) => {
    const crumbs = ['', ...(dir ? dir.split('/') : [])];
    return `<nav class="crumbs" aria-label="${esc(__("Đường dẫn"))}">${crumbs.map((c, i) => {
      const label = i === 1 ? roots.find(([k]) => k === c)?.[1] || c : c;
      return `<a href="${fileHash(crumbs.slice(1, i + 1).join('/'))}">${i ? esc(label) : 'Wishbench'}</a>`;
    }).join('<span>›</span>')}</nav>`;
  };
  let d;
  try { d = await api(`/api/fs?path=${encodeURIComponent(rel || '')}`); }
  catch (e) {
    if (!live()) return;
    const parent = (rel || '').split('/').slice(0, -1).join('/');
    view.innerHTML = `<section class="card"><div class="wtool">${breadcrumb(rel)}</div><div class="empty">${esc(e.message)}<p><a href="${fileHash(parent)}">${__("Lên thư mục cha")}</a></p></div></section>`;
    return;
  }
  if (!live()) return;
  for (const e of d.entries || []) if (e.label) e.label = trServer(e.label);
  if (d.roots) d.roots = d.roots.map(([k, l]) => [k, trServer(l)]);
  const dir = d.type === 'dir' ? d.path : d.dir;
  const selected = d.type === 'file' ? d.path : null;
  const join = (n) => (dir ? `${dir}/${n}` : n);
  const canCreate = !!d.writable;
  const reload = (p = dir) => { const h = fileHash(p); if (location.hash === h) route(); else location.hash = h; };
  view.innerHTML = `<h1 class="sr-only">${__("Tệp")}</h1><div class="win" id="win">
    <div class="titlebar"><span class="lights" aria-hidden="true"><i></i><i></i><i></i></span><span class="wtitle">${icon('folder')} ${esc(dir ? dir.split('/').pop() : 'Wishbench')}</span><span class="small muted">${__("Tệp")}</span></div>
    <div class="wtool">
      <button class="iconbtn" id="fback" title="${esc(__("Lùi"))}" aria-label="${esc(__("Lùi"))}">‹</button><button class="iconbtn" id="ffwd" title="${esc(__("Tới"))}" aria-label="${esc(__("Tới"))}">›</button>
      <button class="iconbtn" id="fup" title="${esc(__("Lên thư mục cha"))}" aria-label="${esc(__("Lên"))}" ${dir ? '' : 'disabled'}>↑</button>
      ${breadcrumb(dir, d.roots)}
      <input id="fq" type="search" aria-label="${esc(__("Tìm trong thư mục"))}" placeholder="${esc(__("Tìm trong thư mục"))}" value="">
      <div class="seg"><button id="vgrid" aria-label="${esc(__("Lưới"))}" aria-pressed="${ui.view === 'grid'}" title="${esc(__("Lưới"))}">▦</button><button id="vlist" aria-label="${esc(__("Danh sách"))}" aria-pressed="${ui.view === 'list'}" title="${esc(__("Danh sách"))}">☰</button></div>
      ${canCreate ? `<button id="fnew" class="small">${icon('plus')} ${__("Tạo file")}</button><button id="fmkdir" class="small">${icon('folder')} ${__("Thư mục mới")}</button><button id="fup2" class="small">${__("Tải lên")}</button><input type="file" id="fupin" aria-label="${esc(__("Tải lên"))}" multiple hidden>` : dir ? __("<span class=\"small muted\" title=\"research/ do server khác đẩy sang; memory/ duyệt ở trang Memory\">Chỉ đọc</span>") : ''}
    </div>
    <div class="wbody">
      <aside class="wside"><div class="small muted wsh">${__("Truy cập nhanh")}</div><a href="#/files/__trash__">🗑 <span>${__("Thùng rác")}</span></a>
        ${d.roots.map(([k, t]) => `<a href="${fileHash(k)}" class="${dir.split('/')[0] === k ? 'on' : ''}">${ficon({ dir: true }, false)}<span>${esc(t)}</span></a>`).join('')}
      </aside>
      <section class="wmain" id="wmain" tabindex="0"></section><div class="dropzone" id="dropz" hidden>${__("Thả file để tải lên {0}/", [esc(dir)])}</div>
      <aside class="wpane" id="wpane" hidden></aside>
    </div>
    <div class="wstatus" id="wstatus" role="status"></div>
  </div>
  <dialog class="editwin" id="editwin"></dialog>`;

  // Lịch sử lùi/tới riêng cho trình duyệt tệp
  $('#fback').onclick = () => history.back();
  $('#ffwd').onclick = () => history.forward();
  $('#fup').onclick = () => { location.hash = fileHash(dir.split('/').slice(0, -1).join('/')); };
  const setView = (v) => { ui.view = v; saveUi(); $('#vgrid').setAttribute('aria-pressed', v === 'grid'); $('#vlist').setAttribute('aria-pressed', v === 'list'); list(); };
  $('#vgrid').onclick = () => setView('grid');
  $('#vlist').onclick = () => setView('list');
  $('#fq').oninput = (e) => { ui.q = e.target.value.trim().toLowerCase(); list(); };

  function list() {
    const es = d.entries.filter((e) => !ui.q || (e.label || e.name).toLowerCase().includes(ui.q));
    const main = $('#wmain');
    if (!es.length) { main.innerHTML = `<div class="empty">${ui.q ? __("Không có mục khớp.") : __("Thư mục trống.")}</div>`; }
    else if (ui.view === 'grid') {
      main.innerHTML = `<div class="fgrid">${es.map((e) => `<button type="button" class="fitem ${join(e.name) === selected ? 'sel' : ''}" data-path="${esc(join(e.name))}" data-dir="${e.dir ? 1 : ''}" title="${esc(e.name)}">${ficon(e)}<span class="fname">${esc(e.label || e.name)}</span></button>`).join('')}</div>`;
    } else {
      main.innerHTML = `<table class="ftable"><thead><tr><th>${__("Tên")}</th><th>${__("Ngày sửa")}</th><th>${__("Loại")}</th><th class="num">${__("Kích thước")}</th></tr></thead><tbody>${es.map((e) => `<tr class="fitem ${join(e.name) === selected ? 'sel' : ''}" data-path="${esc(join(e.name))}" data-dir="${e.dir ? 1 : ''}" tabindex="0">
        <td><span class="fcell">${ficon(e, false)}<span class="ellipsis">${esc(e.label || e.name)}</span></span></td><td class="muted">${esc(fmtTime(e.mtime))}</td><td class="muted">${e.dir ? __("Thư mục") : (FT[extOf(e.name)]?.[1] || extOf(e.name).toUpperCase() || __("Tệp tin"))}</td><td class="num muted">${e.dir ? '' : fbytes(e.size)}</td></tr>`).join('')}</tbody></table>`;
    }
    const nd = es.filter((e) => e.dir).length;
    $('#wstatus').textContent = `${es.length} ${__("mục")}${nd ? ` ${__("· {0} thư mục", [nd])}` : ''}${es.length - nd ? ` · ${__("{0} tệp", [es.length - nd])}` : ''}${ui.q ? __(" (đang lọc)") : ''}`;
  }
  list();

  // Một lần bấm: chọn và xem trước. Bấm đúp hoặc Enter: mở.
  const entry = (p) => d.entries.find((e) => join(e.name) === p);
  const openItem = (p) => {
    const e = entry(p);
    if (!e) return;
    if (e.dir) { location.hash = fileHash(p); return; }
    if (e.editable) { history.replaceState(null, '', fileHash(p)); editor(p); return; }
    window.open(rawUrl(p), '_blank', 'noopener');
  };
  const select = (p) => {
    view.querySelectorAll('.fitem.sel').forEach((x) => x.classList.remove('sel'));
    view.querySelector(`.fitem[data-path="${CSS.escape(p)}"]`)?.classList.add('sel');
    const e = entry(p);
    if (!e || e.dir) { $('#wpane').hidden = true; return; }
    preview(p, e);
  };
  $('#wmain').onclick = (ev) => { const it = ev.target.closest('.fitem'); if (it) select(it.dataset.path); };
  $('#wmain').ondblclick = (ev) => { const it = ev.target.closest('.fitem'); if (it) openItem(it.dataset.path); };
  $('#wmain').onkeydown = (ev) => {
    const it = ev.target.closest('.fitem');
    if (it && ev.key === 'Enter') { ev.preventDefault(); openItem(it.dataset.path); }
    if (it && ev.key === ' ') { ev.preventDefault(); select(it.dataset.path); }
    if (ev.key === 'Backspace' && dir && !ev.target.matches('input')) $('#fup').click();
    if (it && (ev.key === 'ContextMenu' || (ev.shiftKey && ev.key === 'F10'))) {
      ev.preventDefault();
      const rect = it.getBoundingClientRect();
      it.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: rect.left, clientY: rect.bottom }));
    }
    const sel = it?.dataset.path || view.querySelector('.fitem.sel')?.dataset.path;
    if (ev.key === 'F2' && sel && entry(sel)?.writable) { ev.preventDefault(); renameItem(sel); }
    if (ev.key === 'Delete' && sel && entry(sel)?.writable) { ev.preventDefault(); trashItem(sel); }
  };

  // Thao tác tệp: đổi tên, bỏ vào thùng rác (.trash/files/), thư mục mới, tải lên.
  async function renameItem(p) {
    const old = p.split('/').pop();
    const name = prompt(__("Tên mới"), old);
    if (!name || name.trim() === old) return;
    try { const r = await api('/api/fs/rename', { method: 'POST', json: { path: p, name: name.trim() } }); toast(__("Đã đổi tên")); fxSelect = r.path; reload(dir); }
    catch (err) { toast(err.message); }
  }
  async function trashItem(p) {
    const e = entry(p);
    const warn = p.startsWith('shares/') ? __("\nLink chia sẻ trỏ tới file này sẽ không mở được nữa.") : '';
    if (!confirm(`${__("Chuyển {0} \"{1}\" vào .trash/files/?{2} Khôi phục được bằng cách chép lại từ .trash.", [e?.dir ? __("thư mục") : 'file', p.split('/').pop(), warn])}`)) return;
    try { await api('/api/fs/trash', { method: 'POST', json: { path: p } }); toast(__("Đã chuyển vào thùng rác")); reload(dir); }
    catch (err) { toast(err.message); }
  }
  async function upload(files) {
    files = [...files];
    if (!files.length) return;
    const fd = new FormData();
    fd.append('dir', dir);
    files.forEach((f) => fd.append('files', f, f.name));
    toast(`${__("Đang tải lên {0} file…", [files.length])}`);
    try {
      const r = await fetch('/api/fs/upload', { method: 'POST', body: fd, headers: { 'x-hub': '1' } });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || r.statusText);
      toast(`${__("Đã tải lên {0} file", [j.paths.length])}`); fxSelect = j.paths[0]; reload(dir);
    } catch (err) { toast(err.message); }
  }
  if (canCreate) {
    $('#fmkdir').onclick = async () => {
      const name = prompt(`${__("Tên thư mục mới trong {0}/", [dir])}`, '');
      if (!name?.trim()) return;
      try { const r = await api('/api/fs/mkdir', { method: 'POST', json: { dir, name: name.trim() } }); reload(r.path); } catch (err) { toast(err.message); }
    };
    $('#fup2').onclick = () => $('#fupin').click();
    $('#fupin').onchange = (e) => upload(e.target.files);
    const win = $('#win'), dz = $('#dropz');
    let depth = 0;
    win.ondragenter = (e) => { if (![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); depth++; dz.hidden = false; };
    win.ondragover = (e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); };
    win.ondragleave = () => { if (--depth <= 0) { depth = 0; dz.hidden = true; } };
    win.ondrop = (e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); depth = 0; dz.hidden = true; upload(e.dataTransfer.files); };
  }
  // Menu chuột phải
  const closeCtx = () => document.querySelectorAll('.ctxmenu').forEach((x) => x.remove());
  $('#wmain').oncontextmenu = (ev) => {
    const it = ev.target.closest('.fitem');
    if (!it) return;
    ev.preventDefault();
    const p = it.dataset.path, e = entry(p);
    select(p);
    closeCtx();
    const m = document.createElement('div');
    m.className = 'cpop ctxmenu'; m.setAttribute('role', 'menu'); m.setAttribute('aria-label', e.name);
    const items = [['open', e.dir ? __("Mở thư mục") : __("Mở")], ...(e.editable ? [['edit', __("Sửa")]] : []), ...(!e.dir ? [['tab', __("Mở tab mới")], ['dl', __("Tải về")]] : []), ['copy', __("Chép đường dẫn")],
      ...(e.writable ? [['ren', __("Đổi tên (F2)")], ['trash', __("Bỏ vào thùng rác (Del)")]] : [])];
    m.innerHTML = items.map(([k, t]) => `<button type="button" data-c="${k}" class="${k === 'trash' ? 'errtext' : ''}">${t}</button>`).join('');
    m.style.left = `${Math.min(ev.clientX, innerWidth - 200)}px`; m.style.top = `${Math.min(ev.clientY, innerHeight - items.length * 34 - 12)}px`;
    document.body.append(m);
    focusMenu(m, it);
    m.onclick = (x) => {
      const c = x.target.closest('[data-c]')?.dataset.c; closeCtx(); it.focus();
      if (c === 'open' || c === 'edit') openItem(p);
      if (c === 'tab') window.open(rawUrl(p), '_blank', 'noopener');
      if (c === 'dl') location.href = rawUrl(p, true);
      if (c === 'copy') navigator.clipboard.writeText(p).then(() => toast(__("Đã chép đường dẫn")), () => toast(p));
      if (c === 'ren') renameItem(p);
      if (c === 'trash') trashItem(p);
    };
  };
  const ctxAway = (e) => { if (!e.target.closest('.ctxmenu')) closeCtx(); };
  document.addEventListener('click', ctxAway);
  window.addEventListener('blur', closeCtx);
  cleanup.push(() => { closeCtx(); document.removeEventListener('click', ctxAway); window.removeEventListener('blur', closeCtx); });

  async function preview(p, e) {
    const pane = $('#wpane');
    pane.hidden = false;
    const ext = extOf(e.name);
    const isImg = ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext);
    const isText = ['md', 'markdown', 'txt', 'yaml', 'yml', 'json', 'csv', 'bib', 'log', 'jsonl'].includes(ext);
    const isHtml = ['html', 'htm'].includes(ext);
    pane.innerHTML = `<div class="prevhead">${ficon(e)}<div style="min-width:0"><b class="ellipsis" style="display:block">${esc(e.name)}</b><span class="small muted">${fbytes(e.size)} · ${esc(fmtTime(e.mtime))}</span></div><button class="ghost small" id="pclose" aria-label="${esc(__("Đóng"))}">×</button></div>
      <div class="prevbody" id="pbody">${isImg ? `<img src="${rawUrl(p)}" alt="${esc(e.name)}">` : ext === 'pdf' ? `<iframe src="${rawUrl(p)}" title="${esc(e.name)}"></iframe>` : isHtml ? `<iframe class="htmlprev" sandbox="allow-scripts allow-popups allow-modals" src="${viewUrl(p)}" title="${esc(e.name)}"></iframe>` : isText ? __("<div class=\"muted small\">Đang tải…</div>") : __("<div class=\"muted small\">Không xem trước được loại file này.</div>")}</div>
      <div class="row prevact">
        ${e.editable ? `<button class="primary small" id="pedit">${icon('pen')} ${__("Sửa")}</button>` : ''}
        ${/^(md|markdown)$/.test(ext) ? `<button class="small" id="preader">${__("Đọc")}</button>` : ''}
        ${isHtml ? `<button class="small" id="phtmlfull">${__("Mở rộng")}</button>` : ''}
        ${isHtml ? __("<button class=\"small\" id=\"psrc\">Xem mã</button>") : ''}
        <a class="small" href="${isHtml ? viewUrl(p) : rawUrl(p)}" target="_blank" rel="noopener">${__("Mở tab mới")}</a>
        <a class="small" href="${rawUrl(p, true)}">${__("Tải về")}</a>
        ${/\.(md|html?|pdf)$/i.test(e.name) && !p.startsWith('shares/') ? __("<button class=\"small\" id=\"pshare\">Chia sẻ</button>") : ''}
        <button class="ghost small" id="pcopy" title="${esc(__("Chép đường dẫn"))}">${__("Chép đường dẫn")}</button>
        ${e.writable ? __("<button class=\"ghost small\" id=\"pren\">Đổi tên</button><button class=\"ghost small errtext\" id=\"ptrash\">Bỏ vào thùng rác</button>") : ''}
      </div>`;
    $('#pclose').onclick = () => { pane.hidden = true; };
    $('#pcopy').onclick = () => navigator.clipboard.writeText(p).then(() => toast(__("Đã chép đường dẫn")), () => toast(p));
    if ($('#pedit')) $('#pedit').onclick = () => openItem(p);
    if ($('#phtmlfull')) $('#phtmlfull').onclick = () => openHtmlViewer(e.name, { url: viewUrl(p), rawPath: p });
    if ($('#pren')) $('#pren').onclick = () => renameItem(p);
    if ($('#ptrash')) $('#ptrash').onclick = () => trashItem(p);
    if ($('#pshare')) $('#pshare').onclick = async () => {
      try { const r = await api('/api/shares/import', { method: 'POST', json: { path: p } }); toast(`${__("Đã chép vào shares/{0}. Tạo link ở trang Chia sẻ.", [r.path])}`); location.hash = '#/shares'; }
      catch (err) { toast(err.message); }
    };
    if (isHtml && $('#psrc')) {
      let src = false;
      $('#psrc').onclick = async () => {
        src = !src;
        $('#psrc').textContent = src ? __("Xem trang") : __("Xem mã");
        if (!src) { $('#pbody').innerHTML = `<iframe class="htmlprev" sandbox="allow-scripts allow-popups allow-modals" src="${viewUrl(p)}" title="${esc(e.name)}"></iframe>`; return; }
        try { const r = await fetch(rawUrl(p)); const code = (await r.text()).slice(0, 200000); $('#pbody').innerHTML = `<pre class="codeprev"><code>${highlightCode(code, 'html')}</code></pre>`; }
        catch (err) { $('#pbody').textContent = err.message; }
      };
    }
    if (isText) {
      try {
        const r = await fetch(rawUrl(p)); const t = (await r.text()).slice(0, 60000);
        const cleanMd = t.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '');
        if ($('#preader')) $('#preader').onclick = () => openMdReader(cleanMd, p);
        if (!pane.hidden) $('#pbody').innerHTML = /^(md|markdown)$/.test(ext) ? `<div class="doc">${mdDoc(cleanMd)}</div>` : `<pre class="codeprev"><code>${highlightCode(t, ext)}</code></pre>`;
        if (/^notes\/[^/]+\.md$/i.test(p) && validWikiTarget(p.slice(6, -3))) {
          fetch(`/api/wiki/backlinks?target=${encodeURIComponent(p.replace(/^notes\//, '').replace(/\.md$/i, ''))}`, { headers: { 'x-hub': '1' } }).then((x) => x.json()).then((b) => { if (!pane.hidden && b.links.length) $('#pbody').insertAdjacentHTML('beforeend', `<div class="small" style="margin-top:12px"><b>${__("Liên kết từ")}</b><br>${b.links.map((h) => `<a class="line" href="${esc(backlinkHref(h.path))}">${esc(h.path)}:${h.line}</a>`).join('<br>')}</div>`); }).catch(() => {});
        }
      } catch (err) { $('#pbody').textContent = err.message; }
    }
  }

  if ($('#fnew')) $('#fnew').onclick = () => {
    const name = prompt(`${__("Tên file mới trong {0}/ (ví dụ y-tuong.md)", [dir])}`, '');
    if (!name) return;
    const p = `${dir}/${name.trim().replace(/^\/+/, '')}`;
    api('/api/file', { method: 'PUT', json: { path: p, text: '', create: true } })
      .then((r) => { location.hash = fileHash(r.path); })
      .catch((e) => toast(e.message));
  };

  // Cửa sổ soạn thảo
  let dirty = false;
  const leave = (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } };
  window.addEventListener('beforeunload', leave);
  cleanup.push(() => window.removeEventListener('beforeunload', leave));
  const guard = (e) => { if (dirty && !confirm(__("File chưa lưu. Bỏ thay đổi?"))) { e.stopImmediatePropagation(); history.replaceState(null, '', fileHash(cur?.path || dir)); } else dirty = false; };
  window.addEventListener('hashchange', guard, true);
  cleanup.push(() => window.removeEventListener('hashchange', guard, true));
  let cur = null;

  async function editor(p) {
    const w = $('#editwin'), opener = document.activeElement;
    try { cur = await api(`/api/file?path=${encodeURIComponent(p)}`); } catch (e) { toast(e.message); return; }
    const isMd = /\.(md|markdown)$/i.test(cur.path), isHtml = /\.html?$/i.test(cur.path);
    const hint = /^papers\/[^/]+\/notes\.md$/.test(cur.path) ? __("Ghi chú của bạn; agent chỉ thêm mục mới.")
      : /^papers\/[^/]+\/meta\.ya?ml$/.test(cur.path) ? __("YAML được kiểm tra trước khi lưu.")
      : /^blog\//.test(cur.path) ? __("Chỉ lên web khi có public: true và bạn bấm Xuất bản.")
      : /^shares\/[^/]+$/.test(cur.path) ? __("Mỗi lần lưu là một phiên bản (xem ở Lịch sử hoặc trang Chia sẻ).")
      : __("Bản cũ giữ trong .trash/edits/");
    let mode = 'edit';
    try { mode = (isMd || isHtml) && innerWidth > 900 ? localStorage.getItem('emode') || 'edit' : 'edit'; } catch {}
    if (!w.isConnected) return;
    w.setAttribute('aria-label', __("Soạn thảo {0}", [cur.path]));
    w.innerHTML = `<div class="win ewin">
      <div class="titlebar"><span class="lights">${__("<i id=\"eclose\" title=\"Đóng\"></i><i></i><i></i>")}</span><span class="wtitle mono">${esc(cur.path)}</span><span class="small muted" id="fstate" role="status">${__("Đã lưu")}</span></div>
      <div class="wtool">
        ${isMd || isHtml ? `<div class="seg" id="emode"><button data-m="edit">${__("Sửa")}</button><button data-m="split">${__("Chia đôi")}</button><button data-m="view">${__("Xem")}</button></div>` : ''}
        <button id="fhist" class="small">${__("Lịch sử")}</button>
        <span class="grow small muted ellipsis">${esc(hint)} ${__("· Ctrl+S để lưu")}</span>
        <button id="fsave" class="primary small" disabled>${__("Lưu")}</button><button id="eclose2" class="small">${__("Đóng")}</button>
      </div>
      <div class="ebody" id="ebody">
        <textarea id="ftext" aria-label="${esc(__("Nội dung"))}" spellcheck="false" aria-describedby="editorKeys"></textarea>
        <article class="doc" id="fview" hidden></article>
        <aside class="ehist" id="ehist" hidden></aside>
      </div>
      <div class="wstatus"><span id="ecount"></span> · <span data-dialog-toast role="status" class="editor-toast"></span><span id="editorKeys">${__("Tab để thụt dòng. Shift+Tab để về thanh công cụ.")}</span></div>
    </div>`;
    const ta = $('#ftext'), fv = $('#fview');
    if (!ta) return; // đã chuyển trang trong lúc tải file
    const draftKey = `hub.draft.${cur.path}`;
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch {}
    const restoreDraft = draft && typeof draft.text === 'string' && draft.text !== cur.text && confirm(__("Khôi phục nháp chưa lưu?"));
    ta.value = restoreDraft ? draft.text : cur.text;
    if (!restoreDraft && draft) { try { localStorage.removeItem(draftKey); } catch {} }
    w.showModal();
    ta.focus();
    const count = () => {
      const t = ta.value, before = t.slice(0, ta.selectionStart).split('\n');
      $('#ecount').textContent = `${__("Dòng {0}, cột {1} · {2} dòng · {3} từ · {4} ký tự", [before.length, before.at(-1).length + 1, t.split('\n').length, (t.match(/\S+/g) || []).length, t.length])}`;
    };
    let rt;
    const render = () => {
      if (mode === 'edit') return;
      if (isMd) fv.innerHTML = mdDoc(ta.value.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, ''));
      // HTML: xem trong iframe sandbox, không chạy script, không chung origin với Hub.
      else fv.innerHTML = `<iframe sandbox="" title="${esc(__("Xem trước"))}" srcdoc="${esc(ta.value)}"></iframe>`;
    };
    const setMode = (m) => {
      mode = m;
      try { localStorage.setItem('emode', m); } catch {}
      $('#ebody').dataset.mode = m;
      ta.hidden = m === 'view'; fv.hidden = m === 'edit';
      w.querySelectorAll('#emode [data-m]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.m === m));
      render();
    };
    if ($('#emode')) $('#emode').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) setMode(b.dataset.m); };
    setMode(isMd || isHtml ? mode : 'edit');
    if (ta.hidden) $('#eclose2').focus();
    count();
    const mark = (v) => { dirty = v; $('#fsave').disabled = !v; $('#fstate').textContent = v ? __("Chưa lưu") : __("Đã lưu"); };
    ta.oninput = () => { mark(true); count(); try { localStorage.setItem(draftKey, JSON.stringify({ text: ta.value, mtime: cur.mtime })); } catch {} clearTimeout(rt); rt = setTimeout(render, 250); };
    ta.onkeyup = ta.onclick = count;
    // Cuộn khung xem trước theo khung soạn khi chia đôi.
    ta.onscroll = () => { if (mode === 'split' && isMd) fv.scrollTop = (ta.scrollTop / Math.max(1, ta.scrollHeight - ta.clientHeight)) * (fv.scrollHeight - fv.clientHeight); };
    const save = async () => {
      if (!dirty) return;
      try {
        const r = await api('/api/file', { method: 'PUT', json: { path: cur.path, text: ta.value, mtime: cur.mtime } });
        cur.mtime = r.mtime; cur.text = ta.value; mark(false); try { localStorage.removeItem(draftKey); } catch {} toast(__("Đã lưu"));
        if (!$('#ehist').hidden) history_();
      } catch (e) { toast(e.message); $('#fstate').textContent = e.message; }
    };
    // Lịch sử: so sánh nội dung đang soạn với bản cũ, chép lại bản cũ vào khung soạn (chưa lưu ngay).
    async function history_() {
      const h = $('#ehist');
      h.hidden = false; $('#ebody').classList.add('withhist');
      h.innerHTML = __("<div class=\"muted small\">Đang tải…</div>");
      let list = [];
      try { list = await api(`/api/file/history?path=${encodeURIComponent(cur.path)}`); } catch (e) { h.textContent = e.message; return; }
      h.innerHTML = `<div class="row"><b class="grow">${__("Lịch sử")}</b><button class="ghost small" id="hclose" aria-label="${esc(__("Đóng"))}">×</button></div>
        ${list.length ? `<div class="hlist">${list.map((x) => `<button type="button" class="hitem" data-id="${esc(x.id)}"><b>${esc(fmtTime(x.at))}</b><span class="small muted ellipsis">${esc(x.by || '')}${x.note ? ' · ' + esc(x.note) : ''} · ${fbytes(x.size)}</span></button>`).join('')}</div>` : __("<p class=\"small muted\">Chưa có bản cũ nào. Mỗi lần lưu, bản trước đó được giữ lại ở đây.</p>")}
        <div id="hdiff"></div>`;
      $('#hclose').onclick = () => { h.hidden = true; $('#ebody').classList.remove('withhist'); };
      h.querySelectorAll('.hitem').forEach((b) => (b.onclick = async () => {
        h.querySelectorAll('.hitem').forEach((x) => x.classList.toggle('on', x === b));
        try {
          const r = await fetch(`/api/file/history/content?path=${encodeURIComponent(cur.path)}&id=${encodeURIComponent(b.dataset.id)}`);
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
          const old = await r.text();
          $('#hdiff').innerHTML = `<p class="small muted" style="margin:8px 0 4px">${__("Từ bản này → nội dung đang soạn")}</p>${diffHtml(old, ta.value)}<div class="row" style="margin-top:8px"><button class="small" id="huse">${__("Dùng bản này")}</button></div>`;
          $('#huse').onclick = () => { if (dirty && !confirm(__("Nội dung chưa lưu sẽ bị thay. Tiếp tục?"))) return; ta.value = old; mark(true); count(); render(); toast(__("Đã chép bản cũ vào khung soạn. Bấm Lưu để giữ.")); };
        } catch (e) { $('#hdiff').textContent = e.message; }
      }));
    }
    $('#fhist').onclick = () => ($('#ehist').hidden ? history_() : $('#hclose').click());
    const close = () => {
      if (dirty && !confirm(__("File chưa lưu. Bỏ thay đổi?"))) return;
      dirty = false; w.close(); w.innerHTML = ''; history.replaceState(null, '', fileHash(cur.path)); select(cur.path);
      (opener.isConnected && opener !== document.body && opener !== view ? opener : view.querySelector('.fitem.sel') || $('#wmain')).focus();
    };
    w.oncancel = (e) => { e.preventDefault(); close(); };
    $('#fsave').onclick = save;
    $('#eclose').onclick = close; $('#eclose2').onclick = close;
    w.onkeydown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
    };
    ta.onkeydown = (e) => {
      if (e.key === 'Tab' && e.shiftKey) {
        e.preventDefault();
        $('#eclose2')?.focus();
        return;
      }
      if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end'); mark(true); }
    };
  }

  if (fxSelect && !selected) {
    const p = fxSelect; fxSelect = null;
    if (entry(p)) { select(p); view.querySelector('.fitem.sel')?.scrollIntoView({ block: 'nearest' }); $('#wmain').focus(); }
  }
  if (selected) {
    const e = entry(selected);
    if (e?.editable) editor(selected); else if (e) select(selected);
    view.querySelector('.fitem.sel')?.scrollIntoView({ block: 'nearest' });
  }
}

// ---------------- Memory chung cho mọi agent ----------------
async function renderMemory() {
  const live = alive();
  view.innerHTML = __("<div class=\"empty\">Đang tải…</div>");
  let m;
  try { m = await api('/api/memory'); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  if (!live()) return;
  const T = Object.fromEntries(Object.entries(m.types).map(([key, label]) => [key, __(label)]));
  const form = (x = {}, id = 'mf') => `<form class="card mform" id="${id}">
      <div class="row"><input name="name" class="grow" aria-label="${esc(__("Tên ngắn, ví dụ: Hướng nghiên cứu chính"))}" placeholder="${esc(__("Tên ngắn, ví dụ: Hướng nghiên cứu chính"))}" value="${esc(x.name || '')}" required>
        <select name="type" aria-label="${esc(__("Loại"))}">${Object.entries(T).map(([k, t]) => `<option value="${k}" ${x.type === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <input name="description" aria-label="${esc(__("Một dòng mô tả, để agent biết khi nào cần đọc"))}" placeholder="${esc(__("Một dòng mô tả, để agent biết khi nào cần đọc"))}" value="${esc(x.description || '')}">
      <textarea name="body" aria-label="${esc(__("Nội dung. Với quyết định hay cách làm việc: ghi kèm Vì sao và Áp dụng thế nào."))}" rows="4" placeholder="${esc(__("Nội dung. Với quyết định hay cách làm việc: ghi kèm Vì sao và Áp dụng thế nào."))}" required>${esc(x.body || '')}</textarea>
      <div class="row"><span class="grow err" role="alert"></span><button type="button" class="ghost" data-cancel>${__("Hủy")}</button><button class="primary">${x.slug ? __("Lưu") : __("Thêm")}</button></div>
    </form>`;
  const card = (x) => `<article class="idea mem ${x.proposed || x.outside ? 'prop' : ''}" data-slug="${esc(x.slug)}">
      <div class="row"><span class="pill">${esc(T[x.type])}</span><b class="grow">${esc(x.name)}</b><span class="small muted">${esc(x.updated)}</span></div>
      ${x.description ? `<p class="small muted">${esc(x.description)}</p>` : ''}
      <div class="small doc">${mdDoc(x.body)}</div>
      ${x.source ? `<p class="small faint">${__("Nguồn:")} ${esc(x.source)}</p>` : ''}
      ${x.outside ? __("<p class=\"small errtext\">File này được đặt thẳng vào memory/ hoặc bị sửa ngoài Hub. Chưa vào kho cho đến khi bạn duyệt.</p>") : ''}
      ${x.proposed && x.exists ? __("<p class=\"small errtext\">Trùng tên với một ghi nhớ đã có: duyệt sẽ thay bản cũ (bản cũ vào .trash/memory/).</p>") : ''}
      <div class="row small">${x.proposed || x.outside
        ? `<button class="primary small" data-act="approve">${__("Duyệt")}</button><button class="small" data-act="edit">${__("Sửa rồi duyệt")}</button><button class="ghost small" data-act="reject">${__("Bỏ")}</button>`
        : `<button class="ghost small" data-act="edit">${__("Sửa")}</button><button class="ghost small" data-act="remove">${__("Bỏ")}</button><button class="ghost small" data-act="hist">${__("Lịch sử")}</button>`}</div>
    </article>`;
  view.innerHTML = `
    <section class="rhead"><div class="grow"><h1>${__("Bộ nhớ")}</h1>
      <p class="muted small">${__("Những điều mọi agent (Claude, Codex, Antigravity) cần biết về bạn và công việc. Agent chỉ được đề xuất; chỉ bản bạn duyệt mới được đưa vào đầu mỗi cuộc chat. Bỏ thì chuyển vào <code>.trash/memory/</code>.")}</p></div>
      <button class="primary" id="mnew">${icon('plus')} ${__("Thêm ghi nhớ")}</button></section>
    <div id="mnewbox"></div>
    ${m.proposed.length ? `<h2 class="rh">${__("Chờ duyệt")} <span class="faint">${m.proposed.length}</span></h2><div class="ideas" id="mprop">${m.proposed.map(card).join('')}</div>` : ''}
    <div class="rbar" style="margin-top:16px"><input id="mq" type="search" aria-label="${esc(__("Tìm trong memory"))}" placeholder="${esc(__("Tìm trong memory"))}"></div>
    <div id="mlist"></div><span id="memResults" class="sr-only" role="status"></span>
    <details class="card fold" id="mhist" style="margin-top:16px"><summary><b class="grow">${__("Lịch sử thay đổi")}</b><span class="small muted" id="mhsum"></span></summary>
      <div class="row small" id="mhfilter" hidden style="margin-top:8px"><span class="grow" id="mhfname"></span><button type="button" class="ghost small" id="mhall">${__("Xem tất cả")}</button></div>
      <div id="mhlist" style="margin-top:8px"></div></details>`;
  const list = () => {
    const q = $('#mq').value.trim().toLowerCase();
    const items = m.items.filter((x) => !q || `${x.name} ${x.description} ${x.body}`.toLowerCase().includes(q));
    if (document.activeElement === $('#mq')) announceResults($('#memResults'), items.length, __);
    $('#mlist').innerHTML = Object.entries(T).map(([k, t]) => { const g = items.filter((x) => x.type === k); return g.length ? `<h2 class="rh">${t} <span class="faint">${g.length}</span></h2><div class="ideas">${g.map(card).join('')}</div>` : ''; }).join('')
      || `<div class="empty">${m.items.length ? __("Không có ghi nhớ khớp.") : __("Chưa có ghi nhớ nào. Thêm tay, hoặc bấm “📝 Tóm tắt & lưu” trong một cuộc chat để agent đề xuất.")}</div>`;
  };
  $('#mq').oninput = list;
  list();
  // Lịch sử: thêm/sửa/duyệt/bỏ, ai làm, nguồn (link về cuộc chat nếu có), xem diff, hoàn tác.
  const MH_ACT = { add: __("Thêm"), edit: __("Sửa"), approve: __("Duyệt"), remove: __("Bỏ"), undo: __("Hoàn tác") };
  let hist = null, hSlug = '', hShown = 20;
  const srcLink = (src) => { const c = /\bchats?[\s/:]+([a-z0-9]+-[a-z0-9]+)/i.exec(src || ''); return c ? `<a href="#/chat/${esc(c[1])}">${esc(src)}</a>` : esc(src || ''); };
  const nameOf = (slug) => m.items.find((x) => x.slug === slug)?.name || slug;
  const paintHist = () => {
    const L = hist.filter((e) => !hSlug || e.slug === hSlug);
    $('#mhsum').textContent = hist.length ? __("{0} thay đổi", [hist.length]) : '';
    $('#mhfilter').hidden = !hSlug;
    $('#mhfname').textContent = hSlug ? __("Chỉ “{0}”", [nameOf(hSlug)]) : '';
    $('#mhlist').innerHTML = L.length ? `<div class="list">${L.slice(0, hShown).map((e) => `<div class="mhrow" data-hid="${esc(e.id)}">
        <div class="row"><span class="small muted">${esc(fmtTime(e.ts))}</span><span class="pill ${e.action === 'remove' ? 'bad' : e.action === 'undo' ? 'warn' : ''}">${MH_ACT[e.action] || esc(e.action)}</span>
          <b class="grow ellipsis">${esc(nameOf(e.slug))}</b><span class="small muted">${esc(e.by === 'Bạn' ? __(e.by) : e.by || '')}</span>
          <button type="button" class="ghost small" data-mhdiff>${__("Thay đổi")}</button>
          ${e.undone ? `<span class="small muted">${__("đã hoàn tác")}</span>` : e.action !== 'undo' ? `<button type="button" class="small" data-mhundo>${icon('undo')} ${__("Hoàn tác")}</button>` : ''}</div>
        ${e.source ? `<div class="small faint">${__("Nguồn:")} ${srcLink(e.source)}</div>` : ''}
        <div class="mhdiff" hidden></div></div>`).join('')}</div>${L.length > hShown ? `<button type="button" class="small ghost actmore" id="mhmore">${__("Xem thêm {0} dòng", [Math.min(20, L.length - hShown)])}</button>` : ''}`
      : `<p class="small muted">${__("Chưa có thay đổi nào được ghi lại.")}</p>`;
  };
  const loadHist = async () => { try { hist = await api('/api/memory/history'); if (!live()) return; paintHist(); } catch (e) { $('#mhlist').textContent = e.message; } };
  // Tối đa 200 dòng: tải sẵn để mở ra là có ngay, mở ra thì tải lại để không thấy bản cũ.
  $('#mhist').addEventListener('toggle', () => { if ($('#mhist').open) loadHist(); });
  loadHist();
  $('#mhall').onclick = () => { hSlug = ''; paintHist(); };
  $('#mhlist').onclick = async (e) => {
    if (e.target.closest('#mhmore')) { hShown += 20; return paintHist(); }
    const row = e.target.closest('[data-hid]'); if (!row) return;
    const h = hist.find((x) => x.id === row.dataset.hid);
    if (e.target.closest('[data-mhdiff]')) { const box = $('.mhdiff', row); box.hidden = !box.hidden; if (!box.hidden) box.innerHTML = diffHtml(h.before || '', h.after || ''); return; }
    if (e.target.closest('[data-mhundo]')) {
      if (!confirm(__("Hoàn tác thay đổi này của “{0}”? Bản hiện tại chuyển vào .trash/memory/.", [nameOf(h.slug)]))) return;
      try { await api(`/api/memory/history/${encodeURIComponent(h.id)}/undo`, { method: 'POST' }); toast(__("Đã hoàn tác")); await renderMemory(); $('#mhist').open = true; }
      catch (err) { toast(err.message); }
    }
  };
  const bindForm = (box, x, onSave) => {
    box.innerHTML = form(x);
    const f = $('form', box);
    f.querySelector('[data-cancel]').onclick = async () => {
      box.replaceChildren();
      if (!x.slug) { $('#mnew').focus(); return; }
      await renderMemory();
      view.querySelector(`[data-slug="${CSS.escape(x.slug)}"] [data-act="edit"]`)?.focus();
    };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(f));
      try { await onSave(body); toast(__("Đã lưu")); renderMemory(); } catch (err) { f.querySelector('.err').textContent = err.message; }
    };
    f.querySelector('[name=name]').focus();
  };
  $('#mnew').onclick = () => bindForm($('#mnewbox'), {}, (b) => api('/api/memory', { method: 'POST', json: b }));
  view.onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const el = b.closest('[data-slug]'), slug = el.dataset.slug;
    const x = [...m.items, ...m.proposed].find((y) => y.slug === slug && el.classList.contains('prop') === !!(y.proposed || y.outside));
    const act = b.dataset.act, pending = !!(x.proposed || x.outside);
    if (act === 'hist') { hSlug = slug; const d = $('#mhist'); if (hist) paintHist(); await loadHist(); d.open = true; d.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }); return; }
    try {
      if (act === 'approve') { await api(`/api/memory/proposed/${slug}/approve`, { method: 'POST', json: {} }); toast(__("Đã duyệt")); }
      else if (act === 'reject') { if (!confirm(__("Bỏ đề xuất này?"))) return; await api(`/api/memory/proposed/${slug}/reject`, { method: 'POST' }); }
      else if (act === 'remove') { if (!confirm(`${__("Bỏ ghi nhớ “{0}”? File chuyển vào .trash/memory/.", [x.name])}`)) return; await api(`/api/memory/${slug}/remove`, { method: 'POST' }); }
      else if (act === 'edit') {
        const box = document.createElement('div'); el.replaceWith(box);
        return bindForm(box, x, (body) => pending ? api(`/api/memory/proposed/${slug}/approve`, { method: 'POST', json: body }) : api(`/api/memory/${slug}`, { method: 'PUT', json: body }));
      }
      renderMemory();
    } catch (err) { toast(err.message); }
  };
  cleanup.push(() => { view.onclick = null; });
}

// ---------------- Router ----------------
// Chế độ DEV: huy hiệu cạnh tên app, để luôn nhớ agent đang có quyền sửa mã trong apps/.
function devBadge() {
  const b = document.querySelector('.brand');
  if (!b) return;
  b.querySelector('.devbadge')?.remove();
  $('#navToggle').classList.toggle('dev-mode', status.hubMode?.value === 'dev');
  if (status.hubMode?.value === 'dev') b.insertAdjacentHTML('beforeend', __("<span class=\"devbadge\" title=\"Chế độ DEV: agent được sửa mã trong apps/ và chạy test, không được commit hay push\">DEV</span>"));
}
let runAlerts;
async function refreshStatus() {
  try {
    status = await api('/api/status');
    runAlerts ||= runNotifications({ __, user: auth.user?.name || 'local', announce: message => { $('#runStatus').textContent = message; } });
    runAlerts.update(status.notices || []);
    $('#agentStatus').textContent = `${__("Máy tính phòng thí nghiệm")} · ${status.running ? `${status.running} ${__("việc đang chạy")}` : __("rảnh")}`;
    const ta = document.querySelector('.top nav [data-nav="tasks"]');
    if (ta) { ta.querySelector('.nbadge')?.remove(); if (status.review) ta.insertAdjacentHTML('beforeend', `<span class="nbadge" title="${esc(__("Việc chờ bạn xem"))}">${status.review}</span>`); }
    devBadge();
  } catch { $('#agentStatus').textContent = __("Mất kết nối PC lab"); }
}

// ---------------- Tiện ích (plugin) ----------------
const PSTATUS = { ok: [__("Đang bật"), 'ok'], disabled: [__("Đã tắt"), ''], unapproved: [__("Chưa duyệt"), 'warn'], changed: [__("Bị sửa sau khi duyệt"), 'warn'], invalid: [__("Lỗi"), 'bad'] };
let pluginCache = null;
async function loadPluginNav() {
  try { pluginCache = await api('/api/plugins'); } catch { return; }
  pluginCache.installed = pluginCache.installed.map(p => localizePlugin(p, LANG, __));
  const nav = document.querySelector('.top nav');
  nav.querySelectorAll('[data-plugin]').forEach((a) => a.remove());
  const anchor = nav.querySelector('[data-nav="plugins"]');
  for (const p of pluginCache.installed.filter((x) => x.status === 'ok' && x.nav)) {
    anchor.insertAdjacentHTML('beforebegin', `<a href="#/plugins/${encodeURIComponent(p.id)}" data-nav="plugin-${esc(p.id)}" data-plugin="${esc(p.id)}">${icon(p.icon && ICON[p.icon] ? p.icon : 'chip')}${esc(p.name)}</a>`);
  }
  const n = pluginCache.proposed.length;
  anchor.querySelector('.nbadge')?.remove();
  if (n) anchor.insertAdjacentHTML('beforeend', `<span class="nbadge">${n}</span>`);
}
function codeView(files, current) {
  return `<div class="codev"><div class="seg" style="flex-wrap:wrap">${files.map((f, i) => `<button type="button" data-cf="${i}" aria-pressed="${i === 0}">${esc(f.path)}${f.deleted ? __(' (đã bỏ)') : current && !Object.hasOwn(current, f.path) ? __(" (mới)") : current && current[f.path] !== f.text ? __(" (đổi)") : ''}</button>`).join('')}</div><div class="cfbody" id="cfbody"></div></div>`;
}
function mountCode(box, files, current) {
  const show = (i) => {
    const f = files[i];
    box.querySelectorAll('[data-cf]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.cf == i));
    box.querySelector('#cfbody').innerHTML = f.text == null ? `<p class="muted small">${__("File nhị phân, {0}.", [fbytes(f.size)])}</p>` : current && current[f.path] != null && current[f.path] !== f.text ? diffHtml(current[f.path], f.text) : `<pre class="code">${esc(f.text)}</pre>`;
  };
  box.querySelectorAll('[data-cf]').forEach((b) => (b.onclick = () => show(+b.dataset.cf)));
  if (files.length) show(0);
}
async function renderPlugins() {
  const live = alive();
  view.innerHTML = __("<div class=\"empty\">Đang tải…</div>");
  if (!Object.keys(status.agents || {}).length) await refreshStatus();
  if (!live()) return;
  let d;
  try { d = await api('/api/plugins'); } catch (e) { view.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
  const agents = availableAgents();
  const isOwner = auth.mode === 'none' || auth.user?.role === 'owner';
  const review = pluginReviewUI(__, esc);
  const perm = (key) => {
    const areas = { drafts: 'blog/_drafts', papers: 'papers', notes: 'notes', inbox: 'inbox', views: 'views' };
    const label = key.startsWith('write:') ? __("Đọc và ghi {0}", [(areas[key.slice(6)] || key.slice(6)) + '/']) : trServer(d.perms[key]) || key;
    return `<span class="pill ${key === 'net' || key.startsWith('write:') ? 'warn' : ''}" title="${esc(key)}">${esc(label)}</span>`;
  };
  d.installed = d.installed.map(p => localizePlugin(p, LANG, __));
  d.proposed = d.proposed.map(p => localizePlugin(p, LANG, __));
  view.innerHTML = `
    <h1 class="sr-only">${__("Tiện ích")}</h1>
    <div class="plugin-filters"><input type="search" id="pluginSearch" aria-label="${__("Tìm tiện ích")}" placeholder="${__("Tìm tiện ích")}"><select id="pluginFilter" aria-label="${__("Lọc tiện ích")}"><option value="">${__("Tất cả")}</option><option value="prop">${__("Đang chờ duyệt")}</option><option value="inst">${__("Đã cài")}</option><option value="mkt">${__("Chợ plugin")}</option></select></div>
    <span id="pluginResults" class="sr-only" role="status"></span><p id="pluginEmpty" class="muted small" hidden>${__("Không có tiện ích phù hợp")}</p>
    ${d.proposed.length ? `<section class="plugin-section"><h3 class="sech">${__("Chờ duyệt ({0})", [d.proposed.length])}</h3>${d.proposed.map((p) => `
      <div class="card pcard" data-prop="${esc(p.id)}">
        <div class="row"><b class="grow">${esc(p.name)} <span class="muted small mono">${esc(p.id)}${p.version ? ` v${esc(p.version)}` : ''}</span></b>${p.installed ? __("<span class=\"pill\">Bản cập nhật</span>") : __("<span class=\"pill\">Mới</span>")}</div>
        <p class="small">${esc(p.description)}</p>
        ${review.origin(p.source, p.builtin)}
        <div class="row small">${__("Quyền:")} ${p.permissions.length ? p.permissions.map(perm).join(' ') : __("<span class=\"muted\">không xin quyền nào</span>")}</div>
        ${review.scope(p)}${review.delta(p, d.installed.find(x => x.id === p.id), perm)}
        ${p.problems.length ? `<p class="errtext small">${__("Lỗi:")} ${esc(p.problems.map(trServer).join('; '))}</p>` : ''}
        ${p.ignored.length ? `<p class="muted small">${__("File ẩn, plugin không đọc được: {0}", [esc(p.ignored.join(', '))])}</p>` : ''}
        <div class="row" style="margin-top:8px"><button class="small" aria-expanded="false" data-code="${esc(p.id)}" data-proposed="1">${__("Xem mã ({0} file)", [p.files.length])}</button><span class="grow"></span>${isOwner ? `<button class="small errtext" data-reject="${esc(p.id)}">${__("Bỏ")}</button><button class="primary small" data-approve="${esc(p.id)}" disabled>${__("Duyệt & bật")}</button>` : ''}</div>
        <div class="pcode" hidden></div>
      </div>`).join('')}</section>` : ''}
    <section class="plugin-section"><h3 class="sech">${__("Đã cài")}</h3>
    ${d.installed.length ? d.installed.map((p) => `
      <div class="card pcard" data-inst="${esc(p.id)}">
        <div class="row"><span class="pico">${icon(p.icon && ICON[p.icon] ? p.icon : 'chip')}</span><b class="grow">${esc(p.name)} <span class="muted small mono">${esc(p.id)}${p.version ? ` v${esc(p.version)}` : ''}${p.builtin ? __(" · có sẵn") : ''}</span></b><span class="pill ${PSTATUS[p.status]?.[1] || ''}">${PSTATUS[p.status]?.[0] || p.status}</span></div>
        <p class="small">${esc(p.description)}</p>
        ${review.origin(p.source, p.builtin)}
        ${review.scope(p)}
        <div class="row small">${p.permissions.map(perm).join(' ') || __("<span class=\"muted\">không xin quyền</span>")}${p.approvedAt ? `<span class="muted">${__("· duyệt")} ${esc(ago(p.approvedAt))}</span>` : ''}</div>
        ${p.problems.length ? `<p class="errtext small">${esc(p.problems.map(trServer).join('; '))}</p>` : ''}
        <div class="row" style="margin-top:8px">
          ${p.status === 'ok' && p.ui ? `<a class="small" href="#/plugins/${encodeURIComponent(p.id)}">${__("Mở")}</a>` : ''}
          <button class="small" aria-expanded="false" data-code="${esc(p.id)}">${__("Xem mã")}</button>
          ${!p.builtin ? `<button class="small" data-improve="${esc(p.id)}" data-name="${esc(p.name)}">${__("Sửa bằng agent")}</button>` : ''}
          <span class="grow"></span>
          ${isOwner && ['changed', 'unapproved'].includes(p.status) ? `<button class="small primary" data-reapprove="${esc(p.id)}" disabled>${__("Duyệt lại")}</button>` : ''}
          ${isOwner && !p.builtin ? `<span data-update-for="${esc(p.id)}"></span><button class="small" data-uninstall="${esc(p.id)}">${__("Gỡ tiện ích")}</button>` : ''}
          ${isOwner && ['ok', 'disabled'].includes(p.status) ? `<button class="small" data-toggle="${esc(p.id)}" data-on="${p.status === 'disabled' ? 1 : ''}">${p.status === 'disabled' ? __("Bật") : __("Tắt")}</button>` : ''}
        </div>
        <div class="pcode" hidden></div>
      </div>`).join('') : __("<div class=\"empty\">Chưa có plugin nào.</div>")}
    </section>
    ${isOwner && d.removed.length ? d.removed.map(p => `<div class="row card small"><span class="grow">${esc(p.name)}</span><button data-restore="${esc(p.id)}">${__("Khôi phục")}</button></div>`).join('') : ''}
    <section class="plugin-section"><h3 class="sech row"><span class="grow">${__("Chợ plugin")}</span><button class="small" id="mktRefresh">${__("Làm mới")}</button></h3>
    <div class="card mkt-warn small">${__("Nguồn cho biết tác giả. Bạn vẫn cần xem mã và quyền.")} ${__("Tải xuống sẽ đưa mã vào <b>Chờ duyệt</b>. Chợ không tự bật hoặc tự cập nhật tiện ích.")} <a href="https://github.com/maihathm/wishbench/blob/main/registry/README.md" target="_blank" rel="noopener noreferrer">${__("Đưa plugin của bạn lên chợ")}</a></div>
    <div id="mkt"><div class="empty small">${__("Đang tải chợ…")}</div></div>
    </section>
    <details class="card plugin-author" id="pluginAuthor">
      <summary>${__("Thêm tính năng bằng agent")}</summary>
      <p class="small muted" style="margin:4px 0 8px">${__("Mô tả điều bạn muốn. Agent viết một plugin vào <code>plugins/_proposed/</code>, tự kiểm tra trong sandbox; bạn đọc mã và quyền rồi mới duyệt. Plugin dùng được trên giao diện và qua lệnh <code>mynas plugin run</code> cho agent.")}</p>
      <textarea id="pwant" aria-label="${esc(__("Ví dụ: Trang theo dõi deadline hội nghị, đọc từ notes/deadlines.yaml, đếm ngược và cảnh báo khi còn dưới 14 ngày"))}" rows="3" style="width:100%" placeholder="${esc(__("Ví dụ: Trang theo dõi deadline hội nghị, đọc từ notes/deadlines.yaml, đếm ngược và cảnh báo khi còn dưới 14 ngày"))}"></textarea>
      <div class="row skrow small" style="margin-top:8px"><label for="pskill">${__("Cách code:")}</label><select id="pskill"></select><button class="small" id="pskview">${__("Xem")}</button><button class="small" id="pskcustom" title="${esc(__("Chép skill này ra skills/plugin/ để bạn tự sửa"))}">${__("Tuỳ biến")}</button><span class="grow muted" id="pskdesc"></span></div>
      <div id="pskbody" class="skbody" hidden></div>
      <div class="row agentpick" style="margin-top:8px"><select id="pagent" aria-label="${esc(__("Chọn agent"))}">${agents.map(([k, a]) => `<option value="${k}">${esc(a.label)}</option>`).join('')}</select><select id="pmodel" class="modelsel" aria-label="${MODEL_T.model}"></select><select id="peffort" class="modelsel" aria-label="${MODEL_T.effort}" hidden></select><input type="hidden" id="pedit" value=""><span class="grow small muted" id="peditl"></span><button class="primary" id="pbuild">${__("Giao cho agent")}</button></div>
    </details>
`;
  // Mã băm của bản đang hiện; duyệt đúng bản này, file bị sửa sau đó thì Hub từ chối.
  const seen = new Map();
  const applyFilter = () => {
    const query = $('#pluginSearch').value.trim().toLocaleLowerCase();
    const kind = $('#pluginFilter').value;
    for (const card of view.querySelectorAll('.pcard')) card.hidden = !!((kind && !card.hasAttribute('data-' + kind)) || !card.textContent.toLocaleLowerCase().includes(query));
    if (query || kind || document.activeElement.matches('#pluginSearch,#pluginFilter')) announceResults($('#pluginResults'), view.querySelectorAll('.pcard:not([hidden])').length, __);
    $('#pluginEmpty').hidden = !(kind || query) || !!view.querySelector('.pcard:not([hidden])');
    for (const section of view.querySelectorAll('.plugin-section')) section.hidden = !section.querySelector('.pcard:not([hidden])') && !!(kind || query);
  };
  $('#pluginSearch').oninput = $('#pluginFilter').onchange = applyFilter;
  const act = async (fn, msg, showId) => {
    try {
      await fn(); if (msg) toast(msg);
      await loadPluginNav();
      if (!live()) return;
      await renderPlugins();
      if (showId) { const card = view.querySelector(`[data-prop="${CSS.escape(showId)}"]`); card?.scrollIntoView(); card?.querySelector('[data-code]')?.click(); }
    } catch (e) { toast(e.message); }
  };
  const loadMarket = async (fresh) => {
    const box = $('#mkt'); if (!box) return;
    let m;
    try { m = await api(`/api/market${fresh ? '?fresh=1' : ''}`); } catch (e) { box.innerHTML = `<div class="empty small">${esc(e.message)}</div>`; return; }
    if (!box.isConnected) return;
    m.plugins = m.plugins.map(p => localizePlugin(p, LANG, __));
    const errs = m.errors.map((x) => `<p class="small errtext">${__("Không tải được chợ {0}: {1}", [esc(x.market), esc(trServer(x.error))])}</p>`).join('');
    if (!m.markets.length) { box.innerHTML = `<div class="empty small">${__("Chợ đang tắt (HUB_PLUGIN_MARKETS=off).")}</div>`; return; }
    box.innerHTML = errs + (m.plugins.length ? m.plugins.map((p) => `
      <div class="card pcard mcard" data-mkt="${esc(p.id)}">
        <div class="row"><b class="grow">${esc(p.name)} <span class="muted small mono">${esc(p.id)}${p.version ? ` v${esc(p.version)}` : ''}</span></b>${p.author ? `<span class="small muted">${__("bởi {0}", [esc(p.author)])}</span>` : ''}</div>
        <p class="small">${esc(p.description)}</p>
        ${review.origin(p)}
        <div class="row small">${p.permissions.map(perm).join(' ')}</div>
        <div class="row" style="margin-top:8px"><span class="grow"></span>${p.state === 'proposed' ? `<span class="pill">${__("Đang chờ duyệt")}</span>` : p.state === 'installed' ? `<span class="pill ok">${__("Đã cài đặt")}</span>` : isOwner ? `<button class="small" data-mktinstall="${esc(p.id)}" data-market="${esc(p.market)}" data-commit="${esc(p.commit)}">${p.state === 'update' ? __("Xem bản cập nhật") : __("Xem để duyệt")}</button>` : ''}</div>
      </div>`).join('') : `<div class="empty small">${__("Chợ chưa có plugin nào.")}</div>`);
    for (const slot of view.querySelectorAll('[data-update-for]')) {
      slot.replaceChildren();
      const update = m.plugins.find(p => p.id === slot.dataset.updateFor && p.state === 'update');
      const button = update && box.querySelector(`[data-mktinstall="${CSS.escape(update.id)}"]`);
      if (button) slot.appendChild(button.cloneNode(true));
    }
  };
  loadMarket(false).then(() => { if (live()) applyFilter(); });
  $('#mktRefresh').onclick = () => { $('#mkt').innerHTML = `<div class="empty small">${__("Đang tải chợ…")}</div>`; loadMarket(true).then(() => { if (live()) applyFilter(); }); };
  const pPick = bindModelPicker($('#pmodel'), $('#peffort'));
  const initPAgent = preferredAgent(agents);
  if (initPAgent) { $('#pagent').value = initPAgent; pPick.load(initPAgent, preferredModelFor(initPAgent)); }
  $('#pagent').onchange = () => pPick.load($('#pagent').value);
  $('#pbuild').onclick = async () => {
    const text = $('#pwant').value.trim();
    if (!text) { toast(__("Mô tả tính năng trước")); return; }
    const pick = { agent: $('#pagent').value, ...pPick.value() };
    saveAgentPick(pick);
    try { const r = await api('/api/plugins/build', { method: 'POST', json: { ...pick, text, id: $('#pedit').value, skill: $('#pskill').value } }); location.hash = `#/chat/${r.chat}`; } catch (e) { toast(e.message); }
  };
  // Skill viết plugin: chọn (nhớ lựa chọn), xem nội dung, chép ra để tự sửa.
  const skSel = $('#pskill');
  let skList = [];
  const skDesc = () => { const k = skList.find((x) => x.id === skSel.value); $('#pskdesc').textContent = k ? trServer(k.description) : ''; $('#pskbody').hidden = true; };
  api('/api/plugin-skills').then((r) => {
    skList = r.skills;
    let saved = ''; try { saved = localStorage.getItem('hub.pluginSkill') || ''; } catch {}
    skSel.innerHTML = skList.map((k) => `<option value="${esc(k.id)}">${esc(trServer(k.name))}${k.builtin ? '' : ` · ${esc(__("của bạn"))}`}</option>`).join('') + `<option value="">${esc(__("Không dùng skill"))}</option>`;
    skSel.value = skList.some((k) => k.id === saved) || saved === '-' ? (saved === '-' ? '' : saved) : (skList[0]?.id || '');
    skDesc();
  }).catch(() => { skSel.innerHTML = `<option value="">${esc(__("Không dùng skill"))}</option>`; });
  skSel.onchange = () => { try { localStorage.setItem('hub.pluginSkill', skSel.value || '-'); } catch {} skDesc(); };
  $('#pskview').onclick = async () => {
    const box = $('#pskbody');
    if (!box.hidden || !skSel.value) { box.hidden = true; return; }
    try {
      const k = await api(`/api/plugin-skills/${encodeURIComponent(skSel.value)}`);
      box.innerHTML = `<div class="small muted">${k.path ? __("File: <a href=\"{0}\">{1}</a> (sửa trên trang Tệp)", [fileHash(k.path), esc(k.path)]) : __("Skill có sẵn. Bấm Tuỳ biến để có bản riêng sửa được.")}</div><div class="mbody skmd">${md(k.body)}</div>`;
      box.hidden = false;
    } catch (e) { toast(e.message); }
  };
  $('#pskcustom').onclick = async () => {
    if (!skSel.value) { toast(__("Chọn một skill để tuỳ biến")); return; }
    try {
      const r = await api(`/api/plugin-skills/${encodeURIComponent(skSel.value)}/customize`, { method: 'POST' });
      try { localStorage.setItem('hub.pluginSkill', r.id); } catch {}
      toast(__("Đã tạo {0}. Sửa xong quay lại đây để chọn.", [r.path]));
      location.hash = fileHash(r.path);
    } catch (e) { toast(e.message); }
  };
  view.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.code) {
      const box = b.closest('.pcard').querySelector('.pcode');
      if (!box.hidden) { box.hidden = true; b.setAttribute('aria-expanded', 'false'); return; }
      try {
        const f = await api(`/api/plugins/${b.dataset.code}/files${b.dataset.proposed ? '?proposed=1' : ''}`);
        const record = (b.dataset.proposed ? d.proposed : d.installed).find(p => p.id === b.dataset.code);
        if (record.sha && record.sha !== f.sha) { toast(__("Plugin vừa bị sửa, hãy xem lại")); await renderPlugins(); return; }
        seen.set((b.dataset.proposed ? 'prop:' : 'inst:') + b.dataset.code, f.sha);
        const approve = b.closest('.pcard').querySelector('[data-approve], [data-reapprove]');
        if (approve && !record.problems.length) approve.disabled = false;
        for (const name of Object.keys(f.current || {})) if (!f.files.some(x => x.path === name)) f.files.push({ path: name, deleted: true, text: '' });
        box.hidden = false; box.innerHTML = review.facts(f.facts, f.sha) + (f.current ? __("<p class=\"small muted\">Đang hiện thay đổi so với bản đang cài.</p>") : '') + codeView(f.files, f.current);
        mountCode(box, f.files, f.current);
        b.setAttribute('aria-expanded', 'true');
      } catch (err) { toast(err.message); }
    }
    if (b.dataset.mktinstall) {
      b.disabled = true;
      await act(() => api('/api/market/install', { method: 'POST', json: { id: b.dataset.mktinstall, market: b.dataset.market, commit: b.dataset.commit } }), __("Đã tải về Chờ duyệt. Đọc mã trước khi duyệt."), b.dataset.mktinstall);
      b.disabled = false;
      return;
    }
    if (b.dataset.approve) {
      act(() => api(`/api/plugins/${b.dataset.approve}/approve`, { method: 'POST', json: { proposed: true, sha: seen.get(`prop:${b.dataset.approve}`) } }), __("Đã duyệt và bật"));
    }
    if (b.dataset.reapprove) { act(() => api(`/api/plugins/${b.dataset.reapprove}/approve`, { method: 'POST', json: { sha: seen.get(`inst:${b.dataset.reapprove}`) } }), __("Đã duyệt lại")); }
    if (b.dataset.reject) { if (confirm(__("Bỏ đề xuất này? Thư mục được chuyển vào .trash/plugins/."))) act(() => api(`/api/plugins/${b.dataset.reject}/reject`, { method: 'POST' }), __("Đã bỏ")); }
    if (b.dataset.toggle) act(() => api(`/api/plugins/${b.dataset.toggle}/enable`, { method: 'POST', json: { on: !!b.dataset.on } }));
    if (b.dataset.uninstall && confirm(__("Chuyển tiện ích vào thùng rác? Dữ liệu riêng được giữ lại."))) act(() => api('/api/plugins/' + b.dataset.uninstall + '/uninstall', { method: 'POST' }));
    if (b.dataset.restore) act(() => api('/api/plugins/' + b.dataset.restore + '/restore', { method: 'POST' }));
    if (b.dataset.improve) { $('#pluginAuthor').open = true; $('#pedit').value = b.dataset.improve; $('#peditl').textContent = `${__("Sửa plugin:")} ${b.dataset.name}`; $('#pwant').focus(); $('#pwant').scrollIntoView({block:'center'}); }
  };
}
async function renderPluginPage(id) {
  const live = alive();
  if (!pluginCache || !pluginCache.installed.some((x) => x.id === id && x.status === 'ok')) await loadPluginNav();
  if (!live()) return;
  const p = pluginCache?.installed.find((x) => x.id === id);
  if (!p || p.status !== 'ok' || !p.ui) { view.innerHTML = `<div class="empty">${__("Plugin \"{0}\" chưa bật. <a href=\"#/plugins\">Xem Tiện ích</a>", [esc(id)])}</div>`; return; }
  const params = new URLSearchParams({ lang: LANG, timeout: __("Hub không phản hồi"), error: __("Lỗi") });
  view.innerHTML = `<div class="row" style="margin-bottom:10px">${__("<b class=\"grow\">{0}</b><a href=\"#/plugins\" class=\"small muted\">Quản lý tiện ích</a>", [esc(p.name)])}</div>
    <iframe class="pframe" id="pframe" sandbox="allow-scripts allow-forms allow-popups allow-downloads" src="/plugins/${encodeURIComponent(id)}/ui/?${esc(params.toString())}" title="${esc(p.name)}"></iframe>`;
  const fr = $('#pframe');
  const theme = () => {
    const cs = getComputedStyle(document.documentElement);
    const vars = Object.fromEntries(['--bg', '--surface', '--surface-2', '--text', '--muted', '--faint', '--border', '--border-strong', '--accent', '--accent-bg', '--accent-text', '--font', '--mono'].map((k) => [k, cs.getPropertyValue(k).trim()]));
    fr.contentWindow?.postMessage({ theme: vars, dark: isDark(), lang: LANG }, '*');
  };
  const observer = new MutationObserver(theme);
  observer.observe(document.documentElement, { attributes: true });
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  scheme.addEventListener('change', theme);
  cleanup.push(() => { observer.disconnect(); scheme.removeEventListener('change', theme); });
  const onMsg = async (e) => {
    if (e.source !== fr.contentWindow) return;
    const d = e.data || {};
    if (!d.mynas) return;
    const reply = (ok, data, error) => fr.contentWindow?.postMessage({ mynasReply: 1, id: d.id, ok, data, error }, '*');
    if (d.op === 'hello') theme();
    if (d.op === 'height') fr.style.height = `${Math.max(300, Math.min(Number(d.h) || 0, 6000))}px`;
    if (d.op === 'toast') toast(String(d.text).slice(0, 200));
    if (d.op === 'go' && /^#\/[\w\-/%.?=&]*$/.test(d.hash)) location.hash = d.hash;
    if (d.op === 'api') {
      // Chỉ cho gọi route của chính plugin này.
      const sub = pluginApiPath(id, d.path || '/');
      if (!sub) return reply(false, null, __("Đường dẫn không hợp lệ"));
      try { reply(true, await api(sub, { method: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'].includes(d.method) ? d.method : 'GET', json: d.json, pluginText: true })); }
      catch (err) { reply(false, null, err.message); }
    }
    if (d.op === 'cmd') {
      try { reply(true, await api(`/api/plugins/${encodeURIComponent(id)}/cmd`, { method: 'POST', json: { name: String(d.name), args: Array.isArray(d.args) ? d.args : [] } })); }
      catch (err) { reply(false, null, err.message); }
    }
    if (d.op === 'agents') {
      await refreshStatus();
      const avail = availableAgents();
      const pref = preferredAgent(avail);
      const saved = lastAgentPick();
      const ordered = [...avail].sort(([a], [b]) => (b === pref) - (a === pref));
      const list = ordered.map(([k, a]) => ({
        id: k, label: a.label || k,
        ...(k === pref ? { preferred: true, model: saved.agent === k ? saved.model || null : null, effort: saved.agent === k ? saved.effort || null : null } : {}),
      }));
      reply(true, list);
    }
    if (d.op === 'models') {
      const a = String(d.agent || '');
      if (!Object.keys(status.agents || {}).length) await refreshStatus();
      if (!Object.hasOwn(status.agents || {}, a)) return reply(false, null, __("Không có agent này"));
      try { reply(true, await agentModels(a)); }
      catch (err) { reply(false, null, err.message); }
    }
    if (d.op === 'ask') {
      const text = String(d.text || '').trim().slice(0, 16000);
      if (!text) return reply(false, null, __("Tin nhắn trống"));
      await refreshStatus();
      const avail = availableAgents();
      if (!avail.length) return reply(false, null, __("Agent chưa sẵn sàng"));
      const title = String(d.title || p.name || id).replace(/\s+/g, ' ').trim().slice(0, 120);
      const context = typeof d.context === 'string' && d.context.length <= 80 ? d.context : '';
      const reqAgent = typeof d.agent === 'string' && avail.some(([k]) => k === d.agent) ? d.agent : '';
      const reqModel = typeof d.model === 'string' && MODEL_OK.test(d.model) ? d.model : null;
      const reqEffort = typeof d.effort === 'string' && d.effort.length <= 20 ? d.effort : null;
      let pick = null;
      // Chạy ngay không hỏi: chỉ khi người dùng đã duyệt quyền `agent`. Còn lại luôn hiện đúng nội dung sẽ gửi.
      if (d.direct === true && reqAgent && p.permissions.includes('agent')) {
        pick = { agent: reqAgent, model: reqModel, effort: reqEffort };
        saveAgentPick(pick);
      } else {
        pick = await agentPickDialog({ title: MODEL_T.pickTitle, subtitle: `${p.name}: ${title}`, prompt: text, okLabel: MODEL_T.runAgent, agent: reqAgent, model: reqModel, effort: reqEffort });
        if (!pick) return reply(false, null, MODEL_T.cancelled);
      }
      try {
        const chat = await api('/api/chats', { method: 'POST', json: { agent: pick.agent, model: pick.model, effort: pick.effort, title, context } });
        await api(`/api/chats/${encodeURIComponent(chat.id)}/messages`, { method: 'POST', json: { text } });
        reply(true, { id: chat.id, agent: pick.agent, model: pick.model, effort: pick.effort });
        location.hash = `#/chat/${chat.id}`;
      } catch (err) { reply(false, null, err.message); }
    }
  };
  window.addEventListener('message', onMsg);
  cleanup.push(() => { window.removeEventListener('message', onMsg); $('#agentPickDlg #dlgNo')?.click(); });
}

// ---------------- Bảng lệnh (Ctrl+K) ----------------
const pages = () => [['#/', __("Tổng quan")], ['#/changelog', __("Nhật ký thay đổi")], ['#/library', __("Thư viện")], ['#/research', __("Nghiên cứu")], ['#/chat', __("Chat mới")], ['#/tasks', __("Việc agent: xem thay đổi, hoàn tác")], ['#/gpu', __("GPU: máy rảnh, VRAM, job đang chạy")],['#/files', __("Tệp")], ['#/files/notes', __("Ghi chú")], ['#/memory', __("Bộ nhớ")], ['#/shares', __("Chia sẻ")], ...(status.publish ? [['#/publish', __("Xuất bản web")]] : []), ['#/activity', __("Nhật ký")], ['#/plugins', __("Tiện ích: quản lý, thêm tính năng bằng agent")], ['#/connections', __("Kết nối: Claude Code, Codex, Antigravity, khóa API")], ['#/settings', __("Cài đặt: tài khoản, người dùng, đổi mật khẩu")]];
async function openPalette() {
  if ($('#pal')) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'pal';
  dialog.id = 'pal';
  dialog.setAttribute('aria-label', __("Tìm nhanh"));
  dialog.innerHTML = `<input id="palq" autofocus role="combobox" aria-expanded="true" aria-controls="pall" aria-autocomplete="list" aria-label="${esc(__("Tìm nhanh"))}" placeholder="${esc(__("Tìm paper, file, ghi chú, cuộc chat, trang… (không cần dấu)"))}" autocomplete="off"><span class="sr-only" role="status" id="palResults"></span><div class="pallist" id="pall" role="listbox" aria-label="${esc(__("Tìm nhanh"))}"></div><div class="small muted palfoot">${__("↑↓ chọn · Enter mở · Esc đóng")}<button class="small ghost" type="button" data-close>${__("Đóng")}</button></div>`;
  mountDialog(dialog);
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  const q = $('#palq'), list = $('#pall');
  let items = [], sel = 0, papers = [], chats = [], t;
  const close = () => dialog.close();
  dialog.addEventListener('close', () => clearTimeout(t), { once: true });
  const go = (it) => {
    if (it.help) dialog.addEventListener('close', showShortcuts, { once: true });
    close(); if (it.href) location.hash = it.href;
  };
  const draw = () => {
    sel = Math.min(sel, Math.max(0, items.length - 1));
    list.innerHTML = items.length ? items.map((it, i) => `<button type="button" role="option" tabindex="-1" id="pal-opt-${i}" aria-selected="${i === sel}" class="palit ${it.mark ? 'palhit' : ''} ${i === sel ? 'on' : ''}" data-i="${i}"><span class="palk">${esc(it.kind)}</span><span class="grow ellipsis">${esc(it.title)}</span>${it.sub ? `<span class="small muted ellipsis palsub">${it.mark || esc(it.sub)}</span>` : ''}</button>`).join('') : __("<div class=\"muted small\" style=\"padding:12px\">Không thấy gì.</div>");
    if (items.length) q.setAttribute('aria-activedescendant', 'pal-opt-' + sel);
    else q.removeAttribute('aria-activedescendant');
    list.querySelector('.palit.on')?.scrollIntoView({ block: 'nearest' });
  };
  const local = (s) => {
    const chord = pages().find(([href]) => shortcutFor[href] === fold(s));
    if (chord) return [{ kind: __("Trang"), title: chord[1], href: chord[0], sub: shortcutFor[chord[0]] }];
    const f = fold(s).split(/\s+/).filter(Boolean);
    const has = (x) => f.every((w) => fold(x).includes(w));
    const plugs = (pluginCache?.installed || []).filter((p) => p.status === 'ok' && p.ui).map((p) => ({ kind: __("Tiện ích"), title: p.name, href: `#/plugins/${p.id}` }));
    return [
      ...[...pages().map(([href, title]) => ({ kind: __("Trang"), title, href, sub: shortcutFor[href] })), { kind: __("Trợ giúp"), title: __("Phím tắt"), sub: '?', help: true }, ...plugs].filter((x) => !f.length || has(x.title + ' ' + (x.sub || ''))),
      ...papers.filter((p) => f.length && has(`${p.title} ${p.slug} ${(p.tags || []).join(' ')}`)).slice(0, 8).map((p) => ({ kind: __("Bài báo"), title: p.title, sub: `${p.year || ''} · ${STATUS[p.status] || p.status}`, href: `#/p/${p.slug}` })),
      ...chats.filter((c) => f.length && has(c.title)).slice(0, 6).map((c) => ({ kind: __("Chat"), title: c.title, sub: ago(c.updated), href: `#/chat/${c.id}` })),
    ];
  };
  const run = async () => {
    if (!dialog.open) return;
    const s = q.value.trim();
    items = local(s); draw();
    clearTimeout(t);
    if (s.length < 2) { announceResults($('#palResults', dialog), items.length, __); return; }
    t = setTimeout(async () => {
      try {
        const r = await api(`/api/search?q=${encodeURIComponent(s)}`);
        if (!dialog.open || q.value.trim() !== s) return;
        items = [...local(s), ...r.hits.map((h) => {
          const cm = /^chats\/([^/]+)\.(?:jsonl|json)$/.exec(h.path);
          const raw = h.kind === 'text' ? h.text : h.path;
          let mark = '', end = 0;
          for (const [a, b] of h.matches || []) {
            mark += esc(raw.slice(end, a)) + '<mark>' + esc(raw.slice(a, b)) + '</mark>';
            end = b;
          }
          if (mark) mark += esc(raw.slice(end)) + ' · ' + esc(h.path) + ':' + h.line;
          return { kind: cm ? __("Chat") : h.kind === 'name' ? __("Tệp") : __("Nội dung"), title: h.title || h.path.split('/').pop(), sub: raw, mark, href: cm ? `#/chat/${cm[1]}` : `#/files/${h.path.split('/').map(encodeURIComponent).join('/')}` };
        })];
        draw();
        announceResults($('#palResults', dialog), items.length, __);
      } catch (error) {
        if (dialog.open && q.value.trim() === s) $('#palResults', dialog).textContent = error.message;
      }
    }, 220);
  };
  q.oninput = () => { sel = 0; run(); };
  q.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { sel = Math.max(0, Math.min(items.length - 1, sel + 1)); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    if (e.key === 'Enter' && items[sel]) { e.preventDefault(); go(items[sel]); }
  };
  list.onclick = (e) => { const b = e.target.closest('[data-i]'); if (b) go(items[+b.dataset.i]); };
  q.focus();
  run();
  try { [papers, chats] = await Promise.all([api('/api/papers'), api('/api/chats')]); run(); } catch {}
}
const shortcutFor = Object.fromEntries(Object.entries(goKeys).map(([key, hash]) => [hash, 'g ' + key]));
let showShortcuts;
function selectNav(nav) {
  const toggle = $('#navToggle');
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const on = a.dataset.nav === nav;
    a.classList.toggle('on', on);
    if (on) {
      a.setAttribute('aria-current', 'page');
      toggle.textContent = [...a.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim();
      toggle.setAttribute('aria-label', __("Chuyển trang") + " · " + toggle.textContent);
    } else a.removeAttribute('aria-current');
  });
  toggle.setAttribute('aria-expanded', 'false');
}

// Mỗi lần đổi trang tăng số này; việc vẽ chậm (chờ API) kiểm tra còn đúng trang không trước khi ghi đè nội dung.
let routeSeq = 0;
const alive = () => { const s = routeSeq; return () => s === routeSeq; };
async function route() {
  routeSeq++;
  document.querySelectorAll('dialog[open]').forEach((dialog) => dialog.close());
  cleanup.forEach((f) => f()); cleanup = [];
  const parts = (location.hash.replace(/^#\/?/, '').split('?')[0] || '').split('/');
  const nav = parts[0] === 'plugins' && parts[1] ? `plugin-${decodeURIComponent(parts[1])}` : ['chat', 'tasks', 'gpu', 'library', 'research', 'files', 'memory', 'plugins', 'connections', 'settings'].includes(parts[0]) ? parts[0] : ['shares', 'publish', 'activity'].includes(parts[0]) ? 'shares' : parts[0] === 'p' ? 'library' : 'home';
  selectNav(nav.startsWith('plugin-') && !$('[data-nav="' + CSS.escape(nav) + '"]') ? 'plugins' : nav);
  view.setAttribute('aria-label', $('#navToggle').textContent);
  if (routeSeq > 1) view.focus({ preventScroll: true });
  navIcons();
  window.scrollTo(0, 0);
  if (parts[0] === 'p' && parts[1]) return renderPaper(decodeURIComponent(parts[1]));
  if (parts[0] === 'chat') return renderChat(parts[1] || null);
  if (parts[0] === 'background') return renderBackground({ view, api, __, esc, fmtTime, trServer, live: alive(), every, cleanup, openPalette, status: () => status });
  if (parts[0] === 'changelog') return renderChangelog({ view, live: alive(), api, md, ui, __, prefs: appearance.value(), save: saveAppearance });
  if (parts[0] === 'activity') return renderActivity();
  if (parts[0] === 'tasks') return parts[1] === 'routines' ? renderRoutines() : parts[1] ? renderTaskDetail(parts[1]) : renderTasks();
  if (parts[0] === 'gpu') return renderGpu();
  if (parts[0] === 'shares') return renderShares();
  if (parts[0] === 'publish') return renderPublish();
  if (parts[0] === 'library') return renderLibrary();
  if (parts[0] === 'memory') return renderMemory();
  if (parts[0] === 'files' && parts[1] === '__trash__') return renderTrash();
  if (parts[0] === 'files') return renderFiles(parts[1] ? decodeURIComponent(parts.slice(1).join('/')) : null);
  if (parts[0] === 'plugins') return parts[1] ? renderPluginPage(decodeURIComponent(parts[1])) : renderPlugins();
  if (parts[0] === 'research') return renderResearch(parts[1] ? decodeURIComponent(parts[1]) : null);
  if (parts[0] === 'connections') return renderConnections();
  if (parts[0] === 'settings') return renderSettings();
  return renderOverview();
}

// ---------------- Đăng nhập ----------------
// Màn hình đăng nhập / tạo tài khoản chủ (lần chạy đầu, cần mã thiết lập in trong log máy chủ).
const passwordRule = () => __("Dùng 8–1024 ký tự, trong đó có ít nhất 4 ký tự khác nhau. Tránh mật khẩu phổ biến và mật khẩu chỉ lặp lại một nhóm 1–4 ký tự.");
function authScreen(setup) {
  document.body.classList.add('authmode');
  // Ảnh nền cần phiên đăng nhập: giữ chế độ/màu, bỏ ảnh.
  window.hubApplyPrefs?.(cachedPrefs(), { noImage: true });
  view.setAttribute('aria-label', setup ? __("Tạo tài khoản chủ") : __("Đăng nhập"));
  view.innerHTML = `<div class="authwrap"><form class="authcard" id="authForm" novalidate>
    <div class="authbrand"><span class="authlogo" aria-hidden="true"></span><span class="grow">Wishbench</span>${langSelect('aLang')}</div>
    <h1>${setup ? __("Tạo tài khoản chủ") : __("Đăng nhập")}</h1>
    <p class="small muted authsub">${setup ? __("Lần chạy đầu tiên. Nhập mã thiết lập 8 ký tự in trong log của máy chủ, rồi đặt tên và mật khẩu cho tài khoản chủ.") : __("Không gian nghiên cứu Wishbench")}</p>
    ${setup ? __("<label class=\"afield\"><span>Mã thiết lập</span><input id=\"aCode\" autocomplete=\"one-time-code\" maxlength=\"8\" spellcheck=\"false\" autocapitalize=\"characters\" class=\"mono\"></label>") : ''}
    <label class="afield"><span>${__("Tên đăng nhập")}</span><input id="aName" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
    <label class="afield"><span>${__("Mật khẩu")}</span><input id="aPw" type="password" autocomplete="${setup ? 'new-password' : 'current-password'}" ${setup ? 'aria-describedby="aPwRule"' : ''}>${setup ? `<small class="muted" id="aPwRule">${esc(passwordRule())}</small>` : ''}</label>
    ${setup ? __("<label class=\"afield\"><span>Nhập lại mật khẩu</span><input id=\"aPw2\" type=\"password\" autocomplete=\"new-password\"></label>") : ''}
    <label class="afield" id="aCodeWrap" hidden><span>${__("Mã xác thực 6 số (hoặc mã dự phòng)")}</span><input id="aTotp" class="mono" autocapitalize="characters" autocomplete="one-time-code" spellcheck="false" maxlength="12"></label>
    <div class="err" id="aErr" role="alert"></div>
    <button class="primary authgo" id="aGo" type="submit">${setup ? __("Tạo tài khoản") : __("Đăng nhập")}</button>
    ${setup ? __("<p class=\"small faint authfoot\">Hoặc chạy trên máy chủ: <code>node apps/tools/hub-user.mjs add &lt;tên&gt; --owner</code></p>") : ''}
  </form></div>`;
  const err = $('#aErr');
  $('#aLang').onchange = (e) => setLang(e.target.value);
  $(setup ? '#aCode' : '#aName').focus();
  $('#authForm').onsubmit = async (e) => {
    e.preventDefault();
    err.textContent = '';
    const name = $('#aName').value.trim(), password = $('#aPw').value;
    if (!name || !password) { $(name ? '#aPw' : '#aName').focus(); err.textContent = __("Nhập tên đăng nhập và mật khẩu"); return; }
    if (setup && password !== $('#aPw2').value) { $('#aPw2').focus(); err.textContent = __("Hai mật khẩu không khớp"); return; }
    $('#aGo').disabled = true;
    try {
      await api(setup ? '/api/auth/setup' : '/api/auth/login', { method: 'POST', json: setup ? { code: $('#aCode').value.trim(), name, password } : { name, password, code: $('#aTotp').value.trim() } });
      location.reload();
    } catch (x) {
      $('#aGo').disabled = false;
      // Đúng mật khẩu, cần thêm mã hai bước: lần đầu chỉ hiện ô nhập, chưa coi là lỗi.
      const first = x.data?.totp && $('#aCodeWrap').hidden;
      if (x.data?.totp) $('#aCodeWrap').hidden = false;
      err.textContent = first ? '' : x.message;
      $(x.data?.totp ? '#aTotp' : '#aPw').select();
    }
  };
}

const ROLE_LABEL = { owner: __("Chủ"), member: __("Thành viên") };
function renderUserMenu() {
  const box = $('#userMenu');
  if (!box) return;
  const u = auth.user;
  box.hidden = !u || auth.mode !== 'password';
  if (box.hidden) return;
  box.innerHTML = `<button type="button" class="ubtn" id="uBtn" aria-haspopup="menu" aria-expanded="false" title="${esc(u.name)}"><span class="uav" aria-hidden="true">${esc(u.name.slice(0, 1).toUpperCase())}</span><span class="uinfo"><b class="uname">${esc(u.name)}</b><span class="urole">${ROLE_LABEL[u.role] || u.role}</span></span></button>
    <div class="upop" id="uPop" role="menu" hidden><button type="button" role="menuitem" data-u="pw">${icon('key')} ${__("Đổi mật khẩu")}</button><button type="button" role="menuitem" data-u="settings">${icon('gear')} ${__("Cài đặt")}</button><button type="button" role="menuitem" data-u="logout" class="errtext">${__("Đăng xuất")}</button></div>`;
  const pop = $('#uPop'), btn = $('#uBtn');
  const toggle = (on) => { pop.hidden = !on; btn.setAttribute('aria-expanded', String(on)); };
  btn.onclick = () => { toggle(pop.hidden); if (!pop.hidden) pop.firstElementChild.focus(); };
  box.onfocusout = (e) => { if (!box.contains(e.relatedTarget)) toggle(false); };
  box.onkeydown = (e) => {
    if (e.key === 'Escape' && !pop.hidden) { e.preventDefault(); toggle(false); btn.focus(); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const buttons = [...pop.querySelectorAll('button')], i = buttons.indexOf(document.activeElement);
    toggle(true);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1
      : e.key === 'ArrowDown' ? (i + 1) % buttons.length : (Math.max(i, 0) + buttons.length - 1) % buttons.length;
    buttons[next].focus();
  };
  document.addEventListener('click', (e) => { if (!box.contains(e.target)) toggle(false); });
  pop.onclick = async (e) => {
    const b = e.target.closest('[data-u]'); if (!b) return;
    toggle(false); btn.focus();
    if (b.dataset.u === 'pw') { const button = $('#sPw'); if (button) button.click(); else passwordDialog(); }
    if (b.dataset.u === 'settings') location.hash = '#/settings';
    if (b.dataset.u === 'logout') { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} window.hubSavePrefsCache?.(null); location.hash = '#/'; location.reload(); }
  };
}

// Hộp thoại nhỏ (đổi mật khẩu, đặt lại mật khẩu…): fields [{id, label, type}], onOk(values) trả Promise.
function formDialog(title, fields, onOk, okLabel = __("Lưu")) {
  const opener = document.activeElement;
  const wrap = document.createElement('dialog');
  wrap.className = 'shell-dialog';
  wrap.setAttribute('aria-label', title);
  wrap.innerHTML = `<form class="dlg"><h3>${esc(title)}</h3>
    ${fields.map((f) => `<label class="afield"><span>${esc(f.label)}</span><input id="dlg-${f.id}" type="${f.type || 'text'}" autocomplete="${f.ac || 'off'}" ${f.hint ? `aria-describedby="dlg-${f.id}-hint"` : ''}>${f.hint ? `<small class="muted" id="dlg-${f.id}-hint">${esc(f.hint)}</small>` : ''}</label>`).join('')}
    <div class="err" id="dlgErr" role="alert"></div><div class="row" style="justify-content:flex-end"><button type="button" class="ghost" id="dlgNo">${__("Hủy")}</button><button class="primary" id="dlgOk">${esc(okLabel)}</button></div></form>`;
  mountDialog(wrap);
  const close = () => wrap.close();
  $('#dlgNo', wrap).onclick = close;
  $(`#dlg-${fields[0].id}`, wrap).focus();
  $('.dlg', wrap).onsubmit = async (e) => {
    e.preventDefault();
    const submit = $('#dlgOk', wrap);
    if (submit.disabled) return;
    const v = Object.fromEntries(fields.map((f) => [f.id, $(`#dlg-${f.id}`, wrap).value]));
    submit.disabled = true;
    try {
      await onOk(v);
      if (!wrap.open) return;
      close();
      // The setup code field was inert while the password dialog was open.
      if (opener?.matches('[data-totp="on"]')) $('#totpCode')?.focus();
      if (opener?.matches('[data-totp="off"]')) $('[data-totp="on"]')?.focus();
    } catch (x) {
      if (wrap.open) { $('#dlgErr', wrap).textContent = x.message; submit.disabled = false; }
    }
  };
}
function passwordDialog(onChanged) {
  formDialog(__("Đổi mật khẩu"), [{ id: 'old', label: __("Mật khẩu hiện tại"), type: 'password', ac: 'current-password' }, { id: 'pw', label: __("Mật khẩu mới (ít nhất 8 ký tự)"), type: 'password', ac: 'new-password', hint: passwordRule() }, { id: 'pw2', label: __("Nhập lại mật khẩu mới"), type: 'password', ac: 'new-password' }], async (v) => {
    if (v.pw !== v.pw2) throw new Error(__("Hai mật khẩu mới không khớp"));
    await api('/api/auth/password', { method: 'POST', json: { old: v.old, password: v.pw } });
    toast(__("Đã đổi mật khẩu. Các phiên đăng nhập khác đã bị đăng xuất."));
    onChanged?.();
  });
}

// ---------------- Cài đặt → Giao diện (lưu theo người dùng ở máy chủ, bản sao trong localStorage để không nháy) ----------------
// Mọi chuỗi giao diện của tính năng này nằm ở đây.
const APPEAR_T = {
  title: __("Giao diện"), saved: __("Đã lưu"), saving: __("Đang lưu…"),
  theme: __("Chế độ"), themes: { system: __("Theo hệ thống"), light: __("Sáng"), dark: __("Tối") },
  accent: __("Màu nhấn"), accents: { blue: __("Xanh dương"), violet: __("Tím"), green: __("Xanh lá"), orange: __("Cam"), pink: __("Hồng"), teal: __("Xanh ngọc") }, custom: __("Màu riêng (mã #rrggbb)"), badHex: __("Mã màu phải dạng #rrggbb"),
  density: __("Mật độ"), densities: { comfortable: __("Thoáng"), compact: __("Gọn") },
  bg: __("Nền"), none: __("Không"), image: __("Ảnh của bạn"), presets: { aurora: __("Cực quang"), dusk: __("Hoàng hôn"), meadow: __("Đồng cỏ"), sand: __("Cát"), ocean: __("Đại dương"), graphite: __("Than chì") },
  upload: __("Tải ảnh lên"), uploadHint: __("PNG, JPG hoặc WebP, tối đa 5 MB. Ảnh chỉ bạn thấy, lưu ngoài Wishbench."), removeImg: __("Bỏ ảnh"), uploaded: __("Đã đặt ảnh nền"), removed: __("Đã bỏ ảnh nền"), tooBig: __("Ảnh tối đa 5 MB"),
  dim: __("Lớp phủ (giữ chữ dễ đọc)"), blur: __("Làm mờ nền"),
  note: __("Khi có nền, thẻ và khung nội dung dùng lớp kính mờ và chữ phụ đậm hơn để giữ tương phản WCAG AA."),
};
const ACCENT_SWATCH = { blue: '#3d6fd1', violet: '#6d4fd8', green: '#1f8a5b', orange: '#c45a12', pink: '#c2367b', teal: '#0f7f8a' };
const cachedPrefs = () => { try { return JSON.parse(localStorage.getItem('hub-prefs') || 'null'); } catch { return null; } };
let appearance, paintAppearance;
async function loadPrefs() {
  const defaults = { theme: 'system', accent: 'blue', density: 'comfortable', bg: { kind: 'none', preset: 'aurora', dim: 50, blur: 8, image: null } };
  let saved = cachedPrefs();
  if (saved) { delete saved.checklistDismissed; delete saved.seenVersion; }
  try { saved = await api('/api/prefs'); window.hubSavePrefsCache?.(saved); } catch {}
  appearance = preferenceWrites({ ...defaults, ...saved, bg: { ...defaults.bg, ...saved?.bg } }, (p, pending, confirmed) => {
    window.hubApplyPrefs?.(p);
    if (confirmed) window.hubSavePrefsCache?.(confirmed);
    paintAppearance?.(p, pending ? APPEAR_T.saving : APPEAR_T.saved);
  });
  window.hubApplyPrefs?.(appearance.value());
  if (saved?.lang && LANGS[saved.lang] && saved.lang !== LANG) {
    let ok = false;
    try { localStorage.setItem('hub.lang', saved.lang); ok = localStorage.getItem('hub.lang') === saved.lang; } catch {}
    if (ok) location.reload();
  }
}
async function saveAppearance(patch, request = () => api('/api/prefs', { method: 'PUT', json: patch })) {
  try { await appearance.write(patch, request); return true; }
  catch (e) {
    if (paintAppearance) paintAppearance(appearance.value(), e.message);
    else toast(e.message);
    return false;
  }
}
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
// Nút sáng/tối cạnh tên app: đổi qua lại giữa Sáng và Tối (Cài đặt → Giao diện vẫn có "Theo hệ thống").
function themeBtn() {
  const b = document.getElementById('themeBtn');
  if (!b) return;
  const dark = isDark(), t = dark ? __("Chuyển sang chế độ sáng") : __("Chuyển sang chế độ tối");
  b.innerHTML = icon(dark ? 'sun' : 'moon');
  b.title = t; b.setAttribute('aria-label', t); b.hidden = false;
}
async function toggleTheme() {
  const theme = isDark() ? 'light' : 'dark';
  const btn = $('#themeBtn');
  btn.disabled = true;
  try { await saveAppearance({ theme }); }
  finally { btn.disabled = false; }
}
// Cập nhật biểu tượng mỗi khi chế độ đổi (nút này, trang Cài đặt, máy chủ, hay hệ điều hành).
new MutationObserver(themeBtn).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', themeBtn);

function appearanceCard() {
  const T = APPEAR_T;
  return `<div class="card setsec appear" id="appear">
    <div class="row"><span class="pico">${icon('image')}</span><b class="grow">${T.title}</b><span class="small muted" id="apState" role="status"></span></div>
    <div class="apgrid">
      <div class="apfield"><span class="aplabel">${T.theme}</span><div class="seg" id="apTheme" role="group" aria-label="${T.theme}">${Object.entries(T.themes).map(([k, v]) => `<button type="button" data-theme-opt="${k}">${v}</button>`).join('')}</div></div>
      <div class="apfield"><span class="aplabel">${__("Ngôn ngữ")}</span>${langSelect('apLang')}</div>
      <div class="apfield"><span class="aplabel">${T.density}</span><div class="seg" id="apDensity" role="group" aria-label="${T.density}">${Object.entries(T.densities).map(([k, v]) => `<button type="button" data-density-opt="${k}">${v}</button>`).join('')}</div></div>
      <div class="apfield apwide"><span class="aplabel">${T.accent}</span>
        <div class="swatches" id="apAccent">${Object.entries(ACCENT_SWATCH).map(([k, c]) => `<button type="button" class="sw" data-accent-opt="${k}" style="--sw:${c}" title="${T.accents[k]}" aria-label="${T.accents[k]}"></button>`).join('')}
          <label class="swcustom" title="${T.custom}"><input type="color" id="apHex" aria-label="${T.custom}"><input id="apHexText" class="mono" maxlength="7" spellcheck="false" autocomplete="off" placeholder="#rrggbb" aria-label="${T.custom}"></label></div></div>
      <div class="apfield apwide"><span class="aplabel">${T.bg}</span>
        <div class="bgtiles" id="apBg">
          <button type="button" class="bgtile" data-bg-opt="none"><span>${T.none}</span></button>
          ${Object.entries(T.presets).map(([k, v]) => `<button type="button" class="bgtile" data-bg-opt="preset" data-bgp="${k}"><span>${v}</span></button>`).join('')}
          <button type="button" class="bgtile bgimg" data-bg-opt="image" id="apImgTile" hidden><span>${T.image}</span></button>
        </div>
        <div class="row apimg"><button type="button" class="small" id="apUpload">${T.upload}</button><input type="file" id="apImg" accept="image/png,image/jpeg,image/webp" hidden><button type="button" class="small ghost" id="apImgRm" hidden>${T.removeImg}</button><span class="small muted grow">${T.uploadHint}</span></div>
        <div class="apsliders" id="apSliders">
          <label class="slider"><span>${T.dim}</span><input type="range" id="apDim" min="20" max="90" step="1"><output id="apDimV"></output></label>
          <label class="slider"><span>${T.blur}</span><input type="range" id="apBlur" min="0" max="30" step="1"><output id="apBlurV"></output></label>
        </div>
        <p class="small faint" style="margin:6px 0 0">${T.note}</p>
      </div>
    </div>
  </div>`;
}
function mountAppearance() {
  $('#apLang').onchange = (e) => setLang(e.target.value);
  const box = $('#appear');
  if (!box) return;
  const T = APPEAR_T;
  let p = appearance.value();
  const draw = () => {
    box.querySelectorAll('[data-theme-opt]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeOpt === p.theme)));
    box.querySelectorAll('[data-density-opt]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.densityOpt === p.density)));
    box.querySelectorAll('[data-accent-opt]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.accentOpt === p.accent)));
    const hex = /^#/.test(p.accent) ? p.accent : ACCENT_SWATCH[p.accent] || '#3d6fd1';
    $('#apHex').value = hex; if (document.activeElement !== $('#apHexText')) $('#apHexText').value = /^#/.test(p.accent) ? p.accent : '';
    $('.swcustom', box).classList.toggle('on', /^#/.test(p.accent));
    box.querySelectorAll('[data-bg-opt]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.bgOpt === p.bg.kind && (p.bg.kind !== 'preset' || b.dataset.bgp === p.bg.preset))));
    $('#apImgTile').hidden = !p.bg.image;
    if (p.bg.image) $('#apImgTile').style.backgroundImage = `url("/api/prefs/background?v=${encodeURIComponent(p.bg.image.v)}")`;
    $('#apImgRm').hidden = !p.bg.image;
    $('#apSliders').hidden = p.bg.kind === 'none';
    $('#apDim').value = p.bg.dim; $('#apDimV').textContent = `${p.bg.dim}%`;
    $('#apBlur').value = p.bg.blur; $('#apBlurV').textContent = `${p.bg.blur}px`;
  };
  paintAppearance = (value, message) => {
    p = value;
    draw();
    $('#apState', box).textContent = message;
  };
  cleanup.push(() => { paintAppearance = null; });
  box.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.themeOpt) saveAppearance({ theme: b.dataset.themeOpt });
    if (b.dataset.densityOpt) saveAppearance({ density: b.dataset.densityOpt });
    if (b.dataset.accentOpt) saveAppearance({ accent: b.dataset.accentOpt });
    if (b.dataset.bgOpt) saveAppearance({ bg: { kind: b.dataset.bgOpt, ...(b.dataset.bgp ? { preset: b.dataset.bgp } : {}) } });
    if (b.id === 'apImgRm' && await saveAppearance({}, () => api('/api/prefs/background/remove', { method: 'POST' }))) toast(T.removed);
  };
  $('#apHex').oninput = (e) => window.hubApplyPrefs?.({ ...p, accent: e.target.value });
  $('#apHex').onchange = (e) => saveAppearance({ accent: e.target.value.toLowerCase() });
  $('#apHexText').onchange = (e) => {
    const v = e.target.value.trim().toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(v)) { toast(T.badHex); return; }
    saveAppearance({ accent: v });
  };
  for (const [id, k, unit] of [['#apDim', 'dim', '%'], ['#apBlur', 'blur', 'px']]) {
    $(id).oninput = (e) => { window.hubApplyPrefs?.({ ...p, bg: { ...p.bg, [k]: +e.target.value } }); $(`${id}V`).textContent = `${e.target.value}${unit}`; };
    $(id).onchange = (e) => saveAppearance({ bg: { [k]: +e.target.value } });
  }
  $('#apUpload').onclick = () => $('#apImg').click();
  $('#apImg').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast(T.tooBig); return; }
    const fd = new FormData(); fd.append('image', f);
    if (await saveAppearance({}, () => api('/api/prefs/background', { method: 'POST', form: fd }))) toast(T.uploaded);
  };
  draw();
}

// ---------------- Cài đặt: tài khoản, người dùng ----------------
// Chế độ USER (mặc định) / DEV. Mọi chuỗi giao diện của phần này nằm ở đây.
const MODE_T = {
  title: __("Chế độ Hub"),
  user: __("Người dùng"), dev: __("Nhà phát triển (DEV)"),
  userDesc: __("Mặc định. Agent làm việc trên ghi chú, paper, blog nháp… theo CLAUDE.md; không sửa được mã nguồn trong <code>apps/</code>, không chạy được git hay node."),
  devDesc: __("Cho người đang phát triển chính Wishbench. Agent Claude Code được sửa mã trong <code>apps/</code> và chạy <code>node</code>/<code>npm test</code>; Antigravity được ghi vào <code>apps/</code>. Agent <b>không được</b> commit, push hay truy cập repo public: bạn review thay đổi rồi tự commit. Vẫn cấm <code>private/</code>, <code>.share/</code>, <code>site/</code>."),
  risk: __("Chạy node/npm nghĩa là agent chạy được mã tùy ý với quyền của tài khoản chạy Hub. Chỉ bật trên máy riêng, máy ảo, VPS hoặc container mà bạn kiểm soát, và xem diff ở Việc agent trước khi push."),
  locked: __("Đang bị khóa bởi biến môi trường HUB_MODE."),
  ownerOnly: __("Chỉ chủ Hub đổi được chế độ."),
  confirm: __("Bật chế độ DEV?\n\nAgent sẽ được sửa mã trong apps/, và chạy mã tùy ý bằng node/npm. Bạn tự xem lại thay đổi, commit và push. Chỉ bật trên máy bạn kiểm soát."),
  toDev: __("Đã bật chế độ DEV"), toUser: __("Đã về chế độ người dùng"),
};
function modeCard() {
  const m = status.hubMode || { value: 'user', locked: false };
  const can = isOwner() && !m.locked;
  return `<div class="card setsec" id="modeCard"><div class="row"><span class="pico">${icon('gear')}</span><b class="grow">${MODE_T.title}</b>${m.value === 'dev' ? '<span class="devbadge">DEV</span>' : ''}</div>
    <div class="seg" id="modeSeg" style="margin:10px 0" role="radiogroup">${['user', 'dev'].map((v) => `<button type="button" role="radio" data-mode="${v}" aria-checked="${m.value === v}" ${can ? '' : 'disabled'}>${MODE_T[v]}</button>`).join('')}</div>
    <p class="small" style="margin:4px 0">${m.value === 'dev' ? MODE_T.devDesc : MODE_T.userDesc}</p>
    ${m.value === 'dev' || can ? `<p class="small muted" style="margin:4px 0">${MODE_T.risk}</p>` : ''}
    ${m.locked ? `<p class="small muted">${MODE_T.locked}</p>` : !isOwner() ? `<p class="small muted">${MODE_T.ownerOnly}</p>` : ''}</div>`;
}
function mountModeCard(refreshChecks) {
  const seg = $('#modeSeg');
  if (!seg) return;
  seg.onclick = async (e) => {
    const b = e.target.closest('[data-mode]');
    if (!b || b.disabled || b.getAttribute('aria-checked') === 'true') return;
    const mode = b.dataset.mode;
    if (mode === 'dev' && !await ui.ask(MODE_T.confirm, { label: MODE_T.dev })) return;
    if (!seg.isConnected) return;
    try {
      status.hubMode = await api('/api/mode', { method: 'PUT', json: { mode } });
      toast(mode === 'dev' ? MODE_T.toDev : MODE_T.toUser);
      devBadge();
      if (!seg.isConnected) return;
      $('#modeCard').outerHTML = modeCard();
      mountModeCard(refreshChecks);
      refreshChecks();
      $('#modeSeg [aria-checked=true]')?.focus();
    } catch (x) { toast(x.message); }
  };
}
async function renderSettings() {
  const modeText = {
    password: __("Đăng nhập bằng tài khoản và mật khẩu (HUB_AUTH=password)."),
    tailscale: __("Danh tính từ Tailscale Serve, chỉ chủ máy vào được (HUB_AUTH=tailscale)."),
    none: __("Không đăng nhập (HUB_AUTH=none). Chỉ dùng khi phát triển, trên localhost."),
  }[auth.mode] || auth.mode;
  view.innerHTML = `<h1 class="pageh">${__("Cài đặt")}</h1>
    <div class="card setsec"><div class="row"><span class="pico">${icon('user')}</span><b class="grow">${__("Tài khoản")}</b>${auth.user ? `<span class="pill">${ROLE_LABEL[auth.user.role] || auth.user.role}</span>` : ''}</div>
      <p class="small muted" style="margin:6px 0">${esc(modeText)}</p>
      ${auth.mode === 'password' && auth.user ? `<div class="row"><span class="grow">${__("Đang đăng nhập: <b>{0}</b>", [esc(auth.user.name)])}</span><button class="small" id="sPw">${icon('key')} ${__("Đổi mật khẩu")}</button></div>` : ''}
    </div>
    ${appearanceCard()}
    <div class="card setsec" id="runNotify"><label><input type="checkbox" role="switch"> ${__("Thông báo trên màn hình khi agent hoàn tất hoặc cần bạn xem")}</label></div>
    ${modeCard()}
    <div id="secBox"></div>
    <div id="usersBox"></div>`;
  runAlerts?.settings($('#runNotify'));
  const security = mountSecurity($('#secBox'), { __, api, esc, toast, icon, ago, fmtTime, formDialog, auth, isOwner: isOwner() || auth.mode !== 'password', trServer });
  mountModeCard(security.loadChecks);
  $('#sPw')?.addEventListener('click', () => passwordDialog(() => {
    security.loadSessions();
    if (isOwner()) security.loadChecks();
  }));
  mountAppearance();
  cleanup.push(() => { const a = $('#appear'); if (a) a.onclick = null; });
  if (auth.mode !== 'password' || !isOwner()) return;
  const box = $('#usersBox');
  const load = async () => {
    let d;
    try { d = await api('/api/users'); } catch (e) { box.innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    box.innerHTML = `<h3 class="sech">${__("Người dùng")}</h3>
      <div class="list ulist">${d.users.map((u) => `<div class="urow2" data-user="${esc(u.name)}"><span class="uav" aria-hidden="true">${esc(u.name.slice(0, 1).toUpperCase())}</span><span class="grow ellipsis"><b>${esc(u.name)}</b>${u.name === d.me ? __(" <span class=\"muted small\">(bạn)</span>") : ''}<br><span class="small muted">${ROLE_LABEL[u.role] || u.role}${u.created ? ` ${__("· tạo")} ${esc(fmtTime(u.created))}` : ''}</span></span>
        <button class="small" data-reset="${esc(u.name)}">${__("Đặt lại mật khẩu")}</button>${u.name === d.me ? '' : `<button class="small ghost errtext" data-rm="${esc(u.name)}">${__("Bỏ")}</button>`}</div>`).join('')}</div>
      <form class="card setsec" id="uAdd" style="margin-top:12px"><b>${__("Thêm người dùng")}</b>
        <p class="small muted" style="margin:4px 0 10px">${__("Thành viên dùng được thư viện, ghi chú, chat, việc agent, tệp. Chỉ chủ mới quản lý kết nối, người dùng, chế độ DEV, duyệt plugin và memory, tạo link chia sẻ.")}</p>
        <div class="formgrid"><label class="afield"><span>${__("Tên đăng nhập")}</span><input id="nuName" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
        <label class="afield"><span>${__("Vai trò")}</span><select id="nuRole"><option value="member">${__("Thành viên")}</option><option value="owner">${__("Chủ")}</option></select></label>
        <label class="afield"><span>${__("Mật khẩu ban đầu")}</span><input id="nuPw" type="password" autocomplete="new-password"></label></div>
        <div class="row"><span class="err grow" id="nuErr" role="alert"></span><button class="primary" id="nuGo">${__("Thêm")}</button></div></form>`;
    $('#uAdd').onsubmit = async (e) => {
      e.preventDefault();
      try { await api('/api/users', { method: 'POST', json: { name: $('#nuName').value.trim(), role: $('#nuRole').value, password: $('#nuPw').value } }); toast(__("Đã thêm người dùng")); load(); }
      catch (x) { $('#nuErr').textContent = x.message; }
    };
  };
  box.onclick = async (e) => {
    const r = e.target.closest('[data-reset]'), m = e.target.closest('[data-rm]');
    if (r) formDialog(`${__("Đặt lại mật khẩu cho")} ${r.dataset.reset}`, [{ id: 'pw', label: __("Mật khẩu mới (ít nhất 8 ký tự)"), type: 'password', ac: 'new-password', hint: passwordRule() }], async (v) => {
      await api(`/api/users/${encodeURIComponent(r.dataset.reset)}/password`, { method: 'POST', json: { password: v.pw } });
      toast(__("Đã đặt lại mật khẩu, các phiên của người này đã bị đăng xuất"));
    });
    if (m && await ui.ask(__("Bỏ người dùng {0}? Mọi phiên đăng nhập của người này bị đăng xuất.", [m.dataset.rm]), { label: __("Bỏ"), destructive: true })) {
      try { await api(`/api/users/${encodeURIComponent(m.dataset.rm)}/remove`, { method: 'POST' }); toast(__("Đã bỏ")); load(); } catch (x) { toast(x.message); }
    }
  };
  cleanup.push(() => { box.onclick = null; });
  load();
}

// ---------------- Kết nối: CLI agent, tài khoản Claude phụ, khóa API ----------------
// Tài khoản agent (Claude Code, Codex) nhập từ file JSON. Mọi chuỗi giao diện của tính năng này nằm ở đây.
const ACC_T = {
  title: __("Tài khoản agent"),
  intro: __("Thêm tài khoản Claude Code hoặc Codex khác <b>của chính bạn</b> để chia quota. Mỗi tài khoản thành một agent riêng: <code>claude@&lt;tên&gt;</code> hoặc <code>codex@&lt;tên&gt;</code>, dùng được trong Chat, Việc agent và Bàn giao. File lưu ở <code>~/.config/mynas-hub/</code> (ngoài Wishbench, quyền 600); Hub không bao giờ gửi nội dung về trình duyệt."),
  empty: __("Chưa có tài khoản phụ."),
  typeLabel: { claude: 'Claude Code', codex: 'Codex' },
  via: __("đăng nhập bằng"), noCred: __("chưa có thông tin đăng nhập"), remove: __("Gỡ"), removed: __("Đã gỡ"), added: __("Đã thêm tài khoản"),
  confirmRemove: (type, name) => `${__("Gỡ tài khoản {0}@{1}? Thư mục được đổi tên thành {2}.removed-… (không xóa). Muốn chắc chắn khóa không còn dùng được thì thu hồi phiên ở trang của nhà cung cấp.", [type, name, name])}`,
  importTitle: __("Nhập file JSON (một hoặc nhiều file)"),
  importHint: __("Hub nhận loại theo nội dung: có <code>claudeAiOauth</code> → Claude Code; có <code>tokens</code> hoặc <code>OPENAI_API_KEY</code> → Codex. Tên gợi ý lấy từ tên file, sửa được trước khi nhập."),
  drop: __("Kéo thả file .json vào đây, hoặc bấm để chọn"),
  checking: __("Đang kiểm tra…"), importing: __("Đang nhập…"),
  col: { file: __("Tệp tin"), type: __("Loại"), name: __("Tên tài khoản"), status: __("Trạng thái") },
  st: { ready: __("Sẵn sàng"), added: __("Đã thêm"), rejected: __("Bị từ chối") },
  doImport: (n) => `${__("Nhập {0} tài khoản", [n])}`, cancel: __("Hủy"), none: __("Không có file nào nhập được."),
  done: (n) => `${__("Đã thêm {0} tài khoản", [n])}`,
  tokenTitle: __("Hoặc dán token Claude (khuyên dùng)"),
  tokenHint: __("Trên máy bất kỳ đã cài Claude Code, chạy lệnh dưới, đăng nhập tài khoản phụ rồi dán token (bắt đầu bằng <code>sk-ant-</code>). Token này không bị làm mới nên dùng song song với máy khác không làm văng đăng nhập."),
  name: __("Tên (a-z, 0-9, -)"), addToken: __("Thêm tài khoản"),
  guide: `<details class="guide" id="accGuide"><summary>${__("Hướng dẫn: lấy file đăng nhập ở đâu, và lưu ý an toàn")}</summary><div class="guidebody">
    <h4>${__("Claude Code: cách khuyên dùng")}</h4>
    <ol><li>${__("Trên máy có trình duyệt (Linux, macOS hay Windows) đã cài Claude Code, chạy <code>claude setup-token</code>.")}</li>
      <li>${__("Đăng nhập đúng tài khoản phụ, chép token <code>sk-ant-…</code> rồi dán vào ô \"Token\" bên dưới.")}</li></ol>
    <h4>${__("Claude Code: chép file .credentials.json")}</h4>
    <ol><li><b>Linux</b>: <code>~/.claude/.credentials.json</code>. <b>Windows</b>: <code>%USERPROFILE%\\.claude\\.credentials.json</code>.</li>
      <li>${__("<b>macOS</b> lưu trong Keychain, không có file này: dùng <code>claude setup-token</code> ở trên.")}</li>
      <li>${__("Đổi tên cho dễ nhận (vd. <code>claude_2.json</code>) rồi kéo vào ô nhập.")}</li></ol>
    <h4>Codex</h4>
    <ol><li>${__("Trên máy khác chạy <code>codex login</code> (đăng nhập ChatGPT hoặc dùng API key).")}</li>
      <li>${__("Chép <code>~/.codex/auth.json</code> (Windows: <code>%USERPROFILE%\\.codex\\auth.json</code>), đổi tên vd. <code>auth_codex_work.json</code> rồi kéo vào ô nhập.")}</li>
      <li>${__("Hub chạy <code>codex@&lt;tên&gt;</code> với <code>CODEX_HOME</code> riêng; Codex tự tạo cấu hình và phiên trong đó.")}</li></ol>
    <h4>Antigravity</h4>
    <p>${__("Không nhập file được: đăng nhập trực tiếp bằng <code>agy</code> trong phiên desktop trên máy chạy Hub.")}</p>
    <h4>${__("Lưu ý")}</h4>
    <ul><li>${__("File đăng nhập là <b>toàn quyền vào tài khoản</b>. Cất kỹ, không gửi qua chat/email; nếu lộ, đăng xuất mọi phiên / thu hồi ở trang của nhà cung cấp.")}</li>
      <li>${__("Token trong file được <b>làm mới ngay trên máy này</b>. Dùng cùng một file ở hai máy có thể làm một bên bị đăng xuất; ổn định nhất là đăng nhập riêng cho máy này (token <code>setup-token</code> hoặc <code>codex login</code> lại).")}</li>
      <li>${__("Chỉ dùng tài khoản của chính bạn và tuân theo điều khoản của từng nhà cung cấp.")}</li></ul>
  </div></details>`,
};
// Kéo thả / chọn nhiều file → kiểm tra thử (dry) → sửa tên từng dòng → nhập → kết quả từng file.
let credLast = null; // kết quả lần nhập gần nhất, hiện lại sau khi trang vẽ lại
function mountCredImport(refresh) {
  const zone = $('#accDrop'), out = $('#accImport');
  if (!zone) return;
  const A = ACC_T;
  let files = [], rows = [];
  const send = (dry, names) => {
    const fd = new FormData();
    for (const f of files) fd.append('files', f, f.name);
    if (names) fd.append('names', JSON.stringify(names));
    return api(`/api/connections/accounts/import${dry ? '?dry=1' : ''}`, { method: 'POST', form: fd });
  };
  const table = (list, editable) => `<div class="credtable" role="table">
    <div class="credrow credhead" role="row"><span>${A.col.file}</span><span>${A.col.type}</span><span>${A.col.name}</span><span>${A.col.status}</span></div>
    ${list.map((r, i) => `<div class="credrow" role="row" data-i="${i}" data-status="${r.status}">
      <span class="mono ellipsis" title="${esc(r.file)}">${esc(r.file)}</span>
      <span>${r.type ? A.typeLabel[r.type] : '—'}</span>
      <span>${editable && r.type ? `<input class="credname mono" data-name="${i}" value="${esc(r.name)}" maxlength="21" autocomplete="off" autocapitalize="none" spellcheck="false" aria-label="${A.col.name} ${esc(r.file)}">` : r.name ? `<code>${esc(r.agent || r.name)}</code>` : '—'}</span>
      <span class="credst ${r.status}">${A.st[r.status] || esc(r.status)}${r.reason ? `<span class="small">${esc(r.reason)}</span>` : ''}</span></div>`).join('')}</div>`;
  const showResult = (res) => {
    const n = res.results.filter((r) => r.status === 'added').length;
    out.innerHTML = `${table(res.results, false)}<p class="small ${n ? 'oktext' : 'errtext'}" id="credDone">${n ? A.done(n) : A.none}</p>`;
  };
  const check = async (list) => {
    files = list.filter((f) => /\.json$/i.test(f.name) || f.type === 'application/json' || !f.type).slice(0, 20);
    if (!files.length) return;
    out.innerHTML = `<p class="small muted">${A.checking}</p>`;
    try {
      rows = (await send(true)).results;
      if (!out.isConnected) return;
      const ok = rows.filter((r) => r.status === 'ready').length;
      out.innerHTML = `${table(rows, true)}<div class="row" style="margin-top:8px"><span class="err grow" id="credErr" role="alert"></span><button type="button" class="ghost" id="credCancel">${A.cancel}</button><button type="button" class="primary" id="credGo" ${rows.some((r) => r.type) ? '' : 'disabled'}>${A.doImport(rows.filter((r) => r.type).length || ok)}</button></div>`;
      $('#credCancel').onclick = () => { files = []; out.innerHTML = ''; };
      $('#credGo').onclick = async () => {
        const names = rows.map((r, i) => (r.type ? (out.querySelector(`[data-name="${i}"]`)?.value || '').trim().toLowerCase() : ''));
        $('#credGo').disabled = true; $('#credErr').textContent = A.importing;
        try {
          const res = await send(false, names);
          if (!out.isConnected) return;
          credLast = res; files = [];
          if (res.results.some((r) => r.status === 'added')) await refresh(); else showResult(res);
        } catch (x) { if (!out.isConnected) return; $('#credErr').textContent = x.message; $('#credGo').disabled = false; }
      };
    } catch (x) { out.innerHTML = `<p class="err">${esc(x.message)}</p>`; }
  };
  $('#accFiles').onchange = (e) => { check([...e.target.files]); e.target.value = ''; };
  zone.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#accFiles').click(); } };
  zone.ondragover = (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); zone.classList.add('over'); } };
  zone.ondragleave = () => zone.classList.remove('over');
  zone.ondrop = (e) => { e.preventDefault(); zone.classList.remove('over'); check([...e.dataTransfer.files]); };
  if (credLast) { showResult(credLast); credLast = null; }
}

const copyRow = (cmd) => `<div class="cmdrow"><code class="grow">${esc(cmd)}</code><button type="button" class="ghost small" data-copy="${esc(cmd)}" title="${esc(__("Chép lệnh"))}" aria-label="${esc(__("Chép lệnh"))}">${icon('copy')}</button></div>`;
async function renderConnections() {
  const live = alive();
  const refresh = async () => { await refreshStatus(); if (live()) route(); };
  view.innerHTML = ui.loading();
  const usageRequest = api('/api/usage').catch(() => null);
  let d;
  try { d = await api('/api/connections'); }
  catch (e) { if (live()) view.innerHTML = ui.empty(e.message); return; }
  if (!live()) return;
  const own = d.canEdit;
  const signed = (c) => !c.installed ? '' : c.signedIn === true ? __("<span class=\"pill ok\">Đã đăng nhập</span>") : c.signedIn === false ? __("<span class=\"pill warn\">Chưa đăng nhập</span>") : __("<span class=\"pill\">Đăng nhập: không rõ</span>");
  const quota = (id) => `<p class="small muted conn-quota" data-quota="${esc(id)}"></p>`;
  const cliCard = (c) => `<div class="card ccard" data-cli="${esc(c.id)}">
    <div class="row clihead"><span class="pico">${icon('bot')}</span><b class="grow">${esc(c.label)}</b>${c.installed ? `<span class="pill ok" title="${esc(c.version || '')}">${__("Đã cài đặt")}${c.version ? ` · ${esc(c.version.replace(/^[^\d]*/, '').split(/\s/)[0])}` : ''}</span>` : __("<span class=\"pill\">Chưa cài</span>")}${signed(c)}</div>
    ${c.installed ? '' : c.install ? `<p class="small muted cstep">${__("1. Cài trên máy chạy Hub")}</p>${copyRow(c.install)}` : `<p class="small muted cstep">${__("1. Tải và cài từ")} <a href="${esc(c.docs)}" target="_blank" rel="noopener noreferrer">${esc(c.docs.replace(/^https?:\/\//, ''))}</a></p>`}
    ${c.signedIn === true ? '' : `<p class="small muted cstep">${c.installed ? '' : '2. '}${__("Đăng nhập:")} ${esc(__(c.loginHint))}</p>${c.login.map(copyRow).join('')}`}
    ${quota(c.id)}
    <p class="small faint" style="margin:8px 0 0"><a href="${esc(c.docs)}" target="_blank" rel="noopener noreferrer">${__("Tài liệu")}</a> ${__("· Hub không cài hay đăng nhập thay bạn; chỉ kiểm tra file đăng nhập có tồn tại.")}</p>
  </div>`;
  const A = ACC_T;
  const accRows = d.accounts.map((a) => `<div class="crow2" data-acc="${esc(a.name)}" data-acctype="${esc(a.type)}"><span class="grow"><b>${A.typeLabel[a.type] || esc(a.type)} (${esc(a.name)})</b><br><span class="small muted">${a.kind ? `${A.via} ${esc(a.kind)}` : A.noCred} · ${__("Agent")} <code>${esc(a.agent)}</code></span>${quota(a.agent)}</span>${own ? `<button class="small ghost errtext" data-accrm="${esc(a.name)}" data-acctype="${esc(a.type)}">${A.remove}</button>` : ''}</div>`).join('');
  const kinds = d.kinds;
  const provRows = d.providers.map((p) => `<div class="crow2" data-prov="${esc(p.id)}"><span class="grow"><b>${esc(p.label)}</b> <span class="small muted mono">api:${esc(p.id)}</span><br>
      <span class="small muted">${esc(kinds[p.kind]?.label || p.kind)} · ${esc(p.model)}${p.baseURL ? ` · <span class="mono">${esc(p.baseURL)}</span>` : ''} · ${p.hasKey ? `${__("khóa")} ${esc(p.keyHint)}` : __("không có khóa")}</span>
      <br><span class="small ${p.capMonth && p.month.usd >= 0.8 * p.capMonth ? 'errtext' : 'muted'}" data-pspend="${esc(p.id)}">${__("Tháng này:")} ${p.month.unreported && !p.month.usd && !p.month.input && !p.month.output ? __("Nhà cung cấp không báo mức sử dụng") : p.priceIn != null || p.priceOut != null ? usd(p.month.usd) : __("{0} token", [ktok(p.month.input + p.month.output)])}${p.capMonth ? ` / ${usd(p.capMonth)}` : ''} · ${__("{0} lượt", [p.month.runs])}${p.month.unreported && (p.month.input || p.month.output || p.month.usd) ? ' · ' + __("Nhà cung cấp không báo mức sử dụng") : ''}${p.priceIn == null && p.priceOut == null ? ` · ${__("chưa đặt giá")}` : ''}</span>
      <span class="small ptest" data-ptest-out="${esc(p.id)}"></span></span>
      ${p.available ? __("<span class=\"pill ok\">Sẵn sàng</span>") : __("<span class=\"pill warn\">Thiếu khóa</span>")}
      ${own ? `<button class="small" data-ptest="${esc(p.id)}">${__("Kiểm tra")}</button><button class="small" data-pedit="${esc(p.id)}">${__("Sửa")}</button><button class="small ghost errtext" data-prm="${esc(p.id)}">${__("Gỡ")}</button>` : ''}</div>`).join('');
  view.innerHTML = `<h2 class="pageh">${__("Kết nối")}</h2>
    <p class="muted small" style="margin:-4px 0 14px">${__("Mọi cách Wishbench chạy agent: CLI trên máy (Claude Code, Codex, Antigravity), tài khoản agent phụ để chia quota, và khóa API cho agent chạy ngay trong Hub. Agent nào sẵn sàng sẽ hiện trong Chat, Việc agent và Bàn giao.")}${own ? '' : __(" Bạn đang xem với vai trò thành viên: chỉ chủ Hub thay đổi được.")}</p>
    <details class="card" id="runCosts"><summary>${__("Chi phí từng lượt trong tháng")}</summary><div></div></details>
    ${own ? `<button type="button" class="small" id="jumpProvider">${__("Thêm kết nối API")}</button>` : ''}
    <h3 class="sech">${__("Agent CLI trên máy")}</h3>
    <div class="cgrid">${d.clis.map(cliCard).join('')}</div>
    <h3 class="sech">${A.title}</h3>
    <div class="card" id="accCard">
      <p class="small muted" style="margin:0 0 8px">${A.intro}</p>
      ${accRows ? `<div class="clist">${accRows}</div>` : `<p class="small faint">${A.empty}</p>`}
      ${own ? `${A.guide}
        <div class="cform"><b class="small">${A.importTitle}</b>
          <p class="small muted" style="margin:2px 0 6px">${A.importHint}</p>
          <label class="credzone" id="accDrop" tabindex="0">${icon('folder')}<span>${A.drop}</span><input type="file" id="accFiles" accept=".json,application/json" multiple hidden></label>
          <div id="accImport"></div>
        </div>
        <form id="accForm" class="cform"><b class="small">${A.tokenTitle}</b>
        <p class="small muted" style="margin:2px 0 6px">${A.tokenHint}</p>${copyRow('claude setup-token')}
        <div class="formgrid"><label class="afield"><span>${A.name}</span><input id="accName" placeholder="acc2" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="21"></label>
        <label class="afield"><span>${__("Token truy cập")}</span><input id="accToken" type="password" autocomplete="off" spellcheck="false" placeholder="sk-ant-…"></label></div>
        <div class="row"><span class="err grow" id="accErr" role="alert"></span><button class="primary" id="accGo">${A.addToken}</button></div></form>` : ''}
    </div>
    <h3 class="sech">${__("Kết nối API")}</h3>
    <div class="card">
      <p class="small muted" style="margin:0 0 8px">${__("Agent chạy ngay trong Hub qua API: không có shell, không có mạng, chỉ đọc/ghi file qua 5 công cụ (liệt kê, đọc, tìm, ghi, nhật ký) trong đúng vùng được phép. Khóa lưu ở <code>~/.config/mynas-hub/secrets.json</code>, không bao giờ gửi về trình duyệt.")}</p>
      ${provRows ? `<div class="clist">${provRows}</div>` : __("<p class=\"small faint\">Chưa có kết nối API.</p>")}
      ${own ? `<form id="provForm" class="cform"><b class="small" id="pfTitle">${__("Thêm kết nối")}</b>
        <div class="formgrid">
          <label class="afield"><span>${__("Loại")}</span><select id="pfKind">${Object.entries(kinds).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></label>
          <label class="afield"><span>${__("Tên hiển thị")}</span><input id="pfLabel" placeholder="Claude API" autocomplete="off"></label>
          <label class="afield"><span>${__("Mã (tùy chọn)")}</span><input id="pfId" placeholder="${esc(__("tự tạo từ tên"))}" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="21"></label>
          <label class="afield"><span>${__("Mô hình")}</span><input id="pfModel" list="pfModels" autocomplete="off" spellcheck="false"><datalist id="pfModels"></datalist></label>
          <label class="afield"><span>${__("URL cơ sở")}</span><input id="pfBase" autocomplete="off" spellcheck="false" inputmode="url"></label>
          <label class="afield"><span>${__("Khóa API")}</span><input id="pfKey" type="password" autocomplete="off" spellcheck="false"></label>
          <label class="afield"><span>${__("Giá vào ($/1M token)")}</span><input id="pfPin" type="number" min="0" step="0.01" inputmode="decimal"></label>
          <label class="afield"><span>${__("Giá ra ($/1M token)")}</span><input id="pfPout" type="number" min="0" step="0.01" inputmode="decimal"></label>
          <label class="afield"><span>${__("Hạn mức mỗi tháng ($)")}</span><input id="pfCap" type="number" min="0" step="1" inputmode="decimal" placeholder="${esc(__("trống = không giới hạn"))}"></label>
        </div>
        <p class="small faint" style="margin:0 0 6px">${__("Giá lấy theo bảng giá của nhà cung cấp; để trống thì chỉ đếm token. Chạm hạn mức thì Hub ngừng gọi API đến hết tháng; đạt 80% sẽ báo ở Tổng quan.")}</p>
        <p class="small faint" id="pfHint" style="margin:0 0 8px"></p>
        <div class="row"><span class="err grow" id="pfErr" role="alert"></span><button type="button" class="ghost" id="pfCancel" hidden>${__("Hủy sửa")}</button><button class="primary" id="pfGo">${__("Thêm kết nối")}</button></div></form>` : ''}
    </div>`;
  mountCosts($('#runCosts'), { __, api, esc, usd, fmtTime });

  const quotaNodes = [...view.querySelectorAll('[data-quota]')];
  usageRequest.then((use) => {
    for (const node of quotaNodes) {
      if (!node.isConnected) continue;
      const agent = use?.agents?.find((a) => a.id === node.dataset.quota);
      const hint = agent && usageHint(agent);
      if (hint) { node.textContent = __("Hạn mức: {0}", [hint.text]); node.classList.toggle('errtext', !!hint.warn); }
    }
  });
  $('#jumpProvider')?.addEventListener('click', () => $('#pfKind').focus());
  view.onclick = async (e) => {
    const lt = e.target.closest('[data-lacct]');
    if (lt) {
      const box = view.querySelector(`.lacc[data-lacc="${lt.dataset.lacct}"]`);
      if (box) { box.hidden = !box.hidden; lt.setAttribute('aria-expanded', String(!box.hidden)); lt.querySelector('.lchev').textContent = box.hidden ? '▸' : '▾'; }
      return;
    }
    const c = e.target.closest('[data-copy]');
    if (c) { navigator.clipboard.writeText(c.dataset.copy).then(() => toast(__("Đã chép lệnh")), () => toast(c.dataset.copy)); return; }
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.dataset.accrm && await ui.ask(A.confirmRemove(b.dataset.acctype, b.dataset.accrm), { label: A.remove, destructive: true })) { await api(`/api/connections/accounts/${encodeURIComponent(b.dataset.acctype)}/${encodeURIComponent(b.dataset.accrm)}/remove`, { method: 'POST' }); toast(A.removed); await refresh(); }
      if (b.dataset.prm && await ui.ask(__("Gỡ kết nối {0}? Khóa bị xóa khỏi secrets.json.", [b.dataset.prm]), { label: __("Gỡ"), destructive: true })) { await api(`/api/providers/${encodeURIComponent(b.dataset.prm)}/remove`, { method: 'POST' }); toast(__("Đã gỡ")); await refresh(); }
      if (b.dataset.ptest) {
        const out = view.querySelector(`[data-ptest-out="${CSS.escape(b.dataset.ptest)}"]`);
        out.className = 'small ptest muted'; out.textContent = __(" · đang kiểm tra…"); b.disabled = true;
        const r = await api(`/api/providers/${encodeURIComponent(b.dataset.ptest)}/test`, { method: 'POST' }).finally(() => { b.disabled = false; });
        out.className = `small ptest ${r.ok ? 'oktext' : 'errtext'}`; out.textContent = ` · ${r.ok ? '✓' : '✕'} ${r.message}`;
      }
      if (b.dataset.pedit) editProvider(d.providers.find((p) => p.id === b.dataset.pedit));
    } catch (x) { toast(x.message); }
  };
  cleanup.push(() => { view.onclick = null; });

  $('#accForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await api('/api/connections/claude-accounts', { method: 'POST', json: { name: $('#accName').value.trim(), token: $('#accToken').value.trim() } }); toast(A.added); await refresh(); }
    catch (x) { if (live()) $('#accErr').textContent = x.message; }
  });
  mountCredImport(refresh);
  const pf = $('#provForm');
  if (!pf) return;
  let editing = null;
  const kindHint = () => {
    const k = $('#pfKind').value, info = kinds[k];
    $('#pfModels').innerHTML = info.models.map((m) => `<option value="${esc(m)}">`).join('');
    if (!editing) { $('#pfModel').value = info.model; $('#pfBase').value = info.baseURL; }
    $('#pfModel').placeholder = k === 'openai' ? __("vd. gpt-5, deepseek-chat, llama3.1") : info.model;
    $('#pfBase').placeholder = k === 'anthropic' ? __("để trống = api.anthropic.com") : 'https://api.openai.com/v1';
    $('#pfHint').textContent = k === 'anthropic'
      ? __("Dùng SDK chính thức của Anthropic. Gợi ý model: claude-opus-5-5 (mạnh nhất), claude-sonnet-5-5, claude-haiku-5-5 (rẻ, nhanh).")
      : __("Mọi endpoint kiểu OpenAI Chat Completions: OpenAI, OpenRouter, DeepSeek, Gemini (…/v1beta/openai), Ollama/LM Studio/vLLM trên máy này (http://127.0.0.1:…/v1, khóa có thể bỏ trống). http:// chỉ cho localhost.");
  };
  const reset = () => { editing = null; pf.reset(); $('#pfId').disabled = false; $('#pfKind').disabled = false; $('#pfTitle').textContent = __("Thêm kết nối"); $('#pfGo').textContent = __("Thêm kết nối"); $('#pfCancel').hidden = true; $('#pfKey').placeholder = ''; kindHint(); };
  function editProvider(p) {
    if (!p) return;
    editing = p.id;
    $('#pfKind').value = p.kind; $('#pfKind').disabled = true;
    $('#pfId').value = p.id; $('#pfId').disabled = true;
    $('#pfLabel').value = p.label; $('#pfModel').value = p.model; $('#pfBase').value = p.baseURL; $('#pfKey').value = '';
    $('#pfPin').value = p.priceIn ?? ''; $('#pfPout').value = p.priceOut ?? ''; $('#pfCap').value = p.capMonth ?? '';
    $('#pfKey').placeholder = p.hasKey ? `${__("để trống = giữ khóa cũ ({0})", [p.keyHint])}` : '';
    $('#pfTitle').textContent = `${__("Sửa kết nối")} ${p.id}`; $('#pfGo').textContent = __("Lưu"); $('#pfCancel').hidden = false;
    kindHint();
    $('#pfLabel').focus({ preventScroll: true });
    $('#pfLabel').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
  }
  $('#pfKind').onchange = kindHint;
  $('#pfCancel').onclick = reset;
  pf.onsubmit = async (e) => {
    e.preventDefault();
    $('#pfErr').textContent = '';
    const body = { kind: $('#pfKind').value, label: $('#pfLabel').value.trim(), id: $('#pfId').value.trim(), model: $('#pfModel').value.trim(), baseURL: $('#pfBase').value.trim(), key: $('#pfKey').value.trim(),
      priceIn: $('#pfPin').value.trim(), priceOut: $('#pfPout').value.trim(), capMonth: $('#pfCap').value.trim() };
    if (!body.key) delete body.key;
    try {
      if (editing) await api(`/api/providers/${encodeURIComponent(editing)}`, { method: 'PUT', json: body });
      else await api('/api/providers', { method: 'POST', json: body });
      toast(editing ? __("Đã lưu") : __("Đã thêm kết nối"));
      await refresh();
    } catch (x) { if (live()) $('#pfErr').textContent = x.message; }
  };
  reset();
}

// ---------------- Khởi động ----------------
try { auth = await api('/api/auth/me'); } catch { auth = { mode: 'none', user: null }; }
if (auth.mode === 'password' && !auth.user) authScreen(auth.setup);
else {
  document.body.classList.toggle('role-member', auth.user?.role === 'member');
  renderUserMenu();
  showShortcuts = keyboardNav({ __, esc, palette: openPalette });
  const toggle = $('#navToggle');
  toggle.onclick = () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    if (open) ($('#workspaceNav [aria-current]') || $('#workspaceNav a'))?.focus();
  };
  const closeNav = () => toggle.setAttribute('aria-expanded', 'false');
  $('#workspaceNav').addEventListener('click', (e) => {
    if (e.target.closest('a') && toggle.getAttribute('aria-expanded') === 'true') toggle.focus();
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#navToggle, .top nav') || e.target.closest('.top nav a')) closeNav(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') { closeNav(); toggle.focus(); }
  });
  document.addEventListener('focusin', (e) => { if (!e.target.closest('.top nav, #navToggle')) closeNav(); });
  await Promise.all([refreshStatus(), loadPrefs()]);
  window.addEventListener('hashchange', route);
  loadPluginNav().then(() => {
    const active = [...document.querySelectorAll('[data-plugin]')].find((a) => a.hash === location.hash.split('?')[0]);
    if (active) selectNav(active.dataset.nav);
  });
  document.querySelector('#palBtn')?.addEventListener('click', openPalette);
  document.querySelector('#themeBtn')?.addEventListener('click', toggleTheme);
  themeBtn();
  setInterval(refreshStatus, 30000);
  route();
}
