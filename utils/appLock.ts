/**
 * 应用锁 —— 从上游 #986 空间管家摘取的最小版本（本地无应用锁体系，做空实现）。
 *
 * 上游 appLock.ts(280行) 是一整套 App 锁机制（锁定/解锁/到期/通知，依赖 appLockParse）。
 * 本地 fork 没有这个概念。空间管家只用它来判断「跳过已锁定的 App」，空实现让这段
 * 保护逻辑暂时不生效，不影响图片清理主功能。以后本地要上应用锁再对齐上游。
 */

export interface AppLock {
    appId: string;
    /** 锁到期时间戳（空间管家 pictureLocked 读取，空实现下恒无锁）。 */
    until: number;
    /** 锁定类型：chat=某段私聊 / app=某个 App。 */
    kind: 'chat' | 'app' | 'category' | string;
    /** 锁定目标 id（角色 id 或 AppID）。 */
    targetId: string;
    /** 上锁角色 / 备注（3D 家园锁屏页展示）。 */
    byCharId?: string;
    note?: string;
    [key: string]: unknown;
}

/** 读当前生效的应用锁 —— 本地无应用锁，恒为空。 */
export const readAppLocks = (): AppLock[] => [];

/** React hook：订阅应用锁 —— 本地无应用锁，恒为空数组。 */
export const useAppLocks = (): AppLock[] => [];

// ── 3D 家园（P1）最小兼容导出：本地 appLock 为精简版，以下保持签名、安全降级 ──
export type AppLockKind = 'app' | 'chat' | 'category';
export type AppLockExecResult =
    | { status: 'applied'; op: 'lock' | 'unlock'; notice: string }
    | { status: 'skipped'; reason: string };
export const activeAppLocks = (_locks: AppLock[], _now: number): AppLock[] => [];
export const findAppLock = (_locks: AppLock[], _kind: AppLockKind, _targetId: string, _now: number): AppLock | null => null;
export const appLockTargetLabel = (lock: AppLock, _ctx?: unknown): string =>
    lock.kind === 'chat' ? `会话 ${lock.targetId}` : `应用 ${lock.targetId}`;
