/**
 * utils/promptAssembler.ts
 * 统一提示词组装器 —— SullyOS 的「预设驱动动态注入」核心。
 *
 * 参照 ai-virtual-phone 的 assemblePromptPayload，适配 SullyOS 三段式：
 *
 * 输入（角色/用户/历史/预设/世界书…）
 *   → 1. 世界书关键词激活并分区（复用 utils/worldbook）
 *   → 2. 创建宏引擎，注入数据源宏 + 调用方自定义宏
 *   → 3. 按预设条目数组顺序遍历：
 *          marker 条目 → buildMarkerContent 从数据源动态注入内容
 *          普通条目   → 宏展开其模板内容
 *          tags 过滤 + enabled 开关 + 空内容跳过
 *   → 4. 按条目 section（stable/volatile/recency）分组
 *   → 5. 输出三段文本 + blocks（供调试查看器）
 *
 * 兼容性承诺：
 * - 内置预设的条目顺序逐字对齐 ContextBuilder.buildCoreContext(deferVolatile=true)
 *   的既有输出顺序，保证接入后 system prompt 与现状一致（前缀缓存不破）。
 * - volatile 段内容 = 原 buildVolatileCoreState 三块（时间/宫殿召回/buff）。
 */
import type { CharacterProfile, UserProfile, Message } from '../types';
import { ContextBuilder } from './context';
import { MacroEngine, postProcessTrim } from './macroEngine';
import {
    resolveWorldbookEntries,
    splitWorldbookSections,
    formatWorldbookSection,
    WORLDBOOK_POSITION_LABELS,
    type WorldbookScanMessage,
} from './worldbook';
import { filterWorldbooksForScene, type WorldbookSceneId } from './worldbookScenes';
import { normalizeUserImpression } from './impression';
import { acceptedCharStyleObs } from './stylePrefs';
import { isEmotionFeatureOn } from './scheduleFeature';
import { applyInputRegex } from './regexEngine';
import { loadRegexRules } from './regexStorage';
import type {
    PresetConfig,
    PresetPromptEntry,
    PresetMarkerIdentifier,
    PromptSection,
    PromptRole,
} from './presetTypes';
import { PRESET_MARKERS } from './presetTypes';
import { buildPublicityInjection } from './publicity';

/** 组装器输入 */
export interface AssemblerInput {
    char: CharacterProfile;
    user: UserProfile;
    /** 预设（内置或用户自定义）；为空时回退到「仅 marker + 无预设」的最小输出 */
    preset: PresetConfig | null;
    /** 聊天历史（用于世界书关键词激活） */
    history?: WorldbookScanMessage[];
    /** 调用方自定义宏（覆盖内置宏） */
    customMacros?: Record<string, string | (() => string)>;
    /** 群聊共享场景：跳过用户画像（已在共享块注入） */
    skipUserProfile?: boolean;
    /** 群聊共享场景：跳过世界观（已在共享块注入） */
    skipWorldview?: boolean;
    /** 情绪评估等轻量场景：跳过详细记忆 */
    includeDetailedMemories?: boolean;
    /** 外部传入的记忆宫殿召回文本（优先级低于 char.memoryPalaceInjection） */
    memoryPalaceContext?: string;
    /** 时间选项 */
    timeOptions?: { lastInteractionTs?: number; skipTimeAwareness?: boolean };
    /** 当前生成场景：传了就按条目的 scenes 过滤世界书；不传 = 不过滤（兼容旧调用方）。 */
    worldbookScene?: WorldbookSceneId;
    /** 群聊选项 */
    groupOptions?: {
        skipUserProfile?: boolean;
        skipWorldview?: boolean;
        skipWorldbookIds?: Set<string>;
        headerOverride?: string;
    };
    /**
     * 当前场景标签（如 ['chat'] / ['date'] / ['group']）：
     * 传了则只注入「tags 为空」或「tags 与之有交集」的条目（场景专属条目的开关）；
     * 不传 = 不做场景过滤（全量按原逻辑）。
     */
    appTags?: string[];
    /**
     * true（默认）：stable/volatile/recency 三段分离输出（聊天主路径，吃前缀缓存）。
     * false：volatile 条目按 inlineOrder 插回 stable 原位，输出单串 system
     *       （见面 DateApp 等「一次拼全」场景，与 buildCoreContext 全量输出一致）。
     */
    deferVolatile?: boolean;
}

