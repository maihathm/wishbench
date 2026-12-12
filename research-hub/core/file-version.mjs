import fs from 'node:fs/promises';

export function statVersion(st) {
  return `${st.ino}:${st.mtimeNs}:${st.ctimeNs}:${st.size}`;
}

export async function fileVersion(file) {
  const st = await fs.stat(file, { bigint: true }).catch(e => {
    if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e;
  });
  return st ? statVersion(st) : '';
}
