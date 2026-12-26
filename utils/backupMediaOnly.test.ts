/**
 * #949：媒体补图包不能误清本机文字数据。
 * 老包没写 mode，或包里误带了过期的 characters 字段，都必须按「只补媒体」处理。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { DB, openDB } from './db';
import { isMediaOnlyBackup } from './backupFormat';

async function seedStore(name: string, records: any[]): Promise<void> {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(name, 'readwrite');
        const store = tx.objectStore(name);
        store.clear();
        for (const record of records) store.put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

beforeEach(async () => {
    await seedStore('characters', []);
    await seedStore('messages', []);
});

describe('isMediaOnlyBackup', () => {
    it('认得显式 mode、无 mode 的老补图包，且不把整档误判成媒体包', () => {
        expect(isMediaOnlyBackup({ collaborationBackupMode: 'media_only', characters: [], mediaAssets: [] })).toBe(true);
        expect(isMediaOnlyBackup({ characters: undefined, mediaAssets: [] })).toBe(true);
        expect(isMediaOnlyBackup({})).toBe(false);
        expect(isMediaOnlyBackup({ characters: [] })).toBe(false);
        expect(isMediaOnlyBackup({ collaborationBackupMode: 'full', mediaAssets: [] })).toBe(false);
    });
});

describe('媒体补图导入不误清', () => {
    it('带过期 characters 字段的媒体包只换头像，不覆盖文字角色和聊天记录', async () => {
        await seedStore('characters', [{ id: 'c1', name: 'Alice', bio: 'text-bio', avatar: 'old-avatar' }]);
        await seedStore('messages', [{ id: 1, charId: 'c1', type: 'text', content: '本机原文' }]);

        const patch = {
            collaborationBackupMode: 'media_only' as const,
            characters: [], // 过期字段：绝不能据此清空角色文字
            mediaAssets: [{ charId: 'c1', avatar: 'new-avatar', backgrounds: {} }],
            messages: [{ id: 2, charId: 'c1', type: 'image', content: '补进来的图片' }],
        };
        expect(isMediaOnlyBackup(patch)).toBe(true);

        await DB.importFullData(patch as any);

        const chars = await DB.getRawStoreData('characters');
        expect(chars).toHaveLength(1);
        expect(chars[0].name).toBe('Alice');
        expect(chars[0].bio).toBe('text-bio');
        expect(chars[0].avatar).toBe('new-avatar');

        const messages = (await DB.getRawStoreData('messages')).sort((a: any, b: any) => a.id - b.id);
        expect(messages.map((m: any) => m.id)).toEqual([1, 2]);
        expect(messages[0].content).toBe('本机原文');
        expect(messages[1].type).toBe('image');
    });
});
