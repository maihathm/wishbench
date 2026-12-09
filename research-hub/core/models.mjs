// Chọn model theo từng cuộc chat: gợi ý model cho mỗi loại agent, kiểm tra chuỗi model/effort, và cờ CLI tương ứng.
// Model luôn được truyền thành MỘT phần tử argv riêng (spawn không qua shell), nên chỉ cần chặn ký tự lạ.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { spawnable } from './platform.mjs';

export const MODEL_RE = /^[A-Za-z0-9._:/@-]{1,80}$/;
// Mức effort mỗi CLI nhận (claude --help, agy --help; codex: model_reasoning_effort).
export const EFFORTS = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  codex: ['low', 'medium', 'high'],
  agy: ['none', 'low', 'medium', 'high', 'xhigh', 'max'],
  api: [],
};
const CLAUDE_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' },
  { id: 'opus', label: 'opus (bản mới nhất)' },
  { id: 'sonnet', label: 'sonnet (bản mới nhất)' },
  { id: 'haiku', label: 'haiku (bản mới nhất)' },
];

const bad = (m) => Object.assign(new Error(m), { status: 400 });

/** '' / null → null; chuỗi hợp lệ → chuỗi; còn lại ném lỗi 400. */
export function checkModel(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim();
  if (!MODEL_RE.test(s)) throw bad('Tên model không hợp lệ (1–80 ký tự: chữ, số, . _ : / @ -)');
  return s;
}
export function checkEffort(kind, v) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim();
  if (!(EFFORTS[kind] || []).includes(s)) throw bad(`Mức effort không hợp lệ cho agent này${EFFORTS[kind]?.length ? ` (${EFFORTS[kind].join(', ')})` : ''}`);
  return s;
}

// Loại agent từ id: claude, claude@x → claude; codex@x → codex; agy; api:<id> → api.
export function agentKind(agent) {
  const a = String(agent || '');
  if (a.startsWith('api:')) return 'api';
  return a.split('@')[0];
}

/** Cờ thêm vào lệnh CLI. Trả về mảng argv (không bao giờ ghép chuỗi). */
export function modelArgs(kind, model, effort) {
  const out = [];
  if (kind === 'claude') {
    if (model) out.push('--model', model);
    if (effort) out.push('--effort', effort);
  } else if (kind === 'codex') {
    if (model) out.push('-m', model);
    if (effort) out.push('-c', `model_reasoning_effort=${effort}`);
  } else if (kind === 'agy') {
    if (model) out.push('--model', model);
    if (effort) out.push('--effort', effort);
  }
  return out;
}

const cache = new Map(); // key -> { at, v }
const TTL = 10 * 60e3;
async function cached(key, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.v;
  const v = await fn();
  cache.set(key, { at: Date.now(), v });
  return v;
}

// Codex ghi danh sách model nó lấy được vào $CODEX_HOME/models_cache.json; chỉ lấy slug, tên, mức effort.
function codexModels(home) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(home, 'models_cache.json'), 'utf8'));
    return (Array.isArray(j.models) ? j.models : []).filter((m) => typeof m?.slug === 'string' && MODEL_RE.test(m.slug)).slice(0, 40).map((m) => ({
      id: m.slug, label: typeof m.display_name === 'string' ? m.display_name.slice(0, 60) : m.slug,
      efforts: Array.isArray(m.supported_reasoning_levels) ? m.supported_reasoning_levels.map((x) => x?.effort).filter((x) => EFFORTS.codex.includes(x)) : undefined,
    }));
  } catch { return []; }
}

