import { describe, expect, it } from 'vitest';
import { parseStageDirectives, buildRelationArchiveInjection } from './relationArchive';
import type { CharacterProfile } from '../types';

const baseChar: CharacterProfile = {
    id: 'c1', name: '阿澈', avatar: '', description: '', systemPrompt: '', memories: [],
} as CharacterProfile;

describe('关系档案 · stage 解析', () => {
    it('解析 JSON 形式的 stage 标签', () => {
        const r = parseStageDirectives('好<stage>{"label":"恋人","summary":"在一起了","temp":62,"mood":"亲密"}</stage>');
        expect(r.text).toBe('好');
        expect(r.stage?.label).toBe('恋人');
        expect(r.stage?.summary).toBe('在一起了');
        expect(r.temp).toBe(62);
        expect(r.weatherMood).toBe('亲密');
    });

    it('解析属性形式的 stage 标签', () => {
        const r = parseStageDirectives('<stage label="暧昧" summary="还没说破" temp="45" evidence="她说想你"></stage>');
        expect(r.stage?.label).toBe('暧昧');
        expect(r.temp).toBe(45);
        expect(r.stage?.evidence).toBe('她说想你');
    });

    it('label 限 8 字（关系性质，不是长描述）', () => {
        const r = parseStageDirectives('<stage label="非常非常要好的恋人关系" summary="x"></stage>');
        expect(r.stage?.label?.length).toBeLessThanOrEqual(8);
    });

    it('temp 越界会夹紧到 0-100', () => {
        expect(parseStageDirectives('<stage temp="180"></stage>').temp).toBe(100);
        expect(parseStageDirectives('<stage temp="-20"></stage>').temp).toBe(0);
    });

    it('没有标签时原样返回', () => {
        const r = parseStageDirectives('普通回复');
        expect(r.text).toBe('普通回复');
        expect(r.stage).toBeUndefined();
    });
});

describe('关系档案 · 注入块', () => {
    it('空档案不注入', () => {
        expect(buildRelationArchiveInjection(baseChar)).toBe('');
    });

    it('有阶段和温度时注入，且带「不写某一方性格」铁律', () => {
        const out = buildRelationArchiveInjection({
            ...baseChar,
            relationStage: { label: '恋人', summary: '在一起了', now: '甜' },
            relationTemp: 60,
        });
        expect(out).toContain('【恋人】');
        expect(out).toContain('关系温度：60');
        expect(out).toContain('不写某一方性格');
    });

    it('14 天走势只显示最近条目', () => {
        const out = buildRelationArchiveInjection({
            ...baseChar,
            relationWeather: Array.from({ length: 20 }, (_, i) => ({ date: `2026-11-${String(i + 1).padStart(2, '0')}`, mood: `心情${i}` })),
        });
        expect(out).toContain('最近 14 天');
        expect(out).not.toContain('心情0');
    });
});
