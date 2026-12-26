/**
 * 关系网近况派生（deriveAccountsFeed）测试。
 * B 方案：朋友不只是麻烦制造机——顺利推进的线开 good 线程，结束的线记「弄完了」
 * 并自动收敛（不再传 openThread → advanceAccounts 把旧的 open 线程关闭）。
 */
import { describe, it, expect } from 'vitest';
import { deriveAccountsFeed } from './relationshipFeed';
import { LifeThread, PromiseLine, RelationshipAccount } from '../types';

const acc = (id: string, name: string): RelationshipAccount => ({ id, charId: 'char-1', name, createdAt: 0 });

const thread = (over: Partial<LifeThread>): LifeThread => ({
    id: 'lth-x', charId: 'char-1', title: '和老张的事', stage: '进行中',
    startedAt: 0, lastAdvancedAt: 0, nextBeatInTurns: 3, mentionProb: 0.4, intimacyGate: '可分享',
    ...over,
});

const promise = (over: Partial<PromiseLine>): PromiseLine => ({
    id: 'pl-x', charId: 'char-1', title: '帮老张带饭', raisedBy: 'char',
    status: '悬着', weight: 0.5, createdAt: 0,
    ...over,
});

describe('deriveAccountsFeed', () => {
    it('卡壳的线 → bad 线程 + 「有点烦」近况（原有行为不变）', () => {
        const feed = deriveAccountsFeed(
            [acc('a1', '老张')],
            [thread({ title: '和老张的事', stage: '收尾', attitude: '放不下' })],
            [],
        );
        expect(feed).toHaveLength(1);
        expect(feed[0].openThreads?.some((t) => t.tone === 'bad')).toBe(true);
        expect(feed[0].currentState).toContain('有点烦');
    });

    it('进行中且顺利 → good 线程（好事也开线程）', () => {
        const feed = deriveAccountsFeed(
            [acc('a1', '老张')],
            [thread({ title: '和老张搞副业', stage: '进行中', attitude: '顺，有成就感' })],
            [],
        );
        expect(feed[0].openThreads?.some((t) => t.tone === 'good')).toBe(true);
    });

    it('结束的线 → 「弄完了」近况，不开线程（旧悬置线程会被收敛关闭）', () => {
        const feed = deriveAccountsFeed(
            [acc('a1', '老张')],
            [thread({ title: '和老张的事', stage: '结束' })],
            [],
        );
        expect(feed).toHaveLength(1);
        expect(feed[0].currentState).toContain('弄完了');
        expect(feed[0].openThreads?.filter((t) => t.tone === 'bad').length ?? 0).toBe(0);
    });

    it('承诺已兑现 → 记「办妥了」，不再挂悬着', () => {
        const feed = deriveAccountsFeed(
            [acc('a1', '老张')],
            [],
            [promise({ status: '已兑现' })],
        );
        expect(feed[0].currentState).toContain('办妥了');
        expect(feed[0].openThreads?.length ?? 0).toBe(0);
    });

    it('关键词碰不上的线不硬凑', () => {
        const feed = deriveAccountsFeed(
            [acc('a1', '老张')],
            [thread({ title: '自己的健身计划' })],
            [],
        );
        expect(feed).toHaveLength(0);
    });
});
