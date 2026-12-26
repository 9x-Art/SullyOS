/**
 * 番外收藏缺表回归（2026-11-15）。
 *
 * 真实故障：手机上早已存在 v75 的库，之后「拾光番外书架」加表却没涨版本号 →
 * onupgradeneeded 不再触发 → fanwai_stories 永远不存在，收藏必报
 * 「缺少 fanwai_stories 表」，重启 App 也没用。
 *
 * 这里造两个真实形态的老库来锁修复：
 *   1. 版本恰好等于旧版本号、没有番外表（最常见）
 *   2. 版本比当前 build 还高、没有番外表（VersionError 回退路径 + ensureStore 自愈）
 */
import { describe, it, expect } from 'vitest';
import type { FanwaiStory } from '../types';

const DB_NAME = 'AetherOS_Data';

/** 造一个只含部分 store 的「老库」，模拟用户手机上已有的数据库。 */
function createLegacyDb(version: number, stores: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, version);
        req.onupgradeneeded = () => {
            const db = req.result;
            for (const name of stores) {
                if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id' });
            }
        };
        req.onsuccess = () => { req.result.close(); resolve(); };
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(new Error('blocked while creating legacy db'));
    });
}

function makeStory(id: string): FanwaiStory {
    return {
        id,
        charId: 'c1',
        charName: '程雨诺',
        style: 'healing',
        wordCount: 1000,
        pov: 'third',
        worldSetting: '',
        content: '雨水打在铁皮棚上。',
        createdAt: Date.now(),
    } as FanwaiStory;
}

describe('番外收藏：老库缺 fanwai_stories 表也能存进去', () => {
    it('老库（v75 无番外表）→ 首次收藏就地补表成功，且能读回', async () => {
        await createLegacyDb(75, ['characters', 'messages']);
        // 动态 import：确保老库先落地，db 模块再打开连接
        const { DB } = await import('./db');

        await expect(DB.saveFanwaiStory(makeStory('f-legacy-75'))).resolves.toBeUndefined();

        const all = await DB.getAllFanwaiStories();
        expect(all.map(s => s.id)).toContain('f-legacy-75');

        const diag = await DB.diagnoseFanwai();
        expect(diag.storeExists).toBe(true);
        expect(diag.count).toBeGreaterThanOrEqual(1);
    });

    it('库版本比当前 build 更高且缺表（VersionError 回退路径）→ ensureStore 仍能补表', async () => {
        const { DB } = await import('./db');
        await DB.deleteDB(); // 清掉上一条用例留下的库，重新造一个「未来版本」的库
        await createLegacyDb(999, ['characters', 'messages']);

        // 带 DB_VERSION 打开会抛 VersionError，走「不带版本号」回退 → 仍是 999、仍缺表，
        // 这时只有 ensureStore（版本+1 重开）能救。
        await expect(DB.saveFanwaiStory(makeStory('f-legacy-999'))).resolves.toBeUndefined();

        const all = await DB.getAllFanwaiStories();
        expect(all.map(s => s.id)).toContain('f-legacy-999');
        expect((await DB.diagnoseFanwai()).storeExists).toBe(true);
    });
});
