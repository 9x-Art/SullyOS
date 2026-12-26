/**
 * 关系意向（relation.intent）· 移植自 sleepy 的关系推进判断层
 *
 * 背景（2026-11-04 用户拍板）：sleepy 的「关系认知 + 推进判断」让角色对关系有
 * 自己的主观判断和计划——「我觉得我们近了一点」「我在等一个信号」「最近别推太猛」。
 * SullyOS 已有关系数据（RelationshipAccount 等）全是描述性的（关系是什么），
 * 本模块补上意向性层（ta 想把关系带去哪）。
 *
 * 设计纪律（照抄 sleepy，见 sleepy/page-summary.js:1106-1107 / page-proactive.js:108-127）：
 *  - pace 1~5 严格整数（1=暂停 2=保持陪伴 3=轻微试探 4=明确表达 5=推动阶段变化），
 *    非法值一律 null，不夹值；
 *  - validUntil 过期 → 整块失效，读出来就是 null（不误杀解析不了的日期）；
 *  - 剧透保护：nextAction / requiredSignal 只进主动消息 prompt，不进日常聊天、不做 UI；
 *  - 存储：独立 localStorage（按 charId），不进记忆宫殿/门牌——intent 是会过期的
 *    短期状态，混进长期记忆会被永久召回。
 */

export type RelationDirection = 'maintain' | 'closer' | 'repair' | 'step_back' | 'hold';

export interface RelationIntentData {
    /** 角色当前对关系的主观理解（可进日常聊天） */
    currentReading: string;
    intent: {
        direction?: RelationDirection | '';
        /** 1~5；null = 模型没给出合法值 */
        pace: number | null;
        /** 下一步想做什么（剧透保护，只进主动消息） */
        nextAction: string;
        /** 在等什么信号（剧透保护，只进主动消息） */
        requiredSignal: string;
        /** 不要做什么（可进日常聊天） */
        avoid: string;
        /** 计划有效期（ISO 日期/时间；过期整块失效） */
        validUntil: string;
    };
    updatedAt: number;
}

const KEY_PREFIX = 'sullyos_relationIntent_';

export const DIRECTION_LABEL: Record<RelationDirection, string> = {
    maintain: '想维持现状',
    closer: '想再靠近一点',
    repair: '想修复关系',
    step_back: '想退一步',
    hold: '在观望',
};

/** pace 只收 1~5 整数：小数/越界/非数一律 null，不夹值（sleepy paceOf 同款）。 */
export function paceOf(v: unknown): number | null {
    const n = typeof v === 'number' && isFinite(v) && v === Math.floor(v)
        ? v
        : (typeof v === 'string' && /^[0-9]+$/.test(v.trim()) ? parseInt(v, 10) : NaN);
    return n >= 1 && n <= 5 ? n : null;
}

/** validUntil 判定：可解析且已过 → 过期；缺失/解析不了 → 视为长期有效（不误杀）。 */
export function intentExpired(ri: RelationIntentData | null, nowMs: number = Date.now()): boolean {
    const vu = ri?.intent?.validUntil;
    if (!vu || typeof vu !== 'string' || !vu.trim()) return false;
    const t = Date.parse(vu.trim());
    return !isNaN(t) && t < nowMs;
}

export function saveRelationIntent(charId: string, data: RelationIntentData): void {
    try {
        localStorage.setItem(KEY_PREFIX + charId, JSON.stringify(data));
    } catch { /* 存储不可用静默 */ }
}

/** 读意向；过期返回 null。 */
export function getRelationIntent(charId: string, nowMs: number = Date.now()): RelationIntentData | null {
    try {
        const raw = localStorage.getItem(KEY_PREFIX + charId);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as RelationIntentData;
        if (!parsed?.intent) return null;
        if (intentExpired(parsed, nowMs)) return null;
        return parsed;
    } catch {
        return null;
    }
}

/**
 * 日常聊天安全块：心态 + 方向 + 节奏 + 避免。
 * 不含 nextAction / requiredSignal（剧透保护）。
 * 空内容返回空串，调用方直接拼接即可。
 */
export function buildRelationSafeBlock(ri: RelationIntentData | null): string {
    if (!ri) return '';
    const lines: string[] = [];
    if (ri.currentReading?.trim()) lines.push(`你心里对你们关系的看法：${ri.currentReading.trim()}`);
    const it = ri.intent;
    const dir = it.direction && DIRECTION_LABEL[it.direction as RelationDirection];
    if (dir) lines.push(dir);
    if (it.pace !== null && it.pace !== undefined) {
        const paceText = it.pace <= 1 ? '暂时不想推进' : it.pace === 2 ? '保持陪伴就好' : it.pace === 3 ? '可以轻微试探' : it.pace === 4 ? '可以明确表达心意' : '想推动关系进入新阶段';
        lines.push(`节奏感：${paceText}`);
    }
    if (it.avoid?.trim()) lines.push(`最近不要：${it.avoid.trim()}`);
    return lines.length ? `\n【你的心事（relation）】\n${lines.join('\n')}` : '';
}

/**
 * 主动消息专属块：只产剧透字段（nextAction / requiredSignal）。
 * 安全块（心态/方向/节奏/避免）已经随 todayStateText 进了所有链路，
 * 主动消息调用方在 todayStateText 之外再拼这一块，避免安全块重复注入。
 * 没有剧透字段时返回空串。
 */
export function buildRelationProactiveBlock(ri: RelationIntentData | null): string {
    const lines: string[] = [];
    if (ri?.intent.nextAction?.trim()) lines.push(`你心里盘算着的下一步：${ri.intent.nextAction.trim()}（只是心里的想法，别说破）`);
    if (ri?.intent.requiredSignal?.trim()) lines.push(`你在等的信号：${ri.intent.requiredSignal.trim()}（信号没到就先按兵不动）`);
    return lines.length ? `\n【你心里的打算（只属于你自己）】\n${lines.join('\n')}` : '';
}
