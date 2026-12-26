// 安抚反馈学习（P0 显式捕获 + 疲劳结构 + 权重计算；P1 隐式前后对比 + 跨情境汇总 + 接线）
//
// 设计（2026-11-14 用户拍板）：
//  - 显式（强）：用户明确说「这个管用 / 别老这样」→ 直接生效，优先于一切（已在 Chat 发送流捕获）。
//  - 隐式（弱）：userMood 前后对比（已在 emotionApply 落库，本模块 observeUserMood 消费）。
//  - 疲劳（结构）：同一动作连续使用计数，超阈值线性降权，逼系统换招。
//  - 可靠性 = 混合：隐式弱信号低权重容错 + 显式永远优先纠偏 + 角色设置页可选编辑（P1 UI）。
// 注意：本模块不反向依赖 comfortStyle（避免循环），proxy 动作由调用方用 resolveComfort 传入。

import type {
    SootheAction,
    ComfortSituation,
    ComfortFeedback,
    ComfortFeedbackEntry,
    ComfortReaction,
} from '../types';

const KEY_PREFIX = 'sullyos_comfortFeedback_';

export function getComfortFeedback(charId: string): ComfortFeedback {
    try {
        const raw = localStorage.getItem(KEY_PREFIX + charId);
        if (!raw) return { entries: [], fatigue: {} };
        const parsed = JSON.parse(raw) as ComfortFeedback;
        if (!parsed || !Array.isArray(parsed.entries)) return { entries: [], fatigue: {} };
        return { entries: parsed.entries, fatigue: parsed.fatigue || {} };
    } catch {
        return { entries: [], fatigue: {} };
    }
}

function saveComfortFeedback(charId: string, fb: ComfortFeedback): void {
    try {
        localStorage.setItem(KEY_PREFIX + charId, JSON.stringify(fb));
    } catch { /* 存储不可用静默 */ }
}

// 显式反馈短语检测：用户明确表态
const GOOD_PHRASES = ['这个管用', '这样挺好', '你这样哄', '有用', '喜欢你这样', '多来点', '继续这样', '再这样'];
const BAD_PHRASES = ['别老这样', '别总是', '烦死了', '又来了', '能不能别', '不喜欢你这样', '别光', '够了', '别每次都'];

/**
 * 检测一段用户文本里是否包含明确的安抚反馈表态。
 * 命中返回反应方向；未命中返回 null（让隐式 / 疲劳接管）。
 */
export function detectExplicitFeedback(
    text: string,
): { reaction: ComfortReaction } | null {
    if (!text) return null;
    const t = text.toLowerCase();
    const hitGood = GOOD_PHRASES.some((p) => t.includes(p.toLowerCase()));
    const hitBad = BAD_PHRASES.some((p) => t.includes(p.toLowerCase()));
    if (!hitGood && !hitBad) return null;
    // 同一句同时命中好/坏（少见）以坏为主（用户更可能在吐槽）
    return { reaction: hitBad ? 'bad' : 'good' };
}

/** 记录一条显式反馈（你明确说的，强信号）。 */
export function recordExplicitFeedback(
    charId: string,
    situation: ComfortSituation,
    action: SootheAction,
    reaction: ComfortReaction,
): void {
    const fb = getComfortFeedback(charId);
    fb.entries.push({ situation, action, reaction, explicit: true, ts: Date.now() });
    if (fb.entries.length > 50) fb.entries = fb.entries.slice(-50);
    saveComfortFeedback(charId, fb);
}

/** 选定某个动作时，给它的疲劳计数 +1（P1 用窗口重置，P0 先记）。 */
export function bumpFatigue(charId: string, action: SootheAction): void {
    const fb = getComfortFeedback(charId);
    const f = fb.fatigue[action] || { count: 0, windowStart: Date.now() };
    f.count += 1;
    fb.fatigue[action] = f;
    saveComfortFeedback(charId, fb);
}

const FATIGUE_LIMIT = 3;

/**
 * 计算某 (situation, action) 的反馈偏置与疲劳降权（P0 已就位，P1 接隐式数据后自动生效）。
 *  - wFeedback：正 = 偏好该组合，负 = 回避（显式权重 2，隐式权重 1）。
 *  - wFatigue：超 FATIGUE_LIMIT 后线性降权，逼系统换招。
 * 返回 0/0 表示该组合无数据，不影响打分。
 */
export function computeFeedbackBias(
    charId: string,
    situation: ComfortSituation,
    action: SootheAction,
): { wFeedback: number; wFatigue: number } {
    const fb = getComfortFeedback(charId);
    const recent = fb.entries
        .filter((e) => e.situation === situation && e.action === action)
        .slice(-10);
    let good = 0;
    let bad = 0;
    for (const e of recent) {
        if (e.reaction === 'good') good += e.explicit ? 2 : 1;
        else if (e.reaction === 'bad') bad += e.explicit ? 2 : 1;
    }
    const wFeedback = good - bad;
    const f = fb.fatigue[action];
    let wFatigue = 0;
    // 连续使用超过 FATIGUE_LIMIT 次后线性降权，逼系统换招（恰好等于阈值不降）
    if (f && f.count > FATIGUE_LIMIT) wFatigue = -(f.count - FATIGUE_LIMIT);
    return { wFeedback, wFatigue };
}

