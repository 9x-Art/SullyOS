/**
 * 酒馆试点引擎（2026-12-20, P0）
 *
 * 设计约束：
 *  - SillyTavern 式**长文小说体**，不是小手机气泡。system prompt 明确要求旁白+心理+对白混排。
 *  - 走主 API（与 contactChat.ts 同款最简非流式请求），不碰 promptAssembler 主预设管线。
 *  - P1 会在这里加「正则标记渲染约定」和酒馆预设 JSON 展开；P0 只做默认小说体 prompt。
 */

import type { APIConfig, CharacterProfile, TavernMessage, UserProfile, TavernNarrationMode, TavernLengthMode, TavernStyleMode } from '../types';
import { safeResponseJson, extractContent } from './safeApi';
import {
    resolveWorldbookEntries, splitWorldbookSections, formatWorldbookSection,
    injectWorldbookDepthEntries, type ResolvedWorldbookEntry,
} from './worldbook';
import { buildTavernMarkerInstructions } from './tavernRules';
import { FANWAI_BAN_BLOCK } from './fanwai/banWords';

/** 酒馆会话默认历史带多少层楼（长文体比气泡吃 token，默认 30）。 */
export const TAVERN_DEFAULT_HISTORY_LIMIT = 30;

/**
 * 酒馆默认 system prompt：小说体长文 + 角色人设 + 用户档案。
 * 纯函数，后续接酒馆预设时这段作为「无预设时的兜底」。
 */
export interface TavernPromptExtras {
    /** 世界书 position 0/1/2/3/5/6 拼成的文本 */
    worldbookText?: string;
    /** 记忆宫殿召回文本（buildMemoryContext 的 context） */
    memoryText?: string;
    /** 是否追加状态标记约定（默认 true） */
    includeMarkers?: boolean;
    /** P2-A：导入的酒馆预设展开文本（RELATIVE 条目，按 order 拼好）。启用预设时优先于内置写作约定。 */
    presetText?: string;
    /** P2-A：是否让预设接管内置写作方式段落（预设自带完整写作指令时开，避免双重约定打架） */
    presetOverridesStyle?: boolean;
    /** 叙事干预档位：AI 是否帮 user 走剧情/抢话（独立于预设，会话级） */
    narrationMode?: TavernNarrationMode;
    /** 单楼层篇幅档位（独立于预设，会话级） */
    lengthMode?: TavernLengthMode;
    /** 文风档位（独立于预设，会话级） */
    styleMode?: TavernStyleMode;
}

/**
 * 叙事干预档位措辞。独立于 presetOverridesStyle：即使预设接管了内置写作约定，
 * 会话级的抢话设置仍然生效——它表达的是用户当下的意图，优先级高于静态写作约定。
 * strict 档不注入（内置写作方式段已含「不代写 user」硬规则）；
 * moderate / active 必须显式覆盖那句硬规则，否则会和内置约定打架。
 */
function narrationInstruction(mode: TavernNarrationMode | undefined, userName: string): string {
    switch (mode) {
        case 'moderate':
            return `- 叙事尺度【适度推进】：「${userName}」的行动、台词和心理仍由用户自己写，你不得代笔；但你可以主动描写环境变化、气氛流动、配角举动和悬念伏笔来推进剧情，给对方留出接话空间。`;
        case 'active':
            return `- 叙事尺度【主动代写】：你可以主动推进剧情，并在合适时替「${userName}」写出行动、台词或心理反应（用「${userName}」指代，不要抢写用户已经写定的内容）；不必等用户下指令，大胆让故事向前走。`;
        default:
            return ''; // strict / 未设置：沿用内置「不代写 user」硬规则
    }
}

/** 楼层篇幅措辞。默认(undefined/medium)沿用内置「200~600字」，其余档覆盖。 */
const LENGTH_INSTRUCTIONS: Record<Exclude<TavernLengthMode, 'medium'>, string> = {
    short: `- 篇幅：每层楼偏短（约 100~200 字），节奏利落，留白多。`,
    long: `- 篇幅：每层楼偏长（约 600~1000 字），描写充分、对白与心理铺陈更细。`,
    epic: `- 篇幅：每层楼超长（约 1000~1600 字），大段细腻叙事，场景与情绪层层展开；不要因怕长而草草收尾。`,
};

