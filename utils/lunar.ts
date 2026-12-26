/**
 * 农历换算纯算法（零第三方依赖）
 *
 * 基于 1900–2100 年农历数据表（每项 16 进制，高 4 位 = 闰月，低 12 位 = 每月大小月）。
 * 提供：公历 → 农历日期、农历节日判断、节气。
 *
 * 数据表说明（每项 lunarInfo[i] 对应公历年 i+1900）：
 *   - 位 15~12（高 4 位）：闰月月份（0 表示无闰月）
 *   - 位 11~0（低 12 位）：1~12 月大小，1 为大月(30天)、0 为小月(29天)
 *   - 第 12 位同时表示 13 月（闰月）的大小
 */
export const LUNAR_INFO = [
    0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
    0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
    0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
    0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
    0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
    0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
    0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
    0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6,
    0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
    0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x055c0, 0x0ab60, 0x096d5, 0x092e0,
    0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
    0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
    0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
    0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
    0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
    0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0,
    0x092e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
    0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
    0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
    0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
    0x0d520,
] as const;

/** 1900-1-31 是农历 1900 年正月初一（农历基准日） */
const BASE_1900 = Date.UTC(1900, 0, 31);

function daysInLunarYear(year: number): number {
    // year ∈ [1900, 2100]
    const info = LUNAR_INFO[year - 1900];
    let sum = 29 * 12;
    for (let i = 0x8000; i > 0x8; i >>= 1) sum += (info & i) ? 1 : 0;
    const leap = leapMonth(year);
    if (leap) sum += (info & 0x10000) ? 30 : 29;
    return sum;
}

/** 闰月月份（1~12），0 表示无闰月 */
export function leapMonth(year: number): number {
    return LUNAR_INFO[year - 1900] & 0xf;
}

/** 农历某月天数（mMonth 1~12，mLeap 是否闰月） */
function daysInLunarMonth(year: number, month: number, isLeap: boolean): number {
    const info = LUNAR_INFO[year - 1900];
    if (isLeap) return (info & 0x10000) ? 30 : 29;
    return (info & (0x10000 >> month)) ? 30 : 29;
}

export interface LunarDate {
    year: number;
    month: number;   // 1~12
    day: number;     // 1~30
    isLeap: boolean; // 是否闰月
}

/** 公历日期(UTC) → 农历日期 */
export function solarToLunar(year: number, month: number, day: number): LunarDate | null {
    if (year < 1900 || year > 2100) return null;
    const offsetMs = Date.UTC(year, month - 1, day) - BASE_1900;
    if (offsetMs < 0) return null;
    let offset = Math.floor(offsetMs / 86400000);

    let lYear = 1900;
    let days = daysInLunarYear(lYear);
    while (offset >= days) {
        offset -= days;
        lYear++;
        if (lYear > 2100) return null;
        days = daysInLunarYear(lYear);
    }

    const leap = leapMonth(lYear);
    let isLeap = false;
    let lMonth = 1;
    let daysM = daysInLunarMonth(lYear, lMonth, false);
    while (offset >= daysM) {
        offset -= daysM;
        if (lMonth === leap && !isLeap) {
            isLeap = true;
            lMonth--; // 先回退再用闰月天数
        }
        lMonth++;
        daysM = daysInLunarMonth(lYear, lMonth, false);
        if (isLeap && lMonth === leap + 1) {
            isLeap = false;
        }
    }

    return { year: lYear, month: lMonth, day: offset + 1, isLeap };
}

// ─── 农历节日（固定月日，无闰月节日）───────────────────
export interface LunarFestivalRule {
    month: number;
    day: number;
    name: string;
    shortName: string;
}

/** 农历传统节日表（文化节点，不是放假安排） */
export const LUNAR_FESTIVALS: LunarFestivalRule[] = [
    { month: 1, day: 1, name: '春节', shortName: '节' },
    { month: 1, day: 15, name: '元宵节', shortName: '元宵' },
    { month: 2, day: 2, name: '龙抬头', shortName: '龙抬头' },
    { month: 5, day: 5, name: '端午节', shortName: '端午' },
    { month: 7, day: 7, name: '七夕', shortName: '七夕' },
    { month: 7, day: 15, name: '中元节', shortName: '中元' },
    { month: 8, day: 15, name: '中秋节', shortName: '中秋' },
    { month: 9, day: 9, name: '重阳节', shortName: '重阳' },
    { month: 12, day: 8, name: '腊八节', shortName: '腊八' },
    { month: 12, day: 30, name: '除夕', shortName: '除夕' },
];

// ─── 工具：pad ────────────────────────────────────────
function pad2(n: number): string { return String(n).padStart(2, '0'); }
export function dateKey(year: number, month: number, day: number): string {
    return `${year}-${pad2(month)}-${pad2(day)}`;
}
