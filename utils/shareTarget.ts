// ── 系统分享面板入口（Android Share Target）──────────────────────
// 微博/小红书等 App 点「分享 → SullyOS」→ 原生 ShareTargetPlugin 暂存 EXTRA_TEXT
// → 聊天页轮询拉取（读后即清）→ 暂存 localStorage，等用户选好角色点「发给他」
// → 走现有 handleSendText 管线（自动吃到 weibo_card / xhs_card 解析）。
// 纯 JS 兜底：非 Capacitor 环境（网页版）registerPlugin 调用会 reject，静默忽略。

import { registerPlugin } from '@capacitor/core';

interface ShareTargetPluginIface {
    getSharedText(): Promise<{ text?: string | null }>;
}

const ShareTarget = registerPlugin<ShareTargetPluginIface>('ShareTarget');

const KEY = 'sullyos_pending_share';

/** 拉一次原生暂存的分享文本；有就落 localStorage 并广播 'pending-share' 事件。 */
export async function pollShareTarget(): Promise<boolean> {
    try {
        const { text } = await ShareTarget.getSharedText();
        if (text && text.trim()) {
            localStorage.setItem(KEY, text.trim());
            window.dispatchEvent(new CustomEvent('pending-share'));
            return true;
        }
    } catch {
        // 网页版 / 插件未注册：静默
    }
    return false;
}

/** 消费暂存的分享文本（读后即清）。 */
export function consumePendingShare(): string {
    const t = localStorage.getItem(KEY) || '';
    localStorage.removeItem(KEY);
    return t;
}

/** 只读不看删：返回暂存的分享文本（UI 展示用），不清除。 */
export function peekPendingShare(): string {
    return localStorage.getItem(KEY) || '';
}

export function hasPendingShare(): boolean {
    return !!localStorage.getItem(KEY);
}

export function clearPendingShare(): void {
    localStorage.removeItem(KEY);
}
