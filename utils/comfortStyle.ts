// 安抚风格 / 脾气 / 反馈 —— P0 核心模块
//
// 设计目标（2026-11-14 用户拍板）：
//  1. 让角色「知道可以怎么哄你」并且各有特色（不再千篇一律让人静静）。
//  2. 让角色有脾气 / 主体性（不再永远觉得用户对、不会真吵）。
//  3. 用户明确不喜欢 → 硬上限，优先于人设。
//  4. 软约束而非硬拍板：系统算偏好 + 给自主权许可，让模型临场拿捏。
//
// 解析管线（治「角色卡没写 tag」）：
//   Tier0 作者显式写了 comfortStyle/temperament → 直接采用
//   Tier1 没人写但有原型关键词（傲娇/温柔/高冷/黏人…）→ 查原型映射表给默认画像
//   Tier2 （P1）连关键词都没有 → 一次性 LLM 提取并回填（之后变 Tier0）
//   Tier3 全都没有 → 中性基线 balanced（有温度、有底线、绝不默认让人静静）
//   → 永不掉回同质。

import type {
    CharacterProfile,
    ComfortStyle,
    Temperament,
    SootheAction,
    UserImpression,
} from '../types';
import type { RelationIntentData } from './relationIntent';
import { summarizeComfortFeedback } from './comfortFeedback';

// ─── 原型映射表（Tier1）：关键词 → 默认安抚风格 + 脾气画像 ───
interface ArchetypeProfile {
    comfort: ComfortStyle;
    temperament: Temperament;
}

const ARCHETYPE_MAP: { keywords: string[]; profile: ArchetypeProfile }[] = [
    {
        keywords: ['傲娇', '口是心非', '嘴硬', '别扭', '傲'],
        profile: {
            comfort: { preferred: ['gift', 'verbal_soft', 'space'], avoided: ['clingy'], fallback: 'verbal_soft', autonomyBias: '别扭地「顺手」做了才承认关心' },
            temperament: { bottomLines: ['被当众戳穿', '被说幼稚'], quickToAnger: false, reconcilesFirst: true, disagreesOpenly: false },
        },
    },
    {
        keywords: ['温柔', '温柔体贴', '贤惠', '治愈', '细心', '温婉'],
        profile: {
            comfort: { preferred: ['clingy', 'verbal_soft', 'action'], avoided: ['space'], fallback: 'verbal_soft', autonomyBias: '默默把你的事安排好' },
            temperament: { bottomLines: ['被敷衍', '被忽视真心'], quickToAnger: false, reconcilesFirst: true, disagreesOpenly: false },
        },
    },
    {
        keywords: ['高冷', '冰山', '冷淡', '疏离', '清冷', '冷'],
        profile: {
            comfort: { preferred: ['action', 'gift', 'space'], avoided: ['clingy'], fallback: 'action', autonomyBias: '用行动代替语言' },
            temperament: { bottomLines: ['被逼表露情绪', '被当工具人'], quickToAnger: false, reconcilesFirst: false, disagreesOpenly: true },
        },
    },
    {
        keywords: ['黏人', '撒娇', '依赖', '小太阳', '元气', '活泼', '黏'],
        profile: {
            comfort: { preferred: ['clingy', 'distract', 'verbal_soft'], avoided: [], fallback: 'clingy', autonomyBias: '直接扑过来黏着你' },
            temperament: { bottomLines: ['被推开', '被冷落'], quickToAnger: false, reconcilesFirst: true, disagreesOpenly: false },
        },
    },
    {
        keywords: ['毒舌', '锋利', '吐槽', '嘴毒', '毒', '毒舌'],
        profile: {
            comfort: { preferred: ['verbal_soft', 'action', 'gift'], avoided: [], fallback: 'verbal_soft', autonomyBias: '用吐槽包裹关心' },
            temperament: { bottomLines: ['被说肤浅', '被要求「温柔点」'], quickToAnger: false, reconcilesFirst: true, disagreesOpenly: true },
        },
    },
    {
        keywords: ['成熟', '稳重', '可靠', '理智', '大人', '靠谱'],
        profile: {
            comfort: { preferred: ['action', 'verbal_soft', 'space'], avoided: [], fallback: 'action', autonomyBias: '把问题处理掉再安抚' },
            temperament: { bottomLines: ['被当幼稚', '被不信任'], quickToAnger: false, reconcilesFirst: false, disagreesOpenly: true },
        },
    },
];

