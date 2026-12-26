import { describe, it, expect } from 'vitest';
import type { CharacterProfile, Message, PhoneContact, UserProfile } from '../types';
import {
    relationChatKey, isRelationChatKey, buildContactPersonaPrompt,
    buildContactChatMessages, summarizeForRelay, buildForwardPlan,
    splitContactBubbles, MAX_CONTACT_BUBBLES,
} from './contactChat';

const owner = { id: 'char-a', name: '小白' } as CharacterProfile;
const user = { name: '阿明' } as UserProfile;
const contact: PhoneContact = {
    id: 'contact-b', name: '老陈', identity: '大学室友', note: '爱抬杠，但心软',
    learned: '最近好像在忙搬家', kind: 'npc', affinity: 30, status: 'friend', createdAt: 0,
};

const msg = (id: number, role: 'user' | 'assistant' | 'system', content: string): Message => ({
    id, charId: 'char-a', role, type: 'text', content, timestamp: id,
});

describe('relationChatKey', () => {
    it('合成 key 带 rel: 前缀且与真实角色 id 隔离', () => {
        const key = relationChatKey('char-a', 'contact-b');
        expect(key).toBe('rel:char-a:contact-b');
        expect(isRelationChatKey(key)).toBe(true);
        expect(isRelationChatKey('char-a')).toBe(false);
    });

    it('不同联系人 / 不同机主各自独立会话', () => {
        expect(relationChatKey('char-a', 'c1')).not.toBe(relationChatKey('char-a', 'c2'));
        expect(relationChatKey('char-a', 'c1')).not.toBe(relationChatKey('char-b', 'c1'));
    });
});

describe('buildContactPersonaPrompt', () => {
    it('带上人设字段与关系网近况', () => {
        const sys = buildContactPersonaPrompt({ owner, contact, user, nearState: '搬家中，还欠他一顿饭' });
        expect(sys).toContain('老陈');
        expect(sys).toContain('大学室友');
        expect(sys).toContain('爱抬杠，但心软');
        expect(sys).toContain('最近好像在忙搬家');
        expect(sys).toContain('搬家中，还欠他一顿饭');
    });

    it('认知边界：认识 char、未必认识 user、不捏造共同经历', () => {
        const sys = buildContactPersonaPrompt({ owner, contact, user });
        expect(sys).toContain('你认识「小白」');
        expect(sys).toContain('未必认识');
        expect(sys).toContain('阿明');
        expect(sys).toContain('不要凭空捏造');
        expect(sys).toContain('不要替 ta 说话');
    });

    it('real 联系人绑定真实角色时补完整人设', () => {
        const linked = { id: 'char-c', name: '老陈', description: '沉默寡言的木匠', systemPrompt: '说话极简' } as CharacterProfile;
        const sys = buildContactPersonaPrompt({ owner, contact, user, linkedProfile: linked });
        expect(sys).toContain('沉默寡言的木匠');
        expect(sys).toContain('说话极简');
        expect(sys).toContain('严格保持上述人设');
    });
});

describe('buildContactChatMessages', () => {
    it('结构为 [system, ...history, user]，过滤 system 与空消息', () => {
        const msgs = buildContactChatMessages('SYS', [
            msg(1, 'user', '你好'), msg(2, 'assistant', '嗯'), msg(3, 'system', '噪声'), msg(4, 'user', '  '),
        ], '在吗');
        expect(msgs[0]).toEqual({ role: 'system', content: 'SYS' });
        expect(msgs).toHaveLength(4);
        expect(msgs[msgs.length - 1]).toEqual({ role: 'user', content: '在吗' });
        expect(msgs.some(m => m.content === '噪声')).toBe(false);
    });

    it('historyLimit 只保留最近 N 条', () => {
        const history = Array.from({ length: 10 }, (_, i) => msg(i + 1, 'user', `第${i + 1}句`));
        const msgs = buildContactChatMessages('SYS', history, '新问题', 3);
        expect(msgs).toHaveLength(5);
        expect(msgs[1].content).toBe('第8句');
    });
});

describe('splitContactBubbles · 关系网聊天的多气泡拆分', () => {
    it('换行 = 连发多条，空行被丢掉', () => {
        expect(splitContactBubbles('在吗\n\n刚看到你发的\n晚点回你'))
            .toEqual(['在吗', '刚看到你发的', '晚点回你']);
    });

    it('中文之间的空格也当气泡断点（与主聊 chunkText 同口径）', () => {
        expect(splitContactBubbles('在吗 刚看到你发的')).toEqual(['在吗', '刚看到你发的']);
    });

    it('英文句子里的空格不会被切碎', () => {
        expect(splitContactBubbles('hello there')).toEqual(['hello there']);
    });

    it('空文本返回空数组，单句原样保留，且不超过上限', () => {
        expect(splitContactBubbles('   ')).toEqual([]);
        expect(splitContactBubbles('好')).toEqual(['好']);
        const many = Array.from({ length: 20 }, (_, i) => `第${i + 1}条`).join('\n');
        expect(splitContactBubbles(many)).toHaveLength(MAX_CONTACT_BUBBLES);
    });
});

describe('buildContactPersonaPrompt · 多气泡说话方式', () => {
    it('明确允许连发多条短消息、禁止编号列表', () => {
        const sys = buildContactPersonaPrompt({ owner, contact, user });
        expect(sys).toContain('连发好几条短消息');
        expect(sys).toContain('不要给消息编号');
    });
});

describe('buildForwardPlan · 多目标转发排布', () => {
    it('每个目标拿到一份完整副本，目标内顺序严格递增', () => {
        const plan = buildForwardPlan(['c1', 'c2', 'c3'], 4, 1000);
        expect(plan).toHaveLength(3);
        for (const p of plan) {
            expect(p.timestamps).toHaveLength(4);
            for (let i = 1; i < p.timestamps.length; i++) {
                expect(p.timestamps[i]).toBeGreaterThan(p.timestamps[i - 1]);
            }
        }
    });

    it('跨目标时间戳全局不重复（撞了会让对方聊天记录乱序）', () => {
        const plan = buildForwardPlan(['c1', 'c2', 'c3'], 5, 1000);
        const all = plan.flatMap(p => p.timestamps);
        expect(new Set(all).size).toBe(all.length);
    });

    it('单目标时与旧的逐条转发排布一致（向后兼容）', () => {
        const plan = buildForwardPlan(['c1'], 3, 500);
        expect(plan[0].timestamps).toEqual([500, 501, 502]);
    });

    it('空目标 / 零条消息返回空计划', () => {
        expect(buildForwardPlan([], 3, 1)).toEqual([]);
        expect(buildForwardPlan(['c1'], 0, 1)[0].timestamps).toEqual([]);
    });
});

describe('summarizeForRelay', () => {
    it('压成「用户/对方」逐行摘要，供 NPC 转述', () => {
        const s = summarizeForRelay([
            msg(1, 'user', '你最近还好吗'), msg(2, 'assistant', '还行，刚搬完家'), msg(3, 'system', 'ignore'),
        ]);
        expect(s).toContain('用户：你最近还好吗');
        expect(s).toContain('对方：还行，刚搬完家');
        expect(s).not.toContain('ignore');
    });
    it('空历史返回空串', () => expect(summarizeForRelay([])).toBe(''));
});
