// The IPC pipe closes even when the Hub is killed before it can run a shutdown hook.
import { spawn, execFile } from 'node:child_process';

const [cmd, ...args] = process.argv.slice(2);
const windows = process.platform === 'win32';
const child = spawn(cmd, args, { stdio: 'inherit', windowsHide: true, detached: !windows });
let timer;
function stop(force = false) {
  if (!child.pid) return;
  if (windows) execFile('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => {});
  else {
    try { process.kill(-child.pid, force ? 'SIGKILL' : 'SIGTERM'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
    if (!force && !timer) timer = setTimeout(() => stop(true), 1000);
  }
}
process.on('disconnect', () => stop());
process.on('message', msg => { if (msg === 'stop') stop(); });
process.on('SIGTERM', () => stop());
child.on('error', e => { process.stderr.write(e.message + '\n'); });
child.on('close', code => {
  clearTimeout(timer);
  if (process.connected) process.disconnect();
  process.exitCode = code ?? 1;
});
