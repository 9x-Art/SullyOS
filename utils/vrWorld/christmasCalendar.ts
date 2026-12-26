import { getLocalDateKey } from '../localDate';

// Keep the launch notice on the same local dates as SAR without importing its
// fishing market, dialogue or media dependencies during startup.
export const isKanataChristmas = (day = getLocalDateKey()) => day >= '2026-12-20' && day <= '2026-12-25';
// 圣诞限定时光《第五分钟》首登弹窗时间窗（12.24–12.25）。
export const isChristmasMomentLaunchWindow = (day = getLocalDateKey()) => day >= '2026-12-24' && day <= '2026-12-25';
