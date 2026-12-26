import { describe, it, expect } from 'vitest';
import type { WjParagraph } from '../types';
import {
    makeAnchorId, materialDoesNotGrantAwareness, coReadFactOnly,
    buildCanonEntry, rewriteParagraph, boundaryNotes, readWjMaterial,
} from './weijing';

const para = (anchorId: string, text: string, chapterId = 'ch1'): WjParagraph => ({
    anchorId, chapterId, displayNo: 1, kind: 'normal', text, status: 'done',
});

describe('makeAnchorId · anchorId 是帷境的骨', () => {
    it('带章节序号 + 随机串，两次生成不撞', () => {
        const a = makeAnchorId(1);
        const b = makeAnchorId(1);
        expect(a).toMatch(/^p_1_[a-z0-9]+$/);
        expect(a).not.toBe(b);
    });
});

describe('三条红线', () => {
    it('取材授权不会自动让出场角色知情', () => {
        expect(materialDoesNotGrantAwareness('world', [
            { charId: 'c1', knowsWork: false, seenAnchorIds: [] },
        ])).toBe(true);
        // 知道作品存在的，必须有实际读过的锚点（即用户显式分享过）
        expect(materialDoesNotGrantAwareness('world', [
            { charId: 'c1', knowsWork: true, seenAnchorIds: [] },
        ])).toBe(false);
        expect(materialDoesNotGrantAwareness('world', [
            { charId: 'c1', knowsWork: true, seenAnchorIds: ['p_1_abc'] },
        ])).toBe(true);
    });

    it('共读只记「一起读过」这一现实事件，不写剧情当亲历', () => {
        const fact = coReadFactOnly('未定故事', 'p_1_abc');
        expect(fact).toContain('一起读过');
        expect(fact).toContain('p_1_abc');
        expect(fact).not.toContain('经历过');
    });

    it('定史：只落结构化事实，绝不夹带正文', () => {
        const paragraphs = [para('p_1_abc', '那天下着很大的雨，我们在屋檐下站了很久')];
        const ok = buildCanonEntry('2026 年秋，两人一起搬过家', 'ch1', 'p_1_abc', paragraphs);
        expect(ok?.fact).toBe('2026 年秋，两人一起搬过家');
        expect(ok?.review).toBe('pending');
        expect(ok?.sourceAnchorId).toBe('p_1_abc');
        // 把整段剧情塞进来当"事实" → 拒收
        expect(buildCanonEntry(paragraphs[0].text, 'ch1', 'p_1_abc', paragraphs)).toBeNull();
    });

    it('定史：空事实 / 找不到锚点 → 拒收', () => {
        const paragraphs = [para('p_1_abc', '正文')];
        expect(buildCanonEntry('   ', 'ch1', 'p_1_abc', paragraphs)).toBeNull();
        expect(buildCanonEntry('某件事', 'ch1', '不存在的锚点', paragraphs)).toBeNull();
        expect(buildCanonEntry('某件事', '别的章节', 'p_1_abc', paragraphs)).toBeNull();
    });

    it('局部重写：原地改字，anchorId 不变，旧文进重写历史', () => {
        const p = para('p_1_abc', '旧文字');
        const next = rewriteParagraph(p, '新文字');
        expect(next.anchorId).toBe(p.anchorId);
        expect(next.text).toBe('新文字');
        expect(next.rewrites?.[0].text).toBe('旧文字');
    });

    it('边界三卡每层都写明「它不等于什么」', () => {
        const notes = boundaryNotes();
        expect(notes).toHaveLength(3);
        expect(notes.every(n => n.notEqual.includes('≠'))).toBe(true);
        expect(notes.map(n => n.title)).toEqual(['创作取材', '人物知情', '现实写回']);
    });
});

describe('readWjMaterial · 四档授权（不触发网络）', () => {
    const base = {
        char: { id: 'c1', name: '小白' } as any,
        userName: '阿明',
    };
    it('none 什么都不读', async () => {
        const b = await readWjMaterial({ ...base, scope: 'none' });
        expect(b.text).toBe('');
        expect(b.sources).toEqual([]);
    });
    it('persona 档即使传了 palace 标签也不读宫殿外的内容', async () => {
        const b = await readWjMaterial({ ...base, scope: 'persona', tags: ['palace', 'material'] });
        expect(b.sources.every(s => s === '常驻门牌')).toBe(true);
    });
    it('素材为空时返回空 bundle 不抛错', async () => {
        const b = await readWjMaterial({ ...base, scope: 'selective', tags: ['palace'] });
        expect(b.text).toBeTypeOf('string');
    });
});
