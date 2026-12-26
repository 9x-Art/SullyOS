/**
 * 负面/正面情绪账本测试。
 * 背景：原账本只有负面栏，「朋友一出场，今天准没好事」。A 方案补正面账本后，
 * 好事（支线顺利/朋友开心线程）要能对冲负面，score 要能走到正区。
 */
import { describe, it, expect } from 'vitest';
import {
    collectNegativeSources,
    collectPositiveSources,
    pickLeadingMood,
} from './negativeMoodLedger';
import { LifeThread, RelationshipAccount } from '../types';

const acc = (over: Partial<RelationshipAccount> = {}): RelationshipAccount => ({
    id: 'racc-1', charId: 'char-1', name: '老张', createdAt: 0, ...over,
});

const thread = (over: Partial<LifeThread> = {}): LifeThread => ({
    id: 'lth-1', charId: 'char-1', title: '帮老张搬家', stage: '进行中',
    startedAt: 0, lastAdvancedAt: 0, nextBeatInTurns: 3, mentionProb: 0.4, intimacyGate: '可分享',
    ...over,
});

describe('collectPositiveSources', () => {
    it('进行中 + attitude 偏正 → self_win', () => {
        const pos = collectPositiveSources({
            accounts: [],
            lifeThreads: [thread({ attitude: '顺利得不行，有点成就感' })],
        });
        expect(pos).toHaveLength(1);
        expect(pos[0].kind).toBe('self_win');
        expect(pos[0].text).toContain('帮老张搬家');
    });

    it('关系网 open 且 tone:good 的线程 → friend_good', () => {
        const pos = collectPositiveSources({
            accounts: [acc({ openThreads: [{ id: 'oth-1', title: '一起吃饭', open: true, tone: 'good', createdAt: 0 }] })],
            lifeThreads: [],
        });
        expect(pos).toHaveLength(1);
        expect(pos[0].kind).toBe('friend_good');
    });

    it('tone:bad 的线程不算正面（仍归负面账本）', () => {
        const accounts = [acc({ openThreads: [{ id: 'oth-1', title: '吵架没和好', open: true, createdAt: 0 }] })];
        expect(collectPositiveSources({ accounts, lifeThreads: [] })).toHaveLength(0);
        const neg = collectNegativeSources({ charId: 'char-1', accounts, lifeThreads: [] });
        expect(neg.some((s) => s.kind === 'self_openThread')).toBe(true);
    });

    it('结束的支线不再产出 self_win；attitude 中性也不产', () => {
        const pos = collectPositiveSources({
            accounts: [],
            lifeThreads: [thread({ stage: '结束', attitude: '顺利' }), thread({ title: '另一件', attitude: '还行' })],
        });
        expect(pos).toHaveLength(0);
    });
});

describe('pickLeadingMood（负面对冲正面）', () => {
    it('两边都没有 → 空串（合法，交给 score 兜底）', () => {
        expect(pickLeadingMood([], [])).toBe('');
    });

    it('正面权重更高 → 【今天挺顺】', () => {
        const neg = collectNegativeSources({
            charId: 'char-1',
            accounts: [],
            lifeThreads: [],
            disconnectDays: 3, // user_disconnect 基准 15，弱
        });
        const pos = collectPositiveSources({
            accounts: [acc({ openThreads: [{ id: 'oth-1', title: '和好了', open: true, tone: 'good', createdAt: 0 }] })],
            lifeThreads: [thread({ attitude: '特别顺' })],
        });
        const mood = pickLeadingMood(neg, pos);
        expect(mood).toContain('今天挺顺');
    });

    it('没有正面时维持原负面行为', () => {
        const neg = collectNegativeSources({
            charId: 'char-1',
            accounts: [acc({ openThreads: [{ id: 'oth-1', title: '别扭', open: true, createdAt: 0 }] })],
            lifeThreads: [],
        });
        expect(pickLeadingMood(neg, [])).toContain('今天不太顺');
    });
});

describe('score 对冲（生成侧语义，公式与 todayStateBlock.generateTodayState 一致）', () => {
    it('好事足够多时 score 可以是正的（旧逻辑只做减法，永远 ≤ 0）', () => {
        const neg = collectNegativeSources({ charId: 'char-1', accounts: [], lifeThreads: [] });
        const pos = collectPositiveSources({
            accounts: [acc({ openThreads: [{ id: 'oth-1', title: '喜事', open: true, tone: 'good', createdAt: 0 }] })],
            lifeThreads: [thread({ attitude: '顺' })],
        });
        const negScore = neg.reduce((s, x) => s + Math.min(15, x.weight / 6), 0);
        const posScore = pos.reduce((s, x) => s + Math.min(12, x.weight / 6), 0);
        expect(posScore - negScore).toBeGreaterThan(0);
    });
});
