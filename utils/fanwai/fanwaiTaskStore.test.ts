// utils/fanwai/fanwaiTaskStore.test.ts
// 番外后台生成回归守卫：切到别的 App 后生成结果不丢；按角色分开存；就绪优先于生成中；
// 深链点开后消费一次即收起；同角色重起一篇时旧结果不能覆盖新任务。
import { beforeEach, describe, expect, it } from 'vitest';
import { fanwaiTaskStore, type FanwaiTaskStartOpts } from './fanwaiTaskStore';

const flush = () => new Promise(r => setTimeout(r, 0));
const opts = (charId: string, charName: string, runner: FanwaiTaskStartOpts['runner']): FanwaiTaskStartOpts => ({
    charId, charName, kind: 'generate', source: 'generator', runner,
});

describe('fanwaiTaskStore', () => {
    beforeEach(() => {
        for (const id of ['c1', 'c2']) fanwaiTaskStore.clear(id);
        fanwaiTaskStore.clearDeepLink();
    });

    it('start 同步进入 loading，完成后可消费一次并收起提示', async () => {
        let resolve!: (v: any) => void;
        const runner = () => new Promise<{ ok: true; data: Record<string, unknown> }>(r => { resolve = r; });

        fanwaiTaskStore.start(opts('c1', '小甲', runner));
        expect(fanwaiTaskStore.get()).toMatchObject({ status: 'loading', charId: 'c1', charName: '小甲', kind: 'generate', source: 'generator' });
        expect(fanwaiTaskStore.consume('c1')).toBeNull(); // loading 不取走

        resolve({ ok: true, data: { content: '番外正文', format: 'text' } });
        await flush();

        expect(fanwaiTaskStore.get()).toMatchObject({ status: 'ready', charId: 'c1', payload: { content: '番外正文' } });
        const entry = fanwaiTaskStore.consume('c1');
        expect(entry).toMatchObject({ status: 'ready', payload: { content: '番外正文' } });
        expect(fanwaiTaskStore.get().status).toBe('idle');
        expect(fanwaiTaskStore.consume('c1')).toBeNull();
    });

    it('按角色分开存，ready 优先于 loading，两个角色互不覆盖', async () => {
        let resolveB!: (v: any) => void;
        const runner = (id: string) => id === 'c1'
            ? Promise.resolve({ ok: true as const, data: { content: '甲的番外' } })
            : new Promise<{ ok: true; data: Record<string, unknown> }>(r => { resolveB = r; });

        fanwaiTaskStore.start(opts('c1', '小甲', () => runner('c1')));
        fanwaiTaskStore.start(opts('c2', '小乙', () => runner('c2')));
        await flush();

        expect(fanwaiTaskStore.getFor('c1')).toMatchObject({ status: 'ready', payload: { content: '甲的番外' } });
        expect(fanwaiTaskStore.getFor('c2').status).toBe('loading');
        expect(fanwaiTaskStore.get()).toMatchObject({ status: 'ready', charId: 'c1' });

        resolveB({ ok: true, data: { content: '乙的番外' } });
        await flush();
        expect(fanwaiTaskStore.getFor('c2')).toMatchObject({ status: 'ready', payload: { content: '乙的番外' } });
        expect(fanwaiTaskStore.getFor('c1')).toMatchObject({ status: 'ready', payload: { content: '甲的番外' } });
    });

    it('深链点开后带 deepLink 标记，消费即清', async () => {
        fanwaiTaskStore.start(opts('c1', '小甲', () => Promise.resolve({ ok: true as const, data: { content: '正文' } })));
        await flush();

        fanwaiTaskStore.requestOpen('c1');
        expect(fanwaiTaskStore.getDeepLink()).toBe('c1');
        expect(fanwaiTaskStore.get()).toMatchObject({ status: 'ready', deepLink: true });

        fanwaiTaskStore.consume('c1');
        expect(fanwaiTaskStore.getDeepLink()).toBeNull();
        expect(fanwaiTaskStore.get().status).toBe('idle');
    });

    it('runner 失败落成 error，可被消费用于重试', async () => {
        fanwaiTaskStore.start(opts('c1', '小甲', () => Promise.resolve({ ok: false as const, reason: 'no_api' })));
        await flush();
        expect(fanwaiTaskStore.get()).toMatchObject({ status: 'error', reason: 'no_api' });
        expect(fanwaiTaskStore.consume('c1')).toMatchObject({ status: 'error' });
    });

    it('runner 抛异常也落成 error，不卡死在 loading', async () => {
        fanwaiTaskStore.start(opts('c1', '小甲', () => Promise.reject(new Error('network down'))));
        await flush();
        expect(fanwaiTaskStore.get()).toMatchObject({ status: 'error', reason: 'api_error', errorMessage: 'network down' });
        fanwaiTaskStore.clear('c1');
    });

    it('同角色重起一篇后，旧任务迟到结果也不会覆盖新任务', async () => {
        const resolvers: ((v: any) => void)[] = [];
        const runner = () => new Promise<{ ok: true; data: Record<string, unknown> }>(r => { resolvers.push(r); });

        fanwaiTaskStore.start(opts('c1', '小甲', runner));
        const firstAt = (fanwaiTaskStore.getFor('c1') as { startedAt: number }).startedAt;
        fanwaiTaskStore.start(opts('c1', '小甲', runner));
        const secondAt = (fanwaiTaskStore.getFor('c1') as { startedAt: number }).startedAt;
        expect(secondAt).toBeGreaterThanOrEqual(firstAt);

        resolvers[1]({ ok: true, data: { content: '新番外' } });
        await flush();
        expect(fanwaiTaskStore.getFor('c1')).toMatchObject({ status: 'ready', payload: { content: '新番外' }, startedAt: secondAt });

        resolvers[0]({ ok: true, data: { content: '旧番外' } });
        await flush();
        expect(fanwaiTaskStore.getFor('c1')).toMatchObject({ status: 'ready', payload: { content: '新番外' }, startedAt: secondAt });
    });

    it('书架续写任务带 kind/source/storyId，完成后消费拿到回填 payload', async () => {
        let resolve!: (v: any) => void;
        fanwaiTaskStore.start({
            charId: 'c1', charName: '小甲', kind: 'continue', source: 'shelf', storyId: 'story-1',
            runner: () => new Promise<{ ok: true; data: Record<string, unknown> }>(r => { resolve = r; }),
        });
        expect(fanwaiTaskStore.get()).toMatchObject({
            status: 'loading', kind: 'continue', source: 'shelf', storyId: 'story-1', charId: 'c1',
        });
        expect(fanwaiTaskStore.consume('c1')).toBeNull();

        resolve({ ok: true, data: { content: '续写片段', storyId: 'story-1' } });
        await flush();

        expect(fanwaiTaskStore.get()).toMatchObject({ status: 'ready', kind: 'continue', source: 'shelf', storyId: 'story-1' });
        const entry = fanwaiTaskStore.consume('c1');
        expect(entry).toMatchObject({ status: 'ready', kind: 'continue', payload: { content: '续写片段' } });
        expect(fanwaiTaskStore.get().status).toBe('idle');
    });

    it('续写与生成混用时，同角色旧任务迟到结果也不覆盖新任务', async () => {
        const resolvers: ((v: any) => void)[] = [];
        const runner = () => new Promise<{ ok: true; data: Record<string, unknown> }>(r => { resolvers.push(r); });

        fanwaiTaskStore.start({ charId: 'c1', charName: '小甲', kind: 'continue', source: 'shelf', runner });
        fanwaiTaskStore.start(opts('c1', '小甲', runner));
        await flush();

        resolvers[1]({ ok: true, data: { content: '新番外' } });
        await flush();
        expect(fanwaiTaskStore.getFor('c1')).toMatchObject({ status: 'ready', kind: 'generate', payload: { content: '新番外' } });

        resolvers[0]({ ok: true, data: { content: '旧续写' } });
        await flush();
        expect(fanwaiTaskStore.getFor('c1')).toMatchObject({ status: 'ready', kind: 'generate', payload: { content: '新番外' } });
    });
});
