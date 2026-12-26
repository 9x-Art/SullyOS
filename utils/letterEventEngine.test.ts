import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Anniversary, APIConfig, CharacterProfile } from '../types';
import {
    collectTodayEvents, makeManualEvent, hasWritten,
    buildLetterPrompt, readLetterMemories,
} from './letterEventEngine';
import { getLetters, saveLetter, type LetterEvent } from './letterbox';

const now = new Date('2026-11-04T10:00:00');
const ann = (id: string, title: string, date: string, charId: string): Anniversary => ({
    id, title, date, charId,
});

describe('collectTodayEvents · 日期事件扫描', () => {
    it('纪念日按 MM-DD 年年匹配（忽略年份）', () => {
        const events = collectTodayEvents('c1', [ann('a1', '相识纪念日', '2020-11-04', 'c1')], now);
        expect(events).toHaveLength(1);
        expect(events[0]).toMatchObject({ kind: 'anniversary', title: '相识纪念日', date: '2026-11-04' });
    });

    it('标题含「生日」自动判为 birthday', () => {
        const events = collectTodayEvents('c1', [ann('a2', '你的生日', '1998-11-04', 'c1')], now);
        expect(events[0].kind).toBe('birthday');
    });

    it('别的角色 / 别的日期的纪念日不串台', () => {
        const events = collectTodayEvents('c1', [
            ann('a1', '别人的纪念日', '2020-11-04', 'c2'),
            ann('a2', '别的日子', '2020-05-01', 'c1'),
        ], now);
        expect(events).toHaveLength(0);
    });

    it('无 charId 的全局纪念日对所有角色生效', () => {
        const events = collectTodayEvents('c1', [ann('a1', '纪念日', '2020-11-04', '')], now);
        expect(events).toHaveLength(1);
    });

    it('dedupeKey 同年去重、跨年可再写', () => {
        const a = collectTodayEvents('c1', [ann('a1', '纪念日', '2020-11-04', 'c1')], now);
        const b = collectTodayEvents('c1', [ann('a1', '纪念日', '2020-11-04', 'c1')], new Date('2027-11-04T10:00:00'));
        expect(a[0].dedupeKey).not.toBe(b[0].dedupeKey);
        expect(a[0].dedupeKey).toBe('anniversary:a1:2026-11-04');
    });

    it('平安夜 / 圣诞节 / 跨年夜 / 情人节 / 520 触发来信（非法定公历核心节日）', () => {
        const cases: Array<[string, string]> = [
            ['2026-12-24', '平安夜'],
            ['2026-12-25', '圣诞节'],
            ['2026-12-31', '跨年夜'],
            ['2026-02-14', '情人节'],
            ['2026-05-20', '520'],
        ];
        for (const [date, name] of cases) {
            const events = collectTodayEvents('c1', [], new Date(`${date}T10:00:00`));
            expect(events, date).toContainEqual({
                kind: 'festival', title: name, date, dedupeKey: `festival:${name}:${date}`,
            });
        }
    });
});

describe('makeManualEvent', () => {
    it('大事 / 他想写 走手动事件，带当天去重键', () => {
        const e = makeManualEvent('搬家了');
        expect(e.kind).toBe('big_event');
        expect(e.dedupeKey).toContain('搬家了');
        expect(e.date).toBeTruthy();
    });
});

describe('hasWritten · 幂等', () => {
    beforeEach(() => {
        const store = new Map<string, string>();
        vi.stubGlobal('localStorage', {
            getItem: (k: string) => store.get(k) ?? null,
            setItem: (k: string, v: string) => { store.set(k, v); },
            removeItem: (k: string) => { store.delete(k); },
            clear: () => { store.clear(); },
        });
        vi.stubGlobal('window', { dispatchEvent: () => {} });
    });
    it('库里已有同源事件信时不重复写', () => {
        const e: LetterEvent = { kind: 'festival', title: '中秋', date: '2026-11-04', dedupeKey: 'festival:中秋:2026-11-04' };
        saveLetter('c1', '一封中秋的信', '中秋', 'positive', 'event', { event: e });
        expect(hasWritten('c1', e)).toBe(true);
        expect(getLetters('c1')[0].event?.dedupeKey).toBe(e.dedupeKey);
    });
    it('不同事件不互相误判', () => {
        expect(hasWritten('c1', { kind: 'birthday', title: '生日', dedupeKey: 'birthday:x:2026-11-04' })).toBe(false);
    });
});

describe('buildLetterPrompt · 事实纪律', () => {
    const base = {
        char: { id: 'c1', name: '小白', description: '温柔的人' } as CharacterProfile,
        event: { kind: 'birthday' as const, title: '你的生日', date: '2026-11-04', dedupeKey: 'k' },
        api: {} as APIConfig,
        userName: '阿明',
    };

    it('带素材时把素材作为唯一事实来源，明令禁止虚构', () => {
        const p = buildLetterPrompt(base, { text: '【你们共同经历的往事】\n一起看过海', sources: ['记忆宫殿召回'] });
        expect(p).toContain('一起看过海');
        expect(p).toContain('唯一允许引用的事实来源');
        expect(p).toContain('不许编');
        expect(p).toContain('阿明');
        expect(p).toContain('小白');
    });

    it('素材为空时降级为「只写此刻」，仍禁止编造共同经历', () => {
        const p = buildLetterPrompt(base, { text: '', sources: [] });
        expect(p).toContain('没有读到可用的记忆素材');
        expect(p).toContain('不要虚构任何共同经历');
        expect(p).not.toContain('唯一允许引用的事实来源');
    });
});

describe('readLetterMemories · 读记忆', () => {
    it('skipVector 且素材函数全失败时返回空 bundle，不抛错', async () => {
        const bundle = await readLetterMemories({
            char: { id: 'c1', name: '小白' } as CharacterProfile,
            event: { kind: 'festival', title: '中秋', dedupeKey: 'k' },
            api: {} as APIConfig,
            userName: '阿明',
        }, { skipVector: true });
        expect(bundle.text).toBeTypeOf('string');
        expect(Array.isArray(bundle.sources)).toBe(true);
    });
});
