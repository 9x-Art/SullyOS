import type { CharacterProfile } from '../types';

/**
 * 日程 / 情绪 buff 总开关判定。
 * - 显式为 true / false 时直接使用。
 * - undefined 时走向后兼容：老用户若已选了 scheduleStyle，视为开启；否则默认关闭。
 * 任何副 API 调用、情绪评估、日程注入之前都应先过此闸门。
 */
export function isScheduleFeatureOn(
    char: Pick<CharacterProfile, 'scheduleFeatureEnabled' | 'scheduleStyle'> | null | undefined,
): boolean {
    if (!char) return false;
    if (char.scheduleFeatureEnabled === true) return true;
    if (char.scheduleFeatureEnabled === false) return false;
    return !!char.scheduleStyle;
}

/**
 * 情绪感知独立开关（与日程解耦）：只看角色自己的 emotionConfig.enabled。
 * 以前情绪评估的闸门是 (isScheduleFeatureOn && emotionConfig.enabled)，
 * 即「开日程 = 强制开情绪」；拆开后情绪评估只认这里。
 */
export function isEmotionFeatureOn(
    char: Pick<CharacterProfile, 'emotionConfig'> | null | undefined,
): boolean {
    return char?.emotionConfig?.enabled === true;
}

/** 根据当前小时数返回 flowNarrative 的时段 key。 */
export function getFlowNarrativeKey(hour: number): 'morning' | 'afternoon' | 'evening' {
    if (hour < 12) return 'morning';
    if (hour < 18) return 'afternoon';
    return 'evening';
}

/** 3D 家园（P1）最小兼容：未规划午夜时段常量。 */
export const UNPLANNED_MIDNIGHT_SLOT: Readonly<import('../types').ScheduleSlot> = {
    startTime: '00:00',
    activity: '自由安排',
    unplanned: true,
};
