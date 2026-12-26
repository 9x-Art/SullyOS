import type { CharacterProfile, DatePhoto } from '../types';

export interface ImageGenApiConfig {
    baseUrl: string;
    apiKey: string;
    model: string;
}

// ── 生图风格预设（简化版：固定 4 槽位，生图时自动匹配，无需手动绑定/选择） ──
// 每个槽位含「正面提示词」和「负面提示词」，不再需要 sceneType/gender/peopleCount 等匹配条件。
export type ImagePresetSlot = 'object' | 'man' | 'woman' | 'duo';

export interface ImagePresetSlotValue {
    positive: string;
    negative: string;
}

export interface ImageGenConfig {
    enabled: boolean;
    /** 每位角色的拍照开关；未记录的角色视为开（兼容老数据），显式 false 才关 */
    charEnabled?: Record<string, boolean>;
    /** 固定 4 槽位：object(静物) / man(男性) / woman(女性) / duo(合照) */
    presetSlots: Record<ImagePresetSlot, ImagePresetSlotValue>;
    /** 每个角色一张参考脸图（图生图用） */
    charAppearance: Record<string, string>;
    charFaceReference: Record<string, FaceReference>;
    /** 用户外貌描述 */
    userAppearance: string;
    /** 用户参考脸图（duo 合照时和 char 脸图一起传给 API） */
    userFaceReference: FaceReference | null;
    apiConfig: ImageGenApiConfig;
    /**
     * 严格锁脸（借鉴 LiToT）：开启后，一旦参考图读取失败或带参考图请求被拒，
     * 宁可不生成也不降级成「没有锁脸的陌生人图」。默认关 = 保持旧行为（降级出图）。
     */
    strictFaceLock?: boolean;
    /**
     * 生图导演增强（借鉴 LiToT，零额外 LLM 调用）：注入指称消解 + 统一调色底线 + 默认负面词。
     * undefined / true = 开（新体验）；显式 false = 关（回到纯用户槽位风格）。
     */
    directorEnhanced?: boolean;
}

/**
 * 参考脸图。两种形态二选一或并存，生图时优先用 url（体积小、不撑爆请求体）：
 * - dataUrl：本地上传的 base64 图（旧方式，存 localStorage 体积大，两张叠加容易触发中转网关 400）
 * - url：手动填的公网直链（如自建图床），AI 侧可直接访问，请求体极小
 */
export interface FaceReference {
    dataUrl?: string;
    url?: string;
    updatedAt: number;
}

const STORAGE_KEY = 'sullyos_image_gen_config';

const DEFAULT_PRESET_SLOTS: Record<ImagePresetSlot, ImagePresetSlotValue> = {
    object: { positive: '', negative: '' },
    man: { positive: '', negative: '' },
    woman: { positive: '', negative: '' },
    duo: { positive: '', negative: '' },
};

const DEFAULT_CONFIG: ImageGenConfig = {
    enabled: false,
    presetSlots: { ...DEFAULT_PRESET_SLOTS },
    charAppearance: {},
    charFaceReference: {},
    userAppearance: '',
    userFaceReference: null,
    apiConfig: { baseUrl: '', apiKey: '', model: '' },
};

// 兼容旧存档：
// - 旧版自定义预设数组（presets/charPresetId/getEffectivePresetForChar 那套）
//   → 无法精确还原成 4 槽位，就把旧默认预设/旧 stylePrompt 塞进所有槽位的 positive（保底不让配置丢）。
// - 新增 userFaceReference，缺省为 null。
function migrateOldConfig(parsed: any): ImageGenConfig {
    const oldPositive =
        Array.isArray(parsed?.presets) && parsed.presets.length
            ? (parsed.presets.find((p: any) => p?.isDefault)?.stylePrompt
                || parsed.presets[0]?.stylePrompt
                || '')
            : (typeof parsed?.stylePrompt === 'string' ? parsed.stylePrompt : '');

    const slots: Record<ImagePresetSlot, ImagePresetSlotValue> = {
        object: { positive: oldPositive, negative: '' },
        man: { positive: oldPositive, negative: '' },
        woman: { positive: oldPositive, negative: '' },
        duo: { positive: oldPositive, negative: '' },
    };
    // 若新格式已存在（presetSlots），保留它，只兜底缺失的槽位
    if (parsed?.presetSlots && typeof parsed.presetSlots === 'object') {
        for (const slot of Object.keys(DEFAULT_PRESET_SLOTS) as ImagePresetSlot[]) {
            const v = parsed.presetSlots[slot];
            if (v && typeof v === 'object') {
                slots[slot] = {
                    positive: v.positive ?? oldPositive,
                    negative: v.negative ?? '',
                };
            }
        }
    }
    return {
        ...DEFAULT_CONFIG,
        enabled: !!parsed?.enabled,
        presetSlots: slots,
        charAppearance: { ...(parsed?.charAppearance || {}) },
        charEnabled: { ...(parsed?.charEnabled || {}) },
        charFaceReference: { ...(parsed?.charFaceReference || {}) },
        userAppearance: parsed?.userAppearance || '',
        userFaceReference: parsed?.userFaceReference || null,
        apiConfig: { ...DEFAULT_CONFIG.apiConfig, ...(parsed?.apiConfig || {}) },
    };
}

