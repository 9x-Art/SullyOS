/**
 * 轻量 API 槽位解析（生活记录独立 App 移植适配，2026-12-15）。
 *
 * 上游 `utils/apiSlots.ts` 有 431 行，做的核心事是：解析 presetId/presetFp 预设绑定 → 返回当前
 * 生效的 DialogueApiConfig。本 fork 的 `APIConfig` 没有 presetId/presetFp 绑定机制——设置页存的
 * 就是已经生效的内联 baseUrl/apiKey/model（见 context/OSContext.tsx 的 apiConfig），所以这里只需
 * 语义等价的最小实现：入参非空即视为生效配置，原样返回。
 *
 * 唯一消费者：`utils/lifeAiParser.ts` 的 resolveLifeAiEndpoint（生活记录 AI 解析）。
 * 若将来本 fork 引入预设绑定机制，再把这里替换成完整版即可。
 */
import type { DialogueApiConfig, APIConfig } from '../types';

/**
 * 返回当前生效的对话配置。本地约定：传入的 apiConfig 即已生效，无需预设解引用。
 * 空配置（baseUrl 与 model 都空）返回 null，让调用方给出「请先配置 API」的提示。
 */
export function resolveEffectiveSlot(
    slot: Partial<DialogueApiConfig> | Partial<APIConfig> | null | undefined,
): DialogueApiConfig | null {
    if (!slot) return null;
    if (!String((slot as any).baseUrl ?? '').trim() && !String((slot as any).model ?? '').trim()) return null;
    return slot as DialogueApiConfig;
}

export default resolveEffectiveSlot;

/** 3D 家园（P1）最小兼容：辅助 API 槽位降级为全局 API。 */
export function resolveAuxiliaryApi(_slot: any, globalApi: any, _presets: any[] = []): any {
    return globalApi;
}

/**
 * 副 API 槽位（来信生成器 utils/letter 用）：取 APIConfig 的 subBaseUrl/subApiKey/subModel，
 * 三项全空返回 null（调用方据此提示去配置副 API）。本地设置页存的已是生效内联值，无需预设解引用。
 */
export function resolveSubApiSlot(
    apiConfig: Pick<APIConfig, 'subBaseUrl' | 'subApiKey' | 'subModel'> | null | undefined,
): DialogueApiConfig | null {
    return resolveEffectiveSlot({
        baseUrl: String(apiConfig?.subBaseUrl ?? ''),
        apiKey: String(apiConfig?.subApiKey ?? ''),
        model: String(apiConfig?.subModel ?? ''),
    });
}
