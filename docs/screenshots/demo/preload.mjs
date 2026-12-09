// Loaded into the Hub process with `node --import` by capture.mjs (never in normal use).
// Keeps screenshots free of machine details and keeps the demo off any live service:
//  - os.hostname() returns a demo name instead of the real host name;
//  - the Hub's built-in probe of the share service (127.0.0.1:8788) is redirected to the
//    demo share service started by capture.mjs; other local probes (e.g. :8080) fail fast.
import os from 'node:os';

os.hostname = () => process.env.DEMO_HOSTNAME || 'mynas-demo';

const SHARE_PORT = process.env.DEMO_SHARE_PORT;
const SELF_PORT = process.env.PORT;
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (local && url.port !== SELF_PORT && url.port !== SHARE_PORT) {
    if (url.port === '8788' && SHARE_PORT) { url.port = SHARE_PORT; return realFetch(url, init); }
    throw new TypeError(`demo: blocked ${url.host}`);
  }
  return realFetch(input, init);
};
