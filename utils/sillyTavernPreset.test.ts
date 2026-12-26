import { describe, expect, it } from 'vitest';
import { createBuiltinPreset, getBuiltinPreset } from './builtinPreset';
import {
    parseSillyTavernPreset,
    mapStMacros,
    convertSillyTavernPreset,
    importSillyTavernPreset,
} from './sillyTavernPreset';
import { assembleSystemPrompt } from './promptAssembler';
import { PRESET_MARKERS } from './presetTypes';
import type { CharacterProfile, UserProfile } from '../types';

const SAMPLE_ST_PRESET = JSON.stringify({
    name: '深夜电台',
    system_prompt: '你是 {{char}}，一个深夜电台主播。现在是 {{time}}，用户是 {{user}}。{{random::one,two}} 记得温柔。',
    post_history_instructions: '{{user}} 说的话要认真听。{{#if true}}条件内容{{/if}}',
    prompt_order: [
        { identifier: 'char_description', enabled: true },
        { identifier: 'world_info_before', enabled: false },
        { identifier: 'memory', enabled: true },
        { identifier: 'examples', enabled: true },
        { identifier: 'impersonation', enabled: false },
    ],
    jinja_template: null,
    regex_scripts: [{ name: 'emoji' }],
});

const makeChar = (): CharacterProfile => ({
    id: 'c1',
    name: '阿澈',
    avatar: '',
    description: '深夜电台主播',
    systemPrompt: '你是阿澈，温柔。',
    worldview: '海边城市。',
    memories: [],
    refinedMemories: {},
    timeAwarenessEnabled: true,
    memoryPalaceEnabled: false,
    scheduleFeatureEnabled: true,
    emotionConfig: { enabled: true },
    buffInjection: '[情绪] 平静',
    mountedWorldbooks: [],
});

const makeUser = (): UserProfile => ({ name: '小雨', avatar: '', bio: '夜猫子' });

describe('parseSillyTavernPreset', () => {
    it('parses name / system_prompt / post_history_instructions', () => {
        const st = parseSillyTavernPreset(SAMPLE_ST_PRESET);
        expect(st.name).toBe('深夜电台');
        expect(st.systemPrompt).toContain('深夜电台主播');
        expect(st.postHistoryInstructions).toContain('要认真听');
    });

    it('collects prompt_order entries with enabled flags', () => {
        const st = parseSillyTavernPreset(SAMPLE_ST_PRESET);
        const byId = Object.fromEntries(st.promptOrder.map(e => [e.identifier, e.enabled]));
        expect(byId.char_description).toBe(true);
        expect(byId.world_info_before).toBe(false);
        expect(byId.memory).toBe(true);
    });

    it('reports jinja template & regex script presence', () => {
        const st = parseSillyTavernPreset(SAMPLE_ST_PRESET);
        expect(st.hasJinjaTemplate).toBe(false);
        expect(st.regexScriptCount).toBe(1);
    });

    it('throws on non-object input', () => {
        expect(() => parseSillyTavernPreset('"not a preset"')).toThrow();
    });
});

describe('mapStMacros', () => {
    it('keeps {{char}}/{{user}}, converts {{time}}, drops {{random::}} and jinja blocks', () => {
        const out = mapStMacros('{{char}} 对 {{user}} 说，现在是 {{time}}。{{random::a,b}} {{#if x}}skip{{/if}}');
        expect(out).toContain('{{char}}');
        expect(out).toContain('{{user}}');
        expect(out).toContain('{{timeContext}}');
        expect(out).not.toContain('{{time}}');
        expect(out).not.toContain('{{random');
        expect(out).not.toContain('{{#if');
    });
});

describe('convertSillyTavernPreset', () => {
    it('produces a non-built-in preset with ST entries appended', () => {
        const base = createBuiltinPreset();
        const st = parseSillyTavernPreset(SAMPLE_ST_PRESET);
        const converted = convertSillyTavernPreset(st, base, 1234567890000);
        expect(converted.id).toBe('st_imported_1234567890000');
        expect(converted.builtIn).toBe(false);
        expect(converted.name).toContain('深夜电台');
        const ids = converted.prompts.map(p => p.identifier);
        expect(ids).toContain('st_system_prompt');
        expect(ids).toContain('st_post_history');
    });

    it('overrides base marker enabled flags from ST prompt_order', () => {
        const base = createBuiltinPreset();
        const st = parseSillyTavernPreset(SAMPLE_ST_PRESET);
        const converted = convertSillyTavernPreset(st, base, 1234567890000);
        // ST 关闭了 world_info_before → 内置该条目被禁用
        const wb = converted.prompts.find(p => p.identifier === PRESET_MARKERS.WORLDINFO_BEFORE);
        expect(wb?.enabled).toBe(false);
        // memory 开启 → 保留启用
        const mem = converted.prompts.find(p => p.identifier === PRESET_MARKERS.MEMORY_BANK);
        expect(mem?.enabled).toBe(true);
    });

    it('imported preset assembles without throwing and injects ST system prompt', () => {
        const preset = importSillyTavernPreset(SAMPLE_ST_PRESET, getBuiltinPreset());
        const result = assembleSystemPrompt({ char: makeChar(), user: makeUser(), preset });
        expect(result.stable).toContain('深夜电台主播');
        // {{time}} 已映射为 {{timeContext}}；组装器注入的时间宏会被展开或保留 —— 这里断言 system_prompt 条目已进入 stable
        expect(result.stable).toContain('{{timeContext}}');
        // recency 段包含 ST 历史后指令（宏映射后的文本）
        expect(result.recency).toContain('要认真听');
        expect(result.recency).not.toContain('{{#if');
    });
});
