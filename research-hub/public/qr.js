// Mã QR tối thiểu (byte, mức sửa lỗi L, phiên bản 1–6: tới 134 byte), đủ cho link otpauth của xác thực hai bước.
// Thuật toán theo ISO/IEC 18004; mặt nạ cố định 0 (đầu đọc lấy số mặt nạ từ ô định dạng nên không cần chọn).
const ECC = [7, 10, 15, 20, 26, 18], BLOCKS = [1, 1, 1, 1, 1, 2], TOTAL = [26, 44, 70, 100, 134, 172];

const mul = (x, y) => { let z = 0; for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; } return z; };
function divisor(n) {
  const r = Array(n).fill(0); r[n - 1] = 1;
  for (let i = 0, root = 1; i < n; i++, root = mul(root, 2)) for (let j = 0; j < n; j++) { r[j] = mul(r[j], root); if (j + 1 < n) r[j] ^= r[j + 1]; }
  return r;
}
function ecc(data, div) {
  const r = Array(div.length).fill(0);
  for (const b of data) { const f = b ^ r.shift(); r.push(0); div.forEach((c, i) => { r[i] ^= mul(c, f); }); }
  return r;
}

/** Ma trận ô (true = đen). */
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const v = TOTAL.findIndex((t, i) => bytes.length <= t - ECC[i] * BLOCKS[i] - 2);
  if (v < 0) throw new RangeError('QR_CAPACITY');
  const nData = TOTAL[v] - ECC[v] * BLOCKS[v];
  let bits = '0100' + [bytes.length, ...bytes].map((b) => b.toString(2).padStart(8, '0')).join('');
  bits += '0'.repeat(Math.min(4, nData * 8 - bits.length));
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, '0');
  const data = bits.match(/.{8}/g).map((x) => parseInt(x, 2));
  for (let p = 0xec; data.length < nData; p ^= 0xec ^ 0x11) data.push(p);
  const per = nData / BLOCKS[v], div = divisor(ECC[v]);
  const blocks = Array.from({ length: BLOCKS[v] }, (_, i) => data.slice(i * per, (i + 1) * per));
  const eccs = blocks.map((b) => ecc(b, div));
  const out = [];
  for (const set of [blocks, eccs]) for (let i = 0; i < set[0].length; i++) for (const b of set) out.push(b[i]);

  const size = 21 + v * 4;
  const m = Array.from({ length: size }, () => Array(size).fill(false)), fixed = m.map((r) => r.slice());
  const set = (x, y, on) => { if (x >= 0 && y >= 0 && x < size && y < size) { m[y][x] = !!on; fixed[y][x] = true; } };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const d = Math.max(Math.abs(dx), Math.abs(dy)); set(cx + dx, cy + dy, d !== 2 && d !== 4); }
  if (v > 0) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(size - 7 + dx, size - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  const fmt = 1 << 3; // mức L, mặt nạ 0
  let rem = fmt;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const f = ((fmt << 10) | rem) ^ 0x5412, bit = (i) => (f >>> i) & 1;
  for (let i = 0; i < 6; i++) set(8, i, bit(i));
  set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
  set(8, size - 8, true);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let n = 0; n < size; n++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = (right + 1) & 2 ? n : size - 1 - n;
      if (fixed[y][x]) continue;
      const on = i < out.length * 8 ? (out[i >>> 3] >>> (7 - (i & 7))) & 1 : 0;
      i++;
      m[y][x] = !!on !== ((x + y) % 2 === 0);
    }
  }
  return m;
}
export function qrSvg(text, label = '') {
  let m;
  try { m = qrMatrix(text); }
  catch (error) { if (error instanceof RangeError) return ''; throw error; }
  const n = m.length + 8;
  const d = m.flatMap((r, y) => r.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : ''))).join('');
  return `<svg class="qr" viewBox="0 0 ${n} ${n}" role="img" aria-label="${label.replace(/[<&"]/g, '')}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`;
}
