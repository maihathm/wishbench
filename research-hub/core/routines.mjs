// Lịch chạy tự động (routine): ví dụ điểm tin ai-pulse mỗi sáng, xử lý inbox mỗi tối.
// Lưu ở ~/.config/mynas-hub/routines.json (HUB_ROUTINES), ngoài Wishbench: agent không tự đặt lịch được.
// Ba loại việc:
//   agent  : mở một việc agent mới với lời nhắn cho trước (giống bấm "Giao việc")
//   plugin : chạy một lệnh của tiện ích đã bật (như `mynas plugin run <id> <lệnh>`)
//   inbox  : nhờ agent xử lý inbox nếu inbox có file (trống thì bỏ qua)
import path from 'node:path';
import crypto from 'node:crypto';
import { CONFIG_DIR, secureJson } from './secure-json.mjs';

export const routinesFile = () => process.env.HUB_ROUTINES || path.join(CONFIG_DIR, 'routines.json');
const ID_RE = /^[a-z0-9]{6,16}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const CATCHUP_MS = 6 * 3600e3; // Hub tắt lúc tới giờ: bật lại trong 6 giờ thì vẫn chạy bù một lần
const bad = (m, status = 400) => Object.assign(new Error(m), { status });
const clean = (s, n) => String(s ?? '').replace(/[\r\u0000]/g, '').trim().slice(0, n);

// Lần tới giờ gần nhất (<= now) theo giờ máy: time "HH:MM", days = các thứ được chạy (0 = Chủ nhật).
export function lastSlot(r, now = Date.now()) {
  const [h, m] = r.time.split(':').map(Number);
  for (let i = 0; i < 8; i++) {
    const d = new Date(now); d.setDate(d.getDate() - i); d.setHours(h, m, 0, 0);
    if (d.getTime() <= now && (!r.days?.length || r.days.includes(d.getDay()))) return d.getTime();
  }
  return null;
}
export function nextSlot(r, now = Date.now()) {
  const [h, m] = r.time.split(':').map(Number);
  for (let i = 0; i < 8; i++) {
    const d = new Date(now); d.setDate(d.getDate() + i); d.setHours(h, m, 0, 0);
    if (d.getTime() > now && (!r.days?.length || r.days.includes(d.getDay()))) return d.getTime();
  }
  return null;
}
// Có cần chạy ở nhịp này không: đã tới giờ, chưa chạy cho lần tới giờ đó, và chưa trễ quá lâu.
export function due(r, now = Date.now()) {
  if (!r.enabled) return null;
  const s = lastSlot(r, now);
  if (s == null || now - s > CATCHUP_MS) return null;
  if (s <= Date.parse(r.created) || (r.slot && s <= r.slot)) return null;
  return s;
}

function validate(input, cur = {}) {
  const r = { ...cur };
  r.name = clean(input.name ?? cur.name, 80);
  if (!r.name) throw bad('Cần tên lịch');
  r.kind = String(input.kind ?? cur.kind ?? '');
  if (!['agent', 'plugin', 'inbox', 'news'].includes(r.kind)) throw bad('Loại việc không hợp lệ (agent | plugin | inbox | news)');
  r.time = String(input.time ?? cur.time ?? '');
  if (!TIME_RE.test(r.time)) throw bad('Giờ chạy phải dạng HH:MM');
  const days = input.days ?? cur.days ?? [];
  if (!Array.isArray(days) || days.some((d) => !Number.isInteger(+d) || +d < 0 || +d > 6)) throw bad('Ngày trong tuần không hợp lệ');
  r.days = [...new Set(days.map(Number))].sort();
  if (r.days.length === 7) r.days = [];
  r.agent = clean(input.agent ?? cur.agent, 60);
  if (r.agent && !/^[\w@:.-]+$/.test(r.agent)) throw bad('Agent không hợp lệ');
  r.prompt = clean(input.prompt ?? cur.prompt, 4000);
  if (r.kind === 'agent' && !r.prompt) throw bad('Cần lời nhắn cho agent');
  r.plugin = clean(input.plugin ?? cur.plugin, 40);
  r.command = clean(input.command ?? cur.command, 40);
  const args = input.args ?? cur.args ?? [];
  r.args = (Array.isArray(args) ? args : String(args).split(/\s+/)).map((x) => clean(x, 100)).filter(Boolean).slice(0, 10);
  if (r.kind === 'plugin' && (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(r.plugin) || !/^[\w-]{1,40}$/.test(r.command))) throw bad('Cần mã tiện ích và tên lệnh');
  r.enabled = input.enabled === undefined ? (cur.enabled ?? true) : !!input.enabled;
  // Bản tin: Hub tự đăng lên site khi qua kiểm tra. Chỉ chủ Hub đặt được (lưu ngoài workspace, agent không sửa được).
  r.autoPublish = r.kind === 'news' && (input.autoPublish === undefined ? !!cur.autoPublish : !!input.autoPublish);
  return r;
}

export function routineStore(file = routinesFile()) {
  const db = secureJson(file, { routines: [] });
  const find = (d, id) => { const r = d.routines.find((x) => x.id === id); if (!r) throw bad('Không có lịch này', 404); return r; };
  return {
    file,
    async list() { return (await db.read()).routines.filter((r) => ID_RE.test(r.id)); },
    async get(id) { return (await this.list()).find((r) => r.id === id) || null; },
    async create(input, by = '') {
      const r = validate(input);
      return db.update((d) => {
        if (d.routines.length >= 50) throw bad('Tối đa 50 lịch');
        const x = { id: crypto.randomBytes(5).toString('hex'), ...r, by: clean(by, 60), created: new Date().toISOString(), slot: null, last: null, history: [] };
        d.routines.push(x);
        return x;
      });
    },
    async update(id, input) {
      return db.update((d) => { const r = find(d, id); Object.assign(r, validate(input, r)); return r; });
    },
    async remove(id) {
      return db.update((d) => { find(d, id); d.routines = d.routines.filter((x) => x.id !== id); return true; });
    },
    // Ghi nhận đã nhận lần tới giờ `slot` (trước khi chạy, để không chạy hai lần).
    async claim(id, slot) {
      return db.update((d) => { const r = find(d, id); if (r.slot && r.slot >= slot) return false; r.slot = slot; return true; });
    },
    // Kết quả một lần chạy: {at, ok, state, text, error, chat}. Giữ 20 lần gần nhất.
    async record(id, res) {
      return db.update((d) => {
        const r = d.routines.find((x) => x.id === id); if (!r) return null;
        const e = { at: res.at || new Date().toISOString(), state: res.state, text: clean(res.text, 400), error: clean(res.error, 400), chat: res.chat || null, manual: !!res.manual };
        // Bản tin: ngày, khóa ứng viên, số mục cần có, agent dự phòng (để kiểm tra khi agent chạy xong).
        if (res.news && typeof res.news === 'object') e.news = res.news;
        if (res.replace && r.last?.at === e.at) r.history = r.history.filter((h) => h.at !== e.at);
        if (e.state !== 'skipped' || r.last?.state !== 'running') r.last = e;
        const { news: _n, ...h0 } = e; // danh sách ứng viên chỉ cần ở lần gần nhất
        r.history = [h0, ...(r.history || []).filter((h) => h.at !== e.at)].slice(0, 20);
        return r;
      });
    },
  };
}
