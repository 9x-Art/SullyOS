import { describe, expect, it } from 'vitest';
import {
    parseSillyTavernRegex,
    mapStPlacement,
    importSillyTavernRegex,
    analyzeSillyTavernRegex,
} from './sillyTavernRegex';

const SAMPLE_ST_ARRAY = JSON.stringify([
    {
        scriptName: '去口头禅',
        findRegex: '嘿嘿',
        replaceString: '',
        trimStrings: ['[系统提示: 测试]'],
        placement: 1,
        disabled: false,
    },
    {
        scriptName: 'Prompt 改写',
        findRegex: '请尽量简短',
        replaceString: '控制在3句内',
        placement: 3,
        disabled: false,
    },
    {
        scriptName: '显示层规则',
        findRegex: '\\d+',
        replaceString: 'N',
        placement: 2,
        disabled: false,
    },
    {
        scriptName: '世界书规则',
        findRegex: 'foo',
        replaceString: 'bar',
        placement: 4,
        disabled: true,
    },
    {
        scriptName: '未填 placement',
        findRegex: '！+',
        replaceString: '！',
        disabled: false,
    },
]);

const SAMPLE_ST_OBJECT = JSON.stringify({
    version: 1,
    scripts: [
        { scriptName: 'A', findRegex: 'aaa', replaceString: 'bbb', placement: 1, disabled: false },
        { scriptName: 'B', findRegex: 'ccc', replaceString: 'ddd', placement: 0, disabled: true },
    ],
});

describe('parseSillyTavernRegex', () => {
    it('parses array format', () => {
        const scripts = parseSillyTavernRegex(SAMPLE_ST_ARRAY);
        expect(scripts).toHaveLength(5);
        expect(scripts[0].name).toBe('去口头禅');
        expect(scripts[0].find).toBe('嘿嘿');
        expect(scripts[0].trimStrings).toEqual(['[系统提示: 测试]']);
        expect(scripts[0].stPlacement).toBe(1);
        expect(scripts[1].stPlacement).toBe(3);
    });

    it('parses { scripts: [...] } wrapper', () => {
        const scripts = parseSillyTavernRegex(SAMPLE_ST_OBJECT);
        expect(scripts).toHaveLength(2);
        expect(scripts[1].stPlacement).toBe(0);
        expect(scripts[1].disabled).toBe(true);
    });

    it('skips entries without findRegex', () => {
        const scripts = parseSillyTavernRegex(JSON.stringify([
            { scriptName: '空', findRegex: '', replaceString: 'x', placement: 1 },
            { scriptName: '有效', findRegex: 'ok', replaceString: 'y', placement: 1 },
        ]));
        expect(scripts).toHaveLength(1);
        expect(scripts[0].name).toBe('有效');
    });

    it('throws on non-array / non-object input', () => {
        expect(() => parseSillyTavernRegex('"string"')).toThrow();
        expect(() => parseSillyTavernRegex('{}')).toThrow();
    });
});

describe('mapStPlacement', () => {
    it('maps AI output / prompt / user-input; skips others', () => {
        expect(mapStPlacement(1)).toBe(2);   // AI 输出 → 输出
        expect(mapStPlacement(3)).toBe(1);   // Prompt → 输入
        expect(mapStPlacement(0)).toBe(1);   // 用户输入 → 近似输入
        expect(mapStPlacement(null)).toBe(2); // 未填 → 默认输出
        expect(mapStPlacement(2)).toBeNull(); // 显示层 → 跳过
        expect(mapStPlacement(4)).toBeNull(); // 世界书 → 跳过
        expect(mapStPlacement(5)).toBeNull(); // 作者注释 → 跳过
    });
});

describe('importSillyTavernRegex', () => {
    it('converts importable scripts to RegexRule, skipping unsupported layers', () => {
        const rules = importSillyTavernRegex(SAMPLE_ST_ARRAY, 1234567890000);
        // 5 条里：placement 1→输出、3→输入、null→输出 = 3 条；2/4 跳过 = 2 条
        expect(rules).toHaveLength(3);
        expect(rules[0].placement).toBe(2);
        expect(rules[0].name).toBe('去口头禅');
        expect(rules[0].find).toBe('嘿嘿');
        expect(rules[0].trimStrings).toEqual(['[系统提示: 测试]']);
        expect(rules[1].placement).toBe(1); // Prompt → 输入
        expect(rules[2].placement).toBe(2); // 未填 → 输出
        expect(rules[0].enabled).toBe(true);
    });

    it('respects disabled flag', () => {
        const rules = importSillyTavernRegex(SAMPLE_ST_OBJECT, 1);
        // 2 条都 importable（1→输出、0→输入）
        expect(rules).toHaveLength(2);
        expect(rules[0].enabled).toBe(true);
        expect(rules[1].enabled).toBe(false);
    });

    it('produces unique ids', () => {
        const rules = importSillyTavernRegex(SAMPLE_ST_ARRAY, 999);
        const ids = new Set(rules.map(r => r.id));
        expect(ids.size).toBe(rules.length);
    });
});

describe('analyzeSillyTavernRegex', () => {
    it('reports importable vs skipped counts', () => {
        const info = analyzeSillyTavernRegex(SAMPLE_ST_ARRAY);
        expect(info.total).toBe(5);
        expect(info.importable).toBe(3);
        expect(info.skipped).toBe(2);
    });
});
