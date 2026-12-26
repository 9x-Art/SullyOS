// 番外独立 API + 自定义前置提示词
// ============================================================
// 番外默认跟随聊天全局 API（apiConfig）。用户可在「番外高级设置」里填一套
// **番外专属**的 baseUrl / apiKey / model，以及一个会**以最高权重加在最前面**
// 的自定义前置提示词（customPrefixPrompt）。填了就用番外专属，没填回落全局。
//
// baseUrl 兼容多种填写习惯：
//   https://api.xxx.com/v1/chat/completions
//   https://api.xxx.com/v1/chat
//   https://api.xxx.com/v1
//   https://api.xxx.com
// 统一归一化为「/chat/completions 接口所需」的 base 后使用。
// ============================================================

export interface FanwaiApiCfg {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 加在最前面、权重最大的自定义前置提示词（用户自填，想加什么自己写）。 */
  customPrefixPrompt: string;
  /** 番外专属单次输出上限（可选）。不填走 resolveFanwaiMaxTokens 的自动档位
   *  （文字/内置模板上限 8192，HTML custom 交互页上限 16384）。
   *  填了原样透传，让高上限模型（16k/32k）能写更长的番外；低上限模型别填，否则 400。 */
  maxTokens?: number;
}

/** 解析后的番外 API：专属优先，回落传入的主 API。三处（私聊番外/拾光生成页/书架）共用同一份 fallback 逻辑。 */
export interface ResolvedFanwaiApi {
  baseUrl: string;
  apiKey: string;
  model: string;
  maxTokens?: number;
  customPrefixPrompt: string;
  /** 是否用了番外专属 baseUrl（false = 回落主 API） */
  isCustom: boolean;
}

/** 从主 API 兜底结构里取字段（APIConfig 与 FanwaiApiCfg 形状相近，这里只依赖交集）。 */
type ApiFallback = { baseUrl?: string; apiKey?: string; model?: string; maxTokens?: number };

/**
 * 番外 API 解析（2026-12-12）：
 *   - 专属 baseUrl 填了 → 用专属的 baseUrl/key/model，maxTokens/前置提示词也用专属的；
 *   - 专属 baseUrl 留空 → 回落主 API，但**前置提示词和 maxTokens 仍然生效**（允许只加提示词、不加 API）。
 */
export function resolveFanwaiApi(fallback: ApiFallback | null | undefined): ResolvedFanwaiApi {
  const cfg = getFanwaiApi();
  const f = fallback || {};
  if (cfg?.baseUrl) {
    return {
      baseUrl: normalizeChatBaseUrl(cfg.baseUrl),
      apiKey: cfg.apiKey || '',
      model: cfg.model || '',
      maxTokens: cfg.maxTokens,
      customPrefixPrompt: cfg.customPrefixPrompt || '',
      isCustom: true,
    };
  }
  return {
    baseUrl: f.baseUrl || '',
    apiKey: f.apiKey || '',
    model: f.model || '',
    // 只填了 maxTokens / 提示词但没填专属 API 时，这两项照样生效。
    maxTokens: cfg?.maxTokens ?? f.maxTokens,
    customPrefixPrompt: cfg?.customPrefixPrompt || '',
    isCustom: false,
  };
}

const API_KEY = 'fanwai_advanced_api';

/** 归一化 baseUrl → 可用于拼 `${base}/chat/completions` 的 base。
 *  只剥接口路径尾巴（/chat/completions、/chat 等）与尾斜杠，**保留 /v1 版本段**。 */
export function normalizeChatBaseUrl(url: string): string {
  let u = (url || '').trim();
  if (!u) return '';
  // 2026-12-12 修：旧实现最后一步把 /v1 也剥掉，导致专属 API 的请求打成
  // https://host/chat/completions（缺 /v1）→ 服务端回 HTML 错误页 → 番外出不来正文。
  u = u.replace(/\/+$/, '');
  u = u.replace(/\/(?:chat|v1)\/completions$/i, '');
  u = u.replace(/\/chat\/v1$/i, '');
  u = u.replace(/\/chat$/i, '');
  u = u.replace(/\/+$/, '');
  return u;
}

/** 由用户填的 baseUrl 推导「列出模型」接口（OpenAI 兼容 GET {base}/models）。 */
export function deriveModelsEndpoint(rawBaseUrl: string): string {
  const base = normalizeChatBaseUrl(rawBaseUrl);
  return base ? `${base}/models` : '';
}

export function getFanwaiApi(): FanwaiApiCfg | null {
  try {
    const raw = localStorage.getItem(API_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const mt = Number(parsed.maxTokens);
    return {
      baseUrl: parsed.baseUrl || '',
      apiKey: parsed.apiKey || '',
      model: parsed.model || '',
      customPrefixPrompt: parsed.customPrefixPrompt || '',
      ...(Number.isFinite(mt) && mt > 0 ? { maxTokens: Math.round(mt) } : {}),
    };
  } catch {
    return null;
  }
}

export function setFanwaiApi(cfg: FanwaiApiCfg | null): void {
  try {
    // 修复：只填了自定义提示词（customPrefixPrompt）、没填番外专属 baseUrl 时，
    // 也必须保存 —— 旧逻辑因 baseUrl 为空直接删整个配置，导致提示词保存后丢失。
    const empty = !cfg || (!cfg.baseUrl && !cfg.customPrefixPrompt && !cfg.maxTokens);
    if (empty) localStorage.removeItem(API_KEY);
    else localStorage.setItem(API_KEY, JSON.stringify(cfg));
    window.dispatchEvent(new CustomEvent('fanwai-api-changed'));
  } catch { /* ignore */ }
}
