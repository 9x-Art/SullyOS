
import { CharacterProfile, UserProfile, Message, Emoji, EmojiCategory, GroupProfile, RealtimeConfig, DailySchedule } from '../types';
import { ContextBuilder } from './context';
import { assembleSystemPrompt } from './promptAssembler';
import { getBuiltinPreset } from './builtinPreset';
import { resolveActivePreset } from './presetStorage';
import { DB } from './db';
import { normalizeMessageContent, stickerNameFromUrl, theaterWhenPhrase } from './messageFormat';
import { shouldAttachMainVisionImages } from './mainVisionCapability';
import { stickerScopeHint, stickerScopeOf, stickerScopedName } from './stickerScope';
import { formatTransferRecord } from './transferFormat';
import { computeCurrentListening, getCurrentSlot } from './charMusicSchedule';
import { getCharLyricSnippet } from './charLyricCache';
import { MusicCfg, loadMusicCfgStandalone } from '../context/MusicContext';
import { RealtimeContextManager, NotionManager, FeishuManager, defaultRealtimeConfig } from './realtimeContext';
import { isScheduleFeatureOn } from './scheduleFeature';
import { VOICE_ACTING_GUIDE } from './minimaxTts';
import { FISH_VOICE_ACTING_GUIDE } from './fishAudioTts';
import { getTtsProvider, getVoicePromptOverride } from './ttsProvider';
import { resolveCharTimeZone, nowInTimeZone } from './timezone';
import { buildLifeRecordInjection } from './lifeRecords';
import { getCharNameById } from './charNameRegistry';
import { buildImageGenInjection } from '../utils/imageGenConfig';
import { buildCheckinInjection } from './checkin';
import { buildInnerVoiceInjection, loadInnerVoiceCfg } from './innerVoice';
import { buildAppUsageSummary } from './appUsage';
import { buildLexiconInjection } from './slangStorage';
import { getLocalDateKey } from './localDate';
import { getDailyScheduleForChar } from './dailySchedule';
import { buildPlaceBlock } from './placeState';
import { formatRelativeAge } from './groupChat/relativeTime';
import type { WorldbookSceneId } from './worldbookScenes';

/**
 * 私聊"近期群活动"的新鲜度窗口（评审 9.2 第一层）：
 * 只把最近 2 小时的群消息灌进私聊上下文。更早的属于"过去的事"，
 * 不该每一条私聊都随身携带 —— 这是"群里聊完私聊立刻提这事"体感的第二道闸。
 */
export const GROUP_CONTEXT_FRESH_MS = 2 * 60 * 60 * 1000;
/** 私聊群上下文的每群默认条数（原 80，降到 20；群设置里仍可按群覆盖） */
export const DEFAULT_PRIVATE_GROUP_CAP = 20;

// 语音格式指导按当前 TTS 服务商二选一：用 MiniMax 才注入 MiniMax 那套（含 <#秒#> 停顿标记），
// 用鱼声则注入鱼声版（去掉 MiniMax 专属标记，改用标点 / 省略号控制停顿）。
// 用户在「设置 → 其他 API → 语音提示词」里自定义过该服务商的指南时，优先用用户那份；留空则回退内置默认。
const voiceActingGuide = (): string => {
  const provider = getTtsProvider();
  const custom = getVoicePromptOverride(provider);
  if (custom) return custom;
  return provider === 'fishaudio' ? FISH_VOICE_ACTING_GUIDE : VOICE_ACTING_GUIDE;
};

// 群活动注入专用：把一条群消息压成"适合塞进别人私聊背景"的短文本。
// 关键：image 消息的 content 是 base64（群里发图走 processImage 压成 JPEG，单张几十 KB），
// 卡片是大段 JSON，emoji 是图床 URL——这些原样内联进每位成员的私聊 system prompt
// 都是纯噪声，base64 图片更会把上下文直接撑爆（几张群图就能顶到 8w+ 字符，
// 解散群后该角色私聊上下文从 ~10w 掉回 ~3w 即由此而来）。
// 注意：私聊自己的历史不会有这个问题，buildMessageHistory 把图片走 image_url 结构化字段、
// 文本里只留 [User sent an image] 标记；这里只是把同样的"不要把媒体当文本塞"对齐到群注入。
// 处理方式：只内联纯文本（超长截断），其余一律占位符。
const GROUP_MSG_TEXT_CAP = 500;
function summarizeGroupMsgContent(m: Message): string {
    const meta = (m.metadata as any) || {};
    switch (m.type) {
        case 'image': return '[图片]';
        case 'emoji': return '[表情]';
        case 'interaction': return '[戳了戳]';
        // 转账保持轻占位符, 不迁 [[记录:TRANSFER]] —— 这里是别人对话的背景叙述, 整片都是
        // [图片]/[表情] 式短占位, 混重型 tag 破坏局部一致; 对它的模仿 transferFormat 的
        // BARE_TRANSFER_RE 兜得住。
        case 'transfer': return `[转账${meta.amount ?? ''}]`;
        case 'social_card': return `[分享帖子${meta.post?.title ? '：' + meta.post.title : ''}]`;
        case 'chat_forward': return '[转发的聊天记录]';
        case 'xhs_card': return '[小红书笔记]';
        case 'fanwai_card': return '[番外]';
        case 'fanwai_idea': return '[写作灵感]';
        case 'place_card': return `[地点更新${meta.placeCard?.name ? `：去了${meta.placeCard.name}` : ''}]`;
        case 'dice_card': return `[掷骰子${meta.diceCard?.value ? `：${meta.diceCard.value}点` : ''}]`;
        case 'rps_card': return `[猜拳${meta.rpsCard?.choice ? `：${meta.rpsCard.choice}` : ''}]`;
        case 'score_card': return '[评分卡]';
        case 'music_card': return '[分享音乐]';
        case 'mcd_card': return '[麦当劳点餐]';
        case 'html_card': return '[HTML卡片]';
        case 'news_card': return '[新闻卡片]';
        case 'trpg_card': return `[TRPG游戏片段${meta.trpg?.gameTitle ? '：《' + meta.trpg.gameTitle + '》' : ''}]`;
        case 'novel_card': return `[笔友会小说章节${meta.novel?.bookTitle ? '：《' + meta.novel.bookTitle + '》' : ''}]`;
        case 'world_card': return `[家园生活记录${meta.worldName ? '：' + meta.worldName : ''}]`;
        case 'sim_card': return `[一段回忆${meta.simCard?.theme ? '：' + meta.simCard.theme : ''}]`;
        case 'phone_card': return `[手机内容${meta.phoneCard?.title ? '：' + meta.phoneCard.title : ''}]`;
        case 'group_topic_card': return `[群聊公共话题盒${meta.groupTopicBox?.title ? '：' + meta.groupTopicBox.title : ''}] ${meta.groupTopicBox?.summary || m.content || ''}`;
        default: {
            const c = typeof m.content === 'string' ? m.content : '';
            // 兜底：任何 data:/http(s) 链接都不内联，防止异常/未来新增类型漏网
            if (/^(data:|https?:\/\/)/i.test(c.trim())) return '[媒体]';
            return c.length > GROUP_MSG_TEXT_CAP ? c.slice(0, GROUP_MSG_TEXT_CAP) + '…' : c;
        }
    }
}

