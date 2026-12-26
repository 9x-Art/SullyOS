/**
 * utils/tavernPreset.ts
 * 酒馆试点 App 的「独立预设体系」解析器（2026-12-20, P2-A）
 *
 * 设计约束（用户明确 + 施工卡）：
 *  - 与主聊天的预设管线（promptAssembler / PresetConfig / sullyos_user_preset_v1 / parity 冻结）**完全隔离**。
 *    这里产出的是酒馆专属的轻量结构 TavernPreset，不 import presetTypes、不进 corePreset 冻结测试。
 *  - 支持两种 SillyTavern 预设 JSON：
 *    A) 新版（ST 1.9x / Chat Completion）：{ prompts: [{identifier,name,role,content,marker,system_prompt,
 *       injection_position,injection_depth,injection_order,enabled}], prompt_order:[{character_id,order:[...]}] }
 *    B) 老版：{ name, system_prompt, post_history_instructions, prompt_order:[{identifier,enabled}] }
 *      —— 与项目已有的 sillyTavernPreset.ts 同源，但这里不转 PresetConfig，只抽文本。
 *  - 按 ST 语义展开：
 *    · injection_position=0 (RELATIVE) 且非 marker 的条目 → 按 prompt_order 顺序拼进 system prompt（marker 槽位 chatHistory 等原位跳过）
 *    · injection_position=1 (ABSOLUTE/In-Chat) → 作为 depth 条目返回，交给引擎按 depth 插进楼层之间
 *    · 老版 system_prompt → 作为一条 RELATIVE system 条目
 *  - 宏：统一走 mapStMacros（复用 sillyTavernPreset.ts 的纯函数），{{char}}/{{user}} 保留给运行时。
 *
 * 参考格式来源（2026-12-20 web 交叉验证）：
 *  - ST Default.json + PromptManager.js（prompt_order character_id=100000=全局默认）
 *  - docs.sillytavern.app/prompt-manager：injection_position 0=RELATIVE / 1=ABSOLUTE，
 *    injection_depth 0=最后一条之后、1=最后一条之前；injection_order 越小越靠前，缺省 100。
 */

import { mapStMacros } from './sillyTavernPreset';

/** 展开后的一条提示词（酒馆专属，隔离于 PresetPromptEntry） */
export interface TavernPromptEntry {
    identifier: string;
    name: string;
    role: 'system' | 'user' | 'assistant';
    content: string;
    /** 0=RELATIVE 跟 prompt_order 走；1=ABSOLUTE 按 depth 插进历史 */
    injectionPosition: 0 | 1;
    /** 仅 ABSOLUTE 生效：0=最后一条之后，1=之前 */
    injectionDepth: number;
    /** 同 depth 内排序，越小越靠前 */
    injectionOrder: number;
    /** 是否为占位 marker（chatHistory 等，正文由运行时填，不发给模型） */
    marker: boolean;
    enabled: boolean;
}

/** 可持久化 / 导出的酒馆预设 */
export interface TavernPreset {
    id: string;
    name: string;
    /** 原始 JSON 文本（便于原样导出/再编辑） */
    rawJson: string;
    /** 是否当前启用（同一时刻只有一个生效，避免多预设叠加） */
    enabled: boolean;
    /** 解析出的条目（展开用） */
    prompts: TavernPromptEntry[];
    /** 解析时间 */
    importedAt: number;
    /** 源文件统计，供 UI 展示 */
    stats: {
        version: 'new' | 'legacy';
        totalEntries: number;
        depthEntries: number;
        jinjaTemplate: boolean;
        regexScriptCount: number;
    };
}

/** ST 新版 prompts[] 单项的宽松形态 */
interface STPromptRaw {
    identifier?: unknown;
    name?: unknown;
    role?: unknown;
    content?: unknown;
    system_prompt?: unknown;
    marker?: unknown;
    injection_position?: unknown;
    injection_depth?: unknown;
    injection_order?: unknown;
    enabled?: unknown;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const asStr = (v: unknown): string => (typeof v === 'string' ? v : '');
const asNum = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const asBool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback);

/** 从 prompt_order 里取「全局默认(character_id=100000 或缺失)」那组的顺序表。取不到则返回空（按 prompts 原序）。 */
function extractGlobalOrder(raw: unknown): Array<{ identifier: string; enabled: boolean }> {
    if (!Array.isArray(raw)) return [];
    // 结构 A：新版 [{character_id, order:[{identifier,enabled}]}]
    for (const group of raw) {
        if (!isObj(group)) continue;
        const cid = group.character_id;
        if (cid === 100000 || cid === undefined || cid === null) {
            const order = group.order;
            if (Array.isArray(order)) {
                return order
                    .filter(isObj)
                    .map(o => ({ identifier: asStr(o.identifier), enabled: asBool(o.enabled, true) }))
                    .filter(o => o.identifier);
            }
        }
    }
    // 结构 B：老版 [{identifier, enabled}]
    return raw
        .filter(isObj)
        .map(o => ({ identifier: asStr(o.identifier), enabled: asBool(o.enabled, true) }))
        .filter(o => o.identifier);
}

function normalizeRole(v: unknown): 'system' | 'user' | 'assistant' {
    return v === 'user' || v === 'assistant' ? v : 'system';
}

/**
 * 解析酒馆预设 JSON（容错：缺字段不抛，只在完全不是对象/没有可用条目时抛）。
 * @param rawText JSON 文本
 * @param id 预设 id（调用方生成；导入时用时间戳/随机数）
 */
