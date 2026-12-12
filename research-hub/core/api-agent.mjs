// Agent chạy ngay trong Hub qua API (agent id `api:<id>`): Anthropic (SDK chính thức) hoặc OpenAI-compatible.
// Không có shell, không có mạng: chỉ 5 công cụ đi qua đúng các hàm kiểm tra đường dẫn của Hub.
// Đầu ra của model là dữ liệu không tin được: mọi tham số công cụ đều được kiểm tra lại ở đây và trong server.js.
import fsp from 'node:fs/promises';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';

export const MAX_ITER = 40;
const MAX_READ = 200 * 1024;
const MAX_WRITE = 1024 * 1024;
const MAX_TOKENS = 16000;

export const TOOLS = [
  {
    name: 'list_dir',
    description: 'Liệt kê một thư mục trong Wishbench. Đường dẫn tương đối so với gốc Wishbench, "" là gốc (notes, papers, blog, cv, shares, views, research, inbox, memory, plugins).',
    input_schema: { type: 'object', properties: { path: { type: 'string', description: 'Ví dụ: "papers" hoặc "notes/tom-tat"' } }, required: ['path'] },
  },
  {
    name: 'read_file',
    description: 'Đọc file văn bản (tối đa 200 KB mỗi lần). offset/limit tính theo dòng (offset bắt đầu từ 0). Không đọc được PDF hay file nhị phân.',
    input_schema: { type: 'object', properties: { path: { type: 'string' }, offset: { type: 'integer', minimum: 0 }, limit: { type: 'integer', minimum: 1 } }, required: ['path'] },
  },
  {
    name: 'search',
    description: 'Tìm theo tên file và nội dung trong Wishbench (không dấu, nhiều từ = phải có đủ). Trả về đường dẫn, số dòng, đoạn khớp.',
    input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'write_file',
    description: 'Ghi (tạo hoặc thay) một file văn bản trong vùng được phép: notes/, blog/, cv/, inbox/, shares/, views/, papers/<slug>/. Tối đa 1 MB. Với papers/<slug>/notes.md chỉ được THÊM vào cuối: nội dung mới phải giữ nguyên toàn bộ nội dung cũ ở đầu, phần thêm bắt đầu bằng dòng "## YYYY-MM-DD · agent".',
    input_schema: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
  },
  {
    name: 'append_log',
    description: 'Thêm một dòng vào activity.log (mô tả ngắn việc đã làm).',
    input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
];

const str = (v, name, max = 4000) => {
  if (typeof v !== 'string') throw new Error(`Thiếu tham số ${name} (chuỗi)`);
  if (v.length > max) throw new Error(`${name} quá dài`);
  return v;
};
const cleanRel = (p) => {
  const s = str(p, 'path', 500).trim().replace(/^\.\/+/, '').replace(/^\/+|\/+$/g, '');
  if (s.includes('\0') || s.includes('\\')) throw new Error('Đường dẫn không hợp lệ');
  return s;
};
const isTextBuf = (b) => !b.subarray(0, 8192).includes(0);

/**
 * Bộ công cụ. deps (từ server.js):
 *   browsable(rel) → {abs, rel}      (BROWSE_ROOTS, không file ẩn, không .., không symlink)
 *   listDir(abs, rel) → entries
 *   editable(rel, mustExist) → {abs, rel}   (canWrite + isEditable + không symlink)
 *   saveText(rel, abs, text, {by})   (ghi nguyên tử + lưu bản cũ như trình sửa file)
 *   search(query) → {hits}
 *   appendLog(who, text)
 */
export function apiTools(deps, { label }) {
  async function list_dir({ path: p }) {
    const { abs, rel } = await deps.browsable(cleanRel(p ?? ''));
    const st = rel ? await fsp.stat(abs) : null;
    if (st && !st.isDirectory()) throw new Error('Không phải thư mục');
    const ents = await deps.listDir(abs, rel);
    const lines = ents.slice(0, 500).map((e) => (e.dir ? `${e.name}/` : `${e.name}  (${e.size} B)`));
    return `${rel || '(gốc Wishbench)'}:\n${lines.join('\n') || '(trống)'}${ents.length > 500 ? `\n… còn ${ents.length - 500} mục` : ''}`;
  }
  async function read_file({ path: p, offset, limit }) {
    const { abs, rel } = await deps.browsable(cleanRel(p));
    if (!rel) throw new Error('Cần đường dẫn file');
    const st = await fsp.stat(abs);
    if (!st.isFile()) throw new Error('Không phải file');
    if (/\.pdf$/i.test(rel)) throw new Error('API agent chưa đọc được PDF; dùng notes.md/meta.yaml hoặc nhờ người dùng chạy agent CLI');
    const fh = await fsp.open(abs, 'r');
    let buf;
    try { buf = Buffer.alloc(Math.min(st.size, 8 * 1024 * 1024)); await fh.read(buf, 0, buf.length, 0); } finally { await fh.close(); }
    if (!isTextBuf(buf)) throw new Error('File nhị phân, không đọc được');
    let text = buf.toString('utf8');
    const off = Number.isInteger(offset) && offset > 0 ? offset : 0;
    const lim = Number.isInteger(limit) && limit > 0 ? limit : null;
    if (off || lim) { const lines = text.split('\n'); text = lines.slice(off, lim ? off + lim : undefined).join('\n'); }
    let note = '';
    if (Buffer.byteLength(text) > MAX_READ) { text = Buffer.from(text).subarray(0, MAX_READ).toString('utf8').replace(/�$/, ''); note = `\n[… đã cắt ở 200 KB; đọc tiếp bằng offset/limit theo dòng]`; }
    else if (st.size > buf.length) note = '\n[… file lớn hơn 8 MB, chỉ đọc phần đầu]';
    return text + note;
  }
  async function search({ query }) {
    const q = str(query, 'query', 200).trim();
    if (q.length < 2) throw new Error('Từ khóa quá ngắn');
    const r = await deps.search(q);
    if (!r.hits.length) return 'Không thấy kết quả.';
    return r.hits.map((h) => (h.kind === 'text' ? `${h.path}:${h.line}: ${h.text}` : `${h.path} (khớp tên)`)).join('\n') + (r.truncated ? '\n[kết quả có thể chưa đủ]' : '');
  }
  async function write_file({ path: p, content }) {
    const rel0 = cleanRel(p);
    if (typeof content !== 'string') throw new Error('Thiếu content (chuỗi)');
    const text = content.normalize('NFC');
    if (Buffer.byteLength(text) > MAX_WRITE) throw new Error('Nội dung quá 1 MB');
    const { abs, rel } = await deps.editable(rel0, false);
    const old = await fsp.readFile(abs, 'utf8').catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e)));
    if (/^papers\/[^/]+\/notes\.md$/.test(rel)) {
      // Ghi chú của người dùng: chỉ thêm mục mới của agent ở cuối.
      const base = old ?? '';
      if (!text.startsWith(base)) throw new Error('notes.md của paper chỉ được thêm vào cuối: nội dung mới phải bắt đầu bằng toàn bộ nội dung cũ');
      const added = text.slice(base.length);
      if (!/^\s*## \d{4}-\d\d-\d\d · agent\s*\n/.test(added)) throw new Error('Phần thêm vào notes.md phải bắt đầu bằng dòng "## YYYY-MM-DD · agent"');
    }
    await fsp.mkdir(path.dirname(abs), { recursive: true });
    await deps.saveText(rel, abs, text, { by: label, create: old === null });
    return `Đã ${old === null ? 'tạo' : 'ghi'} ${rel} (${Buffer.byteLength(text)} B)`;
  }
  async function append_log({ text }) {
    const t = str(text, 'text', 1000).replace(/\s+/g, ' ').trim();
    if (!t) throw new Error('Nội dung trống');
    await deps.appendLog(label, t);
    return 'Đã ghi activity.log';
  }
  const impl = { list_dir, read_file, search, write_file, append_log };
  return {
    async run(name, input) {
      const fn = Object.hasOwn(impl, name) ? impl[name] : null;
      if (!fn) return { content: `Không có công cụ ${String(name).slice(0, 40)}`, isError: true };
      if (!input || typeof input !== 'object' || Array.isArray(input)) return { content: 'Tham số phải là object', isError: true };
      try { return { content: await fn(input), isError: false }; }
      catch (e) { return { content: String(e.message || e).slice(0, 500), isError: true }; }
    },
  };
}