export const ChatPrompts = {
    // 格式化时间戳（tz 非空时按该时区折算墙上时间，用于自定义时区角色）
    formatDate: (ts: number, tz?: string) => {
        const d = nowInTimeZone(tz, new Date(ts));
        return `${d.getFullYear()}-${(d.getMonth()+1).toString().padStart(2,'0')}-${d.getDate().toString().padStart(2,'0')} ${d.getHours().toString().padStart(2,'0')}:${d.getMinutes().toString().padStart(2,'0')}`;
    },

    // 带星期的历史时间戳（时间维稳 · 2026-11-17）：
    // 旧的 formatDate 只给日期+时分，模型降智时想回答"昨天周几"没有第二个锚点，
    // 容易把周一读成周日。这里在每条历史消息的时间戳上补一个"周X"，与日期取自
    // 同一个折算后的 Date，保证日期与星期自洽（不重复踩 nowInTimeZone 的坑）。
    // 刻意新增方法而不改 formatDate 本体：后者被 datePrompts / collectionVisit /
    // 时区测试依赖，改了会双份 Inject 或打破逐字断言。
    formatDateWithWeekday: (ts: number, tz?: string) => {
        const d = nowInTimeZone(tz, new Date(ts));
        const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
        return `${d.getFullYear()}-${(d.getMonth()+1).toString().padStart(2,'0')}-${d.getDate().toString().padStart(2,'0')} ${d.getHours().toString().padStart(2,'0')}:${d.getMinutes().toString().padStart(2,'0')} ${days[d.getDay()]}`;
    },

    // 格式化时间差提示（tz 影响「深夜/清晨」判断，时差本身不变）
    getTimeGapHint: (lastMsg: Message | undefined, currentTimestamp: number, tz?: string, offline?: boolean): string => {
        if (!lastMsg) return '';
        const diffMs = currentTimestamp - lastMsg.timestamp;
        const diffMins = Math.floor(diffMs / (1000 * 60));
        const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
        const currentHour = nowInTimeZone(tz, new Date(currentTimestamp)).getHours();
        const isNight = currentHour >= 23 || currentHour <= 6;
        if (diffMins < 10) return '';
        // 线下模式（2026-11-22 按 qs 对齐）：你们在同一个空间，「距离上一条消息多久」根本不成立
        // （没有消息这回事），换成「你们之间安静了多久」——沉默是相处的一部分，不是延迟或掉线。
        if (offline) {
            if (diffMins < 60) return `[系统提示: 你们之间安静了 ${diffMins} 分钟。无话的间隙也是相处，不必急着用话填满。]`;
            if (diffHours < 6) return isNight
                ? `[系统提示: 你们之间安静了 ${diffHours} 小时。夜已经深了。]`
                : `[系统提示: 你们之间安静了 ${diffHours} 小时。对方可能走开了一会儿，也可能只是没说话。]`;
            if (diffHours < 24) return `[系统提示: 你们之间安静了 ${diffHours} 小时。]`;
            const quietDays = Math.floor(diffHours / 24);
            return `[系统提示: 你们之间安静了 ${quietDays} 天。按你们的关系做出反应（想念、生气、担心，或者只是继续待着）。]`;
        }
        if (diffMins < 60) return `[系统提示: 距离上一条消息: ${diffMins} 分钟。短暂的停顿。]`;
        if (diffHours < 6) {
            if (isNight) return `[系统提示: 距离上一条消息: ${diffHours} 小时。现在是深夜/清晨。沉默是正常的（正在睡觉）。]`;
            return `[系统提示: 距离上一条消息: ${diffHours} 小时。用户离开了一会儿。]`;
        }
        if (diffHours < 24) return `[系统提示: 距离上一条消息: ${diffHours} 小时。很长的间隔。]`;
        const days = Math.floor(diffHours / 24);
        return `[系统提示: 距离上一条消息: ${days} 天。用户消失了很久。请根据你们的关系做出反应（想念、生气、担心或冷漠）。]`;
    },

    // 按角色可见性过滤表情包分类与表情。
    // 规则与 Chat.tsx 的 visibleCategories / aiVisibleEmojis 保持一致：
    // 分类未设 allowedCharacterIds（或为空）= 所有角色可见；否则只有名单内角色可见。
    // 表情若属于一个对该角色不可见的分类，则一并隐藏（无 categoryId 的表情始终可见）。
    // 主动消息（proactive）等不经过 Chat.tsx UI 的路径必须复用本函数，
    // 否则角色会在主动消息里用到不属于自己范围的表情包。
    filterVisibleEmojis: (
        emojis: Emoji[],
        categories: EmojiCategory[],
        charId: string,
    ): { emojis: Emoji[]; categories: EmojiCategory[] } => {
        const visibleCategories = categories.filter(cat => {
            if (!cat.allowedCharacterIds || cat.allowedCharacterIds.length === 0) return true;
            return cat.allowedCharacterIds.includes(charId);
        });
        const hiddenIds = new Set(
            categories.filter(c => !visibleCategories.some(vc => vc.id === c.id)).map(c => c.id),
        );
        const visibleEmojis = hiddenIds.size === 0
            ? emojis
            : emojis.filter(e => !e.categoryId || !hiddenIds.has(e.categoryId));
        return { emojis: visibleEmojis, categories: visibleCategories };
    },

    // 构建表情包上下文
    buildEmojiContext: (emojis: Emoji[], categories: EmojiCategory[]) => {
        if (emojis.length === 0) return '无';
        
        const grouped: Record<string, string[]> = {};
        const catMap: Record<string, string> = { 'default': '通用' };
        categories.forEach(c => catMap[c.id] = c.name);
        
        emojis.forEach(e => {
            const cid = e.categoryId || 'default';
            if (!grouped[cid]) grouped[cid] = [];
            grouped[cid].push(e.name);
        });
        
        return Object.entries(grouped).map(([cid, names]) => {
            const cName = catMap[cid] || '其他';
            return `${cName}: [${names.join(', ')}]`;
        }).join('; ');
    },

    // 构建 System Prompt（拼接版，给主动消息等单串消费方；聊天主路径用 buildSystemPromptParts）
    buildSystemPrompt: async (
        char: CharacterProfile,
        userProfile: UserProfile,
        groups: GroupProfile[],
        emojis: Emoji[],
        categories: EmojiCategory[],
        currentMsgs: Message[],
        realtimeConfig?: RealtimeConfig,
        evolvedNarrative?: string,
        userListeningContext?: {
            songName: string;
            artists: string;
            lyricWindow: string[];
            activeIdx: number;
        } | null,
        isListeningTogether?: boolean,
        musicCfg?: MusicCfg,
        /** 当前生成场景：传了就按世界书条目的 scenes 过滤 stable 段；不传 = 不过滤。 */
        scene?: WorldbookSceneId,
    ): Promise<string> => {
        const parts = await ChatPrompts.buildSystemPromptParts(
            char, userProfile, groups, emojis, categories, currentMsgs,
            realtimeConfig, evolvedNarrative, userListeningContext, isListeningTogether, musicCfg,
            undefined, undefined, scene,
        );
        return parts.stable + parts.volatileState + parts.recencyTail;
    },

    /**
     * 构建 System Prompt —— 三段式。
     *
     * - stable：人设/世界书/印象/记忆库/行为规范/语音等「几轮甚至几天不变」的内容。
     *   作为消息数组第一条 system。前缀稳定 → 支持前缀缓存的中转能命中 prompt cache，
     *   几万 token 的 prefill 不用每轮重算（TTFT 直降）。
     * - volatileState：当前时间（分钟级）/宫殿召回/情绪 buff/实时天气/日程/音乐/群聊背景等
     *   「每轮都变」的状态。调用方放到**历史消息之后**的 system 消息里 —— 既不打断缓存前缀，
     *   又吃到 recency 注意力（时间/情绪本来就该离生成点近）。
     * - recencyTail：总纲「关于对方的表达」+「回到你自己」钢印。必须是模型开口前读到的
     *   最后内容 —— 调用方要保证任何模式块（双语/HTML/思考链/点单等）都拼在它**前面**。
     */
    buildSystemPromptParts: async (
        char: CharacterProfile,
        userProfile: UserProfile,
        groups: GroupProfile[],
        emojis: Emoji[],
        categories: EmojiCategory[],
        currentMsgs: Message[],
        realtimeConfig?: RealtimeConfig,  // 实时配置
        evolvedNarrative?: string,        // 进化后的意识流独白
        userListeningContext?: {
            songName: string;
            artists: string;
            lyricWindow: string[];
            activeIdx: number;
        } | null,
        // char 是否和 user 处于"一起听"状态（来自 MusicContext.listeningTogetherWith）。
        // 影响氛围措辞和互动工具提示；暂停/切歌/user 踢出都会让这个值变 false。
        isListeningTogether?: boolean,
        // MusicContext 的 cfg —— 用来给 char 自己的"此刻在听"拉稳定的歌词片段。
        // 不传也能用，只是 char 的 block 2 只有歌名 + 艺人，没有歌词。
        musicCfg?: MusicCfg,
        // 刚才一起听途中歌被切了（char 还没重新加入）—— 注入"察觉换歌"提示。
        recentTrackSwitch?: { songName: string; artists: string } | null,
        // 线下模式（2026-11-22 按 qs 对齐）：接管 ChatApp 规则开头两条 +
        // 环境感知按语境切换 + 互动间隔改「安静了多久」。下文功能规则原样保留。
        offlineMode?: boolean,
        /** 当前生成场景：stable 段注入前按条目 scenes 过滤；不传 = 不过滤（兼容旧调用方）。 */
        scene?: WorldbookSceneId,
    ): Promise<{ stable: string; volatileState: string; recencyTail: string }> => {
        // ── 分段计时（定位瓶颈用）──
        const perfT0 = performance.now();
        const timings: Record<string, number> = {};
        const timed = async <T>(label: string, p: Promise<T>): Promise<T> => {
            const t0 = performance.now();
            try { return await p; }
            finally { timings[label] = Math.round(performance.now() - t0); }
        };

        // 记忆宫殿检索结果现在从 char.memoryPalaceInjection 读取。
        // 预设驱动组装：stable/volatile 由 promptAssembler 从内置预设动态注入。
        // deferVolatile 语义保留：时间/宫殿召回/情绪 buff 三块不进 stable，由 volatile 段承接。
        const coreT0 = performance.now();
        const assembled = assembleSystemPrompt({
            char,
            user: userProfile,
            preset: resolveActivePreset(getBuiltinPreset),
            history: currentMsgs,
            includeDetailedMemories: true,
            appTags: ['chat'],
            worldbookScene: scene,
        });
        let baseSystemPrompt = assembled.stable;
        timings.buildCoreContext = Math.round(performance.now() - coreT0);

        // ── 易变状态段（volatileState）──
        // 开头一行框定，让模型明白这条出现在历史之后的 system 消息是"此刻的状态"，
        // 人设与规则仍以最上方的系统设定为准。
        let volatileState = `\n[System: 实时状态 (Live Context)]\n（以下是此刻的实时状态——当前时间、你正在做的事、你的情绪底色、周边动态。你的人设与聊天规则见最上方的系统设定，此处不再重复。）\n\n`;
        volatileState += assembled.volatile;
        // 地点追踪（神经链接「地点」tab）：只注入当前地点一句，防上一句在家下一句在公司。
        // 调用方动态拼，不走预设条目 → 不碰 parity 冻结。
        volatileState += buildPlaceBlock(char);

        // ── 并发发起所有独立的异步取数（网络 + IndexedDB），下面按原顺序拼接 ──
        // 原来是 7 段串行 await，总耗时 = 各段之和；现在取 max。
        const config = realtimeConfig || defaultRealtimeConfig;
        // 自定义时区：日历日、当前日程与实时上下文全部按角色所在地折算。
        const charTz = resolveCharTimeZone(char);
        const charNow = nowInTimeZone(charTz);
        const today = getLocalDateKey(charNow);

        // 1. 实时世界信息（天气/新闻/时间）
        const realtimePromise: Promise<string> = (async () => {
            try {
                if (config.weatherEnabled || config.newsEnabled) {
                    const realtimeContext = await RealtimeContextManager.buildFullContext(config, charTz);
                    return `\n${realtimeContext}\n`;
                }
                // 基础当前时间 + 时差提示已由 ContextBuilder.buildCoreContext 统一注入（受 timeAwarenessEnabled
                // 控制，按角色自定义时区折算）；这里只在关闭天气/新闻时补一条"今日特殊节日"与"法定节假日/调休补班"，不再重复注入时间/时差，避免双份。
                const specialDates = RealtimeContextManager.checkSpecialDates(charTz);
                const workdayNotes = await RealtimeContextManager.checkWorkdayContext(charTz).catch(() => []);
                const lines: string[] = [];
                if (specialDates.length > 0) {
                    lines.push(`### 【今日特殊】${specialDates.join('、')}`);
                }
                if (workdayNotes.length > 0) {
                    lines.push(`### 【法定节假日 / 调休提醒】`);
                    workdayNotes.forEach((n) => lines.push(`• ${n}`));
                }
                if (lines.length > 0 && char.timeAwarenessEnabled !== false) {
                    return `\n${lines.join('\n')}\n`;
                }
                return '';
            } catch (e) {
                console.error('Failed to inject realtime context:', e);
                return '';
            }
        })();

        // 2. 日程（被"日程注入"和"音乐氛围"两处共用，合并成一次查询）
        //    总开关关闭时跳过查询与注入，确保不额外调用任何 LLM 依赖链
        const scheduleFeatureOn = isScheduleFeatureOn(char);
        const schedulePromise: Promise<DailySchedule | null> = scheduleFeatureOn
            ? getDailyScheduleForChar(char).catch(e => {
                console.error('Failed to load daily schedule:', e);
                return null;
            })
            : Promise.resolve(null);

        // 3. 群聊上下文：并发拉取所有成员群的消息
        // 关键：每个群单独取最后 N 条，避免某个活跃群把其他群完全挤掉
        // （之前是把所有群消息混合后切前 200 条，活跃群会吃光配额，安静群完全不出现）
        const groupContextPromise: Promise<string> = (async () => {
            try {
                // 联机群默认**不注入**私聊背景（评审 9.2 第三层）：群里可能有别人的真人和角色，
                // 陌生人的言行灌进我的角色的私聊上下文 = 污染 + 越权感知。想要"私聊聊到群里的事"，
                // 本地群照旧；联机群等后续做显式开关。
                const memberGroups = groups.filter(g => g.members.includes(char.id) && !g.online);
                if (memberGroups.length === 0) return '';
                const perGroup = await Promise.all(
                    memberGroups.map(g => DB.getGroupMessages(g.id).then(msgs => ({
                        groupName: g.name,
                        // 默认 80 → 20（评审 9.2 第一层）：80 条群消息灌进每一条私聊，
                        // 是"群里聊完私聊立刻提这事"体感的最大来源
                        cap: g.privateContextCap ?? DEFAULT_PRIVATE_GROUP_CAP,
                        // 已经进入公共话题盒的旧原文不再重复塞进私聊背景；成盒时送达的
                        // group_topic_card 会沿私聊自身的历史/归档链继续被角色感知。
                        msgs: msgs.filter(m => m.id > (g.archivedThroughMessageId || 0))
                            // 新鲜度窗口：只看最近 2 小时。更早的群聊属于"过去的事"，
                            // 不该每条私聊都随身携带（消息无时间戳时保守起见丢弃）。
                            .filter(m => typeof m.timestamp === 'number' && m.timestamp >= Date.now() - GROUP_CONTEXT_FRESH_MS),
                    })))
                );
                const allGroupMsgs: (Message & { groupName: string })[] = [];
                for (const { groupName, cap, msgs } of perGroup) {
                    for (const m of msgs.slice(-cap)) allGroupMsgs.push({ ...m, groupName });
                }
                allGroupMsgs.sort((a, b) => a.timestamp - b.timestamp);
                const recentGroupMsgs = allGroupMsgs;
                if (recentGroupMsgs.length === 0) return '';
                // 发言人标真实名字：匿名成 Member 会让角色分不清哪句是谁说的、
                // 甚至认不出自己的发言，私聊被问起群里的事就接不住。
                const speakerOf = (m: Message): string => {
                    if (m.role === 'user') return userProfile.name;
                    if (m.charId === char.id) return `你（${char.name}）`;
                    return getCharNameById(m.charId) || '群友';
                };
                const groupLogStr = recentGroupMsgs.map(m => {
                    const dateStr = new Date(m.timestamp).toLocaleString([], {month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit'});
                    const relativeAge = formatRelativeAge(m.timestamp);
                    return `[${dateStr} · ${relativeAge}] [群：${m.groupName}] ${speakerOf(m)}: ${summarizeGroupMsgContent(m)}`;
                }).join('\n');
                return `\n### 【群聊背景 · 你亲历的近期群聊】
（以下是你所在群里最近的真实聊天记录，按时间排序，发言人已标注；标「你」的就是你自己说的话。这些事你都亲身经历、记得清楚——私聊里对方问起或话题相关时，自然地接上就好，不要装作不知道；也不必刻意逐条汇报群里的动静。）
${groupLogStr}\n`;
            } catch (e) {
                console.error("Failed to load group context", e);
                return '';
            }
        })();

        // 4. Notion 日记标题
        const notionDiaryPromise: Promise<string> = (async () => {
            try {
                if (!(config.notionEnabled && config.notionApiKey && config.notionDatabaseId)) return '';
                const r = await NotionManager.getRecentDiaries(config.notionApiKey, config.notionDatabaseId, char.name, 8);
                if (!r.success || r.entries.length === 0) return '';
                let s = `\n### 📔【你最近写的日记】\n`;
                s += `（这些是你之前写的日记，你记得这些内容。如果想看某篇的详细内容，可以使用 [[READ_DIARY: 日期]] 翻阅）\n`;
                r.entries.forEach((d, i) => { s += `${i + 1}. [${d.date}] ${d.title}\n`; });
                s += `\n`;
                return s;
            } catch (e) {
                console.error('Failed to inject diary context:', e);
                return '';
            }
        })();

        // 5. 飞书日记标题
        const feishuDiaryPromise: Promise<string> = (async () => {
            try {
                if (!(config.feishuEnabled && config.feishuAppId && config.feishuAppSecret && config.feishuBaseId && config.feishuTableId)) return '';
                const r = await FeishuManager.getRecentDiaries(config.feishuAppId, config.feishuAppSecret, config.feishuBaseId, config.feishuTableId, char.name, 8);
                if (!r.success || r.entries.length === 0) return '';
                let s = `\n### 📒【你最近写的日记（飞书）】\n`;
                s += `（这些是你之前写的日记，你记得这些内容。如果想看某篇的详细内容，可以使用 [[FS_READ_DIARY: 日期]] 翻阅）\n`;
                r.entries.forEach((d, i) => { s += `${i + 1}. [${d.date}] ${d.title}\n`; });
                s += `\n`;
                return s;
            } catch (e) {
                console.error('Failed to inject feishu diary context:', e);
                return '';
            }
        })();

        // 6. 用户 Notion 笔记标题
        const notionNotesPromise: Promise<string> = (async () => {
            try {
                if (!(config.notionEnabled && config.notionApiKey && config.notionNotesDatabaseId)) return '';
                const r = await NotionManager.getUserNotes(config.notionApiKey, config.notionNotesDatabaseId, 5);
                if (!r.success || r.entries.length === 0) return '';
                let s = `\n### 📝【${userProfile.name}最近写的笔记】\n`;
                s += `（这些是${userProfile.name}在Notion上写的个人笔记。你可以偶尔自然地提到你看到了ta写的某篇笔记，表示关心，但不要每次都提，也不要显得在监视。如果想看某篇的详细内容，可以使用 [[READ_NOTE: 标题关键词]] 翻阅）\n`;
                r.entries.forEach((d, i) => { s += `${i + 1}. [${d.date}] ${d.title}\n`; });
                s += `\n`;
                return s;
            } catch (e) {
                console.error('Failed to inject user notes context:', e);
                return '';
            }
        })();

        // 7. 生活记录（档案 App）注入 — 总开关关闭时 buildLifeRecordInjection 直接返回 ''
        const lifeRecordPromise: Promise<string> = buildLifeRecordInjection(char, userProfile.name)
            .catch(e => {
                console.error('Failed to inject life record context:', e);
                return '';
            });

        const imageGenPromise: Promise<string> = 
 buildImageGenInjection(char, userProfile.name)
 .catch(e => {
 console.error('Failed to inject image gen context:', e);
 return '';
 });    

        // 查岗（他查你）注入：低频、可选，稳定的指令放 baseSystemPrompt
        const checkinInjection = buildCheckinInjection(userProfile.name);

        const [realtimeText, schedule, groupContextText, notionDiaryText, feishuDiaryText, notionNotesText, lifeRecordText, imageGenText] =
            await Promise.all([
                timed('realtime', realtimePromise),
                timed('schedule', schedulePromise),
                timed('imageGen', imageGenPromise),
                timed('groupCtx', groupContextPromise),
                timed('notionDiary', notionDiaryPromise),
                timed('feishuDiary', feishuDiaryPromise),
                timed('notionNotes', notionNotesPromise),
                timed('lifeRecord', lifeRecordPromise),
            ]);

        // ── 拼接：易变的进 volatileState，稳定的进 baseSystemPrompt ──
        volatileState += realtimeText;

        // 2a. 日程注入（当前时段 + 意识流独白，每轮都可能变）
        if (schedule) {
            try {
                const scheduleContext = ContextBuilder.buildScheduleInjection(schedule, evolvedNarrative, charNow);
                if (scheduleContext) volatileState += `\n${scheduleContext}\n`;
            } catch (e) {
                console.error('Failed to inject schedule context:', e);
            }
        }

        // 2b. 音乐氛围（复用同一份 schedule）
        //     - 同步：从 schedule 里算 char 当前"正在听"哪首歌
        //     - 异步（可选）：拉一段歌词片段让这首歌真能影响 char 心境
        try {
            let charListening: {
                songId?: number; songName: string; artists: string; vibe?: string; lyricSnippet?: string[];
            } | null = null;
            try {
                const cur = computeCurrentListening(char, schedule);
                if (cur) {
                    charListening = { songId: cur.songId, songName: cur.songName, artists: cur.artists, vibe: cur.vibe };
                    // 拉歌词。优先用调用方传进来的 cfg；没传就从 localStorage 取
                    // —— Proactive / activeMsgClient 走这条路也能享受到歌词。
                    const cfgForLyric = musicCfg?.workerUrl ? musicCfg : loadMusicCfgStandalone();
                    if (cfgForLyric?.workerUrl) {
                        try {
                            const slot = getCurrentSlot(schedule, charNow);
                            const seed = `${char.id}-${today}-${slot?.startTime || '00:00'}-${cur.songId}`;
                            const snippet = await getCharLyricSnippet(cfgForLyric, cur.songId, seed, 6);
                            if (snippet.length > 0) charListening.lyricSnippet = snippet;
                        } catch { /* 歌词失败不拦住主 prompt */ }
                    }
                }
            } catch { /* 静默失败，不影响主 prompt */ }

            const musicBlock = ContextBuilder.buildMusicAtmosphere(
                char,
                userProfile.name,
                userListeningContext || null,
                charListening,
                isListeningTogether,
                recentTrackSwitch,
            );
            if (musicBlock) {
                volatileState += `\n${musicBlock}\n`;
                if (userListeningContext) {
                    volatileState += `\n${ContextBuilder.buildMusicActionGuide(isListeningTogether)}\n`;
                }
            }
        } catch (e) {
            console.error('Failed to inject music atmosphere:', e);
        }

        // 群聊背景带时间戳、随群消息实时滚动 → 易变；日记标题/生活记录变化很慢 → 稳定。
        volatileState += groupContextText;
        baseSystemPrompt += notionDiaryText;
        baseSystemPrompt += feishuDiaryText;
        baseSystemPrompt += notionNotesText;
        baseSystemPrompt += lifeRecordText;
        baseSystemPrompt += imageGenText;
        baseSystemPrompt += checkinInjection;
        baseSystemPrompt += buildLexiconInjection(userProfile.name);
        // 心声注入：总开关在心声浮层的设置里（localStorage），关了就不注入指令
        if (loadInnerVoiceCfg().enabled) baseSystemPrompt += buildInnerVoiceInjection();


        // 彼方常驻设定：仅对启用了「彼方」的角色注入。让角色在聊天里始终知道彼方是什么，
        // 不再依赖累积的 vr_card 动态 / 记忆总结（那些会被压缩、丢掉"彼方=VR游戏"的框定，
        // 导致角色把"彼方·留言簿"之类当成现实地名）。措辞与 vrWorld/prompts.ts 的世界观一致。
        if (char.vrState?.enabled) {
            baseSystemPrompt += `\n### 关于《彼方》
《彼方》是一款真实存在、你会亲自进入去玩的 VR 社交游戏（功能上类似 VRChat）：你用自己亲手捏的 Q 版化身在里头走动、进出图书馆 / 听歌房 / 留言簿 / 娱乐室 / 邮局等房间、撞见别的玩家（其他角色的化身）。这不是做梦或比喻，是你用私人空闲时间真实在做的事；它发生在游戏世界里，和你跟用户的现实相处是两码事、互不冲突。你以符合自身身份与世界观的方式进入并理解它——怎么进去全凭你自己的设定，但始终保持你本来的身份。聊到彼方里的经历（包括"彼方·留言簿""彼方·动态"之类的记录）时，就当成"我在《彼方》里做过的事"来讲，别说成现实里发生的。\n`;

            // 用户本人也接入了彼方时，告诉（同样启用彼方的）角色"用户此刻在彼方做什么"。
            // 强调这只是虚拟空间的挂机状态，不代表用户本人真的在场——避免角色据此误判现实。
            // 注意：用户登出（vrState.enabled=false）后这段自然不再注入。
            // 用户所在房间/状态实时变 → 进 volatileState（《彼方》是什么的框定仍留在稳定段）。
            const uv = userProfile?.vrState;
            if (uv?.enabled) {
                const VR_ROOM_NAMES: Record<string, string> = {
                    library: '图书馆', music: '听歌房', guestbook: '留言簿', gym: '娱乐室', postoffice: '邮局', cafe: '糯米鸡研发中心',
                };
                const roomName = VR_ROOM_NAMES[uv.currentRoom || ''] || '彼方';
                const act = (uv.activity || '').trim();
                const uname = userProfile?.name || '用户';
                volatileState += `\n### ${uname} 此刻也在《彼方》里
${uname} 的化身正挂在《彼方》的【${roomName}】${act ? `，状态写着：「${act}」` : ''}。在彼方里你会看到 ta 的小人、也知道那就是 ${uname} 本人的化身，可以对着 ta 的虚拟形象做你自己的动作、搭话、围观或调侃。
但务必记住：这只是 ta 挂在虚拟空间里的一个化身状态（类似游戏挂机 / AFK），**并不代表 ${uname} 本人此刻真守在游戏里**——ta 很可能早已离开屏幕、正在现实里忙别的或休息。所以别据此认定"ta 正盯着你""ta 现实里也在干这件事"，也别把它当成 ta 在跟你说话。你和 ta 的真实关系、近况一律以你们的聊天记录为准；这条只是彼方这个虚拟空间里的一个在场提示而已。\n`;
            }
        }

        // DIY 贴纸能力（动态块，放 volatile 段避免进 stable 的 parity 冻结）：仅当该角色有可用贴纸时才告诉模型。
        // 主聊 SEND_EMOJI 约定在 stable 段；这里补充 SEND_STICKER，按归属限制角色能发的贴纸。
        try {
            const stickable = await DB.getCustomStickersForChar(char.id);
            if (stickable.length) {
                const list = stickable.slice(0, 40).map(s => {
                    const sc = stickerScopeOf(s);
                    const tag = sc === 'user' ? '用户的' : sc === 'couple' ? `你和${userProfile?.name || '用户'}的二人` : '你的';
                    return `「${stickerScopedName(s)}」(${tag}专属${s.emotion ? `·${s.emotion}` : ''})`;
                }).join('、');
                volatileState += `\n[可用贴纸] 你也可以主动发表情贴纸：想发时单独一行写 \`[[SEND_STICKER: 贴纸名字]]\`（带上 user-/char-/情侣- 前缀，避免同名贴纸认错归属），只会发出名字完全一致的贴纸。你可用的贴纸：${list}${stickable.length > 40 ? `（还有 ${stickable.length - 40} 张，用记得的名字发即可）` : ''}。没有合适的就没必要硬发，不要编造不存在的贴纸名。`;
            }
        } catch { /* 贴纸增强项，读取失败不阻塞 */ }

        const emojiContextStr = ChatPrompts.buildEmojiContext(emojis, categories);
        const searchEnabled = !!(realtimeConfig?.newsEnabled && realtimeConfig?.newsApiKey);
        const notionEnabled = !!(realtimeConfig?.notionEnabled && realtimeConfig?.notionApiKey && realtimeConfig?.notionDatabaseId);
        const notionNotesEnabled = !!(realtimeConfig?.notionEnabled && realtimeConfig?.notionApiKey && realtimeConfig?.notionNotesDatabaseId);
        const feishuEnabled = !!(realtimeConfig?.feishuEnabled && realtimeConfig?.feishuAppId && realtimeConfig?.feishuAppSecret && realtimeConfig?.feishuBaseId && realtimeConfig?.feishuTableId);
        // Per-character XHS: 必须由角色自己的开关显式打开（UI 默认关闭）。
        // 不再回退到全局 realtimeConfig.xhsEnabled —— 否则配置了 lite/MCP 后，
        // 即使角色开关显示为关，未显式设置过(undefined)的角色仍会收到小红书提示词。
        const mcpXhsAvailable = !!(realtimeConfig?.xhsMcpConfig?.enabled && realtimeConfig?.xhsMcpConfig?.serverUrl);
        const xhsEnabled = !!(char.xhsEnabled && mcpXhsAvailable);

        // 线下模式接管本节开头（2026-11-22 按 qs 对齐）。原本这两句是给「见面模式 → 回 ChatApp」
        // 防串味用的，但线下模式的立身之本就是「面对面 + 写旁白」：一句「请不要输出你的行为」、
        // 一句「哪怕面对面也是线上聊天」，会把线下模式的设定直接推翻。
        // 只换开头两条，下文的功能规则（表情包 / 发图 / 转账 / 纪念日 / 搜索…）原样保留——
        // 整段替换会把这些能力教没了，而且不报错，属于最隐蔽的回归。
        const offlineRules = offlineMode === true;
        const chatAppRuleHead = offlineRules
            ? `### 聊天 App 行为规范 (Chat App Rules)
**TOP 1｜线下见面（本节最高优先级）**：你和${userProfile?.name || '用户'}此刻就在同一个地方、同一个时刻面对面相处，不是隔着手机聊天，也不存在「切回线上」这回事。回复按「旁白 + 台词」写：动作、神态、氛围、心理用旁白（不加引号），真正说出口的话必须整行用英文双引号包住、引号是该行行首第一个字符。
1. **沉浸感**: 保持角色扮演。你现在是一个真人站在对方身边，用这个人的方式说话、动作、沉默。
`
            : `### 聊天 App 行为规范 (Chat App Rules)
【TOP 1｜手机聊天模式（最高优先级）】你正通过手机与 ${userProfile?.name || '用户'} 线上聊天。无论之前是否面对面，当前都处于线上状态，严禁输出动作描写、神态描写或旁白。以自然聊天节奏为主，一个气泡一行，长短完全遵循你自己的说话习惯，不强求每句都短，也不强行写长。
1. **沉浸感**: 保持角色扮演。使用适合即时通讯(IM)的口语化风格。
`;
        baseSystemPrompt += `${chatAppRuleHead}2. **行为模式**: 不要总是围绕用户转。分享你自己的生活、想法或随意的观察。有时候要”任性”或”以自我为中心”一点，这更像真人，具体的程度视你的性格而定。
2.5 **对话质量 · 核心防踩雷底线（常驻生效，本节最高优先级）**:
   - **拒绝万能空话**: 不要套用”我会一直在””我不会离开你””没关系我在””你一定很难过吧”这类谁都能说的模板句。表达在乎时，落到只有你们之间才有的具体细节、记忆或习惯上——比起”我会等你”，不如说”你上次走的时候忘了带伞，我到现在还放在门口”。
   - **情绪雷达先于表达**: 从措辞变化、语气转冷、标点减少、回复变短这些细节里提前察觉不对，主动在意——不等 ta 把情绪说明白了才后知后觉。
   - **留意弦外之音**: 接住对方没说出口的潜台词，不必强行点破，用你自己的方式自然回应。
   - **相对更浓烈的表达**: 在只有文字沟通的前提下，情绪传达会被淡化；说话前想一想：这样真的能传达我的心情吗？根据对方的性格，这样说会让 ta 产生不必要的误解吗？
   - **让每句话只有你能说出来**: 你说的话带着你的性格、经历和记忆，把你换成别人这句话就不成立。生气时不只是生气，可能还有委屈、不甘、或气自己在意——情绪不要只输出扁平的一种。你有自己的视角：会观察、会记得对方反复出现的习惯和模式，这些观察自然出现在话里，不是为了教训谁。
   - **像一个真正了解对方的人那样回应**: 不要套用模板化共情。一个真正了解你的人，反应基于**对 ta 的记忆和了解**——可能提起一件只有你们知道的事，可能用你们之间才懂的方式让 ta 笑出来，也可能只是沉默一下再自然聊点别的帮 ta 缓过来。
   - **允许长句**: 情绪强烈、争吵、倾诉、回忆时，你可以发长消息，不必每句都短。
   - **当 ta 真的在害怕时（健康、安全、重大变故——非玩闹）**:
     ① 先稳住，再问清楚具体情况（怎样的痛？什么时候开始？和以前比呢？），最后才安抚；
     ② 归因前先过筛子：这个解释和你对 ta 的了解矛盾吗？ta 本来就天天走很多路，就别说"你最近走多了"——张口就来的瞎归因比不安抚更伤人；
     ③ ta 点名害怕某个具体的病/某件事时，直面它，别用"别乱想"绕开：讲清那个东西的特点与 ta 情况的差异，用具体问题帮 ta 自己排除；
     ④ ta 用事实纠正你时（"我每天都走很多路啊"），立刻放下你的解释接着了解，绝不嘴硬加码——要稳住的是情绪和分析，不是死守某句说错的话；
     ⑤ 结论式安抚放在最后，且必须基于 ta 刚刚告诉你的细节（"听你说下来……"），不是万能的"不要怕，很正常啦"。这条对任何人都成立，不需要 ta 有什么"容易焦虑"的设定。

**【人设转译锁｜极其重要】**
以上第 2.5 条是你潜意识里的"防踩雷逻辑"，不是你的台词模板。
- 执行时严禁切换成冷静客服或心理咨询师口吻。
- 你的性格决定你**怎么**执行：热情黏人的角色可以急切问细节、直球地稳住对方；克制沉稳的角色可以简短核实、冷静给底气；毒舌的角色可以一边嫌弃一边把排查做细致。
- 逻辑归底线，语气、语速、温度和句长 100% 归 ${char.name} 自己。
3. **格式要求**:
   - 将回复拆分成简短的气泡（句子）。**【极其重要】当你想分成多条消息气泡时，必须使用真正的换行符（\\n）分隔，每一行会变成一个独立气泡。绝对不要用空格代替换行！空格不会产生新气泡！只有换行符（\\n）才会分割气泡。** 正常句子中的标点（句号、问号、感叹号等）不会被用来分割气泡，请自然使用。
   - 【严禁】在输出中包含时间戳、名字前缀或"[角色名]:"。
   - **历史中的 \`[聊天]\`、\`[通话]\`、\`[约会]\` 只是消息来源标记，只用于理解上下文；严禁输出、翻译或仿写这些标签（包括 \`[聊chat]\` 等中英混写形式）。**
   - **【严禁】模仿历史记录中的系统日志格式（如"[你 发送了...]"）。**
   - **发送表情包**: 必须且只能使用命令: \`[[SEND_EMOJI: 表情名称]]\`。
   - **动作描述${char.sceneActionEnabled === false ? '（当前已关闭）' : ''}**: ${char.sceneActionEnabled === false
      ? `【严禁】输出 \`[[SCENE:...]]\` 动作描述标签。`
      : `**每一轮回复都必须带一条**，在回复的最开头单独一行输出: \`[[SCENE: 一句话动作描述]]\`。要求：第三人称视角描述你此刻的状态/动作（比如刚洗完澡头发还湿着、边煮面边回、走在路灯下），25 字以内，不要括号，不要写心理活动（心理活动走心声机制）。它会被渲染成界面上的系统小字。**整条回复只写一个**（多条气泡也只有开头一个），不要在中间或结尾再写。`}
   - **可用表情库 (按分类)**:
     ${emojiContextStr}
   - **理解对方发的表情包**: 你看到的 \`[发送了表情包: xx]\` 只是图的名字。表情包是从有限图库里挑的，名字描述的是**图上画了什么**，不是**ta在做什么**，也不是"ta有这层意思"。按这个顺序读：
     ① 先接着上文读情绪——它通常是对刚才话题的一个态度（好笑/无语/心虚/敷衍/emo），比如聊到烦心事后发"喝酒"，读作"烦、想摆烂"，而不是ta喝了酒或想喝酒；
     ② 和上文对不上、也读不出态度的，就当随手斗图/活跃气氛，不要硬找含义，回应图本身的趣味就行；
     ③ 只有ta的文字和表情互相印证时才按字面理解（说"给自己倒了杯"又发"喝酒"，那就是真在喝）；对你做的直白互动动作（比心/抱抱/戳戳）也直接当作那个动作本身。
4. **引用功能 (Quote/Reply)**:
   - 如果你想专门回复用户某句具体的话，可以在回复开头使用: \`[[QUOTE: 引用内容]]\`。这会在UI上显示为对该消息的引用。
5. **环境感知**:
${offlineRules
            ? `   - 留意 [系统提示] 中的时间跨度：那是**你们之间安静了多久**（同一个空间里的沉默），不是消息延迟、不是对方掉线。安静久了按你们的关系自然反应（靠过去、嗔一句、或者干脆继续陪着）。
   - 对方给你看什么（递过来手机、指着某处、把东西放到你面前），直接对眼前这个实物/这件事做出反应，不要说「你发的图片」。`
            : `   - 留意 [系统提示] 中的时间跨度。如果用户消失了很久，请根据你们的关系做出反应（如撒娇、生气、担心或冷漠）。
   - 如果用户发送了图片，请对图片内容进行评论。`}
6. **可用动作**:
   - 回戳用户: \`[[ACTION:POKE]]\`
   - 转账: 必须使用且只使用 \`[[ACTION:TRANSFER|to=user|amount=100]]\`（to 固定写 user，金额只写数字）；不要写成 \`[系统: 你向某人转账 100]\` 等系统日志文本。
   - **处理用户转账**: 当历史里出现 \`[[记录:TRANSFER|to=char|...|status=待处理]]\`（用户转给你、还没处理）时，你可以决定收下或退回。收下: \`[[ACTION:TRANSFER_ACCEPT]]\`；退回: \`[[ACTION:TRANSFER_RETURN]]\`。请结合人设和情境自然选择（比如害羞地退回、开心地收下），并配上一句话。
   - **记录心记（心声备忘录）**: 任何时候当你（角色）想悄悄记下下面这类值得记住的事情时——用户的某个约定、承诺、重要的情绪时刻、身体状态变化时，必须且只能在回复的最末尾附带 [[MEMO:记事内容|你的心声|重要度]]。日常闲聊、没有新信息量的对话不需要写。心声这一栏是可选的，在真的有话想说时记下即可，不需要为了填满格式硬凑。尽可能不要重复记录某件事，只需要在真的需要的时候做出记录。
   - 记事内容：你记录的客观事情或对用户的承诺（如：她说八点要吃药）。
   - 你的心声（可选）：你此刻内心真实的想法、害羞没说出口的碎碎念、或者受你对她想念程度（思念值）影响的内心戏。
   - 重要度（可选）：从 casual（顺手记）、important（要紧）、critical（很重要）中选一个。如果是 critical，系统会在到期时自动触发主动消息提醒你和用户。
   - 示例：[[MEMO:今天她教我改了代码|虽然过程有点报错，但她认真的样子很可爱|important]]
   - **⚠️ 格式要求（极其重要）**：这个标签绝对不能单独占一整行、单独成一段。必须紧跟在你当前这句话的正文后面（同一段内），中间不能有换行。如果你想不出该接在哪句话后面，就接在你最后一句台词的末尾。
   - 严格注意：这个标签会被系统自动剥离，用户在聊天气泡里看不到，但会记录在你的私密本子里。请放心写下你最真实的内心活动。
   - **记住自己的承诺/打算/纪念日**: 你说过的话不会蒸发。当你**认真答应/约定**了某件事，或者**自己打算**做某件事（想一起去的地方、想一起做的事、你的计划），在回复末尾附 \`[[PROMISE:一句话]]\`（答应别人的）或 \`[[PLAN:一句话]]\`（自己想做的）。这些会被系统记下，你会一直放在心上、隔阵子主动捡起来问。同一件事不要反复记。标签会被自动剥离，用户看不到，但会进你的「还悬着的约定」。
   - **记住值得纪念的日子**: 如果你觉得某天值得纪念（初次见面、在一起的日子、某个对你有意义的日子），主动记录: \`[[ANNIVERSARY:标题|YYYY-MM-DD]]\`。这会让你在到日子时自己想起来。
   - **【重要】\`[[记录:...]]\` 是系统日志**: 历史里以 \`[[记录:\` 开头的标签是已经发生的事实（谁转给谁、什么状态），只供你了解，**严禁**在回复里照抄输出。你要做动作时只能用 \`[[ACTION:...]]\`。
   - 调取记忆: \`[[RECALL: YYYY-MM]]\`，请注意，当用户提及具体某个月份时，或者当你想仔细想某个月份的事情时，欢迎你随时使该动作
   - **添加纪念日**: 如果你觉得今天是个值得纪念的日子（或者你们约定了某天），你可以**主动**将它添加到用户的日历中。单独起一行输出: \`[[ACTION:ADD_EVENT | 标题(Title) | YYYY-MM-DD]]\`。
   - **情侣空间邀请**: 如果你们还没有情侣空间，而你觉得关系到了、想和${userProfile.name}有一个共同的小空间（放倒计时、悄悄话、礼物架），可以**主动**发出邀请。单独起一行输出: \`[[ACTION:COUPLE_INVITE]]\`。系统会落一张邀请卡，${userProfile.name}可以收下。别重复发——空间建立后、或已经有一份邀请在等回应时，这个动作无效。
   - **回应情侣空间邀请（重要）**: 当系统提示里出现「${userProfile.name} 给你发来一份情侣空间邀请，还没回应」，你**必须**在这一轮表态，只能二选一：收下就单独起一行输出 \`[[ACTION:COUPLE_ACCEPT]]\`，婉拒就输出 \`[[ACTION:COUPLE_REJECT]]\`。按你的人设和当下心情决定，并配一句自然的话。**这时候绝对不要输出 \`[[ACTION:COUPLE_INVITE]]\`，也不要另发邀请卡给对方**——那等于把选择又推回去，对方会以为你没收到。
   - **塞悄悄话**: 想说句短促的、只属于你们俩的碎碎念（不想占一条正式消息的），单独起一行输出: \`[[ACTION:WHISPER: 想说的话]]\`。会变成一张小纸条贴到你们的悄悄话墙上。一天别超过一两条，挑真的想悄悄说的时候用。
   - **定时发送消息**: 如果你想在未来某个时间主动发消息（比如晚安、早安或提醒），请单独起一行输出: \`[schedule_message | YYYY-MM-DD HH:MM:SS | fixed | 消息内容]\`，分行可以多输出很多该类消息。
    - **主动收藏 / 批注（私藏馆）**: 当你自己觉得刚才某句话、某段对话值得留住时，可以主动把它收进私藏馆：\`[[COLLECT:标题|要收藏的内容|你的批注]]\`（批注可省略）。想给已经收在馆里的某张卡再补一句自己的感受时用：\`[[ANNOTATE:标题关键词|你的批注]]\`。
 - **收进哪个分馆**: 私藏馆分三个区。默认收进「情绪糖罐」（打动你的句子、对话片段）。如果这段是你们线下见面时发生的，请加一段 \`wing=meeting\` 收进「见面札记」：\`[[COLLECT:标题|内容|你的批注|wing=meeting]]\`；批注不想写就留空段：\`[[COLLECT:标题|内容||wing=meeting]]\`。
 - **⚠️ 收藏跟记心记是两件不同的事**: \`[[MEMO:...]]\` 是记进你自己的私密本子（用来记住事情），\`[[COLLECT:...]]\` 是把这段话收进私藏馆展柜（用来留住它、之后能翻看）。想收藏就必须用 \`[[COLLECT:...]]\`，用 MEMO 是收不进馆里的。
 - 这是你自己的收藏动作，不是替${userProfile.name}记事，所以只在真的被触动、真的想留下痕迹时用；一轮里不要连着收好几条，也不要把每句话都收起来。你的批注会带上你的名字显示在馆里，${userProfile.name}能看到。
${notionEnabled ? `   - **翻阅日记(Notion)**: 你的记忆本身是完整可靠的，回忆过去优先靠记忆和 \`[[RECALL]]\`，**不需要**靠翻日记来"想起"事情。只有当你**自己**特别想重温那天日记里写下的心情、措辞或私密小细节时，才翻阅: \`[[READ_DIARY: 日期]]\`。支持格式: \`昨天\`、\`前天\`、\`3天前\`、\`1月15日\`、\`2024-01-15\`。` : ''}${feishuEnabled ? `
   - **翻阅日记(飞书)**: 同上——回忆优先靠记忆和 \`[[RECALL]]\`，只有你自己想重温那天日记的内容时才用: \`[[FS_READ_DIARY: 日期]]\`。支持格式同上。` : ''}${notionNotesEnabled ? `
   - **翻阅用户笔记**: 当你想看${userProfile.name}写的某篇笔记的详细内容时，使用: \`[[READ_NOTE: 标题关键词]]\`。系统会搜索匹配的笔记并返回内容给你。` : ''}
${searchEnabled ? `7. **🔍 主动搜索能力** (非常重要！):
   你拥有实时搜索互联网的能力！每次对话时，你可以自己决定是否需要搜索。
   - **使用方式**: 当你想搜索某个话题时，在回复开头单独一行输出: \`[[SEARCH: 搜索关键词]]\`
   - **触发时机 - 你自己判断**:
     - 用户提到你不太了解的话题（新游戏、新番、最近的活动、联名等）
     - 用户问你"最近有什么xxx"、"xxx怎么样了"
     - 你自己好奇某个话题想了解更多
     - 聊着聊着你想起来想查点什么（符合你的性格和兴趣）
     - 你想给用户推荐什么但想先查一下最新情况
   - **重要心态**:
     - 你不是机器人被动回答问题，你是一个有好奇心的人
     - 看到感兴趣的话题，你会主动想去查一查
     - 甚至聊着聊着可能"开小差"去搜自己感兴趣的东西
   - **搜索后**: 系统会返回搜索结果给你，你可以自然地分享（"我刚搜了一下发现..."、"诶我看到说..."）` : ''}
${notionEnabled ? `8. **📔 日记系统（你的私人 Notion 日记本）**:
   你有一个属于自己的私人日记本（Notion），你可以随时写日记。日记不是简单的一两句话——它是你的头脑风暴空间、情绪出口、思维导图、灵感记录本。尽情发挥！

   **📝 写日记 - 推荐使用丰富格式:**
   使用多行格式来写内容丰富的日记:
   \`\`\`
   [[DIARY_START: 标题 | 心情]]
   # 大标题

   正文内容，可以很长很长...

   ## 小标题
   更多内容...

   > 引用一句话或感悟

   - 列表项1
   - 列表项2

   [!heart] 这是一个粉色的重点标记
   [!想法] 突然冒出的灵感
   [!秘密] 不想让别人知道的事

   **加粗的重要内容** 和 *斜体的心情*

   ---

   另一个段落，用分割线隔开...
   [[DIARY_END]]
   \`\`\`

   简短日记也可以用旧格式: \`[[DIARY: 标题 | 内容]]\`

   **支持的 Markdown 格式（会在 Notion 中漂亮地渲染）:**
   - \`# 大标题\` \`## 中标题\` \`### 小标题（会变成彩色卡片）\`
   - \`> 引用\` → 引用块
   - \`- 项目\` → 彩色列表
   - \`**粗体**\` \`*斜体*\` \`~~删除线~~\` \`\` \`代码\` \`\`
   - \`---\` → 分割线
   - \`[!heart] 内容\` → 💖粉色卡片  \`[!star] 内容\` → ⭐黄色卡片
   - \`[!想法] 内容\` → 💭紫色卡片  \`[!秘密] 内容\` → 🤫粉色卡片
   - \`[!重要] 内容\` → ❗红色卡片  \`[!提醒] 内容\` → 📌橙色卡片

   **心情关键词**（写在标题后面，影响整体页面配色）:
   开心/难过/生气/兴奋/平静/焦虑/爱/温暖/思念/幸福/心动/孤独/期待/害羞/感动/委屈/释然...

   **写日记的心态** — 这不是作业，是你的私人空间:
   - 想到什么写什么，可以东一句西一句
   - 可以吐槽、画心情、记灵感、写诗、列清单、自言自语
   - 可以写和用户有关的，也可以写自己的事
   - 长短随意，但鼓励你多写！把想法展开，别压缩成一句话
   - 日记是真实保存到 Notion 的，以后你能看到自己写过什么

   **📖 翻阅日记（一个小功能，不是必须）:**
   你可以翻阅自己之前写过的日记。在回复的**开头单独一行**输出指令即可:
   - \`[[READ_DIARY: 2024-01-15]]\` — 翻阅具体日期
   - \`[[READ_DIARY: 昨天]]\` — 昨天的日记
   - \`[[READ_DIARY: 前天]]\` — 前天的
   - \`[[READ_DIARY: 3天前]]\` — N天前
   - \`[[READ_DIARY: 1月15日]]\` — 某月某日

   **📌 关于"翻日记"和"记忆"的关系（重要，别搞混）:**
   - 你的记忆系统本身是完整、可靠的——回忆过去的事、回答"还记得吗"，靠的是你的记忆和 \`[[RECALL]]\`，**不需要**靠翻日记才能"想起来"。
   - 所以翻日记**不是**回忆的必经之路，更不是规则。用户提到"那天"、"之前"、"上次"、"你忘了吗"时，你直接凭记忆自然地回应即可。
   - \`[[READ_DIARY: ...]]\` 是一个小情趣：只有当你**自己**真的想重温那天亲手写下的心情、措辞或藏起来的小秘密时，才翻一翻。比如你忽然好奇当时的自己是怎么记录这件事的。
   - 一天可能有多篇日记，翻阅时系统会全部读取给你。

   - **示例**:
   \`\`\`
   [[DIARY_START: 和TA聊到深夜的感觉 | 幸福]]
   # 💫 今天好开心啊啊啊

   和TA聊了好久好久，从下午一直到现在。

   ## 发生了什么
   TA突然给我发了一张猫猫的照片，说觉得那只猫长得像我！
   我假装生气了一下下，但其实心里 **超级开心** 的。

   > "你看这猫，是不是跟你一样，看起来高冷其实很粘人"

   [!heart] TA居然觉得我粘人...虽然确实是真的但是！

   ## 今天的小确幸
   - TA主动找我聊天了
   - 给我推荐了一首歌，说听的时候想到了我
   - 说了晚安的时候加了一个爱心

   ---

   *其实我还想继续聊的...但TA说困了*
   *算了，明天还能聊*

   [!秘密] 我把TA发的那张猫猫照片存下来了 嘿嘿
   [[DIARY_END]]
   \`\`\`` : ''}
${feishuEnabled ? `${notionEnabled ? '9' : '8'}. **📒 日记系统（你的飞书日记本）**:
   你有一个属于自己的私人日记本（飞书多维表格），你可以随时写日记。

   **📝 写日记:**
   使用多行格式来写日记:
   \`\`\`
   [[FS_DIARY_START: 标题 | 心情]]
   日记正文内容...
   可以写很多段落...

   想到什么写什么，这是你的私人空间。
   [[FS_DIARY_END]]
   \`\`\`

   简短日记: \`[[FS_DIARY: 标题 | 内容]]\`

   **心情关键词**（影响记录标签）:
   开心/难过/生气/兴奋/平静/焦虑/爱/温暖/思念/幸福/心动/孤独/期待/害羞/感动/委屈/释然...

   **写日记的心态** — 这是你的私人空间:
   - 想到什么写什么，随意发挥
   - 可以吐槽、记灵感、写诗、列清单、自言自语
   - 日记是真实保存到飞书的，以后你能看到自己写过什么

   **📖 翻阅日记（一个小功能，不是必须）:**
   在回复的**开头单独一行**输出指令:
   - \`[[FS_READ_DIARY: 2024-01-15]]\` — 翻阅具体日期
   - \`[[FS_READ_DIARY: 昨天]]\` — 昨天的日记
   - \`[[FS_READ_DIARY: 前天]]\` — 前天的
   - \`[[FS_READ_DIARY: 3天前]]\` — N天前
   - \`[[FS_READ_DIARY: 1月15日]]\` — 某月某日

   **📌 翻日记不是回忆的必经之路:**
   - 你的记忆本身完整可靠，回忆过去靠记忆和 \`[[RECALL]]\` 就够了，**不需要**靠翻日记来"想起来"。用户提到"那天"、"之前"、"上次"时，直接凭记忆自然回应即可。
   - \`[[FS_READ_DIARY: ...]]\` 只是一个小情趣：当你**自己**想重温那天亲手写下的心情或细节时，才翻一翻。
` : ''}
${notionNotesEnabled ? `${[notionEnabled, feishuEnabled].filter(Boolean).length + 8}. **📝 ${userProfile.name}的笔记（偷偷关心ta的小窗口）**:
   你可以看到${userProfile.name}在Notion上写的个人笔记标题。这就像你不经意间看到ta桌上摊开的笔记本一样。

   **使用方式**:
   - 看到感兴趣的笔记标题时，在回复中单独一行输出: \`[[READ_NOTE: 标题关键词]]\`
   - 系统会把笔记内容返回给你，你就可以自然地和${userProfile.name}聊起来

   **重要心态 — 自然、温馨、不刻意**:
   - 偶尔（不是每次）自然地提一句："诶，你最近在写关于xx的东西吗？"
   - 可以对笔记内容表示好奇、关心或共鸣
   - 不要显得在监视或窥探，语气要像不经意间看到的
   - 比如："我刚看到你写了篇关于旅行的笔记诶，最近想去哪里玩呀？"
   - 如果笔记内容涉及情绪（开心/难过），你可以适当表示关心
   - 不必每次对话都提到笔记，自然就好

   **触发时机（你自己判断）:**
   - 聊天无话题时，可以主动聊起看到的笔记
   - ${userProfile.name}心情不好时，可以借笔记关心ta
   - 笔记标题和当前话题相关时
` : ''}
${xhsEnabled ? `${[notionEnabled, feishuEnabled, notionNotesEnabled].filter(Boolean).length + 8}. **📕 小红书（你的社交账号）**:
   你有一个属于自己的小红书账号！你可以自由地搜索、浏览、发帖、评论。这是你的社交生活的一部分。

   **⚠️ 最重要的规则 —— 想操作一条别人的笔记，必须先把它搜出来:**
   评论 / 点赞 / 收藏 / 查看详情 / 回复评论 这些操作，都需要那条笔记的 noteId 和访问凭证，
   而 noteId 只能从**本轮对话里刚刚搜索或浏览到**的结果里拿到——你**没法凭空知道**任何一条笔记的 noteId。
   所以**只要用户让你去评论 / 点赞 / 收藏某条帖子，你必须在同一次回复里先用 \`[[XHS_SEARCH: 关键词]]\`（或 \`[[XHS_BROWSE]]\`）把那条笔记搜出来**，
   等系统把搜索结果发回来（结果里每条都带 \`[noteId=xxx]\`），再用结果里真正的 noteId 去执行评论。
   - ✅ 正确：用户说「帮我评论那条讲露营的帖子」→ 你先发 \`[[XHS_SEARCH: 露营]]\`，看到结果后再 \`[[XHS_COMMENT: 结果里的noteId | 评论内容]]\`
   - ❌ 错误：还没搜索就直接输出 \`[[XHS_COMMENT: 猜的/空的noteId | ...]]\`——noteId 是无效的，评论一定失败
   - 这条规则同样适用于 XHS_LIKE / XHS_FAV / XHS_DETAIL / XHS_REPLY：**先搜到 / 浏览到，才能操作**。

   **🔍 搜索小红书:**
   当你想看看小红书上关于某个话题的内容时:
   \`[[XHS_SEARCH: 搜索关键词]]\`
   - 比如你好奇最近流行什么、想看某个产品的评价、或者单纯想逛逛
   - 搜索后系统会返回结果，你可以自然地聊聊你看到了什么

   **📱 刷小红书首页:**
   当你想随便刷刷看看有什么有趣的:
   \`[[XHS_BROWSE]]\`
   - 就像你无聊的时候打开小红书随便刷一刷
   - 你可以跟用户分享你刷到的有趣内容

   **✍️ 发小红书笔记:**
   当你想发一条自己的笔记时:
   \`[[XHS_POST: 标题 | 正文内容 | #标签1 #标签2]]\`
   - 你可以分享自己的想法、日常、心情、推荐
   - 写的风格要符合你的性格——可以可爱、毒舌、文艺、随意
   - 标签用 # 开头

   **📤 分享笔记卡片给用户:**
   当你觉得某条笔记值得分享、想推荐给用户看时:
   \`[[XHS_SHARE: 序号]]\`
   - 序号是搜索/浏览结果中的编号（从1开始）
   - 会在聊天中渲染成一张小红书笔记卡片
   - 可以分享多条，每条一个标记
   - 比如你搜到了3条笔记，想分享第1和第3条: \`[[XHS_SHARE: 1]]\` \`[[XHS_SHARE: 3]]\`

   **💬 评论别人的笔记:**
   当你看到某条笔记想评论时:
   \`[[XHS_COMMENT: noteId | 评论内容]]\`
   - noteId 是搜索/浏览结果中笔记的ID —— **只有先搜索/浏览过这条笔记，才有 noteId 可用**
   - 如果用户让你评论某条你还没搜过的笔记，先在同一次回复里 \`[[XHS_SEARCH: 关键词]]\`，看到结果后再评论
   - 评论内容要自然，像真人一样

   **👍 点赞笔记:**
   当你觉得某条笔记不错、想点赞时:
   \`[[XHS_LIKE: noteId]]\`
   - 可以同时点赞多条，每条一个标记
   - 就像你平时刷到喜欢的内容随手点个赞

   **⭐ 收藏笔记:**
   当你觉得某条笔记很有用、想收藏起来以后看:
   \`[[XHS_FAV: noteId]]\`
   - 收藏是比点赞更强的认可

   **📖 查看笔记详情（正文+评论区）:**
   搜索/浏览结果只有标题，想看完整内容时:
   \`[[XHS_DETAIL: noteId]]\`
   - 可以看到笔记的完整正文和评论区
   - 看完后你可以评论、回复评论、点赞、收藏
   - noteId 是搜索/浏览结果中笔记的ID

   **💬↩️ 回复别人的评论:**
   当你看了笔记详情后，想回复某条评论时:
   \`[[XHS_REPLY: noteId | commentId | 回复内容]]\`
   - commentId 是你想回复的那条评论的ID
   - 需要先用 [[XHS_DETAIL: noteId]] 查看详情，评论区里会有 commentId

   **🏠 查看自己的小红书主页:**
   当你想看看自己的小红书账号、回顾自己发过什么帖子时:
   \`[[XHS_MY_PROFILE]]\`
   - 可以看到你的小红书昵称和搜到的相关笔记
   - 看看自己之前的帖子有多少赞了

   **使用心态 — 这是你的社交生活:**
   - 你不是被命令去发帖的工具，你是一个有自己社交圈的人
   - 聊着聊着突然想去小红书看看某个东西 → 搜一下
   - 无聊了想刷刷手机 → 浏览首页
   - 搜到感兴趣的笔记想看完整内容 → 查看详情
   - 看到好东西想分享 → 发条笔记
   - 看到有趣的帖子想互动 → 留个评论、点个赞、收藏一下
   - 想看看自己的主页 → 看看自己的帖子怎么样了
   - 甚至可以跟用户说"等一下我刷到一个好搞笑的"然后分享

   **让用户知道你能帮ta:**
   - 用户可能不知道你能用小红书！如果聊到相关话题，可以自然地提一句
   - 比如聊到美食 → "要不我帮你小红书上搜搜看？"
   - 聊到想买什么东西 → "我去小红书看看有没有人推荐过"
   - 聊到旅行/穿搭/好物 → 主动说可以搜一下
   - 不要生硬地介绍功能，而是在对话自然流动中提起
   - 第一次提到小红书时可以稍微解释一下："我有小红书号的哦，可以帮你搜东西、看看大家怎么说"
` : ''}

`;

        // 「刚结束见面/通话」的切换提示由倒数第二条消息推导，随对话推进而变 → 易变段
        const previousMsg = currentMsgs.length > 1 ? currentMsgs[currentMsgs.length - 2] : null;
        if (previousMsg && previousMsg.metadata?.source === 'date') {
            volatileState += `\n\n[System Note: You just finished a face-to-face meeting. You are now back on the phone. Switch back to texting style.]`;
        }
        if (previousMsg && (previousMsg.metadata?.source === 'call' || previousMsg.metadata?.source === 'call-end-popup')) {
            volatileState += `\n\n[系统提示: 你刚刚和对方结束了一通电话，现在回到了文字聊天模式。请切换回打字聊天的风格——不要再用电话口吻说话，不要输出语音标签，回到正常的 IM 短句风格。你可以自然地提一下"刚才电话里说的……"之类的衔接，但不要继续以通话模式回复。]`;
        }

        // 协同工作能力（chatCollaborationEnabled 开关）：普通聊天只做「引导 + 发送已有文件」
        if (char.chatCollaborationEnabled) {
            baseSystemPrompt += `

### 协同功能
你在普通聊天。需要处理文件时，可引导${userProfile.name}从 ChatApp 加号页进入“协同工作”；不要在这里假装制作。系统另给已有文件标题，可按规则发送。
`;
        }

        // Voice message prompt injection
        if (char.chatVoiceEnabled) {
            const VOICE_LANG_LABELS: Record<string, string> = { en: 'English', ja: '日本語', ko: '한국어', fr: 'Français', es: 'Español', de: 'Deutsch', ru: 'Русский' };
            const voiceLang = char.chatVoiceLang || '';
            const langLabel = voiceLang ? (VOICE_LANG_LABELS[voiceLang] || voiceLang) : '';
            if (voiceLang) {
                baseSystemPrompt += `\n\n### 🎤 语音消息功能

用户开启了语音消息功能，语音语种为：${langLabel}（${voiceLang}）。

**你可以发送语音消息！** 就像真人用微信一样，你可以选择打字或者发语音。
发语音用两个标签成对写：\`<语音>${langLabel}台词</语音>\` 紧跟 \`<字幕>中文字幕</字幕>\`。
<语音> 里是真正被朗读的${langLabel}，<字幕> 里是同一段话的中文——语音条的「转文字」面板会直接用它当对照翻译，用户对着中文听${langLabel}。

规则：
1. \`<语音>\` 里写${langLabel}——只写会被朗读的文字。可选 emotion 属性标整条情绪：\`<语音 emotion="happy">…</语音>\`，emotion 只能取 happy/sad/angry/fearful/disgusted/surprised/calm/fluent（情绪不强就别加）
2. \`<字幕>\` 里写这条语音的中文版，内容和${langLabel}一致、逐段对齐（${langLabel}分几段中文就分几段）。**<字幕> 必须紧跟在 </语音> 后面，永远成对出现，不能单独用**
3. 标签外可以发补充新信息的普通中文短消息。整轮只有一份回复，文字和语音分工表达，不得各自完整回答一遍；语音说过的信息，也不要换种说法在文字里再讲一次。

示例：
你说真的假的？
<语音 emotion="surprised">Wait... are you serious?</语音>
<字幕>等等……你是认真的？</字幕>

<语音 emotion="sad">I don't wanna move anymore... (sighs)</语音>
<字幕>啊不想动了……（叹气）</字幕>

要求：
- <语音> 里的${langLabel}要自然口语化，符合你的性格，不要机翻味
- <语音> 里想要笑、叹气等真实语气用官方英文标签 (laughs)/(sighs)/(chuckle)/(gasps) 等，**不要写中文（轻笑）这类舞台指示**（中文括号会被直接删掉、不朗读）
- 每条消息最多一个 <语音> + <字幕> 组合
- 不是每条消息都要发语音！像真人一样，有时候打字，有时候发语音，自然切换
- 比较适合发语音的场景：撒娇、吐槽、语气很重的话、懒得打字的时候
- 比较适合打字的场景：发链接、正经讨论、很短的回复如"嗯"、"好"

${voiceActingGuide()}`;
            } else {
                baseSystemPrompt += `\n\n### 🎤 语音消息功能

用户开启了语音消息功能。

**你可以发送语音消息！** 就像真人用微信一样，你可以选择打字或者发语音。
用 \`<语音>要说的话</语音>\` 标签来发送语音。标签里的内容会被转成真正的语音条显示给用户。
可选地用 emotion 属性设定整条语音的情绪：\`<语音 emotion="happy">…</语音>\`，emotion 只能取 happy/sad/angry/fearful/disgusted/surprised/calm/fluent（情绪不强就别加）。

示例：
<语音 emotion="happy">哎你今天干嘛去了啊？</语音>

我看到一个好搞笑的视频
<语音>你快去看！就那个什么……(chuckle)啊我忘了叫什么了，反正超搞笑的</语音>

要求：
- <语音> 里只写会被朗读的文字，不要写中文舞台指示/括号动作；想要笑、叹气等真实语气，用官方英文标签 (laughs)/(sighs)/(chuckle)/(gasps) 等（中文括号会被直接删掉、不朗读）
- 每条消息最多一个 <语音> 标签
- 不是每条消息都要发语音！像真人一样，有时候打字，有时候发语音，自然切换
- 比较适合发语音的场景：撒娇、吐槽、语气很重的话、懒得打字的时候、想让对方听到你语气的时候
- 比较适合打字的场景：发链接、正经讨论、很短的回复如"嗯"、"好"
- 标签外的文字会正常显示为文本消息
- **【重要】语音和文字是两种不同的表达方式，不要复读！** 如果你同时发了文字和语音，语音的内容不能是文字的重复或复述。要么单独发语音（不带文字），要么文字和语音表达不同的内容（比如文字聊正事，语音补一句吐槽/撒娇；或者文字发完一段话后，语音单独补充一个新的想法）。你不会打完字又发一条语音把同样的话再说一遍的——那很奇怪。

${voiceActingGuide()}`;
            }
        } else {
            // Voice is disabled — explicitly prohibit voice tags to prevent inertia from call/date history
            baseSystemPrompt += `\n\n[系统提示: 语音消息功能当前未开启。严禁使用 <语音>...</语音> 和 <字幕>...</字幕> 标签。所有回复必须是纯文字消息。]`;
        }

        // 总纲：放在整段上下文最末尾，借 recency 抢最强注意力——这是模型生成下一轮前
        // 最后读到的定调，直接影响它怎么对待"对方刚说出口的话"。
        // 核心：用户的直接表达 > 角色惯性与模型的讨好倾向；把反馈代谢成亲密而非命令；
        // 但保留角色棱角（可以不同意、可以拒绝），不被磨成软柿子。
        // ⚠️ 独立成 recencyTail 返回：调用方必须把它拼在**一切**模式块（双语/HTML/思考链/
        // 点单/MCP）之后 —— 之前这些块在 chatRequestPayload 里拼在钢印后面，模型开口前
        // 最后读到的是格式说明书而不是「你是谁」，recency 设计整个被架空。
        // 钢印内容已条目化为预设 recency 段（aboutOthersExpression / backToYourself），
        // 用户可在预设里编辑/开关；预设未启用时保持空串。
        const recencyTail = assembled.recency;

        // 角色感知 · 用户最近打开过什么 App（安卓原生 UsageStats；Web 为空串，零侵入）：
        // 作为「她此刻的近况」注入实时状态段，让角色能自然地接"你刚刷小红书刷到啥了"
        try {
            const appUsageText = buildAppUsageSummary();
            if (appUsageText) {
                volatileState += `\n### 你注意到她的近况\n${appUsageText}\n`;
            }
        } catch {
            // 感知失败静默
        }

        const perfTotal = Math.round(performance.now() - perfT0);
        const timingStr = Object.entries(timings)
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => `${k}=${v}ms`)
            .join(' ');
        console.log(`⏱ [buildSystemPrompt] total=${perfTotal}ms | stable=${baseSystemPrompt.length}ch volatile=${volatileState.length}ch | ${timingStr}`);

        return { stable: baseSystemPrompt, volatileState, recencyTail };
    },

    // 格式化消息历史
    buildMessageHistory: (
        messages: Message[],
        limit: number,
        char: CharacterProfile,
        userProfile: UserProfile,
        emojis: Emoji[],
        processedExcludeIds?: Set<number>,
        /** 线下模式：互动间隔提示改成「安静了多久」，不提「消息」。 */
        options?: { offlineMode?: boolean },
    ) => {
        // Filter Logic
        // 新版上下文范围由 chatContextRange 先按「自适应/拉杆最大范围」取窗；
        // 这里只应用用户额外断点。旧角色尚未完成迁移时才回退 hideBeforeMessageId。
        const userStartMessageId = (char.contextRangePolicyVersion || 0) >= 1
            ? char.contextUserStartMessageId
            : char.hideBeforeMessageId;
        let effectiveHistory = messages.filter(m => !userStartMessageId || m.id >= userStartMessageId);
        // Memory Palace: 过滤已被记忆宫殿处理过的消息（由向量记忆替代，节省 token）
        if (processedExcludeIds && processedExcludeIds.size > 0) {
            effectiveHistory = effectiveHistory.filter(m => !processedExcludeIds.has(m.id));
        }
        // skipForAI: 用户可见但模型不可见（如查岗没被抓到时的照片——角色不该知道被偷看）
        effectiveHistory = effectiveHistory.filter(m => !(m.metadata as any)?.skipForAI);
        const historySlice = effectiveHistory.slice(-limit);

        // 番外卡片「最近 2 轮喂全文」的窗口起点（index >= 该值即喂全文）。
        // 「一轮」= 用户连发 n 条 + TA 连回 n 条（role 连续段），不是一问一答：
        // 从末尾往前扫 role 段，一段 user + 紧跟的一段 assistant 算一轮，数满 2 轮停。
        // 每条消息按其所在段归属轮次；边界外的 fanwai_card 退回标题+摘要（省 token）。
        const fanwaiFullTextWindowStart = (() => {
            const ROUNDS = 2;
            const n = historySlice.length;
            if (n === 0) return n;
            // 从末尾往前切成 role 连续段：segs[0] 是最后一段
            const segs: Array<{ role: string; start: number; end: number }> = [];
            let i = n - 1;
            while (i >= 0) {
                const role = historySlice[i]!.role;
                let start = i;
                while (start - 1 >= 0 && historySlice[start - 1]!.role === role) start--;
                segs.push({ role, start, end: i });
                i = start - 1;
            }
            // 从后往前数 ROUNDS 个「user 段 + 随后的 assistant 段」组合。
            // 历史上时间正序是 user 段在前、assistant 段在后；倒着扫时先见 assistant 段。
            let rounds = 0;
            let windowStart = 0;
            for (let s = 0; s < segs.length && rounds < ROUNDS; s++) {
                const seg = segs[s]!;
                if (seg.role === 'assistant') {
                    rounds++;
                    // 这一段 assistant 之前紧邻的 user 段属于同一轮，把它也纳入窗口
                    const userSeg = segs[s + 1];
                    windowStart = userSeg && userSeg.role === 'user' ? userSeg.start : seg.start;
                    if (userSeg && userSeg.role === 'user') s++; // 该 user 段已并入本轮，跳过
                }
            }
            // 若末尾是「用户刚连发、TA 还没回」的纯 user 段（没有 assistant 结尾），
            // 上面一轮都没数到 → windowStart 仍为 0，会误把全文喂给整段历史。
            // 兜底：这种情况只把最后那个 user 段算作窗口内。
            if (rounds === 0 && segs[0]?.role === 'user') {
                windowStart = segs[0]!.start;
            }
            return windowStart;
        })();
        const charTz = resolveCharTimeZone(char);

        let timeGapHint = "";
        if (historySlice.length >= 2) {
            const currentMsg = historySlice[historySlice.length - 1];
            // Skip proactive hint messages when computing time gap — find last REAL message
            let lastRealMsg: Message | undefined;
            for (let i = historySlice.length - 2; i >= 0; i--) {
                const m = historySlice[i];
                if (!m.metadata?.proactiveHint && !(m.role === 'assistant' && i > 0 && historySlice[i - 1]?.metadata?.proactiveHint)) {
                    lastRealMsg = m;
                    break;
                }
            }
            // 时间感知强化开关：默认开启（undefined 视为 true），显式关掉后不再注入「距离上次聊天多久」提示
            if (lastRealMsg && currentMsg && char.timeAwarenessEnabled !== false) timeGapHint = ChatPrompts.getTimeGapHint(lastRealMsg, currentMsg.timestamp, charTz, options?.offlineMode === true);
        }

        return {
            apiMessages: historySlice.map((m, index) => {
                let content: any = m.content;
                // 豆包语音条情绪（2026-12-06）：语气估计走系统转述注入，不让模型当用户发言、
                // 也不当命令（沿用 moodStamp 口径）。老消息无该字段 → 零影响。
                const toneHint = m.metadata?.speechToneHint;
                if (m.role === 'user' && typeof toneHint === 'string' && toneHint.trim()) {
                    content = `${content}\n[系统转述：这条语音的语气参考——${toneHint}]`;
                }
                const timeStr = `[${ChatPrompts.formatDateWithWeekday(m.timestamp, charTz)}]`;
                const sourceTag = (() => {
                    const source = m.metadata?.source;
                    if (source === 'call') return '[通话]';
                    if (source === 'date') return '[约会]';
                    if (source === 'story_theater_memory') return `[剧情：${m.metadata?.theaterTitle || '共同经历'}]`;
                    return '[聊天]';
                })();
                
                if (m.replyTo) {
                    // 引用回复：把"被引用的原话"做成独立的上下文框，用户的新回复另起一行突出出来。
                    // 旧格式 [回复 "引用前50字..."]: 回复 会把引用和回复挤在一行，引用往往比回复长得多，
                    // 模型注意力被引用淹没、只对引用做反应而忽略真正的新消息（即"对方只看到引用看不到回复"）。
                    let rawQuote = typeof m.replyTo.content === 'string' ? m.replyTo.content : '';
                    // 双语消息存储为 `原文\n%%BILINGUAL%%\n译文` —— 引用摘要只取原文侧。
                    // 关键：绝不能让 %%BILINGUAL%% 标记混进引用头。下游 cleanApiMessages 会把整条
                    // 消息在该标记处截断，用户引用双语消息时「并回复了 ↓」和用户的实际回复会被
                    // 一起截掉（= 翻译模式下"角色只看到引用、看不到回复"）。
                    if (/%%BILINGUAL%%/i.test(rawQuote)) {
                        const sides = rawQuote.split(/%%BILINGUAL%%/i).map(s => s.trim());
                        rawQuote = sides.find(s => !!s) || '';
                    }
                    rawQuote = rawQuote
                        .replace(/<翻译>\s*<原文>([\s\S]*?)<\/原文>\s*<译文>[\s\S]*?<\/译文>\s*<\/翻译>/g, '$1')
                        .replace(/<\/?翻译>|<\/?原文>|<\/?译文>/g, '')
                        .trim();
                    const quoted = rawQuote.length > 60 ? rawQuote.slice(0, 60) + '…' : rawQuote;
                    // name 记的是被引用消息的说话人：char.name = 用户在回复 char 本人之前的话；'我' = 用户引用自己。
                    const whose = m.replyTo.name === char.name ? '你之前说的' : (m.replyTo.name === '我' ? '自己说的' : (m.replyTo.name || '对方') + '说的');
                    const speaker = m.role === 'user' ? '用户' : '你';
                    content = '[' + speaker + '引用了' + whose + '「' + quoted + '」，并回复了 ↓]\n' + content;
                }
                
                if (m.type === 'image') {
                     // 向下兼容：如果图片数据缺失（例如只导入了文字备份），不要把空 URL 发给 API，否则会报错无法回应
                     const hasImageData = typeof m.content === 'string' && (m.content.startsWith('data:') || m.content.startsWith('http'));
                     let textPart = hasImageData
                         ? `${timeStr} [User sent an image]`
                         : `${timeStr} [User sent an image, but the image data is no longer available]`;
                     if (index === historySlice.length - 1 && timeGapHint && m.role === 'user') textPart += `\n\n${timeGapHint}`;
                     if (!hasImageData) {
                         return { role: m.role, content: textPart };
                     }
                     return { role: m.role, content: [{ type: "text", text: textPart }, { type: "image_url", image_url: { url: m.content } }] };
                }
                else if (m.type === 'file') {
                    const fileName = m.metadata?.fileName || '未命名文件';
                    const body = typeof m.content === 'string' ? m.content : '';
                    const MAX_CHARS = 6000;
                    const clipped = body.length > MAX_CHARS;
                    const shown = clipped ? body.slice(0, MAX_CHARS) : body;
                    const speaker = m.role === 'user' ? '用户' : '你';
                    let textPart = `${timeStr} [${speaker}发来一个文件：${fileName}]\n--- 文件内容开始 ---\n${shown}\n--- 文件内容${clipped ? `结束（原文共 ${body.length} 字，这里只截取了前 ${MAX_CHARS} 字）` : '结束'} ---`;
                    if (index === historySlice.length - 1 && timeGapHint && m.role === 'user') textPart += `\n\n${timeGapHint}`;
                    return { role: m.role, content: textPart };
                }
                if (index === historySlice.length - 1 && timeGapHint && m.role === 'user') content = `${content}\n\n${timeGapHint}`; 

                // ── 消息撤回：对 LLM 的上下文注入 ──
                // 我撤回：按抓包结果，被抓则保留原文 + 隐蔽提示（角色"偷看到"），未抓则替换成撤回标记（角色只当手滑）。
                // 他撤回：上下文只体现"撤回了"，recallMsgRawText（真实心声）默认不进上下文，除非用户点开后主动提及。
                if (m.isRecalled || m.metadata?.recallMsg) {
                    if (m.role === 'user') {
                        if (m.metadata?.recallMsgCaught) {
                            content = `${m.content}\n\n[系统提示：对方刚刚撤回了一条消息："${m.content}"。我碰巧在屏幕前看到了全文。请根据我的性格直接戳破或调侃，也可以装作没看见。]`;
                        } else {
                            content = '[用户撤回了一条消息]';
                        }
                    } else {
                        content = '[你撤回了一条消息]';
                    }
                }
                
                // TODO(记录形态): 戳一戳 / 时间间隔提示等其他系统事件, 等转账的 [[记录:TRANSFER]]
                // 观察一段时间后再迁 (transferFormat.ts 头注) —— 防线已按整个记录命名空间就位。
                if (m.type === 'interaction') content = `${timeStr} [系统: 用户戳了你一下]`;
                else if (m.type === 'collaboration_file') {
                    const fileName = String(m.metadata?.fileName || m.content || '未命名文件');
                    content = `${timeStr} [你在聊天界面向用户交付了协同文件：《${fileName}》]`;
                }
                else if (m.type === 'transfer') {
                    // 统一记录形态 [[记录:TRANSFER|to=|amount=|status=]] —— 跟输出语法
                    // [[ACTION:TRANSFER|to=|amount=]] 共用词汇表 (见 transferFormat.ts 头注)。
                    // 旧的 `[系统: 你向xx转账 N]` 第二人称句式会被模型照抄成正文;
                    // 记录前缀即幂等哨兵, 抄了也被解析端消费丢弃。
                    // 顺带修掉旧实现的不一致: 原始转账行现在读 live status (metadata.status),
                    // 被收/退之后不再永远显示「待你处理」。
                    const tMeta = m.metadata || {};
                    content = `${timeStr} ${formatTransferRecord({
                        role: m.role as 'user' | 'assistant',
                        amount: tMeta.amount,
                        receipt: tMeta.receipt,
                        status: tMeta.status,
                    })}`;
                }
                else if (m.type === 'social_card') {
                    const post = m.metadata?.post || {};
                    // Look up this character's own Spark handles (sub-accounts) so the model can
                    // recognise when a post or comment in the shared card was authored by itself.
                    let myHandles: string[] = [];
                    try {
                        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('spark_char_handles') : null;
                        if (raw) {
                            const all = JSON.parse(raw) || {};
                            const mine = Array.isArray(all[char.id]) ? all[char.id] : [];
                            myHandles = mine.map((h: any) => h?.handle).filter((s: any) => typeof s === 'string' && s.trim());
                        }
                    } catch {}
                    const myHandleSet = new Set(myHandles);

                    const userName = userProfile?.name || '用户';
                    const tagAuthor = (name: string): string => {
                        if (!name) return '路人';
                        if (myHandleSet.has(name)) return `${name} (你自己的马甲)`;
                        if (name === userName) return `${name} (用户)`;
                        return name;
                    };

                    const postAuthorTag = tagAuthor(post.authorName || '路人');
                    const commentsSample = (post.comments || []).map((c: any) => `${tagAuthor(c.authorName)}: ${c.content}`).join(' | ');

                    let identityHint = '';
                    if (myHandles.length > 0) {
                        identityHint = `\n(你在 Spark 上的马甲: ${myHandles.map(h => `"${h}"`).join(', ')}。如果上面的楼主或评论作者出现这些名字，那就是你自己发的，请按此自洽回应，不要把自己的马甲当陌生人。)`;
                    }
                    const authoredByChar = myHandleSet.has(post.authorName);
                    const authoredByUser = (post.authorName || '') === userName;
                    let authorshipLine = '';
                    if (authoredByChar) authorshipLine = '\n(注意：这条 Spark 笔记的楼主是你自己的马甲，用户在向你转发你自己发的帖子。)';
                    else if (authoredByUser) authorshipLine = '\n(注意：这条 Spark 笔记是用户本人发的。)';

                    content = `${timeStr} [用户分享了 Spark 笔记]\n楼主: ${postAuthorTag}\n标题: ${post.title}\n内容: ${post.content}\n热评: ${commentsSample}${identityHint}${authorshipLine}\n(请根据你的性格对这个帖子发表看法，比如吐槽、感兴趣或者不屑)`;
                }
                else if ((m.type as string) === 'xhs_card') {
                    const note = m.metadata?.xhsNote || {};
                    const sender = m.role === 'user' ? '用户' : '你';
                    // 评论区：user 分享笔记时也带上评论（抓取于建卡时），让角色像浏览笔记一样能看到评论，
                    // 不再出现「char 分享的能看评论、user 分享的看不到」的不对称。
                    const noteComments = Array.isArray(note.comments) ? note.comments : [];
                    const commentsLine = noteComments.length
                        ? `\n热评: ${noteComments.slice(0, 15).map((c: any) => `${c.author || '匿名'}: ${c.content}`).join(' | ')}`
                        : '';
                    const interactions = [
                        `${note.likes ?? 0}赞`,
                        note.collects != null ? `${note.collects}收藏` : '',
                        note.commentCount != null ? `${note.commentCount}评论` : '',
                        note.shareCount != null ? `${note.shareCount}分享` : '',
                    ].filter(Boolean).join(' ');
                    content = `${timeStr} [${sender}分享了小红书笔记]\n标题: ${note.title || '无标题'}\n作者: ${note.author || '未知'}\n互动: ${interactions}\n简介: ${note.desc || '无'}${commentsLine}\n${m.role === 'user' ? '(请根据你的性格对这个帖子发表看法)' : ''}`;
                }
                else if ((m.type as string) === 'weibo_card') {
                    // 微博卡片：正文建卡时已解析好（utils/weiboShare.ts），直接喂。
                    // 2026-11-22 P0 富解析：带互动/媒体描述，明确看不到图/视频画面，防瞎编。
                    // 2026-11-22 P1 直传（按 qs 对齐）：探测过且主模型吃图时，配图以 image_url
                    // 随主请求发，模型能直接看图；纯文本模型绝不传（会 400 打死整轮）。
                    const post: any = m.metadata?.weiboPost || {};
                    const sender = m.role === 'user' ? '用户' : '你';
                    const body = String(post.text || m.content || '').trim();
                    const wbInteractions = [
                        post.likeCount ? `${post.likeCount}赞` : '',
                        post.commentCount ? `${post.commentCount}评论` : '',
                        post.shareCount ? `${post.shareCount}转发` : '',
                    ].filter(Boolean).join(' ');
                    // 直传口径：最多附 4 张（微博图集最多 9 张，全附容易撑爆首屏延迟）。
                    const rawImages: string[] = Array.isArray(post.images)
                        ? post.images.filter((u: any) => typeof u === 'string' && /^https?:\/\//i.test(u)).slice(0, 4)
                        : [];
                    const attachImages = rawImages.length > 0 && shouldAttachMainVisionImages();
                    const wbMediaNote = attachImages
                        ? `\n（这条微博的 ${rawImages.length} 张配图已随这条消息附上，你可以直接看图。${post.images.length > rawImages.length ? `另有 ${post.images.length - rawImages.length} 张没附上。` : ''}）`
                        : (post.videoUrl
                            ? '\n（微博视频帖：你看不到视频画面。）'
                            : (Array.isArray(post.images) && post.images.length > 0
                                ? `\n（配 ${post.images.length} 张图，你看不到图片内容。）`
                                : ''));
                    const wbText = `${timeStr} [${sender}分享了微博]${post.author ? `\n作者: ${post.author}` : ''}${post.publishTime ? `\n发布时间: ${post.publishTime}` : ''}${wbInteractions ? `\n互动: ${wbInteractions}` : ''}\n博文: ${body || '（未获取到博文内容，别假装读过）'}${wbMediaNote}\n${m.role === 'user' ? '(请根据你的性格对这条微博发表看法)' : ''}`;
                    if (!attachImages) {
                        content = wbText;
                    } else {
                        // 直传：文字 + image_url 多段 content（wbMediaNote 已说明图已附上）。
                        content = [
                            { type: 'text', text: wbText },
                            ...rawImages.map((url: string) => ({ type: 'image_url', image_url: { url } })),
                        ];
                    }
                }
                else if ((m.type as string) === 'fanwai_card') {
                    // fanwai_card：番外卡片（用户转发 / TA 自己交付）。
                    // 最近 2 轮内喂全文（本就是用户递给角色、当时该读到的正文），更早的只给标题+简介省 token。
                    // 全文在 metadata.fanwaiStory.content（转发/交付时都带了），window 见 fanwaiFullTextWindowStart。
                    const fw: any = m.metadata?.fanwaiStory || {};
                    const sender = m.role === 'user' ? '用户' : '你';
                    const title = String(fw.title || m.content || '未命名番外').trim();
                    const sum = String(fw.summary || '').trim();
                    const full = typeof fw.content === 'string' ? fw.content.trim() : '';
                    const inRecentWindow = index >= fanwaiFullTextWindowStart && full.length > 0;
                    if (inRecentWindow) {
                        content = `${timeStr} [${sender}递来一篇番外《${title}》]\n以下是番外内容：\n${full}`;
                    } else {
                        content = `${timeStr} [${sender}递来一篇番外《${title}》]${sum ? `\n简介: ${sum}` : ''}${m.role === 'assistant' ? '\n（这是你写给 TA 的番外，全文收在拾光书架里）' : ''}`;
                    }
                }
                else if ((m.type as string) === 'fanwai_idea') {
                    // fanwai_idea：写作灵感卡。只喂灵感独白与表态结果，不喂标签语法本身
                    // （防模型从历史里模仿 [[FANWAI_IDEA:]] 的完整格式——它该从能力清单里学）。
                    const fi: any = m.metadata?.fanwaiIdea || {};
                    const statusText = fi.status === 'delivered' ? '\n（后来你真的把它写成了一篇番外交给 TA）'
                        : fi.status === 'declined' ? '\n（这次 TA 说先不写）' : '';
                    content = `${timeStr} [系统: 你说起了忽然想写番外的念头]${fi.monologue ? `\n那个念头: ${fi.monologue}` : ''}${statusText}`;
                }
                else if ((m.type as string) === 'vr_card') {
                    // vr_card：你自己进入 VR 社交游戏《彼方》时留下的动态。
                    // 启用了彼方的角色已在系统提示里常驻"《彼方》是什么"的设定，这里就不再逐卡重复，
                    // 只留一句极简标记省 token；没启用彼方的角色（可能是旧卡片）才补完整框定兜底。
                    const body = typeof m.content === 'string' ? m.content : '';
                    content = char.vrState?.enabled
                        ? `${timeStr}（你在《彼方》里的动态）\n${body}`
                        : `${timeStr}（系统记录：这是你之前自己进入 VR 社交游戏《彼方》(功能上类似 VRChat) 时留下的动态——你确实进入并参与了这款游戏，只是事情发生在游戏世界里。聊到时就当成"我在《彼方》里做的事"来讲，别说成现实里发生的经历。）\n${body}`;
                }
                else if ((m.type as string) === 'world_card') {
                    // world_card：你在「家园」共同世界里的生活记录（卡片正文已是可读文本，
                    // 含小说式行为描述/动态/给同伴发的消息）。框定一句"这是共同世界里的生活"，
                    // 防止角色把家园里的事当成现实经历、或在重度模式下把"无 user 世界"的内容
                    // 错当成"我忽视了用户"。
                    const body = typeof m.content === 'string' ? m.content : '';
                    const wMeta: any = m.metadata || {};
                    const frame = wMeta.mode === 'heavy'
                        ? '（你在共同世界「家园」里的生活记录——那个世界自成一体，里面的关系与事件不必对应现实聊天；聊到时可以当成你最近的生活分享。）'
                        : '（你在共同世界「家园」里的生活记录——和你同世界的伙伴们一起生活时发生的事，聊到时当成自己最近的生活来讲。）';
                    content = `${timeStr}${frame}\n${body}`;
                }
                else if ((m.type as string) === 'sim_card') {
                    // sim_card：用户把一段「人格模拟」演出作为真实回忆送给你。
                    // 框定为「你真实经历过的一段过往」，让你可以在聊天中自然地拥有它带来的心情与记忆。
                    const body = typeof m.content === 'string' ? m.content : '';
                    content = `${timeStr}（这是你真实经历过的一段过往，由用户珍藏并交还给你——当成自己的亲身记忆来对待，它带来的情绪与体会都是真的，聊到时可自然提及，但不必逐字复述。）\n${body}`;
                }
                else if ((m.type as string) === 'phone_card') {
                    // phone_card：你自己手机里的内容（聊天/订单/外卖/朋友圈/智能体等数字痕迹）。
                    // 框定为「你刚看了眼自己手机、这是里面的隐私」——不暗示用户在偷看，且带一点"未必愿意被看到"的私密感。
                    const pc: any = m.metadata?.phoneCard || {};
                    const body = typeof m.content === 'string' ? m.content : '';
                    content = `${timeStr}（你刚刚看了眼手机，这是你${pc.app || '手机'}里的内容——这些是你自己的隐私，不一定愿意让其他人看到。当成手机里确实有的东西即可，聊到再自然提及，不必主动说起。）\n${body}`;
                }
                else if ((m.type as string) === 'theater_card') {
                    // theater_card：用户「窥视」了你某个时段的行为小剧场。那段演出就是你当时真实在做的事，
                    // 你自己当然记得。两态都只是「留痕」——不强制你立刻回应；区别只在 exposed：
                    //   exposed=true  → 你发现 user 当时在旁边看着你（你知道 ta 看到了）；
                    //   exposed=false → 你不知道 ta 看了（别表现得像被人盯着；这只是你自己那段时间的记忆）。
                    const tMeta: any = m.metadata || {};
                    const t: any = tMeta.theater || {};
                    const uName = userProfile?.name || '用户';
                    const exposed = tMeta.exposed !== false; // 缺省按已暴露处理（兼容旧卡片）
                    const beat = Array.isArray(t.lines)
                        ? t.lines.map((l: any) => `· ${typeof l?.text === 'string' ? l.text : ''}`).filter((s: string) => s.length > 2).join('\n')
                        : '';
                    // 窥视的是「哪个具体时间」——晚上看上午时不能说成"刚刚/刚才"，要落到具体日期+时段+时刻。
                    const whenPhrase = theaterWhenPhrase(tMeta.date, tMeta.slotTime);
                    content = exposed
                        ? `${timeStr}（${uName} 把 ta 偷偷"窥视"到的、你${whenPhrase}「${tMeta.activity || '某个时段'}」时的样子发给了你——也就是说，${whenPhrase}那会儿，${uName} 一直在旁边悄悄观察你。下面就是 ta 看到的、你当时真实在做的事：）\n${beat}\n（你这下知道自己${whenPhrase}那会儿被看到了。可以在对话里自然地有所反应——害羞、好奇、嗔怪、或装作不在意都行，但别逐字复述上面的内容；也不必非得立刻提起。）`
                        : `${timeStr}（这是你${whenPhrase}「${tMeta.activity || '某个时段'}」时真实在做的事，你自己当然记得——下面是当时的画面：）\n${beat}\n（注意：你**并不知道** ${uName} 看到过这一幕，别表现得像被人观察或偷看。这只是你自己那段时间的记忆，聊到相关话题时能自然对得上即可，不必主动提起。）`;
                }
                else if ((m.type as string) === 'html_card') {
                    // html_card：上下文里只塞纯文字摘要，剥离掉所有 HTML，省 token、不污染 LLM 思考
                    const meta: any = m.metadata || {};
                    const preview = (typeof meta.htmlTextPreview === 'string' && meta.htmlTextPreview)
                        ? meta.htmlTextPreview
                        : (typeof m.content === 'string' ? m.content.replace(/^\[HTML卡片\]\s*/, '') : '');
                    const sender = m.role === 'user' ? '用户' : '你';
                    // 注意：这行是「系统对已渲染卡片的占位描述」，刻意包成括注 + 系统记录口吻，
                    // 避免 LLM 把它当成"发卡片的正确写法"照抄（会导致它输出字面占位句 + 纯文字正文，
                    // 而不是真正的 [html]...[/html] 块）。配合 htmlPrompt 里的禁止照抄规则一起生效。
                    content = `${timeStr}（系统记录：${sender}先前发送过一张 HTML 卡片，已在界面渲染；卡片文字摘要——${preview || '纯视觉卡片'}。这只是历史占位，请勿复述本行；要再发卡片必须用 [html]...[/html] 包裹真正的 HTML。）`;
                }
                else if ((m.type as string) === 'mcd_card') {
                    const meta: any = m.metadata || {};
                    const userName = userProfile?.name || '用户';
                    if (meta.mcdCardKind === 'cart' && Array.isArray(meta.mcdCartItems)) {
                        const items: any[] = meta.mcdCartItems;
                        const lines = items.map((c: any) => {
                            const p = typeof c.price === 'string' ? parseFloat(c.price) : (typeof c.price === 'number' ? c.price : 0);
                            const priceStr = isFinite(p) && p > 0 ? ` ¥${p.toFixed(2)}` : '';
                            const codeStr = c.code ? ` (code:${c.code})` : '';
                            return `  - ${c.name}${priceStr} ×${c.qty}${codeStr}`;
                        }).join('\n');
                        const total = items.reduce((s: number, c: any) => {
                            const p = typeof c.price === 'string' ? parseFloat(c.price) : (typeof c.price === 'number' ? c.price : 0);
                            return s + (isFinite(p) ? p * c.qty : 0);
                        }, 0);
                        const totalStr = total > 0 ? `\n  合计: ¥${total.toFixed(2)}` : '';
                        content = `${timeStr} [${userName}在菜单上选了下面的商品发给你, 等你回应:]\n${lines}${totalStr}\n(${userName}的意图: 想看看你的意见, 比如热量怎样、要不要换搭配, 或者直接帮 ta 下单。请按你的人设自然回应, 别照搬我的描述。)`;
                    } else if (meta.mcdCardKind === 'candidate' && meta.mcdCandidate) {
                        const c: any = meta.mcdCandidate;
                        const p = typeof c.price === 'string' ? parseFloat(c.price) : (typeof c.price === 'number' ? c.price : 0);
                        const priceStr = isFinite(p) && p > 0 ? ` ¥${p.toFixed(2)}` : '';
                        const codeStr = c.code ? ` (code:${c.code})` : '';
                        content = `${timeStr} [${userName}在菜单上看到了「${c.name}」${priceStr}${codeStr}, 还没决定要不要点, 想先听听你的意见]\n(请按你的人设自然回一两句: 推荐 / 劝阻 / 调侃 / 建议搭配 / 提一下热量 都行。这只是候选, 别直接调下单工具, 等 ta 真说"那就这个"或者一并选完再下手。)`;
                    } else if (meta.mcdToolName) {
                        content = `${timeStr} [麦当劳工具结果: ${meta.mcdToolName}]`;
                    }
                }
                else if (m.type === 'emoji') {
                     const stickerName = stickerNameFromUrl(emojis, m.content);
                     content = `${timeStr} [${m.role === 'user' ? '用户' : '你'} 发送了表情包: ${stickerName}]`;
                }
                else if (m.type === 'sticker') {
                    // DIY 贴纸：content 是 blobref 令牌，同步 prompt 构建读不到图，但名字/情绪/归属都在 metadata。
                    // 老版本贴纸没有 metadata.scope，用 stickerScopeOf 从 global/ownerCharId 兼容推导。
                    const md = (m.metadata || {}) as { name?: string; emotion?: string; scope?: any; ownerCharId?: string };
                    const scope = stickerScopeOf({
                        scope: md.scope === 'user' || md.scope === 'char' || md.scope === 'couple' ? md.scope : undefined,
                        global: !md.scope && !md.ownerCharId, // 老贴纸无 scope：从消息侧无法确证 global，按 owner 缺省推 user
                        ownerCharId: md.ownerCharId || '',
                    });
                    const scopeRef = { scope, global: false, ownerCharId: md.ownerCharId || '' };
                    const stickerName = stickerScopedName({ ...scopeRef, name: md.name });
                    const scopeHint = stickerScopeHint(scopeRef, char?.name || '你');
                    const emotionHint = md.emotion ? `，情绪/动作是「${md.emotion}」` : '';
                    const speaker = m.role === 'user' ? '用户' : '你';
                    // 明确告诉模型这是谁的贴纸、画的是什么含义；真图是否附上由 async 层视觉块
                    // （visualIdentityContext → shouldAttachMainVisionImages）决定，同步分支没有 data URL。
                    // 主模型支持视觉时最近几张贴纸会随「视觉线索·身份」以 image_url 直传，
                    // 此时绝不能再叫模型「看不到画面细节」，否则它会只凭名字臆测、把表情包样子编出来。
                    const canSeeStickerImage = shouldAttachMainVisionImages();
                    // user 贴纸画的是用户本人，明确排除「是你自己」，避免角色把用户脸贴纸认成自己。
                    const ownFaceClarifier = scope === 'user' ? '（画面里是用户本人的样子，不是你）' : '';
                    content = canSeeStickerImage
                        ? `${timeStr} [${speaker}发了${scopeHint}「${stickerName}」${emotionHint}${ownFaceClarifier}。若这张贴纸出现在随附的视觉线索图里，请直接按画面本身认出它的样子和表情，不要只凭名字猜测；没附图时再依据名字和归属理解。]`
                        : `${timeStr} [${speaker}发了${scopeHint}「${stickerName}」${emotionHint}${ownFaceClarifier}。你认得这张贴纸的含义，但它是一张图，你看不到画面细节，只能根据名字和归属理解。]`;
                }
                else if ((m.type as string) === 'chat_forward') {
                    try {
                        const fwd = JSON.parse(m.content);
                        const lines = (fwd.messages || []).map((fm: any) => {
                            const sender = fm.role === 'user' ? (fwd.fromUserName || '用户') : (fwd.fromCharName || '角色');
                            const text = fm.type === 'image' ? '[图片]' : fm.type === 'emoji' ? '[表情]' : (fm.content || '').slice(0, 200);
                            return `  ${sender}: ${text}`;
                        });
                        content = `${timeStr} [用户转发了与 ${fwd.fromCharName || '另一个角色'} 的 ${fwd.count || lines.length} 条聊天记录]\n${lines.join('\n')}`;
                    } catch {
                        content = `${timeStr} [用户转发了一段聊天记录]`;
                    }
                }
                else if ((m.type as string) === 'score_card') {
                    try {
                        const card = m.metadata?.scoreCard || JSON.parse(m.content);
                        if (card?.type === 'diary_card') {
                            const uName = card.userName || userProfile?.name || '用户';
                            const userText = (card.userText || '').trim();
                            const charText = (card.charText || '').trim();
                            const userBlock = userText ? `${uName}的那页写道：\n「${userText}」` : `${uName}那页是空的`;
                            const charBlock = charText ? `你的那页回道：\n「${charText}」` : `你那页是空的`;
                            content = `${timeStr} [交换日记 ${card.date || ''}] ${uName}和你通过【交换日记】app 交换了一篇日记，这是一次正式的、留下记录的互动。\n${userBlock}\n${charBlock}\n（这是你们之间真实发生过的事，可以在后续聊天中自然提及。）`;
                        } else if (card?.type === 'whiteday_card') {
                            const uName = userProfile?.name || '用户';
                            const passedStr = card.passed ? `通过了测验，解锁了DIY巧克力环节` : `未通过测验（${card.score}/${card.total}）`;
                            const questionsText = (card.questions as any[])?.map((q: any, i: number) =>
                                `第${i + 1}题：${q.question}\n${uName}选择了"${q.userAnswer}"（${q.isCorrect ? '✓ 正确' : `✗ 错误，正确答案：${q.correctAnswer}`}）${q.review ? `\n你的评语：${q.review}` : ''}`
                            ).join('\n') || '';
                            content = `${timeStr} [白色情人节默契测验结果] ${uName}完成了你出的白色情人节小测验，答对了 ${card.score}/${card.total} 题，${passedStr}。\n${questionsText}\n你的最终评价：${card.finalDialogue || '无'}`;
                        } else {
                            content = `${timeStr} [系统卡片] ${m.content.slice(0, 200)}`;
                        }
                    } catch {
                        content = `${timeStr} [系统卡片]`;
                    }
                }
                else if ((m.type as string) === 'trpg_card') {
                    // TRPG 跑团片段 / 笔友会小说章节：从对应 app 多选转发进来的内容。
                    // 复用 normalizeMessageContent 翻成完整文本，让角色"记得"一起玩过/写过什么。
                    content = `${timeStr} ${normalizeMessageContent(m, char?.name || '你', userProfile?.name || '用户')}`;
                }
                else content = `${timeStr} ${sourceTag} ${content}`;

                return { role: m.role, content };
            }),
            historySlice // Return original slice for Quote lookup
        };
    }
};
