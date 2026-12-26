import { describe, expect, it, beforeEach } from 'vitest';
import { applyRegexRule, applyRegexRules, applyInputRegex, applyOutputRegex, compileRegex, testRegexRule, type RegexRule } from './regexEngine';
import { loadRegexRules, saveRegexRules, clearRegexRules } from './regexStorage';

const rule = (overrides: Partial<RegexRule> = {}): RegexRule => ({
    id: 'r1',
    name: '测试规则',
    find: 'foo',
    replace: 'bar',
    placement: 2,
    enabled: true,
    ...overrides,
});

describe('regexEngine', () => {
    it('replaces find with replace', () => {
        expect(applyRegexRule(rule(), 'say foo to me')).toBe('say bar to me');
    });

    it('supports capture groups', () => {
        const r = rule({ find: 'I love (\\w+)', replace: 'I adore $1' });
        expect(applyRegexRule(r, 'I love cats')).toBe('I adore cats');
    });

    it('supports /pattern/flags syntax', () => {
        const r = rule({ find: '/foo/gi', replace: 'bar' });
        expect(applyRegexRule(r, 'FOO foo')).toBe('bar bar');
    });

    it('trimStrings removes noise before replace', () => {
        const r = rule({ trimStrings: ['[系统提示: 测试]'] });
        expect(applyRegexRule(r, '你好 [系统提示: 测试] foo')).toBe('你好 bar');
    });

    it('disabled rule is a no-op', () => {
        const r = rule({ enabled: false });
        expect(applyRegexRule(r, 'say foo')).toBe('say foo');
    });

    it('invalid regex is a no-op', () => {
        const r = rule({ find: '([unclosed' });
        expect(applyRegexRule(r, 'foo')).toBe('foo');
    });

    it('applies only rules of matching placement', () => {
        const input = rule({ find: 'foo', replace: 'input', placement: 1 });
        const output = rule({ find: 'foo', replace: 'output', placement: 2 });
        expect(applyRegexRules('foo foo', [input, output], 1)).toBe('input input');
        expect(applyRegexRules('foo foo', [input, output], 2)).toBe('output output');
    });

    it('empty rules return text unchanged (zero-intrusion)', () => {
        expect(applyInputRegex('foo', [])).toBe('foo');
        expect(applyOutputRegex('foo', undefined)).toBe('foo');
    });

    it('testRegexRule reports matched + result', () => {
        const r = rule({ find: '(\\d+) 元', replace: '$1 RMB' });
        const t = testRegexRule(r, '花了 100 元');
        expect(t.matched).toBe(true);
        expect(t.result).toBe('花了 100 RMB');
    });

    it('compileRegex returns null for invalid patterns', () => {
        expect(compileRegex('')).toBeNull();
        expect(compileRegex('([broken')).toBeNull();
        expect(compileRegex('ok')).not.toBeNull();
    });
});

describe('regexStorage', () => {
    beforeEach(() => clearRegexRules());

    it('round-trips rules', () => {
        saveRegexRules([rule(), rule({ id: 'r2', find: 'x', replace: 'y', placement: 1 })]);
        const loaded = loadRegexRules();
        expect(loaded).toHaveLength(2);
        expect(loaded[0].find).toBe('foo');
        expect(loaded[1].placement).toBe(1);
    });

    it('filters malformed entries', () => {
        saveRegexRules([{ id: 'bad' } as unknown as RegexRule, rule()]);
        const loaded = loadRegexRules();
        expect(loaded).toHaveLength(1);
        expect(loaded[0].id).toBe('r1');
    });

    it('clears rules', () => {
        saveRegexRules([rule()]);
        clearRegexRules();
        expect(loadRegexRules()).toEqual([]);
    });
});
