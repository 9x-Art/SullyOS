/**
 * T2-P0 冻结：番外（生成 / 续写）必须吃到统一记忆上下文；适配层在关掉宫殿时
 * 必须显式 skipped，而不是静默返回空串让上层以为「没有记忆」。
 */
import { describe, it, expect } from 'vitest';
import type { CharacterProfile, FanwaiStory, UserProfile } from '../../types';
import { buildFanwaiPrompt, buildContinueFanwaiPrompt } from '../fanwaiGenerator';
import { buildMemoryContext } from './buildMemoryContext';

const char = { id: 'char-1', name: '小白', systemPrompt: '话少但心软' } as CharacterProfile;
const user = { name: '阿明', bio: '爱发呆' } as UserProfile;
const story = {
    id: 'fw-1', charId: char.id, charName: char.name, style: 'healing', wordCount: 1000,
    pov: 'third', content: '从前有个下雪的傍晚……', createdAt: 1,
} as FanwaiStory;

const MEM = '### 记忆宫殿（本次召回）\n- 去年冬天一起堆过雪人';
const baseOpts = {
    styleName: '温柔治愈', styleHint: '短句', wordCount: 1000,
    wordCountIsCustom: false, pov: 'third' as const, worldSetting: '',
};

describe('番外接入统一记忆上下文', () => {
    it('常规模式生成 prompt 带上记忆上下文', () => {
        const prompt = buildFanwaiPrompt(char, user, { ...baseOpts, memoryContext: MEM });
        expect(prompt).toContain('去年冬天一起堆过雪人');
        // 记忆必须落在「独立虚构小说」声明之前，才会被「记忆只是素材」约束住
        expect(prompt.indexOf('去年冬天一起堆过雪人')).toBeLessThan(prompt.indexOf('### 独立虚构小说'));
    });

    it('随机模式生成 prompt 同样带上记忆上下文', () => {
        const prompt = buildFanwaiPrompt(char, user, { ...baseOpts, randomMode: true, memoryContext: MEM });
        expect(prompt).toContain('去年冬天一起堆过雪人');
    });

    it('续写 prompt 带上记忆上下文', () => {
        const prompt = buildContinueFanwaiPrompt(char, story, undefined, undefined, MEM);
        expect(prompt).toContain('去年冬天一起堆过雪人');
    });

    it('不传记忆上下文时不产生空的记忆块（旧行为零回归）', () => {
        const prompt = buildFanwaiPrompt(char, user, baseOpts);
        expect(prompt).not.toContain('记忆宫殿（本次召回');
        const cont = buildContinueFanwaiPrompt(char, story);
        expect(cont).not.toContain('记忆宫殿（本次召回');
    });
});

describe('buildMemoryContext · 统一 guard', () => {
    it('角色未开启记忆宫殿时显式 skipped，且不进行召回', async () => {
        const r = await buildMemoryContext({
            charId: char.id, enabled: false,
            charEmbeddingConfig: { baseUrl: 'https://x', apiKey: 'k' },
        });
        expect(r.status).toBe('skipped');
        expect(r.context).toBe('');
        expect(r.reason).toContain('未开启');
        expect(r.sources).toEqual([]);
    });

    it('缺角色 id 时显式 skipped', async () => {
        const r = await buildMemoryContext({ charId: '' });
        expect(r.status).toBe('skipped');
        expect(r.reason).toContain('角色 id');
    });
});
