/**
 * 法定节假日数据层（2026-11-04 起改为**纯离线**）
 *
 * 历史：曾经在线优先（holiday-cn 等三个端点），失败降级 offlineHolidays。
 * 实际情况：APK 环境里在线端点基本全挂（超时/被掐），每次启动空等 3 端点×6s
 * 纯属浪费，而内置 offlineHolidays 表每年更新足够用 → 用户拍板直接去掉在线层。
 *
 * 数据源：offlineHolidays.ts 内置表（展开成逐日条目 + 补班日）。
 * 缓存：localStorage 每日缓存照旧（减少重复展开开销）。
 */
import { OFFLINE_HOLIDAYS, OfflineHolidayYear } from './offlineHolidays';

// ─── 常量 ─────────────────────────────────────────────
const CACHE_PREFIX = 'sullyos.holidayCache.';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 每日缓存

export interface OnlineHolidayItem {
    date: string;   // YYYY-MM-DD
    name: string;
    holiday: boolean; // true=放假, false=补班
}

interface YearCache {
    ts: number;
    items: OnlineHolidayItem[];
    source: 'online' | 'offline';
}

// ─── localStorage 安全读写 ────────────────────────────
function safeGet(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}
function safeSet(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        // 隐私模式 / 存储满：静默忽略
    }
}

/** 把 offline 表展开成逐日条目（放假区间逐日 + 补班日） */
function offlineToItems(year: number): OnlineHolidayItem[] {
    const y: OfflineHolidayYear | undefined = OFFLINE_HOLIDAYS[year];
    if (!y) return [];
    const items: OnlineHolidayItem[] = [];
    for (const h of y.holidays) {
        const start = h.start, end = h.end;
        let cur = new Date(start.replace(/-/g, '/'));
        const last = new Date(end.replace(/-/g, '/'));
        while (cur <= last) {
            const d = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
            items.push({ date: d, name: h.name, holiday: true });
            cur.setDate(cur.getDate() + 1);
        }
    }
    for (const w of y.workdays) {
        items.push({ date: w, name: '补班', holiday: false });
    }
    return items;
}

/** 读取某年缓存（未过期则返回），否则 null */
function readYearCache(year: number): YearCache | null {
    const raw = safeGet(CACHE_PREFIX + year);
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as YearCache;
        if (typeof parsed.ts !== 'number' || !Array.isArray(parsed.items)) return null;
        if (Date.now() - parsed.ts > CACHE_TTL_MS) return null;
        return parsed;
    } catch {
        return null;
    }
}

function writeYearCache(year: number, items: OnlineHolidayItem[], source: YearCache['source']): void {
    const payload: YearCache = { ts: Date.now(), items, source };
    safeSet(CACHE_PREFIX + year, JSON.stringify(payload));
}

/**
 * 确保某年法定数据可用（纯离线：内置表 + 每日缓存）。幂等。
 */
export async function ensureHolidayData(year: number): Promise<OnlineHolidayItem[]> {
    // 1. 缓存命中
    const cached = readYearCache(year);
    if (cached) return cached.items;

    // 2. 内置表展开（2026-11-04 起不再尝试在线拉取）
    const items = offlineToItems(year);
    writeYearCache(year, items, 'offline');
    return items;
}

/** 同步读某年已有缓存（无缓存返回 null，不触发网络） */
export function getCachedHolidayItems(year: number): OnlineHolidayItem[] | null {
    const cached = readYearCache(year);
    return cached ? cached.items : null;
}
