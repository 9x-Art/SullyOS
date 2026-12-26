/**
 * utils/macroEngine.ts
 * 统一宏引擎 —— 把世界书里局部的 expandWorldbookMacros 提升为全局可用的宏展开器。
 *
 * 与 ai-virtual-phone 的 MacroEngine 对齐，但适配 SullyOS 的数据源：
 * - 内置宏：{{char}} / {{user}}（大小写不敏感，兼容世界书既有展开）
 * - 动态宏：组装器/调用方通过 set() 注入任意键值或函数宏
 *   （如 {{timeContext}}/{{memoryBank}}/{{chatBehaviorRules}}…）
 * - 迭代展开：支持宏内嵌宏（最多 10 轮防死循环）
 * - postProcessTrim：宏展开为空时清理多余空行/空白段
 */

/** 展开后内容为空时置为哨兵，供 postProcessTrim 删除整段 */
const TRIM_SENTINEL = '\x00TRIM\x00';

type MacroValue = string | (() => string);

export class MacroEngine {
    charName: string;
    userName: string;
    /** 动态宏注册表（key 大小写不敏感） */
    private macros: Map<string, MacroValue> = new Map();
    /** 最后一条用户消息 / 角色消息 / 当前输入（部分模板用到） */
    lastUserMessage = '';
    lastCharMessage = '';
    currentInput = '';
    /** 角色时间上下文（供 {{timeContext}} 等时间宏） */
    timeContext = '';

    constructor(charName: string, userName: string) {
        this.charName = charName;
        this.userName = userName;
    }

    /** 注册动态宏。函数宏在每次展开时惰性求值，适合「每轮都变」的内容。 */
    set(key: string, value: MacroValue): this {
        this.macros.set(key.trim().toLowerCase(), value);
        return this;
    }

    /** 批量注册 */
    setAll(values: Record<string, MacroValue>): this {
        for (const [key, value] of Object.entries(values)) {
            this.set(key, value);
        }
        return this;
    }

    has(key: string): boolean {
        return this.macros.has(key.trim().toLowerCase());
    }

    /** 展开文本中的全部宏（迭代，支持嵌套） */
    expand(text: string): string {
        if (!text || !text.includes('{{')) return text;
        let result = text;
        for (let i = 0; i < 10; i += 1) {
            const expanded = this.expandOnce(result);
            if (expanded === result) break;
            result = expanded;
        }
        return result;
    }

    private expandOnce(text: string): string {
        return text.replace(/\{\{\s*([\p{L}\p{N}_\-]+)\s*\}\}/gu, (match, rawKey: string) => {
            const key = rawKey.trim().toLowerCase();
            // 内置宏：{{char}} / {{user}}
            if (key === 'char') return this.charName;
            if (key === 'user') return this.userName;
            const macro = this.macros.get(key);
            if (macro === undefined) return match;
            const value = typeof macro === 'function' ? macro() : macro;
            // 空字符串 → 哨兵（让 postProcessTrim 能识别并删除空段）
            if (value === '') return TRIM_SENTINEL;
            return value;
        });
    }
}

/** 纯函数式展开：无需实例化，适合一次性模板（保留世界书 expandWorldbookMacros 的兼容语义） */
export function expandMacros(
    text: string,
    values: Record<string, string>,
    charName = '',
    userName = '',
): string {
    let result = text;
    // 先替换动态值，再替换内置 char/user（保证 char/user 也可被覆盖）
    for (const [key, value] of Object.entries(values)) {
        result = result.replace(new RegExp(`\\{\\{\\s*${escapeRegExp(key)}\\s*\\}\\}`, 'giu'), value);
    }
    if (charName) result = result.replace(/{{\s*char\s*}}/gi, charName);
    if (userName) result = result.replace(/{{\s*user\s*}}/gi, userName);
    return result;
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 后处理裁剪：
 * - 宏展开为空产生的哨兵整行删除（连同其所在的换行）
 * - 行尾多余空白删除
 * 注意：
 * - 不做首尾 trim，也不压缩连续空行 —— 块与块之间的空行数由各块内容自带
 *   （逐字对齐 buildCoreContext，它保留 `\n\n\n` 等原始间距）。
 */
export function postProcessTrim(text: string): string {
    return text
        .replace(/\n\x00TRIM\x00\n/g, '\n')
        .replace(/^\x00TRIM\x00\n/g, '')
        .replace(/\n\x00TRIM\x00$/g, '')
        .replace(/\x00TRIM\x00/g, '')
        .replace(/[ \t]+\n/g, '\n');
}
