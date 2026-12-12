// Tìm kiếm toàn văn trong Wishbench, dùng chung cho CLI (mynas search), Hub (bảng lệnh Ctrl+K) và MCP.
// Không dấu, không phân biệt hoa thường: "dau" khớp "đấu". Nhiều từ = phải có đủ các từ (AND).
// Không bao giờ đọc private/, .share/, apps/, file ẩn, symlink.
import { Worker } from 'node:worker_threads';
export { fold, SEARCH_ROOTS } from './search-index.mjs';

let worker;
let sequence = 0;
const pending = new Map();

// Blocking filesystem calls stay off the Hub event loop. Reuse the index between
// requests, but allow one-shot CLI clients to exit once their results arrive.
export function search(root, query, options) {
  if (!worker) {
    const current = new Worker(new URL('./search-worker.mjs', import.meta.url), { execArgv: [] });
    worker = current;
    worker.on('message', ({ id, result, error }) => {
      const request = pending.get(id);
      pending.delete(id);
      if (!pending.size) worker.unref();
      if (error) request.reject(error);
      else request.resolve(result);
    });
    const stopped = error => {
      if (worker !== current) return;
      for (const request of pending.values()) request.reject(error);
      pending.clear();
      worker = undefined;
    };
    worker.on('error', stopped);
    worker.on('exit', code => stopped(new Error(`Search worker exited (${code})`)));
    worker.unref();
  }
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const deadline = Date.now() + (options?.budgetMs ?? 2500);
    worker.postMessage({ id, root, query, deadline, options });
    worker.ref();
    pending.set(id, { resolve, reject });
  });
}
