import { createInterface } from 'node:readline';

export async function listeningUrl(child) {
  const lines = createInterface({ input: child.stdout, signal: AbortSignal.timeout(10000) });
  try {
    for await (const line of lines) {
      const match = /^(?:Wishbench|Share service): (http:\/\/127\.0\.0\.1:\d+) /.exec(line);
      if (match) return match[1];
    }
    throw new Error('Service did not announce its listening address');
  } finally {
    lines.close();
    child.stdout.resume();
  }
}
