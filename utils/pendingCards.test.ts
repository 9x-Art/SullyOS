import { describe, expect, it } from 'vitest';
import { buildPendingCardsInjection } from './pendingCards';
import type { Message } from '../types';

const msg = (over: Partial<Message>): Message => ({
    id: 1, charId: 'c1', role: 'assistant', type: 'text', content: '', timestamp: 1000, ...over,
});

describe('未处理卡片提醒', () => {
    it('没有卡片时不注入', () => {
        expect(buildPendingCardsInjection([msg({})])).toBe('');
    });

    it('未处理的转账会注入，且带「别重发」铁律', () => {
        const out = buildPendingCardsInjection([msg({ type: 'transfer', metadata: { amount: 100 } })]);
        expect(out).toContain('转账 ¥100');
        expect(out).toContain('不要重复发卡');
        expect(out).toContain('对方还没点开，多半是还没顾上');
    });

    it('已收下的转账不注入', () => {
        const out = buildPendingCardsInjection([msg({ type: 'transfer', metadata: { amount: 100, receipt: 'accepted' } })]);
        expect(out).toBe('');
    });

    it('待回应的情侣空间邀请会注入', () => {
        const out = buildPendingCardsInjection([msg({ type: 'couple_space_invite', metadata: { invite: { status: 'pending' } } })]);
        expect(out).toContain('情侣空间邀请');
    });

    it('已接受的情侣空间邀请不注入', () => {
        const out = buildPendingCardsInjection([msg({ type: 'couple_space_invite', metadata: { invite: { status: 'accepted' } } })]);
        expect(out).toBe('');
    });

    it('区分谁发的：你发给 TA vs TA 发给你的', () => {
        const out = buildPendingCardsInjection([msg({ type: 'gift', role: 'user', metadata: { itemName: '花' } })]);
        expect(out).toContain('TA 发给你的');
    });
});
