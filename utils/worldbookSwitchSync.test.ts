/**
 * #952 世界书开关同步回归（本地单条 disable 版）。
 * 旧包 / 备份恢复后，角色 mountedWorldbooks 里的 disable 可能和公共库相反，
 * 结果「在世界书 App 里停用的条目」在首次私聊仍然生效。
 */
import { describe, expect, it } from 'vitest';
import type { CharacterProfile, Worldbook } from '../types';
import { DB } from './db';
import { resolveWorldbookEntries, toMountedWorldbook, worldbookSwitchesDiffer } from './worldbook';

const makeBook = (id: string, disable = false): Worldbook => ({
    id,
    title: id,
    content: `条目正文-${id}`,
    category: '测试',
    constant: true,
    disable,
    createdAt: 1,
    updatedAt: 1,
} as Worldbook);

const makeChar = (id: string, books: Worldbook[]): CharacterProfile => ({
    id,
    name: id,
    avatar: '',
    systemPrompt: '保持人设',
    mountedWorldbooks: books.map(toMountedWorldbook),
} as CharacterProfile);

describe('世界书开关同步', () => {
    it('同 ID 开关不一致才算漂移，公共库没有对应条目时保留角色自带设定', () => {
        const book = makeBook('switches-lib');
        expect(worldbookSwitchesDiffer(toMountedWorldbook(book), book)).toBe(false);
        expect(worldbookSwitchesDiffer(toMountedWorldbook(book), { ...book, disable: true })).toBe(true);
        // 外来卡片的上游整书开关也认得
        expect(worldbookSwitchesDiffer(toMountedWorldbook(book), { ...book, bookDisabled: true } as Worldbook)).toBe(true);
        expect(worldbookSwitchesDiffer(toMountedWorldbook(book), undefined)).toBe(false);
    });

    it('修复后首次生成不再注入停用条目，角色自带条目保留，重复修复为空', async () => {
        const tag = `wb952-${Date.now()}`;
        const disabledLib = makeBook(`${tag}-disabled`, true);
        const cardOnly = makeBook(`${tag}-card-only`, false);
        // 角色缓存里这条还是旧的「启用」状态
        const staleChar = makeChar(`${tag}-char`, [
            { ...disabledLib, disable: false },
            cardOnly,
        ]);
        await DB.saveWorldbook(disabledLib);
        await DB.saveCharacter(staleChar);

        const chars = await DB.getAllCharacters();
        const books = await DB.getAllWorldbooks();
        const repaired = await DB.repairMountedWorldbookSwitches(chars, books);
        expect(repaired.has(staleChar.id)).toBe(true);

        const restored = (await DB.getCharacter(staleChar.id))!;
        const mounted = restored.mountedWorldbooks || [];
        expect(mounted.find(entry => entry.id === disabledLib.id)?.disable).toBe(true);
        expect(mounted.some(entry => entry.id === cardOnly.id)).toBe(true);

        const resolved = resolveWorldbookEntries(mounted, [], restored.name, '用户');
        const contents = resolved.map(entry => entry.content);
        expect(contents).not.toContain(disabledLib.content);
        expect(contents).toContain(cardOnly.content);

        const second = await DB.repairMountedWorldbookSwitches(
            await DB.getAllCharacters(), await DB.getAllWorldbooks(),
        );
        expect(second.size).toBe(0);
    });
});
