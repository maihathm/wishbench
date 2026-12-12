import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function tempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.promises.rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}
