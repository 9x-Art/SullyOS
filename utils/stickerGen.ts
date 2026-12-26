/**
 * DIY 贴纸工坊 —— 生图链路（从 sleepy imggen.js generateStickerSheet 移植并本地化）。
 *
 * 与聊天拍照生图（imageGenConfig.generateImageDataUri）的区别：
 *  - 走同一条 chat/completions 通道 + 同一份 apiConfig / 参考图配置；
 *  - 但定稿词是贴纸专用（STICKER_PROMPTS 逐字），不叠加照片风格槽位/导演增强；
 *  - 参考图「全主体必需」：target 需要的脸缺任何一张 → 明确报错，绝不降级出陌生人图。
 *
 * sleepy 口径的「两次请求」= 参考图下载 + 一次生图。SullyOS 的参考图本就是 url/dataUrl，
 * 可直接作为 image_url 注入，无需下载，因此这里是一次生图请求。
 */

import { safeFetchJson } from './safeApi';
import {
    getImageGenConfig, isImageRefusal,
    getCharFaceReference, getUserFaceReference, type FaceReference,
} from './imageGenConfig';
import { dataUrlToBlob } from './blobRef';
import { STICKER_PROMPT_VERSION } from './stickerPresets';

/** 生图主体：char=角色本人 / user=用户本人。两者都带名字，缺参考图时逐个点名。 */
export interface StickerSubject {
    entityType: 'char' | 'user';
    entityId: string;
    name: string;
}

export type StickerFailCode =
    | 'API_NOT_CONFIGURED'
    | 'NO_SUBJECT'
    | 'EMPTY_PROMPT'
    | 'MISSING_REFERENCE'
    | 'REQUEST_FAILED'
    | 'NO_IMAGE_RETURNED'
    | 'STORE_FAILED';

export interface StickerGenResult {
    ok: boolean;
    code?: StickerFailCode;
    stage?: 'generate' | 'resolve-ref' | 'store';
    message?: string;
    /** 成功时的整版图（Blob，交给切片器 cutSheet3x2） */
    blob?: Blob;
    width?: number;
    height?: number;
    /** 成功时携带的 dataUri，供 UI 直接预览整版 */
    dataUri?: string;
    prompt?: string;
    promptVersion?: string;
}

const fail = (code: StickerFailCode, stage: StickerGenResult['stage'], message: string): StickerGenResult =>
    ({ ok: false, code, stage, message });

/** 参考图取值：优先公网 url（体积小），回退本地 base64 dataUrl。 */
function pickRef(ref: FaceReference | null | undefined): string | null {
    if (!ref) return null;
    if (typeof ref.url === 'string' && ref.url.trim()) return ref.url.trim();
    if (typeof ref.dataUrl === 'string' && ref.dataUrl.trim()) return ref.dataUrl.trim();
    return null;
}

/**
 * 从 API 返回内容里抠出图片 URI（与 imageGenConfig.extractImageDataUri 同口径，局部实现避免改动公共模块）。
 * 兼容：多模态 image_url 数组 / data URI / markdown 图片 / 裸 http(s) 图片链接。
 */
function extractImageUri(content: unknown): string | null {
    if (Array.isArray(content)) {
        for (const part of content) {
            if (!part || typeof part !== 'object') continue;
            const p = part as any;
            if (p.type === 'image_url') {
                const url = typeof p?.image_url === 'string' ? p.image_url : p?.image_url?.url;
                if (typeof url === 'string' && url.trim()) return url.trim();
            }
            if (typeof p?.text === 'string' && p.text.trim()) {
                const hit = extractImageUri(p.text);
                if (hit) return hit;
            }
        }
        return null;
    }
    if (typeof content !== 'string') return null;
    const s = content.trim();
    if (!s) return null;
    if (/^data:image\/[\w.+-]+;base64,/.test(s)) return s;
    const md = s.match(/!\[.*?\]\((\s*(data:image\/[\w.+-]+;base64,[^)\s]+|[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^)\s]+))\)/);
    if (md?.[1]) return md[1].trim();
    const bare = s.match(/https?:\/\/[^\s)"']+\.(png|jpe?g|gif|webp)[^\s)"']*/i);
    if (bare) return bare[0];
    return null;
}

