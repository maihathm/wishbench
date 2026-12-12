// The screenshot Hub sees only the throwaway services and fictional workstation.
import os from 'node:os';
import fs from 'node:fs/promises';

os.hostname = () => 'northstar-demo';
os.uptime = () => 12 * 86400;
os.loadavg = () => [1.6, 1.4, 1.2];
os.cpus = () => Array.from({ length: 16 }, () => ({ model: 'Demo CPU' }));
const read = fs.readFile.bind(fs);
fs.readFile = (file, ...args) => file === '/proc/meminfo'
  ? Promise.resolve('MemTotal: 67108864 kB\nMemAvailable: 46137344 kB\n')
  : read(file, ...args);
const statfs = fs.statfs.bind(fs);
fs.statfs = (file, ...args) => file === process.env.HUB_ROOT
  ? Promise.resolve({ blocks: 134217728, bavail: 83886080, bsize: 4096 })
  : statfs(file, ...args);

const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const url = new URL(input.url || input);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' ||
      ![process.env.PORT, process.env.DEMO_SHARE_PORT].includes(url.port)) {
    throw new TypeError('Demo service unavailable');
  }
  return realFetch(input, { ...init, redirect: 'error' });
};
