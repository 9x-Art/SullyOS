/**
 * 活人系统 · 主动消息四型句式轮换共享模块（1.0 / 2.0 共用防漂移）
 *
 * 病根：主动消息就算每件事都新，只要开场永远是「汇报一件我的事＋想你」这一个模具，一周照样穿帮。
 * 对策：把 hint 从单一写死模板改成按「形态池」滚动组装，四型滚动、记录近 N 次用过的类型。
 *
 * 四型：
 * 1. 叙事型（带着事来）
 * 2. 提问型（想到你就想问你点什么）
 * 3. 纯情绪型（没事，就是状态涌上来）
 * 4. 无事型（一句闲话开场，不带任何信息量也是合法形态）
 *
 * 冷却矩阵：人(lastMentioned) + 事(lastNudged) + 同日同通道不重样。
 * 近期用过的形态记录在 localStorage，1.0 / 2.0 两处读取同一份 → 从根上杜绝人格分裂。
 *
 * 纯 TS 纯函数 + localStorage，失败静默降级，永不阻塞主链路。
 */

import type { CharacterProfile } from '../types';

export type ProactiveHintType = 'narrative' | 'question' | 'emotion' | 'idle';

export const HINT_TYPES: ProactiveHintType[] = ['narrative', 'question', 'emotion', 'idle'];

const STORAGE_KEY = 'sullyos_proactive_hint_history_v1';
const HISTORY_SIZE = 4; // 近 4 次用过的类型都记录，确保四型尽量不连着重

function readHistory(): ProactiveHintType[] {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter((t) => HINT_TYPES.includes(t)) : [];
    } catch {
        return [];
    }
}

function writeHistory(history: ProactiveHintType[]): void {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(history.slice(-HISTORY_SIZE)));
    } catch {
        // 静默降级
    }
}

/**
 * 选出下一个主动消息的「句式形态」：避开最近 HISTORY_SIZE 次用过的类型。
 * 所有类型都刚用过（历史满且覆盖全）时，退回最近最少用的那型，保证绝不卡死。
 * @param forced 可选，调用方指定（如某条 nudge 天然适合叙事型）
 */
export function pickHintType(forced?: ProactiveHintType): ProactiveHintType {
    if (forced && HINT_TYPES.includes(forced)) {
        recordHintUse(forced);
        return forced;
    }
    const history = readHistory();
    const recent = new Set(history);
    const unused = HINT_TYPES.filter((t) => !recent.has(t));
    const pick = unused.length > 0
        ? unused[Math.floor(Math.random() * unused.length)]
        : history[0] || 'idle'; // 全用过 → 用最早那型
    recordHintUse(pick);
    return pick;
}

/** 记录一次使用，供冷却。 */
export function recordHintUse(type: ProactiveHintType): void {
    const history = readHistory();
    writeHistory([...history, type]);
}

// ── 主动消息内容去重记忆 ─────────────────────────────────────────
// 病根：句式四型轮换只管「开场形态」，不管「内容」——materialText 一天里基本
// 不变（朋友影响/生活支线刷新慢），一天两三次的主动消息会反复带同一件事来找人。
// 对策：每次主动消息落库后记下正文预览（按角色保留最近 N 条），下次组 hint 时
// 注入「这些你刚说过，不许再重复」——让模型自己换事/换角度。

const SELF_TEXTS_KEY = 'sullyos_proactive_self_texts_v1';
const SELF_TEXT_KEEP = 3;   // 每角色保留最近 3 条
const SELF_TEXT_SLICE = 120; // 每条截断长度（预览够模型识别即可）

interface SelfTextsMap { [charId: string]: string[] }

function readSelfTexts(): SelfTextsMap {
    try {
        const raw = localStorage.getItem(SELF_TEXTS_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

function writeSelfTexts(map: SelfTextsMap): void {
    try { localStorage.setItem(SELF_TEXTS_KEY, JSON.stringify(map)); } catch { /* 静默 */ }
}

/** 记录一条该角色刚发出的主动消息正文预览（落库后调用）。 */
export function recordProactiveSelfText(charId: string, text: string): void {
    if (!charId || !text) return;
    const map = readSelfTexts();
    const list = map[charId] || [];
    list.push(String(text).replace(/\s+/g, ' ').trim().slice(0, SELF_TEXT_SLICE));
    map[charId] = list.slice(-SELF_TEXT_KEEP);
    writeSelfTexts(map);
}

/** 读该角色最近发过的主动消息预览（组 hint 时注入去重指令）。 */
export function getRecentProactiveSelfTexts(charId: string): string[] {
    if (!charId) return [];
    return readSelfTexts()[charId] || [];
}

/**
 * 根据选定的形态 + 素材，拼出一条「主动消息指令」（给模型的 system hint）。
 * 不带任何素材也是合法形态（无事型）。
 *
 * @param type 形态
 * @param opts 可选素材
 * @returns hint 指令文本
 */
export function buildHintInstruction(
    type: ProactiveHintType,
    opts?: {
        userName?: string;
        /** 断联文案（如「你 3 天没找我了」），可空 */
        gapText?: string;
        /** 主动惦记 nudge（承诺/纪念日），可空 */
        nudgeText?: string;
        /** 生活支线/关系网素材（叙事型用），可空 */
        materialText?: string;
        /** 该角色最近几条主动消息的正文预览（内容去重用），可空 */
        recentSelfTexts?: string[];
        /** 角色卡（可选）：传入则用相处反馈给主动消息打分选招，零数据角色自动跳过 */
        char?: CharacterProfile;
    },
): string {
    const name = opts?.userName || '对方';
    const parts: string[] = [];
    const gap = opts?.gapText ? `${opts.gapText}` : '';
    const nudgeText = opts?.nudgeText || '';

    switch (type) {
        case 'narrative':
            parts.push(`像真人一样，随口带着一件你世界里的事来找${name}——${opts?.materialText || '一件刚发生的小事、在忙的一件事、或跟某个人之间的一个小进展'}，自然带出，不要像汇报近况。`);
            break;
        case 'question':
            parts.push(`你突然想到${name}，想主动问${name}点什么（一件你真在意的、或纯粹好奇的小事），像随手发消息那样问一句。`);
            break;
        case 'emotion':
            parts.push(`没什么特别的事，就是此刻有股心情涌上来（想你、有点闷、今天过得还行），就带着这股情绪跟${name}说一两句。`);
            break;
        case 'idle':
            parts.push(`就是一句没话找话的闲话开场，不带任何信息量也完全没问题——像真人随手发了条消息，不必非得"有事"才能说。`);
            break;
    }

    if (nudgeText) parts.push(`最近你一直记着件事，${nudgeText}，别装作忘了。`);
    if (gap) parts.push(gap);

    // 内容去重：刚发过的主动消息原文喂回去，明令禁止复读。
    // 光靠句式轮换挡不住「同一件事换个句式再说一遍」。
    const recentSelf = (opts?.recentSelfTexts || []).filter(Boolean);
    if (recentSelf.length) {
        parts.push(`你最近主动发过的消息是这些：「${recentSelf.join('」「')}」。这次绝对不能重复其中的事件、话题或相似的开场——${opts?.materialText ? '如果素材里那件事你已经说过，就换素材里另一件事' : ''}，或者换个全新的角度。`);
    }

    parts.push(`一两句话就好，不要刻意，不要像在"汇报近况"；"汇报近况＋想你"这个模板不许连着用。`);

    return `[系统提示（非${name}发言）: ${parts.join(' ')}]`;
}
