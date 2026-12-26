/**
 * 活人系统 · 生活支线 lifeThreads
 *
 * 他自己身上的事（L1 关系网的兄弟维度：有人 + 有事）。
 * 时序字段管「自己往前走」（stage/nextBeatInTurns/impact/resolution）；
 * 选择性字段（attitude/mentionProb/intimacyGate/triggerHint）管「够不够格、什么时候冒出来」。
 *
 * 推进节奏仿 ChainRule.delayTurns：不每轮动，隔 N 轮/N 天才推一格。
 * 并发上限 2~3 条活的，其余归档，防流水账。
 *
 * 全部静默降级，绝不阻塞主链路。
 */
import { CharacterProfile, IntimacyGate, LifeThread, LifeThreadStage } from '../types';
import { DB } from './db';

/** 生活支线并发上限：同时只有这么几条「进行中/收尾」活着。 */
export const LIFE_THREAD_ACTIVE_LIMIT = 3;

const STAGE_ORDER: LifeThreadStage[] = ['萌芽', '进行中', '收尾', '结束'];

function genId(): string {
    return `lth-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function normTitle(title: string): string {
    return (title || '').trim();
}

/** 读一个角色的生活支线；角色不存在或没建过返回空数组。 */
export async function getLifeThreads(charId: string): Promise<LifeThread[]> {
    try {
        const chars = await DB.getAllCharacters();
        const char = chars.find((c) => c.id === charId);
        return char?.lifeThreads ?? [];
    } catch {
        return [];
    }
}

async function saveLifeThreads(charId: string, threads: LifeThread[]): Promise<LifeThread[] | null> {
    try {
        const chars = await DB.getAllCharacters();
        const idx = chars.findIndex((c) => c.id === charId);
        if (idx === -1) return null;
        const updated: CharacterProfile = { ...chars[idx], lifeThreads: threads };
        await DB.saveCharacter(updated);
        return threads;
    } catch {
        return null;
    }
}

/** 新增一条生活支线（初始「萌芽」）。超过并发上限（进行中+收尾）拒绝。 */
export async function addLifeThread(
    charId: string,
    input: {
        title: string;
        impact?: string;
        resolution?: string;
        attitude?: string;
        mentionProb?: number;
        intimacyGate?: IntimacyGate;
        triggerHint?: string;
    },
): Promise<{ ok: true; thread: LifeThread } | { ok: false; reason: 'empty' | 'limit' }> {
    const title = normTitle(input.title);
    if (!title) return { ok: false, reason: 'empty' };
    const threads = await getLifeThreads(charId);
    const active = threads.filter((t) => t.stage === '进行中' || t.stage === '收尾');
    if (active.length >= LIFE_THREAD_ACTIVE_LIMIT) return { ok: false, reason: 'limit' };
    if (threads.some((t) => normTitle(t.title) === title)) return { ok: false, reason: 'limit' };

    const thread: LifeThread = {
        id: genId(),
        charId,
        title,
        stage: '萌芽',
        startedAt: Date.now(),
        lastAdvancedAt: Date.now(),
        nextBeatInTurns: input.intimacyGate === '私人' ? 4 : 3, // 私密的走慢一点，别太频繁冒
        impact: input.impact,
        resolution: input.resolution,
        attitude: input.attitude,
        mentionProb: clampProb(input.mentionProb ?? 0.4),
        intimacyGate: input.intimacyGate ?? '可分享',
        triggerHint: input.triggerHint,
    };
    const saved = await saveLifeThreads(charId, [...threads, thread]);
    if (!saved) return { ok: false, reason: 'empty' };
    return { ok: true, thread };
}

function clampProb(n: number): number {
    if (!Number.isFinite(n)) return 0.4;
    return Math.max(0, Math.min(1, n));
}

/** 删除一条生活支线（允许彻底清除）。 */
export async function removeLifeThread(charId: string, threadId: string): Promise<boolean> {
    const threads = await getLifeThreads(charId);
    const next = threads.filter((t) => t.id !== threadId);
    if (next.length === threads.length) return false;
    const saved = await saveLifeThreads(charId, next);
    return saved !== null;
}

/**
 * 推进生活支线：隔 N 轮/N 天才推一格。
 *
 * 调用方在「每完成一轮对话 / 每次隔段时间回来」时调一次 advanceLifeThreads(charId, turnsPassed)。
 * 只有累计过了 nextBeatInTurns 才真正推进（萌芽→进行中→收尾→结束），其余静默等待。
 * 结束的保留在表里归档（烂尾也有说法），不再算并发。
 */
export async function advanceLifeThreads(charId: string, turnsPassed = 1): Promise<LifeThread[]> {
    let threads: LifeThread[] = [];
    try {
        threads = await getLifeThreads(charId);
        if (!threads.length) return threads;
        const now = Date.now();
        const next = threads.map((t) => {
            if (t.stage === '结束') return t; // 归档不再动
            const beatsElapsed = Math.floor((now - t.lastAdvancedAt) / 86400000); // 按天算，更稳
            if (beatsElapsed < t.nextBeatInTurns) return t;
            const curIdx = STAGE_ORDER.indexOf(t.stage);
            const nextStage: LifeThreadStage = curIdx >= 0 && curIdx < STAGE_ORDER.length - 1 ? STAGE_ORDER[curIdx + 1] : '结束';
            return { ...t, stage: nextStage, lastAdvancedAt: now, nextBeatInTurns: 2 + Math.floor(Math.random() * 2) };
        });
        const saved = await saveLifeThreads(charId, next);
        return saved ?? threads;
    } catch {
        return threads;
    }
}

/**
 * 按标题强制设置支线阶段（聊天回写用）：
 * 角色在对话里明说「这事办完了/黄了」时，不等惰性推进，直接落到目标阶段。
 * 标题精确匹配（trim 后），找不到返回 false；落库失败返回 null。
 */
export async function setLifeThreadStage(charId: string, title: string, stage: LifeThreadStage): Promise<boolean | null> {
    const t = normTitle(title);
    if (!t) return false;
    const threads = await getLifeThreads(charId);
    const idx = threads.findIndex((x) => normTitle(x.title) === t);
    if (idx === -1) return false;
    const next = threads.map((x, i) =>
        i === idx ? { ...x, stage, lastAdvancedAt: Date.now(), nextBeatInTurns: 2 } : x,
    );
    const saved = await saveLifeThreads(charId, next);
    return saved !== null;
}

/**
 * 把生活支线拼成注入素材（供今日状态块 occupation / 主动消息 / 溢出用）。
 * 只挑「还活着」（萌芽/进行中/收尾）且 mentionProb 达标的；空材料返回空串（合法）。
 */
export function buildLifeThreadsSummary(
    threads: LifeThread[],
    opts?: { maxItems?: number; now?: number; intimacyOk?: boolean },
): string {
    const now = opts?.now ?? Date.now();
    const alive = threads
        .filter((t) => t.stage !== '结束')
        .filter((t) => (opts?.intimacyOk !== false ? true : t.intimacyGate === '私人'))
        .sort((a, b) => b.mentionProb - a.mentionProb);
    const limited = alive.slice(0, opts?.maxItems ?? 3);
    if (!limited.length) return '';

    const lines = limited.map((t) => {
        const stageLabel = t.stage === '萌芽' ? '刚起了个头' : t.stage === '进行中' ? '正弄着' : '快收尾了';
        const att = t.attitude ? `，我${t.attitude}` : '';
        const imp = t.impact ? `（${t.impact}）` : '';
        return `${t.title}${stageLabel ? `，${stageLabel}` : ''}${att}${imp}`;
    });

    return `【我最近在忙】${lines.join('\n')}`;
}