function loadConfig(): ImageGenConfig {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return { ...DEFAULT_CONFIG, presetSlots: { ...DEFAULT_PRESET_SLOTS } };
        return migrateOldConfig(JSON.parse(raw));
    } catch (e) {
        console.error('[imageGenConfig] 读取配置失败，回退默认值', e);
        return { ...DEFAULT_CONFIG, presetSlots: { ...DEFAULT_PRESET_SLOTS } };
    }
}

function saveConfig(config: ImageGenConfig): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch (e) {
        console.error('[imageGenConfig] 保存配置失败', e);
    }
}

export function getImageGenConfig(): ImageGenConfig {
    return loadConfig();
}

export function setImageGenEnabled(enabled: boolean): void {
    const config = loadConfig();
    config.enabled = enabled;
    saveConfig(config);
}

export function setImageGenCharEnabled(charId: string, on: boolean): void {
    const config = loadConfig();
    config.charEnabled = { ...(config.charEnabled || {}), [charId]: on };
    saveConfig(config);
}

export function isCharImageGenEnabled(charId: string): boolean {
    const config = loadConfig();
    return !!config.enabled && config.charEnabled?.[charId] !== false;
}

export function setStrictFaceLock(on: boolean): void {
    const config = loadConfig();
    config.strictFaceLock = on;
    saveConfig(config);
}

export function setDirectorEnhanced(on: boolean): void {
    const config = loadConfig();
    config.directorEnhanced = on;
    saveConfig(config);
}

