/**
 * utils/sillyTavernRegex.ts
 * SillyTavern（酒馆）正则脚本导入器 —— 把酒馆的 Regex Scripts 转成 SullyOS 的 RegexRule。
 *
 * 酒馆正则脚本导出 JSON 典型结构（数组或 { scripts: [...] } 包裹）：
 * {
 *   "scriptName": "去口头禅",
 *   "findRegex": "嘿嘿",
 *   "replaceString": "",
 *   "trimStrings": ["[系统提示: ...]"],
 *   "placement": 1,        // ST 枚举：0=用户输入 1=AI输出 2=显示 3=Prompt 4=世界书 5=AN ...
 *   "disabled": false,
 *   "markdownOnly": false,
 *   ...
 * }
 *
 * 映射规则：
 * - placement 1（AI Output）→ SullyOS 输出正则（placement=2）
 * - placement 3（Prompt）  → SullyOS 输入正则（placement=1）
 * - placement 0（User Input）→ 近似映射到输入正则（SullyOS 无独立用户输入层，注释说明）
 * - 其余 placement（显示/世界书/作者注释等）→ 跳过（SullyOS 无对应层）
 * - 未填 placement → 默认按 AI Output（输出）处理（最常用）
 */
import type { RegexRule, RegexPlacement } from './regexEngine';

export interface SillyTavernRegexScript {
    name: string;
    find: string;
    replace: string;
    trimStrings: string[];
    /** ST 原始 placement 枚举 */
    stPlacement: number | null;
    disabled: boolean;
}

/** 解析酒馆正则脚本 JSON（兼容数组 / {scripts:[]} / {version,scripts:[]}） */
export function parseSillyTavernRegex(rawText: string): SillyTavernRegexScript[] {
    const parsed = JSON.parse(rawText) as unknown;
    let scripts: unknown[] = [];
    if (Array.isArray(parsed)) {
        scripts = parsed;
    } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.scripts)) scripts = obj.scripts;
        else if (Array.isArray(obj.regex_scripts)) scripts = obj.regex_scripts;
    }
    if (scripts.length === 0) {
        throw new Error('没有找到可导入的正则脚本（期望数组或 { scripts: [...] } 结构）');
    }

    const result: SillyTavernRegexScript[] = [];
    for (const raw of scripts) {
        if (!raw || typeof raw !== 'object') continue;
        const s = raw as Record<string, unknown>;
        const find = typeof s.findRegex === 'string' ? s.findRegex : '';
        if (!find.trim()) continue; // 空正则跳过
        result.push({
            name: typeof s.scriptName === 'string' && s.scriptName.trim() ? s.scriptName.trim() : find,
            find,
            replace: typeof s.replaceString === 'string' ? s.replaceString : '',
            trimStrings: Array.isArray(s.trimStrings)
                ? s.trimStrings.map(x => String(x).trim()).filter(Boolean)
                : [],
            stPlacement: typeof s.placement === 'number' ? s.placement : null,
            disabled: s.disabled === true,
        });
    }
    if (result.length === 0) {
        throw new Error('脚本里没有可导入的正则条目');
    }
    return result;
}

/**
 * ST placement → SullyOS placement。
 * 返回 null 表示该 placement 不适用（跳过）。
 */
export function mapStPlacement(stPlacement: number | null): RegexPlacement | null {
    // ST: 0=User Input 1=AI Output 3=Prompt；其余（显示/世界书/AN 等）跳过
    switch (stPlacement) {
        case 1:
            return 2; // AI 输出 → 输出正则
        case 3:
            return 1; // Prompt → 输入正则
        case 0:
            return 1; // 用户输入 → 近似输入正则
        case null:
            return 2; // 未填 → 默认输出
        default:
            return null; // 显示/世界书/作者注释等 → 跳过
    }
}

/** 一站式：酒馆正则 JSON → SullyOS RegexRule[]（可导入的 placement；跳过的不返回） */
export function importSillyTavernRegex(rawText: string, now = Date.now()): RegexRule[] {
    const scripts = parseSillyTavernRegex(rawText);
    const rules: RegexRule[] = [];
    let idx = 0;
    for (const script of scripts) {
        const placement = mapStPlacement(script.stPlacement);
        if (placement === null) continue; // 不适用层（显示/世界书等）跳过
        idx += 1;
        rules.push({
            id: `st_regex_${now}_${idx}`,
            name: script.name,
            find: script.find,
            replace: script.replace,
            trimStrings: script.trimStrings,
            placement,
            enabled: !script.disabled,
        });
    }
    return rules;
}

/** 统计导入信息（供 UI 提示：导入 N 条 / 跳过 M 条） */
export function analyzeSillyTavernRegex(rawText: string): { importable: number; skipped: number; total: number } {
    const scripts = parseSillyTavernRegex(rawText);
    let importable = 0;
    let skipped = 0;
    for (const script of scripts) {
        if (mapStPlacement(script.stPlacement) === null) skipped += 1;
        else importable += 1;
    }
    return { importable, skipped, total: scripts.length };
}
