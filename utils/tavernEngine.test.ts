import { describe, expect, it } from 'vitest';
import { buildTavernApiMessages, buildTavernSystemPrompt, TAVERN_DEFAULT_HISTORY_LIMIT } from './tavernEngine';
import { FANWAI_BAN_WORDS } from './fanwai/banWords';
import type { CharacterProfile, TavernMessage, UserProfile } from '../types';

const char = { name: '小满', description: '温柔的咖啡师', systemPrompt: '说话轻声细语' } as CharacterProfile;
const user = { name: '阿澈' } as UserProfile;
const msg = (i: number, role: 'user' | 'assistant'): TavernMessage => ({
    id: `m${i}`, sessionId: 's1', role, content: `第${i}楼`, createdAt: i,
});

describe('酒馆引擎（P0）', () => {
    it('system prompt 是小说体约定，带角色与用户名，且不含气泡短句要求', () => {
        const p = buildTavernSystemPrompt(char, user);
        expect(p).toContain('阿澈');
        expect(p).toContain('小满');
        expect(p).toContain('温柔的咖啡师');
        expect(p).toContain('小说体长文');
        expect(p).toContain('不是微信气泡短句');
    });

    it('buildTavernApiMessages 按历史倒序截断且末尾追加本轮用户输入', () => {
        const history = Array.from({ length: 40 }, (_, i) => msg(i, i % 2 ? 'assistant' : 'user'));
        const out = buildTavernApiMessages('SYS', history, '本轮输入', 5);
        expect(out).toHaveLength(7);
        expect(out[0]).toEqual({ role: 'system', content: 'SYS' });
        expect(out[1].content).toBe('第35楼');
        expect(out[5].content).toBe('第39楼');
        expect(out[6]).toEqual({ role: 'user', content: '本轮输入' });
    });

    it('默认历史上限为正数', () => {
        expect(TAVERN_DEFAULT_HISTORY_LIMIT).toBeGreaterThan(0);
    });

    it('P2-A：预设文本进 system prompt，宏展开；presetOverridesStyle 时跳过内置写作约定', () => {
        const withPreset = buildTavernSystemPrompt(char, user, { presetText: '你是{{char}}，和{{user}}对话。' });
        expect(withPreset).toContain('酒馆预设');
        expect(withPreset).toContain('你是小满，和阿澈对话。');
        expect(withPreset).toContain('小说体长文'); // 默认不覆盖，内置约定仍在

        const overridden = buildTavernSystemPrompt(char, user, { presetText: '自定义写法', presetOverridesStyle: true });
        expect(overridden).not.toContain('小说体长文');
        expect(overridden).toContain('自定义写法');
    });

    it('叙事三档：strict 保留不代写硬规则；moderate/active 替换它且带用户名', () => {
        const strict = buildTavernSystemPrompt(char, user, { narrationMode: 'strict' });
        expect(strict).toContain('不要代替「阿澈」说话');

        const moderate = buildTavernSystemPrompt(char, user, { narrationMode: 'moderate' });
        expect(moderate).toContain('适度推进');
        expect(moderate).not.toContain('不要代替「阿澈」说话'); // 硬规则已被替换，避免冲突
        expect(moderate).toContain('阿澈');

        const active = buildTavernSystemPrompt(char, user, { narrationMode: 'active' });
        expect(active).toContain('主动代写');
        expect(active).not.toContain('不要代替「阿澈」说话');
    });

    it('篇幅与文风档位各自注入；medium/default 不额外注入', () => {
        const epic = buildTavernSystemPrompt(char, user, { lengthMode: 'epic', styleMode: 'witty' });
        expect(epic).toContain('超长');
        expect(epic).toContain('轻松幽默');
        expect(epic).not.toContain('200~600 字'); // 篇幅硬规则被替换

        const defaults = buildTavernSystemPrompt(char, user, { lengthMode: 'medium', styleMode: 'default' });
        expect(defaults).toContain('200~600 字');
        expect(defaults).not.toContain('本次会话的写作设置');
    });

    it('presetOverridesStyle 下会话级设置仍生效（不依赖内置约定段）', () => {
        const p = buildTavernSystemPrompt(char, user, {
            presetText: '自定义写法',
            presetOverridesStyle: true,
            narrationMode: 'active',
            lengthMode: 'long',
            styleMode: 'ornate',
        });
        expect(p).not.toContain('小说体长文'); // 内置段确实被跳过
        expect(p).toContain('本次会话的写作设置');
        expect(p).toContain('主动代写');
        expect(p).toContain('篇幅');
        expect(p).toContain('华丽细腻');
    });

    it('语言红线：复用番外禁词唯一真源，且预设接管写作约定时仍生效', () => {
        const p = buildTavernSystemPrompt(char, user);
        expect(p).toContain('语言红线');
        expect(p).toContain(FANWAI_BAN_WORDS[0]);
        expect(p).toContain('痛苦不许音效化');
        expect(p).toContain('不许事后清算式反诘');

        // 预设接管内置写作约定时，禁词红线依旧在（硬性要求不受 presetOverridesStyle 影响）
        const overridden = buildTavernSystemPrompt(char, user, {
            presetText: '自定义写法',
            presetOverridesStyle: true,
        });
        expect(overridden).toContain('语言红线');
        expect(overridden).toContain(FANWAI_BAN_WORDS[0]);
    });
});
