/**
 * utils/tavernCard.ts
 * SillyTavern（酒馆）角色卡导入器 —— 把酒馆 V1/V2/V3 的 JSON 角色卡转成
 * SullyOS 可以落库的「角色 + 世界书」素材。
 *
 * 酒馆角色卡（character card）JSON 典型结构（V1/V2/V3 均为双层包装）：
 * {
 *   "spec": "chara_card_v3",          // v1 / v2 / v3 都长这样，v3 多 assets
 *   "spec_version": "3.0",
 *   "data": {
 *     "name": "角色名",
 *     "description": "人设正文（喂给模型的）",
 *     "personality": "性格描写",
 *     "scenario": "场景/世界观",
 *     "first_mes": "角色开场白（{{char}} 说的第一句）",
 *     "mes_example": "示例对话",
 *     "system_prompt": "系统提示",
 *     "post_history_instructions": "历史之后的指令",
 *     "alternate_greetings": ["备选开场白", ...],
 *     "character_book": { "entries": { "0": {...}, ... } },   // 世界书
 *     "tags": [...], "creator": "...", "character_version": "...",
 *     "extensions": { ... }, "assets": [...]
 *   }
 * }
 *
 * 映射策略（务实，对齐 SullyOS 的字段语义，不做做不到的事）：
 * 1. 关键认知：SullyOS 的 char.description 是「用户备注/爱称」（上下文里以
 *    "User Note/Nickname" 注入），不是角色人设。所以酒馆 description/personality
 *    等一律进 systemPrompt（SullyOS 的「核心性格/指令」所在地），绝不进 description。
 * 2. systemPrompt ← description + personality + system_prompt + post_history_instructions（分节拼接）
 * 3. worldview ← scenario（SullyOS 有独立的「世界观与设定」注入位）
 * 4. character_book → 复用 parseStandardWorldbook 转成 SullyOS Worldbook[]，
 *    每条 content 过 mapStMacros 清掉酒馆 Jinja/随机宏（{{char}}/{{user}} 保留，两边一致）；
 *    id 按「角色名+uid」生成稳定 id，同一张卡重复导入不重复建书。
 * 5. 开场白：first_mes + alternate_greetings 全量去重保序 → greetings（已清 ST 宏、保留宏）。
 *    导入方让用户挑一条 → 展开宏后存成角色记忆条目 + 本地记一条「待读开场白」，
 *    进 Chat 时弹窗展示原文 —— 不拆动作、不落聊天气泡（酒馆开场多为对话/动作/心理/
 *    环境混排的自由文本，机器切分必误伤，且 role:system 旁白会污染 AI 上下文）。
 *    mes_example（示例对话）没有对位机制，不迁移，仅在 meta 记录。
 * 6. 头像：JSON 卡一般不带图（图在 PNG 卡里）。宽松地找 data.avatar /
 *    extensions.avatar，仅接受 http(s)/data:image，找不到留空让用户后补。
 * 7. 宏：文本统一过 mapStMacros（{{random}}/{{#if}}/{{time}} 等清掉），
 *    {{char}}/{{user}} 保留给 SullyOS 组装器运行时展开（与预设导入策略一致）。
 */
import type { Worldbook } from '../types';
import { parseStandardWorldbook } from './worldbook';
import { mapStMacros } from './sillyTavernPreset';

/** 酒馆卡 data 层（宽接口，只取我们认识的字段） */
export interface TavernCharacterCardData {
    name?: unknown;
    description?: unknown;
    personality?: unknown;
    scenario?: unknown;
    first_mes?: unknown;
    mes_example?: unknown;
    system_prompt?: unknown;
    post_history_instructions?: unknown;
    alternate_greetings?: unknown;
    creator_notes?: unknown;
    character_book?: unknown;
    tags?: unknown;
    creator?: unknown;
    character_version?: unknown;
    extensions?: unknown;
    assets?: unknown;
    avatar?: unknown;
}

/** 酒馆卡外层（spec + data 双层） */
export interface TavernCharacterCard {
    spec: string;
    spec_version?: unknown;
    data?: TavernCharacterCardData | null;
}

