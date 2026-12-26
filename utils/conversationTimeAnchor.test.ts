import { describe, it, expect } from 'vitest';
import { buildConversationTimeAnchor } from './conversationTimeAnchor';
import type { CharacterProfile, Message } from '../types';

const NOW = new Date('2026-12-03T14:00:00Z').getTime();
const MIN = 60_000;

const mkChar = (overrides: Partial<CharacterProfile> = {}): CharacterProfile =>
    ({ id: 'c1', name: '小语', ...overrides } as CharacterProfile);

const msg = (role: 'user' | 'assistant', ts: number, metadata?: any): Message =>
    ({ id: 1, charId: 'c1', role, type: 'text', content: 'x', timestamp: ts, metadata } as Message);

describe('对话时间锚点 · 治「隔很久还说刚刚」', () => {
    it('近距离（<10 分钟）只报时间，不禁用「刚刚」', () => {
        const out = buildConversationTimeAnchor(mkChar(), [msg('user', NOW - 3 * MIN)], NOW);
        expect(out).toContain('对话时间锚点');
        expect(out).toContain('用户最后一条消息');
        expect(out).toContain('3 分钟');
        expect(out).not.toContain('时间措辞铁律');
        expect(out).not.toContain('刚刚');
    });

    it('隔了 3 小时：报绝对时间 + 禁用「刚刚/刚才」铁律', () => {
        const out = buildConversationTimeAnchor(mkChar(), [msg('user', NOW - 180 * MIN)], NOW);
        expect(out).toContain('3 小时');
        expect(out).toContain('时间措辞铁律');
        expect(out).toContain('不许说「刚刚 / 刚才 / 才刚 / 上一秒」');
    });

    it('同时报出「你上次回复」距今多久', () => {
        const out = buildConversationTimeAnchor(
            mkChar(),
            [msg('user', NOW - 180 * MIN), msg('assistant', NOW - 150 * MIN)],
            NOW,
        );
        expect(out).toContain('你上一次回复');
        expect(out).toContain('2 小时 30 分钟');
    });

    it('跳过主动消息提示，锚定最后一条真实用户消息', () => {
        const out = buildConversationTimeAnchor(
            mkChar(),
            [
                msg('user', NOW - 10 * MIN),
                msg('assistant', NOW - 9 * MIN, { proactiveHint: true }),
                msg('assistant', NOW - 8 * MIN, { proactiveHint: true }),
            ],
            NOW,
        );
        expect(out).toContain('10 分钟');
    });

    it('时间感知开关关掉 → 不注入', () => {
        const out = buildConversationTimeAnchor(
            mkChar({ timeAwarenessEnabled: false } as Partial<CharacterProfile>),
            [msg('user', NOW - 180 * MIN)],
            NOW,
        );
        expect(out).toBe('');
    });

    it('没有用户消息 → 不注入', () => {
        expect(buildConversationTimeAnchor(mkChar(), [msg('assistant', NOW - MIN)], NOW)).toBe('');
    });

    it('未来时间戳（时钟偏移）不产生负数', () => {
        const out = buildConversationTimeAnchor(mkChar(), [msg('user', NOW + 5 * MIN)], NOW);
        expect(out).toContain('距今 不到 1 分钟');
        expect(out).not.toContain('距今 -');
    });
});
