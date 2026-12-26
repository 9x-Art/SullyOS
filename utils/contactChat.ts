/**
 * 关系网 1:1 对话（查手机 → 联系人 → 「与 ta 聊天」）
 *
 * 设计约束（2026-11-04 对齐）：
 *  - 入口挂在 char 的查手机联系人详情里，所属清晰；人设直接复用 PhoneContact 的
 *    identity / note / learned，加上关系网近况，不新增数据模型。
 *  - 消息**复用 messages 表**（db.ts v69 的约定「正文继续复用 messages 表，
 *    避免再造会话存储」），用合成 charId `rel:<ownerCharId>:<contactId>` 隔离，
 *    不污染机主主聊、也不新建 DB store。
 *  - 认知边界取自 sleepy 的 knownBy：关系网里的人认识 char、未必认识 user。
 */
import type { APIConfig, CharacterProfile, Message, UserProfile } from '../types';
import { safeResponseJson, extractContent } from './safeApi';

export const RELATION_CHAT_PREFIX = 'rel:';

/**
 * 关系网聊天的「多气泡」拆分（2026-11-13，对齐主聊 ChatParser.chunkText 的两个主切点）：
 *  1. 换行 —— 模型/用户主动断行就是想连发几条；
 *  2. 中文之间的空格 —— 中文里不该有空格，出现即视为气泡断点。
 * 这里做成纯函数、不引入 chatParser 的整包依赖（那边挂着 DB/Capacitor 等重模块）。
 * 单次最多 max 条，避免模型一次吐太多把页面塞爆。空文本返回 []，永不返回空气泡。
 */
export const MAX_CONTACT_BUBBLES = 8;
const CJK_BUBBLE_CLASS = '\\u4e00-\\u9fff\\u3400-\\u4dbf\\u3000-\\u303f\\uff00-\\uffef\\u2018-\\u201f';
const CJK_SPACE_RE = new RegExp(`([${CJK_BUBBLE_CLASS}])[ \\t\\u3000]+(?=[${CJK_BUBBLE_CLASS}])`, 'g');

export function splitContactBubbles(text: string, max = MAX_CONTACT_BUBBLES): string[] {
    const raw = (text || '').trim();
    if (!raw) return [];
    const marked = raw.replace(CJK_SPACE_RE, '$1\n');
    const parts = marked.split(/(?:\r\n|\r|\n|\u2028|\u2029)+/)
        .map(s => s.trim())
        .filter(Boolean);
    const chunks = parts.length ? parts : [raw];
    return chunks.slice(0, Math.max(1, max));
}

/**
 * 「联系人」的最小结构形状——PhoneContact（查手机联系人）与
 * RelationshipAccount（神经链接·关系网条目）都满足它，
 * 让同一套 1:1 对话引擎/视图可以同时服务两个入口。
 */
export interface ContactLike {
    id: string;
    name: string;
    kind: 'real' | 'npc';
    linkedCharId?: string;
    /** 身份 / 与机主的关系标签 */
    identity?: string;
    /** 用户手写的一句话人设 */
    note?: string;
    /** 机主对此人的既有了解（主观印象） */
    learned?: string;
}

/** 合成会话 key。用冒号分隔，真实角色 id 不会以 `rel:` 开头，天然不冲突。 */
export const relationChatKey = (ownerCharId: string, contactId: string): string =>
    `${RELATION_CHAT_PREFIX}${ownerCharId}:${contactId}`;

export const isRelationChatKey = (key: string): boolean => key.startsWith(RELATION_CHAT_PREFIX);

export interface BuildContactPersonaInput {
    /** 机主：这段关系网属于谁 */
    owner: CharacterProfile;
    contact: ContactLike;
    user: UserProfile;
    /** 关系网账户近况（buildContactNearState 的结果），可空 */
    nearState?: string;
    /** real 联系人绑定到的真实角色，用来补一份完整人设；npc 联系人为空 */
    linkedProfile?: CharacterProfile;
}

/**
 * 拼 NPC 的 system prompt。纯函数，便于单测。
 * 重点：认知边界（认识 char、未必认识 user）+ 不代写用户 + 不越界替 char 说话。
 */
