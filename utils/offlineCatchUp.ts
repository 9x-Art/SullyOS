/**
 * utils/offlineCatchUp.ts
 * 离线补算引擎 —— 「不打开手机，他也在过日子」的第一步（纯前端版）。
 *
 * 现状判定：主动消息（ProactiveChat）在浏览器活着时按 interval 触发；App 关掉后
 * 定时器冻结，什么都不发生。本引擎在 App 打开时计算「离线窗口」，把错过的触发
 * 逐条补生成，并把消息时间戳**回溯分布到窗口内**——打开时看到他在你不在的几小时
 * 里零散发过几条，而不是开屏瞬间糊你一脸。
 *
 * 纪律：
 * - 只对 proactiveConfig 开启且在 ProactiveChat 排了 schedule 的角色补算（不新造调度）
 * - 每角色单次最多补 3 条（窗口再长也不糊屏）；窗口 < interval 不补
 * - 由 OSContext 串行驱动：补一条 → 立即回溯时间戳 → 再补下一条（下一条的上下文
 *   能看到上一条已回溯的消息，避免连发三条"好久没联系"）
 * - 窗口跟踪独立于 ProactiveChat 的 last_fire（只读其 localStorage key，不写）
 */
import { DB } from './db';

const LAST_VISIBLE_KEY = 'catchup_last_visible_at';
const WINDOW_HARD_CAP_MS = 24 * 60 * 60 * 1000;   // 超过 24h 只按 24h 算
const WINDOW_MIN_MS = 30 * 60 * 1000;             // 半小时以内不值得补算
const MAX_PER_CHAR = 3;
/** 最后一条补算消息距「现在」的收尾缓冲：他也不是刚发完就等你上线 */
const TAIL_BUFFER_MS = 5 * 60 * 1000;

/** 记录「用户还在」的时刻：可见时周期性刷新 + 页面隐藏时定格 */
export function markActive(): void {
    try { localStorage.setItem(LAST_VISIBLE_KEY, String(Date.now())); } catch { /* 隐私模式静默 */ }
}

/** 上次活跃时刻（从未记录过 → 返回 0，视为无窗口） */
export function getLastVisibleAt(): number {
    try {
        const raw = localStorage.getItem(LAST_VISIBLE_KEY);
        const ts = raw ? Number(raw) : 0;
        return Number.isFinite(ts) ? ts : 0;
    } catch { return 0; }
}

export interface BackfillPlanItem {
    charId: string;
    /** 本次要补的条数 */
    count: number;
    /** 每条的目标时间戳（升序，已按窗口分布，末条距现在留缓冲） */
    timestamps: number[];
}

export interface BackfillPlan {
    /** 离线窗口（已截断到 hard cap） */
    windowMs: number;
    items: BackfillPlanItem[];
}

/**
 * 计算「应该补几条、补到几点」。
 * @param schedules ProactiveChat.getSchedules() 的结果（charId + intervalMs）
 * @param now 当前时刻
 */
export function computeBackfillPlan(
    schedules: Array<{ charId: string; intervalMs: number }>,
    now = Date.now(),
): BackfillPlan {
    const lastVisible = getLastVisibleAt();
    if (!lastVisible) return { windowMs: 0, items: [] };
    const rawWindow = now - lastVisible;
    if (rawWindow < WINDOW_MIN_MS) return { windowMs: 0, items: [] };
    const windowMs = Math.min(rawWindow, WINDOW_HARD_CAP_MS);

    const items: BackfillPlanItem[] = [];
    for (const schedule of schedules) {
        if (!schedule.intervalMs || schedule.intervalMs < WINDOW_MIN_MS) continue;
        // 窗口内按 interval 能落几个触发点（首个 interval 之后才算错过）
        const slots = Math.floor(windowMs / schedule.intervalMs);
        const count = Math.min(MAX_PER_CHAR, slots);
        if (count <= 0) continue;

        // 时间戳分布：把窗口均分成 count 份，取每份的尾部（更自然——人不会整点准时报到），
        // 且整体往后压（末条距现在留 TAIL_BUFFER，倒数第二条也留一点随机抖动）
        const timestamps: number[] = [];
        const span = windowMs - TAIL_BUFFER_MS;
        for (let i = 1; i <= count; i++) {
            const slotEnd = Math.floor((span * i) / count);
            const jitter = Math.floor(slotEnd * 0.08); // 每条在份额尾部 8% 内随机抖动
            timestamps.push(Math.max(lastVisible + 60_000, now - TAIL_BUFFER_MS - (span - slotEnd) - Math.floor(Math.random() * jitter)));
        }
        // 升序去重保护
        const sorted = [...new Set(timestamps)].sort((a, b) => a - b);
        if (sorted.length) items.push({ charId: schedule.charId, count: sorted.length, timestamps: sorted });
    }
    return { windowMs, items };
}

/** 读一条消息的当前最大 id（补算前快照用；生成的消息 id 一定 > 快照） */
export async function snapshotMaxMessageId(charId: string): Promise<number> {
    const recent = await DB.getRecentMessagesByCharId(charId, 1);
    const maxId = recent.reduce((acc, m) => Math.max(acc, Number(m.id) || 0), 0);
    return maxId;
}

/** 把 (id > sinceId] 的该角色消息按顺序回溯到给定时间戳（条数不匹配时按能改的改） */
export async function backdateMessagesSince(
    charId: string,
    sinceId: number,
    timestamps: number[],
): Promise<number> {
    const recent = await DB.getRecentMessagesByCharId(charId, 200);
    const created = recent
        .filter(m => (Number(m.id) || 0) > sinceId && m.role === 'assistant')
        .sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));
    let changed = 0;
    for (let i = 0; i < created.length && i < timestamps.length; i++) {
        try {
            await DB.updateMessageTimestamp(created[i].id, timestamps[i]);
            changed += 1;
        } catch (e) {
            console.warn('[OfflineCatchUp] 回溯时间戳失败', created[i].id, e);
        }
    }
    return changed;
}
