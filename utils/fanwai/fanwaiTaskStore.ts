// 全局「番外」后台生成/续写状态（2026-12-26）。
// 放在模块作用域而非 Chat / FanwaiGeneratePage 内部，这样：
//   1. 点「开始写 / 续写」后离开私聊、切到别的 App，生成照常跑，结果不会随组件卸载丢掉；
//   2. PhoneShell 里的全局指示条随处显示「正在写 / 已写好」，点一下深链回到私聊或拾光直接读。
// 形态对齐 personaSimStore / dreamSimStore：按角色各存一份，指示条只露一份（就绪优先）。
//
// 设计：薄 store + runner 托管。本地生成/续写链路重（固定/可变指令、随机池、草稿恢复、
// 记忆上下文 buildMemoryContext、取材回执、分段续写 appendSegment、剧情备忘 plotDigest、
// 截断状态、HTML 番外、resolveFanwaiApi 专属/主 API 兜底），不把执行体搬进 store 重写，
// 而是由调用方就地构造 runner 交给 store 在模块级执行 —— 本地逻辑零改动，回归面最小。
import { useSyncExternalStore } from 'react';

export type FanwaiTaskKind = 'generate' | 'continue';
export type FanwaiTaskSource = 'generator' | 'shelf';

/** runner 的返回：成功带回填 payload（消费方按 kind/source 自行解释），失败带原因。 */
export type FanwaiTaskResult<T = unknown> =
    | { ok: true; data: T }
    | { ok: false; reason?: string; errorMessage?: string };

export interface FanwaiTaskStartOpts<T = Record<string, unknown>> {
    charId: string;
    charName: string;
    kind: FanwaiTaskKind;
    /** generator = 生成页（深链回 Chat）；shelf = 拾光书架续写（深链回拾光）。 */
    source: FanwaiTaskSource;
    storyId?: string;
    runner: () => Promise<FanwaiTaskResult<T>>;
}

interface FanwaiTaskExtras {
    kind: FanwaiTaskKind;
    source: FanwaiTaskSource;
    storyId?: string;
}

export type FanwaiTaskEntry =
    | ({ status: 'loading'; charId: string; charName: string; startedAt: number } & FanwaiTaskExtras)
    | ({ status: 'ready'; charId: string; charName: string; startedAt: number; payload?: unknown } & FanwaiTaskExtras)
    | ({ status: 'error'; charId: string; charName: string; startedAt: number; reason?: string; errorMessage?: string } & FanwaiTaskExtras);

export type GlobalFanwaiState = (FanwaiTaskEntry & { deepLink?: boolean }) | { status: 'idle' };

const IDLE: { status: 'idle' } = { status: 'idle' };
const local = new Map<string, FanwaiTaskEntry>();
const tokens = new Map<string, number>(); // 同角色先后两次任务可能落在同一毫秒，用单调序号判当前任务
let seq = 0;
const listeners = new Set<() => void>();
let deepLinkCharId: string | null = null;
let snapshot: { byChar: Map<string, FanwaiTaskEntry>; featured: GlobalFanwaiState } | null = null;

const compute = (): { byChar: Map<string, FanwaiTaskEntry>; featured: GlobalFanwaiState } => {
    const all = [...local.values()];
    const linked = deepLinkCharId ? local.get(deepLinkCharId) : undefined;
    if (!linked) deepLinkCharId = null;
    const featured: GlobalFanwaiState = linked ? { ...linked, deepLink: true }
        : all.find(e => e.status === 'ready') ?? all.find(e => e.status === 'loading')
        ?? all.find(e => e.status === 'error') ?? IDLE;
    return { byChar: new Map(local), featured };
};

const snap = () => (snapshot ??= compute());
const invalidate = () => { snapshot = null; listeners.forEach(l => l()); };

const setEntry = (charId: string, entry: FanwaiTaskEntry) => {
    local.set(charId, entry);
    invalidate();
};

export const fanwaiTaskStore = {
    get: (): GlobalFanwaiState => snap().featured,
    getFor: (charId: string): FanwaiTaskEntry | { status: 'idle' } => snap().byChar.get(charId) ?? IDLE,
    getDeepLink: (): string | null => deepLinkCharId,

    /** 启动后台任务：同步落 loading，runner 完全脱离 React 组件生命周期执行。 */
    start: <T = Record<string, unknown>>(opts: FanwaiTaskStartOpts<T>): void => {
        const { charId, charName, kind, source, storyId, runner } = opts;
        const startedAt = Date.now();
        const token = ++seq;
        tokens.set(charId, token);
        const extras: FanwaiTaskExtras = { kind, source, storyId };
        setEntry(charId, { status: 'loading', charId, charName, startedAt, ...extras });
        const isCurrent = () => tokens.get(charId) === token;

        void (async () => {
            let result: FanwaiTaskResult<T>;
            try {
                result = await runner();
            } catch (e) {
                console.error('[Fanwai] Background task failed:', e);
                result = { ok: false, reason: 'api_error', errorMessage: e instanceof Error ? e.message : String(e) };
            }
            if (!isCurrent()) return; // 期间用户为同角色另起任务，旧结果作废
            if (result.ok) {
                setEntry(charId, {
                    status: 'ready', charId, charName, startedAt,
                    payload: result.data,
                    ...extras,
                });
            } else {
                setEntry(charId, {
                    status: 'error', charId, charName, startedAt,
                    reason: result.reason,
                    errorMessage: result.errorMessage,
                    ...extras,
                });
            }
        })();
    },

    /** 页面打开时取走已完成（或失败）的那份；loading 不取，仍在后台跑。 */
    consume: (charId: string): FanwaiTaskEntry | null => {
        const entry = local.get(charId);
        if (!entry || entry.status === 'loading') return null;
        local.delete(charId);
        tokens.delete(charId);
        if (deepLinkCharId === charId) deepLinkCharId = null;
        invalidate();
        return entry;
    },
    clear: (charId: string) => {
        tokens.delete(charId);
        if (local.delete(charId)) invalidate();
        if (deepLinkCharId === charId) { deepLinkCharId = null; invalidate(); }
    },
    requestOpen: (charId: string) => {
        if (local.has(charId)) { deepLinkCharId = charId; invalidate(); }
    },
    clearDeepLink: () => {
        if (deepLinkCharId) { deepLinkCharId = null; invalidate(); }
    },
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
};

export function useFanwaiTask(): GlobalFanwaiState {
    return useSyncExternalStore(fanwaiTaskStore.subscribe, fanwaiTaskStore.get, fanwaiTaskStore.get);
}

export function useFanwaiTaskDeepLink(): string | null {
    return useSyncExternalStore(fanwaiTaskStore.subscribe, fanwaiTaskStore.getDeepLink, fanwaiTaskStore.getDeepLink);
}
