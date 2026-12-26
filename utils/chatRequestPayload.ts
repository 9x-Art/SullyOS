/**
 * 聊天请求载荷统一构造器
 *
 * 设计目标：让"正常聊天"、"主动消息"、"emotion 副 API 评估"三条路径吃到的
 * 上下文材料完全一致——区别只在末尾各自追加的"现在你要做什么"指令。
 *
 * 三条路径过去各拼一遍 system prompt + 消息历史，导致主动消息缺音乐共听 /
 * HTML 模式 / 双语模式 / 麦当劳小程序等块；emotion eval 也容易跟主路径分叉。
 * 现在统一从这里走，避免再分叉。
 *
 * 顺序严格对齐 useChatAI.ts 的现有实现（line 629–793），保证现有行为字节级
 * 等价。新增 caller（runProactive）只是补齐了过去缺的字段。
 */

import type { CharacterProfile, UserProfile, GroupProfile, Emoji, EmojiCategory, Message, RealtimeConfig, TranslationConfig, OfflineConfig } from '../types';
import { ChatPrompts } from './chatPrompts';
import { buildVisualIdentityContext } from './visualIdentityContext';
import { shouldAttachMainVisionImages } from './mainVisionCapability';
import { injectMemoryPalace } from './memoryPalace/pipeline';
import { buildHtmlPrompt } from './htmlPrompt';
import { buildThinkingChainPrompt } from './thinkingChainPrompt';
import { buildMcdMiniAppContextBlock } from './mcdToolBridge';
import type { McdMiniAppSnapshot } from './mcdToolBridge';
import { buildLuckinMiniAppContextBlock, buildLuckinChatSystemBlock } from './luckinToolBridge';
import type { LuckinMiniAppSnapshot, LuckinChatState } from './luckinToolBridge';
import { isMcpChatAvailable } from './mcpClient';
import { buildMcpSystemBlock, MCP_TAIL_REMINDER } from './mcpToolBridge';
import { isToyAutoEnabled, buildToySystemBlock, TOY_TAIL_REMINDER } from './toyToolBridge';
import type { MusicCfg, Song, LyricLine, MusicPlaybackSnapshot, RecentTrackChange } from '../context/MusicContext';
import { isPromptBuildSkipped, isSystemMessageMergeEnabled } from './devDebug';
import { mergeSystemMessages } from './systemMessageMerge';
import { injectWorldbookDepthEntries, resolveWorldbookEntries } from './worldbook';
import { filterWorldbooksForScene, type WorldbookSceneId } from './worldbookScenes';
import { normalizeTranslationLangLabel } from './translationLang';
import { cleanApiMessages, flattenImageContentParts } from './promptMessageCleanup';
import { renderLocalContextGuidance } from './memoryPalace/recallRouter';
import { renderInteractionAdaptationGuidance } from './memoryPalace/interactionAdaptation';
import { renderDeepEngagementGuidance } from './memoryPalace/deepEngagement';
import { renderConversationEngagementGuidance } from './memoryPalace/conversationEngagement';
import type { ConversationEngagementAnalysis } from './memoryPalace/conversationEngagement';
import type { DeepEngagementAnalysis } from './memoryPalace/deepEngagement';
import type { RecallEntryPoint, RecallTrace } from './memoryPalace/trace';
import { loadCollaborationFileCabinetBlock } from '../features/collaboration/chatLibrary';
import { buildMoodStampLine } from './moodStamp';
import { buildPendingCardsInjection } from './pendingCards';
import { buildConversationTimeAnchor } from './conversationTimeAnchor';
import { buildRelationArchiveInjection } from './relationArchive';
import { buildArcInjection } from './storyArc';
import { getLocalDateKey } from './localDate';
import { buildCommonSenseCard, getGlobalCommonSense } from './globalCommonSense';
import { buildOfflineMainBlock, OFFLINE_TAIL_REMINDER } from './offlineMode/offlinePrompts';
import { isOfflineEnabled } from './offlineMode/offlineSettings';
import { buildGameCardsSystemBlock } from './gameCards';

export { cleanApiMessages, flattenImageContentParts } from './promptMessageCleanup';

export interface UserListeningContext {
    songName: string;
    artists: string;
    lyricWindow: string[];
    activeIdx: number;
}

