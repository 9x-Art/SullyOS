import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
    FANWAI_PROMPT_POOL_LS_KEY, FANWAI_DRAFT_LS_KEY,
    loadPromptPool, savePromptPool, addToPromptPool, pickFromPromptPool, removeFromPromptPool,
    loadFanwaiDraft, saveFanwaiDraft, clearFanwaiDraft, type FanwaiDraft,
} from './promptPool';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.has(k) ? store.get(k)! : null,
    setItem: (k: string, v: string) => { store.set(k, String(v)); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => { store.clear(); },
});

beforeEach(() => { store.clear(); });

describe('番外指令随机池', () => {
    it('空池返回空数组，抽不到指令', () => {
        expect(loadPromptPool()).toEqual([]);
        expect(pickFromPromptPool([])).toBe('');
    });

    it('一键存池：新增去重、空串不存、最新排最前', () => {
        let pool: string[] = [];
        const r1 = addToPromptPool(pool, '雨夜便利店');
        expect(r1.added).toBe(true);
        pool = r1.pool;
        const r2 = addToPromptPool(pool, '雨夜便利店');
        expect(r2.added).toBe(false);
        expect(r2.pool).toEqual(['雨夜便利店']);
        const r3 = addToPromptPool(pool, '   ');
        expect(r3.added).toBe(false);
        const r4 = addToPromptPool(pool, '海边烟火');
        expect(r4.added).toBe(true);
        expect(r4.pool).toEqual(['海边烟火', '雨夜便利店']);
        expect(JSON.parse(store.get(FANWAI_PROMPT_POOL_LS_KEY)!)).toEqual(['海边烟火', '雨夜便利店']);
    });

    it('抽池只返回池内已有指令，删除后不再被抽到', () => {
        const pool = ['A', 'B', 'C'];
        expect(pool).toContain(pickFromPromptPool(pool));
        const next = removeFromPromptPool(pool, 'B');
        expect(next).toEqual(['A', 'C']);
        expect(next).not.toContain('B');
    });

    it('读池时自动去空、去重、截断到上限', () => {
        store.set(FANWAI_PROMPT_POOL_LS_KEY, JSON.stringify([' ', 'A', 'A', 'B', 123, '']));
        expect(loadPromptPool()).toEqual(['A', 'B']);
        store.set(FANWAI_PROMPT_POOL_LS_KEY, 'not json');
        expect(loadPromptPool()).toEqual([]);
    });
});

describe('番外生成草稿', () => {
    const draft: FanwaiDraft = {
        charId: 'c1', generated: '正文……', segments: [], generatedFormat: 'text',
        collected: false, collectedStoryId: null, randomMode: false,
        memorySources: [], memoryStatus: 'ok', memoryReason: '', memoryContext: '',
        continueDigest: {}, lastTruncated: false, savedAt: Date.now(),
    };

    it('存了能读回，清空后读不到', () => {
        expect(loadFanwaiDraft()).toBeNull();
        saveFanwaiDraft(draft);
        expect(loadFanwaiDraft()?.generated).toBe('正文……');
        expect(store.has(FANWAI_DRAFT_LS_KEY)).toBe(true);
        clearFanwaiDraft();
        expect(loadFanwaiDraft()).toBeNull();
    });

    it('空正文或损坏记录视为无草稿', () => {
        store.set(FANWAI_DRAFT_LS_KEY, JSON.stringify({ ...draft, generated: '' }));
        expect(loadFanwaiDraft()).toBeNull();
        store.set(FANWAI_DRAFT_LS_KEY, '{broken');
        expect(loadFanwaiDraft()).toBeNull();
    });
});
