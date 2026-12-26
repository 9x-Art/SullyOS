/**
 * 活人系统 · R4 负面情绪账本（修正版）
 *
 * 病根修正：现有负面账本四项里三项「因用户」（断联/承诺/纪念日），导致坏心情偏向「都怪你」。
 * 本模块扩出「他自己的」栏目，让「用户」只是众多来源之一、不是大头。
 *
 * 原则：一个健康的人今天不高兴，大概率因为自己的事，不是因为伴侣。
 *
 * 三层机制：
 * - 第0层 · 账本分类：他自己的(关系网openThread别扭/lifeThread受挫/生理节奏)权重高+素材叠加；
 *   关于用户的(断联/承诺/纪念日)权重低。**不卡硬比例**，用 LifeSim 式权重自然偏斜。
 * - 第1层 · 今日基调活基线：一天一次生成，当天内被哄→回弹、被吵/踩雷→叠加变差。预留 B 接口。
 * - 第2层 · 跨时段恢复：状态改善量 = 流逝时长 × 恢复系数；恢复系数从账本读（忙→低，闲→高）。
 *
 * 铁律：负面**只从账本读、不随机**；生理状态从生活压力推导（滞后影子），不独立随机；
 * 变化不能太快：回归均值 + 惰性。附加系统失败静默降级，永不阻塞主链路。
 */
import { IntimacyGate, LifeThread, RelationshipAccount } from '../types';

/** 负面来源分类。 */
export type NegativeSourceKind =
    | 'self_openThread' // 他自己的·关系网别扭没解开
    | 'self_lifeThread' // 他自己的·生活支线受挫
    | 'self_physio'     // 他自己的·生理/节奏（由生活压力推导）
    | 'user_disconnect' // 关于用户·断联
    | 'user_promise'    // 关于用户·搁置承诺
    | 'user_anniversary'; // 关于用户·错过纪念日

export interface NegativeSource {
    kind: NegativeSourceKind;
    /** 一句话描述，注入给模型用 */
    text: string;
    /** 最终权重（= 基准权重 + 素材叠加） */
    weight: number;
    /** 原始强度因子（0..1，供内部累加/排序用） */
    strength: number;
}

/** 承诺线的最小输入形态（promiseEngine 提供，这里不硬依赖其实现）。 */
export interface PromiseLedgerItem {
    id: string;
    title: string;
    status: string; // 悬着/推进中/黄了/已兑现
    lastNudged?: number;
    weight?: number;
}

/** 第0层权重表：默认基准权重。不卡硬比例，「他自己的」天然高。 */
export const NEGATIVE_WEIGHT_BASE: Record<NegativeSourceKind, number> = {
    self_openThread: 30,
    self_lifeThread: 30,
    self_physio: 25,
    user_disconnect: 15,
    user_promise: 15,
    user_anniversary: 12,
};

/** 素材存在时的叠加权重（素材越「重」，加得越多，自然偏斜到自己的事）。 */
const BOOST: Record<NegativeSourceKind, number> = {
    self_openThread: 20,
    self_lifeThread: 20,
    self_physio: 15,
    user_disconnect: 10,
    user_promise: 10,
    user_anniversary: 8,
};

/** 账本输入：一次负面评估需要的所有既有素材（由调用方组装，避免本模块反向硬依赖 promiseEngine 等）。 */
export interface NegativeLedgerInput {
    charId: string;
    /** L1 关系网账户表 */
    accounts: RelationshipAccount[];
    /** 生活支线 */
    lifeThreads: LifeThread[];
    /** 搁置/黄了的承诺（promiseEngine 的活数据） */
    promises?: PromiseLedgerItem[];
    /** 是否错过了纪念日 */
    missedAnniversary?: boolean;
    /** 连续没被理的天数 */
    disconnectDays?: number;
    /** 上轮缓存的情绪回声（innerState），可作细调输入，非今日基调 */
    innerState?: string;
}