/** 模型拒答识别：命中「抱歉/我无法生成/as an AI…」就不该当成图片描述用。 */
const IMAGE_REFUSAL_RE = /^[\s"'「]*(i(?:'m| am)?\s+(?:sorry|unable)|i can(?:no|')t|sorry,?\s*(?:but\s*)?i|as an ai|抱歉|对不起|很抱歉|我(?:无法|不能|没法)(?:帮|生成|提供|完成|描述)|无法(?:为你|帮你)?(?:生成|提供|完成))/i;
export const isImageRefusal = (text: unknown): boolean => IMAGE_REFUSAL_RE.test(String(text ?? '').slice(0, 80));

export function getCharAppearance(charId: string): string {
    return loadConfig().charAppearance[charId] || '';
}

// ── 预设槽位管理（4 固定槽位，按场景自动匹配） ──

export function getPresetSlot(slot: ImagePresetSlot): ImagePresetSlotValue {
    return loadConfig().presetSlots[slot] || { positive: '', negative: '' };
}

export function savePresetSlot(slot: ImagePresetSlot, value: Partial<ImagePresetSlotValue>): void {
    const config = loadConfig();
    const cur = config.presetSlots[slot] || { positive: '', negative: '' };
    config.presetSlots[slot] = { ...cur, ...value };
    saveConfig(config);
}

// 一次性保存锁脸设定（char 锁脸 + user 锁脸描述）
export function saveLockFaceSettings(params: {
    charId: string;
    charAppearance: string;
    userAppearance: string;
}): void {
    const config = loadConfig();
    config.charAppearance[params.charId] = params.charAppearance;
    config.userAppearance = params.userAppearance;
    saveConfig(config);
}

export function setImageGenApiConfig(apiConfig: ImageGenApiConfig): void {
    const config = loadConfig();
    config.apiConfig = apiConfig;
    saveConfig(config);
}

// 生图指令注入 - 不依赖 isLifeRecordOn，只看生图自己的总开关和锁脸描述是否填了
export async function buildImageGenInjection(char: CharacterProfile, userName: string): Promise<string> {
    // 总开关 + 该角色自己的开关（都开才注入拍照能力）
    if (!isCharImageGenEnabled(char.id)) return '';
    const charAppearance = getImageGenConfig().charAppearance[char.id] || '';
    // 角色自己长什么样都没填，生成出来的图没有锁脸依据，不如不开
    if (!charAppearance.trim()) return '';
    let s = `\n### 主动发照片\n`;
    s += `你可以在合适的时机，主动给 ${userName} 拍一张此刻场景的照片发过去——不是每次都要拍，只在画面感强、值得留下的瞬间才拍（比如描述了一个具体场景、氛围、动作），日常寡淡的对话不要拍。\n`;
    s += `想拍照时，在回复里单独一行输出：\`[[IMAGE:场景描述|solo或duo|man/woman/none|object/person]]\`\n`;
    s += `- 场景描述要具体：谁在画面里、在做什么、周围环境、光线氛围\n`;
    s += `- 第二段只写 \`solo\`（画面只有你自己）或 \`duo\`（画面里你和 ${userName} 两人都在），由你自己判断，不要漏写\n`;
    s += `- 第三段写画面里主要人物的性别：\`man\`（男性）或 \`woman\`（女性）；如果画面里没有具体人物（比如只拍了一杯咖啡、一片风景），写 \`none\`\n`;
    s += `- 第四段写这次拍的是 \`object\`（静物/风景，画面里没有人出现）还是 \`person\`（画面里有人物出现）\n`;
    s += `- 可选第五段：一句想写在这张照片背面的心声（像拍立得背面的手写寄语），想写才写，不写就留空。例如 \`[[IMAGE:...|person|想永远记住这一刻的你]]\`\n`;
    s += `一次只输出一条，不要在同一条回复里写多个 [[IMAGE:...]]。\n`;
    return s;
}

// 群聊版注入：只有群成员档案块会用到。群场景只允许 solo（自己）/ object（静物/风景）——
// duo 合照的锁脸逻辑绑定"char + User 本人"，群里在场的是别人，乱合成会出鬼图。
export function buildGroupImageGenInjection(char: CharacterProfile, userName: string): string {
    if (!isCharImageGenEnabled(char.id)) return '';
    const charAppearance = getImageGenConfig().charAppearance[char.id] || '';
    if (!charAppearance.trim()) return '';
    let s = `\n### 群里发照片\n`;
    s += `在群聊里，你也可以在合适的时机拍一张此刻的照片发到群里——只在画面感强、值得记录的瞬间才拍，日常闲聊不要拍。\n`;
    s += `想拍照时，在回复里单独一行输出：\`[[IMAGE:场景描述|solo或object]]\`\n`;
    s += `- 第二段只写 \`solo\`（画面只有你自己）或 \`object\`（静物/风景，画面里没有人）；群聊里不要拍合照。\n`;
    s += `- 场景描述要具体：在做什么、周围环境、光线氛围。一次只输出一条。\n`;
    return s;
}

import { safeFetchJson } from './safeApi';

// ---- 生图指令解析 + 后台执行 ----

// 宽口径模板：只匹配 [[IMAGE: ... ]] 标签边界，内部 `|` 段不严格限制，便于兼容模型输出的宽松格式（如 `man/woman`）
const IMAGE_TAG_RE = /\[\[IMAGE:[^\]]*\]\]/;

export interface ImageDirective {
    description: string;
    mode: 'solo' | 'duo';
    gender: 'man' | 'woman' | 'none';
    sceneType: 'object' | 'person';
    /**
     * 这张照片的主角：char=角色本人 / user=用户本人 / third=第三人或路人。
     * 缺省时走历史默认（solo 注 char 脸、duo 注 char+user 脸），兼容旧调用。
     * 修复「锁脸污染」：拍"我自己的照片"时 subject='user'，就不会再把角色的脸/装硬套上来。
     */
    subject?: 'char' | 'user' | 'third';
    /** 可选：想写在这张照片背后的心声（拍立得背面）。模型想写才写，不写就没有。 */
    note?: string;
}

const VALID_MODE: Record<string, 'solo' | 'duo' | undefined> = { solo: 'solo', duo: 'duo' };
const VALID_GENDER: Record<string, 'man' | 'woman' | 'none' | undefined> = { man: 'man', woman: 'woman', none: 'none' };
const VALID_SCENE: Record<string, 'object' | 'person' | undefined> = { object: 'object', person: 'person' };

