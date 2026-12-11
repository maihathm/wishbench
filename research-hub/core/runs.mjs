import fs from 'node:fs/promises';
import { StringDecoder } from 'node:string_decoder';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

const problem = (status, message) => Object.assign(new Error(message), { status });

export function reserveRun(running, id, job, max) {
  if (running.has(id)) throw problem(409, 'Agent đang làm việc trong cuộc trò chuyện này');
  if ((job.rehearse && running.size) || [...running.values()].some(r => r.rehearse))
    throw problem(409, 'Diễn tập cần chạy riêng. Hãy đợi lượt hiện tại kết thúc.');
  if (running.size >= max) throw problem(429, 'Đang có quá nhiều việc chạy cùng lúc, thử lại sau');
  for (const other of running.values()) { other.overlap = true; job.overlap = true; }
  running.set(id, job);
}

export function devPrompt(mode) {
  return mode === 'dev' ? '[Chế độ DEV (chủ Hub đã bật): được sửa mã trong apps/, chạy test (node, npm test), và báo kết quả để chủ Hub xem lại. Không commit, không push, không đọc private/ hay .share/. Ghi rõ đã đổi gì.]\n\n' : '';
}

export function claudeResultError(result, job) {
  if (result.is_error === true || /^error(?:_|$)/.test(result.subtype || ''))
    return { t: 'error', text: result.result || result.subtype || 'Agent báo lỗi' };
  if (result.is_error === false || result.subtype === 'success') job.quotaRejected = false;
}

export function turnError(events, { requireIdle = false } = {}) {
  const turn = events.slice(events.findLastIndex(e => e.t === 'user') + 1);
  const error = turn.findLast(e => e.t === 'error');
  if (error || !requireIdle) return error;
  const terminal = turn.findLast(e => e.t === 'state');
  if (terminal?.state === 'idle' && (!terminal.outcome || terminal.outcome === 'success')) return;
  return { text: 'Lượt chạy chưa hoàn tất' };
}

export function messageText(raw) {
  const text = String(raw ?? '').trim();
  if (text.length > 20000) throw problem(400, 'Tin nhắn vượt quá 20.000 ký tự');
  return text;
}

export function parseEvents(text) {
  const events = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    try {
      const ev = JSON.parse(line);
      if (ev && typeof ev.t === 'string') events.push({ ...ev, n: events.length });
    } catch { /* A partial record is retained on disk for inspection. */ }
  }
  return events;
}

export function jsonLines(onLine) {
  const decoder = new StringDecoder('utf8');
  let pending = '';
  return {
    write(chunk) {
      const lines = (pending + (typeof chunk === 'string' ? chunk : decoder.write(chunk))).split('\n');
      pending = lines.pop();
      for (const line of lines) this.parse(line);
    },
    parse(line) {
      let obj;
      try { obj = JSON.parse(line); } catch { return; }
      if (obj && typeof obj === 'object') onLine(obj);
    },
    end() { this.parse(pending + decoder.end()); pending = ''; },
  };
}

// Track writes already in flight when rehearsal starts, as well as new writes.
// During the short stash operation Hub writers wait until the file moves finish.
export function workspaceWrites(root, roots) {
  let rehearsal, barrier;
  const pending = new Set();
  const agent = new AsyncLocalStorage();
  function track(paths) {
    for (const abs of paths) {
      const rel = path.relative(root, abs).split(path.sep).join('/');
      if (rel && !rel.startsWith('../') && !path.isAbsolute(rel)) rehearsal?.add(rel);
    }
  }
  const io = Object.create(fs);
  for (const [op, indexes] of Object.entries({ writeFile: [0], appendFile: [0], rename: [0, 1], link: [1], copyFile: [1], cp: [1], rm: [0], unlink: [0] })) {
    io[op] = async (...args) => {
      if (agent.getStore()) return fs[op](...args);
      const paths = indexes.map(i => args[i]).filter(p => !roots || roots.includes(path.relative(root, p).split(path.sep)[0]));
      if (!paths.length) return fs[op](...args);
      if (barrier) await barrier;
      pending.add(paths);
      track(paths);
      try { return await fs[op](...args); } finally { pending.delete(paths); }
    };
  }
  return {
    io,
    asAgent: fn => agent.run(true, fn),
    start() { rehearsal = new Set(); for (const paths of pending) track(paths); },
    stop() { rehearsal = null; },
    touched(rel) {
      for (let p = rel; p && p !== '.'; p = path.posix.dirname(p)) if (rehearsal?.has(p)) return true;
      return false;
    },
    async stash(fn) {
      let release;
      barrier = new Promise(resolve => { release = resolve; });
      try { return await fn(); } finally { barrier = null; release(); }
    },
  };
}
