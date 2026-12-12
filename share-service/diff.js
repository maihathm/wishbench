import { esc, lineDiff } from '../research-hub/public/text.js';
export { lineDiff };

export function diffHtml(a, b, __) {
  const d = lineDiff(a, b);
  const add = d.filter((x) => x[0] === '+').length, del = d.filter((x) => x[0] === '-').length;
  if (!add && !del) return `<p class="mut">${esc(__("Hai bản giống nhau."))}</p>`;
  const keep = d.map((x, i) => x[0] !== ' ' || d.slice(Math.max(0, i - 3), i + 4).some((y) => y[0] !== ' '));
  let html = '', skipped = 0;
  d.forEach((x, i) => {
    if (!keep[i]) { skipped++; return; }
    if (skipped) { html += `<div class="dl sk">… ${esc(__("{0} dòng không đổi", [skipped]))}</div>`; skipped = 0; }
    html += `<div class="dl ${x[0] === '+' ? 'ad' : x[0] === '-' ? 'de' : ''}"><span>${x[0] === ' ' ? '' : x[0]}</span>${esc(x[1]) || ' '}</div>`;
  });
  if (skipped) html += `<div class="dl sk">… ${esc(__("{0} dòng không đổi", [skipped]))}</div>`;
  return `<p class="mut"><b style="color:#1d9e75">+${add}</b> <b style="color:#c0392b">−${del}</b></p><div class="diff">${html}</div>`;
}
