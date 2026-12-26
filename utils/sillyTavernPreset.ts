/**
 * utils/sillyTavernPreset.ts
 * SillyTavern（酒馆）预设导入器 —— 把酒馆导出的预设 JSON 转成 SullyOS 的 PresetConfig。
 *
 * SillyTavern 预设（preset）JSON 典型结构：
 * {
 *   "name": "预设名",
 *   "system_prompt": "system 提示词（含 {{char}}/{{user}} 等宏）",
 *   "post_history_instructions": "历史之后的指令（≈ recency 钢印）",
 *   "prompt_order": [
 *     { "identifier": "char_description", "enabled": true },
 *     { "identifier": "world_info_before", "enabled": true },
 *     ...
 *   ],
 *   "regex_scripts": [...],   // ST 正则脚本（本版不导入）
 *   ...
 * }
 *
 * 映射策略（务实，不做做不到的事）：
 * 1. system_prompt → stable 段条目（st_system_prompt），ST 宏 → SullyOS 宏引擎兼容宏。
 * 2. post_history_instructions → recency 段条目（st_post_history），同上。
 * 3. prompt_order 里启用状态的已知条目 → 映射到 SullyOS 对应 marker 条目的开关
 *    （world_info_before/after → 世界书分区；memory → 记忆库；char_description → 角色身份）。
 *    未知/语义不对齐的条目（examples/impersonation/scenario 等）忽略，避免错位注入。
 * 4. ST 正则脚本（regex_scripts）与 Jinja 模板（jinja_template）本版不导入
 *    —— 依赖 ST 运行时能力，SullyOS 无等价物，静默跳过并记录。
 */
import type { PresetConfig, PresetPromptEntry, PromptSection, PromptOrderEntry } from './presetTypes';
import { PRESET_MARKERS } from './presetTypes';

export interface SillyTavernPreset {
    name: string;
    systemPrompt: string;
    postHistoryInstructions: string;
    promptOrder: Array<{ identifier: string; enabled: boolean }>;
    hasJinjaTemplate: boolean;
    regexScriptCount: number;
}

/** 解析 ST 预设 JSON 文本（容错：任意层级缺失都不抛） */
export function parseSillyTavernPreset(rawText: string): SillyTavernPreset {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') {
        throw new Error('不是受支持的 SillyTavern 预设：缺少对象结构');
    }
    const name = typeof parsed.name === 'string' ? parsed.name : '未命名预设';
    const systemPrompt = typeof parsed.system_prompt === 'string' ? parsed.system_prompt : '';
    const postHistoryInstructions =
        typeof parsed.post_history_instructions === 'string' ? parsed.post_history_instructions : '';
    const rawOrder = Array.isArray(parsed.prompt_order) ? parsed.prompt_order : [];
    const promptOrder = rawOrder
        .map(item => {
            if (!item || typeof item !== 'object') return null;
            const it = item as Record<string, unknown>;
            if (typeof it.identifier !== 'string') return null;
            return {
                identifier: it.identifier,
                enabled: it.enabled !== false,
            };
        })
        .filter((x): x is { identifier: string; enabled: boolean } => x !== null);
    return {
        name,
        systemPrompt,
        postHistoryInstructions,
        promptOrder,
        hasJinjaTemplate: typeof parsed.jinja_template === 'string' && parsed.jinja_template.length > 0,
        regexScriptCount: Array.isArray(parsed.regex_scripts) ? parsed.regex_scripts.length : 0,
    };
}

/**
 * ST 宏 → SullyOS 宏引擎兼容宏。
 * 支持的保留：{{char}}/{{user}}（两边一致）。
 * 转换：{{time}}/{{time.today}} 等时间宏 → {{timeContext}}（SullyOS 组装器注入）；
 *       {{random}}/{{#if}} 等 Jinja/随机宏 → 空串（SullyOS 无等价物，避免残留原文）。
 * 其余未知宏保留原样（组装器不认识会原样输出，用户可自行编辑）。
 */