/** 文风措辞。default 不注入（沿用预设或角色设定），其余档显式覆盖。 */
const STYLE_INSTRUCTIONS: Record<Exclude<TavernStyleMode, 'default'>, string> = {
    ornate: `- 文风：华丽细腻，多用比喻与意象，注重感官描写与氛围渲染。`,
    concise: `- 文风：简洁克制，句子短促有力，少修饰堆砌，重在对白与动作推进。`,
    witty: `- 文风：轻松幽默，带俏皮吐槽与机智对白，氛围明快。`,
};

export function buildTavernSystemPrompt(char: CharacterProfile, user: UserProfile, extras: TavernPromptExtras = {}): string {
    const charName = (char?.name || '对方').trim();
    const userName = (user?.name || '你').trim();
    const desc = (char?.description || '').trim();
    const persona = (char?.systemPrompt || '').trim();
    const presetText = (extras.presetText || '').trim();
    // {{char}}/{{user}} 宏在酒馆预设里保留原样（SullyOS 组装器不认识会原样输出），这里就地展开成真实名字
    const expandMacros = (t: string) => t.replace(/\{\{char\}\}/g, charName).replace(/\{\{user\}\}/g, userName);

    const narration = extras.narrationMode;
    const length = extras.lengthMode;
    const style = extras.styleMode;
    // 叙事尺度由会话设置决定：strict/未设置保留内置「不代写」硬规则；moderate/active 用会话措辞替换它
    const narrationLine = (narration === 'moderate' || narration === 'active')
        ? narrationInstruction(narration, userName)
        : `- 不要代替「${userName}」说话、描写 ta 的心理或行动；只写你观察到的反应。`;
    // 篇幅由会话设置决定：medium/未设置沿用内置「200~600字」，其余档替换
    const lengthLine = (length && length !== 'medium' && LENGTH_INSTRUCTIONS[length])
        ? LENGTH_INSTRUCTIONS[length]
        : `- 长度自然充实（通常 200~600 字），紧扣上一楼继续推进剧情，不要总结式收尾。`;

    // 会话级覆盖指令：独立于内置约定/预设，即使 presetOverridesStyle=true 也生效。
    // 内置约定里已被上面 narrationLine/lengthLine 替换的不再重复；这里只补文风（内置段没有）。
    const sessionStyle = (style && style !== 'default' && STYLE_INSTRUCTIONS[style]) ? STYLE_INSTRUCTIONS[style] : '';
    // 预设接管写作约定时，叙事/篇幅也要显式补进来（否则内置段被跳过，会话设置失效）
    const presetTookOver = Boolean(extras.presetOverridesStyle);
    const sessionOverrides = [
        ...(presetTookOver && narrationLine.startsWith('- 叙事尺度') ? [narrationLine] : []),
        ...(presetTookOver && length !== 'medium' && LENGTH_INSTRUCTIONS[length as Exclude<TavernLengthMode, 'medium'>] ? [LENGTH_INSTRUCTIONS[length as Exclude<TavernLengthMode, 'medium'>]] : []),
        ...(sessionStyle ? [sessionStyle] : []),
    ];
    const sessionBlock = sessionOverrides.length
        ? ['### 本次会话的写作设置（优先于上方通用约定）', ...sessionOverrides, '']
        : [];

    return [
        `你正在与「${userName}」进行一场沉浸式的角色扮演。你扮演「${charName}」。`,
        ``,
        `### 你的人设`,
        desc || '（角色未填写描述，请按名字与下文线索自由补全，保持前后一致）',
        persona ? `\n补充设定：${persona}` : '',
        ``,
        extras.worldbookText?.trim() ? `\n${extras.worldbookText.trim()}\n` : '',
        extras.memoryText?.trim() ? `\n### 你记得的事（记忆宫殿）\n${extras.memoryText.trim()}\n` : '',
        ``,
        presetText ? `\n### 酒馆预设（导入的 System Prompt，最高优先级）\n${expandMacros(presetText)}\n` : '',
        ``,
        // 预设自带完整写作指令时整段跳过内置约定，避免两套规则打架；否则保留内置小说体约定
        ...(presetTookOver ? [] : [
            `### 写作方式（严格遵守）`,
            `- 输出**小说体长文**：用第三人称或第一人称叙述，旁白、环境、心理描写、对白自然混排。`,
            `- 每次回复是一整段连贯的故事楼层，不是微信气泡短句；不要分条列点、不要写「1.」编号。`,
            `- 对白用「${charName}：「台词」」或自然引号体；不要给自己的每行话加名字前缀式气泡。`,
            narrationLine,
            lengthLine,
            `- 全程只扮演「${charName}」一个角色，不得跳出角色解释规则或自称 AI。`,
            ``,
        ]),
        ...sessionBlock,
        extras.includeMarkers === false ? '' : buildTavernMarkerInstructions(),
        // 语言红线（硬性）：复用番外唯一真源，无论是否启用预设/覆盖写作约定都生效，避免两份清单漂移
        `### 语言红线（硬性要求，每一层楼都适用）\n${FANWAI_BAN_BLOCK.trim()}`,
    ].filter(Boolean).join('\n');
}