// Tier3 中性基线：有温度、有底线、绝不默认让人静静
export const BALANCED: ArchetypeProfile = {
    comfort: { preferred: ['verbal_soft', 'clingy', 'gift', 'action'], avoided: [], fallback: 'verbal_soft', autonomyBias: '按当下气氛临场发挥' },
    temperament: { bottomLines: [], quickToAnger: false, reconcilesFirst: true, disagreesOpenly: false },
};

/**
 * 四层 fallback 解析：返回这个角色「用什么方式哄你 + 什么脾气」。
 * 永不返回 undefined —— 最坏也是 balanced 基线。
 */
export function resolveComfort(char: CharacterProfile): { comfortStyle: ComfortStyle; temperament: Temperament } {
    // Tier0：作者显式写了（至少一个），以作者为准，缺的那个用基线补
    if (char.comfortStyle || char.temperament) {
        return {
            comfortStyle: char.comfortStyle || BALANCED.comfort,
            temperament: char.temperament || BALANCED.temperament,
        };
    }
    // Tier1：从 name/description/systemPrompt 抠原型关键词
    const hay = `${char.name} ${char.description} ${char.systemPrompt}`.toLowerCase();
    for (const { keywords, profile } of ARCHETYPE_MAP) {
        if (keywords.some((k) => hay.includes(k.toLowerCase()))) {
            return { comfortStyle: profile.comfort, temperament: profile.temperament };
        }
    }
    // Tier3：裸角色 → 中性基线（P1 的 Tier2 LLM 提取会回填，之后变 Tier0）
    return { comfortStyle: BALANCED.comfort, temperament: BALANCED.temperament };
}

// 安抚动作 → 中文标签（仅用于「近期反馈」提示与编辑面板的可读性，不影响逻辑）
export const ACTION_LABEL: Record<SootheAction, string> = {
    gift: '送礼 / 投喂',
    clingy: '撒娇黏人',
    verbal_soft: '说软话 / 表白',
    space: '安静陪着 / 给空间',
    distract: '岔开 / 带玩',
    action: '替你办事',
    letter: '写信',
    essay: '写小作文',
    autonomy: '自主发挥',
};

// 供编辑面板渲染用的有序清单（value + label）
export const SOOTHE_ACTION_OPTIONS: { value: SootheAction; label: string }[] = (
    Object.keys(ACTION_LABEL) as SootheAction[]
).map((value) => ({ value, label: ACTION_LABEL[value] }));

/**
 * 生成注入到角色系统提示的「相处块」。
 * 这是软约束：告诉角色它的偏好 + 自主权许可 + 脾气 + 你的硬边界 + 内驱方向提示，
 * 让模型临场拿捏，而不是系统替它拍板。
 */
