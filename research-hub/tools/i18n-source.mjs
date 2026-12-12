// Extract the strings that reach the UI from error constructors and activity writers.
import { parse } from 'acorn';
import fs from 'node:fs';
import path from 'node:path';

function* walk(node) {
  if (!node?.type) return;
  yield node;
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) for (const item of child) yield* walk(item);
    else if (child?.type) yield* walk(child);
  }
}

// Expand conditional wording so each possible message has an unambiguous translation.
// Number substitutions after expansion since some variants have fewer arguments.
function fragments(node, expand) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return [node.value];
  if (node?.type === 'ConditionalExpression') return [...fragments(node.consequent, expand), ...fragments(node.alternate, expand)];
  if (node?.type === 'LogicalExpression' && node.operator === '||') return [...fragments(node.left, expand), ...fragments(node.right, expand)];
  if (node?.type === 'BinaryExpression' && node.operator === '+') {
    return fragments(node.left, expand).flatMap(prefix => fragments(node.right, expand).map(end => prefix + end));
  }
  if (node?.type === 'TemplateLiteral') {
    let parts = [''];
    node.quasis.forEach((q, i) => {
      const args = expand && node.expressions[i] ? fragments(node.expressions[i], true) : ['\0'];
      parts = parts.flatMap(prefix => (i < node.expressions.length ? args : ['']).map(arg => prefix + q.value.cooked + arg));
    });
    return parts;
  }
  return ['\0'];
}

export function serverKeys(hub) {
  const keys = new Set();
  for (const dir of ['.', 'core', '../share-service', 'bin']) {
    for (const file of fs.readdirSync(path.join(hub, dir)).filter(f => dir === 'bin' ? f === 'mynas.mjs' : /\.m?js$/.test(f))) {
      const ast = parse(fs.readFileSync(path.join(hub, dir, file), 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
      for (const node of walk(ast)) {
        if (!['CallExpression', 'NewExpression'].includes(node.type)) continue;
        const name = node.callee.name ?? node.callee.property?.name;
        const args = node.arguments;
        const log = name === 'appendLog' || (file === 'research.js' && name === 'push' && node.callee.object.name === 'lines');
        let message;
        if (log) message = args[name === 'push' ? 0 : 1];
        else if (dir === 'bin') continue;
        else if (name === 'Error' || name === 'bad') message = args[0];
        else if (['err', 'httpError'].includes(name)) message = args[file === 'agent-accounts.mjs' ? 0 : 1];
        else continue;
        if (message?.callee?.name === 'sanitize') message = message.arguments[0];
        for (const fragment of fragments(message, log)) {
          if (!fragment.replaceAll('\0', '').trim()) continue;
          let count = 0;
          keys.add(fragment.replaceAll('\0', () => '{' + count++ + '}'));
        }
      }
    }
  }
  return keys;
}
