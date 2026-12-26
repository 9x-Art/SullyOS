import { describe, it, expect, beforeEach } from 'vitest';
import { resolveComfort, buildComfortBlock, buildTemperamentEvalNote, scoreProactiveApproaches, buildProactiveComfortHint } from './comfortStyle';
import { recordExplicitFeedback, bumpFatigue } from './comfortFeedback';
import type { CharacterProfile } from '../types';
import type { RelationIntentData } from './relationIntent';

class MemStorage {
    store: Record<string, string> = {};
    getItem(k: string) { return k in this.store ? this.store[k] : null; }
    setItem(k: string, v: string) { this.store[k] = v; }
    removeItem(k: string) { delete this.store[k]; }
    clear() { this.store = {}; }
}
beforeEach(() => { (globalThis as any).localStorage = new MemStorage(); });

function makeChar(overrides: Partial<CharacterProfile> = {}): CharacterProfile {
    return {
        id: 'test', name: '测试', avatar: '', description: '', systemPrompt: '',
        memories: [], ...overrides,
    } as CharacterProfile;
}

describe('resolveComfort 四层 fallback', () => {
    it('Tier0: 作者显式写了就用作者的，不被覆盖', () => {
        const c = makeChar({
            comfortStyle: { preferred: ['letter'], avoided: [], fallback: 'letter' },
            temperament: { bottomLines: ['x'], quickToAnger: false, reconcilesFirst: true, disagreesOpenly: false },
        });
        const r = resolveComfort(c);
        expect(r.comfortStyle.preferred).toEqual(['letter']);
    });

    it('Tier1: 傲娇关键词命中傲娇画像（不擅长 clingy、吵完先服软）', () => {
        const c = makeChar({ description: '一个傲娇的少女' });
        const r = resolveComfort(c);
        expect(r.comfortStyle.avoided).toContain('clingy');
        expect(r.temperament.reconcilesFirst).toBe(true);
    });

    it('Tier1: 高冷关键词命中高冷画像（不擅长 clingy）', () => {
        const c = makeChar({ systemPrompt: '你是高冷的霸总' });
        const r = resolveComfort(c);
        expect(r.comfortStyle.avoided).toContain('clingy');
    });

    it('Tier3: 没有任何线索 → 中性基线（有温度、有兜底）', () => {
        const c = makeChar({ description: '一个普通角色' });
        const r = resolveComfort(c);
        expect(r.comfortStyle.fallback).toBe('verbal_soft');
        expect(r.comfortStyle.preferred.length).toBeGreaterThan(0);
    });
});

describe('buildComfortBlock 注入文本', () => {
    it('包含用户软边界（硬上限，必须尊重）', () => {
        const c = makeChar({ userSoftBoundaries: ['别冷战'] });
        const block = buildComfortBlock(c, null, undefined);
        expect(block).toContain('别冷战');
        expect(block).toContain('必须尊重');
    });

    it('包含脾气 / 主体性提示', () => {
        const c = makeChar({ description: '傲娇' });
        const block = buildComfortBlock(c, null, undefined);
        expect(block).toContain('脾气');
    });

    it('内驱 repair 方向 → 提示道歉 / 信道歉', () => {
        const c = makeChar({ description: '温柔' });
        const ri = { intent: { direction: 'repair', pace: 3, nextAction: '', requiredSignal: '', avoid: '', validUntil: '' } } as RelationIntentData;
        const block = buildComfortBlock(c, ri, undefined);
        expect(block).toContain('道歉');
    });

    it('内驱 step_back 方向 → 提示给空间是合适的', () => {
        const c = makeChar({ description: '温柔' });
        const ri = { intent: { direction: 'step_back', pace: 2, nextAction: '', requiredSignal: '', avoid: '', validUntil: '' } } as RelationIntentData;
        const block = buildComfortBlock(c, ri, undefined);
        expect(block).toContain('空间');
    });
});

describe('buildComfortBlock 消费反馈', () => {
    it('显式好评把该动作排到偏好最前，并生成近期反馈弱提示', () => {
        // 傲娇原型：preferred = [gift, verbal_soft, space]
        const c = makeChar({ description: '傲娇' });
        recordExplicitFeedback('test', 'sad', 'space', 'good'); // space 原本排第 3
        const block = buildComfortBlock(c, null, undefined);
        // 偏好行第一个应是 space（被好评顶到最前）
        const m = block.match(/偏好的安抚方式是：([^；]+)/);
        expect(m).toBeTruthy();
        expect(m![1].split('、')[0]).toBe('space');
        // 近期反馈行出现「受用 … 安静陪着 / 给空间」
        expect(block).toContain('近期反馈');
        expect(block).toContain('安静陪着 / 给空间');
    });

    it('疲劳超阈值 → 近期反馈提示换个法子，且该动作被降权', () => {
        const c = makeChar({ description: '傲娇' }); // preferred = [gift, verbal_soft, space]
        for (let i = 0; i < 4; i++) bumpFatigue('test', 'gift'); // 超阈值 3
        const block = buildComfortBlock(c, null, undefined);
        expect(block).toContain('用太多次了，换个法子');
        // gift 原本排第 1，因疲劳降权应排到后面（不再是第一个）
        const m = block.match(/偏好的安抚方式是：([^；]+)/);
        expect(m![1].split('、')[0]).not.toBe('gift');
    });
});

