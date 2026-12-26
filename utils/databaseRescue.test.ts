// 数据库抢救导出：node 环境可测的纯逻辑部分。
// IDB 相关（openExistingDatabaseRaw / readStoreResilient）在 node 没有 indexedDB，
// 只测「无环境时安全降级」和纯函数；端到端行为依赖真机验证。
import { describe, it, expect } from 'vitest';
import {
    RESCUE_STORE_FIELDS,
    SPECIAL_STORES,
    buildPlaceholderCharacter,
    buildRescueReportText,
    buildSummaryBanner,
    openExistingDatabaseRaw,
} from './databaseRescueExport';
import { approxRecordBytes, readStorePage, PAGE_BYTE_BUDGET, PAGE_ROW_LIMIT } from './backupPageReader';

describe('RESCUE_STORE_FIELDS 字段映射（键名错一个 = 恢复时丢一整张表）', () => {
    it('核心字段与 exportSystem/importFullData 的约定一致', () => {
        // 抽查最容易被改错的几组：switch 里是手写键名，映射表必须逐字对齐
        expect(RESCUE_STORE_FIELDS['characters']).toBe('characters');
        expect(RESCUE_STORE_FIELDS['character_groups']).toBe('characterGroups');
        expect(RESCUE_STORE_FIELDS['themes']).toBe('customThemes');
        expect(RESCUE_STORE_FIELDS['emojis']).toBe('savedEmojis');
        expect(RESCUE_STORE_FIELDS['emoji_categories']).toBe('emojiCategories');
        expect(RESCUE_STORE_FIELDS['gallery']).toBe('galleryImages');
        expect(RESCUE_STORE_FIELDS['assets']).toBe('assets');
        expect(RESCUE_STORE_FIELDS['handbook']).toBe('handbooks');
        expect(RESCUE_STORE_FIELDS['xhs_stock']).toBe('xhsStockImages');
        expect(RESCUE_STORE_FIELDS['story_theaters']).toBe('storyTheaters');
        expect(RESCUE_STORE_FIELDS['cc_custom_parts']).toBe('customCreatorParts');
        expect(RESCUE_STORE_FIELDS['vr_plays']).toBe('vrStagedPlays');
        expect(RESCUE_STORE_FIELDS['daily_schedule']).toBe('dailySchedules');
    });

    it('值不重复：两个 store 不能映射到同一个 backupData 字段（后者覆盖前者=丢数据）', () => {
        const values = Object.values(RESCUE_STORE_FIELDS);
        expect(new Set(values).size).toBe(values.length);
    });

    it('特殊形状 store 不在普通映射里', () => {
        for (const store of [...SPECIAL_STORES]) {
            expect(RESCUE_STORE_FIELDS[store]).toBeUndefined();
        }
    });
});

describe('占位角色壳', () => {
    it('保留原编号，默认名带短编号', () => {
        const shell = buildPlaceholderCharacter('char_abcd1234-5678');
        expect(shell.id).toBe('char_abcd1234-5678');
        expect(shell.name).toContain('char_abc');
        expect(shell.description).toContain('占位');
    });

    it('周边表捞到名字时用捞回的名字，头像带 data URL', () => {
        const shell = buildPlaceholderCharacter('abc', { name: '小雪' });
        expect(shell.name).toBe('小雪');
        expect(shell.avatar.startsWith('data:image/svg+xml')).toBe(true);
    });

    it('没捞到名字时头像留空（导入端有自己的默认头像兜底）', () => {
        const shell = buildPlaceholderCharacter('xyz');
        expect(shell.avatar).toBe('');
    });

    it('preset-sully-v2 保留内置名 Sully', () => {
        expect(buildPlaceholderCharacter('preset-sully-v2').name).toBe('Sully');
    });
});

describe('抢救报告', () => {
    const base = {
        spaceName: '默认用户',
        placeholderCharacters: [{ charId: 'c1', name: '抢救恢复角色 (c1)', mode: 'placeholder' as const }],
        skippedRecords: [{ store: 'messages', key: 'm-42', error: 'NotReadableError: missing file' }],
        unreadableBlobIds: ['blob_img_1'],
        failedSections: [],
        otherSpaces: ['小号'],
    };

    it('包含计数、占位角色、跳过明细与其他空间提示', () => {
        const text = buildRescueReportText(base);
        expect(text).toContain('SullyOS 数据库紧急抢救导出报告');
        expect(text).toContain('默认用户');
        expect(text).toContain('抢救恢复角色 (c1)');
        expect(text).toContain('messages · 主键 m-42');
        expect(text).toContain('blob_img_1');
        expect(text).toContain('小号');
    });

    it('明细超过上限时截断并指向 json', () => {
        const many = Array.from({ length: 600 }, (_, i) => ({ store: 'messages', key: `m-${i}`, error: 'x' }));
        const text = buildRescueReportText({ ...base, skippedRecords: many });
        expect(text).toContain('其余 100 条见 diagnostics/rescue-report.json');
    });

    it('汇总横幅按损坏情况拼句', () => {
        const clean = buildSummaryBanner({ placeholderCount: 0, skippedCount: 0, unreadableBlobCount: 0, failedCount: 0 });
        expect(clean).toContain('导入备份');
        const dirty = buildSummaryBanner({ placeholderCount: 2, skippedCount: 5, unreadableBlobCount: 3, failedCount: 1 });
        expect(dirty).toContain('2 个角色档案');
        expect(dirty).toContain('6 项'); // 5-2占位 + 3素材
        expect(dirty).toContain('1 个区域');
    });
});

describe('底层工具', () => {
    it('node 无 indexedDB 时 openExistingDatabaseRaw 安全返回 null', async () => {
        const db = await openExistingDatabaseRaw('AetherOS_Data', 50);
        expect(db).toBeNull();
    });

    it('approxRecordBytes 估算口径', () => {
        expect(approxRecordBytes('abc')).toBe(3);
        expect(approxRecordBytes(42)).toBe(8);
        expect(approxRecordBytes({ a: 'xy' })).toBe(8 + 1 + 2);
        expect(approxRecordBytes(['a', 'bb'])).toBe(8 + 1 + 2);
    });

    it('分页常量与上游一致', () => {
        expect(PAGE_BYTE_BUDGET).toBe(4 * 1024 * 1024);
        expect(PAGE_ROW_LIMIT).toBe(1000);
    });

    it('readStorePage 在无 IDB 环境抛错（签名存在，真机才走通）', async () => {
        await expect(readStorePage(undefined as any, 'messages')).rejects.toBeTruthy();
    });
});
