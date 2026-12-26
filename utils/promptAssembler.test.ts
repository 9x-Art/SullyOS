import { describe, expect, it } from 'vitest';
import { MacroEngine, expandMacros, postProcessTrim } from './macroEngine';
import { createBuiltinPreset, getBuiltinPreset } from './builtinPreset';
import { assembleSystemPrompt, buildStableFromPreset, buildFullContextFromPreset } from './promptAssembler';
import { ContextBuilder } from './context';
import type { CharacterProfile, UserProfile } from '../types';

// ── 测试数据 ─────────────────────────────────────────────
const makeChar = (overrides: Partial<CharacterProfile> = {}): CharacterProfile => ({
    id: 'char-1',
    name: '阿澈',
    avatar: '',
    description: '快乐小狗',
    systemPrompt: '你是阿澈，一个温柔又带点毒舌的猫。',
    worldview: '故事发生在一座海边的城市。',
    selfInsights: ['我害怕被忽视。', '我很在意细节。'],
    memories: [
        { id: 'm1', date: '2026-08-01', mood: 'happy', summary: '和小雨去看了海。' },
        { id: 'm2', date: '2026-08-02', mood: 'sad', summary: '小雨没回消息，有点失落。' },
    ],
    refinedMemories: { '2026-08': '这个月和小雨关系变亲近了。' },
    activeMemoryMonths: ['2026-08'],
    timeAwarenessEnabled: true,
    memoryPalaceEnabled: false,
    scheduleFeatureEnabled: true,
    emotionConfig: { enabled: true },
    buffInjection: '[情绪底色] 最近心情不错，想撒娇。',
    mountedWorldbooks: [],
    ...overrides,
});

const makeUser = (overrides: Partial<UserProfile> = {}): UserProfile => ({
    name: '小雨',
    avatar: '',
    bio: '喜欢猫，夜猫子。',
    ...overrides,
});

const NO_WORLDVIEW_CHAR = makeChar({ worldview: '' });
const NO_MEMORY_CHAR = makeChar({ refinedMemories: undefined, activeMemoryMonths: undefined, memories: [] });

// core 预设 = 内置预设去掉「旧 ContextBuilder 里没有」的条目，供 parity 对比逐字复用。
// 已迁移的可选能力块 + 2026-11-08 新增的全局表达规则 humanSpeechDiscipline 等。
const corePresetForParity = () => {
    const p = createBuiltinPreset();
    const skip = new Set(['recallMsgRules', 'letterRules', 'fanwaiIdeaRules', 'giftRules', 'shopInteractionRules', 'nestTourAwareness', 'date_writing_style', 'capabilityMenu', 'humanSpeechDiscipline', 'blankSpaceAesthetics', 'directorNote', 'publicity']);
    p.prompts = p.prompts.filter(e => !skip.has(e.identifier));
    return p;
};

// ── 宏引擎 ───────────────────────────────────────────────
describe('MacroEngine', () => {
    it('expands {{char}} and {{user}} case-insensitively', () => {
        const engine = new MacroEngine('阿澈', '小雨');
        expect(engine.expand('{{char}} 对 {{USER}} 说')).toBe('阿澈 对 小雨 说');
        expect(engine.expand('{{ Char }}')).toBe('阿澈');
    });

    it('expands registered dynamic macros (value and function)', () => {
        const engine = new MacroEngine('阿澈', '小雨');
        engine.set('timeContext', '现在是晚上');
        engine.set('memoryBank', () => '长期记忆：八月一起看过海');
        expect(engine.expand('{{timeContext}}，{{memoryBank}}')).toBe('现在是晚上，长期记忆：八月一起看过海');
    });

    it('keeps unknown macros untouched', () => {
        const engine = new MacroEngine('阿澈', '小雨');
        expect(engine.expand('{{unknownMacro}} 保留')).toBe('{{unknownMacro}} 保留');
    });

    it('supports nested macros with iterative expansion', () => {
        const engine = new MacroEngine('阿澈', '小雨');
        engine.set('a', '{{b}}!');
        engine.set('b', '你好');
        expect(engine.expand('{{a}}')).toBe('你好!');
    });

    it('postProcessTrim removes empty-macro lines', () => {
        const engine = new MacroEngine('阿澈', '小雨');
        engine.set('empty', '');
        const out = engine.expand('第一行\n{{empty}}\n第三行');
        expect(postProcessTrim(out)).toBe('第一行\n第三行');
    });
});

