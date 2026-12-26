import { describe, it, expect, beforeEach } from 'vitest';
import {
    getComfortFeedback,
    detectExplicitFeedback,
    recordExplicitFeedback,
    bumpFatigue,
    computeFeedbackBias,
    recordImplicitFeedback,
    observeUserMood,
    captureExplicitFeedback,
    summarizeComfortFeedback,
    moodToSituation,
} from './comfortFeedback';

class MemStorage {
    store: Record<string, string> = {};
    getItem(k: string) { return k in this.store ? this.store[k] : null; }
    setItem(k: string, v: string) { this.store[k] = v; }
    removeItem(k: string) { delete this.store[k]; }
    clear() { this.store = {}; }
}

beforeEach(() => {
    (globalThis as any).localStorage = new MemStorage();
});

describe('detectExplicitFeedback', () => {
    it('命中好评短语 → good', () => {
        expect(detectExplicitFeedback('你这样哄我挺好')?.reaction).toBe('good');
    });
    it('命中差评短语 → bad', () => {
        expect(detectExplicitFeedback('你能不能别老这样')?.reaction).toBe('bad');
    });
    it('无表态 → null', () => {
        expect(detectExplicitFeedback('今天天气不错')).toBeNull();
    });
});

describe('recordExplicitFeedback + computeFeedbackBias', () => {
    it('显式好评提升 wFeedback，差评拉回', () => {
        recordExplicitFeedback('c1', 'sad', 'clingy', 'good');
        expect(computeFeedbackBias('c1', 'sad', 'clingy').wFeedback).toBe(2);
        recordExplicitFeedback('c1', 'sad', 'clingy', 'bad');
        expect(computeFeedbackBias('c1', 'sad', 'clingy').wFeedback).toBe(0);
    });
});

describe('bumpFatigue + computeFeedbackBias', () => {
    it('未超阈值无降权，超阈值后线性降权', () => {
        for (let i = 0; i < 3; i++) bumpFatigue('c2', 'gift');
        expect(computeFeedbackBias('c2', 'angry', 'gift').wFatigue).toBe(0);
        bumpFatigue('c2', 'gift'); // 第 4 次
        expect(computeFeedbackBias('c2', 'angry', 'gift').wFatigue).toBeLessThan(0);
    });
});

describe('getComfortFeedback 空态', () => {
    it('无数据返回空结构', () => {
        expect(getComfortFeedback('none').entries).toEqual([]);
    });
});

describe('moodToSituation', () => {
    it('负面情绪映射到对应情境，非负面/未知兜底 sad', () => {
        expect(moodToSituation('angry')).toBe('angry');
        expect(moodToSituation('sad')).toBe('sad');
        expect(moodToSituation('anxious')).toBe('anxious');
        expect(moodToSituation('hurt')).toBe('hurt');
        expect(moodToSituation('happy')).toBe('sad');
        expect(moodToSituation('')).toBe('sad');
    });
});

describe('recordImplicitFeedback + computeFeedbackBias（隐式权重 1）', () => {
    it('隐式 good 记一条 explicit:false 且 wFeedback=1', () => {
        recordImplicitFeedback('ci1', 'sad', 'gift', 'good');
        const ent = getComfortFeedback('ci1').entries;
        expect(ent).toHaveLength(1);
        expect(ent[0].explicit).toBe(false);
        expect(ent[0].reaction).toBe('good');
        expect(computeFeedbackBias('ci1', 'sad', 'gift').wFeedback).toBe(1);
    });
});

describe('observeUserMood 前后对比', () => {
    it('prev 负面→curr 非负：记隐式 good', () => {
        observeUserMood('co1', 'gift', 'sad', 'happy');
        const ent = getComfortFeedback('co1').entries;
        expect(ent).toHaveLength(1);
        expect(ent[0].explicit).toBe(false);
        expect(ent[0].reaction).toBe('good');
        expect(ent[0].action).toBe('gift');
    });
    it('prev 负面→curr 仍负面：给 proxy 加疲劳', () => {
        observeUserMood('co2', 'gift', 'sad', 'sad');
        expect(getComfortFeedback('co2').fatigue.gift?.count).toBe(1);
    });
    it('prev 为空 / 之前不负面：静默不记录', () => {
        observeUserMood('co3', 'gift', '', 'happy');
        observeUserMood('co3', 'gift', 'happy', 'sad');
        expect(getComfortFeedback('co3').entries).toHaveLength(0);
        expect(getComfortFeedback('co3').fatigue.gift).toBeUndefined();
    });
});

describe('captureExplicitFeedback', () => {
    it('命中好评短语 → 记显式 good（归因 proxy）', () => {
        captureExplicitFeedback('cc1', 'clingy', 'sad', '你这样哄我挺好');
        const ent = getComfortFeedback('cc1').entries;
        expect(ent).toHaveLength(1);
        expect(ent[0].explicit).toBe(true);
        expect(ent[0].reaction).toBe('good');
        expect(ent[0].action).toBe('clingy');
    });
    it('命中差评短语 → 记显式 bad', () => {
        captureExplicitFeedback('cc2', 'clingy', 'sad', '你能不能别老这样');
        expect(getComfortFeedback('cc2').entries[0].reaction).toBe('bad');
    });
    it('无表态 → 不记录', () => {
        captureExplicitFeedback('cc3', 'clingy', 'sad', '今天天气不错');
        expect(getComfortFeedback('cc3').entries).toHaveLength(0);
    });
});

describe('summarizeComfortFeedback 跨情境汇总', () => {
    it('显式 good(+2) 与隐式 bad(+1) 汇总净分 +1，fatigued 列超阈值动作', () => {
        recordExplicitFeedback('cs1', 'sad', 'gift', 'good');
        recordImplicitFeedback('cs1', 'angry', 'gift', 'bad');
        // 制造疲劳：gift 用 4 次（超阈值 3）
        for (let i = 0; i < 4; i++) bumpFatigue('cs1', 'gift');
        const s = summarizeComfortFeedback('cs1');
        expect(s.byAction.gift?.net).toBe(1); // +2(good显式) -1(bad隐式)
        expect(s.fatigued).toContain('gift');
    });
});
