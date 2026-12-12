export function fold(value) {
  const text = String(value || '');
  if (!/[^\x00-\x7f]/.test(text)) return text.toLowerCase();
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

export function slugify(value, limit = 40) {
  return fold(value).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, limit);
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function lineDiff(a, b) {
  const A = a.split(/\r?\n/), B = b.split(/\r?\n/);
  let s = 0; while (s < A.length && s < B.length && A[s] === B[s]) s++;
  let e = 0; while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  const a2 = A.slice(s, A.length - e), b2 = B.slice(s, B.length - e);
  const out = A.slice(0, s).map((t) => [' ', t]);
  // Phần khác nhau quá lớn: không chạy LCS (tốn bộ nhớ), hiện bỏ hết rồi thêm hết.
  if (!a2.length || !b2.length || a2.length * b2.length > 4e6) {
    for (const text of a2) out.push(['-', text]);
    for (const text of b2) out.push(['+', text]);
  } else {
    const n = a2.length, m = b2.length, L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a2[i] === b2[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) { if (a2[i] === b2[j]) { out.push([' ', a2[i]]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) out.push(['-', a2[i++]]); else out.push(['+', b2[j++]]); }
    while (i < n) out.push(['-', a2[i++]]);
    while (j < m) out.push(['+', b2[j++]]);
  }
  for (let i = A.length - e; i < A.length; i++) out.push([' ', A[i]]);
  return out;
}
