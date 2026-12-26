/**
 * 纪念日（T3-B，2026-11-14）—— 事件驱动的「N 年前的今天」。
 *
 * 设计（对应施工卡 T3-B P0）：
 *  - 不建新 store、不需要手填：直接从记忆宫殿节点里挖 createdAt 的「月-日」
 *    与今天（或明天，提前预告）相同且年份更早的节点，聚合成纪念日候选。
 *  - 提醒一天最多一次：localStorage 记 lastMentioned（key 含 charId）。
 *    P1 的「当天一次性主动发消息」复用同一份标记，避免重复打扰。
 *  - 只读记忆节点，绝不写回节点状态。
 *  - 注入走 injectMemoryPalace 的成功路径拼进 memoryPalaceInjection，
 *    天然跟随宫殿开关，且该字段已不落库（saveCharacter 克隆剔除）。
 */
import { MemoryNodeDB } from './memoryPalace/db';

export interface AnniversaryHit {
    nodeId: string;
    /** 记忆创建的原始年份 */
    year: number;
    /** 距今几周年 */
    years: number;
    /** 月-日（MM-DD） */
    md: string;
    /** 摘要（截断的记忆正文） */
    title: string;
    importance: number;
    /** true = 明天周年（提前预告）；false = 今天周年 */
    isTomorrow: boolean;
}

const MENTION_KEY = 'sullyos_anniv_mentioned_v1';

const mdOf = (ts: number): string => {
    const d = new Date(ts);
    return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const readMentionStore = (): Record<string, string> => {
    try {
        return JSON.parse(localStorage.getItem(MENTION_KEY) || '{}') as Record<string, string>;
    } catch {
        return {};
    }
};

const writeMentionStore = (store: Record<string, string>): void => {
    try {
        localStorage.setItem(MENTION_KEY, JSON.stringify(store));
    } catch {
        // 提醒标记写失败 = 下次再提醒一次，无害
    }
};

/** 挖某角色的「N 年前的今天 / 明天」。按 今天优先 → 重要性 → 年份更近 排序，最多 3 条。 */
export async function collectAnniversaries(charId: string, now: number = Date.now()): Promise<AnniversaryHit[]> {
    const nodes = await MemoryNodeDB.getByCharId(charId);
    if (!nodes.length) return [];
    const thisYear = new Date(now).getFullYear();
    const todayMd = mdOf(now);
    const tomorrowMd = mdOf(now + 24 * 60 * 60 * 1000);

    const hits: AnniversaryHit[] = [];
    for (const n of nodes) {
        if (n.archived) continue;
        const md = mdOf(n.createdAt);
        if (md !== todayMd && md !== tomorrowMd) continue;
        const year = new Date(n.createdAt).getFullYear();
        if (year >= thisYear) continue; // 今年创建的不算周年
        hits.push({
            nodeId: n.id,
            year,
            years: thisYear - year,
            md,
            title: (n.content || '').replace(/\s+/g, ' ').trim().slice(0, 60) || '（记忆正文为空）',
            importance: n.importance,
            isTomorrow: md === tomorrowMd,
        });
    }
    hits.sort((a, b) =>
        ((a.isTomorrow ? 1 : 0) - (b.isTomorrow ? 1 : 0))
        || (b.importance - a.importance)
        || (b.year - a.year),
    );
    return hits.slice(0, 3);
}

/**
 * 有纪念日且今天还没提醒过 → 返回提醒块并标记「今天已提醒」；否则返回 ''。
 * 每天最多消费一次（被动注入与 P1 主动触发共用这份标记）。
 */
export async function buildAnniversaryBlock(charId: string, now: number = Date.now()): Promise<string> {
    const hits = await collectAnniversaries(charId, now);
    if (!hits.length) return '';
    const todayKey = new Date(now).toISOString().slice(0, 10);
    const store = readMentionStore();
    if (store[charId] === todayKey) return '';
    store[charId] = todayKey;
    writeMentionStore(store);

    const lines = hits.map(h =>
        h.isTomorrow
            ? `- 明天（${h.md}）是「${h.title}」的 ${h.years} 周年`
            : `- 今天（${h.md}）是「${h.title}」的 ${h.years} 周年`,
    );
    return [
        `### 纪念日提醒（一天最多提一次）`,
        `以下周年日子来自你的记忆。等对话自然流淌的时候轻轻提起就好（比如感慨一句「时间过得真快，已经这么久了」），`,
        `不要生硬地报日期、不要一次全说完；如果对方没接话，就不要反复提。`,
        ...lines,
    ].join('\n');
}

/** （测试/调试用）清掉「今天已提醒」标记，让纪念日重新可提醒。 */
export function resetAnniversaryMention(charId?: string): void {
    try {
        if (!charId) {
            localStorage.removeItem(MENTION_KEY);
            return;
        }
        const store = readMentionStore();
        delete store[charId];
        writeMentionStore(store);
    } catch {
        // 忽略
    }
}
