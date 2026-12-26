import { describe, it, expect } from 'vitest';
import { buildCoreFactsCard, buildCoreFactsDetail, firstSentence, hasCoreFacts, shouldExpandCoreFacts } from './coreFacts';
import type { CharacterProfile } from '../types';

const char = (coreFacts?: CharacterProfile['coreFacts']): CharacterProfile => ({
    id: 'c1', name: '小雪', avatar: '', description: '', systemPrompt: '', memories: [],
    ...(coreFacts ? { coreFacts } : {}),
} as CharacterProfile);

describe('coreFacts · firstSentence', () => {
    it('按中文句读取首句', () => {
        expect(firstSentence('每天九点上班。六点下班。通勤半小时。')).toBe('每天九点上班');
    });
    it('换行与分号也能切', () => {
        expect(firstSentence('早起跑步\n然后做早餐')).toBe('早起跑步');
        expect(firstSentence('身高168；头发是深棕色')).toBe('身高168');
    });
    it('无句读超长截断', () => {
        expect(firstSentence('一'.repeat(80), 10)).toBe('一'.repeat(10) + '…');
    });
    it('空值安全', () => {
        expect(firstSentence(undefined)).toBe('');
        expect(firstSentence('   ')).toBe('');
    });
});

describe('coreFacts · hasCoreFacts', () => {
    it('无字段返回 false', () => {
        expect(hasCoreFacts(null)).toBe(false);
        expect(hasCoreFacts(char())).toBe(false);
        expect(hasCoreFacts(char({ schedule: '   ' }))).toBe(false);
    });
    it('任一栏有内容即 true', () => {
        expect(hasCoreFacts(char({ schedule: '九点上班' }))).toBe(true);
    });
});

describe('coreFacts · buildCoreFactsCard', () => {
    it('无常识返回空串', () => {
        expect(buildCoreFactsCard(char())).toBe('');
    });
    it('每栏只取首句，禁区单独做行为约束', () => {
        const c = char({
            schedule: '每天九点上班。六点下班。通勤半小时。',
            identity: '二十八岁，插画师',
            appearance: '身高168。深棕色长发。',
            preferences: '爱喝冰美式。讨厌香菜。',
            taboos: '不喜欢被问前任。问了会沉默。',
        });
        const card = buildCoreFactsCard(c);
        expect(card).toContain('作息：每天九点上班');
        expect(card).toContain('身份：二十八岁，插画师');
        expect(card).toContain('外貌：身高168');
        expect(card).toContain('喜好：爱喝冰美式');
        expect(card).not.toContain('六点下班');
        expect(card).not.toContain('深棕色长发');
        expect(card).toContain('TA 不爱被问的话题：不喜欢被问前任');
        expect(card).toContain('自然岔开');
    });
    it('只有禁区时只输出行为约束，不输出固定事实段', () => {
        const card = buildCoreFactsCard(char({ taboos: '别提体重' }));
        expect(card).not.toContain('固定事实');
        expect(card).toContain('TA 不爱被问的话题：别提体重');
    });
    it('只有作息也能出卡（P0 核心场景：几点上下班）', () => {
        const card = buildCoreFactsCard(char({ schedule: '每天上午九点到公司，傍晚六点下班。' }));
        expect(card).toContain('作息：每天上午九点到公司，傍晚六点下班');
        expect(card).toContain('被问到自己的作息');
    });
});

describe('coreFacts · shouldExpandCoreFacts', () => {
    it('问到具体自我事实时展开', () => {
        expect(shouldExpandCoreFacts('你几点下班？')).toBe(true);
        expect(shouldExpandCoreFacts('你生日是哪天呀')).toBe(true);
        expect(shouldExpandCoreFacts('你喜欢吃什么')).toBe(true);
        expect(shouldExpandCoreFacts('你住哪个城市')).toBe(true);
        expect(shouldExpandCoreFacts('有什么不爱听的话题吗')).toBe(true);
    });
    it('普通聊天不展开', () => {
        expect(shouldExpandCoreFacts('今天天气真好')).toBe(false);
        expect(shouldExpandCoreFacts('')).toBe(false);
        expect(shouldExpandCoreFacts(undefined)).toBe(false);
    });
});

describe('coreFacts · buildCoreFactsDetail', () => {
    it('详单保留全文与换行', () => {
        const detail = buildCoreFactsDetail(char({
            schedule: '九点上班。\n六点下班。',
            identity: '插画师',
        }));
        expect(detail).toContain('作息：九点上班。\n六点下班。');
        expect(detail).toContain('身份：插画师');
    });
    it('空栏不出现在详单', () => {
        const detail = buildCoreFactsDetail(char({ identity: '插画师' }));
        expect(detail).toBe('身份：插画师');
        expect(detail).not.toContain('作息');
    });
});
