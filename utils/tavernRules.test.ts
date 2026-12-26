import { describe, expect, it } from 'vitest';
import { buildTavernMarkerInstructions, hasTavernMarkup, parseTavernMarkup } from './tavernRules';

describe('酒馆正则标记引擎（P1）', () => {
    it('拆出文本段与状态栏卡段，正文与标记分离', () => {
        const text = '她把杯子推过来，指尖有些凉。\n\n[[TAVERN:STATUS]]\n好感度: 72/100\n体力: 45/100\n[[/TAVERN]]';
        const segs = parseTavernMarkup(text);
        expect(segs).toHaveLength(2);
        expect(segs[0].kind).toBe('text');
        expect(segs[0].kind === 'text' && segs[0].text).toContain('指尖有些凉');
        expect(segs[1].kind).toBe('card');
        if (segs[1].kind === 'card') {
            expect(segs[1].card.type).toBe('status');
            expect(segs[1].card.values['好感度']).toBe('72/100');
            expect(segs[1].card.values['体力']).toBe('45/100');
        }
    });

    it('属性面板卡可解析文字字段', () => {
        const segs = parseTavernMarkup('[[TAVERN:PROFILE]]\n心情: 雀跃\n位置: 巷口咖啡店\n[[/TAVERN]]');
        expect(segs).toHaveLength(1);
        expect(segs[0].kind === 'card' && segs[0].card.values['位置']).toBe('巷口咖啡店');
    });

    it('未闭合/未知类型块原样保留为文本，不吞正文', () => {
        expect(parseTavernMarkup('[[TAVERN:STATUS]]\n好感度: 1/10')[0].kind).toBe('text');
        expect(parseTavernMarkup('[[TAVERN:UNKNOWN]]\nx: 1\n[[/TAVERN]]')[0].kind).toBe('text');
    });

    it('提示词含两种标记示例且无原始 HTML', () => {
        const prompt = buildTavernMarkerInstructions();
        expect(prompt).toContain('[[TAVERN:STATUS]]');
        expect(prompt).toContain('[[TAVERN:PROFILE]]');
        expect(hasTavernMarkup(prompt)).toBe(true);
    });
});
