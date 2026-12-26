/**
 * 共振（蓝牙玩具 · 小怪兽 Ori）· 全局设置与调用日志
 *
 * 设计要点：
 * - 全局配置存 localStorage，随「设置 → 导出/导入备份」带走（toyLocal 段）。
 * - 角色级授权/安全词/自主/上限在 CharacterProfile.toyConfig（见 types.ts）。
 * - 调用日志也落这里，供「共振」App 面板显示最近 N 次，用来判断哪些角色真在用。
 * - 所有读写纯同步 + try/catch，任何异常都不能阻塞聊天主链路。
 */
import type { ToyCharacterConfig } from '../types';

export interface ToyGlobalSettings {
    /** 全局强度上限（0-100），默认 40 */
    levelCap: number;
    /** 主开关：关掉后所有工具调用都被拒（App 一键全停用它） */
    enabled: boolean;
    /** 连接偏好：设备名关键字过滤，缺省 'MonsterPub' */
    deviceNameHint: string;
}

export interface ToyCallLog {
    id: string;
    ts: number;
    charId?: string;
    charName?: string;
    tool: string;          // toy_vibrate / toy_stop / toy_status / manual
    level?: number;        // 实际写出的强度（已钳制）
    success: boolean;
    source?: 'model' | 'manual';  // 模型自主调用 or 用户手动点
    error?: string;
}

const TOY_SETTINGS_KEY = 'aetheros.toy.settings';
const TOY_LOG_KEY = 'aetheros.toy.calllog';
const TOY_LOG_MAX = 100;

export const DEFAULT_TOY_SETTINGS: Required<ToyGlobalSettings> = {
    levelCap: 40,
    enabled: true,
    deviceNameHint: 'MonsterPub',
};

export const clampToyLevel = (n: unknown): number => {
    const v = Math.round(Number(n) || 0);
    return Math.min(100, Math.max(0, v));
};

export const loadToySettings = (): Required<ToyGlobalSettings> => {
    try {
        const parsed = JSON.parse(localStorage.getItem(TOY_SETTINGS_KEY) || '{}');
        return {
            levelCap: clampToyLevel(parsed.levelCap ?? DEFAULT_TOY_SETTINGS.levelCap) || DEFAULT_TOY_SETTINGS.levelCap,
            enabled: parsed.enabled !== false,
            deviceNameHint: String(parsed.deviceNameHint || DEFAULT_TOY_SETTINGS.deviceNameHint),
        };
    } catch { return { ...DEFAULT_TOY_SETTINGS }; }
};

export const saveToySettings = (settings: Partial<ToyGlobalSettings>): void => {
    try {
        const next = { ...loadToySettings(), ...settings };
        next.levelCap = clampToyLevel(next.levelCap) || DEFAULT_TOY_SETTINGS.levelCap;
        localStorage.setItem(TOY_SETTINGS_KEY, JSON.stringify(next));
    } catch { /* ignore */ }
};

/** 该角色实际生效的上限：全局与角色级取较小值，角色未设则跟随全局。 */
export const effectiveLevelCap = (cfg?: ToyCharacterConfig | null): number => {
    const global = loadToySettings().levelCap;
    if (cfg?.levelCap == null) return global;
    return Math.min(global, clampToyLevel(cfg.levelCap));
};

/** 该角色是否被授权（主开关也必须开）。 */
export const isToyCharEnabled = (cfg?: ToyCharacterConfig | null): boolean =>
    loadToySettings().enabled && cfg?.enabled === true;

/** 追加一条调用日志（只留最近 TOY_LOG_MAX 条）。 */
export const appendToyLog = (entry: Omit<ToyCallLog, 'id' | 'ts'>): void => {
    try {
        const logs = loadToyLogs();
        logs.unshift({ id: `toy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, ts: Date.now(), ...entry });
        localStorage.setItem(TOY_LOG_KEY, JSON.stringify(logs.slice(0, TOY_LOG_MAX)));
    } catch { /* ignore */ }
};

export const loadToyLogs = (): ToyCallLog[] => {
    try {
        const parsed = JSON.parse(localStorage.getItem(TOY_LOG_KEY) || '[]');
        return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
};

export const clearToyLogs = (): void => {
    try { localStorage.removeItem(TOY_LOG_KEY); } catch { /* ignore */ }
};

// ── 备份导出/导入（随设置 → 导出/导入备份一起走） ──
export function exportToyLocal(): Record<string, string> | undefined {
    try {
        const out: Record<string, string> = {};
        const settings = localStorage.getItem(TOY_SETTINGS_KEY);
        const logs = localStorage.getItem(TOY_LOG_KEY);
        if (settings) out[TOY_SETTINGS_KEY] = settings;
        if (logs) out[TOY_LOG_KEY] = logs;
        return Object.keys(out).length ? out : undefined;
    } catch { return undefined; }
}

export function importToyLocal(data: Record<string, string> | null | undefined): void {
    if (!data || typeof data !== 'object') return;
    try {
        if (typeof data[TOY_SETTINGS_KEY] === 'string') localStorage.setItem(TOY_SETTINGS_KEY, data[TOY_SETTINGS_KEY]);
        if (typeof data[TOY_LOG_KEY] === 'string') localStorage.setItem(TOY_LOG_KEY, data[TOY_LOG_KEY]);
    } catch { /* ignore */ }
}
