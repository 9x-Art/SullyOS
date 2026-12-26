import type { CharacterProfile, Message } from '../types';
import { resolveCharTimeZone, nowInTimeZone } from './timezone';

/**
 * 对话时间锚点（贴生成点注入）：
 * 明确告诉模型「用户上条消息是什么时候发的、距今多久」「你上次回复是什么时候、距今多久」，
 * 并按实际间隔禁掉「刚刚/刚才」这类无缝衔接措辞——治「隔了几小时还当刚说过」的老毛病。
 *
 * 为什么不放 context.ts 的 time awareness block：
 * 那块进 stable/volatile 靠预设管线，而本锚点要贴着生成点（模型开口前最后读到的材料之一），
 * 且依赖 historyMsgs 与「当前这次生成」的时刻，属于调用方动态拼，不碰 parity 冻结。
 */

/** 超过这个间隔就不许说「刚刚/刚才」（与 ChatPrompts.getTimeGapHint 的 10 分钟阈值对齐） */
const GAP_BAN_MS = 10 * 60 * 1000;

/** 把毫秒差说成人话 */
function humanGap(diffMs: number): string {
    const ms = Math.max(0, diffMs);
    if (ms < 60_000) return '不到 1 分钟';
    const mins = Math.floor(ms / 60_000);
    if (mins < 60) return `${mins} 分钟`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) {
        const rem = mins % 60;
        return rem ? `${hours} 小时 ${rem} 分钟` : `${hours} 小时`;
    }
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours ? `${days} 天 ${remHours} 小时` : `${days} 天`;
}

/** 绝对时间（带星期，与历史消息戳同格式） */
function stamp(ts: number, tz?: string): string {
    const d = nowInTimeZone(tz, new Date(ts));
    const dayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} ${dayNames[d.getDay()]}`;
}

/** 找最后一条真实用户消息（跳过系统/主动提示） */
function lastRealUser(history: Message[]): Message | undefined {
    for (let i = history.length - 1; i >= 0; i--) {
        const m = history[i];
        if (m.role === 'user' && !m.metadata?.proactiveHint) return m;
    }
    return undefined;
}

/** 找最后一条真实角色回复（跳过主动提示相关） */
function lastRealAssistant(history: Message[]): Message | undefined {
    for (let i = history.length - 1; i >= 0; i--) {
        const m = history[i];
        if (m.role === 'assistant' && !m.metadata?.proactiveHint) return m;
    }
    return undefined;
}

/**
 * 生成注入块。没有可用用户消息 / 角色关掉时间感知时返回空串。
 * @param now 本次生成的时刻（毫秒时间戳），单测可传固定值
 */
export function buildConversationTimeAnchor(
    char: CharacterProfile,
    history: Message[],
    now: number,
): string {
    if (char.timeAwarenessEnabled === false) return '';
    const user = lastRealUser(history);
    if (!user) return '';

    const tz = resolveCharTimeZone(char);
    const userGap = now - user.timestamp;
    const assistant = lastRealAssistant(history);
    const lines: string[] = [
        '[此刻 · 对话时间锚点]',
        `用户最后一条消息：${stamp(user.timestamp, tz)}，距今 ${humanGap(userGap)}。`,
    ];
    if (assistant) {
        lines.push(`你上一次回复：${stamp(assistant.timestamp, tz)}，距今 ${humanGap(now - assistant.timestamp)}。`);
    }

    if (userGap >= GAP_BAN_MS) {
        lines.push(
            '⚠ 时间措辞铁律：用户这条消息距今已超过 10 分钟，**不许说「刚刚 / 刚才 / 才刚 / 上一秒」**——按上面的实际间隔自然回应（隔久了就如实带出间隔感，比如「才看到」「忙完了？」）。提到更早的消息时以每条消息自带的时间戳为准，隔了多久就按多久说，别一律「刚刚」。',
        );
    }
    return lines.join('\n');
}
