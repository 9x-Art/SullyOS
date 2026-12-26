/**
 * 「逛私藏馆」独立 API 配置 + 调用记录。
 *
 * 为什么需要独立 API：角色会自主、按间隔地来逛馆，每次都要花一次 LLM 调用。
 * 走聊天主 API 会跟用户正在进行的对话抢配额，半夜触发时更难排查是谁把额度吃了。
 * 独立 API + 独立调用记录，坏了一眼能看出是哪条线。同彼方（utils/vrWorld/vrApi.ts）的理由。
 *
 * 存储选型（跟彼方**有意分叉**）：
 *   彼方把这份配置放在 IndexedDB 的 vr_settings store 里。照抄需要在 db.ts 新增 store
 *   并升 DB 版本 —— 对「一份 API 配置 + 一段日志」来说代价过高，且升版本本身有风险。
 *   这里改用 localStorage，并提供 export/import 挂进 collectionStore 已经铺好的
 *   备份通道（见 db.ts 里 exportCollectionHallLocal 的用法），一样能随备份迁移。
 */

import type { APIConfig } from '../types';

export interface CollectionVisitApiCall {
    ts: number;
    charName?: string;
    /** 逛的哪个分馆 */
    wing?: string;
    model?: string;
    baseUrl?: string;
    ok: boolean;
    ms: number;
    error?: string;
}

const API_KEY = 'collection_visit_api';
const LOG_KEY = 'collection_visit_api_log';

/** 日志只留最近 50 条：这是对账用的，不是审计日志，留太多只会把 localStorage 撑大。 */
const LOG_LIMIT = 50;

/** 独立 API；null = 跟随聊天默认。 */
export function getCollectionVisitApi(): APIConfig | null {
    try {
        const raw = localStorage.getItem(API_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed as APIConfig : null;
    } catch {
        return null;
    }
}

export function setCollectionVisitApi(cfg: APIConfig | null): void {
    try {
        if (!cfg || !cfg.baseUrl) localStorage.removeItem(API_KEY);
        else localStorage.setItem(API_KEY, JSON.stringify(cfg));
        window.dispatchEvent(new CustomEvent('collection-visit-api-changed'));
    } catch { /* ignore */ }
}

export function getCollectionVisitApiLog(): CollectionVisitApiCall[] {
    try {
        const raw = localStorage.getItem(LOG_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export function logCollectionVisitApiCall(entry: CollectionVisitApiCall): void {
    try {
        const next = [...getCollectionVisitApiLog(), entry].slice(-LOG_LIMIT);
        localStorage.setItem(LOG_KEY, JSON.stringify(next));
        window.dispatchEvent(new CustomEvent('collection-visit-api-log'));
    } catch { /* ignore */ }
}

export function clearCollectionVisitApiLog(): void {
    try {
        localStorage.removeItem(LOG_KEY);
        window.dispatchEvent(new CustomEvent('collection-visit-api-log'));
    } catch { /* ignore */ }
}

/** 备份导出：跟 collectionStore.exportCollectionHallLocal 同形状，交给同一条备份通道。 */
export function exportCollectionVisitLocal(): Record<string, string> | undefined {
    try {
        const out: Record<string, string> = {};
        const api = localStorage.getItem(API_KEY);
        const log = localStorage.getItem(LOG_KEY);
        if (api != null) out[API_KEY] = api;
        if (log != null) out[LOG_KEY] = log;
        return Object.keys(out).length > 0 ? out : undefined;
    } catch {
        return undefined;
    }
}

export function importCollectionVisitLocal(data: Record<string, string> | null | undefined): void {
    if (!data || typeof data !== 'object') return;
    try {
        for (const key of [API_KEY, LOG_KEY]) {
            const raw = data[key];
            if (typeof raw === 'string') localStorage.setItem(key, raw);
        }
    } catch {
        // 备份数据坏了不该阻断其他项恢复
    }
}
