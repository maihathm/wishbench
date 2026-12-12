// So sánh từng dòng (LCS) và dựng HTML kiểu unified diff, không cần script phía trình duyệt.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function lineDiff(a, b) {
  const A = a.split(/\r?\n/), B = b.split(/\r?\n/);
  let s = 0; while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let e = 0; while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  const a2 = A.slice(s, A.length - e), b2 = B.slice(s, B.length - e);
  const out = A.slice(0, s).map((t) => [' ', t]);
  // Phần khác nhau quá lớn: không chạy LCS (tốn bộ nhớ), hiện bỏ hết rồi thêm hết.
  if (a2.length * b2.length > 4e6) out.push(...a2.map((t) => ['-', t]), ...b2.map((t) => ['+', t]));
  else {
    const n = a2.length, m = b2.length, L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a2[i] === b2[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) { if (a2[i] === b2[j]) { out.push([' ', a2[i]]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) out.push(['-', a2[i++]]); else out.push(['+', b2[j++]]); }
    while (i < n) out.push(['-', a2[i++]]);
    while (j < m) out.push(['+', b2[j++]]);
  }
  out.push(...A.slice(A.length - e).map((t) => [' ', t]));
  return out;
}

export function diffHtml(a, b) {
  const d = lineDiff(a, b);
  const add = d.filter((x) => x[0] === '+').length, del = d.filter((x) => x[0] === '-').length;
  if (!add && !del) return '<p class="mut">Hai bản giống nhau.</p>';
  const keep = d.map((x, i) => x[0] !== ' ' || d.slice(Math.max(0, i - 3), i + 4).some((y) => y[0] !== ' '));
  let html = '', skipped = 0;
  d.forEach((x, i) => {
    if (!keep[i]) { skipped++; return; }
    if (skipped) { html += `<div class="dl sk">… ${skipped} dòng không đổi</div>`; skipped = 0; }
    html += `<div class="dl ${x[0] === '+' ? 'ad' : x[0] === '-' ? 'de' : ''}"><span>${x[0] === ' ' ? '' : x[0]}</span>${esc(x[1]) || ' '}</div>`;
  });
  if (skipped) html += `<div class="dl sk">… ${skipped} dòng không đổi</div>`;
  return `<p class="mut"><b style="color:#1d9e75">+${add}</b> <b style="color:#c0392b">−${del}</b></p><div class="diff">${html}</div>`;
}