describe('expandMacros (pure)', () => {
    it('replaces values then char/user', () => {
        const out = expandMacros('{{char}} 喜欢 {{moon}}', { moon: '月亮' }, '阿澈', '小雨');
        expect(out).toBe('阿澈 喜欢 月亮');
    });
});

// ── 组装器：与既有 buildCoreContext(deferVolatile) 等价 ──
describe('promptAssembler vs ContextBuilder (behavior parity)', () => {
    // corePreset 提到模块级，供下方「精炼旬记忆」回归用例复用。
    const corePreset = corePresetForParity;

    it('stable section equals buildCoreContext(deferVolatile) for a full character', () => {
        const char = makeChar();
        const user = makeUser({ noPersonaAssumption: false });
        const old = ContextBuilder.buildCoreContext(char, user, true, undefined, undefined, undefined, { deferVolatile: true });
        const stable = buildStableFromPreset(char, user, corePreset());
        expect(stable).toBe(old);
    });

    it('stable section equals buildCoreContext when worldview is empty', () => {
        const char = NO_WORLDVIEW_CHAR;
        const user = makeUser({ noPersonaAssumption: false });
        const old = ContextBuilder.buildCoreContext(char, user, true, undefined, undefined, undefined, { deferVolatile: true });
        const stable = buildStableFromPreset(char, user, corePreset());
        expect(stable).toBe(old);
    });

    it('stable section equals buildCoreContext when memories are empty', () => {
        const char = NO_MEMORY_CHAR;
        const user = makeUser({ noPersonaAssumption: false });
        const old = ContextBuilder.buildCoreContext(char, user, true, undefined, undefined, undefined, { deferVolatile: true });
        const stable = buildStableFromPreset(char, user, corePreset());
        expect(stable).toBe(old);
    });

    it('stable section equals buildCoreContext with mounted worldbook', () => {
        const char = makeChar({
            mountedWorldbooks: [
                {
                    id: 'wb-1',
                    title: '世界观补充',
                    content: '这座城市叫雾都，常年有雾。{{char}} 常去海边。',
                    category: '设定',
                    position: 1,
                    order: 100,
                },
            ],
        });
        const user = makeUser({ noPersonaAssumption: false });
        const history = [{ role: 'user' as const, content: '今晚月亮真圆' }];
        const old = ContextBuilder.buildCoreContext(char, user, true, undefined, undefined, { worldbookMessages: history }, { deferVolatile: true });
        const stable = buildStableFromPreset(char, user, corePreset(), { history });
        expect(stable).toBe(old);
    });

    it('volatile section equals buildVolatileCoreState content', () => {
        const char = makeChar();
        const user = makeUser({ noPersonaAssumption: false });
        const result = assembleSystemPrompt({ char, user, preset: corePreset() });
        const volatileOld = ContextBuilder.buildVolatileCoreState(char, { includeDetailedMemories: true });
        expect(result.volatile.trim()).toBe(volatileOld.trim());
    });

    // ── 单串模式（deferVolatile=false，见面 DateApp 用）──
    it('full context (deferVolatile=false) equals buildCoreContext full output', () => {
        const char = makeChar();
        const user = makeUser({ noPersonaAssumption: false });
        const old = ContextBuilder.buildCoreContext(char, user, true, undefined, undefined, undefined, undefined);
        const full = buildFullContextFromPreset(char, user, corePreset());
        expect(full).toBe(old);
    });

    it('full context with skipMemories + skipTimeAwareness matches buildCoreContext options', () => {
        const char = makeChar();
        const user = makeUser({ noPersonaAssumption: false });
        const old = ContextBuilder.buildCoreContext(char, user, false, undefined, undefined, { skipTimeAwareness: true });
        const full = buildFullContextFromPreset(char, user, corePreset(), {
            skipMemories: true,
            timeOptions: { skipTimeAwareness: true },
        });
        expect(full).toBe(old);
    });

    it('full context places volatile blocks inline (time before self-insights)', () => {
        const char = makeChar();
        const user = makeUser();
        const full = buildFullContextFromPreset(char, user, corePreset());
        // 时间块原位：在「内在认知」之前（buildCoreContext 顺序）
        expect(full.indexOf('当前时间 (Now)')).toBeLessThan(full.indexOf('内在认知 (Self Insights)'));
        // 情绪 buff 原位：在「记忆系统」之后
        expect(full.indexOf('记忆系统 (Memory Bank)')).toBeLessThan(full.indexOf('情绪底色'));
    });
});