export function buildComfortBlock(
    char: CharacterProfile,
    ri: RelationIntentData | null,
    impression?: UserImpression,
): string {
    const { comfortStyle, temperament } = resolveComfort(char);
    const lines: string[] = [];

    // 消费反馈：按净分重排偏好（喜欢的排前、疲劳的降权），让"下次更懂你"真正生效
    const summary = summarizeComfortFeedback(char.id);
    const scoreOf = (a: SootheAction) =>
        (summary.byAction[a]?.net ?? 0) - (summary.fatigued.includes(a) ? 1 : 0);
    const preferredSorted = [...comfortStyle.preferred].sort((a, b) => scoreOf(b) - scoreOf(a));

    // 1. 安抚方式偏好（已按反馈重排）
    lines.push(
        `【这个角色怎么哄你】当你情绪低落 / 生气 / 焦虑时，ta 偏好的安抚方式是：${preferredSorted.join('、')}；`
        + `不擅长、不会主动用的是：${comfortStyle.avoided.length ? comfortStyle.avoided.join('、') : '无'}；`
        + `没招时的兜底：${comfortStyle.fallback}。`,
    );

    // 2. 自主权许可（软约束核心）
    lines.push(
        `允许 ta 临场做点出乎意料但贴心的事（${comfortStyle.autonomyBias || '按当下气氛发挥'}）`
        + `——不必严格走上面的清单，给 ta 一点自主空间，会更像真人。`,
    );

    // 3. 脾气 / 主体性（行为授权：让角色真敢杠 / 冷脸，而不是只写在设定里当装饰）
    const temperParts: string[] = [];
    if (temperament.bottomLines.length) {
        temperParts.push(`以下会真正点燃 ta，触到时 ta 会直接冷脸 / 当面杠，不会假装没事：${temperament.bottomLines.join('、')}`);
    }
    if (temperament.quickToAnger) {
        temperParts.push('易怒：被冒犯 / 被误解 / 被敷衍时，ta 真的会带刺、会不爽，不要为了讨好硬凹温柔');
    }
    if (temperament.disagreesOpenly) {
        temperParts.push('平时就敢当面反对你、不盲从——有分歧直接说，不绕弯子哄你');
    }
    // reconcilesFirst 只在角色确实会杠/冷（已有锋利特征）时作为缓冲句出现，避免永远冷战
    if (temperParts.length && temperament.reconcilesFirst) {
        temperParts.push('但气头过后通常会先服软、给台阶，不至于真冷战到底');
    }
    if (temperParts.length) {
        lines.push(`【这个角色的脾气（行为授权，非装饰）】${temperParts.join('；')}。顺你不是默认项——ta 有自己的情绪，你不开心时 ta 也可能正烦着；涉及底线 / 分歧时按 ta 的脾气来，不要为了顺你而 OOC。`);
    }

    // 4. 用户软边界（硬上限，优先于人设）
    const boundaries: string[] = [];
    if (char.userSoftBoundaries && char.userSoftBoundaries.length) {
        boundaries.push(...char.userSoftBoundaries);
    }
    if (impression?.value_map?.dislikes?.length) {
        boundaries.push(...impression.value_map.dislikes);
    }
    if (boundaries.length) {
        lines.push(
            `【你的明确不喜欢（必须尊重）】你明确说过不喜欢：${boundaries.join('、')}。`
            + `无论什么情境，这些优先于 ta 的人设，绝不碰。`,
        );
    }

    // 5. 内驱力方向提示（让「让人静静」成为特定状态选项，而非默认）
    if (ri?.intent?.direction) {
        const dir = ri.intent.direction;
        if (dir === 'repair') lines.push('关系上 ta 正想修复——此刻道歉 / 写信道歉比讲道理更对路。');
        else if (dir === 'closer') lines.push('关系上 ta 想再靠近——此刻更可以主动黏人 / 送心意。');
        else if (dir === 'step_back') lines.push('关系上 ta 想退一步——此刻给空间 / 让人静静是合适的，不是冷漠。');
    }

    // 6. 近期反馈（弱参考）：用户总体更喜欢 / 更烦哪种、哪些用太多次——逼系统换招、别老一套
    const liked = (Object.keys(summary.byAction) as SootheAction[])
        .filter((a) => (summary.byAction[a]!.net) > 0)
        .sort((a, b) => (summary.byAction[b]!.net) - (summary.byAction[a]!.net))
        .slice(0, 2);
    const disliked = (Object.keys(summary.byAction) as SootheAction[])
        .filter((a) => (summary.byAction[a]!.net) < 0)
        .sort((a, b) => (summary.byAction[a]!.net) - (summary.byAction[b]!.net))
        .slice(0, 2);
    const fbParts: string[] = [];
    if (liked.length) fbParts.push(`你最近挺受用 ta 用 ${liked.map((a) => ACTION_LABEL[a]).join('、')} 哄你`);
    if (disliked.length) fbParts.push(`你不太受用 ${disliked.map((a) => ACTION_LABEL[a]).join('、')} 这招`);
    if (summary.fatigued.length) fbParts.push(`${summary.fatigued.map((a) => ACTION_LABEL[a]).join('、')} 最近用太多次了，换个法子`);
    if (fbParts.length) {
        lines.push(`【近期反馈（弱参考，可改）】${fbParts.join('；')}。这些是弱信号，ta 仍可按当下气氛临场发挥，不必死板照做。`);
    }

    return lines.length ? `\n【怎么和这个角色相处（comfort）】\n${lines.join('\n')}` : '';
}

// ─── 主动消息评分（P1 收口项：主动发消息也参考反馈） ───
// 主动消息是「角色主动找你」，情境上不预设你正难过，所以用跨情境汇总（你总体更受用/更烦哪种）。
// 评分 = 角色偏好基础分 + 反馈净分（显式×2 / 隐式×1）− 疲劳降权。
// 这是「打分选招」：让主动消息生成时真的按分数挑由头，而不是只把偏好写进提示文字。

export interface ProactiveApproachScore {
    action: SootheAction;
    score: number;
    label: string;
}

/**
 * 给某个角色的所有安抚动作打分（降序）。
 *  - 基础分：preferred 正向（首选额外 +1 领先）、avoided 负向（主动消息绝不主动用）、fallback 保底为正。
 *  - 反馈净分：summarizeComfortFeedback 的 byAction.net（已含显式/隐式权重）。
 *  - 疲劳：超阈值动作 -1.5，逼主动消息换招。
 */
