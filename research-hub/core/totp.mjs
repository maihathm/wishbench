// Xác thực hai bước (TOTP, RFC 6238): SHA-1, 6 số, 30 giây. Đây là bộ tham số mọi app xác thực đều hiểu.
import crypto from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(buf) {
  let bits = '';
  for (const b of buf) bits += b.toString(2).padStart(8, '0');
  return bits.match(/.{1,5}/g).map((x) => B32[parseInt(x.padEnd(5, '0'), 2)]).join('');
}
export function unbase32(s) {
  let bits = '';
  for (const c of String(s).toUpperCase().replace(/[\s=]/g, '')) {
    const i = B32.indexOf(c);
    if (i < 0) throw new Error('base32 không hợp lệ');
    bits += i.toString(2).padStart(5, '0');
  }
  return Buffer.from((bits.match(/.{8}/g) || []).map((x) => parseInt(x, 2)));
}
export const newSecret = () => base32(crypto.randomBytes(20));
export const otpauth = (secret, user, issuer = 'Wishbench') => `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(user)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;

export function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1e6).padStart(6, '0');
}
/** Bước thời gian khớp với mã (cho lệch ±30 giây), hoặc null. after: bước đã dùng lần trước, mã cũ không dùng lại được. */
export function matchStep(secret, code, { now = Date.now(), after = -1 } = {}) {
  const got = String(code).replace(/\s/g, '');
  if (!/^\d{6}$/.test(got)) return null;
  const cur = Math.floor(now / 30000);
  let matched = null;
  for (const step of [cur - 1, cur, cur + 1]) {
    if (step < 0 || !crypto.timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(got))) continue;
    if (step <= after) return null;
    matched = step;
  }
  return matched;
}

// Mã dự phòng: dùng một lần khi mất điện thoại. 50 bit ngẫu nhiên nên chỉ cần lưu sha256.
export const newRecoveryCodes = () => Array.from({ length: 8 }, () => base32(crypto.randomBytes(10)).slice(0, 10).replace(/^(.{5})/, '$1-'));
export const recoveryHash = (code) => crypto.createHash('sha256').update(String(code).toUpperCase().replace(/[^A-Z2-7]/g, '')).digest('hex');