// `agy models`: không rõ định dạng (và cần đăng nhập), nên đọc từng dòng, lấy chữ đầu trông giống tên model.
export function parseAgyModels(text) {
  const out = [];
  for (const raw of String(text || '').replace(/\x1b\[[0-9;]*m/g, '').split('\n')) {
    const line = raw.trim().replace(/^[-*•>\s]+/, '').replace(/^\d+[.)]\s+/, '');
    if (!line || /^(fetching|error|available|usage|please|models?:?$|name\b|id\b)/i.test(line)) continue;
    const tok = line.split(/[\s|,(]+/)[0].replace(/[:]$/, '');
    if (MODEL_RE.test(tok) && /[a-z]/i.test(tok) && tok.length > 2 && !out.some((m) => m.id === tok)) {
      const rest = line.slice(tok.length).replace(/^[\s|:-]+/, '').trim();
      out.push({ id: tok, label: rest ? `${tok} · ${rest.slice(0, 50)}` : tok });
    }
    if (out.length >= 40) break;
  }
  return out;
}
function runAgyModels() {
  return new Promise((resolve) => {
    let f, a;
    try { [f, a] = spawnable('agy', ['models']); } catch (e) { return resolve({ models: [], error: e.message }); }
    execFile(f, a, { timeout: 5000, maxBuffer: 256 * 1024, env: { ...process.env, NO_COLOR: '1' }, windowsHide: true }, (err, stdout, stderr) => {
      if (err && !stdout) return resolve({ models: [], error: String(stderr || err.message).replace(/\x1b\[[0-9;]*m/g, '').trim().split('\n').pop().slice(0, 200) });
      resolve({ models: parseAgyModels(stdout) });
    }).stdin?.end();
  });
}

async function openaiModels(provider) {
  if (!provider.baseURL) return [];
  try {
    const r = await fetch(`${provider.baseURL.replace(/\/+$/, '')}/models`, {
      redirect: 'error', signal: AbortSignal.timeout(6000),
      headers: provider.key ? { authorization: `Bearer ${provider.key}` } : {},
    });
    if (!r.ok) return [];
    const j = await r.json();
    const list = Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : [];
    return list.map((m) => (typeof m === 'string' ? m : m?.id || m?.name)).filter((id) => typeof id === 'string' && MODEL_RE.test(id))
      .slice(0, 200).sort().map((id) => ({ id }));
  } catch { return []; }
}

/**
 * Gợi ý model cho một agent. agentInfo: mục trong AGENTS; deps: { codexHome(agent), provider(agent) → provider có khóa }.
 * Trả về { kind, default, models: [{id,label?,efforts?}], efforts, free, note? } — không bao giờ có khóa.
 */
export async function modelSuggestions(agent, agentInfo, deps) {
  const kind = agentKind(agent);
  if (kind === 'claude') return { kind, default: null, models: CLAUDE_MODELS, efforts: EFFORTS.claude, free: true };
  if (kind === 'codex') {
    const home = deps.codexHome(agent);
    const models = await cached(`codex:${home}`, async () => codexModels(home));
    return { kind, default: null, models: models.length ? models : [{ id: 'gpt-5-codex' }, { id: 'gpt-5' }], efforts: EFFORTS.codex, free: true,
      ...(models.length ? {} : { note: 'Chưa thấy danh sách model của Codex (models_cache.json); gõ tên model bất kỳ.' }) };
  }
  if (kind === 'agy') {
    const r = agentInfo?.available ? await cached('agy', runAgyModels) : { models: [], error: 'agy chưa cài' };
    return { kind, default: null, models: r.models, efforts: EFFORTS.agy, free: true, ...(r.error ? { note: `agy models: ${r.error}` } : {}) };
  }
  if (kind === 'api') {
    const p = await deps.provider(agent);
    if (!p) return { kind, default: null, models: [], efforts: [], free: true };
    let models = [];
    if (p.kind === 'anthropic') models = CLAUDE_MODELS.slice(0, 3);
    else models = await cached(`oa:${p.id}:${p.baseURL}`,() => openaiModels(p));
    return { kind, default: p.model || null, models, efforts: [], free: true };
  }
  return { kind, default: null, models: [], efforts: [], free: false };
}

export const codexDefaultHome = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
