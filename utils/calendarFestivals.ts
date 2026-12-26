/**
 * 节日徽标核心层（方向卡核心）
 *
 * 三层数据，统一输出 CalendarFestivalBadge[]：
 *   1. 法定节假日层（放假 statutory / 补班 workday）→ 内置离线表（2026-11-04 起不再在线拉取）
 *   2. 农历传统节日层（traditional）→ 纯算法离线换算
 *   3. 合并去重：端午/中秋/除夕这类与法定重叠的日子只显示一次（法定优先）
 *
 * 数据层"同步可缓存"，UI 层按月取一次即可。
 */
import { CalendarFestivalBadge } from '../types';
import { getCachedHolidayItems, ensureHolidayData, OnlineHolidayItem } from './holidayApi';
import { solarToLunar, LUNAR_FESTIVALS } from './lunar';

// ─── 短名映射（法定节日 → 格子里的短字）──────────────
function shortNameForStatutory(name: string): string {
    const n = name.replace(/前补班|后补班|补班|调休/g, '');
    if (n.includes('元旦')) return '元旦';
    if (n.includes('春节')) return '春节';
    if (n.includes('清明')) return '清明';
    if (n.includes('劳动')) return '劳动';
    if (n.includes('端午')) return '端午';
    if (n.includes('中秋')) return '中秋';
    if (n.includes('国庆')) return '国庆';
    return '假';
}

/**
 * 给定日期返回该日所有节日徽标。
 * - 法定（放假/补班）优先；补班用"班"。
 * - 传统节日兜底，只在无法定标记时显示。
 * - 合并去重：与法定重叠的传统节日（端午/中秋/除夕）不重复显示。
 */
export function getFestivalBadges(date: string): CalendarFestivalBadge[] {
    const badges: CalendarFestivalBadge[] = [];

    // 法定层（读缓存，无缓存返回空数组，不触发网络）
    const year = parseInt(date.slice(0, 4), 10);
    const holidayItems = getCachedHolidayItems(year) ?? [];
    const holidaySet = new Map<string, OnlineHolidayItem>();
    for (const it of holidayItems) holidaySet.set(it.date, it);

    const hit = holidaySet.get(date);
    if (hit) {
        if (hit.holiday) {
            const name = hit.name || '节假日';
            badges.push({
                date,
                name,
                kind: 'statutory',
                shortName: shortNameForStatutory(name),
            });
        } else {
            badges.push({ date, name: '补班', kind: 'workday', shortName: '班' });
        }
    }

    // 传统层（农历）——只在无法定标记时叠加，避免端午/中秋与放假重复
    if (badges.length === 0) {
        const [y, m, d] = date.split('-').map(Number);
        const lunar = solarToLunar(y, m, d);
        if (lunar) {
            const rule = LUNAR_FESTIVALS.find(
                (r) => r.month === lunar.month && r.day === lunar.day && !lunar.isLeap
            );
            if (rule) {
                badges.push({
                    date,
                    name: rule.name,
                    kind: 'traditional',
                    shortName: rule.shortName,
                });
            }
        }
    }

    return badges;
}

/** 给定年份返回该年所有法定节假日徽标（含补班）。数据来自缓存或离线兜底。 */
export function getCnHolidayBadges(year: number): CalendarFestivalBadge[] {
    const items = getCachedHolidayItems(year) ?? [];
    const badges: CalendarFestivalBadge[] = [];
    for (const it of items) {
        if (it.holiday) {
            const name = it.name || '节假日';
            badges.push({
                date: it.date,
                name,
                kind: 'statutory',
                shortName: shortNameForStatutory(name),
            });
        } else {
            badges.push({ date: it.date, name: '补班', kind: 'workday', shortName: '班' });
        }
    }
    return badges;
}

/**
 * 异步确保某年法定数据可用（在线优先，失败离线兜底）。
 * 返回该年所有法定节假日徽标。调用方可 await 后刷新 UI。
 */
export async function refreshFestivalBadgesForYear(year: number): Promise<CalendarFestivalBadge[]> {
    await ensureHolidayData(year);
    return getCnHolidayBadges(year);
}