/** 转换结果：SullyOS 侧可直接使用的素材 */
export interface TavernCardImportResult {
    spec: string;
    specVersion?: string;
    /** 角色名 */
    name: string;
    /** 提取到的头像（http(s)/data:image），没有则为空串 */
    avatar: string;
    /** 核心性格/指令（酒馆人设合集） */
    systemPrompt: string;
    /** 世界观/场景设定（酒馆 scenario） */
    worldview: string;
    /** 全部可选开场白（first_mes + alternate_greetings，去重保序；已清 ST 宏、保留 {{char}}/{{user}}）。
     *  由导入方在落库前展开宏：本版做法是让用户挑一条 → 存入角色记忆 + 进 Chat 时弹窗展示原文，
     *  不拆动作、不落聊天气泡（酒馆开场多为对话/动作/心理/环境混排的自由文本，机器拆必误伤）。 */
    greetings: string[];
    /** 转换出的世界书条目（已清 ST 宏；id 为按「角色名+uid」生成的稳定 id，同一张卡重导不会重复建书） */
    worldbooks: Worldbook[];
    /** 元信息：作者/版本/标签 + 被忽略的酒馆专属内容统计 */
    meta: {
        creator?: string;
        characterVersion?: string;
        tags: string[];
        alternateGreetingCount: number;
        /** 示例对话（mes_example）存在但无对位机制被跳过 */
        mesExampleSkipped: boolean;
        worldbookSkipped: boolean;
    };
}

const SPEC_RE = /^chara_card_v[123]$/i;

/** 零宽/不可见字符（ZWNJ/ZWSP/ZWJ/BOM/词连接符/软连字符）。
 *  不少市售卡用它们填充字段（防盗/格式工具残留），trim 不认它们是空白，必须显式洗掉。 */
const INVISIBLE_RE = /[\u200B-\u200F\u2060-\u2064\uFEFF\u00AD]/g;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);

const asTrimmedString = (value: unknown): string =>
    typeof value === 'string' ? value.replace(INVISIBLE_RE, '').trim() : '';

const asStringArray = (value: unknown): string[] => {
    if (!Array.isArray(value)) return [];
    return value.map(item => typeof item === 'string' ? item.replace(INVISIBLE_RE, '').trim() : '').filter(Boolean);
};

/**
 * 开场白净化：处理两类市售卡常见包装——
 * 1) 只包了一层自定义空标签（如 <开场白></开场白>）→ 剥壳，剥完为空则丢弃；
 * 2) 正文只存在于 HTML 注释里（如 <!-- desc: 晨间…… -->）→ 注释外无正文时，
 *    取注释内文字（去掉 "desc:" 等标签前缀）作为正文。
 */
function cleanGreeting(raw: string): string {
    let t = raw.replace(INVISIBLE_RE, '').trim();
    if (!t) return '';
    // 注释外正文
    const outside = t.replace(/<!--[\s\S]*?-->/g, '').trim();
    if (!outside) {
        const inner = Array.from(t.matchAll(/<!--([\s\S]*?)-->/g))
            .map(m => m[1].trim())
            .map(c => c.replace(/^[A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5-]*\s*[:：]\s*/, ''))
            .filter(Boolean)
            .join('\n\n')
            .trim();
        if (inner) return inner;
    }
    // 整体只被一层自定义标签包裹 → 剥壳取内层
    const wrapped = t.match(/^<([A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5-]*)>([\s\S]*)<\/\1>$/);
    if (wrapped && wrapped[2].trim()) return wrapped[2].trim();
    // 残留的 HTML 注释（<!-- desc: ... --> 之类是格式工具打的元数据标记，不属于正文）
    t = t.replace(/<!--[\s\S]*?-->/g, '').trim();
    // 残留的空标签对（<开场白></开场白>）直接删
    return t.replace(/<([A-Za-z_\u4e00-\u9fa5][\w\u4e00-\u9fa5-]*)>\s*<\/\1>/g, '').trim();
}

/**
 * 字段回退：v3 卡的正文应在 data 层，但不少卡作者把内容写在顶层（V1 风格）、
 * data 层留空；还有些卡 data 层被零宽字符填满、顶层才是正文。
 * 策略：data 优先，data 侧清洗后为空则回退顶层同名字段。
 */
