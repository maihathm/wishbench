// These are lexical observations about the reviewed files. They do not establish what the code will do.
export function inlineScripts(html) {
  const markup = html.replace(/<!--[\s\S]*?-->/g, '');
  return /<script\b(?![^>]*\s+src\s*=)[^>]*>\s*[^<\s]/i.test(markup) || /\son[a-z]+\s*=/i.test(markup);
}

export function reviewFacts(files, manifest) {
  const code = files.filter(f => /\.(?:[cm]?js|html?)$/i.test(f.path)).map(f => f.text || '').join('\n');
  return {
    fetch: /\bfetch\s*\(/.test(code), evaluate: /\b(?:eval|new\s+Function)\s*\(/.test(code),
    dynamicImport: /\bimport\s*\(/.test(code),
    noTests: !/(?:^|[,;{}\n])\s*(?:async\s+)?test\s*[:(]/.test(files.find(f => f.path === manifest?.server)?.text || ''),
    inline: inlineScripts(files.find(f => f.path === manifest?.ui)?.text || ''),
  };
}
