/**
 * utils/presetStorage.ts
 * 用户预设持久化（localStorage）—— 轻量方案，不动 IndexedDB 版本。
 *
 * 预设是纯配置数据（文本 + 开关），体积小，放 localStorage 合理：
 * - 不参与备份导出/导入（与角色/消息等业务数据分离）
 * - 读写在毫秒级，无异步依赖
 */
import type { PresetConfig } from './presetTypes';

const STORAGE_KEY = 'sullyos_user_preset_v1';

/** 存储守卫：IndexedDB/localStorage 不可用（隐私模式）时返回 null */
function canUseStorage(): boolean {
    try {
        if (typeof localStorage === 'undefined') return false;
        const probe = '__sullyos_probe__';
        localStorage.setItem(probe, '1');
        localStorage.removeItem(probe);
        return true;
    } catch {
        return false;
    }
}

/** 保存用户预设（null = 清除，回退内置预设） */
export function saveUserPreset(preset: PresetConfig | null): void {
    if (!canUseStorage()) return;
    try {
        if (!preset) {
            localStorage.removeItem(STORAGE_KEY);
            return;
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(preset));
    } catch {
        // 配额满/序列化失败：静默（预设不是关键数据）
    }
}

/** 读取用户预设；无/损坏/非预期结构时返回 null */
export function loadUserPreset(): PresetConfig | null {
    if (!canUseStorage()) return null;
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<PresetConfig>;
        if (!isValidPreset(parsed)) {
            localStorage.removeItem(STORAGE_KEY);
            return null;
        }
        return parsed as PresetConfig;
    } catch {
        return null;
    }
}

/** 清除用户预设（回退内置） */
export function clearUserPreset(): void {
    if (!canUseStorage()) return;
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch {
        // 忽略
    }
}

/** 结构校验：id + prompts 数组 + 至少包含可识别的条目结构 */
function isValidPreset(p: Partial<PresetConfig> | null | undefined): p is PresetConfig {
    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string') return false;
    if (!Array.isArray(p.prompts) || p.prompts.length === 0) return false;
    return p.prompts.every(entry =>
        entry &&
        typeof entry.identifier === 'string' &&
        typeof entry.name === 'string' &&
        typeof entry.content === 'string' &&
        typeof entry.section === 'string' &&
        typeof entry.enabled === 'boolean',
    );
}

/** 当前生效预设：用户预设优先，无则内置 */
export function resolveActivePreset(getBuiltin: () => PresetConfig): PresetConfig {
    return loadUserPreset() ?? getBuiltin();
}
