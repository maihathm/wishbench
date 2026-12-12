// Share pages use the Hub's dictionaries without requiring a Hub connection.
import { readFileSync } from 'node:fs';

const languages = ['en', 'vi', 'zh-CN', 'ja', 'ko', 'es'];
const locales = new Map();

export function visitorI18n(header = '') {
  const ranges = new Map();
  const value = Array.isArray(header) ? header.join(',') : String(header || '');
  for (const [order, part] of value.toLowerCase().split(',').entries()) {
    const m = /^([a-z]{1,8}(?:-[a-z0-9]{1,8})*|\*)(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/.exec(part.trim());
    if (!m) continue;
    const base = m[1].split('-')[0], weight = Number(m[2] ?? 1);
    if (!ranges.has(base) || ranges.get(base).weight < weight) ranges.set(base, { weight, order });
  }
  const ranked = languages.map(lang => {
    const range = ranges.get(lang.split('-')[0]) ?? ranges.get('*');
    return { lang, ...range };
  }).filter(r => r.weight > 0).sort((a, b) => b.weight - a.weight || a.order - b.order);
  const lang = ranked[0]?.lang ?? 'en';
  if (locales.has(lang)) return locales.get(lang);
  const file = new URL(`../research-hub/public/i18n/${lang}.json`, import.meta.url);
  const dict = lang === 'vi' ? null : JSON.parse(readFileSync(file, 'utf8'));
  const plural = new Intl.PluralRules(lang);
  function __(key, vars) {
    let text = dict && Object.hasOwn(dict, key) ? dict[key] : key;
    if (typeof text === 'object') text = text[plural.select(Number(vars?.[0]))] ?? text.other;
    return vars ? text.replace(/\{(\d+)\}/g, (match, i) => vars[i] ?? match) : text;
  }
  const locale = { lang, dictionary: dict, __ };
  locales.set(lang, locale);
  return locale;
}