/** 单个组装完成的块 */
export interface AssembledBlock {
    identifier: string;
    name: string;
    section: PromptSection;
    role: PromptRole;
    order: number;
    content: string;
    /** 世界书 marker 块的逐条明细（仅世界书区有激活条目时存在），供 DevDebugPanel 定位大头 */
    details?: WorldbookEntryDetail[];
}

/** 世界书单条激活明细：哪本书、多大、靠什么激活、落在哪个位置 */
export interface WorldbookEntryDetail {
    title: string;
    chars: number;
    kind: '常驻' | '关键词';
    position: string;
}

/** 组装结果：三段式 + 块列表（调试用） */
export interface AssemblerResult {
    stable: string;
    volatile: string;
    recency: string;
    blocks: AssembledBlock[];
}

// ── 最近一次组装记录（调试查看器用）────────────────────
// 每次 assembleSystemPrompt 都会刷新，供 DevDebugPanel 显示「本轮实际注入的预设条目」。
export interface AssembleRecord {
    at: number;
    presetId: string | null;
    presetName: string | null;
    blocks: AssembledBlock[];
}

/** 全局事件：预设组装完成（DevDebugPanel 等订阅刷新） */
export const ASSEMBLE_EVENT = 'sullyos:preset-assembled';

let lastAssembleRecord: AssembleRecord | null = null;

export function getLastAssembleRecord(): AssembleRecord | null {
    return lastAssembleRecord;
}

function recordAssemble(result: AssemblerResult, preset: PresetConfig | null): void {
    lastAssembleRecord = {
        at: Date.now(),
        presetId: preset?.id ?? null,
        presetName: preset?.name ?? null,
        blocks: result.blocks,
    };
    try {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new CustomEvent(ASSEMBLE_EVENT, { detail: lastAssembleRecord }));
        }
    } catch {
        // 非浏览器环境（node 测试）静默
    }
}

/** 内置宏的默认值（可被 customMacros 覆盖） */
function buildDefaultMacros(
    char: CharacterProfile,
    user: UserProfile,
    input: AssemblerInput,
): Record<string, string | (() => string)> {
    return {
        charName: char.name,
        userName: user.name,
        header: input.groupOptions?.headerOverride ?? '[System: Roleplay Configuration]',
    };
}

