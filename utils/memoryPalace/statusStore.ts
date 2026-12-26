/**
 * 记忆状态灯的数据层（2026-11-14，T2-P1）。
 *
 * 之前的痛点：记忆召回失败（embedding 未配置 / 网络异常 / 索引为空）在
 * `injectMemoryPalace` 与 `retrieveMemories` 里被 `console.warn` 静默吞掉，
 * 用户在聊天里完全无感，只有打开控制台才知道"角色其实没带记忆"。
 *
 * 这里维护一个进程内的「最近一次召回状态」映射（按 charId），由主聊链路
 * `injectMemoryPalace` 与各旁路 `buildMemoryContext` 写入；UI（记忆宫殿 App）
 * 订阅它渲染一盏状态灯（已召回 / 未启用 / 召回失败 + 原因）。
 *
 * 故意做成纯内存、不落库——它描述的是"最近一次运行结果"，不是角色资产。
 */

export type MemoryStatus = 'ok' | 'empty' | 'skipped' | 'error';

export interface MemoryStatusEntry {
    status: MemoryStatus;
    /** skipped / error 时说明为什么没拿到记忆 */
    reason?: string;
    /** 本次注入的召回字符数（ok 时有意义） */
    chars: number;
    /** 写入时间戳 */
    ts: number;
    /** 来源入口，仅用于排查 */
    entryPoint?: string;
}

const lastByChar = new Map<string, MemoryStatusEntry>();
const listeners = new Set<() => void>();

export function reportMemoryStatus(charId: string, entry: MemoryStatusEntry): void {
    if (!charId) return;
    lastByChar.set(charId, entry);
    listeners.forEach((l) => l());
}

export function getMemoryStatus(charId: string): MemoryStatusEntry | undefined {
    return charId ? lastByChar.get(charId) : undefined;
}

export function subscribeMemoryStatus(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