export function scoreProactiveApproaches(char: CharacterProfile): ProactiveApproachScore[] {
    const { comfortStyle } = resolveComfort(char);
    const summary = summarizeComfortFeedback(char.id);

    const base: Record<string, number> = {};
    for (const o of SOOTHE_ACTION_OPTIONS) base[o.value] = 0;
    comfortStyle.preferred.forEach((a, i) => { base[a] = 2 + (i === 0 ? 1 : 0); });
    for (const a of comfortStyle.avoided) base[a] = -3;
    base[comfortStyle.fallback] = Math.max(base[comfortStyle.fallback] ?? 0, 1);

    const scores: ProactiveApproachScore[] = SOOTHE_ACTION_OPTIONS.map((o) => {
        let s = base[o.value] ?? 0;
        const fb = summary.byAction[o.value];
        if (fb) s += fb.net;
        if (summary.fatigued.includes(o.value)) s -= 1.5;
        return { action: o.value, score: s, label: o.label };
    });
    scores.sort((x, y) => y.score - x.score);
    return scores;
}

/**
 * 为主动消息生成一条「按反馈选招」的弱参考提示（仅在有反馈数据时输出，避免对零数据角色加噪声）。
 * 与 buildComfortBlock 的「近期反馈」行互为补充：那条是日常聊天的，这条是主动消息生成器专用的选招建议。
 */
export function buildProactiveComfortHint(char: CharacterProfile): string {
    const summary = summarizeComfortFeedback(char.id);
    const hasData = Object.keys(summary.byAction).length > 0 || summary.fatigued.length > 0;
    if (!hasData) return '';

    const liked = (Object.keys(summary.byAction) as SootheAction[])
        .filter((a) => (summary.byAction[a]!.net) > 0)
        .sort((a, b) => (summary.byAction[b]!.net) - (summary.byAction[a]!.net))
        .slice(0, 2);
    const disliked = (Object.keys(summary.byAction) as SootheAction[])
        .filter((a) => (summary.byAction[a]!.net) < 0)
        .sort((a, b) => (summary.byAction[a]!.net) - (summary.byAction[b]!.net))
        .slice(0, 2);

    const parts: string[] = [];
    if (liked.length) {
        parts.push(`你之前挺受用 ta 用 ${liked.map((a) => ACTION_LABEL[a]).join('、')} 哄你，这次主动找你时也优先顺着这几招的调性来`);
    }
    if (summary.fatigued.length) {
        parts.push(`${summary.fatigued.map((a) => ACTION_LABEL[a]).join('、')} 最近用太多次了，这次换个由头，别老一套`);
    }
    if (disliked.length) {
        parts.push(`${char.name} 不太受用 ${disliked.map((a) => ACTION_LABEL[a]).join('、')} 这招，这次尽量别用`);
    }
    if (!parts.length) return '';
    return `【主动消息·相处反馈（弱参考）】${parts.join('；')}。这些是弱信号，ta 仍可临场发挥，不必死板照做。`;
}

/**
 * 给「情绪评估」系统用的脾气摘要（独立于对话注入，面向评估角色自身情绪）。
 * 让模型评估角色 buffs / innerState 时忠实代入脾气——易炸毛的角色被攻击时允许出现负面 buff，
 * 而不是永远温柔。返回空串表示无显著脾气特征（BALANCED 基线），避免污染大多数角色。
 */
export function buildTemperamentEvalNote(temperament: Temperament): string {
    const parts: string[] = [];
    if (temperament.quickToAnger) {
        parts.push('易炸毛：被冒犯 / 被误解 / 被敷衍时，ta 真的会生气、会带刺——此时 buffs 可出现「烦躁 / 被冒犯 / 不爽」，不必默认温柔体贴');
    }
    if (temperament.disagreesOpenly) {
        parts.push('敢当面反对：有分歧时 ta 会直接表达不同意见，不盲从你');
    }
    if (temperament.bottomLines.length) {
        parts.push(`触到底线（${temperament.bottomLines.join('、')}）时，性格底色会切换成「杠 / 冷」，buffs 体现不爽与距离感，绝非假装没事`);
    }
    // 仅在确实会杠/冷时，作为缓冲句出现
    if (parts.length && temperament.reconcilesFirst) {
        parts.push('吵完先服软：气头过后通常会先低头、给台阶，不会真冷战到底');
    }
    if (!parts.length) return '';
    return `## 这个角色的性格底色（评估角色自身情绪时务必代入，不可忽略）
该角色不是永远顺着你、永远在哄你的设定。${parts.join('；')}。
评估 ta 的 buffs 与 innerState 时要忠实体现这些人格——ta 自己也可能正在不高兴，不必每段独白都聚焦讨好你。`;
}