// 从 AI 回复正文里抽出 [[IMAGE:...]] 标签，返回剥掉标签后的干净文本 + 解析出的指令
// 没有标签时 directive 为 null，cleanText 原样返回。
// 即使标签段格式不严格（比如模型输出 `man/woman`），也能容忍：未知段用兜底值，且始终把标签从正文剥离。
export function extractImageDirective(text: string): { cleanText: string; directive: ImageDirective | null } {
    if (!text || !text.includes('[[IMAGE:')) return { cleanText: text, directive: null };
    const match = text.match(IMAGE_TAG_RE);
    if (!match) return { cleanText: text, directive: null };
    // 始终剥掉标签——避免残留在正文里污染显示
    const cleanText = text.replace(match[0], '').trim();

    // 解析标签内部：`[[IMAGE:描述|可选mode|可选gender|可选scene]]`
    const inner = match[0].slice('[[IMAGE:'.length, -2); // 去掉前后 `[[IMAGE:` 和 `]]`
    const parts = inner.split('|').map(s => s.trim());
    const description = parts[0] || '';
    if (!description) return { cleanText, directive: null };

    const mode = VALID_MODE[parts[1]] || 'solo';
    // gender 段兼容宽松值（如 `man/woman`）：只有完全等于已知值时才使用，否则兜底 `none`
    const gender = VALID_GENDER[parts[2]] || 'none';
    const sceneType = VALID_SCENE[parts[3]] || 'person'; // 模型没标场景类型时，按"有人物"这个更常见的情况兜底
    // 第 5 段：可选的「照片背后的心声」note（拍立得背面）。想写才写，不写就 undefined。
    const note = parts.length > 4 ? (parts[4] || '').trim() : '';
    return { cleanText, directive: { description, mode, gender, sceneType, note: note || undefined } };
}

// 从 API 返回内容里尽量抠出图片 URI（兼容多种返回格式）：
// 1) content 为数组的多模态格式 [ {type:'text'}, {type:'image_url', image_url:{url}} ]
// 2) content 直接就是 base64 data URI
// 3) markdown 图片语法 ![](data:...) / ![](http...)
// 4) 裸 http(s) 图片 url
function extractImageDataUri(content: unknown): string | null {
    if (Array.isArray(content)) {
        for (const part of content) {
            if (!part || typeof part !== 'object') continue;
            const p = part as any;
            if (p.type === 'image_url') {
                const url = typeof p?.image_url === 'string'
                    ? p.image_url
                    : p?.image_url?.url;
                if (typeof url === 'string' && url.trim()) return url.trim();
            }
            if (typeof p?.text === 'string' && p.text.trim()) {
                const hit = extractImageDataUri(p.text);
                if (hit) return hit;
            }
        }
        return null;
    }
    if (typeof content !== 'string') return null;
    const s = content.trim();
    if (!s) return null;
    // 直接就是 data URI
    if (/^data:image\/[\w.+-]+;base64,/.test(s)) return s;
    // markdown 图片（data: 或 http:）
    const md = s.match(/!\[.*?\]\((\s*(data:image\/[\w.+-]+;base64,[^)\s]+|[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^)\s]+))\)/);
    if (md?.[1]) return md[1].trim();
    // 裸 http(s) 图片 url
    const bare = s.match(/https?:\/\/[^\s)"']+\.(png|jpe?g|gif|webp)[^\s)"']*/i);
    if (bare) return bare[0];
    return null;
}

// 按 directive 自动匹配 4 槽位：duo→合照；solo 且有人物→按性别(man/woman)；object→静物
function pickPresetSlot(config: ImageGenConfig, directive: ImageDirective): ImagePresetSlot {
    if (directive.mode === 'duo') return 'duo';
    if (directive.sceneType === 'object') return 'object';
    return directive.gender === 'man' ? 'man' : 'woman';
}

// 锁脸开关（可选）：调用方显式传入时完全按开关控制注入哪些脸，覆盖自动推断。
// 不传时保持历史行为——char 脸始终注入；user 脸仅在 duo（合照）时注入。
export interface FaceSelect {
    char?: boolean;
    user?: boolean;
}

// 判断是否注入 char 脸（角色锁脸）。
// 传了 faces（显式开关）→ 完全按它控制，兼容旧调用；
// 不传 → 按 directive 的 subject 推断（修复「主角是用户/第三人时也注入角色脸」的锁脸污染）。
const shouldUseCharFace = (directive: ImageDirective, faces?: FaceSelect): boolean => {
    if (faces) return faces.char !== false;
    if (directive.mode === 'duo') return true; // 合照一定有你俩，char 脸注入
    return directive.subject !== 'user' && directive.subject !== 'third'; // solo：主角是我/第三人时不注角色脸
};

