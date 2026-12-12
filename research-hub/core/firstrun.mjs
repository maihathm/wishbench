import fs from 'node:fs/promises';
import path from 'node:path';

// Once the workspace exceeds the onboarding threshold, stop looking for notes.
export async function starterNoteCount(dir, paperNotes, otherItems) {
  // The installer seeds one paper, three annotations and a welcome note.
  const limit = 5 - otherItems;
  let count = paperNotes;
  if (count > limit) return null;
  async function visit(folder) {
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) await visit(path.join(folder, entry.name));
      else if (entry.isFile() && /\.(md|markdown|txt)$/i.test(entry.name)) count++;
      if (count > limit) break;
    }
  }
  try {
    if ((await fs.lstat(dir)).isDirectory()) await visit(dir);
  } catch (error) {
    if (error.code !== 'ENOENT') return null;
  }
  return count <= limit ? count : null;
}
