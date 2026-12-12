import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { announceResults } from '../public/accessibility.js';

test('refreshing an identical count does not repeat the live announcement', () => {
  let writes = 0, content = '';
  const region = {
    get textContent() { return content; },
    set textContent(value) { writes++; content = value; },
  };
  const translate = (source, [count]) => source.replace('{0}', count);
  for (const count of [2, 2, 0]) announceResults(region, count, translate);
  assert.equal(writes, 2);
  assert.equal(content, '0 kết quả');
});

function luminance(hex) {
  const channels = hex.slice(1).match(/../g).map(pair => parseInt(pair, 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function contrast(a, b) {
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (hi + 0.05) / (lo + 0.05);
}

test('small secondary text and links contrast with workspace surfaces in both themes', () => {
  const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  for (const selector of [':root {', ':root[data-theme="dark"] {', ':root:not([data-theme="light"]) {']) {
    const block = css.split(selector)[1].split('}')[0];
    const palette = Object.fromEntries([...block.matchAll(/--([\w-]+): (#[\da-f]{6})/gi)].map(([, key, value]) => [key, value]));
    for (const fg of ['muted', 'faint', 'accent']) {
      for (const bg of ['bg', 'surface', 'surface-2']) {
        assert(contrast(palette[fg], palette[bg]) >= 4.5, `${selector} ${fg} on ${bg}`);
      }
    }
  }
});

test('custom accent text meets 4.5:1 around the black/white threshold', () => {
  const properties = new Map();
  const context = { window: {}, document: { documentElement: {
    setAttribute() {}, removeAttribute() {}, style: { setProperty: (k, v) => properties.set(k, v), removeProperty() {} },
  } } };
  vm.runInNewContext(fs.readFileSync(new URL('../public/boot.js', import.meta.url), 'utf8'), context);
  for (const accent of ['#757575', '#767676', '#777777', '#797979', '#ffffff', '#000000']) {
    context.window.hubApplyPrefs({ accent });
    assert(contrast(accent, properties.get('--on-accent-custom')) >= 4.5, accent);
  }
});