// 判断是否注入 user 脸（用户锁脸）
const shouldUseUserFace = (directive: ImageDirective, faces?: FaceSelect): boolean => {
    if (faces) return faces.user === true;
    if (directive.mode === 'duo') return true; // 合照注入 user 脸（原行为）
    return directive.subject === 'user'; // solo 主角是我时，注入用户的脸
};

// ── 生图导演增强（借鉴 LiToT，零额外 LLM 调用）──
// 统一调色底线：只管「照片看起来什么样」，不管画面里发生什么。用户槽位风格仍优先。
const DIRECTOR_STYLE_BASE = '真实手机随手拍的质感，像 ins / 小红书上博主从十几张里挑出来、调过色的那一张：慵懒亲密的日常瞬间，做工却精致。用这个场景本来的光（窗边柔光 / 阴天散射 / 台灯 / 屏幕光 / 路灯），白天是白天夜里是夜里，不刻意压暗提亮。低饱和、中性偏冷的高级调色，黑白灰与柔和大地色为主，一帧两三种颜色，皮肤自然通透；细密胶片颗粒、清楚的材质纹理、主体清晰背景手机人像式自然虚化。低饱和不等于灰闷脏：画面干净清透有层次，气氛亲密松弛有温度。构图利落、该留白就留白，不往描述外的东西乱加。';
// 默认负面词：防脏手/水印/摆拍/过度磨皮（借鉴 LiToT 负面词表，自用精简版）。
const DIRECTOR_NEGATIVE_BASE = 'studio lighting, stubby fingers, short thick fingers, puffy hands, clumsy hands, studio backdrop, stock photo smile, glossy retouched skin, beauty filter, oversaturated colors, vivid colors, orange warm cast, yellow tint, pastel beauty filter, muddy colors, HDR, heavy teal-orange grading, flat dull lighting, cluttered messy background, careless composition, blurry subject, stiff posed portrait, awkward pose, unflattering angle, distorted face, asymmetrical eyes, oily skin, glistening wet skin, wedding photo, stock photo, illustration, anime, 3D render, CGI, plastic skin, extra fingers, deformed hands, text, watermark, logo, frame, collage';

// 拼最终生图 prompt：自动匹配槽位的正面提示 + 场景描述 + 按锁脸开关注入角色/用户外貌
// 返回 { positive, negative }：正面提示拼成完整 prompt；负面提示单独返回（由调用方附给 API / 拼进 prompt）。
function buildImagePrompt(config: ImageGenConfig, charId: string, directive: ImageDirective, faces?: FaceSelect): { positive: string; negative: string } {
    const slot = pickPresetSlot(config, directive);
    const slotValue = config.presetSlots[slot] || { positive: '', negative: '' };

    const parts: string[] = [];
    if (slotValue.positive?.trim()) parts.push(slotValue.positive.trim());
    parts.push(directive.description);

    // 导演增强：指称消解（谁发给谁、图里的「我/她」指谁）——防止把「她」画错人。
    if (config.directorEnhanced !== false) {
        const subject = directive.subject || 'char';
        if (subject === 'user') {
            parts.push('指代说明：画面描述里的「我」指用户本人，「他」指角色；只按描述里明确出现的人画。');
        } else if (subject === 'third') {
            parts.push('指代说明：画面主角是第三人，不是角色本人也不是用户；描述里的「我」按原句所指理解。');
        } else {
            parts.push('指代说明：画面描述里的「我」指角色本人，「她 / 你」指用户；关系与指代以描述为准。');
        }
        // 统一调色底线（用户槽位已有 positive 时放在后面作补充，不覆盖用户风格）
        parts.push(DIRECTOR_STYLE_BASE);
    }

    const hasChar = shouldUseCharFace(directive, faces);
    const hasUser = shouldUseUserFace(directive, faces);
    if (hasChar) {
        const charAppearance = config.charAppearance[charId];
        if (charAppearance?.trim()) parts.push(charAppearance.trim());
    }
    if (hasUser) {
        const userAppearance = config.userAppearance;
        if (userAppearance?.trim()) parts.push(userAppearance.trim());
    }
    // 第 2 刀：只要带了参考图（char/user 任一），就在 prompt 里声明参考图只约束脸，
    // 别把参考图里的身形/穿着/姿势/场景照搬，避免「锁脸污染生图」。
    if (hasChar || hasUser) {
        parts.push('注：随图参考只用于锁定对应人物的脸部特征，不要照搬参考图里的体型、穿着、姿势或场景');
    }
    const positive = parts.join('，');
    // 负面词：用户槽位填了就用用户的；没填且导演增强开着则补默认负面词表（防脏手/水印/摆拍）。
    const userNegative = (slotValue.negative || '').trim();
    const negative = (config.directorEnhanced !== false && !userNegative) ? DIRECTOR_NEGATIVE_BASE : userNegative;
    console.log('🎨 [生图 prompt]', { slot, faces, positive, negative });
    return { positive, negative };
}