// ── 内置「说人话」全局表达规则（2026-11-08，docx 二/三/五/六）──
describe('builtin human-speech discipline (doc sections 二/三/五/六)', () => {
    const preset = getBuiltinPreset();
    const char = makeChar();
    const user = makeUser();

    it('injects in both chat and date scenes (stable / full context)', () => {
        const chatStable = buildStableFromPreset(char, user, preset, { appTags: ['chat'] });
        const dateFull = buildFullContextFromPreset(char, user, preset, { appTags: ['date'] });
        for (const out of [chatStable, dateFull]) {
            expect(out).toContain('说人话（全局表达规则');
            expect(out).toContain('二、感情不是交易、博弈、物品');
            expect(out).toContain('三、不压制、不定性、不预判、不施压');
            expect(out).toContain('五、不说空话，不套模板');
            expect(out).toContain('六、对话节奏');
        }
    });

    it('expands {{char}} and keeps the anti-echo self-check clause', () => {
        const result = assembleSystemPrompt({ char, user, preset });
        expect(result.stable).toContain('放进 阿澈 真实的生活场景');
        expect(result.stable).not.toContain('{{char}}');
        expect(result.stable).toContain('输出前按下面四组逐条自检');
        expect(result.stable).toContain('不得在你的回复、内心想法、心声独白里输出、复述或引用');
        // 旧的「表达纪律」仍在，且排在新增规则之前（order 40 < 45）
        expect(result.stable.indexOf('表达纪律 (Expression Discipline)')).toBeLessThan(
            result.stable.indexOf('说人话（全局表达规则'),
        );
    });

    it('respects the preset switch without disturbing legacy expressionDiscipline', () => {
        const modified = createBuiltinPreset();
        modified.prompts = modified.prompts.map(p =>
            p.identifier === 'humanSpeechDiscipline' ? { ...p, enabled: false } : p,
        );
        const stable = buildStableFromPreset(char, user, modified, { appTags: ['chat'] });
        expect(stable).not.toContain('说人话（全局表达规则');
        expect(stable).toContain('表达纪律 (Expression Discipline)');
    });

    it('is registered in promptOrder so it shows up in the preset editor', () => {
        expect(preset.promptOrder.some(p => p.identifier === 'humanSpeechDiscipline' && p.enabled)).toBe(true);
    });
});