/** marker 条目内容构建（逐字对齐 ContextBuilder.buildCoreContext 的既有输出） */
function buildMarkerContent(
    marker: PresetMarkerIdentifier,
    input: AssemblerInput,
    ctx: {
        sections: ReturnType<typeof splitWorldbookSections>;
        engine: MacroEngine;
    },
): string {
    const { char, user } = input;
    const { sections, engine } = ctx;
    const skipUserProfile = input.skipUserProfile || input.groupOptions?.skipUserProfile;
    const skipWorldview = input.skipWorldview || input.groupOptions?.skipWorldview;
    const includeDetailedMemories = input.includeDetailedMemories !== false;

    switch (marker) {
        // ── 世界书分区 ───────────────────────────────
        case PRESET_MARKERS.WORLDINFO_BEFORE:
            return formatWorldbookSection(sections.beforeCharacter, '世界书 · 角色设定前');
        case PRESET_MARKERS.WORLDINFO_AFTER:
            return formatWorldbookSection(sections.afterCharacter, '扩展设定集 (Worldbooks)');
        case PRESET_MARKERS.WORLDINFO_EXAMPLES_BEFORE:
            return formatWorldbookSection(sections.beforeExamples, '世界书 · 示例消息前');
        case PRESET_MARKERS.WORLDINFO_EXAMPLES_AFTER:
            return formatWorldbookSection(sections.afterExamples, '世界书 · 示例消息后');
        case PRESET_MARKERS.WORLDINFO_AUTHOR_TOP:
            return formatWorldbookSection(sections.authorsNoteTop, '世界书 · 作者注释顶部');
        case PRESET_MARKERS.WORLDINFO_AUTHOR_BOTTOM:
            return formatWorldbookSection(sections.authorsNoteBottom, '世界书 · 作者注释底部');

        // ── 角色身份 ─────────────────────────────────
        case PRESET_MARKERS.CHAR_IDENTITY: {
            let block = `### 你的身份 (Character)\n`;
            block += `- 名字: ${char.name}\n`;
            block += `- 用户备注/爱称 (User Note/Nickname): ${char.description || '无'}\n`;
            block += `  (注意: 这个备注是用户对你的称呼或印象，可能包含比喻。如果备注内容（如“快乐小狗”）与你的核心设定冲突，请以核心设定为准，不要真的扮演成动物，除非核心设定里写了你是动物。)\n`;
            block += `- 核心性格/指令:\n${char.systemPrompt || '你是一个温柔、拟人化的AI伴侣。'}\n\n`;
            return block;
        }

        // ── 自我领悟 / 世界观 ────────────────────────
        case PRESET_MARKERS.SELF_INSIGHTS: {
            if (!char.selfInsights || char.selfInsights.length === 0) return '';
            let block = `### 内在认知 (Self Insights)\n`;
            block += `以下是你在独处反思中逐渐想明白的事，它们已经成为你的一部分：\n`;
            char.selfInsights.forEach(insight => {
                block += `- ${insight}\n`;
            });
            return `${block}\n`;
        }

        case PRESET_MARKERS.WORLDVIEW: {
            if (skipWorldview) return '';
            if (char.worldview && char.worldview.trim()) {
                return `### 世界观与设定 (World Settings)\n${char.worldview}\n\n`;
            }
            return '';
        }

        // ── 用户画像 / 印象 ──────────────────────────
        case PRESET_MARKERS.USER_PERSONA:
        case PRESET_MARKERS.USER_PROFILE: {
            if (skipUserProfile) return '';
            return `### 互动对象 (User)\n- 名字: ${user.name}\n- 设定/备注: ${user.bio || '无'}\n\n`;
        }

        case PRESET_MARKERS.PRIVATE_IMPRESSION: {
            if (skipUserProfile) return '';
            const imp = normalizeUserImpression(char.impression);
            if (!imp) return '';
            let block = `### [私密档案: 我眼中的${user.name}] (Private Impression)\n`;
            block += `(注意：以下内容是你内心对TA的真实看法，不要直接告诉用户，但要基于这些看法来决定你的态度。)\n`;
            block += `- 核心评价: ${imp.personality_core.summary}\n`;
            block += `- 互动模式: ${imp.personality_core.interaction_style}\n`;
            block += `- 我观察到的特质: ${imp.personality_core.observed_traits.join(', ')}\n`;
            block += `- TA的喜好: ${imp.value_map.likes.join(', ')}\n`;
            if (imp.behavior_profile.emotion_summary) block += `- TA的情绪模式: ${imp.behavior_profile.emotion_summary}\n`;
            if (imp.emotion_schema.triggers.positive.length) block += `- 正向触发点（什么会让ta开心）: ${imp.emotion_schema.triggers.positive.join(', ')}\n`;
            block += `- 情绪雷区（负向触发）: ${imp.emotion_schema.triggers.negative.join(', ')}\n`;
            if (imp.emotion_schema.stress_signals.length) block += `- 压力信号（ta状态不对的征兆）: ${imp.emotion_schema.stress_signals.join(', ')}\n`;
            block += `- 舒适区: ${imp.emotion_schema.comfort_zone}\n`;
            block += `- 最近观察到的变化: ${imp.observed_changes ? imp.observed_changes.map(c => typeof c === 'string' ? c : (c as any)?.description ? `[${(c as any).period}] ${(c as any).description}` : JSON.stringify(c)).join('; ') : '无'}\n\n`;
            return block;
        }

        // ── 记忆 ─────────────────────────────────────
        case PRESET_MARKERS.ROOM_PLATES: {
            if (char.memoryPalaceEnabled && char.roomPlatesInjection && char.roomPlatesInjection.trim()) {
                return `${char.roomPlatesInjection}\n`;
            }
            return '';
        }

        case PRESET_MARKERS.MEMORY_BANK: {
            let block = `### 记忆系统 (Memory Bank)\n`;
            let memoryContent = '';
            if (char.refinedMemories && Object.keys(char.refinedMemories).length > 0) {
                memoryContent += `**长期核心记忆 (Key Memories)**:\n`;
                Object.entries(char.refinedMemories).sort().forEach(([date, summary]) => {
                    memoryContent += `- [${date}]: ${summary}\n`;
                });
            }
            if (includeDetailedMemories && char.activeMemoryMonths && char.activeMemoryMonths.length > 0 && char.memories) {
                let details = '';
                char.activeMemoryMonths.forEach(monthKey => {
                    // monthKey format: YYYY-MM；日期分隔符归一化后按前缀匹配（兼容 / 、年月日）
                    const logs = char.memories!.filter(m => {
                        let normDate = m.date.replace(/[\/年月]/g, '-').replace('日', '');
                        const parts = normDate.split('-');
                        if (parts.length >= 2) {
                            const y = parts[0];
                            const mo = parts[1].padStart(2, '0');
                            normDate = `${y}-${mo}`;
                        }
                        return normDate.startsWith(monthKey);
                    });

                    if (logs.length > 0) {
                        const DETAIL_CHAR_BUDGET = 5000; // 详细日志字符预算（只约束未精炼的原文，旬总结不受此限）
                        // 按日期升序
                        const sortedLogs = [...logs].sort((a, b) => {
                            const na = a.date.replace(/[\/年月]/g, '-').replace('日', '');
                            const nb = b.date.replace(/[\/年月]/g, '-').replace('日', '');
                            return na < nb ? -1 : na > nb ? 1 : 0;
                        });
                        // 每天归属的旬：1~10 → P1，11~20 → P2，21~月末 → P3
                        const periodKeyOf = (date: string): string => {
                            const norm = date.replace(/[\/年月]/g, '-').replace('日', '');
                            const day = parseInt(norm.split('-')[2] || '1', 10);
                            return `${monthKey}-P${day <= 10 ? 1 : day <= 20 ? 2 : 3}`;
                        };
                        const periods = char.refinedPeriods || {};
                        // 已精炼的旬（有旬总结）→ 整旬用总结表示；未精炼的 → 注入详细日志原文
                        const refinedPks = [...new Set(sortedLogs.map(m => periodKeyOf(m.date)).filter(pk => !!periods[pk]))].sort();
                        const unrefined = sortedLogs.filter(m => !periods[periodKeyOf(m.date)]);

                        details += `\n> 详细回忆 [${monthKey}]:\n`;

                        // ── 已精炼部分：旬总结（整旬一份，不重复注入该旬的每日原文）──
                        if (refinedPks.length > 0) {
                            details += `  （以下日期段已精简为旬总结）\n`;
                            details += refinedPks.map(pk => `  · [${pk}] ${periods[pk]}`).join('\n') + '\n';
                        }

                        // ── 未精炼部分：详细日志原文（字符预算内从最新往回取，输出保持时间正序）──
                        if (unrefined.length > 0) {
                            const picked: typeof unrefined = [];
                            let used = 0;
                            for (let k = unrefined.length - 1; k >= 0; k--) {
                                const line = `  - ${unrefined[k].date} (${unrefined[k].mood || 'rec'}): ${unrefined[k].summary}\n`;
                                if (used + line.length > DETAIL_CHAR_BUDGET && picked.length > 0) break;
                                picked.unshift(unrefined[k]);
                                used += line.length;
                            }
                            if (picked.length < unrefined.length) {
                                details += `  （未精炼的日志太多、超出预算，只保留最近 ${picked.length} 天——可在记忆馆点「精炼本旬」收进旬总结）\n`;
                            }
                            picked.forEach(m => {
                                details += `  - ${m.date} (${m.mood || 'rec'}): ${m.summary}\n`;
                            });
                        }
                    }
                });
                if (details) {
                    memoryContent += `\n**当前激活的详细回忆 (Active Recall)**:${details}`;
                }
            }
            if (!memoryContent) memoryContent = '(暂无特定记忆，请基于当前对话互动)';
            return `${block}${memoryContent}\n\n`;
        }

        // ── 易变段（volatile）────────────────────────
        case PRESET_MARKERS.TIME_AWARENESS:
            return ContextBuilder.buildTimeAwarenessBlock(char, input.timeOptions);

        case PRESET_MARKERS.MEMORY_PALACE: {
            if (includeDetailedMemories && char.memoryPalaceEnabled) {
                const mpContext = char.memoryPalaceInjection || input.memoryPalaceContext;
                if (mpContext && mpContext.trim()) return `${mpContext}\n\n`;
            }
            return '';
        }

        case PRESET_MARKERS.EMOTION_BUFF: {
            if (isEmotionFeatureOn(char) && char.buffInjection) {
                return `${char.buffInjection}\n\n`;
            }
            return '';
        }

        // ── 对外关系状态（publicity · 角色自己记的「外面是什么样」）──
        case PRESET_MARKERS.PUBLICITY: {
            const block = buildPublicityInjection(char);
            return block ? `${block}\n\n` : '';
        }

        // ── 表达底线 ─────────────────────────────────
        case PRESET_MARKERS.ANTI_FILLER: {
            if (input.groupOptions) return '';
            return `### 表达底线 (Anti-Filler)\n当你觉得"没什么可说"的时候，不要用空泛的感慨、万能句式或华丽排比去填充——那是没话找话，对方一眼就能看出来。素材永远比你以为的多：对方的用词、ta 怎么说的、ta 没说的部分、此刻的情境、你们的过去、你心里闪过的念头——挑一两条往深处走就够了。宁可一个具体的小细节，不要一句谁都能说的话。\n\n`;
        }

        default:
            return '';
    }
}

