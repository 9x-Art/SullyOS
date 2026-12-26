/**
 * utils/tavernRegex.ts
 * 酒馆试点 App 专属的正则脚本管理（2026-12-20, P2-B）
 *
 * 复用现成的纯工具（regexEngine / sillyTavernRegex），但存储与状态完全隔离于主聊天的正则系统：
 *  - ST regex scripts 导入 → RegexRule[]（find/replace 文本替换模型）
 *  - 只取「输出正则」（placement=2，ST 的 AI Output）：在酒馆楼层展示前对文本做纯文本替换，
 *    替换后再过 parseTavernMarkup 拆卡片。绝不渲染 replacement 里的 HTML——安全底线。
 *  - 存 localStorage 键 sullyos_tavern_regex_v1（sullyos_ 前缀 → 自动进备份 eventNotifFlags）。
 *
 * 与主预设/正则管线的关系：不 import 任何主聊 UI 状态，不写 RegexRule 的全局配置，
 * 只在酒馆 App 内部读写自己的 localStorage 键。
 */
import type { RegexRule } from './regexEngine';
import { applyRegexRules } from './regexEngine';
import {
    parseSillyTavernRegex, importSillyTavernRegex, analyzeSillyTavernRegex,
} from './sillyTavernRegex';

export const TAVERN_REGEX_KEY = 'sullyos_tavern_regex_v1';

export function loadTavernRegex(): RegexRule[] {
    try {
        const raw = localStorage.getItem(TAVERN_REGEX_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function saveTavernRegex(rules: RegexRule[]): void {
    try {
        localStorage.setItem(TAVERN_REGEX_KEY, JSON.stringify(rules));
    } catch { /* 配额满：静默 */ }
}

/** 从 ST 正则 JSON 导入输出正则（placement=2），追加到现有规则后，去重（同 find+replace 不重复加）。 */
export function importTavernRegex(rawText: string, existing: RegexRule[], now = Date.now()): {
    rules: RegexRule[];
    info: { importable: number; skipped: number; total: number; added: number };
} {
    // 先用 analyze 拿到统计（会再 parse 一次，量小可接受），拿不到就按 0
    let info = { importable: 0, skipped: 0, total: 0 };
    try { info = analyzeSillyTavernRegex(rawText); } catch { /* 交给下面 parse 抛人话错误 */ }
    const imported = importSillyTavernRegex(rawText, now);
    // 只保留输出正则（placement=2）；输入正则在酒馆沙盒没有独立注入位，跳过
    const outputRules = imported.filter(r => r.placement === 2);
    // 统计口径改成酒馆自己的：importable = 真正能进酒馆的输出正则数，skipped = 其余
    info = { importable: outputRules.length, skipped: Math.max(0, info.total - outputRules.length), total: info.total };
    const seen = new Set(existing.map(r => `${r.find}\u0000${r.replace}`));
    let added = 0;
    const merged = [...existing];
    for (const rule of outputRules) {
        const sig = `${rule.find}\u0000${rule.replace}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        merged.push(rule);
        added += 1;
    }
    return { rules: merged, info: { ...info, added } };
}

/** 把输出正则应用到酒馆楼层文本（展示前调用；纯文本替换，不渲染 HTML）。 */
export function applyTavernOutputRegex(text: string, rules: RegexRule[]): string {
    return applyRegexRules(text, rules, 2);
}

/** 导出为 ST 兼容 JSON（数组，scriptName/findRegex/replaceString/placement=1 即 ST 的 AI Output）。 */
export function exportTavernRegex(rules: RegexRule[]): string {
    return JSON.stringify(rules.map(r => ({
        scriptName: r.name || '酒馆正则',
        findRegex: r.find,
        replaceString: r.replace,
        trimStrings: r.trimStrings || [],
        placement: 1, // ST: 1=AI Output
        disabled: !r.enabled,
    })), null, 2);
}

export { parseSillyTavernRegex };
