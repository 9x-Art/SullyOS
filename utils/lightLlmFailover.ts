/**
 * 副 API 轮询（failover）——记忆宫殿副 API 支持配置多个站点/模型，
 * 按顺序尝试，前面失败自动换下一个，无需用户手动切换。
 *
 * 配置形状（存进 memoryPalaceConfig.lightLLM）：
 *   { baseUrl, apiKey, model, fallbacks?: { baseUrl, apiKey, model }[] }
 * 兼容旧数据：没有 fallbacks 时就是单条，行为与从前完全一致。
 */

export interface LightLlmTarget {
    baseUrl: string;
    apiKey: string;
    model: string;
}

export interface LightLlmConfigLike extends Partial<LightLlmTarget> {
    fallbacks?: Partial<LightLlmTarget>[];
}

const norm = (v?: string): string => (v || '').trim();

/** 主配置 + 备用列表 → 去重后的可轮询目标序列（不完整的条目直接跳过） */
export function buildLightLlmTargets(cfg?: LightLlmConfigLike | null): LightLlmTarget[] {
    const out: LightLlmTarget[] = [];
    const push = (c?: Partial<LightLlmTarget> | null) => {
        const baseUrl = norm(c?.baseUrl).replace(/\/+$/, '');
        const apiKey = norm(c?.apiKey);
        const model = norm(c?.model);
        if (!baseUrl || !apiKey || !model) return;
        if (out.some(t => t.baseUrl === baseUrl && t.apiKey === apiKey && t.model === model)) return;
        out.push({ baseUrl, apiKey, model });
    };
    push(cfg);
    for (const f of cfg?.fallbacks || []) push(f);
    return out;
}

/**
 * 依次尝试每个副 API：runner 抛错就换下一个，全部失败时抛出最后一个错误。
 * 成功（不抛错）即立刻返回——**不重试同一个目标**，避免请求翻倍。
 */
export async function withLightLlmFailover<T>(
    targets: LightLlmTarget[],
    run: (target: LightLlmTarget, index: number) => Promise<T>,
    onFallback?: (error: unknown, failed: LightLlmTarget, next: LightLlmTarget) => void,
): Promise<T> {
    if (targets.length === 0) throw new Error('未配置副 API');
    let lastError: unknown;
    for (let i = 0; i < targets.length; i++) {
        try {
            return await run(targets[i], i);
        } catch (error) {
            lastError = error;
            const next = targets[i + 1];
            if (next) onFallback?.(error, targets[i], next);
        }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/**
 * 发一次副 API 的 chat/completions 请求，返回解析后的 JSON。
 * 非 2xx / 网络错误 / 空响应都会抛错——抛错是"换下一个"的信号。
 */
export async function postLightChatCompletion<T = any>(
    target: LightLlmTarget,
    body: Record<string, unknown>,
    options?: { signal?: AbortSignal; timeoutMs?: number },
): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options?.timeoutMs ?? 90_000);
    const onExternalAbort = () => controller.abort();
    options?.signal?.addEventListener('abort', onExternalAbort);
    try {
        const res = await fetch(`${target.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${target.apiKey}`,
            },
            body: JSON.stringify({ ...body, model: target.model }),
            signal: controller.signal,
        });
        if (!res.ok) {
            const detail = await res.text().catch(() => '');
            throw new Error(`HTTP ${res.status}${detail ? ` · ${detail.slice(0, 160)}` : ''}`);
        }
        const json = await res.json() as T & { choices?: unknown };
        if (!Array.isArray((json as any)?.choices) || (json as any).choices.length === 0) {
            throw new Error('响应里没有 choices（可能不是对话模型）');
        }
        return json;
    } finally {
        clearTimeout(timeout);
        options?.signal?.removeEventListener('abort', onExternalAbort);
    }
}

/**
 * 拉取模型列表：OpenAI 兼容的 `GET {baseUrl}/models`。
 * 失败（有些站点不开放该端点）抛错，由 UI 提示手填。
 */
export async function fetchLightLlmModels(baseUrl: string, apiKey: string, timeoutMs = 15_000): Promise<string[]> {
    const base = norm(baseUrl).replace(/\/+$/, '');
    const key = norm(apiKey);
    if (!base) throw new Error('先填 BASE URL');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(`${base}/models`, {
            headers: key ? { 'Authorization': `Bearer ${key}` } : {},
            signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json() as { data?: { id?: string }[]; models?: { name?: string; id?: string }[] };
        const ids = [
            ...(Array.isArray(json?.data) ? json.data.map(m => m?.id) : []),
            // 少数站点（如 ollama 兼容层）用 models[].name
            ...(Array.isArray(json?.models) ? json.models.map(m => m?.id || m?.name) : []),
        ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
        const unique = Array.from(new Set(ids)).sort((a, b) => a.localeCompare(b));
        if (unique.length === 0) throw new Error('返回里没有模型（站点可能未开放 /models）');
        return unique;
    } finally {
        clearTimeout(timeout);
    }
}
