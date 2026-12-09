#!/usr/bin/env node
// Công cụ tải file cho agent (thay cho curl/wget).
// Dùng: node apps/tools/fetch-file.mjs <url> <đích trong papers/ hoặc inbox/>
// - Chỉ http(s) ra internet; chặn localhost, mạng nội bộ, Tailscale (để agent không gọi được Wishbench hay dịch vụ trong lab).
// - Chỉ ghi vào papers/ hoặc inbox/, tối đa 150 MB, không ghi đè file đã có.
import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';

const ROOT = path.resolve(import.meta.dirname, '../..');
const MAX = 150 * 1024 * 1024;
const [, , rawUrl, destArg] = process.argv;

function die(msg) { console.error(`fetch-file: ${msg}`); process.exit(1); }
if (!rawUrl || !destArg) die('dùng: node apps/tools/fetch-file.mjs <url> <papers/...|inbox/...>');

const dest = path.resolve(ROOT, destArg);
const okDir = ['papers', 'inbox'].some((d) => dest.startsWith(path.join(ROOT, d) + path.sep));
if (!okDir) die('chỉ được ghi vào papers/ hoặc inbox/');
if (fs.existsSync(dest)) die('file đích đã tồn tại, không ghi đè');

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return privateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('ff');
}

async function checkUrl(u) {
  let url;
  try { url = new URL(u); } catch { die('URL không hợp lệ'); }
  if (!['http:', 'https:'].includes(url.protocol)) die('chỉ hỗ trợ http(s)');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (/(^|\.)(localhost|local|internal|ts\.net)$/i.test(host)) die('không được tải từ máy nội bộ');
  const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
  if (!addrs.length || addrs.some(privateIp)) die('không được tải từ địa chỉ nội bộ');
  return url;
}

let url = await checkUrl(rawUrl);
let res;
for (let i = 0; i < 6; i++) {
  res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (research-hub fetch-file)' }, signal: AbortSignal.timeout(120000) });
  if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
    url = await checkUrl(new URL(res.headers.get('location'), url).toString());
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
