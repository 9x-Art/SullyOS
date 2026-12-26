/**
 * 2026-12-08：原 coreFacts（角色五栏）已下线，本文件改锁「全局世界常识」装配。
 * 反向断言：角色的 coreFacts 即使有数据也不再注入。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { buildChatRequestPayload } from './chatRequestPayload';
import * as palace from './memoryPalace/pipeline';
import { RealtimeContextManager } from './realtimeContext';
import { GLOBAL_COMMON_SENSE_KEY, setGlobalCommonSense } from './globalCommonSense';
import type { CharacterProfile, UserProfile } from '../types';

const user: UserProfile = { name: '小雨' } as UserProfile;

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
});

const makeChar = (coreFacts?: CharacterProfile['coreFacts']): CharacterProfile => ({
    id: `cf-${Math.random().toString(36).slice(2)}`,
    name: '小雪', avatar: '', description: '', systemPrompt: '', memories: [],
    hideSystemLogs: false, scheduleFeatureEnabled: false,
    ...(coreFacts ? { coreFacts } : {}),
} as CharacterProfile);

const buildSystem = async (char: CharacterProfile, historyMsgs: any[] = []): Promise<string> => {
    vi.spyOn(palace, 'injectMemoryPalace').mockImplementation(async c => {
        c.memoryPalaceInjection = ''; c.roomPlatesInjection = '';
        return { stages: [] } as any;
    });
    vi.spyOn(RealtimeContextManager, 'buildFullContext').mockResolvedValue('');
    const payload = await buildChatRequestPayload({
        char, userProfile: user, groups: [], emojis: [], categories: [],
        historyMsgs, contextLimit: historyMsgs.length, contextHighWaterMark: 0,
        recallEntryPoint: 'chat_app', realtimeConfig: { weatherEnabled: false } as any,
    });
    return payload.systemPrompt;
};

describe('全局世界常识 · 主聊装配集成', () => {
    beforeEach(() => { store.clear(); });

    it('全局常识进 system 全文，全文保留（不截断）', async () => {
        setGlobalCommonSense('这个世界有超能力，但普通人不知道。\nA 和 B 是宿敌，见面必吵。');
        const sys = await buildSystem(makeChar());
        expect(sys).toContain('这个世界所有人都知道的常识');
        expect(sys).toContain('这个世界有超能力，但普通人不知道。');
        expect(sys).toContain('A 和 B 是宿敌，见面必吵。');
    });

    it('卡片落在 volatileTail（历史之后），不在 stable 开头', async () => {
        setGlobalCommonSense('每年 12 月这里会下雪。');
        vi.spyOn(palace, 'injectMemoryPalace').mockImplementation(async c => {
            c.memoryPalaceInjection = ''; c.roomPlatesInjection = '';
            return { stages: [] } as any;
        });
        vi.spyOn(RealtimeContextManager, 'buildFullContext').mockResolvedValue('');
        const payload = await buildChatRequestPayload({
            char: makeChar(), userProfile: user, groups: [], emojis: [], categories: [],
            historyMsgs: [], contextLimit: 0, contextHighWaterMark: 0,
            recallEntryPoint: 'chat_app', realtimeConfig: { weatherEnabled: false } as any,
        });
        const tailIdx = payload.fullMessages.findIndex(m =>
            typeof m.content === 'string' && m.content.includes('这个世界所有人都知道的常识'));
        expect(tailIdx).toBeGreaterThan(-1);
        expect(tailIdx).toBe(payload.fullMessages.length - 1);
    });

    it('角色 coreFacts 不再注入（反向断言）', async () => {
        setGlobalCommonSense('世界常识内容');
        const sys = await buildSystem(makeChar({
            schedule: '每天上午九点上班，傍晚六点下班。',
            identity: '二十八岁，插画师',
            taboos: '不喜欢被问前任',
        }));
        expect(sys).not.toContain('关于 小雪 自己的固定事实');
        expect(sys).not.toContain('作息：每天上午九点上班');
        expect(sys).not.toContain('TA 不爱被问的话题');
    });

    it('没填全局常识：零注入', async () => {
        const sys = await buildSystem(makeChar());
        expect(sys).not.toContain('这个世界所有人都知道的常识');
        expect(store.has(GLOBAL_COMMON_SENSE_KEY)).toBe(false);
    });
});
