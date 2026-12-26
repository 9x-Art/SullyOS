import { describe, it, expect } from 'vitest';
import { ChatPrompts } from './chatPrompts';

// 锁住「番外卡片最近 2 轮喂全文」：
// 一轮 = 用户连发 n 条 + TA 连回 n 条（role 连续段），非一问一答。
// 窗口内喂 metadata.fanwaiStory.content 全文 + 「以下是番外内容：」前缀；
// 窗口外退回标题 + 摘要，省 token。

const char = { id: 'c1', name: '小角色' } as any;
const userProfile = { name: '我' } as any;
const BASE = Date.now() - 600_000;

type Msg = { id: number; charId: string; role: 'user' | 'assistant'; type: string; content: string; timestamp: number; metadata?: any };

const text = (id: number, role: 'user' | 'assistant', content: string): Msg =>
    ({ id, charId: 'c1', role, type: 'text', content, timestamp: BASE + id * 1000 });

const fanwai = (id: number, role: 'user' | 'assistant', title: string, full: string): Msg => ({
    id, charId: 'c1', role, type: 'fanwai_card', content: title, timestamp: BASE + id * 1000,
    metadata: { fanwaiStory: { title, summary: `梗概-${title}`, content: full, charName: '小角色' } },
});

const FULL_OLD = '很久很久以前有一篇很长的番外正文甲';
const FULL_NEW = '这是一篇刚写好的番外正文乙，请角色读到完整内容。';

describe('buildMessageHistory 番外卡片最近 2 轮喂全文', () => {
    it('最近一轮内递来的番外喂全文，带前缀', () => {
        const history = [
            fanwai(1, 'user', '背景番外', FULL_OLD),
            text(2, 'user', '接着聊'),
            text(3, 'assistant', '好呀'),
            fanwai(4, 'user', '新番外', FULL_NEW),
        ] as any[];
        const { apiMessages } = ChatPrompts.buildMessageHistory(history, 50, char, userProfile, []);
        const fwMsg = apiMessages.find(m => typeof m.content === 'string' && m.content.includes('新番外'))!;
        expect(fwMsg.content).toContain('以下是番外内容：');
        expect(fwMsg.content).toContain(FULL_NEW);
    });

    it('超出最近 2 轮的番外只喂标题+摘要，不喂全文', () => {
        // 老番外在最前，后面隔了 2 整轮（user段+assistant段 ×2）把它挤出去
        const history = [
            fanwai(1, 'user', '很老的番外', FULL_OLD),
            text(2, 'assistant', '回复一'),
            text(3, 'user', '第二轮用户甲'),
            text(4, 'user', '第二轮用户乙'),
            text(5, 'assistant', '第二轮回复甲'),
            text(6, 'assistant', '第二轮回复乙'),
            text(7, 'user', '第三轮用户'),
            text(8, 'assistant', '第三轮回复'),
        ] as any[];
        const { apiMessages } = ChatPrompts.buildMessageHistory(history, 50, char, userProfile, []);
        const oldMsg = apiMessages.find(m => typeof m.content === 'string' && m.content.includes('很老的番外'))!;
        expect(typeof oldMsg.content).toBe('string');
        expect(oldMsg.content as string).not.toContain('以下是番外内容：');
        expect(oldMsg.content as string).not.toContain(FULL_OLD);
        expect(oldMsg.content as string).toContain('简介:');
    });

    it('用户连发多条算同一轮：紧随其后的番外仍在窗口内喂全文', () => {
        // 一轮 = 用户连发 3 条 + 角色连回 2 条；番外在这一轮的 user 段里
        const history = [
            text(1, 'user', '开场'),
            text(2, 'assistant', '开场回复'),
            text(3, 'user', '连发一'),
            fanwai(4, 'user', '本轮番外', FULL_NEW),
            text(5, 'user', '连发三'),
            text(6, 'assistant', '回复一'),
            text(7, 'assistant', '回复二'),
        ] as any[];
        const { apiMessages } = ChatPrompts.buildMessageHistory(history, 50, char, userProfile, []);
        const fwMsg = apiMessages.find(m => typeof m.content === 'string' && m.content.includes('本轮番外'))!;
        expect(fwMsg.content).toContain('以下是番外内容：');
        expect(fwMsg.content).toContain(FULL_NEW);
    });

    it('全文为空时即使窗口内也不喂「以下是番外内容」（回退摘要）', () => {
        const story: Msg = {
            id: 1, charId: 'c1', role: 'user', type: 'fanwai_card', content: '空番外', timestamp: BASE,
            metadata: { fanwaiStory: { title: '空番外', summary: '只有摘要', content: '' } },
        };
        const { apiMessages } = ChatPrompts.buildMessageHistory([story] as any[], 50, char, userProfile, []);
        const content = apiMessages[0]!.content as string;
        expect(content).not.toContain('以下是番外内容：');
        expect(content).toContain('简介:');
    });
});
