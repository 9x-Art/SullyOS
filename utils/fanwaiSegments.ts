/**
 * 番外正文分段视图 + reroll 工具（2026-11-17）。
 *
 * 背景：番外续写过去直接 `content + '\n\n' + 新内容`，正文是一整条字符串，
 * 无法知道"哪段是哪次生成的"，也就无法单独重来。这里把正文抽象成"段数组"：
 *   - content 仍是唯一真源（书名\n正文全文），虚线分隔只是预览层，不落库；
 *   - segments 是 content 的分段视图（每段文本 + 生成时的走向），随 story 落库。
 *
 * 零迁移：老数据没有 segments → 视为单段（整篇正文），行为与改造前一致。
 */
import type { FanwaiStory } from '../types';

export interface FanwaiSegment {
    text: string;
    direction?: string;
}

/** 段的正文之间的分隔符（与现有续写拼接一致）。 */
const SEP = '\n\n';

/** 书名 + 正文（与 components/fanwai/fanwaiVisual.ts 的 storyParts 同约定）。 */
export function splitStoryText(content: string): { title: string; body: string } {
    const lines = (content || '').split('\n');
    const title = lines.find(l => l.trim())?.trim() || '未命名番外';
    const body = lines.slice(1).join('\n').trim() || (content || '');
    return { title, body };
}

/**
 * 取 story 的规范段数组。
 * 有 segments 就原样返回（做一次空段过滤兜底）；没有 → 用整篇正文当单段。
 */
export function getStorySegments(story: Pick<FanwaiStory, 'content' | 'segments'>): FanwaiSegment[] {
    const { body } = splitStoryText(story.content);
    if (Array.isArray(story.segments) && story.segments.length > 0) {
        const cleaned = story.segments.filter(s => s && typeof s.text === 'string' && s.text.trim());
        if (cleaned.length > 0) return cleaned;
    }
    return body ? [{ text: body }] : [];
}

/** 用段数组重建完整 content（书名保持不变）。 */
export function joinStoryContent(content: string, segments: FanwaiSegment[]): string {
    const { title } = splitStoryText(content);
    const body = segments.map(s => s.text).join(SEP);
    return `${title}\n${body}`;
}

/**
 * 追加一段（续写用）。返回新的 content + segments。
 * direction = 这次续写用户填的走向，存进段里供 reroll 复用。
 */
export function appendSegment(
    story: Pick<FanwaiStory, 'content' | 'segments'>,
    newText: string,
    direction?: string,
): { content: string; segments: FanwaiSegment[] } {
    const segs = getStorySegments(story);
    const next = [...segs, { text: newText, ...(direction ? { direction } : {}) }];
    return { content: joinStoryContent(story.content, next), segments: next };
}

/**
 * reroll 某一段：用 newText 替换 index 处的段。
 * mode='only' → 只替换这一段，其余段原样保留；
 * mode='through' → 替换这一段并丢弃它之后的段（调用方随后逐段续写补回）。
 * 返回新的 segments；content 由调用方用 joinStoryContent 重建（reroll 后备忘要清空，见调用点）。
 */
export function replaceSegment(
    story: Pick<FanwaiStory, 'content' | 'segments'>,
    index: number,
    newText: string,
    direction?: string,
    mode: 'only' | 'through' = 'only',
): FanwaiSegment[] {
    const segs = getStorySegments(story);
    if (index < 0 || index >= segs.length) return segs;
    const replaced: FanwaiSegment = {
        text: newText,
        ...(direction ? { direction } : segs[index].direction ? { direction: segs[index].direction } : {}),
    };
    const head = segs.slice(0, index);
    const tail = mode === 'through' ? [] : segs.slice(index + 1);
    return [...head, replaced, ...tail];
}

/**
 * reroll 时喂给续写的"前文"：目标段之前的全部正文（含更早各段），
 * 不含目标段本身——这样模型会从目标段的起点重新写。
 */
export function contextBeforeSegment(
    story: Pick<FanwaiStory, 'content' | 'segments'>,
    index: number,
): string {
    const segs = getStorySegments(story);
    return segs.slice(0, Math.max(0, index)).map(s => s.text).join(SEP);
}