// 返回参考图列表：按锁脸开关注入 char / user 参考脸图。gpt-image 支持多张参考图。
function getImageReferencePayload(config: ImageGenConfig, charId: string, directive: ImageDirective, faces?: FaceSelect): string[] {
    const refs: string[] = [];
    // 取参考图：优先用公网 url（体积小、不撑爆请求体），没有才回退本地 base64。
    const pick = (ref?: FaceReference | null): string | null => {
        if (!ref) return null;
        if (typeof ref.url === 'string' && ref.url.trim()) return ref.url.trim();
        if (typeof ref.dataUrl === 'string' && ref.dataUrl.trim()) return ref.dataUrl.trim();
        return null;
    };
    if (shouldUseCharFace(directive, faces)) {
        const r = pick(config.charFaceReference[charId]);
        if (r) refs.push(r);
    }
    if (shouldUseUserFace(directive, faces)) {
        const r = pick(config.userFaceReference);
        if (r) refs.push(r);
    }
    return refs;
}
export async function debugGenerateImageWithReference(params: {
    charId: string;
    description: string;
    mode: 'solo' | 'duo';
}): Promise<any> {
    const config = getImageGenConfig();
    const { baseUrl, apiKey, model } = config.apiConfig;
    if (!baseUrl || !model) throw new Error('生图 API 未配置');

    const directive: ImageDirective = {
 description: params.description,
 mode: params.mode,
 gender: 'woman',
 sceneType: 'person',
};
    const { positive, negative } = buildImagePrompt(config, params.charId, directive);
    const referenceImages = getImageReferencePayload(config, params.charId, directive);

    const promptText = negative ? `${positive}\n（务必避免：${negative}）` : positive;
    const userContent: any[] = [
        { type: 'text', text: promptText },
    ];

    for (const url of referenceImages) {
        userContent.push({ type: 'image_url', image_url: { url } });
    }

    const payload = {
        model,
        messages: [
            { role: 'user', content: userContent },
        ],
        stream: false,
    };


    const chatData = await safeFetchJson(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey || 'sk-none'}`,
        },
        body: JSON.stringify(payload),
    }, 2, 0, { appName: '生图', charId: params.charId, purpose: '参考图格式测试' });

    return chatData;
}
export async function generateImageDataUri(params: {
    charId: string;
    description: string;
    mode: 'solo' | 'duo';
    /** 锁脸开关：显式传入时按开关注入 char/user 脸，覆盖自动推断（不传则走历史默认） */
    faces?: FaceSelect;
    /** 这张照片的主角：char=角色本人 / user=用户本人 / third=第三人。传了会用于推断锁脸，不传走历史默认 */
    subject?: 'char' | 'user' | 'third';
}): Promise<{ dataUri: string; prompt: string }> {
    const config = getImageGenConfig();
    const { baseUrl, apiKey, model } = config.apiConfig;
    if (!baseUrl || !model) throw new Error('生图 API 未配置');

    const directive: ImageDirective = {
        description: params.description,
        mode: params.mode,
        gender: 'woman',
        sceneType: 'person',
        subject: params.subject,
    };

    const { positive, negative } = buildImagePrompt(config, params.charId, directive, params.faces);
    const referenceImages = getImageReferencePayload(config, params.charId, directive, params.faces);

    const promptText = negative ? `${positive}\n（务必避免：${negative}）` : positive;
    const userContent: any[] = [{ type: 'text', text: promptText }];
    // 参考图注入要控制总体积：多张/超大 base64 参考图（apk 上更容易出现，比如 GIF 未压缩
    // 或 char+user 两张叠加）会把请求体撑爆，触发中转网关 client_max_body_size → HTTP 400
    //（localhost 只传一张正常、apk 传两张就 400，正是这个原因）。
    // 按注入顺序设总预算：char 参考图在前、最影响锁脸，优先保留；合照才需要的 user 参考图
    // 在后，超限时先被丢弃。仍会打印实际请求体字节数，方便对照网关限制。
    const MAX_REF_BYTES = 3 * 1024 * 1024; // 参考图 base64 总预算 ~3MB
    let refBytes = 0;
    let droppedRefs = 0;
    for (const url of referenceImages) {
        const bytes = typeof url === 'string' ? url.length : 0; // base64 data URL 长度 ≈ 字节数
        if (refBytes + bytes > MAX_REF_BYTES) {
            droppedRefs++;
            console.warn(`[生图] 参考图超预算被丢弃，size=${bytes} bytes（预算 ${MAX_REF_BYTES}）`);
            continue;
        }
        refBytes += bytes;
        userContent.push({ type: 'image_url', image_url: { url } });
    }

    const payloadObj = { model, messages: [{ role: 'user', content: userContent }], stream: false };
    const payloadBytes = JSON.stringify(payloadObj).length;
    console.log(`🎨 [生图请求] model=${model} refs=${referenceImages.length} 注入=${referenceImages.length - droppedRefs} refBytes=${refBytes} payloadBytes=${payloadBytes}`);
    if (droppedRefs > 0) {
        if (config.strictFaceLock) {
            throw new Error(`锁脸未生效，为免画成陌生人，这张没有生成：${droppedRefs} 张参考图超过体积预算被丢弃。请在生图设置里换用公网图片直链，或关掉「严格锁脸」。`);
        }
        console.warn(`[生图] 因体积预算丢弃 ${droppedRefs} 张参考图，锁脸效果可能打折`);
    }

    const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const callImageApi = async (bodyObj: unknown) =>
        safeFetchJson(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey || 'sk-none'}`,
            },
            body: JSON.stringify(bodyObj),
        }, 2, 0, { appName: '生图', charId: params.charId, purpose: '通用生图' });

    let chatData: any;
    try {
        chatData = await callImageApi(payloadObj);
    } catch (e: any) {
        // 带参考图失败 → 降级为不带参考图重试一次。覆盖两类 apk 必现场景：
        //   1) 多张/超大 base64 参考图把请求体撑爆 → 中转网关 HTTP 400
        //   2) 中转只接受单张参考图，传 char+user 两张被拒
        // 降级后锁脸打折但至少能出图，比直接报 400 强。
        // ⚠️ 严格锁脸开启时（借鉴 LiToT「为免画成陌生人」）不降级，宁可不生成。
        const isHttp4xx = /API Error 4\d\d|HTTP 40\d|invalid_request|bad_request/i.test(String(e?.message || ''));
        if (isHttp4xx && userContent.length > 1 && !config.strictFaceLock) {
            console.warn('[生图] 带参考图请求被拒，降级为不带参考图重试一次：', e?.message);
            const bareObj = { model, messages: [{ role: 'user', content: [{ type: 'text', text: promptText }] }], stream: false };
            chatData = await callImageApi(bareObj);
        } else if (isHttp4xx && userContent.length > 1 && config.strictFaceLock) {
            throw new Error(`锁脸未生效，为免画成陌生人，这张没有生成：${String(e?.message || '').slice(0, 120)}。可到生图设置关掉「严格锁脸」改用降级出图。`);
        } else {
            throw e;
        }
    }

    const content = chatData?.choices?.[0]?.message?.content;
    // 拒答识别（借鉴 LiToT）：模型回「抱歉/我无法生成」时别再向下找图片，直接给人话错误。
    if (isImageRefusal(content)) {
        throw new Error(`生图接口拒绝了这个画面：${String(content || '').slice(0, 120)}`);
    }
    const dataUri = extractImageDataUri(content);
    if (!dataUri) throw new Error('生图接口返回内容里没找到图片');

    return { dataUri, prompt: promptText };
}

