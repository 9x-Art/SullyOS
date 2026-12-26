// ── 情绪印章（user 主动申报的今日心情）──────────────────────────
// 输入框角落的印章盒：选一枚"吧唧"盖在聊天边上，当天有效（跨日自动淡出）。
// 注入链路：buildMoodStampLine() 在 chatRequestPayload 里拼进易变尾段——
// 文案走系统转述（不是 user 发言），他自然接住但不会被当成命令。

export type MoodStampId = 'rain' | 'fire' | 'flower' | 'pillow';

export interface MoodStampDef {
    id: MoodStampId;
    emoji: string;
    label: string;
    hint: string;
}

export const MOOD_STAMPS: readonly MoodStampDef[] = [
    { id: 'rain', emoji: '🌧️', label: '小乌云', hint: '今天有点 emo' },
    { id: 'fire', emoji: '🔥', label: '小火苗', hint: '很烦躁 / 有点气' },
    { id: 'flower', emoji: '🌸', label: '小花花', hint: '心情很好 / 想贴贴' },
    { id: 'pillow', emoji: '💤', label: '小枕头', hint: '今天累瘫了' },
];

const KEY = 'sullyos_mood_stamp';

interface StampSnapshot { id: MoodStampId; at: number }

/** 当天 0 点的时间戳（印章跨日自动淡出）。 */
function dayStart(now = Date.now()): number {
    const d = new Date(now);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
}

/** 读当前生效的印章；跨日/损坏返回 null。 */
export function getMoodStamp(now = Date.now()): MoodStampDef | null {
    try {
        const raw = localStorage.getItem(KEY);
        if (!raw) return null;
        const snap = JSON.parse(raw) as StampSnapshot;
        if (!snap?.id || typeof snap.at !== 'number') return null;
        if (snap.at < dayStart(now)) return null; // 昨天的印章，淡出
        return MOOD_STAMPS.find(s => s.id === snap.id) ?? null;
    } catch {
        return null;
    }
}

/** 盖章（覆盖旧章）。 */
export function setMoodStamp(id: MoodStampId, now = Date.now()): void {
    try { localStorage.setItem(KEY, JSON.stringify({ id, at: now })); } catch { /* 静默 */ }
}

/** 撕掉印章。 */
export function clearMoodStamp(): void {
    try { localStorage.removeItem(KEY); } catch { /* 静默 */ }
}

/** 注入文本：无生效印章返回空串。 */
export function buildMoodStampLine(now = Date.now()): string {
    const stamp = getMoodStamp(now);
    if (!stamp) return '';
    const time = new Date(now);
    const hhmm = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
    return `[系统：${stamp.emoji} User 刚刚给自己盖了一个「${stamp.label}」的情绪印章（今天 ${hhmm} 盖的，意思是${stamp.hint}）。这是 TA 主动告诉你的状态，自然接住即可，不必点破"印章"这个说法。]`;
}
