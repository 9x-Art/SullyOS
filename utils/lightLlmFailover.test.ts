import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildLightLlmTargets, withLightLlmFailover, fetchLightLlmModels, postLightChatCompletion } from './lightLlmFailover';

describe('buildLightLlmTargets', () => {
    it('主配置 + 备用按顺序返回，并裁掉不完整条目', () => {
        const targets = buildLightLlmTargets({
            baseUrl: 'https://a.example.com/v1/', apiKey: 'k-a', model: 'm-a',
            fallbacks: [
                { baseUrl: 'https://b.example.com/v1', apiKey: 'k-b', model: 'm-b' },
                { baseUrl: '', apiKey: 'k-c', model: 'm-c' },          // 缺 baseUrl → 丢
                { baseUrl: 'https://d.example.com/v1', apiKey: '', model: 'm-d' }, // 缺 key → 丢
            ],
        });
        expect(targets.map(t => t.model)).toEqual(['m-a', 'm-b']);
        expect(targets[0].baseUrl).toBe('https://a.example.com/v1');   // 去掉尾部斜杠
    });

    it('没配 fallbacks 时行为与单条一致（向后兼容）', () => {
        expect(buildLightLlmTargets({ baseUrl: 'https://a/v1', apiKey: 'k', model: 'm' })).toHaveLength(1);
        expect(buildLightLlmTargets(null)).toEqual([]);
    });

    it('去重：完全相同的条目只留一次', () => {
        const dup = { baseUrl: 'https://a/v1', apiKey: 'k', model: 'm' };
        expect(buildLightLlmTargets({ ...dup, fallbacks: [dup] })).toHaveLength(1);
    });
});

describe('withLightLlmFailover', () => {
    it('第一个成功就不碰备用', async () => {
        const run = vi.fn(async (t: { model: string }) => `ok:${t.model}`);
        const result = await withLightLlmFailover(
            [{ baseUrl: 'a', apiKey: 'k', model: 'first' }, { baseUrl: 'b', apiKey: 'k', model: 'second' }],
            run,
        );
        expect(result).toBe('ok:first');
        expect(run).toHaveBeenCalledTimes(1);
    });

    it('前面失败自动换下一个，并回报切换', async () => {
        const onFallback = vi.fn();
        const run = vi.fn(async (t: { model: string }) => {
            if (t.model !== 'third') throw new Error(`boom:${t.model}`);
            return 'ok:third';
        });
        const result = await withLightLlmFailover(
            [
                { baseUrl: 'a', apiKey: 'k', model: 'first' },
                { baseUrl: 'b', apiKey: 'k', model: 'second' },
                { baseUrl: 'c', apiKey: 'k', model: 'third' },
            ],
            run,
            onFallback,
        );
        expect(result).toBe('ok:third');
        expect(run).toHaveBeenCalledTimes(3);
        expect(onFallback).toHaveBeenCalledTimes(2);
    });

    it('全部失败时抛最后一个错误', async () => {
        await expect(withLightLlmFailover(
            [{ baseUrl: 'a', apiKey: 'k', model: 'x' }, { baseUrl: 'b', apiKey: 'k', model: 'y' }],
            async (t: { model: string }) => { throw new Error(`fail:${t.model}`); },
        )).rejects.toThrow('fail:y');
    });

    it('没有可用目标时明确报错', async () => {
        await expect(withLightLlmFailover([], async () => 'never')).rejects.toThrow('未配置副 API');
    });
});

describe('fetchLightLlmModels', () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    it('解析 OpenAI 兼容 /models，去重并排序', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({
            ok: true,
            json: async () => ({ data: [{ id: 'gpt-b' }, { id: 'gpt-a' }, { id: 'gpt-a' }] }),
        })));
        await expect(fetchLightLlmModels('https://api.example.com/v1/', 'sk-x')).resolves.toEqual(['gpt-a', 'gpt-b']);
    });

    it('非 2xx 抛错（UI 提示手填）', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })));
        await expect(fetchLightLlmModels('https://api.example.com/v1', 'sk-x')).rejects.toThrow('HTTP 404');
    });

    it('缺 baseUrl 直接拒绝', async () => {
        await expect(fetchLightLlmModels('', 'sk-x')).rejects.toThrow('先填 BASE URL');
    });
});

describe('postLightChatCompletion', () => {
    afterEach(() => { vi.unstubAllGlobals(); });

    it('非 2xx 抛错（作为换备用的信号）', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 429, text: async () => 'rate limited' })));
        await expect(postLightChatCompletion({ baseUrl: 'https://a/v1', apiKey: 'k', model: 'm' }, {}))
            .rejects.toThrow(/HTTP 429/);
    });

    it('成功但无 choices 也抛错', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}) })));
        await expect(postLightChatCompletion({ baseUrl: 'https://a/v1', apiKey: 'k', model: 'm' }, {}))
            .rejects.toThrow(/choices/);
    });
});