// 真正调副 API 生图，成功后存相册 + 发一条图片消息。
// 这是个不阻塞主回复的后台任务，调用方不要 await 它——传进来的 saveMessage/saveGalleryImage
// 由调用方（applyAssistantPostProcessing.ts）闭包提供，负责真正落库和刷新界面。
export async function generateAndDeliverImage(params: {
    charId: string;
    directive: ImageDirective;
    saveMessage: (msg: any) => Promise<number>;
    updateMessage: (id: number, content: string) => Promise<void>;
    deleteMessage: (id: number) => Promise<void>;
    refreshMessages: () => Promise<void>;
    saveGalleryImage: (img: any) => Promise<void>;
}): Promise<void> {
    const { charId, directive, saveMessage, updateMessage, deleteMessage, refreshMessages, saveGalleryImage } = params;
    const config = getImageGenConfig();
    const { baseUrl, apiKey, model } = config.apiConfig;
    if (!baseUrl || !model) {
        console.warn('[imageGenConfig] 生图 API 未配置，跳过本次生图');
        return;
    }

    // 先插一条占位提示，让用户知道对方在拍照，不是卡了
    const placeholderId = await saveMessage({
        charId,
        role: 'assistant',
        type: 'text',
        content: '📷 对方正在拍照...',
    });
    await refreshMessages();

    try {
    const { dataUri, prompt } = await generateImageDataUri({
        charId,
        description: directive.description,
        mode: directive.mode,
    });

    const id = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const timestamp = Date.now();
    await saveGalleryImage({ id, charId, url: dataUri, timestamp });

    await deleteMessage(placeholderId);
    await saveMessage({ charId, role: 'assistant', type: 'image', content: dataUri, timestamp, metadata: directive.note ? { backNote: directive.note } : undefined });
    await refreshMessages();

    console.log(`[imageGenConfig] 生图成功并已投递，charId=${charId}`);
} catch (e) {
        console.error('[imageGenConfig] 生图失败', e);
        // 生图失败，占位提示改成失败说明，不留着"正在拍照"的假状态
        await updateMessage(placeholderId, '📷 这张照片没拍成，光线不太对...').catch(() => {});
        await refreshMessages();
    }
}

