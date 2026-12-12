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
  let pending = Promise.resolve();
  let pruneAt = MAX, prunedMonth;
  async function read() {
    try { return (await fsp.readFile(file, 'utf8')).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  }
  return {
    file,
    async checkBudget(p) {
      if (!(p?.capMonth > 0)) return;
      const used = (await this.month())[p.id]?.usd || 0;
      if (used >= p.capMonth) throw Object.assign(new Error(`Kết nối ${p.id} đã chạm hạn mức tháng ($${used.toFixed(2)} / $${p.capMonth}). Nâng hạn mức ở Kết nối nếu muốn chạy tiếp.`), { status: 402 });
    },
    async calls() { await pending; return read(); },
    add(e) {
      const write = async () => {
        await fsp.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
        const st = await fsp.stat(file).catch(() => null);
        const now = new Date(), month = monthKey(now);
        if (st?.size > MAX && (st.size >= pruneAt || prunedMonth !== month)) {
          // Giữ tháng hiện tại và tháng trước; bỏ dòng cũ hơn.
          const keep = new Set([month, monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1))]);
          const rows = (await read()).filter((r) => keep.has(monthKey(Date.parse(r.ts))));
          const kept = rows.map(r => JSON.stringify(r)).join('\n') + '\n';
          await fsp.writeFile(`${file}.tmp`, kept, { mode: 0o600 });
          await fsp.rename(`${file}.tmp`, file);
          pruneAt = Math.max(MAX, 2 * Buffer.byteLength(kept));
          prunedMonth = month;
        }
        await fsp.appendFile(file, JSON.stringify({ ts: new Date().toISOString(), ...e }) + '\n', { mode: 0o600 });
      };
      const done = pending.then(write);
      pending = done.catch(() => {});
      return done;
    },
    // Tổng tháng này theo kết nối: { <id>: { usd, input, output, runs } }
    async month(t = Date.now()) {
      await pending;
      const k = monthKey(t), out = Object.create(null), seen = new Set();
      for (const r of await read()) {
        if (monthKey(Date.parse(r.ts)) !== k) continue;
        const o = (out[r.provider] ||= { usd: 0, input: 0, output: 0, runs: 0, unreported: 0 });
        o.usd += Number(r.usd) || 0; o.input += r.input || 0; o.output += r.output || 0; if (!r.run || !seen.has(r.run)) o.runs++;
        seen.add(r.run);
        if (r.reported === false) o.unreported++;
      }
      for (const o of Object.values(out)) o.usd = Math.round(o.usd * 1e6) / 1e6;
      return out;
    },
  };
}

// Branch transcripts copy earlier messages for context. Only turns after the fork ran here.
export function runCosts(chat, events, callsByRun, month = monthKey()) {
  const rows = [];
  let row;
  for (const e of events.slice(events.findLastIndex(e => e.t === 'branch') + 1)) {
    if (e.t === 'user') {
      row = { chat: chat.id, title: chat.title, agent: chat.agent, at: e.ts, run: e.run,
        outcome: null, model: null, usage: null };
      rows.push(row);
    }
    if (!row) continue;
    if (e.model) row.model = e.model;
    if (e.t === 'usage') row.usage = e;
    if (e.t === 'error') row.outcome = 'failed';
    if (e.t === 'state' && e.state === 'idle') {
      row.outcome = e.outcome || row.outcome || 'success';
      row.run ||= e.id;
    }
  }
  for (const r of rows) {
    const calls = callsByRun.get(r.run);
    if (!calls?.length) continue;
    r.model = calls[0].model;
    r.usage = { input: 0, output: 0, usd: null, reported: true };
    for (const c of calls) {
      r.usage.input += c.input || 0;
      r.usage.output += c.output || 0;
      if (c.usd != null) r.usage.usd = (r.usage.usd || 0) + c.usd;
      if (c.reported === false) r.usage.reported = false;
    }
  }
  return rows.filter(r => monthKey(r.at) === month);
}