// ─── 情境 / 情绪映射 ───
const NEGATIVE_MOODS = new Set(['angry', 'sad', 'anxious', 'hurt']);

/** userMood 字符串 → 安抚情境（非负面 / 未知 → 默认 'sad' 兜底情境）。 */
export function moodToSituation(mood: string): ComfortSituation {
    const m = (mood || '').toLowerCase();
    if (m === 'angry') return 'angry';
    if (m === 'sad') return 'sad';
    if (m === 'anxious') return 'anxious';
    if (m === 'hurt') return 'hurt';
    return 'sad';
}

// ─── 隐式反馈（弱信号、容错）：情绪前后对比 ───

/** 记录一条隐式反馈（模型感知到的情绪对比，非用户原话）。 */
export function recordImplicitFeedback(
    charId: string,
    situation: ComfortSituation,
    action: SootheAction,
    reaction: ComfortReaction,
): void {
    const fb = getComfortFeedback(charId);
    fb.entries.push({ situation, action, reaction, explicit: false, ts: Date.now() });
    if (fb.entries.length > 50) fb.entries = fb.entries.slice(-50);
    saveComfortFeedback(charId, fb);
}

const STUCK_FATIGUE_THROTTLE_MS = 10 * 60 * 1000; // 卡住时疲劳节流：10 分钟内只对同一动作加一次，避免每条消息狂加

/**
 * 隐式收集：情绪前后对比。proxyAction 为该角色当前首选安抚动作（调用方用 resolveComfort 取，避免本模块反向依赖 comfortStyle）。
 *  - prev 负面 → curr 非负：被哄回来了 → 隐式 good（弱信号）。
 *  - prev 负面 → curr 仍负面（卡住）：同一招没哄好 → 给 proxy 加疲劳（节流）。
 * 不命中（prev 空 / 之前不负面 / 无变化）静默返回。
 */
export function observeUserMood(
    charId: string,
    proxyAction: SootheAction,
    prevMood: string,
    currMood: string,
): void {
    const prev = (prevMood || '').toLowerCase();
    const curr = (currMood || '').toLowerCase();
    if (!prev || !curr || !NEGATIVE_MOODS.has(prev)) return;
    const situation = moodToSituation(prev);
    if (!NEGATIVE_MOODS.has(curr)) {
        recordImplicitFeedback(charId, situation, proxyAction, 'good');
    } else {
        bumpFatigueThrottled(charId, proxyAction);
    }
}

/** 卡住时的疲劳计数（带节流），不暴露给外部。 */
function bumpFatigueThrottled(charId: string, action: SootheAction): void {
    const fb = getComfortFeedback(charId);
    const f = fb.fatigue[action] || { count: 0, windowStart: Date.now(), lastBumpTs: 0 };
    const now = Date.now();
    if (f.lastBumpTs && now - f.lastBumpTs < STUCK_FATIGUE_THROTTLE_MS) return;
    f.count += 1;
    f.windowStart = f.windowStart || now;
    f.lastBumpTs = now;
    fb.fatigue[action] = f;
    saveComfortFeedback(charId, fb);
}

// ─── 显式反馈捕获（用户原话） ───

/**
 * 在用户发消息时机捕获显式安抚反馈（"这样挺好 / 别老这样"）。
 * 调用方负责算好 proxyAction（首选安抚动作）与 situation（当前情境），本函数只做检测 + 记录。
 * 无命中直接返回；失败静默，不阻断主链路。
 */
export function captureExplicitFeedback(
    charId: string,
    proxyAction: SootheAction,
    situation: ComfortSituation,
    userText: string,
): void {
    const fb = detectExplicitFeedback(userText);
    if (!fb) return;
    recordExplicitFeedback(charId, situation, proxyAction, fb.reaction);
}

// ─── 跨情境汇总（供每日注入块消费） ───

export interface ComfortFeedbackSummary {
    /** 每个动作的好/坏净分（显式权重 2、隐式 1） */
    byAction: Partial<Record<SootheAction, { good: number; bad: number; net: number }>>;
    /** 超过 FATIGUE_LIMIT 的疲劳动作 */
    fatigued: SootheAction[];
}

/**
 * 跨情境聚合该角色的安抚反馈，供 buildComfortBlock 重排偏好 + 生成「近期反馈」软提示。
 * 每日注入块无法预知当下情境，所以用全情境汇总，让"用户总体更喜欢/更烦哪种"稳定生效。
 */
export function summarizeComfortFeedback(charId: string): ComfortFeedbackSummary {
    const fb = getComfortFeedback(charId);
    const byAction: ComfortFeedbackSummary['byAction'] = {};
    for (const e of fb.entries) {
        const a = byAction[e.action] || (byAction[e.action] = { good: 0, bad: 0, net: 0 });
        if (e.reaction === 'good') { a.good += e.explicit ? 2 : 1; a.net += e.explicit ? 2 : 1; }
        else if (e.reaction === 'bad') { a.bad += e.explicit ? 2 : 1; a.net -= e.explicit ? 2 : 1; }
    }
    const fatigued: SootheAction[] = [];
    for (const action of Object.keys(fb.fatigue) as SootheAction[]) {
        const f = fb.fatigue[action];
        if (f && f.count > FATIGUE_LIMIT) fatigued.push(action);
    }
    return { byAction, fatigued };
}