export async function generateAndStoreDatePhoto(params: {
    charId: string;
    directive: { description: string; mode: 'solo' | 'duo' };
    source: 'manual' | 'auto';
    saveDatePhoto: (photo: DatePhoto) => Promise<void>;
    saveGalleryImage?: (img: any) => Promise<void>;
}): Promise<{ dataUri: string; photoId: string }> {
    const { dataUri, prompt } = await generateImageDataUri({
        charId: params.charId,
        description: params.directive.description,
        mode: params.directive.mode,
    });

    const photoId = `date_photo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const timestamp = Date.now();
    const savedDate = new Date(timestamp).toISOString().slice(0, 10);

    await params.saveDatePhoto({
        id: photoId,
        charId: params.charId,
        url: dataUri,
        timestamp,
        prompt,
        description: params.directive.description,
        mode: params.directive.mode,
        source: params.source,
        savedDate,
    });

    if (params.saveGalleryImage) {
        await params.saveGalleryImage({
            id: `img_${timestamp}_${Math.random().toString(36).slice(2, 7)}`,
            charId: params.charId,
            url: dataUri,
            timestamp,
            savedDate,
        });
    }

    return { dataUri, photoId };
}

export function getCharFaceReference(charId: string): FaceReference | null {
    const ref = loadConfig().charFaceReference[charId];
    if (!ref) return null;
    const has = (ref.dataUrl && ref.dataUrl.trim()) || (ref.url && ref.url.trim());
    return has ? ref : null;
}

export function saveCharFaceReference(charId: string, dataUrl: string): void {
    const config = loadConfig();
    config.charFaceReference[charId] = { dataUrl, updatedAt: Date.now() };
    saveConfig(config);
}

/** 保存角色参考图的公网直链（手动填图床 URL，体积小、生图不撑爆请求体） */
export function saveCharFaceReferenceUrl(charId: string, url: string): void {
    const config = loadConfig();
    const existing = config.charFaceReference[charId] || { updatedAt: Date.now() };
    config.charFaceReference[charId] = { ...existing, url, updatedAt: Date.now() };
    saveConfig(config);
}

export function deleteCharFaceReference(charId: string): void {
    const config = loadConfig();
    delete config.charFaceReference[charId];
    saveConfig(config);
}

// ── 用户参考脸图（duo 合照时和 char 脸图一起传给 API） ──

export function getUserFaceReference(): FaceReference | null {
    const ref = loadConfig().userFaceReference;
    if (!ref) return null;
    const has = (ref.dataUrl && ref.dataUrl.trim()) || (ref.url && ref.url.trim());
    return has ? ref : null;
}

export function saveUserFaceReference(dataUrl: string): void {
    const config = loadConfig();
    config.userFaceReference = { dataUrl, updatedAt: Date.now() };
    saveConfig(config);
}

/** 保存用户参考图的公网直链（手动填图床 URL） */
export function saveUserFaceReferenceUrl(url: string): void {
    const config = loadConfig();
    const existing = config.userFaceReference || { updatedAt: Date.now() };
    config.userFaceReference = { ...existing, url, updatedAt: Date.now() };
    saveConfig(config);
}

export function deleteUserFaceReference(): void {
    const config = loadConfig();
    config.userFaceReference = null;
    saveConfig(config);
}