import { describe, it, expect } from 'vitest';
import { ChatPrompts } from './chatPrompts';

// 锁住豆包语音条情绪的 payload 注入：语气估计走「系统转述」拼在用户消息后，
// 不当用户发言、不当命令；老消息（无 speechToneHint）content 原样不动。

const char = { id: 'c1', name: '小角色' } as any;
const userProfile = { name: '我' } as any;
const t0 = Date.now() - 60_000;

describe('buildMessageHistory 语音条语气注入', () => {
    it('带 speechToneHint 的用户消息追加系统转述，原文保留在前', () => {
        const history = [{
            id: 1, charId: 'c1', role: 'user', type: 'text', content: '哈哈哈我跟你说个事', timestamp: t0,
            metadata: { userVoice: 'recorded', speechToneHint: '本轮语音的语气参考（豆包估计）：第1～3字听起来可能偏开心。以对方说的话为准，不必点明标签。' },
        }] as any[];
        const { apiMessages } = ChatPrompts.buildMessageHistory(history, 10, char, userProfile, []);
        const content = apiMessages[0]!.content as string;
        expect(content).toContain('哈哈哈我跟你说个事');
        expect(content).toContain('[系统转述：这条语音的语气参考——');
        expect(content).toContain('偏开心');
    });

    it('无 speechToneHint 的消息不追加转述', () => {
        const history = [{
            id: 1, charId: 'c1', role: 'user', type: 'text', content: '普通文字消息', timestamp: t0,
        }] as any[];
        const { apiMessages } = ChatPrompts.buildMessageHistory(history, 10, char, userProfile, []);
        const content = apiMessages[0]!.content as string;
        expect(content).toContain('普通文字消息');
        expect(content).not.toContain('系统转述');
    });

    it('assistant 消息即使带 speechToneHint 也不注入（只注用户的语音）', () => {
        const history = [{
            id: 1, charId: 'c1', role: 'assistant', type: 'text', content: '角色回复', timestamp: t0,
            metadata: { speechToneHint: '偏开心' },
        }] as any[];
        const { apiMessages } = ChatPrompts.buildMessageHistory(history, 10, char, userProfile, []);
        const content = apiMessages[0]!.content as string;
        expect(content).toContain('角色回复');
        expect(content).not.toContain('系统转述');
    });
});
