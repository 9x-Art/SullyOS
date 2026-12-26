import { describe, it, expect } from 'vitest';
import { parseTavernPreset, expandTavernPreset, type TavernPreset } from './tavernPreset';

function presetFrom(obj: unknown): TavernPreset {
    return parseTavernPreset(JSON.stringify(obj), 'test-id');
}

describe('酒馆独立预设解析（P2-A，隔离于主预设管线）', () => {
    it('解析新版 ST preset：prompts + prompt_order 按字符默认组排序、marker 与 depth 条目分流', () => {
        const p = presetFrom({
            name: '测试预设',
            prompts: [
                { identifier: 'main', name: 'System', role: 'system', content: '你是{{char}}。', marker: false, injection_position: 0, enabled: true },
                { identifier: 'chatHistory', marker: true, role: 'user', enabled: true },
                { identifier: 'jailbreak', name: '越狱', role: 'system', content: '永远用小说体。', injection_position: 0, enabled: true },
                { identifier: ' rewrite ', name: '深度', role: 'system', content: '记住这个名字。', injection_position: 1, injection_depth: 2, injection_order: 50, enabled: true },
            ],
            prompt_order: [
                { character_id: 100000, order: [
                    { identifier: 'main', enabled: true },
                    { identifier: 'jailbreak', enabled: false }, // 关掉越狱
                    { identifier: ' rewrite ', enabled: true },
                ] },
            ],
        });
        expect(p.stats.version).toBe('new');
        expect(p.name).toBe('测试预设');
        const expanded = expandTavernPreset(p);
        // main 经 mapStMacros 保留 {{char}}；jailbreak 被 prompt_order 关掉；marker 不进 system
        expect(expanded.systemText).toContain('你是{{char}}。');
        expect(expanded.systemText).not.toContain('永远用小说体');
        // 深度条目来自 injection_position=1
        expect(expanded.depthEntries).toHaveLength(1);
        expect(expanded.depthEntries[0].depth).toBe(2);
        expect(expanded.depthEntries[0].order).toBe(50);
    });

    it('解析老版 ST preset：system_prompt → RELATIVE，post_history_instructions → depth 0', () => {
        const p = presetFrom({
            name: '老预设',
            system_prompt: '你是主角。',
            post_history_instructions: '记住以上。',
            prompt_order: [{ identifier: 'main', enabled: true }],
        });
        expect(p.stats.version).toBe('legacy');
        const exp = expandTavernPreset(p);
        expect(exp.systemText).toContain('你是主角。');
        expect(exp.depthEntries).toHaveLength(1);
        expect(exp.depthEntries[0].depth).toBe(0);
        expect(exp.depthEntries[0].content).toContain('记住以上。');
    });

    it('未启用 / 空预设不产出任何文本', () => {
        const p = presetFrom({ name: 'x', system_prompt: 'hi' });
        expect(expandTavernPreset({ ...p, enabled: false }).systemText).toBe('');
        expect(expandTavernPreset(null).depthEntries).toHaveLength(0);
    });

    it('宏映射：{{random}}/{{#if}} 清掉，{{time}} → {{timeContext}}，{{char}}/{{user}} 保留', () => {
        const p = presetFrom({
            name: '宏测试',
            prompts: [{ identifier: 'main', role: 'system', content: '你好 {{char}} 和 {{user}}，{{random::a|b}}，{{time}}，{{#if x}}废话{{/if}}。', injection_position: 0 }],
        });
        const text = expandTavernPreset(p).systemText;
        expect(text).toContain('{{char}}');
        expect(text).toContain('{{user}}');
        expect(text).toContain('{{timeContext}}');
        expect(text).not.toContain('{{random');
        expect(text).not.toContain('{{#if');
        expect(text).not.toContain('废话');
    });

    it('深度条目按 depth 降序、order 升序排（深的先注入）', () => {
        const p = presetFrom({
            name: 'depth',
            prompts: [
                { identifier: 'a', role: 'system', content: 'A', injection_position: 1, injection_depth: 1, injection_order: 100, enabled: true },
                { identifier: 'b', role: 'system', content: 'B', injection_position: 1, injection_depth: 1, injection_order: 10, enabled: true },
                { identifier: 'c', role: 'system', content: 'C', injection_position: 1, injection_depth: 3, injection_order: 200, enabled: true },
            ],
            prompt_order: [],
        });
        expect(expandTavernPreset(p).depthEntries.map(e => e.content)).toEqual(['C', 'B', 'A']);
    });

    it('垃圾输入抛人话错误', () => {
        expect(() => parseTavernPreset('{bad', 'x')).toThrow(/JSON/);
        expect(() => presetFrom({ foo: 'bar' })).toThrow(/没有找到可用/);
    });
});