export function parseTavernPreset(rawText: string, id: string, now = Date.now()): TavernPreset {
    let parsed: unknown;
    try {
        parsed = JSON.parse(rawText);
    } catch {
        throw new Error('不是合法的 JSON 文件');
    }
    if (!isObj(parsed)) throw new Error('预设文件根节点不是对象');

    const order = extractGlobalOrder(parsed.prompt_order);
    const orderMap = new Map(order.map(o => [o.identifier, o.enabled]));
    const orderIndex = new Map(order.map((o, i) => [o.identifier, i]));

    let version: 'new' | 'legacy' = 'new';
    let prompts: TavernPromptEntry[] = [];

    if (Array.isArray(parsed.prompts) && parsed.prompts.length > 0) {
        // ── 新版：prompts[] ──
        prompts = (parsed.prompts as unknown[])
            .filter(isObj)
            .map((p: STPromptRaw) => {
                const identifier = asStr(p.identifier);
                const position = asNum(p.injection_position, 0) === 1 ? 1 : 0;
                const marker = asBool(p.marker, false);
                // enabled 以 prompt_order 为准（若该 identifier 在 order 里），否则用条目自身 enabled
                const enabledByOrder = orderMap.has(identifier) ? orderMap.get(identifier)! : asBool(p.enabled, true);
                return {
                    identifier,
                    name: asStr(p.name) || identifier,
                    role: normalizeRole(p.role),
                    content: mapStMacros(asStr(p.content)),
                    injectionPosition: position,
                    injectionDepth: asNum(p.injection_depth, 4),
                    injectionOrder: asNum(p.injection_order, 100),
                    marker,
                    enabled: enabledByOrder,
                } as TavernPromptEntry;
            })
            .filter(p => Boolean(p.identifier));
        // 按 prompt_order 顺序排；不在 order 里的排末尾（RELATIVE 按原序稳定）
        prompts.sort((a, b) => {
            const ia = orderIndex.has(a.identifier) ? orderIndex.get(a.identifier)! : Number.MAX_SAFE_INTEGER;
            const ib = orderIndex.has(b.identifier) ? orderIndex.get(b.identifier)! : Number.MAX_SAFE_INTEGER;
            if (ia !== ib) return ia - ib;
            return 0;
        });
    } else {
        // ── 老版：顶层 system_prompt / post_history_instructions ──
        version = 'legacy';
        const systemPrompt = mapStMacros(asStr(parsed.system_prompt)).trim();
        const postHistory = mapStMacros(asStr(parsed.post_history_instructions)).trim();
        if (systemPrompt) {
            prompts.push({
                identifier: 'st_system_prompt', name: 'System Prompt', role: 'system', content: systemPrompt,
                injectionPosition: 0, injectionDepth: 4, injectionOrder: 0, marker: false,
                enabled: true,
            });
        }
        if (postHistory) {
            prompts.push({
                identifier: 'st_post_history', name: 'Post-History Instructions', role: 'system', content: postHistory,
                injectionPosition: 1, injectionDepth: 0, injectionOrder: 0, marker: false,
                enabled: orderMap.has('st_post_history') ? orderMap.get('st_post_history')! : true,
            });
        }
    }

    if (prompts.length === 0) {
        throw new Error('预设里没有找到可用的提示词条目（prompts / system_prompt 都为空）');
    }

    const name = asStr(parsed.name).trim() || (isObj(parsed.preset) ? asStr(parsed.preset.name) : '') || '未命名酒馆预设';
    return {
        id,
        name,
        rawJson: rawText,
        enabled: true,
        prompts,
        importedAt: now,
        stats: {
            version,
            totalEntries: prompts.length,
            depthEntries: prompts.filter(p => p.injectionPosition === 1 && !p.marker && p.enabled).length,
            jinjaTemplate: typeof parsed.jinja_template === 'string' && parsed.jinja_template.length > 0,
            regexScriptCount: Array.isArray(parsed.regex_scripts) ? parsed.regex_scripts.length : 0,
        },
    };
}

/**
 * 把预设展开成「进 system prompt 的文本」+「In-Chat 深度条目」两部分。
 * 供 tavernEngine 使用（保持引擎纯函数、不认识 TavernPreset 全貌）。
 */
export function expandTavernPreset(preset: TavernPreset | null | undefined): {
    systemText: string;
    depthEntries: Array<{ content: string; depth: number; order: number }>;
} {
    if (!preset || !preset.enabled) return { systemText: '', depthEntries: [] };
    const relative: string[] = [];
    const depth: Array<{ content: string; depth: number; order: number }> = [];
    for (const p of preset.prompts) {
        if (!p.enabled || p.marker || !p.content.trim()) continue;
        if (p.injectionPosition === 1) {
            depth.push({ content: p.content.trim(), depth: p.injectionDepth, order: p.injectionOrder });
        } else {
            relative.push(p.content.trim());
        }
    }
    depth.sort((a, b) => b.depth - a.depth || a.order - b.order);
    return { systemText: relative.join('\n\n'), depthEntries: depth };
}

/** localStorage 存取（键名 sullyos_ 前缀 → 自动进备份 eventNotifFlags + lsMirror 镜像） */
export const TAVERN_PRESETS_KEY = 'sullyos_tavern_presets_v1';

export function loadTavernPresets(): TavernPreset[] {
    try {
        const raw = localStorage.getItem(TAVERN_PRESETS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function saveTavernPresets(presets: TavernPreset[]): void {
    try {
        localStorage.setItem(TAVERN_PRESETS_KEY, JSON.stringify(presets));
    } catch {
        // 配额满等：静默失败，不阻塞聊天
    }
}

/** 取当前启用的预设（至多一个） */
export function activeTavernPreset(presets: TavernPreset[]): TavernPreset | null {
    return presets.find(p => p.enabled) || null;
}