const detailOf = (name, input) => {
  if (!input || typeof input !== 'object') return '';
  const v = input.path ?? input.query ?? input.text ?? '';
  return String(v).slice(0, 140);
};

// Không bao giờ để khóa lọt vào thông báo lỗi.
export function sanitize(msg, key) {
  let s = String(msg || '').slice(0, 600);
  if (key && key.length >= 6) s = s.split(key).join('***');
  return s.replace(/\b(sk-[A-Za-z0-9_-]{8})[A-Za-z0-9_-]+/g, '$1***');
}

// Gom text stream thành sự kiện ~250 ms một lần. Sự kiện đầu của một đoạn tạo bong bóng mới, sau đó delta: true nối vào.
function coalescer(emit) {
  let buf = '', open = false, timer = null;
  const flush = () => {
    clearTimeout(timer); timer = null;
    if (!buf) return;
    emit({ t: 'text', text: buf, ...(open ? { delta: true } : {}) });
    open = true; buf = '';
  };
  return {
    push(d) { buf += d; if (!timer) timer = setTimeout(flush, 250); },
    flush,
    close() { flush(); open = false; },
  };
}

// ---------- Anthropic ----------
async function runAnthropic({ provider, system, messages, signal, emit, tools, beforeCall, onUsage }) {
  // apiKey/authToken luôn truyền tường minh để SDK không tự lấy ANTHROPIC_API_KEY của máy chủ.
  const client = new Anthropic({ apiKey: provider.key || 'no-key', authToken: null, baseURL: provider.baseURL || undefined, maxRetries: 2 });
  const msgs = messages.map((m) => ({ role: m.role, content: m.text }));
  const usage = { input: 0, output: 0 };
  const texts = [], used = [];
  const tx = coalescer(emit);
  try {
    for (let i = 0; i < MAX_ITER; i++) {
      await beforeCall();
      const stream = client.messages.stream({ model: provider.model, max_tokens: MAX_TOKENS, system, tools: TOOLS, messages: msgs, thinking: { type: 'adaptive' } }, { signal });
      stream.on('text', (d) => tx.push(d));
      const message = await stream.finalMessage();
      tx.close();
      await onUsage(message.usage && Number.isFinite(message.usage.input_tokens) && Number.isFinite(message.usage.output_tokens) ? { input: message.usage.input_tokens, output: message.usage.output_tokens } : null, i + 1);
      usage.input += message.usage?.input_tokens || 0;
      usage.output += message.usage?.output_tokens || 0;
      for (const b of message.content) if (b.type === 'text' && b.text.trim()) texts.push(b.text);
      const calls = message.content.filter((b) => b.type === 'tool_use');
      const stop = message.stop_reason;
      if (stop === 'refusal') { emit({ t: 'error', text: 'Model từ chối yêu cầu này' }); break; }
      if (stop === 'pause_turn') { msgs.push({ role: 'assistant', content: message.content }); continue; }
      if (stop === 'max_tokens') {
        emit({ t: 'error', text: calls.length ? 'Câu trả lời bị cắt (max_tokens) giữa lúc gọi công cụ; không chạy công cụ dở dang' : 'Câu trả lời bị cắt (max_tokens)' });
        break;
      }
      if (stop !== 'tool_use' || !calls.length) break; // end_turn, stop_sequence
      // Trả nguyên message.content (có khối thinking phải gửi lại đúng như cũ).
      msgs.push({ role: 'assistant', content: message.content });
      const results = [];
      for (const c of calls) {
        const r = await tools.run(c.name, c.input);
        used.push(`${c.name} ${detailOf(c.name, c.input)}`.trim());
        emit({ t: 'tool', name: r.isError ? `${c.name} ✕` : c.name, detail: r.isError ? `${detailOf(c.name, c.input)}: ${r.content}`.slice(0, 220) : detailOf(c.name, c.input) });
        results.push({ type: 'tool_result', tool_use_id: c.id, content: r.content, ...(r.isError ? { is_error: true } : {}) });
      }
      msgs.push({ role: 'user', content: results });
      if (i === MAX_ITER - 1) emit({ t: 'error', text: `Dừng sau ${MAX_ITER} vòng gọi công cụ` });
    }
  } catch (e) {
    tx.close();
    if (signal.aborted || e instanceof Anthropic.APIUserAbortError) throw Object.assign(new Error('aborted'), { aborted: true });
    if (e instanceof Anthropic.APIError) {
      const m = e.error?.error?.message || e.message;
      throw new Error(sanitize(`API lỗi${e.status ? ` ${e.status}` : ''}: ${m}`, provider.key));
    }
    if (e.status === 402) throw e;
    throw new Error(sanitize(e.message, provider.key));
  }
  return { text: texts.join('\n\n'), used, usage };
}

