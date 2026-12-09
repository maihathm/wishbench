// Sổ chi tiêu cho agent chạy bằng khóa API (ngoài workspace, cạnh secrets.json).
// Mỗi dòng: {ts, provider, model, input, output, usd}. Dùng để chặn khi chạm hạn mức tháng và cảnh báo khi gần chạm.
import fsp from 'node:fs/promises';
import path from 'node:path';

const MAX = 2 * 1024 * 1024;
export const monthKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
// Giá theo USD cho 1 triệu token (người dùng nhập theo bảng giá của nhà cung cấp).
export function costOf(p, input, output) {
  const pi = Number(p?.priceIn), po = Number(p?.priceOut);
  if (!(pi >= 0 && po >= 0) || (!pi && !po)) return null;
  return Math.round(((input || 0) * pi + (output || 0) * po) / 1e6 * 1e6) / 1e6;
}

export function spendLedger(file) {
  async function read() {
    try { return (await fsp.readFile(file, 'utf8')).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
  }
  return {
    file,
    async add(e) {
      await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
      const st = await fsp.stat(file).catch(() => null);
      if (st && st.size > MAX) {
        // Giữ tháng hiện tại và tháng trước; bỏ dòng cũ hơn.
        const keep = new Set([monthKey(), monthKey(Date.now() - 31 * 86400e3)]);
        const rows = (await read()).filter((r) => keep.has(monthKey(Date.parse(r.ts))));
        await fsp.writeFile(`${file}.tmp`, rows.map((r) => JSON.stringify(r)).join('\n') + '\n', { mode: 0o600 });
        await fsp.rename(`${file}.tmp`, file);
      }
      await fsp.appendFile(file, JSON.stringify({ ts: new Date().toISOString(), ...e }) + '\n', { mode: 0o600 });
    },
    // Tổng tháng này theo kết nối: { <id>: { usd, input, output, runs } }
    async month(t = Date.now()) {
      const k = monthKey(t), out = {};
      for (const r of await read()) {
        if (monthKey(Date.parse(r.ts)) !== k) continue;
        const o = (out[r.provider] ||= { usd: 0, input: 0, output: 0, runs: 0 });
        o.usd += Number(r.usd) || 0; o.input += r.input || 0; o.output += r.output || 0; o.runs++;
      }
      for (const o of Object.values(out)) o.usd = Math.round(o.usd * 1e4) / 1e4;
      return out;
    },
  };
}