/**
 * 世界书接线：复用主聊同源的世界书解析器，扫描源换成酒馆楼层。
 * position 0/1/2/3/5/6 → system prompt 文本；position 4 → 按 depth 插进楼层之间。
 */
export function collectTavernWorldbook(char: CharacterProfile, user: UserProfile, history: TavernMessage[]): {
    systemText: string;
    depthEntries: ResolvedWorldbookEntry[];
} {
    const entries = resolveWorldbookEntries(char.mountedWorldbooks || [], history, char.name, user.name);
    const sections = splitWorldbookSections(entries);
    const systemText = [
        formatWorldbookSection(sections.beforeCharacter, '世界书 · 基础设定'),
        formatWorldbookSection(sections.afterCharacter, '世界书 · 补充设定'),
        formatWorldbookSection(sections.authorsNoteTop, '作者注释 · 顶部'),
        formatWorldbookSection(sections.authorsNoteBottom, '作者注释 · 底部'),
        formatWorldbookSection(sections.beforeExamples, '世界书 · 示例前'),
        formatWorldbookSection(sections.afterExamples, '世界书 · 示例后'),
    ].filter(Boolean).join('\n');
    return { systemText, depthEntries: sections.atDepth };
}

/** 把酒馆楼层压成 API messages（纯函数，便于单测）。 */
export function buildTavernApiMessages(
    systemPrompt: string,
    history: TavernMessage[],
    userText: string,
    historyLimit = TAVERN_DEFAULT_HISTORY_LIMIT,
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

/** 调主 API 拿一整段小说体回复（非流式，max_tokens 优先取 api.maxTokens）。 */
export async function callTavernChat(input: {
    api: APIConfig;
    systemPrompt: string;
    history: TavernMessage[];
    userText: string;
    historyLimit?: number;
    /** 世界书 position 4 的深度注入条目 */
    depthEntries?: ResolvedWorldbookEntry[];
    /** P2-A：导入预设的 In-Chat 深度条目（{content, depth, order}），与世界书 depth 合并注入 */
    presetDepthEntries?: Array<{ content: string; depth: number; order: number }>;
}): Promise<string> {
    const { api, systemPrompt, history, userText, historyLimit, depthEntries, presetDepthEntries } = input;
    if (!api.apiKey || !api.baseUrl) throw new Error('请先在「设置 → API」里配置 API Key 与接口地址');
    const baseMessages = buildTavernApiMessages(systemPrompt, history, userText, historyLimit);
    // 预设 depth 转成世界书同款结构，两路一起按 depth 注入（避免各注各的把顺序搞乱）
    const presetAsWorldbook: ResolvedWorldbookEntry[] = (presetDepthEntries || []).map((e, i) => ({
        content: e.content,
        position: 4 as any,
        order: e.order,
        book: { uid: -(i + 1), key: [], content: e.content, depth: e.depth, role: 0 } as any,
    }));
    const allDepth = [...(depthEntries || []), ...presetAsWorldbook];
    const messages = allDepth.length
        ? injectWorldbookDepthEntries(baseMessages, allDepth)
        : baseMessages;
    const response = await fetch(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
        body: JSON.stringify({
            model: api.model,
            messages,
            temperature: api.temperature ?? 0.9,
            max_tokens: api.maxTokens ?? 8000,
            stream: false,
        }),
    });
    if (!response.ok) throw new Error(`API Error ${response.status}`);
    const data = await safeResponseJson(response);
    const content = extractContent(data);
    if (!content) throw new Error('模型返回了空回复，请重试或检查渠道/模型设置');
    return content;
}
