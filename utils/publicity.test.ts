import { describe, expect, it } from 'vitest';
import { parsePublicityDirectives } from './publicity';

describe('publicity 对外关系状态 · 指令解析', () => {
    it('解析一行 who：text，剥掉标签', () => {
        const r = parsePublicityDirectives('好，我知道了<publicity>她妈妈：还不知道我们在一起</publicity>');
        expect(r.text).toBe('好，我知道了');
        expect(r.lines).toEqual([{ who: '她妈妈', text: '还不知道我们在一起' }]);
    });

    it('同一段多行、分号分隔都能解析', () => {
        const r = parsePublicityDirectives('<publicity>同事：知道我们在一起\n朋友圈：只发过一次合照；她妈妈：还不知道</publicity>');
        expect(r.lines).toHaveLength(3);
        expect(r.lines[0].who).toBe('同事');
        expect(r.lines[2].who).toBe('她妈妈');
    });

    it('空值 = 删除该行（text 为空串）', () => {
        const r = parsePublicityDirectives('<publicity>她妈妈：</publicity>');
        expect(r.lines).toEqual([{ who: '她妈妈', text: '' }]);
    });

    it('note 属性解析成对外说定的规则', () => {
        const r = parsePublicityDirectives('<publicity note="暂时不公开">同事：知道了</publicity>');
        expect(r.note).toBe('暂时不公开');
        expect(r.lines).toHaveLength(1);
    });

    it('evidence 属性挂到每条', () => {
        const r = parsePublicityDirectives('<publicity evidence="我跟我妈说了">她妈妈：知道了</publicity>');
        expect(r.lines[0].evidence).toBe('我跟我妈说了');
    });

    it('没有 publicity 标签时原样返回', () => {
        const r = parsePublicityDirectives('普通回复，没有标签');
        expect(r.text).toBe('普通回复，没有标签');
        expect(r.lines).toHaveLength(0);
    });
});
