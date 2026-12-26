/**
 * AI 更新印象时保留用户手改字段（2026-12-15，12-15 晚修订）。
 * 相处栏 = char 视角下认为 user 喜欢被怎样对待：AI 生成/更新照常产出，
 * 只有用户在面板里改过它（登记进 userEditedFields）才保留用户版；其余字段同理。
 */
import { describe, it, expect } from 'vitest';
import { normalizeUserImpression, mergeUserEditedImpression } from './impression';
import type { UserImpression } from './../types';

const base = (): UserImpression => normalizeUserImpression({
    version: 3,
    treatment_preference: '用户改过的：希望你多夸夸我',
    userEditedFields: ['treatment_preference', 'personality_core.summary', 'value_map.likes'],
    value_map: { likes: ['被记得', '散步'], dislikes: ['被敷衍'], core_values: '真诚' },
    behavior_profile: { tone_style: '温柔', emotion_summary: '稳定', response_patterns: '细腻' },
    emotion_schema: { triggers: { positive: ['夸奖'], negative: ['冷淡'] }, comfort_zone: '安静处', stress_signals: ['沉默'] },
    personality_core: { observed_traits: ['敏感'], interaction_style: '黏人', summary: '用户手写的总结' },
})!;

describe('mergeUserEditedImpression', () => {
    it('相处栏用户改过 → 保留用户版，不被 AI 更新冲掉', () => {
        const prev = base();
        const ai = normalizeUserImpression({
            version: 4,
            treatment_preference: 'AI 新写的相处偏好',
            value_map: { likes: ['AI新喜欢'] },
        })!;
        const merged = mergeUserEditedImpression(ai, prev);
        expect(merged.treatment_preference).toBe('用户改过的：希望你多夸夸我');
    });

    it('相处栏用户没改过 → 跟随 AI 更新（他来更新）', () => {
        const prev = base();
        // 模拟旧印象：相处栏是 AI 上次写的，且 userEditedFields 里没有它
        const prevNotEdited: UserImpression = {
            ...prev,
            treatment_preference: 'AI 上次写的旧偏好',
            userEditedFields: ['personality_core.summary'],
        };
        const ai = normalizeUserImpression({
            version: 4,
            treatment_preference: 'AI 本次更新：你觉得 TA 喜欢被认真倾听',
        })!;
        const merged = mergeUserEditedImpression(ai, prevNotEdited);
        expect(merged.treatment_preference).toBe('AI 本次更新：你觉得 TA 喜欢被认真倾听');
    });

    it('保留用户编辑过的其他字段：summary 与 likes 用旧值，未编辑字段用 AI 新值', () => {
        const prev = base();
        const ai = normalizeUserImpression({
            version: 4,
            treatment_preference: 'AI 新写的相处偏好',
            value_map: { likes: ['AI新喜欢'], dislikes: ['AI新讨厌'], core_values: 'AI新价值' },
            behavior_profile: { tone_style: 'AI新语气', emotion_summary: 'AI新总结', response_patterns: '' },
            emotion_schema: { triggers: { positive: [], negative: [] }, comfort_zone: 'AI新舒适区', stress_signals: [] },
            personality_core: { observed_traits: [], interaction_style: 'AI新模式', summary: 'AI覆盖的总结' },
        })!;
        const merged = mergeUserEditedImpression(ai, prev);
        // 用户编辑过的 → 旧值
        expect(merged.treatment_preference).toBe('用户改过的：希望你多夸夸我');
        expect(merged.personality_core.summary).toBe('用户手写的总结');
        expect(merged.value_map.likes).toEqual(['被记得', '散步']);
        // 未编辑的 → AI 新值
        expect(merged.value_map.dislikes).toEqual(['AI新讨厌']);
        expect(merged.behavior_profile.tone_style).toBe('AI新语气');
        expect(merged.personality_core.interaction_style).toBe('AI新模式');
    });

    it('无旧印象时直接返回 AI 对象；userEditedFields 合并去重', () => {
        const ai = normalizeUserImpression({ value_map: { likes: ['x'] } })!;
        expect(mergeUserEditedImpression(ai, undefined)).toBe(ai);

        const prev = base();
        const ai2 = { ...base(), userEditedFields: ['emotion_schema.comfort_zone'] };
        const merged = mergeUserEditedImpression(ai2 as UserImpression, prev);
        expect(new Set(merged.userEditedFields).size).toBe(merged.userEditedFields!.length);
        expect(merged.userEditedFields).toContain('emotion_schema.comfort_zone');
        expect(merged.userEditedFields).toContain('personality_core.summary');
    });
});
