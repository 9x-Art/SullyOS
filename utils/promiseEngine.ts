/**
 * 活人系统 · 主动惦记引擎（承诺线 + 纪念日共用一台，挂多触发器）
 *
 * 核心洞察：主动记承诺 和 主动记纪念日，是同一台「主动惦记引擎」，只是触发器不同：
 * - 承诺触发器 = "这件悬着的事拖太久了"
 * - 纪念日触发器 = "日历到某个日子了"
 * 两者输出一样：他**自己**想起来、主动开口，不等用户提，全走 amsg2 溢出通道。
 *
 * 纪律：
 * - 来源纪律：promise 只允许来自角色真实说过的话（回复解析标记提取 / 用户手工补录）。
 *   禁止系统凭空替他「想起」没说过的事。
 * - 收尾纪律：黄了的承诺要留 reason 存档（"后来没成的那件事"也是活人记忆）。
 * - 冷却：一件承诺 nudge 过就压很久，别反复念同一件。
 *
 * 附加系统失败静默降级，永不阻塞主链路。
 */
import { CharacterProfile, PromiseLine, PromiseStatus } from '../types';
import { DB } from './db';

/** 主动惦记的最小结果：一条该冒进对话的 nudge。 */
export interface ActiveNudge {
    kind: 'promise' | 'anniversary';
    /** 一句话（他主动开口会带上的内容） */
    text: string;
    /** 冷却权重：越大越该说 */
    weight: number;
}

/** 承诺「悬着/推进中」超过多少天没被惦记，就该主动捡起来问一句。 */
const PROMISE_NUDGE_GAP_MS = 3 * 86400000;

function genId(): string {
    return `prom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 读一个角色的承诺线。 */
export async function getPromises(charId: string): Promise<PromiseLine[]> {
    try {
        const chars = await DB.getAllCharacters();
        const char = chars.find((c) => c.id === charId);
        return char?.promises ?? [];
    } catch {
        return [];
    }
}

async function savePromises(charId: string, promises: PromiseLine[]): Promise<PromiseLine[] | null> {
    try {
        const chars = await DB.getAllCharacters();
        const idx = chars.findIndex((c) => c.id === charId);
        if (idx === -1) return null;
        const updated: CharacterProfile = { ...chars[idx], promises };
        await DB.saveCharacter(updated);
        return promises;
    } catch {
        return null;
    }
}

/**
 * 新增一条承诺。来源纪律：只允许角色真实说过（raisedBy:'char'）或用户手工补录。
 * @param source 'reply' 表示来自回复解析标记（角色说过）；'manual' 表示用户手工补录。
 */
export async function addPromise(
    charId: string,
    input: { title: string; raisedBy: 'user' | 'char'; weight?: number },
    source: 'reply' | 'manual',
): Promise<{ ok: true; promise: PromiseLine } | { ok: false; reason: 'empty' | 'dup' }> {
    const title = (input.title || '').trim();
    if (!title) return { ok: false, reason: 'empty' };
    // 来源纪律硬校验：非回复标记、非手工补录一律拒绝
    if (source !== 'reply' && source !== 'manual') return { ok: false, reason: 'empty' };

    const promises = await getPromises(charId);
    if (promises.some((p) => p.title === title && p.status !== '已兑现')) return { ok: false, reason: 'dup' };

    const promise: PromiseLine = {
        id: genId(),
        charId,
        title,
        raisedBy: input.raisedBy,
        status: '悬着',
        weight: clampWeight(input.weight ?? 0.5),
        createdAt: Date.now(),
    };
    const saved = await savePromises(charId, [...promises, promise]);
    if (!saved) return { ok: false, reason: 'empty' };
    return { ok: true, promise };
}

function clampWeight(n: number): number {
    if (!Number.isFinite(n)) return 0.5;
    return Math.max(0, Math.min(1, n));
}

/** 更新承诺状态；黄了必须留 reason 存档。 */
export async function updatePromiseStatus(
    charId: string,
    promiseId: string,
    status: PromiseStatus,
    reason?: string,
): Promise<boolean> {
    const promises = await getPromises(charId);
    const idx = promises.findIndex((p) => p.id === promiseId);
    if (idx === -1) return false;
    const next = promises.map((p, i) =>
        i === idx ? { ...p, status, ...(status === '黄了' ? { reason: reason || '没成' } : {}) } : p,
    );
    const saved = await savePromises(charId, next);
    return saved !== null;
}

/** 删除一条承诺。 */
export async function removePromise(charId: string, promiseId: string): Promise<boolean> {
    const promises = await getPromises(charId);
    const next = promises.filter((p) => p.id !== promiseId);
    if (next.length === promises.length) return false;
    const saved = await savePromises(charId, next);
    return saved !== null;
}

/**
 * 主动惦记引擎：扫承诺触发器 + 纪念日触发器，返回该冒进对话的 nudge 列表（按权重排序）。
 * 同时把被选中的承诺 lastNudged 更新掉（冷却），避免下轮重复念同一件。
 *
 * @param char 角色
 * @param opts.now 当前时刻
 * @returns 待溢出到 amsg2 的 nudge 列表（可能为空）
 */
export async function collectNudges(
    char: CharacterProfile,
    opts?: { now?: Date; maxNudges?: number },
): Promise<ActiveNudge[]> {
    try {
        const now = opts?.now ?? new Date();
        const nowTs = now.getTime();
        const nudges: ActiveNudge[] = [];

        // ── 触发器 1：承诺拖太久 ──
        const promises = char.promises ?? [];
        const overdue = promises.filter((p) => (p.status === '悬着' || p.status === '推进中'))
            .map((p) => ({ p, since: p.lastNudged ?? p.createdAt }))
            .filter(({ since }) => nowTs - since >= PROMISE_NUDGE_GAP_MS)
            .map(({ p }) => p);
        for (const p of overdue) {
            nudges.push({
                kind: 'promise',
                text: `上次说的「${p.title}」，你还想吗`,
                weight: 30 * (0.5 + p.weight), // weight 越高越该问
            });
        }

        // ── 触发器 2：纪念日到点 ──
        try {
            const anniversaries = await DB.getAllAnniversaries();
            const todayMMDD = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            const due = anniversaries.filter((a) => a.charId === char.id || !a.charId);
            for (const a of due) {
                const aMMDD = a.date.slice(5);
                if (aMMDD === todayMMDD) {
                    nudges.push({ kind: 'anniversary', text: `今天是「${a.title}」`, weight: 40 });
                }
            }
        } catch {
            // 纪念日读失败静默降级
        }

        // 排序 + 截断
        const sorted = nudges.sort((a, b) => b.weight - a.weight).slice(0, opts?.maxNudges ?? 1);

        // 冷却：把这次被选中的承诺 lastNudged 更新掉
        if (sorted.some((n) => n.kind === 'promise')) {
            const pickedTitles = new Set(sorted.filter((n) => n.kind === 'promise').map((n) => n.text));
            const next = promises.map((p) => {
                const text = `上次说的「${p.title}」，你还想吗`;
                return pickedTitles.has(text) ? { ...p, lastNudged: nowTs } : p;
            });
            await savePromises(char.id, next);
        }

        return sorted;
    } catch {
        return [];
    }
}
