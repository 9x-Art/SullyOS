/**
 * 时光契约（上游 PR #909）：跨角色纪念日 + 未完成待办聚合成月历数据。
 * 纯工具，无副作用读 DB；本地依赖（types.Anniversary/Task、localDate）齐备，直接移植。
 */
import type { Anniversary, Task } from '../types';
import { getLocalDateKey, parseLocalDateKey } from './localDate';

export const TIME_CONTRACT_THEMES = ['system', 'cyber', 'soft', 'minimal'] as const;
export type TimeContractTheme = typeof TIME_CONTRACT_THEMES[number];

/** 兼容旧的每空间偏好（schedule_app_theme）；新选择走 OSTheme 及备份。 */
export function resolveTimeContractTheme(value?: string): TimeContractTheme {
    if (TIME_CONTRACT_THEMES.includes(value as TimeContractTheme)) return value as TimeContractTheme;
    try {
        const legacy = localStorage.getItem('schedule_app_theme');
        if (TIME_CONTRACT_THEMES.includes(legacy as TimeContractTheme)) return legacy as TimeContractTheme;
    } catch { /* 预览环境可能没有 localStorage */ }
    return 'system';
}

export function shiftCalendarMonth(month: string, amount: number): string {
    const date = parseLocalDateKey(`${month}-01`);
    if (!date) return month;
    date.setMonth(date.getMonth() + amount);
    return getLocalDateKey(date).slice(0, 7);
}

export interface TimeContractEntry {
    id: string;
    kind: 'anniversary' | 'task';
    title: string;
    date: string;
    characterId: string;
}

/** 纪念日 + 未完成且有截止日的待办，按日期排序。 */
export function calendarEntries(anniversaries: Anniversary[], tasks: Task[]): TimeContractEntry[] {
    return [
        ...anniversaries.map(a => ({ id: a.id, kind: 'anniversary' as const, title: a.title, date: a.date, characterId: a.charId })),
        ...tasks.filter(t => !t.isCompleted && t.deadline).map(t => ({ id: t.id, kind: 'task' as const, title: t.title, date: t.deadline!.slice(0, 10), characterId: t.supervisorId })),
    ].filter(entry => parseLocalDateKey(entry.date)).sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
}

export function notifyTimeContractChanged(): void {
    window.dispatchEvent(new Event('time-contract-changed'));
}

/** 生活记录个人待办（照搬上游 6b0d10d61，2026-12-15）：无监督角色 = 个人待办。 */
export const isPersonalTodo = (task: Task): boolean =>
    task.pactKind ? task.pactKind === 'personal' : !task.supervisorId;

/** 待办是否在某天生效（个人待办 + 未完成 + 日期区间覆盖）。 */
export function todoCoversDate(task: Task, day: string): boolean {
    const end = task.deadline?.slice(0, 10) || task.startDate;
    const start = task.startDate || end;
    return isPersonalTodo(task) && !task.isCompleted && !!start && !!end && start <= day && day <= end;
}