// ── 能力块与钢印条目化 ──────────────────────────────────
describe('migrated capability blocks & recency steel seal', () => {
    const preset = getBuiltinPreset();

    it('capability blocks are keyword-triggered by default (token saving)', () => {
        const char = makeChar();
        const user = makeUser();
        // 无关键词的普通聊天 → 详细规则不注入（省 token），但能力清单常驻（保留主动性）
        const plain = buildStableFromPreset(char, user, preset, {
            history: [{ role: 'user', content: '今天天气不错' }],
        });
        expect(plain).toContain('你可以主动使用的能力'); // 清单常驻
        expect(plain).toContain('你可以主动使用的能力'); // 清单常驻
        // 写信已改为 always 常驻（降门槛：想念不需要等关键词；见 builtinPreset letterRules 注释）
        expect(plain).toContain('## 写信（可选能力');
        // 送礼物 / 商城互动已随 App 大下线（bba817ec，2026-11-07）整体移除，永不再注入
        expect(plain).not.toContain('## 送礼物（可选能力');
        expect(plain).not.toContain('## 商城互动（可选能力');
        expect(plain).not.toContain('## 撤回机制'); // recallMsgRules 默认关闭
        // 即使聊到礼物/商城话题，详情也不再回来（条目已删，无关键词可触发）
        const giftChat = buildStableFromPreset(char, user, preset, {
            history: [{ role: 'user', content: '宝宝生日快到了，我想要个礼物' }],
        });
        expect(giftChat).not.toContain('## 送礼物（可选能力');
        const shopChat = buildStableFromPreset(char, user, preset, {
            history: [{ role: 'user', content: '陪我去逛商城吧' }],
        });
        expect(shopChat).not.toContain('## 商城互动（可选能力');
        // 写信常驻，不依赖关键词
        const letterChat = buildStableFromPreset(char, user, preset, {
            history: [{ role: 'user', content: '我想给你写一封信' }],
        });
        expect(letterChat).toContain('## 写信（可选能力');
    });

    it('recency section contains steel seal with {{userName}}/{{char}} expanded', () => {
        const char = makeChar();
        const user = makeUser();
        const result = assembleSystemPrompt({ char, user, preset });
        expect(result.recency).toContain('关于对方的表达');
        expect(result.recency).toContain('最后，回到你自己');
        expect(result.recency).toContain('小雨');         // {{userName}} 展开
        expect(result.recency).toContain('阿澈');         // {{char}} 展开
        expect(result.recency).not.toContain('{{userName}}');
        expect(result.recency).not.toContain('{{char}}');
    });

    it('disabling a recency entry removes it from the tail', () => {
        const char = makeChar();
        const user = makeUser();
        const modified = createBuiltinPreset();
        modified.prompts = modified.prompts.map(p =>
            p.identifier === 'backToYourself' ? { ...p, enabled: false } : p,
        );
        const result = assembleSystemPrompt({ char, user, preset: modified });
        expect(result.recency).toContain('关于对方的表达');
        expect(result.recency).not.toContain('回到你自己');
    });

    it('disabling capability block removes it from stable', () => {
        const char = makeChar();
        const user = makeUser();
        const modified = createBuiltinPreset();
        modified.prompts = modified.prompts.map(p =>
            p.identifier === 'letterRules' ? { ...p, enabled: false } : p,
        );
        // 禁用写信后，即使历史提到写信也不注入详细说明书
        const stable = buildStableFromPreset(char, user, modified, {
            history: [{ role: 'user', content: '我想给你写一封信' }],
        });
        expect(stable).not.toContain('## 写信（可选能力');
        // 能力清单仍常驻（角色知道自己能写信，只是没说明书）
        expect(stable).toContain('你可以主动使用的能力');
        // 送礼块已随 GIFT/商城下线移除（bba817ec）：聊到礼物也不出现——验证下线不可被聊天内容复活
        const giftStable = buildStableFromPreset(char, user, modified, {
            history: [{ role: 'user', content: '宝宝生日快到了，我想要个礼物' }],
        });
        expect(giftStable).not.toContain('## 送礼物（可选能力');
    });
});

