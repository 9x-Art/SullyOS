import { describe, expect, it } from 'vitest';
import {
    resolveFanwaiMaxTokens,
    buildContinueStoryContext,
    buildContinueFanwaiPrompt,
    buildFanwaiPrompt,
    buildDigestPrompt,
    FANWAI_MAX_TOKENS_CEILING,
    FANWAI_HTML_MAX_TOKENS_CEILING,
    FANWAI_MAX_TOKENS_FLOOR,
} from './fanwaiGenerator';
import type { CharacterProfile, FanwaiStory, UserProfile } from '../types';

const char = {
    id: 'c1',
    name: '程雨诺',
    systemPrompt: '寡言、克制，说话爱用短句。',
} as unknown as CharacterProfile;

function makeStory(content: string, extra?: Partial<FanwaiStory>): FanwaiStory {
    return {
        id: 's1',
        charId: 'c1',
        charName: '程雨诺',
        style: 'healing',
        wordCount: 2000,
        pov: 'third',
        worldSetting: '',
        content,
        createdAt: Date.now(),
        ...extra,
    } as FanwaiStory;
}

describe('前置高权重指令（拾光/书架链路也要吃到）', () => {
    const user = { name: '小雨', bio: '' } as unknown as UserProfile;
    const baseOpts = {
        styleName: '温柔治愈',
        styleHint: '短句为主',
        wordCount: 1000,
        wordCountIsCustom: false,
        pov: 'third' as const,
        worldSetting: '',
    };

    it('首次生成：前置指令放在整条 prompt 最前面', () => {
        const prompt = buildFanwaiPrompt(char, user, { ...baseOpts, customPrefixPrompt: '必须写一场雨夜戏' });
        expect(prompt.startsWith('【最高优先级指令')).toBe(true);
        expect(prompt.indexOf('必须写一场雨夜戏')).toBeLessThan(prompt.indexOf('## Task'));
    });

    it('没填前置指令时不注入任何块', () => {
        const prompt = buildFanwaiPrompt(char, user, baseOpts);
        expect(prompt).not.toContain('最高优先级指令');
    });

    it('续写/重写：前置指令同样放在最前面', () => {
        const prompt = buildContinueFanwaiPrompt(
            char, makeStory('正文。'), undefined, undefined, undefined, undefined, '必须写一场雨夜戏',
        );
        expect(prompt.startsWith('【最高优先级指令')).toBe(true);
        expect(prompt).toContain('必须写一场雨夜戏');
    });
});

describe('resolveFanwaiMaxTokens（截断修复的核心）', () => {
    it('没给字数时也要给足上限，不能把 max_tokens 留给服务端默认值', () => {
        expect(resolveFanwaiMaxTokens(undefined)).toBe(FANWAI_MAX_TOKENS_CEILING);
        expect(resolveFanwaiMaxTokens(0)).toBe(FANWAI_MAX_TOKENS_CEILING);
    });

    it('小字数档位有下限，不会被算成很小的值', () => {
        expect(resolveFanwaiMaxTokens(500)).toBe(FANWAI_MAX_TOKENS_FLOOR);
        expect(resolveFanwaiMaxTokens(1000)).toBeGreaterThanOrEqual(FANWAI_MAX_TOKENS_FLOOR);
    });

    it('2000 / 5000 字都在上限内给足，不溢出常见模型的 8192 输出上限', () => {
        expect(resolveFanwaiMaxTokens(2000)).toBeGreaterThanOrEqual(4096);
        expect(resolveFanwaiMaxTokens(5000)).toBe(FANWAI_MAX_TOKENS_CEILING);
        expect(resolveFanwaiMaxTokens(20000)).toBe(FANWAI_MAX_TOKENS_CEILING);
    });

    it('显式 override 会被夹在合法区间内', () => {
        expect(resolveFanwaiMaxTokens(undefined, 20000)).toBe(FANWAI_MAX_TOKENS_CEILING);
        expect(resolveFanwaiMaxTokens(undefined, 100)).toBe(512);
        expect(resolveFanwaiMaxTokens(undefined, 3000)).toBe(3000);
    });

    it('HTML custom 交互页可给到 16384 上限，默认 8192 不回归', () => {
        expect(FANWAI_HTML_MAX_TOKENS_CEILING).toBe(16384);
        expect(resolveFanwaiMaxTokens(undefined, undefined, FANWAI_HTML_MAX_TOKENS_CEILING)).toBe(16384);
        expect(resolveFanwaiMaxTokens(2000, undefined, FANWAI_HTML_MAX_TOKENS_CEILING)).toBeGreaterThanOrEqual(4096);
        // 显式 override 仍可覆盖（夹在新天花板内）
        expect(resolveFanwaiMaxTokens(undefined, 12000, FANWAI_HTML_MAX_TOKENS_CEILING)).toBe(12000);
        expect(resolveFanwaiMaxTokens(undefined, 20000, FANWAI_HTML_MAX_TOKENS_CEILING)).toBe(16384);
    });
});