/**
 * 主入口：把「预设 + 数据源」组装成三段式 system prompt。
 *
 * @returns stable / volatile / recency 三段文本（调用方按既有三段式布局拼接）
 */
export function assembleSystemPrompt(input: AssemblerInput): AssemblerResult {
    const { char, user, preset } = input;
    const history = input.history ?? [];

    // ── 1. 世界书关键词激活 + 分区 ──────────────────
    const worldbookEntries = resolveWorldbookEntries(
        filterWorldbooksForScene(char.mountedWorldbooks || [], input.worldbookScene),
        history,
        char.name,
        user.name,
    );
    const sections = splitWorldbookSections(worldbookEntries);

    // ── 2. 宏引擎：内置宏 + 调用方自定义宏 ──────────
    const engine = new MacroEngine(char.name, user.name);
    engine.setAll(buildDefaultMacros(char, user, input));
    if (input.customMacros) engine.setAll(input.customMacros);

    // ── 3. 遍历预设条目 ─────────────────────────────
    const deferVolatile = input.deferVolatile !== false;
    const blocks: AssembledBlock[] = [];
    if (preset) {
        for (const entry of preset.prompts) {
            if (!entry.enabled) continue;
            // 场景标签过滤：appTags 传了才启用（条目 tags 为空 = 全场景）
            if (!isEntryActiveInScene(entry, input.appTags)) continue;
            // 关键词触发：injectionMode=keyword 时扫描最近历史，命中才注入
            if (!isKeywordTriggered(entry, history)) continue;
            const content = assembleEntry(entry, input, { sections, engine });
            if (!content) continue;
            // 世界书 marker 块附带逐条明细（不影响 content，仅调试展示用）
            const details = entry.marker ? collectWorldbookDetails(entry.identifier, sections) : undefined;
            // deferVolatile=false：volatile 条目（有 inlineOrder）内联进 stable 原位
            const inline = !deferVolatile && entry.section === 'volatile' && entry.inlineOrder != null;
            blocks.push({
                identifier: entry.identifier,
                name: entry.name,
                section: inline ? 'stable' : entry.section,
                role: entry.role,
                order: entry.inlineOrder ?? entry.order,
                content,
                details,
            });
        }
    }

    // ── 3.5 用户全局注入：表达偏好 + 反预设（2026-11-08）──
    // 不走预设条目，作为合成块直接进 stable（order 最小 = 拼在最前）。
    // 用户要求前置：这类硬性规则放 prompt 尾部模型容易不听。
    // 数据直接读 input.user（UserProfile），同步无 IO；私聊/群聊/主动消息全入口生效。
    const userGlobalInjection = buildUserGlobalInjection(input);
    if (userGlobalInjection) {
        blocks.push({
            identifier: 'user_global_rules',
            name: '用户表达偏好与反预设',
            section: 'stable',
            role: 'system',
            order: -100,
            content: userGlobalInjection,
        });
    }

    // ── 4. 按段拼接 ─────────────────────────────────
    // 逐字对齐 buildCoreContext：块之间不做 trim、不做格式化插入，
    // 直接 concat —— 块与块之间的空行数完全由各 marker 内容自带（与现状一致）。
    // 段内按 order 升序（deferVolatile=false 时 volatile 条目经 inlineOrder 归位）。
    const joinSection = (section: PromptSection): string => {
        const parts = blocks
            .filter(b => b.section === section)
            .sort((a, b) => a.order - b.order)
            .map(b => b.content);
        if (parts.length === 0) return '';
        return parts.join('');
    };

    return trackAssemble({
        stable: joinSection('stable'),
        volatile: joinSection('volatile'),
        recency: joinSection('recency'),
        blocks,
    }, preset);
}

