function keyBase(c) { const first = String(c.authors?.[0] || 'paper'); const a = (first.includes(',') ? first.split(',')[0] : first.split(/\s+/).pop()).replace(/[^A-Za-z0-9]/g, '').toLowerCase() || 'paper'; return `${a}${c.year || 'nd'}`; }
export function bibKey(c, used = new Set(), nextSuffix) {
  const base = keyBase(c);
  let key = base;
  let suffix = nextSuffix?.get(base) ?? 2;
  while (used.has(key)) key = base + suffix++;
  used.add(key);
  nextSuffix?.set(base, suffix);
  return key;
}
function bibValue(v) { return `{${String(v || '').replace(/([{}])/g, '\\$1')}}`; }
export function writeBibtex(citations) {
  const used = new Set(), nextSuffix = new Map();
  return (citations || []).map((c) => {
    const key = bibKey(c, used, nextSuffix), fields = [['title', c.title], ['author', (c.authors || []).join(' and ')], ['year', c.year], ['journal', c.venue], ['doi', c.doi], ['eprint', c.arxiv], ['url', c.url], ['abstract', c.abstract]];
    return `@article{${key},\n${fields.filter(([, v]) => v !== undefined && v !== null && String(v).trim()).map(([n, v]) => `  ${n} = ${bibValue(v)}`).join(',\n')}\n}`;
  }).join('\n\n') + ((citations || []).length ? '\n' : '');
}