export interface BuildChatPayloadInput {
    char: CharacterProfile;
    userProfile: UserProfile;
    /** 当前生成场景：传了就按条目的 scenes 过滤世界书；不传 = 不过滤（兼容旧调用方）。 */
    worldbookScene?: WorldbookSceneId;
    groups: GroupProfile[];
    emojis: Emoji[];
    categories: EmojiCategory[];
    /** 给 buildMessageHistory 用的完整历史（≤ contextLimit） */
    historyMsgs: Message[];
    /**
     * 给 buildSystemPrompt + memoryPalace 召回用的"较短近窗"。不传则等于 historyMsgs。
     * useChatAI 主路径里 React state 上限 200 条，DB 历史可能更长——保留这个区分。
     */
    recentMsgsHint?: Message[];
    contextLimit: number;
    /** 好友圈等子流程注入的高水位上下文标记（不传则不使用）。 */
    contextHighWaterMark?: number;
    /**
     * 额外的记忆召回提示词（拼进向量/BM25 检索的 context query）。
     * 用途：彼方等场景下，把"此刻在场的其他玩家名字 / 房间上下文"塞进召回 query，
     * 让角色能回忆起自己跟对面这些人的关系，而不是只按聊天历史召回。
     */
    recallQueryHint?: string;
    /** 只用于 Trace 和后续功能的作用域判断，不参与当前召回排序。 */
    recallEntryPoint?: RecallEntryPoint;

    // 实时世界 / 角色情绪
    realtimeConfig?: RealtimeConfig;
    /** 上一轮 emotion eval 产出的内心独白 */
    innerState?: string;

    // ── 活人系统 · L2 今日状态块 + 素材摘要（同入口注入，勿分头注入）──
    /** 今日状态块注入文本（buildTodayStateInjection 产出；一天一次生成，空串合法） */
    todayStateText?: string;
    /** 关系网/生活支线/承诺的素材摘要（账户近况 + openThread + lifeThread + promise，空串合法） */
    materialSummary?: string;

    // user 共听上下文（非 React 调用方可传 musicSnapshot 让 helper 自动算）
    userListeningContext?: UserListeningContext | null;
    isListeningTogether?: boolean;
    musicCfg?: MusicCfg;
    /** 备选：传一份原始播放快照，helper 内部按主路径同样的逻辑算 listening 三件套 */
    musicSnapshot?: MusicPlaybackSnapshot | null;
    /** 最近一次一起听途中换歌的记录（React 主路径显式传；snapshot 路径从快照里取） */
    recentTrackChange?: RecentTrackChange | null;

    // 模式开关
    translationConfig?: TranslationConfig | { enabled: boolean; sourceLang: string; targetLang: string };
    htmlMode?: { enabled: boolean; customPrompt?: string };
    thinkingChain?: { enabled: boolean; customPrompt?: string };
    mcdMiniSnap?: McdMiniAppSnapshot;
    luckinMiniSnap?: LuckinMiniAppSnapshot;
    /** 瑞幸聊天点单模式 (点"瑞一杯"激活, 角色直接调真实工具) */
    luckinChat?: LuckinChatState;
    /** 私聊线下模式配置（在线上玩线下）：开启时注入 buildOfflineMainBlock，覆盖默认纯聊天写法 */
    offlineConfig?: OfflineConfig;
    /**
     * 把历史里的多模态图片消息（content 数组 + image_url）压平成纯文本占位。
     * 彼方/小小窝等复用聊天历史、但配了独立 API 的场景必须开：目标模型可能不支持
     * 视觉输入（DeepSeek 等对 image_url 直接 400），且这些纯文本情景里 base64 图片
     * 只是把上下文撑爆的噪声（与群聊注入"不要把媒体当文本塞"同一约定）。
     */
    stripImages?: boolean;
}

export interface BuildChatPayloadResult {
    /** 完整 system prompt（含所有可选块） */
    systemPrompt: string;
    /** 已剥离双语标签的历史消息（emotion eval 也吃这份） */
    cleanedApiMessages: Array<{ role: string; content: any }>;
    /** [system, ...cleanedApiMessages, 末尾 bilingual reminder?] —— 主 API 直接发这个 */
    fullMessages: Array<{ role: string; content: any }>;
    /** 本轮记忆召回的脱敏 Trace；Prompt Build 被整体跳过时不存在。 */
    recallTrace?: RecallTrace;
    /** 调试用：bilingual / mcd 是否实际注入 */
    flags: {
        bilingualActive: boolean;
        mcdActive: boolean;
        luckinActive: boolean;
        luckinChatActive: boolean;
        mcpChatActive: boolean;
        toyChatActive: boolean;
        htmlActive: boolean;
        thinkingActive: boolean;
        promptBuildSkipped: boolean;
    };
}