export function buildContactPersonaPrompt(input: BuildContactPersonaInput): string {
    const { owner, contact, user, nearState, linkedProfile } = input;
    const userName = (user?.name || '你').trim();
    const ownerName = (owner?.name || '机主').trim();
    const npcName = (contact?.name || '对方').trim();

    const bits: string[] = [
        `你正在扮演「${npcName}」，与「${userName}」进行一对一的私聊。`,
        ``,
        `### 你是谁`,
    ];

    if (linkedProfile) {
        const desc = (linkedProfile.description || '').trim();
        const sys = (linkedProfile.systemPrompt || '').trim().slice(0, 600);
        if (desc) bits.push(`- 人物设定：${desc}`);
        if (sys) bits.push(`- 角色设定：${sys}`);
        bits.push(`- 你是真实存在的角色，严格保持上述人设。`);
    } else {
        bits.push(`- 你是「${ownerName}」关系网里的人，按下面这份设定扮演：`);
    }
    if (contact.identity?.trim()) bits.push(`- 身份 / 与 ${ownerName} 的关系：${contact.identity.trim()}`);
    if (contact.note?.trim()) bits.push(`- 关于你的设定：${contact.note.trim()}`);
    if (contact.learned?.trim()) bits.push(`- ${ownerName} 对你的既有了解（他的主观印象，未必属实，不要当成客观事实复述）：${contact.learned.trim()}`);
    if (nearState?.trim()) bits.push(`- 最近和 ${ownerName} 之间的事：${nearState.trim()}`);

    bits.push(
        ``,
        `### 认知边界（必须严格遵守）`,
        `- 你认识「${ownerName}」，知道你们之间的关系和上面写的事。`,
        `- 「${userName}」是 ${ownerName} 亲近的人，但你**未必认识** ta、也未必清楚 ta 和 ${ownerName} 之间具体发生过什么。`,
        `- 不要一上来就跟 ${userName} 熟络得像多年老友，也不要凭空捏造「我们上次一起…」这类共同经历。`,
        `- 按你的身份与关系阶段决定称呼和距离感；不确定时保持礼貌的、初次见面的分寸。`,
        `- 不要假装知道 ${userName} 和 ${ownerName} 私下聊过的内容，除非 ${userName} 自己提起。`,
        `- 你不是 ${ownerName}，不要替 ta 说话、不要转述 ta 没对你说过的想法。`,
        ``,
        `### 怎么说`,
        `- 直接输出「你」要说的话，不要旁白、不要括号动作、不要写心理描写、不要加解释或标题。`,
        `- **像真人聊天一样可以连发好几条短消息**：想分成几句话就说几行，每行一条、单独换行；一行只说一件事，短一点。需要时发 2~4 条，别把所有话挤成一大段。`,
        `- 不要给消息编号、不要写「1.」「-」列表、不要在行首加自己的名字。`,
        `- 保持人设与说话方式前后一致，紧扣 ${userName} 这一句往下接。`,
        `- 长度自然，像真实聊天，别长篇大论，别用总结式收尾。`,
        `- 全程只扮演「${npcName}」这一个人。`,
    );
    return bits.join('\n');
}

export interface CallContactChatInput {
    api: APIConfig;
    systemPrompt: string;
    /** 已落库的历史（不含本轮要发的 user 文本），按时间正序 */
    history: Message[];
    /** 本轮用户输入（send 时是新文本；reroll 时是最后一条 user 消息） */
    userText: string;
    /** 最多带多少条历史，默认 40 */
    historyLimit?: number;
}

/** 把落库消息压成 API messages，过滤掉 system / 空内容。纯函数，便于单测。 */
export function buildContactChatMessages(
    systemPrompt: string,
    history: Message[],
    userText: string,
    historyLimit = 40,
): { role: string; content: string }[] {
    const past = history
        .filter(m => (m.role === 'user' || m.role === 'assistant') && (m.content || '').trim())
        .slice(-Math.max(0, historyLimit))
        .map(m => ({ role: m.role, content: m.content }));
    return [
        { role: 'system', content: systemPrompt },
        ...past,
        { role: 'user', content: userText },
    ];
}

/** 调模型拿一条回复。带 max_tokens=8000 与 extractContent，与主聊/见面一致。 */
export async function callContactChat(input: CallContactChatInput): Promise<string> {
    const { api, systemPrompt, history, userText, historyLimit } = input;
    const messages = buildContactChatMessages(systemPrompt, history, userText, historyLimit);
    const response = await fetch(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
        body: JSON.stringify({
            model: api.model,
            messages,
            temperature: api.temperature ?? 0.85,
            max_tokens: 8000,
            stream: api.stream ?? false,
        }),
    });
    if (!response.ok) throw new Error(`API Error ${response.status}`);
    const data = await safeResponseJson(response);
    const content = extractContent(data);
    if (!content) throw new Error('模型返回了空回复，请重试或检查渠道/模型设置');
    return content;
}

/**
 * 多目标转发的落库排布（纯函数）。
 * 每个目标拿到一份完整副本，目标内消息按 0..n-1 严格递增；
 * 目标之间用 `(msgCount + 1)` 错开，保证任意两条消息时间戳都不相同
 * （DB 的 charId 索引按 timestamp 排序渲染，撞了会乱序）。
 */
export function buildForwardPlan(
    targetCharIds: string[],
    msgCount: number,
    baseTs: number,
): Array<{ charId: string; timestamps: number[] }> {
    return targetCharIds.map((charId, t) => {
        const charBaseTs = baseTs + t * (msgCount + 1);
        return {
            charId,
            timestamps: Array.from({ length: msgCount }, (_, i) => charBaseTs + i),
        };
    });
}

/** 把一段对话压成给「转述」用的摘要素材（纯字符串处理，不调模型）。 */
export function summarizeForRelay(history: Message[], limit = 12): string {
    const lines = history
        .filter(m => (m.role === 'user' || m.role === 'assistant') && (m.content || '').trim())
        .slice(-limit)
        .map(m => `${m.role === 'user' ? '用户' : '对方'}：${m.content.trim().replace(/\s+/g, ' ').slice(0, 120)}`);
    return lines.join('\n');
}