describe('SOOTHE_ACTION_OPTIONS（编辑面板渲染清单）', () => {
    it('导出 9 种动作且 value 唯一，面板不会漏选项', async () => {
        const { SOOTHE_ACTION_OPTIONS, ACTION_LABEL } = await import('./comfortStyle');
        const values = SOOTHE_ACTION_OPTIONS.map((o) => o.value);
        expect(values.length).toBe(9);
        expect(new Set(values).size).toBe(9);
        // 每个选项都有可读中文标签
        for (const v of values) expect(ACTION_LABEL[v]).toBeTruthy();
    });
});

describe('buildComfortBlock · 脾气行为授权（#6）', () => {
    it('有 bottomLines / 三开关 → 输出明确行为授权（非装饰）', () => {
        const c = makeChar();
        const rich: CharacterProfile = {
            ...c,
            temperament: {
                bottomLines: ['被敷衍', '被当工具人'],
                quickToAnger: true,
                reconcilesFirst: true,
                disagreesOpenly: true,
            },
        };
        const block = buildComfortBlock(rich, null, undefined);
        expect(block).toContain('行为授权');
        expect(block).toContain('冷脸');
        expect(block).toContain('当面反对');
        expect(block).toContain('先服软');
        expect(block).toContain('易怒');
    });

    it('无显著脾气（BALANCED）→ 不输出脾气段，保持干净', () => {
        const c = makeChar(); // 无 description → Tier3 BALANCED，全默认
        expect(buildComfortBlock(c, null, undefined)).not.toContain('脾气');
    });
});

describe('buildTemperamentEvalNote（#6 情绪评估注入）', () => {
    it('有显著脾气 → 返回非空且含各要点', () => {
        const note = buildTemperamentEvalNote({
            bottomLines: ['被敷衍'],
            quickToAnger: true,
            reconcilesFirst: true,
            disagreesOpenly: true,
        });
        expect(note).toContain('性格底色');
        expect(note).toContain('易炸毛');
        expect(note).toContain('当面反对');
        expect(note).toContain('先服软');
        expect(note).toContain('冷');
    });

    it('全默认 → 返回空串，避免污染大多数角色', () => {
        expect(buildTemperamentEvalNote({
            bottomLines: [], quickToAnger: false, reconcilesFirst: false, disagreesOpenly: false,
        })).toBe('');
    });
});

describe('scoreProactiveApproaches · 主动消息打分选招（#7）', () => {
    it('基础分：首选动作排最前、回避动作负分', () => {
        const c = makeChar({
            comfortStyle: { preferred: ['gift', 'verbal_soft'], avoided: ['clingy'], fallback: 'verbal_soft' },
        });
        const ranked = scoreProactiveApproaches(c);
        expect(ranked[0].action).toBe('gift'); // 首选基础分 3，最高
        const clingy = ranked.find((r) => r.action === 'clingy')!;
        expect(clingy.score).toBeLessThan(0); // 回避动作 -3
    });

    it('反馈好评把该动作顶到最前（gift 3 + 好评 2 = 5 > verbal_soft 2）', () => {
        const c = makeChar({
            comfortStyle: { preferred: ['gift', 'verbal_soft'], avoided: ['clingy'], fallback: 'verbal_soft' },
        });
        recordExplicitFeedback('test', 'sad', 'verbal_soft', 'good'); // net +2
        const ranked = scoreProactiveApproaches(c);
        expect(ranked[0].action).toBe('verbal_soft');
    });

    it('疲劳超阈值 → 该动作被降权（低于兜底基础分）', () => {
        const c = makeChar({
            comfortStyle: { preferred: ['gift'], avoided: [], fallback: 'verbal_soft' },
        });
        for (let i = 0; i < 4; i++) bumpFatigue('test', 'gift'); // 超阈值 3，score 3-1.5=1.5
        const ranked = scoreProactiveApproaches(c);
        const gift = ranked.find((r) => r.action === 'gift')!;
        expect(gift.score).toBeLessThan(2); // 被疲劳压到比单纯基础分低
    });
});

describe('buildProactiveComfortHint · 主动消息弱参考提示（#7）', () => {
    it('零反馈数据 → 返回空串，不给零数据角色加噪声', () => {
        const c = makeChar({ comfortStyle: { preferred: ['gift'], avoided: [], fallback: 'gift' } });
        expect(buildProactiveComfortHint(c)).toBe('');
    });

    it('有受用/疲劳/不受用反馈 → 各点都进提示', () => {
        const c = makeChar({
            id: 'test', name: '小白',
            comfortStyle: { preferred: ['gift', 'verbal_soft'], avoided: ['clingy'], fallback: 'verbal_soft' },
        });
        recordExplicitFeedback('test', 'sad', 'verbal_soft', 'good'); // 受用
        recordExplicitFeedback('test', 'sad', 'clingy', 'bad');      // 不受用
        for (let i = 0; i < 4; i++) bumpFatigue('test', 'gift');     // 疲劳
        const hint = buildProactiveComfortHint(c);
        expect(hint).toContain('受用');
        expect(hint).toContain('用太多次');
        expect(hint).toContain('不太受用');
        expect(hint).toContain('送礼 / 投喂'); // gift 标签
        expect(hint).toContain('撒娇黏人');     // clingy 标签
    });
});