/** dataUri（或裸 http 链接）→ Blob。data: 走本地转换，http(s) 走 fetch。 */
async function imageUriToBlob(uri: string): Promise<Blob> {
    if (/^data:image\//i.test(uri)) return dataUrlToBlob(uri);
    const resp = await fetch(uri);
    if (!resp.ok) throw new Error(`下载图片失败 HTTP ${resp.status}`);
    return await resp.blob();
}

/** 读图片真实像素尺寸（浏览器环境）；失败返回 0，不阻断生图。 */
async function probeImageSize(blob: Blob): Promise<{ width: number; height: number }> {
    try {
        if (typeof createImageBitmap !== 'function') return { width: 0, height: 0 };
        const bmp = await createImageBitmap(blob);
        const size = { width: bmp.width, height: bmp.height };
        if (bmp.close) bmp.close();
        return size;
    } catch {
        return { width: 0, height: 0 };
    }
}

/**
 * 生成贴纸整版。
 *
 * @param params.subjects 本次要锁脸的主体（char 传角色、user 传用户、both 传两者）
 * @param params.prompt   贴纸定稿词（composeStickerPrompt 的结果，原样直发）
 * @param params.negative 负面词（并入 prompt 末尾；chat 通道无独立 negative 字段）
 */
export async function generateStickerSheet(params: {
    subjects: StickerSubject[];
    prompt: string;
    negative?: string;
}): Promise<StickerGenResult> {
    const config = getImageGenConfig();
    const { baseUrl, apiKey, model } = config.apiConfig;
    if (!baseUrl || !model) return fail('API_NOT_CONFIGURED', 'generate', '生图 API 未配置，请先在「生图设置」里填好接口地址与模型。');
    if (!params.subjects.length) return fail('NO_SUBJECT', 'generate', '没有选任何主体，无法生成贴纸。');
    if (!params.prompt?.trim()) return fail('EMPTY_PROMPT', 'generate', '贴纸提示词为空，无法生成。');

    // ── 参考图：全主体必需，逐个点名缺失 ──
    const refs: string[] = [];
    const missing: string[] = [];
    for (const s of params.subjects) {
        const ref = s.entityType === 'char'
            ? getCharRef(s.entityId)
            : getUserRef();
        const picked = pickRef(ref);
        if (picked) refs.push(picked);
        else missing.push(s.name || (s.entityType === 'char' ? '角色' : '用户'));
    }
    if (missing.length) {
        return fail('MISSING_REFERENCE', 'resolve-ref',
            `缺少「${missing.join('、')}」的锁脸参考图，无法生成贴纸。请到「生图设置」为 TA 上传参考脸图或填公网直链。`);
    }

    // 参考图体积预算：与聊天生图一致（~3MB），超限不静默丢弃（贴纸必须锁脸）。
    const MAX_REF_BYTES = 3 * 1024 * 1024;
    const refBytes = refs.reduce((n, r) => n + r.length, 0);
    if (refBytes > MAX_REF_BYTES) {
        return fail('MISSING_REFERENCE', 'resolve-ref',
            `参考图加起来超过 3MB（当前 ${(refBytes / 1024 / 1024).toFixed(1)}MB），无法保证锁脸。请改用公网图片直链，或压缩本地参考图后重试。`);
    }

    const negative = (params.negative || '').trim();
    const promptText = negative ? `${params.prompt}\n（务必避免：${negative}）` : params.prompt;
    const userContent: any[] = [{ type: 'text', text: promptText }];
    for (const url of refs) userContent.push({ type: 'image_url', image_url: { url } });

    const payload = { model, messages: [{ role: 'user', content: userContent }], stream: false };
    const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;

    let chatData: any;
    try {
        chatData = await safeFetchJson(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey || 'sk-none'}`,
            },
            body: JSON.stringify(payload),
        }, 2, 0, { appName: '贴纸工坊', purpose: '生成贴纸整版' });
    } catch (e: any) {
        // 带参考图被拒 → 明确报错，不降级（贴纸是锁脸玩法，画成陌生人没有意义）。
        return fail('REQUEST_FAILED', 'generate', `生图请求失败：${String(e?.message || e).slice(0, 160)}`);
    }

    const content = chatData?.choices?.[0]?.message?.content;
    if (isImageRefusal(content)) {
        return fail('REQUEST_FAILED', 'generate', `生图接口拒绝了这个画面：${String(content || '').slice(0, 120)}`);
    }
    const dataUri = extractImageUri(content);
    if (!dataUri) return fail('NO_IMAGE_RETURNED', 'generate', '生图接口返回内容里没找到图片，请换个套系或重试。');

    let blob: Blob;
    try {
        blob = await imageUriToBlob(dataUri);
    } catch {
        return fail('STORE_FAILED', 'store', '生成的图片格式无法解析或下载失败，请重试。');
    }
    const size = await probeImageSize(blob);

    return {
        ok: true,
        blob,
        dataUri,
        width: size.width,
        height: size.height,
        prompt: promptText,
        promptVersion: STICKER_PROMPT_VERSION,
    };
}

// 参考图读取：走 imageGenConfig 的导出函数（避免依赖私有 getImageReferencePayload）。
const getCharRef = (charId: string): FaceReference | null => getCharFaceReference(charId);
const getUserRef = (): FaceReference | null => getUserFaceReference();
