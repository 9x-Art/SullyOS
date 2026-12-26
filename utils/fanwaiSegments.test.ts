import { describe, expect, it } from 'vitest';
import type { FanwaiStory } from '../types';
import {
    getStorySegments, appendSegment, replaceSegment, joinStoryContent, contextBeforeSegment, splitStoryText,
} from './fanwaiSegments';

function story(content: string, segments?: FanwaiStory['segments']): Pick<FanwaiStory, 'content' | 'segments'> {
    return { content, segments };
}

const CONTENT = '书名\n第一段正文。\n\n第二段正文。\n\n第三段正文。';

describe('fanwaiSegments 分段工具', () => {
    it('splitStoryText 拆书名 + 正文', () => {
        expect(splitStoryText(CONTENT)).toEqual({
            title: '书名',
            body: '第一段正文。\n\n第二段正文。\n\n第三段正文。',
        });
    });

    it('零迁移：没有 segments 时整篇正文当单段', () => {
        const segs = getStorySegments(story(CONTENT));
        expect(segs).toHaveLength(1);
        expect(segs[0].text).toContain('第一段正文');
        expect(segs[0].text).toContain('第三段正文');
    });

    it('appendSegment 追加一段并把 content 拼回（书名不变，段间 \\n\\n）', () => {
        const r = appendSegment(story(CONTENT), '第四段正文。', '走向A');
        expect(r.segments).toHaveLength(2);
        expect(r.segments[1]).toEqual({ text: '第四段正文。', direction: '走向A' });
        expect(r.content).toBe(CONTENT + '\n\n第四段正文。');
    });

    it('replaceSegment only：只换目标段，其余保留', () => {
        const base = appendSegment(story('书名\n第一段。'), '第二段。').segments;
        const next = replaceSegment(story('书名\n第一段。\n\n第二段。', base), 0, '第一段改。', undefined, 'only');
        expect(next.map(s => s.text)).toEqual(['第一段改。', '第二段。']);
    });

    it('replaceSegment through：换目标段并丢弃其后各段', () => {
        const three = [
            { text: '第一段。' },
            { text: '第二段。' },
            { text: '第三段。' },
        ];
        const next = replaceSegment(story(CONTENT, three), 0, '第一段改。', undefined, 'through');
        expect(next.map(s => s.text)).toEqual(['第一段改。']);
    });

    it('contextBeforeSegment 返回目标段之前的正文', () => {
        const base = [
            { text: '第一段。' },
            { text: '第二段。' },
            { text: '第三段。' },
        ];
        expect(contextBeforeSegment(story(CONTENT, base), 2)).toBe('第一段。\n\n第二段。');
        expect(contextBeforeSegment(story(CONTENT, base), 0)).toBe('');
    });

    it('joinStoryContent 用段数组重建 content，round-trip 一致', () => {
        const base = [
            { text: '第一段正文。' },
            { text: '第二段正文。' },
        ];
        const built = joinStoryContent(CONTENT, base);
        expect(built).toBe('书名\n第一段正文。\n\n第二段正文。');
        expect(getStorySegments(story(built, base)).map(s => s.text)).toEqual(['第一段正文。', '第二段正文。']);
    });
});