/**
 * 第2层 · 生理状态推导：由生活压力（lifeThread 高潮 / openThread 卡壳）推导，不独立随机。
 * 忙 = 有 lifeThread 处于进行中/收尾，或关系网有 open 的别扭 → 熬夜/没睡好概率↑。
 * 返回 0..1 的压力强度 + 一句生理描述。
 */
export function derivePhysio(lifeThreads: LifeThread[], accounts: RelationshipAccount[]): {
    pressure: number;
    text: string;
} {
    let pressure = 0;
    const busyThreads = lifeThreads.filter((t) => t.stage === '进行中' || t.stage === '收尾');
    if (busyThreads.length) pressure += 0.3 + Math.min(0.3, busyThreads.length * 0.1);
    const openStuck = accounts.some((a) => (a.openThreads ?? []).some((t) => t.open));
    if (openStuck) pressure += 0.2;

    // 惰性：单次推导不会立刻是「黑眼圈」，压力未过半就算「还行」
    if (pressure >= 0.5) {
        return { pressure, text: '这阵子事压着，睡得不太好、有点累' };
    }
    if (pressure >= 0.25) {
        return { pressure, text: '最近有点赶，睡得一般' };
    }
    return { pressure, text: '' }; // 没事，空材料合法
}

/**
 * 收集所有负面来源，按「权重表 + 素材叠加」算出每条来源。只从账本读、不随机。
 * 返回的来源已经按权重排好序；调用方据此挑选注入。
 */
export function collectNegativeSources(input: NegativeLedgerInput): NegativeSource[] {
    const { accounts, lifeThreads, promises = [], missedAnniversary = false, disconnectDays = 0 } = input;
    const sources: NegativeSource[] = [];

    const push = (kind: NegativeSourceKind, text: string, strength: number) => {
        if (strength <= 0) return;
        sources.push({
            kind,
            text,
            strength: Math.min(1, strength),
            weight: NEGATIVE_WEIGHT_BASE[kind] + BOOST[kind] * Math.min(1, strength),
        });
    };

    // 他自己的 · 关系网别扭
    for (const a of accounts) {
        const openStuck = (a.openThreads ?? []).filter((t) => t.open);
        for (const t of openStuck) {
            push('self_openThread', `${a.name}那件事还别扭着（${t.title}）`, 0.6);
        }
    }

    // 他自己的 · 生活支线受挫
    const stuck = lifeThreads.filter((t) => t.stage === '收尾' && t.attitude && /烦|放不下|不想提|没辙/.test(t.attitude));
    for (const t of stuck) {
        push('self_lifeThread', `${t.title}卡着没弄完`, 0.7);
    }
    // 进行中且 attitude 偏负的也算轻度受挫
    for (const t of lifeThreads.filter((x) => x.stage === '进行中' && x.attitude && /烦|累/.test(x.attitude))) {
        push('self_lifeThread', `${t.title}弄得有点烦`, 0.4);
    }

    // 他自己的 · 生理/节奏（由生活压力推导，不随机）
    const physio = derivePhysio(lifeThreads, accounts);
    if (physio.pressure > 0 && physio.text) push('self_physio', physio.text, physio.pressure);

    // 关于用户 · 断联
    if (disconnectDays > 2) {
        push('user_disconnect', `${disconnectDays}天没被搭理，有点闷`, Math.min(1, disconnectDays / 7));
    }

    // 关于用户 · 搁置承诺（来源纪律：只来自角色真实说过的话，promiseEngine 保证）
    for (const p of promises) {
        if (p.status === '悬着' || p.status === '推进中') {
            push('user_promise', `答应过的事还悬着：${p.title}`, 0.6);
        }
    }

    // 关于用户 · 错过纪念日
    if (missedAnniversary) {
        push('user_anniversary', '今天本该记得的日子，他没提', 0.5);
    }

    return sources.sort((a, b) => b.weight - a.weight);
}

/**
 * 从来源里按权重挑出「今天的主导负面」（Top 1），返回注入文本。空则返回空串（合法）。
 * 不卡比例，靠权重自然偏斜到「他自己的」。
 */