/**
 * 用 MusicPlaybackSnapshot 算 user 共听上下文 —— 与 useChatAI.ts:636–666 行为一致。
 */
function deriveListeningFromSnapshot(
    snap: MusicPlaybackSnapshot | null | undefined,
    charId: string,
): { userListeningContext: UserListeningContext | null; isListeningTogether: boolean; musicCfg?: MusicCfg } {
    if (!snap) return { userListeningContext: null, isListeningTogether: false };
    const { current, playing, lyric, activeLyricIdx, listeningTogetherWith, cfg } = snap;
    let userListeningContext: UserListeningContext | null = null;
    if (current && playing && lyric.length > 0) {
        const idx = activeLyricIdx;
        if (idx >= 0) {
            const from = Math.max(0, idx - 2);
            const to = Math.min(lyric.length, idx + 2 + 1);
            const window = lyric.slice(from, to).map((l: LyricLine) => l.text);
            const activeIdx = idx - from;
            userListeningContext = {
                songName: current.name,
                artists: current.artists,
                lyricWindow: window,
                activeIdx,
            };
        }
    } else if (current && playing) {
        userListeningContext = {
            songName: current.name,
            artists: current.artists,
            lyricWindow: [],
            activeIdx: -1,
        };
    }
    const isListeningTogether = !!(userListeningContext && listeningTogetherWith.includes(charId));
    return { userListeningContext, isListeningTogether, musicCfg: cfg };
}

/** 换歌记录多久内算"刚刚"——超过就不再向 char 提起（一首歌的量级） */
const TRACK_CHANGE_FRESH_MS = 10 * 60 * 1000;

/**
 * 把原始换歌记录折算成"该 char 这一轮是否需要察觉换歌"。
 * 命中条件：char 换歌那刻在一起听名单里、还没重新加入、且换歌发生在刚才。
 * 导出仅为单测。
 */
export function deriveRecentTrackSwitchForChar(
    record: RecentTrackChange | null | undefined,
    charId: string,
    isListeningTogether: boolean,
): { songName: string; artists: string } | null {
    if (!record || isListeningTogether) return null;
    if (!record.charIds.includes(charId)) return null;
    if (Date.now() - record.at > TRACK_CHANGE_FRESH_MS) return null;
    return { songName: record.previousSong.name, artists: record.previousSong.artists };
}

/**
 * 构造完整 chat 请求载荷。三段式结构（稳定前缀 / 历史 / 易变尾段）：
 *
 *   1. injectMemoryPalace（向量召回挂到 char.memoryPalaceInjection）
 *   2. ChatPrompts.buildSystemPromptParts → { stable, volatileState, recencyTail }
 *   3. stable += 双语指令 / HTML 模式 / 思考链（按角色配置，变化慢）
 *   4. ChatPrompts.buildMessageHistory → apiMessages → 剥离旧双语标签 → cleanedApiMessages
 *   5. volatileTail = volatileState + 麦当劳/瑞幸/瑞一杯实时快照块
 *   6. stable += 通用 MCP 工具块（工具清单持久化，变化慢）
 *   7. volatileTail += recencyTail（总纲+「回到你自己」钢印，永远最后）
 *   8. fullMessages = [stable system, ...cleanedApiMessages, volatileTail system]
 *   9. fullMessages.push（末尾双语 reminder / MCP reminder）
 *
 * 设计动机：稳定前缀不含分钟级时间戳/召回/buff → 中转的 prompt 前缀缓存能跨轮命中
 * （TTFT 直降）；易变状态贴着生成点，时间/情绪拿到最强 recency 注意力。
 *
 * emotion eval 吃 (systemPrompt=stable+volatileTail 拼接, cleanedApiMessages) ——
 * 信息与主 API 完全一致，仅易变段的位置不同（主 API 在历史后，eval 拼在 system 文本里）。
 */