describe('buildContinueStoryContext（续写要知道前文）', () => {
    it('短篇直接给全文，标记 complete', () => {
        const text = '开头一句。'.repeat(100);
        const ctx = buildContinueStoryContext(text);
        expect(ctx.complete).toBe(true);
        expect(ctx.text).toBe(text.trim());
    });

    it('长篇要同时带开头和结尾，中间用省略标记并说明「不必重写」', () => {
        const head = '【开头】雨水打在铁皮棚上。';
        const middle = '【中间】他们在长街上走了很久。'.repeat(400);
        const tail = '【结尾】她把伞往他那边斜了斜。';
        const full = head + middle + tail;

        const ctx = buildContinueStoryContext(full);
        expect(ctx.complete).toBe(false);
        expect(ctx.text.startsWith('【开头】')).toBe(true);
        expect(ctx.text).toContain('已经发生过');
        expect(ctx.text.trimEnd().endsWith(tail)).toBe(true);
        // 中段不该整段塞进来，否则 prompt 会爆
        expect(ctx.text.length).toBeLessThan(full.length);
        // 没有备忘时不该出现备忘标题
        expect(ctx.text).not.toContain('中段剧情备忘');
    });

    it('有剧情备忘时，省略段的摘要被注入（多轮续写防失忆）', () => {
        const head = '【开头】雨水打在铁皮棚上。';
        const full = head + '【中间】'.padEnd(6000, '中') + '【结尾】她把伞往他那边斜了斜。';
        const digest = '关键事件：两人在长街走散又重逢；人物状态：她开始心软；未回收：他口袋里那封信还没给她。';

        const ctx = buildContinueStoryContext(full, digest);
        expect(ctx.complete).toBe(false);
        expect(ctx.text).toContain('中段剧情备忘');
        expect(ctx.text).toContain('她开始心软');
        expect(ctx.text).toContain('已经发生过');
        expect(ctx.text.trimEnd().endsWith('【结尾】她把伞往他那边斜了斜。')).toBe(true);
    });
});

describe('buildContinueFanwaiPrompt（防止续写重复开场）', () => {
    it('长篇续写时 prompt 里必须有开头的第一句（旧实现只给末尾 2000 字，开头是缺失的）', () => {
        const head = '【开头】雨水打在铁皮棚上，程雨诺站在檐下没动。';
        const full = head + '【中间】他们在长街上走了很久。'.repeat(400) + '【结尾】她把伞往他那边斜了斜。';
        const prompt = buildContinueFanwaiPrompt(char, makeStory(full));

        expect(prompt).toContain('雨水打在铁皮棚上');
        expect(prompt).toContain('她把伞往他那边斜了斜');
        expect(prompt).toContain('绝不重复已经写过的内容');
        expect(prompt).toContain('先读完整段前文再动笔');
    });

    it('短篇续写给的是完整前文，且不含省略标记', () => {
        const full = '【一】他把茶推过来。\n【二】她没接话。';
        const prompt = buildContinueFanwaiPrompt(char, makeStory(full));
        expect(prompt).toContain('前文（完整');
        expect(prompt).not.toContain('此处省略中间约');
        // 人设与视角约束仍在
        expect(prompt).toContain('寡言、克制');
        expect(prompt).toContain('视角');
    });

    it('传入剧情备忘时，续写 prompt 必须带上备忘内容（长文多轮续写防失忆）', () => {
        const head = '【开头】雨水打在铁皮棚上。';
        const full = head + '【中间】'.padEnd(6000, '中') + '【结尾】她把伞往他那边斜了斜。';
        const digest = '关键事件：他们在桥洞下躲过第二场雨。';
        const prompt = buildContinueFanwaiPrompt(char, makeStory(full), undefined, undefined, undefined, digest);
        expect(prompt).toContain('中段剧情备忘');
        expect(prompt).toContain('他们在桥洞下躲过第二场雨');
        expect(prompt).toContain('不得凭空改变');
    });
});

