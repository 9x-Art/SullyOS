/**
 * utils/groupChat/privateBudget.ts
 * 群聊私聊频道（[[PRIVATE: 内容]]）的发送配额闸门。
 *
 * 背景：角色在群里输出 [[PRIVATE:...]] 时，dispatch.ts 会把这段单独存成一条**私聊**消息
 * （模型视角：悄悄话侧信道）。改造前那里是一个 while 循环**全量落库、零限流**，
 * 提示词里的"整轮最多 1 条"只是软约束 —— 结果 director 模式一轮若有 5 个角色都发，
 * 用户私聊会一次冒出 5 条。这里把软约束变成代码事实。
 *
 * 四道闸：
 *   ① 整轮上限：跨所有成员共享计数器，每轮最多 1 条（由调用方持有 PrivateBudget 实例）
 *   ② 冷却时间：同一角色距上一条 >= PRIVATE_COOLDOWN_MS
 *   ③ 每日上限：每角色每天 <= PRIVATE_DAILY_CAP
 *   ④ toast 降噪（在 dispatch.ts 里只提示"说了句话"，不预览内容）
 *
 * 被闸掉的内容**直接丢弃**，不转成公开消息（否则只是把噪音换个地方）。
 */

/** 同一角色两条私聊频道消息之间的最小间隔 */
export const PRIVATE_COOLDOWN_MS = 45 * 60 * 1000;
/** 每个角色每天最多发几条 */
export const PRIVATE_DAILY_CAP = 3;

const LS_KEY = 'sully_group_private_ledger_v1';

interface PrivateLedgerEntry {
    /** 上一条私聊频道消息的时间戳 */
    lastAt: number;
    /** 计数所属的自然日（本地时区，形如 2026-9-11） */
    day: string;
    /** 当天已发条数 */
    count: number;
}

type PrivateLedger = Record<string, PrivateLedgerEntry>;

/**
 * 一轮的共享预算。**必须由调用方在一轮开始时创建、并传给本轮所有 dispatch 调用**
 * （轮询模式一轮会调用 N 次，只有共享同一个实例才能实现"整轮最多 1 条"）。
 */
export interface PrivateBudget {
    usedInRound: boolean;
}

export function createPrivateBudget(): PrivateBudget {
    return { usedInRound: false };
}

export type PrivateGateResult =
    | { ok: true }
    | { ok: false; reason: 'round' | 'cooldown' | 'daily' };

function dayKey(ts: number): string {
    const d = new Date(ts);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function loadLedger(): PrivateLedger {
    try {
        const raw = localStorage.getItem(LS_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as PrivateLedger;
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};   // 损坏就当没记过，宁可多放一条也别卡死对话
    }
}

function saveLedger(ledger: PrivateLedger): void {
    try { localStorage.setItem(LS_KEY, JSON.stringify(ledger)); } catch { /* 存储满就算了 */ }
}

/**
 * 判断该角色此刻能否发一条私聊频道消息。只读不写，调用方通过后需要 markPrivateSent。
 * @param now 注入时间戳便于测试
 */
export function canSendPrivate(
    charId: string,
    budget: PrivateBudget,
    now: number = Date.now(),
): PrivateGateResult {
    if (budget.usedInRound) return { ok: false, reason: 'round' };

    const entry = loadLedger()[charId];
    if (entry) {
        if (now - entry.lastAt < PRIVATE_COOLDOWN_MS) return { ok: false, reason: 'cooldown' };
        const today = dayKey(now);
        // 跨天则计数归零，所以只比较同一天的 count
        if (entry.day === today && entry.count >= PRIVATE_DAILY_CAP) return { ok: false, reason: 'daily' };
    }
    return { ok: true };
}

/** 记账：占用本轮的唯一名额 + 更新该角色的冷却时间与当日计数。 */
export function markPrivateSent(
    charId: string,
    budget: PrivateBudget,
    now: number = Date.now(),
): void {
    budget.usedInRound = true;
    const ledger = loadLedger();
    const today = dayKey(now);
    const prev = ledger[charId];
    ledger[charId] = {
        lastAt: now,
        day: today,
        count: prev && prev.day === today ? prev.count + 1 : 1,
    };
    saveLedger(ledger);
}

/** 清空台账（调试/测试用） */
export function resetPrivateLedger(): void {
    try { localStorage.removeItem(LS_KEY); } catch { /* ignore */ }
}

/**
 * 兜底预算：调用方没显式传 budget 时（例如将来新加的调用路径忘了传），
 * 同一个群 3 分钟内的多次 dispatch 视为"同一轮"，保证整轮上限依然生效。
 * 这是安全网，不是主路径 —— 主路径应由调用方 createPrivateBudget() 显式传入。
 */
const FALLBACK_ROUND_TTL_MS = 3 * 60 * 1000;
let fallback: { groupId: string; budget: PrivateBudget; at: number } | null = null;

export function getFallbackPrivateBudget(groupId: string, now: number = Date.now()): PrivateBudget {
    if (!fallback || fallback.groupId !== groupId || now - fallback.at > FALLBACK_ROUND_TTL_MS) {
        fallback = { groupId, budget: createPrivateBudget(), at: now };
    }
    return fallback.budget;
}