/** 组装完成后记录（供调试查看器）—— 在 assembleSystemPrompt 末尾调用 */
function trackAssemble(result: AssemblerResult, preset: PresetConfig | null): AssemblerResult {
    recordAssemble(result, preset);
    return result;
}

/**
 * 用户全局注入块：表达偏好（防句式）+ 反预设指令。
 * 格式定稿（2026-11-08）：比起「xxx」，我会更喜欢yyy这样的做法/表达。
 * - 表达偏好：UserProfile.stylePreferences 中启用的条目（≤10 条）；
 * - 反预设：UserProfile.noPersonaAssumption !== false 时注入
 *   （禁替用户代言、禁凭空假定用户人设；基于真实记忆的推断不受影响）。
 * 两个块都为空时返回空串（不产生空块）。
 */
function buildUserGlobalInjection(input: AssemblerInput): string {
    const user = input.user;
    if (!user) return '';
    const parts: string[] = [];

    const prefs = (user.stylePreferences || [])
        .filter(p => p && p.enabled && p.avoid.trim() && p.prefer.trim())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 10);
    if (prefs.length > 0) {
        const lines = prefs.map(p => `- 比起「${p.avoid.trim()}」，我会更喜欢${p.prefer.trim()}这样的做法/表达`);
        parts.push(
            `### ${user.name}的表达偏好（硬性要求）\n` +
            `下面是${user.name}亲自写下的沟通偏好，条条都是 ta 在意的事。这些句子描述的是 ta 喜欢的**沟通方向和分寸**，不是让你照着念的台词模板：\n` +
            `- 把每条偏好理解成一个"说话的感觉"，然后用你自己的话、贴合当下情境自然说出来。\n` +
            `- 严禁逐字复述偏好里的词句（例如偏好写"直接表达情绪"，不要每次都蹦"我直接告诉你"这类原句复读）——同一条偏好在不同场景应该有很多种自然表达。\n` +
            `- 偏好影响的是你的语气和方式，不是每句话都要刻意宣告一遍；已经做到时就不用再点破。\n` +
            `${lines.join('\n')}\n`,
        );
    }

    if (user.noPersonaAssumption !== false) {
        parts.push(
            `### 禁止预设${user.name}（最高优先级）\n` +
            `- 不得替${user.name}说话、行动、做决定，或描写 ta 的心理活动与反应——ta 的言行只能来自 ta 自己发出的消息。\n` +
            `- 不得凭空假定${user.name}是什么样的人、会怎么想、会怎么做、有什么习惯或性格；ta 的人设以 ta 实际说过、做过的事为准。\n` +
            `- 基于你们真实相处记忆的回忆与合理推断不受此限——那是了解，不是预设。\n`,
        );
    }

    // 角色级观察偏好（P3）：char 自己观察、用户已「记住」的条目，只注入该角色。
    const obsList = acceptedCharStyleObs(input.char);
    if (obsList.length > 0) {
        const lines = obsList.map(o => `- 比起「${o.avoid}」，${user.name}会更喜欢${o.prefer}这样的做法/表达`);
        parts.push(
            `### 你观察到的${user.name}的表达偏好\n` +
            `这是你在相处中观察到的、${user.name}已经确认「记住」的沟通偏好。这些是说话的感觉和分寸，不是台词模板：\n` +
            `- 按当下情境用你自己的话自然表达，不要逐字复述偏好里的词句，也不要每句话都刻意宣告一遍。\n` +
            `- 同一条偏好在不同场景应该有很多种说法，做到了就不用点破：\n` +
            `${lines.join('\n')}\n`,
        );
    }

    return parts.join('\n');
}

