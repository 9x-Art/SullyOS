import { describe, it, expect, vi } from 'vitest';
import { buildChatRequestPayload } from './chatRequestPayload';
import * as palace from './memoryPalace/pipeline';
import { RealtimeContextManager } from './realtimeContext';
import type { CharacterProfile, UserProfile } from '../types';

/**
 * 上游 49f653453「调整聊天回复提示词」的合入边界测试：
 * 新文案（TOP1 手机聊天模式 + 防踩雷底线 + 人设转译锁）必须进 prompt；
 * 本地私有约束（行为模式 / 功能列表 / 线下接管 / recency 钢印）必须原样保留。
 */

const user: UserProfile = { name: '小雨' } as UserProfile;
const makeChar = (overrides: Partial<CharacterProfile> = {}): CharacterProfile => ({
    id: `resp-${Math.random().toString(36).slice(2)}`,
    name: '小雪', avatar: '', description: '', systemPrompt: '', memories: [],
    hideSystemLogs: false, scheduleFeatureEnabled: false, ...overrides,
} as CharacterProfile);

const buildSystem = async (char: CharacterProfile, offlineConfig?: any): Promise<string> => {
    vi.spyOn(palace, 'injectMemoryPalace').mockImplementation(async c => {
        c.memoryPalaceInjection = ''; c.roomPlatesInjection = '';
        return { stages: [] } as any;
    });
    vi.spyOn(RealtimeContextManager, 'buildFullContext').mockResolvedValue('');
    const payload = await buildChatRequestPayload({
        char, userProfile: user, groups: [], emojis: [], categories: [],
        historyMsgs: [], contextLimit: 0, contextHighWaterMark: 0,
        recallEntryPoint: 'chat_app', realtimeConfig: { weatherEnabled: false } as any,
        offlineConfig,
    });
    return payload.systemPrompt;
};

describe('聊天回应原则 · 上游新文案已合入', () => {
    it('线上 TOP1 用新文案，明确线上状态不输出动作描写', async () => {
        const sys = await buildSystem(makeChar());
        expect(sys).toContain('【TOP 1｜手机聊天模式（最高优先级）】');
        expect(sys).toContain('严禁输出动作描写、神态描写或旁白');
        expect(sys).toContain('长短完全遵循你自己的说话习惯');
    });

    it('结构化防踩雷底线 + 弦外之音 + 人设转译锁都进 prompt', async () => {
        const sys = await buildSystem(makeChar());
        expect(sys).toContain('核心防踩雷底线');
        expect(sys).toContain('留意弦外之音');
        expect(sys).toContain('【人设转译锁｜极其重要】');
        expect(sys).toContain('严禁切换成冷静客服或心理咨询师口吻');
        expect(sys).toContain('语气、语速、温度和句长 100% 归 小雪 自己');
        expect(sys).toContain('情绪雷达先于表达');
    });

    it('本地私有行为模式与功能列表仍在（没被整段替换掉）', async () => {
        const sys = await buildSystem(makeChar());
        expect(sys).toContain('不要总是围绕用户转');
        expect(sys).toContain('[[SCENE:');
        expect(sys).toContain('[[MEMO:');
        expect(sys).toContain('[[PROMISE:');
        expect(sys).toContain('[[ACTION:COUPLE_INVITE]]');
        expect(sys).toContain('[[COLLECT:');
        expect(sys).toContain('[schedule_message');
    });

    it('recency 钢印（关于对方的表达 / 回到你自己 / 和 ta 相处的方式）保留原文', async () => {
        const sys = await buildSystem(makeChar());
        expect(sys).toContain('### 关于对方的表达（极其重要）');
        expect(sys).toContain('### 最后，回到你自己');
        expect(sys).toContain('和 ta 相处的方式（顺着 ta 当下，而不是回头算账）');
    });

    it('线下模式 TOP1 不被线上新文案覆盖', async () => {
        const sys = await buildSystem(makeChar(), { enabled: true });
        expect(sys).toContain('**TOP 1｜线下见面（本节最高优先级）**');
        expect(sys).toContain('不存在「切回线上」这回事');
        expect(sys).not.toContain('【TOP 1｜手机聊天模式（最高优先级）】');
    });
});