export function pickLeadingNegative(sources: NegativeSource[]): string {
    if (!sources.length) return '';
    const top = sources[0];
    return `【今天不太顺】${top.text}`;
}

/**
 * 第2层 · 恢复系数：由「这段在忙还是在休息」推导，忙→低（缓得慢），闲→高（缓得快）。
 * 从账本读，不随机。
 */
export function computeRecoveryCoeff(lifeThreads: LifeThread[], accounts: RelationshipAccount[]): number {
    const busy = lifeThreads.some((t) => t.stage === '进行中' || t.stage === '收尾');
    const openStuck = accounts.some((a) => (a.openThreads ?? []).some((t) => t.open));
    if (busy || openStuck) return 0.4; // 忙/烦着，缓得慢
    return 0.9; // 闲/平静，缓得快
}

/**
 * 第2层 · 跨时段恢复：状态改善量 = 流逝时长 × 恢复系数。
 * 返回 0..1 的「回弹幅度」，调用方据此把旧基调往基线回拉。
 * @param elapsedMs 距上次基调生成过了多久
 * @param coeff 恢复系数
 */
export function recoveryAmount(elapsedMs: number, coeff: number): number {
    const days = Math.max(0, elapsedMs / 86400000);
    // 过 1 天且闲，可回弹约 0.9；忙则约 0.4；时间越长越接近上限
    return Math.min(1, days * coeff);
}

/** 第1层 · 今日基调的活跃基调结构。 */
export interface TodayBaseline {
    mood: string;
    occupation: string;
    towardYou: string;
    /** 内部数值（-100..100），供微调累加 */
    score: number;
    /** 上次被事件微调的时间戳 */
    lastTunedAt?: number;
}

/**
 * 第1层 · 活基线微调：被哄→回弹（score↑），被吵/踩雷→叠加变差（score↓）。
 *
 * ⚠️ 预留 B 接口：主聊流的「哄/吵识别」将来在这里接（当轮情感微调入口锚点）。
 * 本期（A 起步）只提供手动调用的微调入口，不接自动识别。
 *
 * @param baseline 今日基调（活基线）
 * @param delta 正=回弹变好，负=叠加变差（-100..100）
 * @returns 微调后的基线 + 对应语气描述
 */
export function tuneBaseline(
    baseline: TodayBaseline,
    delta: number,
    now = Date.now(),
): TodayBaseline {
    const d = Math.max(-100, Math.min(100, Math.round(delta)));
    const score = Math.max(-100, Math.min(100, baseline.score + d));
    const tuned: TodayBaseline = { ...baseline, score, lastTunedAt: now };
    return { ...tuned, mood: moodFromScore(score, baseline.occupation, tuned.towardYou) };
}

/** 由数值分映射一句心情基调（偏温和、可负可正）。 */
export function moodFromScore(score: number, occupation: string, towardYou: string): string {
    if (score <= -50) return `今天挺down，${occupation || '什么事'}压着提不起劲${towardYou ? `，对${towardYou}` : ''}`;
    if (score < 0) return `今天有点闷${towardYou ? `，对${towardYou}` : ''}`;
    if (score > 50) return '今天状态不错，精神挺好';
    if (score > 0) return '今天平平，还行';
    return '今天一般般';
}

/** 把今日基调拼成注入块（L2 今日状态块的一部分）。空材料返回空串（合法）。 */
export function buildBaselineText(baseline: TodayBaseline): string {
    if (!baseline.mood && !baseline.occupation && !baseline.towardYou) return '';
    const parts = [
        baseline.mood && `心情：${baseline.mood}`,
        baseline.occupation && `在忙：${baseline.occupation}`,
        baseline.towardYou && `对ta：${baseline.towardYou}`,
    ].filter(Boolean);
    return `【今天的我】${parts.join('；')}`;
}

/** 关系程度门槛工具：按用户亲密度判断某条素材够不够格说。 */
export function passesIntimacy(gate: IntimacyGate | undefined, intimacyLevel: number): boolean {
    if (!gate || gate === '可分享') return true;
    if (gate === '私人') return intimacyLevel >= 70;
    return intimacyLevel >= 40; // 得更熟才说
}

