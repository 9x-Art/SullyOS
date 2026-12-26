// 他的日记 · 生成管线测试（prompt 构建 + 骨架校验）
import { describe, it, expect } from 'vitest';
import { buildSoloDiaryPrompt, getLocalDateStr } from './soloDiary';

const char = {
    id: 'c1',
    name: '程雨诺',
    systemPrompt: '温柔牧场主',
    personality: '',
    description: '',
    scenario: '',
    memoryPalaceEnabled: false,
} as any;

describe('他的日记 · buildSoloDiaryPrompt', () => {
    it('核心要素齐全：自由写作指令 + 不回应定位 + JSON 格式', () => {
        const p = buildSoloDiaryPrompt({
            char,
            userName: '阿澈',
            recentContext: '[10:00] User: 早安',
            stickerContext: '',
            today: '2026-09-05',
        });
        expect(p).toContain('Solo Diary Mode');
        expect(p).toContain('只属于你自己的日记');
        expect(p).toContain('不是回复');
        expect(p).toContain('阿澈');
        expect(p).toContain('程雨诺');
        expect(p).toContain('2026-09-05');
        expect(p).toContain('[RECENT LOGS START]');
        expect(p).toContain('paperStyle');
        expect(p).toContain('"stickers"');
    });

    it('内容自由：不包含「不许写用户」类限制', () => {
        const p = buildSoloDiaryPrompt({
            char,
            userName: '阿澈',
            recentContext: '',
            stickerContext: '',
            today: '2026-09-05',
        });
        expect(p).not.toMatch(/不要?(提及|写到|出现).{0,6}阿澈/);
        expect(p).toContain('也可以写关于 阿澈');
    });
});

describe('他的日记 · getLocalDateStr', () => {
    it('产出 YYYY-MM-DD', () => {
        expect(getLocalDateStr(new Date(2026, 8, 5, 23, 59))).toBe('2026-09-05');
        expect(getLocalDateStr(new Date(2026, 0, 1))).toBe('2026-01-01');
    });
});