// ---------- OpenAI-compatible (Chat Completions, không stream) ----------
async function openaiCall(provider, body, signal) {
  const r = await fetch(`${provider.baseURL.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST', signal, redirect: 'error',
    headers: { 'content-type': 'application/json', ...(provider.key ? { authorization: `Bearer ${provider.key}` } : {}) },
    body: JSON.stringify(body),
  });
  const raw = await r.text();
  let data = null;
  try { data = JSON.parse(raw); } catch {}
  if (!r.ok) throw new Error(sanitize(`API lỗi ${r.status}: ${data?.error?.message || raw.slice(0, 200) || r.statusText}`, provider.key));
  if (!data) throw new Error('API trả về không phải JSON');
  return data;
}
async function runOpenAI({ provider, system, messages, signal, emit, tools, beforeCall, onUsage }) {
  const msgs = [{ role: 'system', content: system }, ...messages.map((m) => ({ role: m.role, content: m.text }))];
  const fnTools = TOOLS.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }));
  const usage = { input: 0, output: 0 };
  const texts = [], used = [];
  try {
    for (let i = 0; i < MAX_ITER; i++) {
      await beforeCall();
      const data = await openaiCall(provider, { model: provider.model, messages: msgs, tools: fnTools, max_tokens: MAX_TOKENS }, signal);
      await onUsage(data.usage && Number.isFinite(data.usage.prompt_tokens) && Number.isFinite(data.usage.completion_tokens) ? { input: data.usage.prompt_tokens, output: data.usage.completion_tokens } : null, i + 1);
      usage.input += data.usage?.prompt_tokens || 0;
      usage.output += data.usage?.completion_tokens || 0;
      const choice = data.choices?.[0];
      const msg = choice?.message;
      if (!msg) throw new Error('API không trả về câu trả lời');
      const content = typeof msg.content === 'string' ? msg.content : '';
      if (content.trim()) { texts.push(content); emit({ t: 'text', text: content }); }
      const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls.filter((c) => c?.type === 'function' || c?.function) : [];
      if (choice.finish_reason === 'length') {
        emit({ t: 'error', text: calls.length ? 'Câu trả lời bị cắt (max_tokens) giữa lúc gọi công cụ; không chạy công cụ dở dang' : 'Câu trả lời bị cắt (max_tokens)' });
        break;
      }
      if (!calls.length) break;
      msgs.push({ role: 'assistant', content: content || null, tool_calls: calls });
      for (const c of calls) {
        const name = String(c.function?.name || '');
        let input = null, r;
        try { input = JSON.parse(c.function?.arguments || '{}'); } catch {}
        r = input ? await tools.run(name, input) : { content: 'Tham số không phải JSON hợp lệ', isError: true };
        used.push(`${name} ${detailOf(name, input)}`.trim());
        emit({ t: 'tool', name: r.isError ? `${name} ✕` : name, detail: r.isError ? `${detailOf(name, input)}: ${r.content}`.slice(0, 220) : detailOf(name, input) });
        msgs.push({ role: 'tool', tool_call_id: String(c.id || ''), content: r.isError ? `LỖI: ${r.content}` : r.content });
      }
      if (i === MAX_ITER - 1) emit({ t: 'error', text: `Dừng sau ${MAX_ITER} vòng gọi công cụ` });
    }
  } catch (e) {
    if (signal.aborted || e.name === 'AbortError') throw Object.assign(new Error('aborted'), { aborted: true });
    if (e.status === 402) throw e;
    throw new Error(sanitize(e.message, provider.key));
  }
  return { text: texts.join('\n\n'), used, usage };
}

/** Chạy một lượt. history: [{role:'user'|'assistant', text}], đã gồm tin mới ở cuối. */
export async function runApiAgent({ provider, system, history, signal, emit, deps, label, beforeCall = async () => {}, onUsage = async () => {} }) {
  const tools = apiTools(deps, { label });
  // Hai tin cùng vai liền nhau (lượt trước lỗi chẳng hạn) thì gộp lại để API nhận được.
  const messages = [];
  for (const m of history) {
    if (!m?.text || !['user', 'assistant'].includes(m.role)) continue;
    const last = messages.at(-1);
    if (last && last.role === m.role) last.text += `\n\n${m.text}`;
    else messages.push({ role: m.role, text: m.text });
  }
  while (messages.length && messages[0].role !== 'user') messages.shift();
  const fn = provider.kind === 'anthropic' ? runAnthropic : runOpenAI;
  return fn({ provider, system, messages, signal, emit, tools, beforeCall, onUsage });
}

/** "Kiểm tra": một request rất nhỏ (max_tokens 16). */
export async function testProvider(provider) {
  const signal = AbortSignal.timeout(30000);
  try {
    if (provider.kind === 'anthropic') {
      const client = new Anthropic({ apiKey: provider.key || 'no-key', authToken: null, baseURL: provider.baseURL || undefined, maxRetries: 0 });
      const m = await client.messages.create({ model: provider.model, max_tokens: 16, messages: [{ role: 'user', content: 'Reply with: OK' }] }, { signal });
      return { ok: true, message: `Kết nối được (${m.model || provider.model})` };
    }
    const d = await openaiCall(provider, { model: provider.model, max_tokens: 16, messages: [{ role: 'user', content: 'Reply with: OK' }] }, signal);
    return { ok: true, message: `Kết nối được (${d.model || provider.model})` };
  } catch (e) {
    const m = e instanceof Anthropic.APIError ? `API lỗi${e.status ? ` ${e.status}` : ''}: ${e.error?.error?.message || e.message}` : e.message;
    return { ok: false, message: sanitize(m, provider.key) };
  }
}

// Lịch sử trung lập giữa các nhà cung cấp, lưu trong file chat: tối đa 40 lượt / 200 KB.
export function trimHistory(h) {
  let out = h.slice(-40);
  while (out.length > 2 && Buffer.byteLength(JSON.stringify(out)) > 200 * 1024) out = out.slice(2);
  while (out.length && out[0].role !== 'user') out = out.slice(1);
  return out.map((m) => ({ role: m.role, text: String(m.text).slice(0, 60000) }));
}
