#!/usr/bin/env node
// Kiểm tra từ điển giao diện public/i18n/<lang>.json.
// Chuỗi nguồn (key) là tiếng Việt trong public/*.js (__("…")) và thông báo lỗi của server.
// Báo: key public/*.js dùng mà en.json thiếu; ngôn ngữ khác thiếu/thừa key so với en; chỗ chèn {0} hay thẻ HTML lệch;
// key trong en.json không còn thấy ở mã nguồn (có thể bỏ). Thoát mã 1 nếu có lỗi (không tính key thừa).
// Dùng: node tools/i18n-check.mjs [--unused]
import { serverKeys } from './i18n-source.mjs';
import { TYPES } from '../memory.js';
import fs from 'node:fs';
import path from 'node:path';

const HUB = path.resolve(import.meta.dirname, '..');
const DIR = path.join(HUB, 'public/i18n');
const app = fs.readdirSync(path.join(HUB, 'public')).filter((file) => file.endsWith('.js'))
  .map((file) => fs.readFileSync(path.join(HUB, 'public', file), 'utf8'))
  .concat(['server.js', 'diff.js', 'versions.js'].map(f => fs.readFileSync(path.join(HUB, '../share-service', f), 'utf8'))).join('\n');
const used = new Set([...serverKeys(HUB), ...Object.values(TYPES)]);
for (const m of app.matchAll(/__\(("(?:[^"\\]|\\.)*")/g)) used.add(JSON.parse(m[1]));
for (const m of app.matchAll(/__\('((?:[^'\\]|\\.)*)'/g)) used.add(m[1].replace(/\\'/g, "'"));
// Chữ tĩnh trong index.html được dịch lúc chạy.
for (const m of fs.readFileSync(path.join(HUB, 'public/index.html'), 'utf8').matchAll(/(?:data-nav="\w+"|class="navlabel"|id="palBtn"[^>]*)>([^<]+)<|title="([^"]+)"/g)) used.add((m[1] || m[2]).trim());

const serverSrc = ['server.js', 'publish.js', 'research.js', ...fs.readdirSync(path.join(HUB, 'core')).map((f) => `core/${f}`)]
  .filter((f) => fs.existsSync(path.join(HUB, f))).map((f) => fs.readFileSync(path.join(HUB, f), 'utf8')).join('\n');
const inServer = (k) => k.split(/\{\d+\}/).filter((x) => x.trim().length > 2).every((part) => serverSrc.includes(part));

const load = (l) => JSON.parse(fs.readFileSync(path.join(DIR, `${l}.json`), 'utf8'));
const en = load('en');
const langs = [...new Set(['en', 'es', 'ja', 'ko', 'zh-CN', ...fs.readdirSync(DIR)
  .filter(file => file.endsWith('.json') && file !== 'vi.json').map(file => file.slice(0, -5))])];
const ph = (s) => (typeof s === 'string' ? s : JSON.stringify(s)).match(/\{\d+\}/g)?.sort().join() || '';
const tags = (s) => (typeof s === 'string' ? s : '').match(/<\/?[a-zA-Z0-9]+/g)?.sort().join() || '';
let errors = 0;
const err = (m) => { errors++; console.log('✗', m); };

for (const k of used) if (!Object.hasOwn(en, k)) err(`en.json thiếu key trong mã nguồn: ${JSON.stringify(k).slice(0, 100)}`);
for (const l of langs.filter((x) => x !== 'en')) {
  const d = load(l);
  for (const k of Object.keys(en)) if (!Object.hasOwn(d, k)) err(`${l}.json thiếu: ${JSON.stringify(k).slice(0, 80)}`);
  for (const k of Object.keys(d)) if (!Object.hasOwn(en, k)) err(`${l}.json thừa (không có trong en): ${JSON.stringify(k).slice(0, 80)}`);
}
for (const l of langs) {
  const d = load(l);
  for (const [k, v] of Object.entries(d)) {
    const vals = v && typeof v === 'object' ? Object.values(v) : [v];
    for (const x of vals) {
      if (typeof x !== 'string' || /[ăâđêôơưàèìòùỳãẽĩõũýạ-ỹ]/iu.test(x.normalize('NFC'))) err(`${l}: Vietnamese text or invalid value for ${JSON.stringify(k)}`);
      if (ph(k) !== ph(x)) err(`${l}: chỗ chèn lệch ở ${JSON.stringify(k).slice(0, 60)}`);
      if (tags(k) !== tags(x)) err(`${l}: thẻ HTML lệch ở ${JSON.stringify(k).slice(0, 60)}`);
    }
  }
}
const unused = Object.keys(en).filter((k) => !used.has(k) && !inServer(k));
console.log(`${langs.length} ngôn ngữ, ${Object.keys(en).length} key, mã nguồn dùng ${used.size}, có thể bỏ ${unused.length}`);
if (process.argv.includes('--unused')) unused.forEach((k) => console.log('  ·', JSON.stringify(k).slice(0, 100)));
console.log(errors ? `${errors} lỗi` : 'OK');
process.exit(errors ? 1 : 0);