describe('buildContinueFanwaiPrompt · 原始指令降级（治「续写重做最初的要求」）', () => {
    const INSTRUCTION = '写一场生日晚会的番外：先吃饭、再切蛋糕、最后告白，不少于 2000 字。';

    it('有指令时不再是「以指令为准」，而是「要求备忘 + 已兑现不得重写」', () => {
        const prompt = buildContinueFanwaiPrompt(char, makeStory('正文。', { worldSetting: INSTRUCTION }));
        // 旧措辞必须消失
        expect(prompt).not.toContain('冲突时以指令为准');
        expect(prompt).toContain('原始创作要求');
        expect(prompt).toContain('不得重写');
        // 指令原文仍在（设定对齐用）
        expect(prompt).toContain('生日晚会');
    });

    it('没截断记录时：明确告知「要求已基本兑现，续写是全新后续剧情」', () => {
        const prompt = buildContinueFanwaiPrompt(char, makeStory('正文。', { worldSetting: INSTRUCTION }));
        expect(prompt).toContain('全新的后续剧情');
        expect(prompt).toContain('重新执行一遍');
        expect(prompt).not.toContain('被截断');
    });

    it('lastTruncated=true 时：强调首轮可能没写完，优先补完未兑现的部分', () => {
        const prompt = buildContinueFanwaiPrompt(char, makeStory('正文。', { worldSetting: INSTRUCTION, lastTruncated: true }));
        expect(prompt).toContain('被截断');
        expect(prompt).toContain('尚未兑现的部分');
        expect(prompt).not.toContain('全新的后续剧情');
    });

    it('没有指令时不出现要求备忘块（老行为保持）', () => {
        const prompt = buildContinueFanwaiPrompt(char, makeStory('正文。'));
        expect(prompt).not.toContain('原始创作要求');
        expect(prompt).not.toContain('全新的后续剧情');
    });
});

describe('buildDigestPrompt · 剧情备忘带「要求完成度」', () => {
    it('透传原始指令时，备忘 prompt 要求核对完成度（已兑现不重写 / 未兑现可补完）', () => {
        const prompt = buildDigestPrompt('程雨诺', '【中段正文】', undefined, '先吃饭、再切蛋糕、最后告白。');
        expect(prompt).toContain('原始创作要求');
        expect(prompt).toContain('要求完成度');
        expect(prompt).toContain('不得重写');
        expect(prompt).toContain('先吃饭、再切蛋糕、最后告白。');
    });

    it('增量合并时要求把新段落并进旧备忘，且完成度要按新段落更新', () => {
        const prev = '关键事件：吃完饭；要求完成度：吃饭已写到，蛋糕未写到。';
        const prompt = buildDigestPrompt('程雨诺', '【新中段】', prev, '先吃饭、再切蛋糕。');
        expect(prompt).toContain('合并进它');
        expect(prompt).toContain('要求完成度');
        expect(prompt).toContain(prev);
    });

    it('没有指令时不出现完成度段（老形态备忘保持 350 字上限）', () => {
        const prompt = buildDigestPrompt('程雨诺', '【中段正文】');
        expect(prompt).not.toContain('要求完成度');
        expect(prompt).not.toContain('原始创作要求');
        expect(prompt).toContain('350 字以内');
    });
});