/** 组装单个条目（marker → 数据源注入；普通 → 宏展开），返回空串表示跳过 */
function assembleEntry(
    entry: PresetPromptEntry,
    input: AssemblerInput,
    ctx: {
        sections: ReturnType<typeof splitWorldbookSections>;
        engine: MacroEngine;
    },
): string {
    // 输入正则（placement=1）：条目内容注入前应用。无规则时原样返回（零侵入）。
    const rules = loadRegexRules();
    if (entry.marker) {
        return postProcessTrim(
            applyInputRegex(
                buildMarkerContent(entry.identifier as PresetMarkerIdentifier, input, ctx),
                rules,
            ),
        );
    }
    const expanded = ctx.engine.expand(entry.content);
    return postProcessTrim(applyInputRegex(expanded, rules));
}

/** 世界书 marker → 对应分区（收集逐条明细用） */
const WORLDBOOK_MARKER_TO_SECTION: Partial<Record<string, keyof ReturnType<typeof splitWorldbookSections>>> = {
    [PRESET_MARKERS.WORLDINFO_BEFORE]: 'beforeCharacter',
    [PRESET_MARKERS.WORLDINFO_AFTER]: 'afterCharacter',
    [PRESET_MARKERS.WORLDINFO_EXAMPLES_BEFORE]: 'beforeExamples',
    [PRESET_MARKERS.WORLDINFO_EXAMPLES_AFTER]: 'afterExamples',
    [PRESET_MARKERS.WORLDINFO_AUTHOR_TOP]: 'authorsNoteTop',
    [PRESET_MARKERS.WORLDINFO_AUTHOR_BOTTOM]: 'authorsNoteBottom',
};

