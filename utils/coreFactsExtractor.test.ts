import { describe, it, expect, vi } from 'vitest';
import { buildCoreFactsExtractionPrompt, extractCoreFacts, normalizeExtraction } from './coreFactsExtractor';
import * as safeApi from './safeApi';
import type { CharacterProfile } from '../types';

const char = (overrides: Partial<CharacterProfile> = {}): CharacterProfile => ({
    id: 'c1', name: '小雪', avatar: '', description: '', systemPrompt: '', memories: [],
    ...overrides,
} as CharacterProfile);

describe('coreFactsExtractor · buildCoreFactsExtractionPrompt', () => {
    it('把描述/人设/世界观/世界书都拼进去', () => {
        const c = char({
            description: '用户备注',
            systemPrompt: '你是插画师，每天九点上班。',
            worldview: '住在杭州',
            mountedWorldbooks: [{ id: 'w1', title: '作息', content: '六点下班，周末睡懒觉', category: '生活' }],
        });
        const p = buildCoreFactsExtractionPrompt(c);
        expect(p).toContain('用户备注');
        expect(p).toContain('每天九点上班');
        expect(p).toContain('住在杭州');
        expect(p).toContain('【作息】');
        expect(p).toContain('六点下班');
    });
    it('意识系角色提示外貌栏留空', () => {
        expect(buildCoreFactsExtractionPrompt(char({ scheduleStyle: 'mindful' }))).toContain('外貌栏请留空');
        expect(buildCoreFactsExtractionPrompt(char({ scheduleStyle: 'lifestyle' }))).not.toContain('外貌栏请留空');
    });
    it('停用的世界书不进 prompt', () => {
        const c = char({
            mountedWorldbooks: [{ id: 'w1', title: '停用条目', content: '秘密内容', category: 'x', disable: true }],
        });
        expect(buildCoreFactsExtractionPrompt(c)).not.toContain('秘密内容');
    });
});

describe('coreFactsExtractor · normalizeExtraction', () => {
    it('保留五栏字符串，过滤占位', () => {
        const out = normalizeExtraction({
            schedule: '九点上班',
            identity: '  二十八岁  ',
            appearance: '无',
            preferences: '爱喝冰美式',
            taboos: 'N/A',
        });
        expect(out).toEqual({ schedule: '九点上班', identity: '二十八岁', preferences: '爱喝冰美式' });
    });
    it('非对象/非字符串安全', () => {
        expect(normalizeExtraction(null)).toEqual({});
        expect(normalizeExtraction({ schedule: 123, identity: {}, appearance: [] })).toEqual({});
    });
});

describe('coreFactsExtractor · extractCoreFacts', () => {
    const apiConfig = { baseUrl: 'https://api.test/v1/', apiKey: 'k', model: 'm' };

    it('缺 key 直接返回 null，不发请求', async () => {
        const spy = vi.spyOn(safeApi, 'safeFetchJson');
        expect(await extractCoreFacts({ char: char(), apiConfig: { ...apiConfig, apiKey: '' } })).toBeNull();
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
    });

    it('解析模型 JSON 输出成候选', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue({
            choices: [{ message: { content: '{"schedule":"每天九点上班，六点下班","identity":"插画师","appearance":"","preferences":"","taboos":""}' } }],
        });
        const out = await extractCoreFacts({ char: char(), apiConfig });
        expect(out).toEqual({ schedule: '每天九点上班，六点下班', identity: '插画师' });
        vi.restoreAllMocks();
    });

    it('模型输出带 markdown 围栏也能解析', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue({
            choices: [{ message: { content: '```json\n{"schedule":"九点上班"}\n```' } }],
        });
        const out = await extractCoreFacts({ char: char(), apiConfig });
        expect(out).toEqual({ schedule: '九点上班' });
        vi.restoreAllMocks();
    });

    it('API 抛错吞掉返回 null，不抛出', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockRejectedValue(new Error('network'));
        expect(await extractCoreFacts({ char: char(), apiConfig })).toBeNull();
        vi.restoreAllMocks();
    });

    it('空候选返回 null', async () => {
        vi.spyOn(safeApi, 'safeFetchJson').mockResolvedValue({
            choices: [{ message: { content: '{"schedule":"","identity":"无"}' } }],
        });
        expect(await extractCoreFacts({ char: char(), apiConfig })).toBeNull();
        vi.restoreAllMocks();
    });
});
