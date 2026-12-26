import { describe, it, expect } from 'vitest';
import {
    paceOf, intentExpired, saveRelationIntent, getRelationIntent,
    buildRelationSafeBlock, buildRelationProactiveBlock, RelationIntentData,
} from './relationIntent';

const NOW = Date.parse('2026-11-04T12:00:00Z');

const intent = (over: Partial<RelationIntentData['intent']> = {}): RelationIntentData => ({
    currentReading: '最近聊得多了一些，但感觉 ta 有点忙',
    intent: {
        direction: 'closer',
        pace: 3,
        nextAction: '找个周末约 ta 出来走走',
        requiredSignal: 'ta 主动找他一次',
        avoid: '不要在 ta 忙的时候频繁打扰',
        validUntil: '',
        ...over,
    },
    updatedAt: NOW,
});

describe('paceOf · 只收 1~5 整数，不夹值', () => {
    it('合法：整数数字与纯整数字符串', () => {
        expect(paceOf(3)).toBe(3);
        expect(paceOf('2')).toBe(2);
        expect(paceOf(1)).toBe(1);
        expect(paceOf(5)).toBe(5);
    });
    it('非法：小数/带小数字符串/越界/非数 → null', () => {
        expect(paceOf(3.7)).toBeNull();
        expect(paceOf('3.7')).toBeNull();
        expect(paceOf(0)).toBeNull();
        expect(paceOf(6)).toBeNull();
        expect(paceOf('abc')).toBeNull();
        expect(paceOf(null)).toBeNull();
        expect(paceOf(undefined)).toBeNull();
    });
});

describe('intentExpired · validUntil 判定', () => {
    it('已过 → 过期', () => {
        expect(intentExpired(intent({ validUntil: '2026-11-04' }), NOW)).toBe(true);
    });
    it('未到 → 有效', () => {
        expect(intentExpired(intent({ validUntil: '2026-12-31' }), NOW)).toBe(false);
    });
    it('缺失/解析不了 → 不误杀', () => {
        expect(intentExpired(intent({ validUntil: '' }), NOW)).toBe(false);
        expect(intentExpired(intent({ validUntil: '下个月的某天' }), NOW)).toBe(false);
    });
});

describe('存取 · localStorage 按 charId', () => {
    it('存了能读回', () => {
        saveRelationIntent('c1', intent());
        expect(getRelationIntent('c1', NOW)?.intent.direction).toBe('closer');
    });
    it('过期后读出 null', () => {
        saveRelationIntent('c2', intent({ validUntil: '2026-11-01' }));
        expect(getRelationIntent('c2', NOW)).toBeNull();
    });
    it('没存过 → null', () => {
        expect(getRelationIntent('nobody', NOW)).toBeNull();
    });
});

describe('剧透保护 · 注入块拆分', () => {
    it('安全块不含 nextAction / requiredSignal', () => {
        const block = buildRelationSafeBlock(intent());
        expect(block).toContain('最近聊得多了一些');
        expect(block).toContain('想再靠近一点');
        expect(block).toContain('轻微试探');
        expect(block).toContain('不要在 ta 忙的时候');
        expect(block).not.toContain('约 ta 出来走走');
        expect(block).not.toContain('ta 主动找他一次');
    });
    it('主动消息块只有剧透字段，不带安全内容', () => {
        const block = buildRelationProactiveBlock(intent());
        expect(block).toContain('约 ta 出来走走');
        expect(block).toContain('ta 主动找他一次');
        expect(block).not.toContain('最近聊得多了一些');
        expect(block).not.toContain('想再靠近一点');
    });
    it('全空意向 → 两个块都是空串（不注入垃圾）', () => {
        const empty: RelationIntentData = {
            currentReading: '',
            intent: { direction: '', pace: null, nextAction: '', requiredSignal: '', avoid: '', validUntil: '' },
            updatedAt: NOW,
        };
        expect(buildRelationSafeBlock(empty)).toBe('');
        expect(buildRelationProactiveBlock(empty)).toBe('');
        expect(buildRelationSafeBlock(null)).toBe('');
        expect(buildRelationProactiveBlock(null)).toBe('');
    });
});
