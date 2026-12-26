/**
 * 心声（innerVoice）纯函数测试：标签解析 / 八股词过滤 / 模版渲染。
 */
import { describe, it, expect } from 'vitest';
import {
    parseInnerVoiceTag,
    stripClicheSentences,
    renderInnerVoiceTemplate,
    buildInnerVoiceInjection,
    CLICHE_BAN_LIST,
} from './innerVoice';

describe('parseInnerVoiceTag', () => {
    it('正文 + 末尾 <inner> → 剥离标签，取出心声', () => {
        const r = parseInnerVoiceTag('今天也要加油啊。<inner>其实我有点累了，但不想让ta担心</inner>');
        expect(r.innerVoice).toContain('其实我有点累了');
        expect(r.cleanText).toBe('今天也要加油啊。');
    });

    it('多个标签取最后一个', () => {
        const r = parseInnerVoiceTag('<inner>第一版</inner>正文<inner>最终版</inner>');
        expect(r.innerVoice).toBe('最终版');
    });

    it('没有标签原样返回', () => {
        expect(parseInnerVoiceTag('普通回复')).toEqual({ innerVoice: '', cleanText: '普通回复' });
    });
});

describe('stripClicheSentences', () => {
    it('命中八股词的句子被截掉，正常句子保留', () => {
        const out = stripClicheSentences('眼底的笑意藏不住。她眼底闪过一丝慌乱。但我只想吃饭。');
        expect(out).toContain('眼底的笑意藏不住');
        expect(out).toContain('但我只想吃饭');
        expect(out).not.toContain('眼底闪过一丝');
    });

    it('全命中时保留原文（不开天窗）', () => {
        const out = stripClicheSentences('嘴角勾起一抹弧度。');
        expect(out).toContain('嘴角勾起');
    });

    it('黑名单覆盖常见模型口癖', () => {
        for (const w of ['心头一紧', '空气仿佛凝固', '小鹿乱撞', '深吸一口气']) {
            expect(CLICHE_BAN_LIST.some((b) => w.includes(b) || b.includes(w))).toBe(true);
        }
    });
});

describe('renderInnerVoiceTemplate', () => {
    it('变量替换 + 自定义模版生效', () => {
        const out = renderInnerVoiceTemplate(
            '<b>{{charName}}</b>对{{userName}}说：{{innerVoice}}（{{time}}）',
            { innerVoice: '想ta了', charName: '小雪', userName: '阿妙', time: '20:45' },
        );
        expect(out).toBe('<b>小雪</b>对阿妙说：想ta了（20:45）');
    });

    it('空模版回退默认模版', () => {
        const out = renderInnerVoiceTemplate('', { innerVoice: '嗯', charName: 'a', userName: 'b', time: 'c' });
        expect(out).toContain('♡');
        expect(out).toContain('嗯');
    });
});

describe('buildInnerVoiceInjection', () => {
    it('指令包含中文要求与八股词禁令', () => {
        const p = buildInnerVoiceInjection();
        expect(p).toContain('<inner>');
        expect(p).toContain('只写中文');
        expect(p).toContain('严禁以下八股词');
    });
});
