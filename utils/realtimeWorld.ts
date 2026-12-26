/**
 * realtimeWorld — 浏览器侧「真实世界感知」轻量块（内驱力增益 · P2a）
 *
 * 角色能看到外面的世界，聊天/主动消息才会"因世界变化而发"。上游的
 * worker/amsg/src/realtimeWorld.ts 依赖 Cloudflare 运行时（toolConfig / writeState /
 * globalRows），不能直接搬；这里只取它最确定、零依赖的那一块——节日感知，
 * 复用 utils/realtimeWorldCore.checkSpecialDates（农历+公历纯查表）。
 *
 * 接入点：utils/todayStateBlock.getTodayInjectables 的 todayStateText（主聊 / 主动消息 /
 * 信箱写信共用）。含现实日历的节日块受 includeRealtimeWorld 开关控制（默认 true，
 * 帷境 / 平行世界调用时传 false，不把"今天过节"串进异世界）。
 *
 * 增强方向（留作 P2b，不在这轮）：天气 / 热搜需 API key 或网络，复用
 * realtimeWorldCore.renderRealtimeWorldBlock 即可，但只在主动消息场景注入、
 * 不要污染主聊每轮 prompt。
 */

import { CharacterProfile } from '../types';
import { resolveCharTimeZone } from './timezone';
import { checkSpecialDates } from './realtimeWorldCore';

/**
 * 生成「今天外界是某节日」的轻量感知块。无节日返回空串（合法，不注入）。
 * 角色所在时区决定"今天几号"，避免角色跟着用户日历过节。
 */
export function buildFestivalAwarenessBlock(char: CharacterProfile, now: Date = new Date()): string {
    try {
        const tz = resolveCharTimeZone(char);
        const festivals = checkSpecialDates(tz, now.getTime());
        if (!festivals.length) return '';
        const names = festivals.join('、');
        return `【外界今日】今天外界是${names}（这些是真实发生的，角色可以自然地提及，不必刻意播报）`;
    } catch {
        return '';
    }
}
