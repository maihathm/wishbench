import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);

// Chạy đúng lệnh hook trong .agents/hooks.json với một yêu cầu đọc private/; phải nhận "deny".
// Nếu hook hỏng (đổi node, sửa file), agy sẽ chạy không có guard, nên chặn luôn.
export async function agyGuardOk(root) {
  try {
    const hooks = JSON.parse(await fsp.readFile(path.join(root, '.agents', 'hooks.json'), 'utf8'));
    const command = hooks['mynas-hub-guard'].PreToolUse[0].hooks[0].command;
    // hooks.json nằm trong workspace (agent có thể ghi được): chỉ chạy đúng "node <agy-guard.mjs của Hub>", không qua shell.
    // Vẫn chạy bằng đúng node ghi ở đó: node sai đường dẫn thì hook thật của agy cũng hỏng.
    const m = /^\s*(?:"([^"]+)"|([^\s"]+))\s+(?:"([^"]+)"|([^\s"]+))\s*$/.exec(command);
    const node = m && (m[1] || m[2]), guard = m && path.resolve(root, '.agents', m[3] || m[4]);
    if (!m || !/^node(\.exe)?$/i.test(path.basename(node)) || (node !== path.basename(node) && (!path.isAbsolute(node) || path.resolve(node).startsWith(root + path.sep)))) return false;
    if (await fsp.realpath(guard) !== await fsp.realpath(path.join(import.meta.dirname, '../../tools/agy-guard.mjs'))) return false;
    const input = JSON.stringify({ toolCall: { name: 'read_file', args: { Path: path.join(root, 'private', 'x') } }, cwd: root });
    const result = execFileP(node, [guard], { env: { ...process.env, MYNAS_HUB: '1' }, cwd: path.join(root, '.agents'), timeout: 10000, windowsHide: true });
    result.child.stdin.on('error', () => {}); // The child can exit before reading stdin.
    result.child.stdin.end(input);
    return JSON.parse((await result).stdout).decision === 'deny';
  } catch { return false; }
}