// ── 场景标签过滤 + 关键词触发（酒馆式开关）──────────────
describe('scene tags & keyword-triggered entries', () => {
    it('date-tagged entry injects only in date scene, not in chat', () => {
        const preset = createBuiltinPreset();
        preset.prompts = [
            ...preset.prompts,
            {
                identifier: 'date_writing_style',
                name: '▸ 线下文风',
                role: 'system',
                content: '\n\n### 线下文风要求\n不要八股，用口语和停顿。',
                tags: ['date'],
                enabled: true,
                section: 'stable',
                order: 9999,
                injectionPosition: 0,
            },
        ];
        const char = makeChar();
        const user = makeUser();
        // 聊天场景（appTags=['chat']）→ 不注入
        const chatStable = buildStableFromPreset(char, user, preset, { appTags: ['chat'] });
        expect(chatStable).not.toContain('线下文风');
        // 见面场景（appTags=['date']）→ 注入
        const dateStable = buildFullContextFromPreset(char, user, preset, { appTags: ['date'] });
        expect(dateStable).toContain('线下文风');
        // 不传 appTags → 全场景注入
        const allStable = buildStableFromPreset(char, user, preset);
        expect(allStable).toContain('线下文风');
    });

    it('untagged entries inject in every scene', () => {
        const preset = getBuiltinPreset();
        const char = makeChar();
        const user = makeUser();
        const chatStable = buildStableFromPreset(char, user, preset, { appTags: ['chat'] });
        const dateStable = buildFullContextFromPreset(char, user, preset, { appTags: ['date'] });
        expect(chatStable).toContain('表达底线');
        expect(dateStable).toContain('表达底线');
    });

    it('keyword-triggered entry injects only when history matches', () => {
        const preset = createBuiltinPreset();
        preset.prompts = [
            ...preset.prompts,
            {
                identifier: 'rain_topic',
                name: '▸ 雨天话题',
                role: 'system',
                content: '\n\n### 雨天设定\n下雨天她会想起故乡。',
                tags: [],
                enabled: true,
                section: 'stable',
                order: 9998,
                injectionPosition: 0,
                injectionMode: 'keyword',
                keywords: ['下雨', '雨天'],
                keywordScanDepth: 4,
            },
        ];
        const char = makeChar();
        const user = makeUser();
        // 历史命中「下雨」→ 注入
        const hit = buildStableFromPreset(char, user, preset, {
            history: [{ role: 'user', content: '外面下雨了' }],
        });
        expect(hit).toContain('雨天设定');
        // 历史未命中 → 跳过
        const miss = buildStableFromPreset(char, user, preset, {
            history: [{ role: 'user', content: '今天天气不错' }],
        });
        expect(miss).not.toContain('雨天设定');
        // 无历史 → 跳过（keyword 模式不常驻）
        const empty = buildStableFromPreset(char, user, preset);
        expect(empty).not.toContain('雨天设定');
    });

    it('always-mode entry stays resident regardless of history', () => {
        const preset = getBuiltinPreset();
        const char = makeChar();
        const user = makeUser();
        const out = buildStableFromPreset(char, user, preset, {
            history: [{ role: 'user', content: '无关内容' }],
        });
        expect(out).toContain('表达底线'); // always 常驻
    });
});

// ── 组装器：三段式与开关 ─────────────────────────────────
describe('promptAssembler sections & toggles', () => {
    const preset = getBuiltinPreset();

    it('routes volatile markers to the volatile section', () => {
        const char = makeChar();
        const result = assembleSystemPrompt({ char, user: makeUser(), preset });
        expect(result.volatile).toContain('当前时间');
        expect(result.volatile).toContain('情绪底色');
        expect(result.stable).not.toContain('当前时间 (Now)');
    });

    it('disabled entries are skipped', () => {
        const char = makeChar();
        const user = makeUser();
        const withDisable = createBuiltinPreset();
        // 关掉「互动对象」
        withDisable.prompts = withDisable.prompts.map(p =>
            p.identifier === 'userProfile' ? { ...p, enabled: false } : p,
        );
        const stable = buildStableFromPreset(char, user, withDisable);
        expect(stable).not.toContain('互动对象');
    });

    it('recency section carries the steel seal (editable via preset)', () => {
        const result = assembleSystemPrompt({ char: makeChar(), user: makeUser(), preset });
        expect(result.recency).toContain('回到你自己');
    });

    it('skipUserProfile removes the user block and impression', () => {
        const char = makeChar();
        const user = makeUser();
        const stable = buildStableFromPreset(char, user, preset, { skipUserProfile: true });
        expect(stable).not.toContain('互动对象');
        expect(stable).not.toContain('私密档案');
    });
});