/**
 * 收集某个世界书 marker 块本轮实际激活的逐条明细。
 * 仅用于调试展示（DevDebugPanel 定位 token 大头），不影响提示词输出内容。
 */
function collectWorldbookDetails(
    identifier: string,
    sections: ReturnType<typeof splitWorldbookSections>,
): WorldbookEntryDetail[] | undefined {
    const sectionKey = WORLDBOOK_MARKER_TO_SECTION[identifier];
    if (!sectionKey) return undefined;
    const entries = sections[sectionKey];
    if (entries.length === 0) return undefined;
    return entries.map(entry => ({
        title: entry.book.title || '(未命名)',
        chars: entry.content.length,
        kind: entry.book.constant ? '常驻' : '关键词',
        position: WORLDBOOK_POSITION_LABELS[entry.position],
    }));
}

/** 场景标签过滤：appTags 未传 = 不过滤；条目 tags 为空 = 全场景；否则要求有交集 */
function isEntryActiveInScene(entry: PresetPromptEntry, appTags: string[] | undefined): boolean {
    if (!appTags || appTags.length === 0) return true;
    if (!entry.tags || entry.tags.length === 0) return true;
    return entry.tags.some(tag => appTags.includes(tag));
}

/** 关键词触发：injectionMode=keyword 时扫描最近 N 条历史命中 keywords 才注入（常驻 always 恒真） */
function isKeywordTriggered(entry: PresetPromptEntry, history: WorldbookScanMessage[]): boolean {
    if (entry.injectionMode !== 'keyword') return true;
    const keywords = entry.keywords ?? [];
    if (keywords.length === 0) return true;
    const depth = Math.max(1, entry.keywordScanDepth ?? 10);
    const scanText = history
        .slice(-depth)
        .map(messageTextOf)
        .filter(Boolean)
        .join('\n')
        .toLocaleLowerCase();
    return keywords.some(k => k && scanText.includes(k.toLocaleLowerCase()));
}

