/**
 * 主模型能不能「直接看图」（2026-11-22 按 qs 对齐，微博分享卡 P1）。
 *
 * 为什么需要这件事：微博分享卡的配图本来只能告知模型「有 N 张图你看不到」；
 * 但很多人的主模型本身就是多模态的（qwen-vl / gpt-4o / gemini…），把图以 image_url
 * 直接塞进主请求就能看，一次额外调用都不用花。反过来，纯文本模型（DeepSeek 等）
 * 收到 image_url 会直接 400，把整轮聊天打死，所以不能默认开。
 *
 * 判定不绑型号：跑一次探测拿到结论存下来，主 API 的 baseUrl/model 一变就自动作废。
 *
 * 与 qs 的差异：qs 探测走 worker /xhs-media 代理的小红书图（顺带验证代理部署）；
 * SullyOS 没有那个代理路由，且微博图床（sinaimg）服务端无 Referer 拉取一般可达，
 * 所以探测用一张内嵌 data URL（复用识图测试图，零网络依赖）——它验证的是
 * 「主模型收不收 image_url 内容段」这个唯一会打死聊天的点。图床可达性由实际发送检验。
 */

import { VISION_API_TEST_IMAGE_DATA_URL } from './visionApi';

/** 自动 = 按探测结果；开 = 强制直传；关 = 永远走文字描述。 */
export type MainVisionMode = 'auto' | 'on' | 'off';

const MODE_KEY = 'os_main_vision_mode';
const CAP_KEY = 'os_main_vision_capability';
const API_CONFIG_KEY = 'os_api_config';

const safeStorage = (): Storage | null => {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
};

/** 主 API 的「身份」。换个模型或换个中转地址，旧结论就不算数了。 */
export const mainVisionFingerprint = (): string => {
    try {
        const raw = safeStorage()?.getItem(API_CONFIG_KEY);
        if (!raw) return '';
        const cfg = JSON.parse(raw);
        const baseUrl = String(cfg?.baseUrl || '').trim().replace(/\/+$/, '').toLowerCase();
        const model = String(cfg?.model || '').trim();
        return baseUrl || model ? `${baseUrl}::${model}` : '';
    } catch {
        return '';
    }
};

export const getMainVisionMode = (): MainVisionMode => {
    const raw = safeStorage()?.getItem(MODE_KEY);
    return raw === 'on' || raw === 'off' ? raw : 'auto';
};

export const setMainVisionMode = (mode: MainVisionMode): void => {
    try {
        safeStorage()?.setItem(MODE_KEY, mode);
    } catch { /* localStorage 不可用就按自动处理 */ }
};

/** 探测结论。主 API 配置变了就当作没探测过。 */
export const getMainVisionCapability = (): { supported: boolean; at: number } | null => {
    try {
        const raw = safeStorage()?.getItem(CAP_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (typeof parsed?.supported !== 'boolean') return null;
        if (String(parsed?.fp || '') !== mainVisionFingerprint()) return null;
        return { supported: parsed.supported, at: Number(parsed.at) || 0 };
    } catch {
        return null;
    }
};

export const markMainVisionResult = (supported: boolean): void => {
    try {
        safeStorage()?.setItem(CAP_KEY, JSON.stringify({
            fp: mainVisionFingerprint(),
            supported,
            at: Date.now(),
        }));
    } catch { /* ignore */ }
};

export const resetMainVisionCapability = (): void => {
    try {
        safeStorage()?.removeItem(CAP_KEY);
    } catch { /* ignore */ }
};

/**
 * 这一轮要不要把分享卡配图随主请求直传。
 * 探测过且支持才在 auto 下放行 —— 没探测过一律保守走文字，免得把整轮聊天打成 400。
 */
export const shouldAttachMainVisionImages = (): boolean => {
    const mode = getMainVisionMode();
    if (mode === 'off') return false;
    if (mode === 'on') return true;
    return getMainVisionCapability()?.supported === true;
};

export interface MainVisionProbeResult {
    supported: boolean;
    /** 失败原因，直接给用户看。 */
    reason?: string;
}

/**
 * 真跑一次请求：发一张内嵌测试图问主模型它是什么颜色。
 * 纯文本模型 / 不认 image_url 的中转会在这一步 400 —— 两种情况直传都会失败。
 */
export async function probeMainVision(config: {
    baseUrl: string;
    apiKey: string;
    model: string;
}): Promise<MainVisionProbeResult> {
    const baseUrl = String(config.baseUrl || '').trim().replace(/\/+$/, '');
    const apiKey = String(config.apiKey || '').trim();
    const model = String(config.model || '').trim();
    if (!baseUrl || !apiKey || !model) return { supported: false, reason: '主 API 的 URL / Key / Model 还没填完整' };

    let res: Response;
    try {
        res = await fetch(`${baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model,
                max_tokens: 16,
                messages: [{
                    role: 'user',
                    content: [
                        { type: 'text', text: '这张图是什么颜色？只回答颜色。' },
                        { type: 'image_url', image_url: { url: VISION_API_TEST_IMAGE_DATA_URL } },
                    ],
                }],
            }),
        });
    } catch (e: any) {
        return { supported: false, reason: `请求主 API 失败：${e?.message || '网络错误'}` };
    }

    if (!res.ok) {
        const detail = await res.text().catch(() => '');
        const trimmed = detail.replace(/\s+/g, ' ').slice(0, 160);
        return { supported: false, reason: `主模型不收图（HTTP ${res.status}${trimmed ? `：${trimmed}` : ''}）` };
    }

    // 有的中转会 200 但把图片悄悄丢掉。能回出话来就算它吃下了 —— 这只是能力探测，不追求答案正确。
    const body = await res.json().catch(() => null);
    const answer = body?.choices?.[0]?.message?.content;
    if (typeof answer === 'string' && answer.trim()) return { supported: true };
    return { supported: false, reason: '主模型返回了空结果，可能没真正读到图片' };
}

/** 探测并把结论落盘（成功/失败都记，auto 模式直接用）。 */
export async function probeAndStoreMainVision(config: {
    baseUrl: string;
    apiKey: string;
    model: string;
}): Promise<MainVisionProbeResult> {
    const result = await probeMainVision(config);
    markMainVisionResult(result.supported);
    return result;
}
