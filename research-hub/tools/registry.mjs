#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { hashDir, validateManifest } from '../core/plugins.mjs';
import { normalizeEntry, safeRel } from '../core/market.mjs';

// Read git objects so unstaged files and the current branch cannot change a release entry.
export async function registryEntries(checkout, revision, repo) {
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { maxBuffer: 4 * 1024 * 1024 });
  const commit = git('rev-parse', '--verify', '--end-of-options', revision + '^{commit}').toString().trim();
  if (!repo) {
    const url = git('config', '--local', '--get', 'remote.origin.url').toString().trim();
    repo = /^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+)$/.exec(url)?.[1]?.replace(/\.git$/, '');
  }
  if (!repo) throw new Error('Supply a GitHub owner/repository as the third argument.');
  const tree = git('ls-tree', '-rz', commit).toString().split('\0').filter(Boolean).map(row => {
    const tab = row.indexOf('\t');
    const [mode, type, oid] = row.slice(0, tab).split(' ');
    return { mode, type, oid, name: row.slice(tab + 1) };
  });
  const manifests = tree.filter(f => path.posix.basename(f.name) === 'plugin.json');
  if (!manifests.length) throw new Error('No plugin.json in commit.');
  const entries = [];
  for (const manifest of manifests) {
    const prefix = manifest.name.slice(0, -'plugin.json'.length);
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wb-registry-'));
    try {
      const files = [], names = new Set();
      let total = 0;
      for (const file of tree.filter(f => f.name.startsWith(prefix))) {
        const rel = file.name.slice(prefix.length);
        if (file.type !== 'blob' || !/^100(644|755)$/.test(file.mode) || !safeRel(rel)) throw new Error('Unsupported file: ' + file.name);
        if (rel.split('/').some(x => x.startsWith('.')) || rel === 'data' || rel.startsWith('data/')) continue;
        if (names.has(rel.toLowerCase())) throw new Error('Duplicate file path: ' + file.name);
        names.add(rel.toLowerCase());
        const bytes = git('cat-file', 'blob', file.oid);
        files.push(rel);
        total += bytes.length;
        if (files.length > 200 || total > 2 * 1024 * 1024) throw new Error('Package exceeds market limits.');
        const dest = path.join(tmp, rel);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, bytes, { flag: 'wx' });
      }
      const m = JSON.parse(await fs.readFile(path.join(tmp, 'plugin.json'), 'utf8'));
      const errors = validateManifest(m, prefix ? path.posix.basename(prefix) : undefined, files);
      if (errors.length) throw new Error(manifest.name + ': ' + errors.join(', '));
      const entry = { id: m.id, name: m.name, description: m.description || '', author: repo.split('/')[0], repo, commit, path: prefix.replace(/\/$/, ''), version: m.version || '', permissions: m.permissions || [], sha256: await hashDir(tmp) };
      if (m.i18n) entry.i18n = m.i18n;
      if (!normalizeEntry(entry) || entries.some(e => e.id === m.id)) throw new Error('Invalid registry entry: ' + m.id);
      entries.push(entry);
    } finally { await fs.rm(tmp, { recursive: true, force: true }); }
  }
  return entries;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [checkout, revision, repo] = process.argv.slice(2);
  if (!checkout || !revision) throw new Error('node tools/registry.mjs <checkout> <commit> [owner/repository]');
  console.log(JSON.stringify({ version: 1, plugins: await registryEntries(checkout, revision, repo) }, null, 2));
}
