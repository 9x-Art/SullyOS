/**
 * DIY 贴纸表迁移回归（2026-12-18）。
 *
 * 吸取番外 fanwai_stories 缺表教训：新表必须涨 DB_VERSION，且 openDBEnsuring
 * 要在老库缺表时就地补建。这里造真实形态的老库锁住修复：
 *   1. v76 老库（无 custom_stickers）→ 首次存贴纸就地补表成功
 *   2. 库版本比当前 build 更高（VersionError 回退路径）→ ensureStore 仍能补表
 */
import { describe, it, expect } from 'vitest';
import type { CustomSticker } from '../types';

const DB_NAME = 'AetherOS_Data';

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

function makeSticker(id: string, ownerCharId: string, global: boolean): CustomSticker {
    return {
        id, name: '招手', mediaRef: 'blobref:test-' + id,
        ownerCharId, global, group: '日常', emotion: '招手',
        source: 'workshop', createdAt: Date.now(),
    };
}

describe('DIY 贴纸：老库缺 custom_stickers 表也能存进去', () => {
    it('v76 老库无贴纸表 → 首次存贴纸就地补表成功，且能读回', async () => {
        await createLegacyDb(76, ['characters', 'messages']);
        const { DB } = await import('./db');

        await expect(DB.saveCustomSticker(makeSticker('sk-legacy-76', 'c1', false))).resolves.toBeUndefined();

        const all = await DB.getAllCustomStickers();
        expect(all.map(s => s.id)).toContain('sk-legacy-76');
    });

    it('库版本比当前 build 更高且缺表（VersionError 回退路径）→ ensureStore 仍能补表', async () => {
        const { DB } = await import('./db');
        await DB.deleteDB();
        await createLegacyDb(999, ['characters', 'messages']);

        await expect(DB.saveCustomSticker(makeSticker('sk-legacy-999', 'c1', false))).resolves.toBeUndefined();

        const all = await DB.getAllCustomStickers();
        expect(all.map(s => s.id)).toContain('sk-legacy-999');
    });

    it('专属/通用过滤：专属贴纸只对 ownerCharId 可见，通用贴纸所有角色可见', async () => {
        const { DB } = await import('./db');
        await DB.deleteDB();

        await DB.saveCustomStickers([
            makeSticker('sk-own', 'c1', false),   // c1 专属
            makeSticker('sk-global', 'c2', true), // 通用
        ]);

        const forC1 = await DB.getCustomStickersForChar('c1');
        const idsC1 = forC1.map(s => s.id);
        expect(idsC1).toContain('sk-own');    // 自己的专属
        expect(idsC1).toContain('sk-global'); // 通用

        const forC3 = await DB.getCustomStickersForChar('c3');
        const idsC3 = forC3.map(s => s.id);
        expect(idsC3).not.toContain('sk-own'); // 别人的专属看不到
        expect(idsC3).toContain('sk-global');  // 通用仍可见
    });
});
