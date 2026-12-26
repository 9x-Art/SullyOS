/**
 * utils/regexStorage.ts
 * 正则规则持久化（localStorage）—— 与预设存储同层（纯配置，不动 IndexedDB）。
 */
import type { RegexRule } from './regexEngine';

const STORAGE_KEY = 'sullyos_regex_rules_v1';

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

export function saveRegexRules(rules: RegexRule[]): void {
    if (!canUseStorage()) return;
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(rules));
    } catch {
        // 静默
    }
}

export function loadRegexRules(): RegexRule[] {
    if (!canUseStorage()) return [];
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(r =>
            r && typeof r.find === 'string' && typeof r.replace === 'string' &&
            (r.placement === 1 || r.placement === 2),
        ) as RegexRule[];
    } catch {
        return [];
    }
}

export function clearRegexRules(): void {
    if (!canUseStorage()) return;
    try {
        localStorage.removeItem(STORAGE_KEY);
    } catch {
        // 忽略
    }
}