// ═══════════════════════════════════════════════════════════════
// 正面账本（A 方案）：好事也要记账，朋友不只是麻烦制造机。
//
// 原账本只有负面栏，导致「朋友一出场，今天准没好事」。补一个对称的
// 正面来源集：支线顺利（self_win）+ 关系网开心线程（friend_good）。
// 同样遵守铁律：只从账本读、不随机；合成时负面与正面按权重对冲。
// ═══════════════════════════════════════════════════════════════

/** 正面来源分类。 */
export type PositiveSourceKind =
    | 'self_win'    // 他自己的·支线推进顺利/有成就感
    | 'friend_good'; // 朋友的·开心向线程（帮上忙/和好/喜事）

/** 正面来源结构（与 NegativeSource 同构，便于统一对冲）。 */
export interface PositiveSource {
    kind: PositiveSourceKind;
    text: string;
    weight: number;
    strength: number;
}

/** 正面基准权重：self_win 略高（自己的成就感最扎实）。 */
export const POSITIVE_WEIGHT_BASE: Record<PositiveSourceKind, number> = {
    self_win: 28,
    friend_good: 24,
};

/** 素材叠加（与负面 BOOST 同量级，保证好事足够对冲坏事）。 */
const POSITIVE_BOOST: Record<PositiveSourceKind, number> = {
    self_win: 18,
    friend_good: 16,
};

/** attitude 里的正向词（支线推进顺利的信号）。 */
const POSITIVE_ATTITUDE_RE = /顺|顺利|开心|满意|期待|兴奋|有劲|踏实|轻松|成就感|高兴|爽/;

/**
 * 收集正面来源。只从账本读、不随机：
 * - lifeThreads 萌芽/进行中且 attitude 偏正 → self_win
 * - 关系网 open 的 tone:'good' 线程 → friend_good
 */
export function collectPositiveSources(input: Pick<NegativeLedgerInput, 'accounts' | 'lifeThreads'>): PositiveSource[] {
    const { accounts, lifeThreads } = input;
    const sources: PositiveSource[] = [];

    const push = (kind: PositiveSourceKind, text: string, strength: number) => {
        if (strength <= 0) return;
        sources.push({
            kind,
            text,
            strength: Math.min(1, strength),
            weight: POSITIVE_WEIGHT_BASE[kind] + POSITIVE_BOOST[kind] * Math.min(1, strength),
        });
    };

    // 他自己的 · 支线推进顺利
    for (const t of lifeThreads) {
        if (t.stage === '结束') continue;
        if (t.attitude && POSITIVE_ATTITUDE_RE.test(t.attitude)) {
            push('self_win', `「${t.title}」弄得挺顺`, 0.55);
        }
    }

    // 朋友的 · 开心向线程（relationshipFeed 开线程时标了 tone:'good' 才算）
    for (const a of accounts) {
        const good = (a.openThreads ?? []).filter((t) => t.open && t.tone === 'good');
        for (const t of good) {
            push('friend_good', `${a.name}那件事是好事（${t.title}）`, 0.6);
        }
    }

    return sources.sort((a, b) => b.weight - a.weight);
}

/**
 * 从正面来源里挑「今天的主导好事」（Top 1），返回注入文本。空则空串（合法）。
 */
export function pickLeadingPositive(sources: PositiveSource[]): string {
    if (!sources.length) return '';
    return `【今天挺顺】${sources[0].text}`;
}

/**
 * 负面/正面对冲：按双方 Top1 权重决定今天的主导基调。
 * 返回 ''（两边都没有）、或 '【今天不太顺】…' / '【今天挺顺】…'。
 */
export function pickLeadingMood(neg: NegativeSource[], pos: PositiveSource[]): string {
    const nTop = neg[0], pTop = pos[0];
    if (!nTop && !pTop) return '';
    if (pTop && (!nTop || pTop.weight > nTop.weight)) return pickLeadingPositive(pos);
    return pickLeadingNegative(neg);
}
