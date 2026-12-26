import { afterEach, describe, it, expect, vi } from 'vitest';
import {
    parseDiceTag,
    parseRpsTag,
    normalizeRpsChoice,
    rollRps,
    buildGameCardsSystemBlock,
    RPS_LABEL,
} from './gameCards';
import { normalizeMessageContent } from './messageFormat';
import type { Message } from '../types';

afterEach(() => { vi.restoreAllMocks(); });

describe('gameCards · [[DICE]] 标记解析', () => {
    it('剥标记、保留正文', () => {
        const out = parseDiceTag('今天手气怎么样？[[DICE:4]] 就这样吧。');
        expect(out.cleaned).toBe('今天手气怎么样？ 就这样吧。');
        expect(out.rolls).toEqual([4]);
    });

    it('裸标记给 1..6 随机点数', () => {
        const out = parseDiceTag('来一把 [[DICE]]');
        expect(out.cleaned).toBe('来一把');
        expect(out.rolls).toHaveLength(1);
        expect(out.rolls[0]).toBeGreaterThanOrEqual(1);
        expect(out.rolls[0]).toBeLessThanOrEqual(6);
    });

    it('越界点数夹到 1..6', () => {
        expect(parseDiceTag('[[DICE:99]]').rolls).toEqual([6]);
        expect(parseDiceTag('[[DICE:-3]]').rolls).toEqual([1]);
    });

    it('最多 3 张卡，防止模型刷屏', () => {
        expect(parseDiceTag('[[DICE:1]][[DICE:2]][[DICE:3]][[DICE:4]][[DICE:5]]').rolls).toEqual([1, 2, 3]);
    });

    it('无标记不改动正文', () => {
        expect(parseDiceTag('普通聊天')).toEqual({ cleaned: '普通聊天', rolls: [] });
    });
});

describe('gameCards · [[RPS]] 手势随机', () => {
    it('中文 / 英文 / emoji 仍能归一（兼容旧标记识别）', () => {
        expect(normalizeRpsChoice('石头')).toBe('rock');
        expect(normalizeRpsChoice('ROCK')).toBe('rock');
        expect(normalizeRpsChoice('✊')).toBe('rock');
        expect(normalizeRpsChoice('剪刀')).toBe('scissors');
        expect(normalizeRpsChoice('布')).toBe('paper');
        expect(normalizeRpsChoice('随便')).toBeNull();
    });

    it('rollRps 三种手势等概率可取', () => {
        const rnd = vi.spyOn(Math, 'random')
            .mockReturnValueOnce(0)
            .mockReturnValueOnce(0.4)
            .mockReturnValueOnce(0.9);
        expect(rollRps()).toBe('rock');
        expect(rollRps()).toBe('scissors');
        expect(rollRps()).toBe('paper');
        expect(rnd).toHaveBeenCalledTimes(3);
    });

    it('剥标记、保留正文，结果是一手合法手势', () => {
        const out = parseRpsTag('我们猜拳吧 [[RPS:剪刀]] 你呢？');
        expect(out.cleaned).toBe('我们猜拳吧 你呢？');
        expect(out.choices).toHaveLength(1);
        expect(RPS_LABEL[out.choices[0]]).toBeTruthy();
    });

    it('裸标记给一手合法手势', () => {
        const out = parseRpsTag('[[RPS]]');
        expect(out.choices).toHaveLength(1);
        expect(RPS_LABEL[out.choices[0]]).toBeTruthy();
    });

    it('模型写死手势也被本地随机覆盖', () => {
        vi.spyOn(Math, 'random').mockReturnValue(0.99); // → paper
        const out = parseRpsTag('我出石头 [[RPS:石头]]');
        expect(out.choices).toEqual(['paper']);
        expect(out.cleaned).toBe('我出石头');
    });

    it('最多 3 张卡，防止模型刷屏', () => {
        expect(parseRpsTag('[[RPS]][[RPS]][[RPS]][[RPS]][[RPS]]').choices).toHaveLength(3);
    });

    it('提示词只教裸标记，不让模型指定手势', () => {
        const block = buildGameCardsSystemBlock();
        expect(block).toContain('[[RPS]]');
        expect(block).toContain('不要写 [[RPS:石头]]');
    });
});

describe('gameCards · 卡片进上下文', () => {
    const base: Message = {
        id: 1, charId: 'c1', role: 'assistant', type: 'text', content: '', timestamp: 0,
    };

    it('骰子卡翻成可读文本，区分是谁掷的', () => {
        const card: Message = { ...base, type: 'dice_card', metadata: { diceCard: { value: 5, sides: 6 } } };
        expect(normalizeMessageContent(card, '小雪', '我')).toContain('小雪掷了一颗六面骰，结果是 5 点');
        expect(normalizeMessageContent({ ...card, role: 'user' }, '小雪', '我')).toContain('我掷了一颗六面骰，结果是 5 点');
    });

    it('猜拳卡翻成可读文本，区分是谁出的', () => {
        const card: Message = { ...base, type: 'rps_card', metadata: { rpsCard: { choice: 'paper' } } };
        expect(normalizeMessageContent(card, '小雪', '我')).toContain('小雪出了布');
        expect(normalizeMessageContent({ ...card, role: 'user' }, '小雪', '我')).toContain('我出了布');
    });

    it('不写胜负：上下文里不会冒出"赢了/输了"', () => {
        const card: Message = { ...base, type: 'rps_card', metadata: { rpsCard: { choice: 'rock' } } };
        const text = normalizeMessageContent(card, '小雪', '我');
        expect(text).not.toMatch(/赢|输|胜|负/);
    });
});