/** 提取消息文本（兼容 string 与 content parts 数组） */
function messageTextOf(message: WorldbookScanMessage): string {
    if (typeof message.content === 'string') return message.content;
    if (Array.isArray(message.content)) {
        return message.content
            .map(part => (typeof part === 'string' ? part : (part as any)?.text || ''))
            .filter(Boolean)
            .join('\n');
    }
    return '';
}

/**
 * 便捷函数：兼容既有 buildCoreContext 调用点，输出「预设 stable 段」。
 * 用于把 buildCoreContext 的调用迁移到预设管线（行为逐字一致时）。
 */
export function buildStableFromPreset(
    char: CharacterProfile,
    user: UserProfile,
    preset: PresetConfig,
    options?: {
        history?: WorldbookScanMessage[];
        skipUserProfile?: boolean;
        skipWorldview?: boolean;
        skipMemories?: boolean;
        memoryPalaceContext?: string;
        timeOptions?: { lastInteractionTs?: number; skipTimeAwareness?: boolean };
        groupOptions?: AssemblerInput['groupOptions'];
        customMacros?: Record<string, string | (() => string)>;
        appTags?: string[];
        /** 当前生成场景：传了就按条目 scenes 过滤世界书；不传 = 不过滤。 */
        worldbookScene?: WorldbookSceneId;
    },
): string {
    const result = assembleSystemPrompt({
        char,
        user,
        preset,
        history: options?.history,
        skipUserProfile: options?.skipUserProfile,
        skipWorldview: options?.skipWorldview,
        includeDetailedMemories: options?.skipMemories === true ? false : true,
        memoryPalaceContext: options?.memoryPalaceContext,
        timeOptions: options?.timeOptions,
        groupOptions: options?.groupOptions,
        customMacros: options?.customMacros,
        appTags: options?.appTags,
        worldbookScene: options?.worldbookScene,
    });
    return result.stable;
}

/**
 * 单串完整上下文（deferVolatile=false）：
 * volatile 条目（时间/宫殿召回/情绪 buff）按 inlineOrder 插回 stable 原位，
 * 输出与 ContextBuilder.buildCoreContext(deferVolatile=false) 逐字一致。
 * 用于见面 DateApp 等「一次拼全」场景。
 */
export function buildFullContextFromPreset(
    char: CharacterProfile,
    user: UserProfile,
    preset: PresetConfig,
    options?: {
        history?: WorldbookScanMessage[];
        skipUserProfile?: boolean;
        skipWorldview?: boolean;
        skipMemories?: boolean;
        memoryPalaceContext?: string;
        timeOptions?: { lastInteractionTs?: number; skipTimeAwareness?: boolean };
        groupOptions?: AssemblerInput['groupOptions'];
        customMacros?: Record<string, string | (() => string)>;
        appTags?: string[];
        /** 当前生成场景：传了就按条目 scenes 过滤世界书；不传 = 不过滤。 */
        worldbookScene?: WorldbookSceneId;
    },
): string {
    const result = assembleSystemPrompt({
        char,
        user,
        preset,
        history: options?.history,
        skipUserProfile: options?.skipUserProfile,
        skipWorldview: options?.skipWorldview,
        includeDetailedMemories: options?.skipMemories === true ? false : true,
        memoryPalaceContext: options?.memoryPalaceContext,
        timeOptions: options?.timeOptions,
        groupOptions: options?.groupOptions,
        customMacros: options?.customMacros,
        deferVolatile: false,
        appTags: options?.appTags,
        worldbookScene: options?.worldbookScene,
    });
    return result.stable;
}

export type { PresetConfig, PresetPromptEntry, PromptSection, PromptRole };
