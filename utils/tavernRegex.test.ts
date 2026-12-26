import { describe, it, expect } from 'vitest';
import { applyTavernOutputRegex, importTavernRegex, exportTavernRegex } from './tavernRegex';
import type { RegexRule } from './regexEngine';

const ST_JSON = JSON.stringify([
    { scriptName: '去口头禅', findRegex: '嘿嘿', replaceString: '', placement: 1, disabled: false },
    { scriptName: '输入改写', findRegex: 'foo', replaceString: 'bar', placement: 3, disabled: false }, // Prompt → 跳过
    { scriptName: 'HTML注入', findRegex: 'x', replaceString: '<script>alert(1)</script>', placement: 1, disabled: false },
]);

describe('酒馆专属正则（P2-B，隔离于主聊正则）', () => {
    it('导入只取 AI Output，跳过 Prompt 层，去重', () => {
        const first = importTavernRegex(ST_JSON, [], 1);
        // 两条 placement=1（去口头禅 + HTML注入）应导入，placement=3 跳过
        expect(first.rules).toHaveLength(2);
        expect(first.rules.every(r => r.placement === 2)).toBe(true);
        expect(first.info.importable).toBe(2);
        const second = importTavernRegex(ST_JSON, first.rules, 2);
        expect(second.info.added).toBe(0); // 再导一次不重复
        expect(second.rules).toHaveLength(2);
    });

    it('输出正则只做纯文本替换：命中即替换，未启用跳过', () => {
        const rules: RegexRule[] = [
            { id: '1', find: '嘿嘿', replace: '', placement: 2, enabled: true },
            { id: '2', find: 'foo', replace: 'bar', placement: 2, enabled: false },
        ];
        expect(applyTavernOutputRegex('他嘿嘿笑了', rules)).toBe('他笑了');
        expect(applyTavernOutputRegex('foo bar', rules)).toBe('foo bar');
    });

    it('非法正则不抛、文本原样', () => {
        const rules: RegexRule[] = [{ id: 'x', find: '[', replace: '', placement: 2, enabled: true }];
        expect(applyTavernOutputRegex('[abc', rules)).toBe('[abc');
    });

    it('导出为 ST 兼容结构（placement=1=AI Output）', () => {
        const rules: RegexRule[] = [{ id: '1', name: '测试', find: 'a', replace: 'b', placement: 2, enabled: true }];
        const out = JSON.parse(exportTavernRegex(rules));
        expect(out[0].scriptName).toBe('测试');
        expect(out[0].findRegex).toBe('a');
        expect(out[0].placement).toBe(1);
    });
});
