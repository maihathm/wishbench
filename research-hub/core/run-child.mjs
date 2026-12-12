// Losing the IPC pipe also stops a live agent if the Hub itself was killed.
import { spawn, execFile } from 'node:child_process';
import path from 'node:path';

const [cmd, ...args] = process.argv.slice(2);
const windows = process.platform === 'win32';
const child = spawn(cmd, args, { stdio: 'inherit', windowsHide: true, detached: !windows });
let stopping = false, timer;

function signalGroup(signal) {
  try { process.kill(-child.pid, signal); return true; }
  catch (e) { if (e.code !== 'ESRCH') throw e; return false; }
}
function stop() {
  if (stopping || !child.pid) return;
  stopping = true;
  if (windows) execFile(path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true }, () => {});
  else if (signalGroup('SIGTERM')) timer = setTimeout(() => signalGroup('SIGKILL'), 3000);
}
process.on('disconnect', stop);
process.on('message', msg => { if (msg === 'stop') stop(); });
process.on('SIGTERM', stop);
child.on('error', e => { process.stderr.write(e.message + '\n'); });
child.on('close', code => {
  stopping = true;
  if (timer && !signalGroup(0)) clearTimeout(timer);
  if (process.connected) process.disconnect();
  process.exitCode = code ?? 1;
});