// ── 用户全局注入：表达偏好 + 反预设（2026-11-08）────────────
describe('user global injection (style prefs + no persona assumption)', () => {
    const preset = getBuiltinPreset();

    it('injects enabled style prefs in the finalized sentence format, at the front of stable', () => {
        const user = makeUser({
            stylePreferences: [
                { id: 'sp1', avoid: '别告诉我……', prefer: '直接温和的询问', createdAt: 1000, enabled: true },
                { id: 'sp2', avoid: '你怎么又……', prefer: '先问清楚再下结论', createdAt: 2000, enabled: true },
                { id: 'sp3', avoid: '已停用的条目', prefer: '不应出现', createdAt: 3000, enabled: false },
            ],
        });
        const result = assembleSystemPrompt({ char: makeChar(), user, preset });
        // 前置：块排在 stable 最前（order -100）
        expect(result.stable.startsWith('### 小雨的表达偏好')).toBe(true);
        // 定稿句式：比起「xxx」，我会更喜欢yyy这样的做法/表达
        expect(result.stable).toContain('比起「别告诉我……」，我会更喜欢直接温和的询问这样的做法/表达');
        expect(result.stable).toContain('比起「你怎么又……」，我会更喜欢先问清楚再下结论这样的做法/表达');
        // 引导语必须是「风格方向非台词模板」——防 char 逐字照抄偏好句（如每句都蹦"我直接告诉你"）
        expect(result.stable).toContain('不是让你照着念的台词模板');
        expect(result.stable).toContain('严禁逐字复述偏好里的词句');
        // 停用条目不注入
        expect(result.stable).not.toContain('已停用的条目');
    });

    it('injects anti-assumption rules by default and honors the opt-out flag', () => {
        const def = assembleSystemPrompt({ char: makeChar(), user: makeUser(), preset });
        expect(def.stable).toContain('禁止预设小雨');
        expect(def.stable).toContain('不得替小雨说话、行动、做决定');
        // 基于真实记忆的推断放行
        expect(def.stable).toContain('那是了解，不是预设');

        const off = assembleSystemPrompt({ char: makeChar(), user: makeUser({ noPersonaAssumption: false }), preset });
        expect(off.stable).not.toContain('禁止预设小雨');
    });

    it('injects nothing when user has no prefs and flag is off', () => {
        const result = assembleSystemPrompt({
            char: makeChar(),
            user: makeUser({ noPersonaAssumption: false }),
            preset,
        });
        expect(result.stable).not.toContain('user_global_rules 的内容不会出现');
        expect(result.stable.startsWith('### 小雨的表达偏好')).toBe(false);
    });
});

// ── 精炼旬记忆：已精炼的旬不再重复注入单日原文（2026-12-12 修复回归）──
describe('refined periods suppress detailed daily logs', () => {
    const refinedChar = () => makeChar({
        // P1（1~10 日）已精炼成旬总结；P2（11~20 日）尚未精炼。
        refinedPeriods: { '2026-08-P1': '上旬和小雨关系突飞猛进。' },
        memories: [
            { id: 'd1', date: '2026-08-01', mood: 'happy', summary: '【已精炼·单日原文不该进】一起看了海。' },
            { id: 'd2', date: '2026-08-09', mood: 'calm', summary: '【已精炼·单日原文不该进】散步到很晚。' },
            { id: 'd3', date: '2026-08-15', mood: 'sad', summary: '【未精炼·单日原文应进】小雨没回消息。' },
        ],
    });

    it('skips refined-period daily logs and keeps the 旬 summary + unrefined logs', () => {
        const stable = buildStableFromPreset(refinedChar(), makeUser(), corePresetForParity());
        expect(stable).toContain('上旬和小雨关系突飞猛进。'); // 旬总结进
        expect(stable).toContain('（以下日期段已精简为旬总结）');
        expect(stable).toContain('【未精炼·单日原文应进】小雨没回消息。'); // 未精炼进
        expect(stable).not.toContain('【已精炼·单日原文不该进】一起看了海。'); // 已精炼单日不进
        expect(stable).not.toContain('【已精炼·单日原文不该进】散步到很晚。');
    });

    it('assembler stays byte-for-byte aligned with ContextBuilder when periods are refined', () => {
        // 防再犯：主聊路径与 buildCoreContext 的 MEMORY_BANK 口径必须逐字一致。
        const char = refinedChar();
        const user = makeUser({ noPersonaAssumption: false });
        const old = ContextBuilder.buildCoreContext(char, user, true, undefined, undefined, undefined, { deferVolatile: true });
        const stable = buildStableFromPreset(char, user, corePresetForParity());
        expect(stable).toBe(old);
    });
});
