#!/usr/bin/env node
// MCP server của Wishbench — tầng CUỐI, chỉ dùng khi agent không chạy được shell (app chat, máy khác).
// Cố ý chỉ có MỘT tool "mynas" nhận tham số dòng lệnh rồi gọi lại CLI mynas: định nghĩa tool ~150 token,
// thay vì hàng chục tool tốn hàng nghìn token mỗi lượt. Agent có shell thì gọi thẳng `mynas …`.
//   claude mcp add mynas -- node /đường/dẫn/apps/research-hub/bin/mynas-mcp.mjs
//   codex mcp add mynas -- node /đường/dẫn/apps/research-hub/bin/mynas-mcp.mjs
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';

const CLI = path.join(import.meta.dirname, 'mynas.mjs');
const send = (o) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
const TOOL = {
  name: 'mynas',
  description: 'Wishbench research workspace CLI. Pass argv, e.g. ["help"], ["context"], ["rejected"], ["search","liquid tau"], ["papers","--status","reading"], ["paper","2023-gu-mamba"], ["note","<slug>","text"], ["plugin","list"], ["plugin","run","radar","list"]. Start with ["help"].',
  inputSchema: { type: 'object', properties: { args: { type: 'array', items: { type: 'string' } } }, required: ['args'] },
};
function run(args) {
  return new Promise((ok) => {
    const p = spawn(process.execPath, [CLI, ...args.map(String).slice(0, 40)], { env: { ...process.env, MYNAS_AGENT: process.env.MYNAS_AGENT || 'mcp' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const t = setTimeout(() => p.kill(), 120000);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => { clearTimeout(t); const text = (out + (err ? `\n${err}` : '')).slice(0, 20000); ok({ text: text || '(không có kết quả)', isError: code !== 0 }); });
  });
}
readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.method === 'initialize') return send({ id: m.id, result: { protocolVersion: m.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'mynas', version: '0.1.0' } } });
  if (m.method === 'tools/list') return send({ id: m.id, result: { tools: [TOOL] } });
  if (m.method === 'tools/call') {
    if (m.params?.name !== 'mynas') return send({ id: m.id, error: { code: -32602, message: 'Unknown tool' } });
    const r = await run(Array.isArray(m.params.arguments?.args) ? m.params.arguments.args : ['help']);
    return send({ id: m.id, result: { content: [{ type: 'text', text: r.text }], isError: r.isError } });
  }
  if (m.method === 'ping') return send({ id: m.id, result: {} });
  if (m.id !== undefined && !String(m.method || '').startsWith('notifications/')) send({ id: m.id, error: { code: -32601, message: 'Method not found' } });
});
