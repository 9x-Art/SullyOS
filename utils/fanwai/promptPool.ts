/**
 * 番外「指令随机池」+「生成草稿」的本地持久化。
 *
 * 与 FANWAI_FORM_LS_KEY 同级的纯 localStorage 数据（不占 DB_VERSION、不动备份六处）：
 *  - 随机池：用户一键收藏的好玩指令，随机模式可从中抽一条当本次可变指令；
 *  - 草稿：生成成功后实时落盘，退出再进来自动恢复，收藏或「新开一篇」后清空。
 */

export const FANWAI_PROMPT_POOL_LS_KEY = 'os_fanwai_prompt_pool_v1';
export const FANWAI_DRAFT_LS_KEY = 'os_fanwai_draft_v1';

const POOL_MAX = 60;
const POOL_ITEM_MAX = 2000;

function cleanInstruction(raw: string): string {
    return String(raw || '').trim().slice(0, POOL_ITEM_MAX);
}

/** 读取随机池（去空、去重、截断到上限）。 */
export function loadPromptPool(): string[] {
    try {
        const raw = localStorage.getItem(FANWAI_PROMPT_POOL_LS_KEY);
        if (!raw) return [];
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return [];
        const seen = new Set<string>();
        const out: string[] = [];
        for (const item of arr) {
            const text = cleanInstruction(typeof item === 'string' ? item : '');
            if (text && !seen.has(text)) {
                seen.add(text);
                out.push(text);
                if (out.length >= POOL_MAX) break;
            }
        }
        return out;
    } catch {
        return [];
    }
}

export function savePromptPool(pool: string[]): void {
    try {
        localStorage.setItem(FANWAI_PROMPT_POOL_LS_KEY, JSON.stringify(pool.slice(0, POOL_MAX)));
    } catch { /* ignore */ }
}

/** 一键存入一条指令；返回新池子与是否真的新增（重复/空不新增）。 */
export function addToPromptPool(pool: string[], instruction: string): { pool: string[]; added: boolean } {
    const text = cleanInstruction(instruction);
    if (!text || pool.includes(text)) return { pool, added: false };
    const next = [text, ...pool].slice(0, POOL_MAX);
    savePromptPool(next);
    return { pool: next, added: true };
}

/** 从随机池随机抽一条；空池返回空串。 */
export function pickFromPromptPool(pool: string[]): string {
    if (!pool.length) return '';
    return pool[Math.floor(Math.random() * pool.length)];
}

/** 从随机池删除一条。 */
export function removeFromPromptPool(pool: string[], instruction: string): string[] {
    const next = pool.filter(item => item !== instruction);
    savePromptPool(next);
    return next;
}

/**
 * 生成结果草稿。只存「结果态」，表单态（固定指令/可变指令/随机来源）走 FANWAI_FORM_LS_KEY。
 * charId 用于在切角色时避免把 A 的草稿恢复到 B 身上。
 */
export interface FanwaiDraft {
    charId: string;
    generated: string;
    segments: unknown[];
    generatedFormat: 'text' | 'html';
    generatedHtmlType?: string;
    collected: boolean;
    collectedStoryId: string | null;
    randomMode: boolean;
    memorySources: unknown[];
    memoryStatus: string | null;
    memoryReason: string;
    memoryContext: string;
    continueDigest: { digest?: string; digestUpTo?: number };
    lastTruncated: boolean;
    /** 互动模式恢复所需（若这篇是互动番外） */
    interactiveMode?: boolean;
    interactiveState?: unknown[];
    interactiveHistory?: unknown[];
    pendingChoices?: unknown[];
    defaultWordRange?: { min: number; max: number };
    savedAt: number;
}

export function loadFanwaiDraft(): FanwaiDraft | null {
    try {
        const raw = localStorage.getItem(FANWAI_DRAFT_LS_KEY);
        if (!raw) return null;
        const d = JSON.parse(raw) as FanwaiDraft;
        if (!d || typeof d.generated !== 'string' || !d.generated) return null;
        return d;
    } catch {
        return null;
    }
}

export function saveFanwaiDraft(draft: FanwaiDraft): void {
    try {
        localStorage.setItem(FANWAI_DRAFT_LS_KEY, JSON.stringify(draft));
    } catch { /* 超配额时忽略：草稿是增强，不阻断生成 */ }
}

export function clearFanwaiDraft(): void {
    try {
        localStorage.removeItem(FANWAI_DRAFT_LS_KEY);
    } catch { /* ignore */ }
}
