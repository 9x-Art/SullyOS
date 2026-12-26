// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { useChatAI } from '../hooks/useChatAI';
import { KeepAlive } from './keepAlive';

vi.mock('../context/MusicContext', () => ({ useMusic: () => ({}), loadMusicHooks: () => null }));
vi.mock('./keepAlive', () => ({ KeepAlive: { start: vi.fn(), stop: vi.fn() } }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let current: ReturnType<typeof useChatAI>;
const container = document.createElement('div');
let root = createRoot(container);
function Probe({ charId = 'reply-test' }: { charId?: string }) {
    current = useChatAI({
        char: { id: charId, name: '甲' } as any, userProfile: { name: '用户' } as any,
        apiConfig: { baseUrl: 'https://example.test/v1' }, groups: [], emojis: [], categories: [],
        realtimeConfig: {} as any, addToast: vi.fn(), setMessages: vi.fn(), updateCharacter: vi.fn(),
    });
    return null;
}
afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks(); });

describe('useChatAI 请求生命周期', () => {
    it('连点去重；并行放行后切角色可独立触发、原角色占位保留；初始化失败释放可重试', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const startRejects: Array<(error: Error) => void> = [];
        vi.mocked(KeepAlive.start).mockImplementation(() => new Promise((_, reject) => { startRejects.push(reject); }));
        await act(async () => { root.render(createElement(Probe)); });
        const triggerA = current!.triggerAI;
        let first!: Promise<void>;
        await act(async () => {
            first = triggerA([]);
            await triggerA([]); // 同帧连点 → 去重，只跑一轮
        });
        expect(KeepAlive.start).toHaveBeenCalledTimes(1);
        expect(current!.isTyping).toBe(true);

        // 2026-10-19 并行放行：本地占位按角色记。切到另一角色 isTyping 归零，
        // 且可以立刻独立触发（KeepAlive.start 被第二次调用）。
        await act(async () => { root.render(createElement(Probe, { charId: 'other' })); });
        expect(current!.isTyping).toBe(false);
        let second!: Promise<void>;
        await act(async () => { second = current!.triggerAI([]); });
        expect(KeepAlive.start).toHaveBeenCalledTimes(2);
        expect(current!.isTyping).toBe(true);

        // 回到原角色：A 的按角色占位仍在（跨切换保留），重复触发被锁挡住不重复 start
        await act(async () => { root.render(createElement(Probe)); });
        expect(current!.isTyping).toBe(true);
        await act(async () => { await current!.triggerAI([]); });
        expect(KeepAlive.start).toHaveBeenCalledTimes(2);

        // A 初始化失败 → 只释放 A 的占位；B 仍在跑（当前看到的是 A，isTyping 归 false）
        await act(async () => { startRejects[0](new Error('初始化失败')); await first; });
        expect(current!.isTyping).toBe(false);

        // B 也失败收尾
        await act(async () => { startRejects[1](new Error('初始化失败')); await second; });

        // 卸载重进：占位已全部释放，失败后可重试
        act(() => root.unmount());
        root = createRoot(container);
        await act(async () => { root.render(createElement(Probe)); });
        expect(current!.isTyping).toBe(false);
        vi.mocked(KeepAlive.start).mockRejectedValue(new Error('再次失败'));
        await act(async () => { await current!.triggerAI([]); });
        expect(KeepAlive.start).toHaveBeenCalledTimes(3);
        expect(current!.isTyping).toBe(false);
    });
});
