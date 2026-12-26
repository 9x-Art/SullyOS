/**
 * 锁住番外语言规则口径：
 *  - 禁词表：硬性要求（2026-11-13 起进番外，生成 + 续写）；
 *  - 「比起这样说」：2026-11-15 起降级为「char 知道的喜好（建议）」，不再硬性；
 *  - 聊天侧 promptAssembler 不受本文件影响。
 */
import { describe, it, expect } from 'vitest';
import type { CharacterProfile, FanwaiStory, StylePreference, UserProfile } from '../../types';
import { FANWAI_BAN_WORDS, buildFanwaiLanguageRulesBlock, collectEnabledStylePrefs } from './banWords';
import { buildFanwaiPrompt, buildContinueFanwaiPrompt } from '../fanwaiGenerator';

const prefs: StylePreference[] = [
    { id: 'sp_1', avoid: '别告诉我该怎么做', prefer: '先问我一句想怎样', createdAt: 20, enabled: true },
    { id: 'sp_2', avoid: '停用掉的句式', prefer: '不该出现', createdAt: 10, enabled: false },
];

const char = { id: 'char-1', name: '小白', systemPrompt: '话少但心软' } as CharacterProfile;
const user = { name: '阿明', bio: '爱发呆', stylePreferences: prefs } as UserProfile;
const story = {
    id: 'fw-1', charId: char.id, charName: char.name, style: 'healing', wordCount: 1000,
    pov: 'third', content: '从前有个下雪的傍晚……', createdAt: 1,
} as FanwaiStory;

describe('番外语言规则：禁词表（硬性）+ 比起这样说（建议）', () => {
    it('禁词表进规则块且保持硬性标题，逐条都在', () => {
        const block = buildFanwaiLanguageRulesBlock({ user, char, userName: '阿明' });
        expect(block).toContain('### 语言红线（硬性要求，全篇每一句都适用）');
        expect(block).toContain('【严禁使用的陈词滥调】');
        FANWAI_BAN_WORDS.slice(0, 5).forEach(w => expect(block).toContain(w));
    });

    it('只取启用中的「比起这样说」，停用 / 空条目不注入', () => {
        const enabled = collectEnabledStylePrefs(user);
        expect(enabled).toHaveLength(1);
        expect(enabled[0].avoid).toBe('别告诉我该怎么做');
        const block = buildFanwaiLanguageRulesBlock({ user, char, userName: '阿明' });
        expect(block).toContain('比起「别告诉我该怎么做」，阿明更喜欢先问我一句想怎样这样的做法/表达');
        expect(block).not.toContain('停用掉的句式');
    });

    it('「比起这样说」降级为建议：以「char 知道的喜好」注入，不再是硬性要求', () => {
        const block = buildFanwaiLanguageRulesBlock({ user, char, userName: '阿明' });
        // 建议块存在，且用 char 视角（小白知道阿明的喜好）
        expect(block).toContain('### 小白 知道的喜好（建议参考，不是硬性要求）');
        expect(block).toContain('阿明 亲口说过的喜好');
        expect(block).toContain('像一个真正懂得 阿明 的人');
        // 旧的硬性措辞必须消失
        expect(block).not.toContain('必须遵守的硬性要求');
        expect(block).not.toContain('都要避开「比起」里列出的句式');
    });

    it('角色级观察偏好同样降级为建议，不再「必须遵守」', () => {
        const charWithObs = {
            ...char,
            styleObserved: [{ id: 'o1', avoid: '报备式关心', prefer: '默默把伞递过来', status: 'accepted', createdAt: 5 }],
        } as CharacterProfile;
        const block = buildFanwaiLanguageRulesBlock({ user, char: charWithObs, userName: '阿明' });
        expect(block).toContain('相处中观察到的喜好');
        expect(block).toContain('比起「报备式关心」，阿明更喜欢默默把伞递过来这样的做法/表达');
        expect(block).not.toContain('同样必须遵守');
    });

    it('没有偏好时只保留禁词表，不产生空的偏好块', () => {
        const block = buildFanwaiLanguageRulesBlock({ char });
        expect(block).toContain('【严禁使用的陈词滥调】');
        expect(block).not.toContain('知道的喜好');
    });

    it('生成 prompt（常规模式）：禁词表硬性 + 喜好建议都在', () => {
        const prompt = buildFanwaiPrompt(char, user, {
            styleName: '温柔治愈', styleHint: '短句', wordCount: 1000,
            wordCountIsCustom: false, pov: 'third', worldSetting: '',
        });
        expect(prompt).toContain('### 语言红线');
        expect(prompt).toContain('闪过一丝');
        expect(prompt).toContain('比起「别告诉我该怎么做」');
        expect(prompt).toContain('知道的喜好（建议参考，不是硬性要求）');
    });

    it('生成 prompt（随机模式）同样带上', () => {
        const prompt = buildFanwaiPrompt(char, user, {
            styleName: '温柔治愈', styleHint: '短句', wordCount: 1000,
            wordCountIsCustom: false, pov: 'third', worldSetting: '', randomMode: true,
        });
        expect(prompt).toContain('### 语言红线');
        expect(prompt).toContain('比起「别告诉我该怎么做」');
    });

    it('续写 prompt 也带上（显式传入最新偏好）', () => {
        const prompt = buildContinueFanwaiPrompt(char, story, undefined, collectEnabledStylePrefs(user));
        expect(prompt).toContain('### 语言红线');
        expect(prompt).toContain('闪过一丝');
        expect(prompt).toContain('比起「别告诉我该怎么做」');
        expect(prompt).toContain('知道的喜好（建议参考，不是硬性要求）');
    });
});