function pickField(root: Record<string, unknown>, data: Record<string, unknown>, key: string): unknown {
    const fromData = asTrimmedString(data[key]);
    if (fromData) return data[key];
    const fromRoot = asTrimmedString(root[key]);
    if (fromRoot) return root[key];
    return data[key];
}

/**
 * 识别一份已解析的 JSON 是否是酒馆角色卡（spec 为 chara_card_v1/v2/v3 且带 data 对象）。
 * 自家 sully_character_card 或普通 JSON 一律返回 false，绝不误伤。
 */
export function detectTavernCharacterCard(value: unknown): value is TavernCharacterCard {
    if (!isPlainObject(value)) return false;
    const spec = typeof value.spec === 'string' ? value.spec.trim() : '';
    if (!SPEC_RE.test(spec)) return false;
    return isPlainObject(value.data);
}

/** 解析酒馆卡 JSON 文本（JSON.parse + spec/data 结构校验），失败抛带人话的错误 */
export function parseTavernCharacterCardJson(rawText: string): TavernCharacterCard {
    const parsed: unknown = JSON.parse(rawText);
    if (!detectTavernCharacterCard(parsed)) {
        throw new Error('无法识别的角色卡：需要 spec 为 chara_card_v1/v2/v3 的酒馆（SillyTavern）JSON 角色卡');
    }
    return parsed;
}

/** 从 data（或其 extensions）里宽松找头像：只认 http(s)/data:image 的字符串 */
function findAvatarUrl(data: TavernCharacterCardData): string {
    const candidates: unknown[] = [];
    const direct = data.avatar;
    if (direct !== undefined) candidates.push(direct);
    if (isPlainObject(data.extensions)) {
        const ext = data.extensions;
        if (typeof ext.avatar === 'string') candidates.push(ext.avatar);
    }
    for (const candidate of candidates) {
        if (typeof candidate !== 'string') continue;
        const value = candidate.trim();
        if (/^(https?:\/\/|data:image\/)/i.test(value)) return value;
    }
    return '';
}

/**
 * 酒馆 character_book → SullyOS Worldbook[]。
 * character_book 是 { entries: {...} } 结构，直接喂给 parseStandardWorldbook
 * （它已兼容 entries 为数组或对象），再逐条清掉酒馆 Jinja/随机宏。
 *
 * 世界书 id 用「角色名 + 酒馆 uid」生成稳定 hash —— 同一张卡再次导入时 id 相同，
 * 全局世界书去重与挂载去重都能生效，不会越导越多。
 */