export function mapStMacros(text: string): string {
    if (!text) return text;
    return text
        // {{time}} / {{time.today}} / {{time.timestamp}} 等 → {{timeContext}}
        .replace(/\{\{\s*time(?:\.[a-zA-Z_]+)?\s*\}\}/g, '{{timeContext}}')
        // {{random::...}} → 空
        .replace(/\{\{\s*random::[^}]*\}\}/gi, '')
        // {{#if ...}}...{{/if}} 块 → 空
        .replace(/\{\{\s*#if\b[\s\S]*?\{\{\s*\/if\s*\}\}/gi, '')
        // {{getvar::...}} / {{setvar::...}} / {{newline}} → 空 / 换行
        .replace(/\{\{\s*(?:getvar|setvar|varname)::[^}]*\}\}/gi, '')
        .replace(/\{\{\s*newline\s*\}\}/gi, '\n');
}

/** ST prompt identifier → SullyOS 预设 marker 条目 identifier（语义对齐才映射） */
const ST_TO_SULLY_MARKER: Record<string, string> = {
    char_description: PRESET_MARKERS.CHAR_IDENTITY,
    character: PRESET_MARKERS.CHAR_IDENTITY,
    persona: PRESET_MARKERS.CHAR_IDENTITY,
    world_info_before: PRESET_MARKERS.WORLDINFO_BEFORE,
    world_info_after: PRESET_MARKERS.WORLDINFO_AFTER,
    world_info: PRESET_MARKERS.WORLDINFO_AFTER,
    memory: PRESET_MARKERS.MEMORY_BANK,
    chat_history: PRESET_MARKERS.MEMORY_BANK,
    personality: PRESET_MARKERS.SELF_INSIGHTS,
    main_personality: PRESET_MARKERS.SELF_INSIGHTS,
};

/** ST 预设 → SullyOS PresetConfig（基于内置预设扩展：ST 内容作为覆盖/新增条目） */
export function convertSillyTavernPreset(
    st: SillyTavernPreset,
    basePreset: PresetConfig,
    now = Date.now(),
): PresetConfig {
    const entries: PresetPromptEntry[] = [];
    const order: PromptOrderEntry[] = [];
    let maxOrder = 0;

    // 1. system_prompt → stable 条目
    const mappedSystem = mapStMacros(st.systemPrompt).trim();
    if (mappedSystem) {
        entries.push({
            identifier: 'st_system_prompt',
            name: '▸ 酒馆 System Prompt',
            role: 'system',
            content: `\n\n${mappedSystem}`,
            tags: ['chat', 'text'],
            enabled: true,
            section: 'stable',
            order: 10000,
            injectionPosition: 0,
        });
        order.push({ identifier: 'st_system_prompt', enabled: true });
        maxOrder = 10000;
    }

    // 2. post_history_instructions → recency 条目
    const mappedPost = mapStMacros(st.postHistoryInstructions).trim();
    if (mappedPost) {
        entries.push({
            identifier: 'st_post_history',
            name: '▸ 酒馆历史后指令',
            role: 'system',
            content: `\n\n${mappedPost}`,
            tags: ['chat', 'text'],
            enabled: true,
            section: 'recency',
            order: 10000,
            injectionPosition: 0,
        });
        order.push({ identifier: 'st_post_history', enabled: true });
    }

    // 3. prompt_order 已知条目 → 映射到 SullyOS marker 条目的开关
    const mappedIds = new Set<string>();
    for (const item of st.promptOrder) {
        const target = ST_TO_SULLY_MARKER[item.identifier];
        if (!target) continue;
        mappedIds.add(target);
        // 更新 base 预设里对应 marker 条目的 enabled
        const idx = basePreset.prompts.findIndex(p => p.identifier === target);
        if (idx >= 0) {
            basePreset.prompts[idx] = { ...basePreset.prompts[idx], enabled: item.enabled };
        }
        const orderIdx = basePreset.promptOrder.findIndex(o => o.identifier === target);
        if (orderIdx >= 0) {
            basePreset.promptOrder[orderIdx] = { ...basePreset.promptOrder[orderIdx], enabled: item.enabled };
        }
    }

    // 4. 组装最终预设：基础条目（被 ST 启停覆盖）+ ST 新增条目
    const allEntries = [
        ...basePreset.prompts.filter(p => p.section !== 'recency'),
        ...entries.filter(e => e.section !== 'recency'),
        ...basePreset.prompts.filter(p => p.section === 'recency'),
        ...entries.filter(e => e.section === 'recency'),
    ];
    // 排序：stable/volatile 按 order；ST 条目排最后（order 10000+）
    const sortedEntries = allEntries.sort((a, b) => {
        const sectionRank = (s: PromptSection) => (s === 'stable' ? 0 : s === 'volatile' ? 1 : 2);
        if (sectionRank(a.section) !== sectionRank(b.section)) return sectionRank(a.section) - sectionRank(b.section);
        return a.order - b.order;
    });

    return {
        ...basePreset,
        id: `st_imported_${now}`,
        name: `${st.name}（酒馆导入）`,
        description: `从 SillyTavern 导入的预设（源：${st.name}）。基于内置预设扩展。`,
        builtIn: false,
        version: basePreset.version,
        createdAt: now,
        updatedAt: now,
        prompts: sortedEntries,
        promptOrder: [
            ...basePreset.promptOrder,
            ...order,
        ],
    };
}

/** 一站式：JSON 文本 → PresetConfig（便捷入口，供未来 UI 调用） */
export function importSillyTavernPreset(
    rawText: string,
    basePreset: PresetConfig,
    now = Date.now(),
): PresetConfig {
    const st = parseSillyTavernPreset(rawText);
    return convertSillyTavernPreset(st, basePreset, now);
}
