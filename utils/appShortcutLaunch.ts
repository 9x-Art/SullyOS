/**
 * App 快捷入口跳转（生活记录独立 App 移植适配，2026-12-15）。
 * 上游依赖 utils/navigationShortcuts（通知/桌面组件点开 App 时带 intent），本地无此机制，
 * 这里内联最小 NavigationShortcut 类型 + 完整 hook 行为，让照搬的 LifeRecordApp 零改动编译。
 * 目前没有生产端 request()，但保留完整能力，将来接通知/桌面组件直接调 appShortcutLaunch.request。
 */
import { useEffect, useRef } from 'react';
import type { AppID } from '../types';

export interface NavigationShortcut {
    appId: AppID;
    entryId?: string;
    [key: string]: any;
}

let pending: NavigationShortcut | null = null;
const listeners = new Map<AppID, () => void>();

export const appShortcutLaunch = {
    request(intent: NavigationShortcut) {
        pending = intent;
        listeners.get(intent.appId)?.();
    },
    consume(appId: AppID) {
        if (pending?.appId !== appId) return null;
        const intent = pending;
        pending = null;
        return intent;
    },
};

/** Consume once, including StrictMode; repeated shortcuts reach an already open App. */
export function useAppShortcut(
    appId: AppID,
    onLaunch: (intent: NavigationShortcut, isCurrent: () => boolean) => void,
) {
    const latest = useRef(onLaunch);
    latest.current = onLaunch;
    const generation = useRef(0);
    const mounted = useRef(false);
    useEffect(() => {
        mounted.current = true;
        const apply = () => {
            const intent = appShortcutLaunch.consume(appId);
            if (intent) {
                const current = ++generation.current;
                latest.current(intent, () => mounted.current && current === generation.current);
            }
        };
        listeners.set(appId, apply);
        apply();
        return () => {
            mounted.current = false;
            if (listeners.get(appId) === apply) listeners.delete(appId);
        };
    }, [appId]);
}
