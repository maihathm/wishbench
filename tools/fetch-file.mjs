#!/usr/bin/env node
// Công cụ tải file cho agent (thay cho curl/wget).
// Dùng: node apps/tools/fetch-file.mjs <url> <đích trong papers/ hoặc inbox/>
// - Chỉ http(s) ra internet; chặn localhost, mạng nội bộ, Tailscale (để agent không gọi được Wishbench hay dịch vụ trong lab).
// - Chỉ ghi vào papers/ hoặc inbox/, tối đa 150 MB, không ghi đè file đã có.
import fs from 'node:fs';
import path from 'node:path';
import { publicHttpUrl } from '../research-hub/core/net-guard.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MAX = 150 * 1024 * 1024;
const [, , rawUrl, destArg] = process.argv;

function die(msg) { console.error(`fetch-file: ${msg}`); process.exit(1); }
if (!rawUrl || !destArg) die('dùng: node apps/tools/fetch-file.mjs <url> <papers/...|inbox/...>');

const dest = path.resolve(ROOT, destArg);
const okDir = ['papers', 'inbox'].some((d) => dest.startsWith(path.join(ROOT, d) + path.sep));
if (!okDir) die('chỉ được ghi vào papers/ hoặc inbox/');
if (fs.existsSync(dest)) die('file đích đã tồn tại, không ghi đè');

let url = await publicHttpUrl(rawUrl).catch(error => die(error.message));
let res;
for (let i = 0; i < 6; i++) {
  res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (research-hub fetch-file)' }, signal: AbortSignal.timeout(120000) });
  if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
    await res.body?.cancel();
    url = await publicHttpUrl(new URL(res.headers.get('location'), url)).catch(error => die(error.message));
    continue;
  }
  break;
}
if (!res.ok) die(`máy chủ trả về ${res.status}`);
if (Number(res.headers.get('content-length') || 0) > MAX) die('file quá lớn (>150 MB)');

fs.mkdirSync(path.dirname(dest), { recursive: true });
const tmp = `${dest}.part`;
const out = fs.createWriteStream(tmp, { flags: 'wx' });
let size = 0;
try {
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > MAX) throw new Error('file quá lớn (>150 MB)');
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
  }
  await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
  fs.renameSync(tmp, dest);
} catch (e) {
  out.destroy();
  fs.rmSync(tmp, { force: true });
  die(e.message);
}
const head = fs.readFileSync(dest).subarray(0, 5).toString();
console.log(`Đã tải ${(size / 1048576).toFixed(2)} MB -> ${path.relative(ROOT, dest)}${dest.endsWith('.pdf') && head !== '%PDF-' ? ' (CẢNH BÁO: không phải PDF)' : ''}`);
