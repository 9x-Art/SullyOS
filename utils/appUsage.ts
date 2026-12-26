// 角色感知用户真实打开过什么 App（安卓原生插件 AppUsage / UsageStatsManager）
// 只在 Android 原生环境可用；Web 降级为空（不报错）。
// 缓存策略：原生查询有成本，主动刷新后写 localStorage；注入读缓存，超时(<60min)视为过期。
import { registerPlugin, Capacitor } from '@capacitor/core';

interface AppUsagePlugin {
    checkPermission(): Promise<{ granted: boolean }>;
    openSettings(): Promise<void>;
    queryRecentApps(options: { durationMs?: number }): Promise<{
        apps: { packageName: string; appName: string; lastUsed: number; totalTimeInForeground: number }[];
    }>;
}

const AppUsage = registerPlugin<AppUsagePlugin>('AppUsage');

export interface AppUsageRecord {
    packageName: string;
    appName: string;
    lastUsed: number;
}

const CACHE_KEY = 'app_usage_recent_v1';
const CACHE_FRESH_MS = 60 * 60 * 1000; // 缓存 1 小时内视为新鲜

/** 当前环境是否真的装了原生插件（Android APK）。 */
export function isAppUsageNative(): boolean {
    return Capacitor.isNativePlatform();
}

export async function checkAppUsagePermission(): Promise<boolean> {
    try {
        const res = await AppUsage.checkPermission();
        return !!res?.granted;
    } catch {
        return false;
    }
}

/** 跳到系统「使用情况访问」设置页。 */
export async function openAppUsageSettings(): Promise<void> {
    try {
        await AppUsage.openSettings();
    } catch {
        // 打不开静默
    }
}

/** 拉取最近 durationMs 内用过的 App 并缓存（无权限/失败时静默返回空）。 */
export async function refreshAppUsageCache(durationMs = 6 * 3600 * 1000): Promise<AppUsageRecord[]> {
    try {
        if (!isAppUsageNative()) return [];
        const res = await AppUsage.queryRecentApps({ durationMs });
        const apps: AppUsageRecord[] = (res?.apps || []).map((a) => ({
            packageName: a.packageName,
            appName: String(a.appName || a.packageName),
            lastUsed: a.lastUsed,
        }));
        try {
            localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), apps }));
        } catch {
            // 存储不可用静默
        }
        return apps;
    } catch {
        return [];
    }
}

function readCache(): { ts: number; apps: AppUsageRecord[] } {
    try {
        const raw = localStorage.getItem(CACHE_KEY);
        if (!raw) return { ts: 0, apps: [] };
        const parsed = JSON.parse(raw);
        return { ts: Number(parsed?.ts || 0), apps: Array.isArray(parsed?.apps) ? parsed.apps : [] };
    } catch {
        return { ts: 0, apps: [] };
    }
}

function fmtTime(ts: number): string {
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    if (sameDay) return `${hh}:${mm}`;
    const yest = new Date(now.getTime() - 86400000);
    const yestSame = d.getFullYear() === yest.getFullYear() && d.getMonth() === yest.getMonth() && d.getDate() === yest.getDate();
    if (yestSame) return `昨天 ${hh}:${mm}`;
    return `${d.getMonth() + 1}月${d.getDate()}日 ${hh}:${mm}`;
}

/**
 * 拼「用户最近打开过什么 App」注入文本（角色感知）。
 * 缓存过期返回空串（合法，避免注入陈旧信息）。
 */
export function buildAppUsageSummary(maxApps = 4): string {
    const { ts, apps } = readCache();
    if (!apps.length) return '';
    if (Date.now() - ts > CACHE_FRESH_MS) return '';
    const lines = apps
        .slice(0, maxApps)
        .map((a) => `${a.appName}（${fmtTime(a.lastUsed)}）`);
    return `你最近打开过：${lines.join('、')}`;
}
