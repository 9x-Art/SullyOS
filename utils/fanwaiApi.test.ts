import { describe, expect, it, beforeEach } from 'vitest';
import { setFanwaiApi, getFanwaiApi, resolveFanwaiApi, normalizeChatBaseUrl } from './fanwaiApi';

// localStorage 在 node 测试环境不可用 → 用假实现
const storage = new Map<string, string>();
beforeEach(() => {
  storage.clear();
  (globalThis as any).localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => { storage.set(k, v); },
    removeItem: (k: string) => { storage.delete(k); },
  };
});

describe('fanwaiApi set/get round-trip', () => {
  it('saves customPrefixPrompt even when baseUrl is empty (bug fix)', () => {
    setFanwaiApi({ baseUrl: '', apiKey: '', model: '', customPrefixPrompt: '亲密与成人情节（NSFW）：条件触发…' });
    const saved = getFanwaiApi();
    expect(saved).not.toBeNull();
    expect(saved?.customPrefixPrompt).toContain('NSFW');
    expect(saved?.baseUrl).toBe('');
  });

  it('saves full config with baseUrl + customPrefix', () => {
    setFanwaiApi({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm', customPrefixPrompt: '引导' });
    const saved = getFanwaiApi();
    expect(saved?.baseUrl).toBe('https://api.example.com/v1');
    expect(saved?.customPrefixPrompt).toBe('引导');
  });

  it('clears storage only when both baseUrl and customPrefix are empty', () => {
    setFanwaiApi({ baseUrl: '', apiKey: '', model: '', customPrefixPrompt: '' });
    expect(getFanwaiApi()).toBeNull();
    setFanwaiApi(null);
    expect(getFanwaiApi()).toBeNull();
  });

  it('getFanwaiApi returns null on missing storage', () => {
    expect(getFanwaiApi()).toBeNull();
  });

  it('round-trips maxTokens (2026-12-12 专属上限)', () => {
    setFanwaiApi({ baseUrl: 'https://api.example.com/v1', apiKey: 'k', model: 'm', customPrefixPrompt: '', maxTokens: 16384 });
    expect(getFanwaiApi()?.maxTokens).toBe(16384);
    // 只填 maxTokens、没填 baseUrl/提示词也应保留（不被 setFanwaiApi 当空配置删掉）
    setFanwaiApi({ baseUrl: '', apiKey: '', model: '', customPrefixPrompt: '', maxTokens: 12000 });
    expect(getFanwaiApi()?.maxTokens).toBe(12000);
  });
});

describe('resolveFanwaiApi 专属优先 / 回落主 API', () => {
  const main = { baseUrl: 'https://main/v1', apiKey: 'main-key', model: 'main-model', maxTokens: 8000 };

  it('没配专属 → 全用主 API', () => {
    const r = resolveFanwaiApi(main);
    expect(r.isCustom).toBe(false);
    expect(r.baseUrl).toBe('https://main/v1');
    expect(r.apiKey).toBe('main-key');
    expect(r.maxTokens).toBe(8000);
  });

  it('配了专属 API → 用专属三件套 + 专属 maxTokens', () => {
    setFanwaiApi({ baseUrl: 'https://special/v1/chat/completions', apiKey: 'sp-key', model: 'sp-model', customPrefixPrompt: '前缀', maxTokens: 16384 });
    const r = resolveFanwaiApi(main);
    expect(r.isCustom).toBe(true);
    // 只剥 /chat/completions 尾巴，保留 /v1（否则请求缺版本段、服务端回 HTML）
    expect(r.baseUrl).toBe('https://special/v1');
    expect(r.apiKey).toBe('sp-key');
    expect(r.model).toBe('sp-model');
    expect(r.maxTokens).toBe(16384);
    expect(r.customPrefixPrompt).toBe('前缀');
  });

  it('只填前置提示词 → 回落主 API 但保留提示词', () => {
    setFanwaiApi({ baseUrl: '', apiKey: '', model: '', customPrefixPrompt: '只加提示词' });
    const r = resolveFanwaiApi(main);
    expect(r.isCustom).toBe(false);
    expect(r.baseUrl).toBe('https://main/v1');
    expect(r.customPrefixPrompt).toBe('只加提示词');
  });
});

describe('normalizeChatBaseUrl 保留 /v1（2026-12-12 回归）', () => {
  const cases: [string, string][] = [
    ['https://api.example.com/v1/chat/completions', 'https://api.example.com/v1'],
    ['https://api.example.com/v1/chat', 'https://api.example.com/v1'],
    ['https://api.example.com/v1', 'https://api.example.com/v1'],
    ['https://api.example.com', 'https://api.example.com'],
  ];
  it.each(cases)('%s → %s（拼 /chat/completions 后仍带版本段）', (raw, expected) => {
    expect(normalizeChatBaseUrl(raw)).toBe(expected);
    expect(`${normalizeChatBaseUrl(raw)}/chat/completions`).toBe(`${expected}/chat/completions`);
  });
});
