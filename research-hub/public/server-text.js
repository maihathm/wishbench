// Stored messages contain interpolated values. Prefer the most specific wording,
// e.g. "Xong việc: {0} (lỗi)" before "Xong việc: {0}".
const patternCache = new WeakMap();

function compilePatterns(dictionary) {
  const patterns = [];
  for (const key of Object.keys(dictionary)) {
    const parts = key.split(/\{\d+\}/);
    if (parts.length === 1) continue;
    const anchor = parts.reduce((longest, part) => part.length > longest.length ? part : longest, '');
    if (!anchor) continue;
    const order = [...key.matchAll(/\{(\d+)\}/g)].map(match => Number(match[1]));
    const source = parts.map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*?)');
    patterns.push({ key, order, anchor, regex: new RegExp('^' + source + '$'), specificity: parts.join('').length });
  }
  return patterns.sort((a, b) => b.specificity - a.specificity);
}

export function serverTranslator(dictionary, translate) {
  return function trServer(msg) {
    if (!msg || !dictionary || typeof msg !== 'string') return msg;
    if (typeof dictionary[msg] === 'string') return dictionary[msg];
    if (!patternCache.has(dictionary)) patternCache.set(dictionary, compilePatterns(dictionary));
    for (const { key, order, anchor, regex } of patternCache.get(dictionary)) {
      if (!msg.includes(anchor)) continue;
      const match = regex.exec(msg);
      if (match) {
        const vars = [];
        order.forEach((index, i) => { vars[index] = trServer(match[i + 1]); });
        return translate(key, vars);
      }
    }
    return msg;
  };
}