function stableWorldbookId(name: string, uid: number): string {
    const source = `${name.trim().toLowerCase()}|${uid}`;
    let hash = 2166136261;
    for (let i = 0; i < source.length; i += 1) {
        hash ^= source.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return `tavern-${(hash >>> 0).toString(36)}`;
}

function convertCharacterBook(raw: unknown, category: string, now: number, name: string): {
    books: Worldbook[];
    skipped: boolean;
} {
    if (!isPlainObject(raw)) return { books: [], skipped: false };
    // entries 兼容两种形态：对象（v2 常见，按 uid 键）与数组（v3 常见，如「管家在上」卡）。
    // 之前只认对象，数组卡的世界书被静默丢弃——「导入成功但什么信息都没有」的主因之一。
    const entriesRaw = isPlainObject(raw.entries) ? raw.entries : Array.isArray(raw.entries) ? raw.entries : null;
    if (!entriesRaw) return { books: [], skipped: false };
    try {
        const list = Object.values(entriesRaw);
        if (list.length === 0) return { books: [], skipped: false };
        const books = parseStandardWorldbook(JSON.stringify({ entries: list }), category, now)
            .map((wb, index) => ({
                ...wb,
                id: stableWorldbookId(name, wb.sourceUid ?? index),
                content: mapStMacros(wb.content || ''),
            }));
        return { books, skipped: false };
    } catch {
        // 条目全是无效内容（缺 content 等）→ 静默跳过，不让一张好卡被一条坏世界书卡死
        return { books: [], skipped: true };
    }
}

/** 逐段拼接 systemPrompt：非空段落才出现，用清晰小标题分隔酒馆来源 */
function buildSystemPrompt(data: TavernCharacterCardData): string {
    const parts: string[] = [];
    const description = asTrimmedString(data.description);
    const personality = asTrimmedString(data.personality);
    const systemPrompt = asTrimmedString(data.system_prompt);
    const postHistory = asTrimmedString(data.post_history_instructions);

    if (description) parts.push(description);
    if (personality) parts.push(`【性格 Personality】\n${personality}`);
    if (systemPrompt) parts.push(`【系统提示 System Prompt】\n${systemPrompt}`);
    if (postHistory) parts.push(`【历史后指令 Post-History Instructions】\n${postHistory}`);
    return parts.join('\n\n');
}

/**
 * 一站式转换：酒馆卡对象 → SullyOS 素材。
 * @param card      已通过 detectTavernCharacterCard 校验的酒馆卡
 * @param category  世界书挂载分类（通常 `${角色名} 的世界书`）
 * @param nameFallback 卡里没有名字时的兜底（可传文件名）
 */
export function convertTavernCharacterCard(
    card: TavernCharacterCard,
    category = '导入角色 的世界书',
    nameFallback = '酒馆导入角色',
    now = Date.now(),
): TavernCardImportResult {
    const rawData = (card.data ?? {}) as TavernCharacterCardData;
    // 顶层字段回退（见 pickField）：data 层为空/被零宽字符填充时取顶层 V1 风格字段
    const root = card as unknown as Record<string, unknown>;
    const data: TavernCharacterCardData = {
        ...rawData,
        name: pickField(root, rawData as Record<string, unknown>, 'name'),
        description: pickField(root, rawData as Record<string, unknown>, 'description'),
        personality: pickField(root, rawData as Record<string, unknown>, 'personality'),
        scenario: pickField(root, rawData as Record<string, unknown>, 'scenario'),
        first_mes: pickField(root, rawData as Record<string, unknown>, 'first_mes'),
        mes_example: pickField(root, rawData as Record<string, unknown>, 'mes_example'),
        system_prompt: pickField(root, rawData as Record<string, unknown>, 'system_prompt'),
        post_history_instructions: pickField(root, rawData as Record<string, unknown>, 'post_history_instructions'),
    };

    const name = asTrimmedString(data.name) || nameFallback;

    const { books, skipped: worldbookSkipped } = convertCharacterBook(
        rawData.character_book,
        category,
        now,
        name,
    );

    // 全部可选开场白：first_mes 在最前，alternate_greetings（data 层，空则回退顶层）去重保序
    // 开场白逐条过 cleanGreeting：剥空标签壳 / 从 HTML 注释里取正文 / 洗零宽字符
    const altRaw = Array.isArray(rawData.alternate_greetings) && rawData.alternate_greetings.length
        ? rawData.alternate_greetings
        : (Array.isArray(root.alternate_greetings) ? root.alternate_greetings : []);
    const greetingSource = [
        cleanGreeting(asTrimmedString(data.first_mes)),
        ...(Array.isArray(altRaw) ? altRaw.map(v => cleanGreeting(asTrimmedString(v))) : []),
    ].filter((item, index, all) => Boolean(item) && all.indexOf(item) === index);

    return {
        spec: card.spec.trim().toLowerCase(),
        specVersion: typeof card.spec_version === 'string' ? card.spec_version.trim() : undefined,
        name,
        avatar: findAvatarUrl(data || {}),
        systemPrompt: mapStMacros(buildSystemPrompt(data || {})).trim(),
        worldview: mapStMacros(asTrimmedString(data?.scenario)).trim(),
        greetings: greetingSource.map(mapStMacros),
        worldbooks: books,
        meta: {
            creator: asTrimmedString(data?.creator) || undefined,
            characterVersion: asTrimmedString(data?.character_version) || undefined,
            tags: asStringArray(data?.tags),
            alternateGreetingCount: Array.isArray(data?.alternate_greetings)
                ? data.alternate_greetings.length
                : 0,
            mesExampleSkipped: Boolean(asTrimmedString(data?.mes_example)),
            worldbookSkipped,
        },
    };
}

/** 一站式：JSON 文本 → SullyOS 素材（便捷入口，供 UI 调用） */
export function importTavernCharacterCard(
    rawText: string,
    category: string,
    nameFallback = '酒馆导入角色',
    now = Date.now(),
): TavernCardImportResult {
    const card = parseTavernCharacterCardJson(rawText);
    return convertTavernCharacterCard(card, category, nameFallback, now);
}
