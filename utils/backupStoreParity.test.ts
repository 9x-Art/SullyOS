import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

/**
 * 备份完整性守卫：DB 里存用户数据的 store 必须在「导出白名单 + 纯文字映射 + 主 switch」
 * 三处同时登记，导入端也要有恢复段。历史上多次漏登（番外/黑话/情侣空间/帷境/约会照片…），
 * 导致备份看似成功、实则少了几张表。这组测试锁住补漏成果，防止再犯。
 */
const MUST_BACKUP_STORES = [
    'fanwai_stories', 'slang_dict', 'couple_spaces', 'wj_works', 'date_photos', 'pixel_home_assets',
    'tavern_sessions', 'tavern_messages',
];

describe('备份 store 完整性（导出/导入 parity）', () => {
    const os = read('context/OSContext.tsx');
    const types = read('types.ts');
    const rescue = read('utils/databaseRescueExport.ts');

    it.each(MUST_BACKUP_STORES)('%s 必须在导出白名单 allStores 里', (store) => {
        // 白名单段（3632 起）里应出现该 store 字符串
        const whitelist = os.slice(os.indexOf('const allStores'), os.indexOf('if (mode === \'full\')'));
        expect(whitelist).toContain(`'${store}'`);
    });

    it.each(MUST_BACKUP_STORES)('%s 必须在 textOnlyFieldByStore 映射里', (store) => {
        const mapping = os.slice(os.indexOf('const textOnlyFieldByStore'), os.indexOf('const prewrittenStores'));
        expect(mapping).toContain(`${store}:`);
    });

    it.each(MUST_BACKUP_STORES)('%s 必须在主 switch 的 backupData 映射里', (store) => {
        expect(os).toContain(`case '${store}':`);
    });

    it.each(MUST_BACKUP_STORES)('%s 必须在 FullBackupData 类型里有字段', (store) => {
        // 字段名映射（store → 备份字段名）
        const fieldMap: Record<string, string> = {
            fanwai_stories: 'fanwaiStories', slang_dict: 'slangDict', couple_spaces: 'coupleSpaces',
            wj_works: 'wjWorks', date_photos: 'datePhotos', pixel_home_assets: 'pixelHomeAssets',
            tavern_sessions: 'tavernSessions', tavern_messages: 'tavernMessages',
        };
        expect(types).toContain(`${fieldMap[store]}?:`);
    });

    it.each(MUST_BACKUP_STORES)('%s 必须在急救导出映射里（急救包也要完整）', (store) => {
        expect(rescue).toContain(`${store}:`);
    });

    it('导入端 importFullData 必须恢复所有补漏 store（两端 parity）', () => {
        const db = read('utils/db.ts');
        for (const store of MUST_BACKUP_STORES) {
            // 恢复段用 clearAndAdd(STORE_XXX 或字符串；汇总判断段用 data.xxx !== undefined
            expect(db).toContain(`data.${store.replace(/_([a-z])/g, (_, c) => c.toUpperCase())} !== undefined`);
        }
    });
});