export async function buildChatRequestPayload(input: BuildChatPayloadInput): Promise<BuildChatPayloadResult> {
    const {
        char, userProfile, groups, historyMsgs, contextLimit,
        realtimeConfig, innerState,
        translationConfig, htmlMode, thinkingChain, mcdMiniSnap, luckinMiniSnap, luckinChat,
        offlineConfig,
    } = input;
    // 角色可见性必须在统一载荷层再次收口。UI 聊天、1.0 本地主动消息、2.0 推送、
    // 彼方/小小窝等调用方各自维护筛选很容易漏掉一条路径；一旦把全量表情传进来，
    // 模型既会看到其他角色的专属表情，历史里的同名表情也可能反查到错误 URL。
    // 即使调用方已经过滤过，重复过滤仍是幂等的。
    const { emojis, categories } = ChatPrompts.filterVisibleEmojis(
        input.emojis,
        input.categories,
        char.id,
    );
    const recentMsgsHint = input.recentMsgsHint ?? historyMsgs;

    // 线下模式提前算好（2026-11-22 按 qs 对齐）：历史构建（间隔提示）、system 构建（规则接管）、
    // 输出格式让位（HTML/思考链）与末尾 Reminder 都要用。
    const offlineActive = isOfflineEnabled(offlineConfig);

    if (isPromptBuildSkipped()) {
        const { apiMessages } = ChatPrompts.buildMessageHistory(historyMsgs, contextLimit, char, userProfile, emojis);
        const cleanedApiMessages = cleanApiMessages(input.stripImages ? flattenImageContentParts(apiMessages) : apiMessages);
        console.warn('[DevDebug] Prompt Build skipped: sending chat history without system prompt injection.');
        return {
            systemPrompt: '',
            cleanedApiMessages,
            fullMessages: [...cleanedApiMessages],
            flags: {
                bilingualActive: false,
                mcdActive: false,
                luckinActive: false,
                luckinChatActive: false,
                mcpChatActive: false,
                toyChatActive: false,
                htmlActive: false,
                thinkingActive: false,
                promptBuildSkipped: true,
            },
        };
    }

    // ── 1. Memory Palace 向量召回 ─────────────────────────
    const recallTrace = await injectMemoryPalace(
        char,
        recentMsgsHint,
        input.recallQueryHint,
        userProfile?.name,
        { entryPoint: input.recallEntryPoint ?? 'chat_payload' },
    );

    // ── 2. 解析音乐共听（如果 caller 没显式给，就从 snapshot 推） ──
    let userListeningContext = input.userListeningContext;
    let isListeningTogether = input.isListeningTogether;
    let musicCfg = input.musicCfg;
    let recentTrackChange = input.recentTrackChange;
    if (userListeningContext === undefined && input.musicSnapshot !== undefined) {
        const derived = deriveListeningFromSnapshot(input.musicSnapshot, char.id);
        userListeningContext = derived.userListeningContext;
        isListeningTogether = derived.isListeningTogether;
        musicCfg = derived.musicCfg ?? musicCfg;
        if (recentTrackChange === undefined) recentTrackChange = input.musicSnapshot?.recentTrackChange ?? null;
    }
    // 换歌察觉：char 换歌那刻在一起听、还没重新加入 → 下一轮回复里注入"歌切了"的提示
    const recentTrackSwitch = deriveRecentTrackSwitchForChar(recentTrackChange, char.id, !!isListeningTogether);

    // ── 3. buildSystemPromptParts 核心（三段式） ──────────
    // stable → 消息数组第一条 system（前缀稳定，吃 prompt cache）；
    // volatileTail → 历史消息之后的 system（时间/召回/buff/日程/音乐等实时状态 + 点单类模式块）；
    // recencyTail（总纲+「回到你自己」钢印）最后拼进 volatileTail 末尾，保证它是模型
    // 开口前读到的最后内容 —— 双语/HTML/思考链等格式块都只能拼在 stable 里、排它前面。
    const parts = await ChatPrompts.buildSystemPromptParts(
        char, userProfile, groups, emojis, categories, recentMsgsHint,
        realtimeConfig, innerState || undefined,
        userListeningContext ?? null,
        !!isListeningTogether,
        musicCfg,
        recentTrackSwitch,
        // 线下模式接管 ChatApp 规则开头（手机聊天 / 不要输出行为 → 面对面 + 旁白格式）
        offlineActive,
        input.worldbookScene,
    );
    let systemPrompt = parts.stable;
    let volatileTail = parts.volatileState;

    // ── 3.2b 角色视觉拓展（2026-12-16）────────────────────────
    // 把用户头像/双方最近表情包/角色头像作为身份视觉线索注入 stable（吃前缀缓存）。
    // 真图是否直传由主模型视觉门控决定；不支持的模型只拿文字标签，绝不 400。
    // 整段包 try/catch：视觉线索是增强项，任何失败都静默跳过，不影响主聊天。
    let visualImageBlock: { role: string; content: any } | null = null;
    try {
        const visual = await buildVisualIdentityContext({ char, userProfile, emojis, historyMsgs });
        if (visual.text) systemPrompt += '\n' + visual.text;
        // stripImages（彼方/小小窝等纯文本 API）时也不带图，避免把图塞进不该收图的目标。
        if (visual.images.length && !input.stripImages && shouldAttachMainVisionImages()) {
            const content: any[] = [{ type: 'text', text: '[视觉线索·身份] 按顺序对应：' + visual.images.map(v => v.label).join('、') + '。]' }];
            for (const img of visual.images) {
                content.push({ type: 'image_url', image_url: { url: img.url } });
            }
            visualImageBlock = { role: 'user', content };
        }
    } catch { /* 视觉线索增强失败静默，不阻塞主链路 */ }

    // ── 3.3 聊天小互动：掷骰子 / 石头剪刀布（能力说明，稳定段）──
    // 模型想玩时用 [[DICE]] / [[DICE:N]] / [[RPS]]，由 chatParser 落结果卡（RPS 手势本地随机）。
    // 双方各自独立，不写"谁赢"，纯气氛互动。
    systemPrompt += `\n\n${buildGameCardsSystemBlock()}`;

    // ── 3.5 消息撤回 / 写信 / 送礼 / 商城互动能力块 ──
    // 已迁移为内置预设条目（recallMsgRules / letterRules / giftRules /
    // shopInteractionRules），由 promptAssembler 在 stable 段注入，
    // 顺序为「表达底线之后、双语/HTML/思考链之前」，与旧版手动追加一致。
    // 如需按角色/用户开关，可在预设编辑中调整。

    // ── 4. 双语指令注入 ───────────────────────────────────
    const sourceLang = normalizeTranslationLangLabel(translationConfig?.sourceLang);
    const targetLang = normalizeTranslationLangLabel(translationConfig?.targetLang);
    const bilingualActive = !!(translationConfig?.enabled && sourceLang && targetLang);
    if (bilingualActive && translationConfig && !offlineActive) {
        systemPrompt += `\n\n[CRITICAL: 双语输出模式 - 必须严格遵守]
你的每句话都必须用以下XML标签格式输出双语内容：
<翻译>
<原文>${sourceLang}内容</原文>
<译文>${targetLang}内容</译文>
</翻译>

规则：
- 每句话单独包裹一个<翻译>标签
- 多句话就输出多个<翻译>标签，一句一个
- <翻译>标签外不要写任何文字
- 表情包命令 [[SEND_EMOJI: ...]] 放在所有<翻译>标签外面
- 引用命令 [[QUOTE: ...]] 也放在所有<翻译>标签外面；引用内容请原样照抄用户说过的原文（不要翻译、不要包<翻译>标签）

示例（${sourceLang}→${targetLang}）：
<翻译>
<原文>こんにちは！</原文>
<译文>你好！</译文>
</翻译>
<翻译>
<原文>今日は何する？</原文>
<译文>今天做什么？</译文>
</翻译>`;
    }

    // ── 5. HTML 卡片模式 ─────────────────────────────────
    // 线下模式让位（2026-11-22 按 qs 对齐）：线下是「旁白+台词」文本输出，HTML 卡片格式会把它冲掉。
    const htmlActive = !!htmlMode?.enabled && !offlineActive;
    if (htmlActive) {
        systemPrompt += `\n\n${buildHtmlPrompt(htmlMode?.customPrompt)}`;
    }

    // ── 6. 思考链提示词 ───────────────────────────────────
    // 线下模式让位：思考链要求先输出一段独白，会把「旁白+台词交替」的格式打乱（qs 同款处理）。
    const thinkingActive = !!thinkingChain?.enabled && !offlineActive;
    if (thinkingActive) {
        const userName = (userProfile?.name && userProfile.name.trim()) || '用户';
        systemPrompt += `\n\n${buildThinkingChainPrompt(char.name, userName)}`;
        const extra = (thinkingChain?.customPrompt || '').trim();
        if (extra) {
            systemPrompt += `\n\n## 用户对内心独白的额外要求\n${extra}`;
        }
    }

    // ── 6.5 私聊线下模式（在线上玩线下）──
    // 追加在稳定 system 段（双语/HTML/思考链之后），覆盖 ChatApp 默认的「纯聊天」写法；
    // 人设/记忆/关系史全部留在上游 system，这里只改「输出格式层」，不替换角色是谁。
    // 离线激活时双语走 buildOfflineMainBlock 内的兼容指令（上方标准双语已跳过）。
    if (isOfflineEnabled(offlineConfig)) {
        const offUserName = (userProfile?.name && userProfile.name.trim()) || '用户';
        systemPrompt += `\n\n${buildOfflineMainBlock({
            char,
            userName: offUserName,
            cfg: offlineConfig,
            bilingual: bilingualActive ? { active: true, sourceLang, targetLang } : undefined,
        })}`;
    }

    // ── 7. 历史消息构造 ───────────────────────────────────
    const { apiMessages } = ChatPrompts.buildMessageHistory(historyMsgs, contextLimit, char, userProfile, emojis, undefined, { offlineMode: offlineActive });

    // ── 8. 剥离历史里旧的双语标签（stripImages 时先压平 image_url → 纯文本占位） ──
    const cleanedApiMessages = cleanApiMessages(input.stripImages ? flattenImageContentParts(apiMessages) : apiMessages);
    const resolvedWorldbookEntries = resolveWorldbookEntries(
        filterWorldbooksForScene(char.mountedWorldbooks || [], input.worldbookScene),
        cleanedApiMessages,
        char.name,
        userProfile.name,
    );
    const messagesWithWorldbookDepth = injectWorldbookDepthEntries(
        cleanedApiMessages,
        resolvedWorldbookEntries.filter(entry => entry.position === 4),
    );

    // ── 9. 麦当劳小程序上下文（购物车/菜单实时快照 → 易变尾段） ──
    const mcdActive = !!mcdMiniSnap?.open;
    if (mcdActive) {
        const block = buildMcdMiniAppContextBlock(mcdMiniSnap, userProfile?.name || '用户');
        if (block) {
            volatileTail += block;
        }
    }

    // ── 9b. 瑞幸小程序上下文（同上，易变尾段） ──
    const luckinActive = !!luckinMiniSnap?.open;
    if (luckinActive) {
        const block = buildLuckinMiniAppContextBlock(luckinMiniSnap, userProfile?.name || '用户');
        if (block) {
            volatileTail += block;
        }
    }

    // ── 9c. 瑞幸聊天点单模式 (角色直接调真实工具；含实时定位/会话状态 → 易变尾段) ──
    const luckinChatActive = !!luckinChat?.active;
    if (luckinChatActive) {
        const block = buildLuckinChatSystemBlock(luckinChat, recentMsgsHint, userProfile?.name || '用户');
        if (block) {
            volatileTail += block;
        }
    }

    // ── 9d. 通用 MCP 工具模式 (用户自配的远程 MCP 服务器, 见 docs/mcp-client.md) ──
    // 工具清单来自持久化的发现结果，变化很慢 → 稳定段。
    const mcpChatActive = isMcpChatAvailable(char.id);
    if (mcpChatActive) {
        const block = buildMcpSystemBlock(userProfile?.name || '用户', char.id);
        if (block) {
            systemPrompt += block;
        }
    }

    // ── 9e. 共振（蓝牙玩具）自主模式：仅授权且开了自主的角色注入能力块 ──
    const toyChatActive = isToyAutoEnabled(char);
    if (toyChatActive) {
        const toyBlock = buildToySystemBlock(char, userProfile?.name || '用户');
        if (toyBlock) systemPrompt += toyBlock;
    }

    // ── 10. recency 钢印归位 + 组装 fullMessages ─────────
    // 本地语境分析只在 ChatApp 主回复使用：它告诉主模型“这句话此刻在做什么”，
    // 不指定具体记忆答案、不改变角色人格，也不进入其他 App 的专属写作提示。
    // 各渲染函数在对应 featureFlags 关闭时返回空串（fail-open）→ 开关全关时本段零注入。
    if (input.recallEntryPoint === 'chat_app') {
        volatileTail += renderLocalContextGuidance(recallTrace.contextAnalyzer);
        volatileTail += renderInteractionAdaptationGuidance(recallTrace.interactionAdaptation?.analysis);
        const engagementTrace = recallTrace.deepEngagement;
        if (engagementTrace?.engine === 'legacy_depth') {
            volatileTail += renderDeepEngagementGuidance(engagementTrace.analysis as DeepEngagementAnalysis | undefined);
        } else if (engagementTrace?.engine === 'conversation_v2') {
            // M3 核心原则常驻；分析结果只决定是否在后面追加当轮状态策略。
            volatileTail += renderConversationEngagementGuidance(
                engagementTrace.analysis as ConversationEngagementAnalysis | undefined,
            );
        }
        if (char.chatCollaborationEnabled) {
            volatileTail += await loadCollaborationFileCabinetBlock(
                char.id,
                historyMsgs,
                userProfile?.name || '用户',
            );
        }
    }

    // ── 10.4 全局世界常识（所有角色共用一份，不是「关于某个角色自己」）──
    // 2026-12-08：原 coreFacts 五栏语义错位（角色自我事实）已下线，改成设置页一个全局框。
    // 全文每轮必到、不靠关键词触发，避免世界书「问句没触发词就整条消失」的坑。
    // 无配置时零注入，老用户完全无感。
    try {
        const commonSenseCard = buildCommonSenseCard(getGlobalCommonSense());
        if (commonSenseCard) volatileTail += `\n${commonSenseCard}\n`;
    } catch { /* 常识装配失败静默吞错，永不阻塞主链路 */ }

    // ── 10.5 活人系统 · L2 今日状态块 + 素材摘要注入（三家共用装配层，一次全链路生效）──
    // 今日状态块（今天的心情/在忙/对你的状态）+ 关系网/生活支线/承诺素材摘要，同入口注入，勿分头。
    // 空串合法（没素材就优雅降级），附加系统失败静默吞错、永不阻塞主链路。
    // ⚠️ 预留 B 接口：主聊流的「哄/吵识别」将来把当轮情感微调结果接在这里（tuneTodayState）。
    const l2StateBlock = (input.todayStateText || '').trim();
    const l2Material = (input.materialSummary || '').trim();
    if (l2StateBlock || l2Material) {
        const l2Parts = [l2StateBlock, l2Material].filter(Boolean).join('\n');
        // 转述约束：这是你脑内的记忆，不是设定文档。你心里没有「档案/关系网/备注」这些概念，
        // 聊到「身边人」时用真人语气自然带出（随口提到某人、带点自己的态度），
        // 被问到就聊你们之间真实的事——绝不整段复述设定、不一口气全倒、不像介绍角色卡一样念。
        volatileTail += `\n### 你身边的人和事（你的记忆，不是台词稿）
${l2Parts}

以上是你脑内的记忆——你心里没有「设定」「档案」「关系网」这些概念，TA 也认识这些人，不需要你解释"谁是谁"。聊到某个人时，用你平时说话的口吻自然带出来（比如"他是我同事""我好久没见他了"），被问到具体某个人就聊你们之间真实发生的事，**不要整段背资料、不要一口气全倒、不要像念角色卡一样介绍**。\n`;
    }

    // ── 10.6 情绪印章（user 主动申报的今日心情，当天有效；独立注入，不依赖 L2 素材）──
    try {
        const stampLine = buildMoodStampLine();
        if (stampLine) volatileTail += `\n${stampLine}\n`;
    } catch { /* 印章失败静默，永不阻塞主链路 */ }

    // 主线（Story Arc · 借鉴 LiToT）：告诉角色当前处于哪个阶段、哪些节点是他已知的安排。
    // 只在角色开了主线时注入；放在关系档案之前。
    try {
        const arcBlock = buildArcInjection(char, getLocalDateKey());
        if (arcBlock) volatileTail += `\n${arcBlock}\n`;
    } catch { /* 主线注入失败静默 */ }

    // 关系档案（借鉴 LiToT）：关系阶段 / 温度 / 14 天走势 / 关系核心。
    // 放在卡片提醒之前、钢印之前，让「你们是什么」参与当轮回应。
    try {
        const relationBlock = buildRelationArchiveInjection(char);
        if (relationBlock) volatileTail += `\n${relationBlock}\n`;
    } catch { /* 关系档案注入失败静默 */ }

    // 未处理卡片提醒（借鉴 LiToT）：扫最近消息找还没被点开的发起卡，
    // 明确告诉模型「你发的你知道、别重发；对方没点不是拒绝」。
    // 放在钢印之前，避免抢掉「关于对方的表达」的最后位置。
    try {
        const pendingCards = buildPendingCardsInjection(historyMsgs);
        if (pendingCards) volatileTail += `\n${pendingCards}\n`;
    } catch { /* 卡片扫描失败静默，永不阻塞主链路 */ }

    // 对话时间锚点（贴生成点）：用户上条消息 / 你上次回复各是何时、距今多久；
    // 超过 10 分钟明禁「刚刚/刚才」——治「隔几小时还当刚说过」。放钢印前。
    try {
        const anchor = buildConversationTimeAnchor(char, historyMsgs, Date.now());
        if (anchor) volatileTail += `\n${anchor}\n`;
    } catch { /* 时间锚点失败静默，永不阻塞主链路 */ }

    // 「关于对方的表达」+「回到你自己」必须是易变尾段的最后内容：修复旧版把双语/HTML/
    // 思考链/点单块拼在钢印之后、模型开口前最后读到的是格式说明书的问题。
    volatileTail += parts.recencyTail;

    // 结构：[稳定 system] + [历史消息] + [易变状态 system] (+ 末尾 reminder)。
    // 稳定前缀不再包含分钟级时间戳等易变内容 → 支持前缀缓存的中转能跨轮命中；
    // 易变状态贴着生成点注入，时间/情绪/日程反而拿到最强 recency 注意力。
    // 注意：instant push 的 worker 端情绪评估把 messages[0] 当 system、messages[1..]
    // 展平为对话历史 —— 易变尾段会以「[系统]: …」行出现在历史末尾，信息不丢。
    const fullMessages: Array<{ role: string; content: any }> = [
        { role: 'system', content: systemPrompt },
        // 身份视觉图块：放在稳定 system 之后、历史之前，作为一条带图的 user 消息。
        ...(visualImageBlock ? [visualImageBlock] : []),
        ...messagesWithWorldbookDepth,
        { role: 'system', content: volatileTail },
    ];
    if (bilingualActive) {
        fullMessages.push({
            role: 'system',
            content: `[Reminder: 每句话必须用 <翻译><原文>...</原文><译文>...</译文></翻译> 标签包裹。一句一个标签。绝对不能省略。]`,
        });
    }
    if (mcpChatActive) {
        fullMessages.push({ role: 'system', content: MCP_TAIL_REMINDER });
    }
    if (toyChatActive) {
        fullMessages.push({ role: 'system', content: TOY_TAIL_REMINDER });
    }
    // 线下模式末尾 Reminder（2026-11-22 按 qs 对齐）：格式在生成点前再钉一次，
    // 防止被「少铺垫」「只写你自己的话」这类尾部提示压过去（表现为「有时有旁白有时没有」）。
    if (offlineActive) {
        fullMessages.push({ role: 'system', content: OFFLINE_TAIL_REMINDER });
    }

    // Dev 开关：多条 system 合并成开头一条，A/B 对照中转适配层对多 system 的计量行为。
    let finalMessages = fullMessages;
    if (isSystemMessageMergeEnabled()) {
        finalMessages = mergeSystemMessages(fullMessages);
        console.warn(`[DevDebug] Merge system messages: ${fullMessages.length} → ${finalMessages.length} messages (system ${fullMessages.length - finalMessages.length + 1} → 1).`);
    }

    return {
        // 返回给情绪评估 / 调试查看器的仍是"完整拼接"——信息与主 API 完全一致，
        // 只是主 API 的实际消息结构把易变尾段放在历史之后（见上）。
        systemPrompt: systemPrompt + volatileTail,
        cleanedApiMessages: messagesWithWorldbookDepth,
        fullMessages: finalMessages,
        recallTrace,
        flags: { bilingualActive, mcdActive, luckinActive, luckinChatActive, mcpChatActive, toyChatActive, htmlActive, thinkingActive, promptBuildSkipped: false },
    };
}
