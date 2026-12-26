/**
 * utils/regexEngine.ts
 * 正则系统 —— 对齐 ai-virtual-phone 的输入/输出正则能力，适配 SullyOS。
 *
 * - 输入正则（placement=1）：在提示词条目注入前应用（改写发给模型的文本）
 * - 输出正则（placement=2）：在模型回复生成后应用（改写展示/落库的文本）
 *
 * 规则结构对齐 SillyTavern / ai-virtual-phone 的 find/replace 模型：
 * find_regex → replace_string（支持 $1 捕获组引用）
 * trim_strings：命中时先从文本里剔除（如 [System Note: ...] 噪音）
 *
 * 默认无规则 → 行为与现状完全一致（零侵入）。
 */
export type RegexPlacement = 1 | 2;

export interface RegexRule {
    id: string;
    name?: string;
    /** 正则表达式（find） */
    find: string;
    /** 替换模板（支持 $1/$2 捕获组） */
    replace: string;
    /** 命中即剔除的字符串（先于 find/replace 应用） */
    trimStrings?: string[];
    /** 1=输入（注入前） 2=输出（生成后） */
    placement: RegexPlacement;
    enabled: boolean;
}

/** 校验正则表达式合法性；非法返回 null（跳过该规则） */
export function compileRegex(find: string): RegExp | null {
    if (!find || !find.trim()) return null;
    try {
        // 支持 /pattern/flags 语法（SillyTavern 风格），否则当纯正则字符串
        const match = find.trim().match(/^\/(.*)\/([gimsuy]*)$/);
        if (match) return new RegExp(match[1], match[2]);
        return new RegExp(find, 'g');
    } catch {
        return null;
    }
}

/** 应用 trim_strings：命中片段剔除（连同其后随空白；前面的空格保留，避免误伤相邻词） */
function applyTrimStrings(text: string, trimStrings: string[] | undefined): string {
    if (!trimStrings || trimStrings.length === 0) return text;
    let result = text;
    for (const ts of trimStrings) {
        if (!ts) continue;
        result = result
            .replace(new RegExp(`${escapeRegExp(ts)}\\s*`, 'g'), '')
            .replace(/\n{3,}/g, '\n\n');
    }
    return result;
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 应用单条规则；返回 null 表示规则非法/无匹配（文本不变） */
export function applyRegexRule(rule: RegexRule, text: string): string {
    if (!rule.enabled) return text;
    const trimmed = applyTrimStrings(text, rule.trimStrings);
    const regex = compileRegex(rule.find);
    if (!regex) return trimmed;
    try {
        return trimmed.replace(regex, rule.replace);
    } catch {
        return trimmed;
    }
}

/** 按序应用一批规则（同 placement）；规则为空时原样返回（零侵入） */
export function applyRegexRules(
    text: string,
    rules: RegexRule[] | undefined,
    placement: RegexPlacement,
): string {
    if (!text || !rules || rules.length === 0) return text;
    const active = rules.filter(r => r.enabled && r.placement === placement);
    if (active.length === 0) return text;
    let result = text;
    for (const rule of active) {
        result = applyRegexRule(rule, result);
    }
    return result;
}

/** 便捷：输入正则 */
export function applyInputRegex(text: string, rules?: RegexRule[]): string {
    return applyRegexRules(text, rules, 1);
}

/** 便捷：输出正则 */
export function applyOutputRegex(text: string, rules?: RegexRule[]): string {
    return applyRegexRules(text, rules, 2);
}

/** 测试单条规则（返回是否匹配 + 替换结果），供调试面板使用 */
export function testRegexRule(rule: RegexRule, text: string): { matched: boolean; result: string } {
    const trimmed = applyTrimStrings(text, rule.trimStrings);
    const regex = compileRegex(rule.find);
    if (!regex) return { matched: false, result: text };
    const matched = regex.test(trimmed);
    regex.lastIndex = 0;
    if (!matched) return { matched: false, result: trimmed };
    try {
        return { matched: true, result: trimmed.replace(regex, rule.replace) };
    } catch {
        return { matched: true, result: trimmed };
    }
}
