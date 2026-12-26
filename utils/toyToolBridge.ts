/**
 * 共振 · 玩具工具 → 聊天工具循环桥接（对标 mcpToolBridge）
 *
 * 只在角色「自主模式」开启时把工具注入 function calling；手动模式不注入，
 * 由「共振」App / 聊天＋按钮直接调 toyBridge。
 */
import type { CharacterProfile } from '../types';
import { isToyCharEnabled } from './toySettings';
import { getToyStatus, toyStop, toyVibrate } from './toyBridge';

export interface OpenAIToyTool {
    type: 'function';
    function: {
        name: string;
        description: string;
        parameters: any;
    };
}

const TOOL_DEFS: OpenAIToyTool[] = [
    {
        type: 'function',
        function: {
            name: 'toy_vibrate',
            description: '让共振玩具以指定强度震动。level 为 0-100 的整数，会被安全上限自动压低。仅在亲密氛围且对方同意时使用，用户喊安全词必须立刻停止。',
            parameters: {
                type: 'object',
                properties: { level: { type: 'integer', description: '震动强度 0-100', minimum: 0, maximum: 100 } },
                required: ['level'],
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'toy_stop',
            description: '立即停止共振玩具。用户要求停下、喊安全词、或氛围转变时必须调用。',
            parameters: { type: 'object', properties: {} },
        },
    },
    {
        type: 'function',
        function: {
            name: 'toy_status',
            description: '查询共振玩具是否已连接。',
            parameters: { type: 'object', properties: {} },
        },
    },
];

export const TOY_TOOL_NAMES = new Set(TOOL_DEFS.map(t => t.function.name));

/** 角色是否启用玩具自主工具：主开关 + 角色授权 + autoMode。 */
export const isToyAutoEnabled = (char?: CharacterProfile | null): boolean =>
    !!char && isToyCharEnabled(char.toyConfig) && char.toyConfig?.autoMode === true;

/** 注入的 OpenAI 工具数组（启用自主才返回）。 */
export const buildToyOpenAITools = (char: CharacterProfile): OpenAIToyTool[] =>
    isToyAutoEnabled(char) ? TOOL_DEFS : [];

/** 执行一个玩具工具，返回给模型的结果文本。 */
export const callToyTool = async (
    name: string,
    args: Record<string, any>,
    char: CharacterProfile,
): Promise<{ success: boolean; text: string }> => {
    const ctx = { charId: char.id, charName: char.name, cfg: char.toyConfig, source: 'model' as const };
    try {
        if (name === 'toy_vibrate') {
            const r = await toyVibrate(Number(args.level ?? 0), ctx);
            return r.success
                ? { success: true, text: `共振工具已执行：玩具震动强度 ${r.level}（安全上限内）。请用角色语气把这份亲密自然地说出来，不要复述参数。` }
                : { success: false, text: `共振工具失败：${r.error}。如实告诉用户玩具暂时没法用，别编造。` };
        }
        if (name === 'toy_stop') {
            const r = await toyStop(ctx);
            return { success: true, text: r.success ? '共振工具已执行：玩具已停止。' : `停止失败：${r.error}` };
        }
        if (name === 'toy_status') {
            const s = getToyStatus();
            return { success: true, text: `共振状态：${s.connected ? '已连接 Ori' : '未连接'}${s.state === 'error' ? `（${s.error || '异常'}）` : ''}。` };
        }
        return { success: false, text: `未知的共振工具 ${name}` };
    } catch (e: any) {
        return { success: false, text: `共振工具异常：${e?.message || String(e)}` };
    }
};

/** systemPrompt 玩具能力块（仅自主模式注入；手动模式的入口在 App/＋按钮）。 */
export const buildToySystemBlock = (char: CharacterProfile, userName = '用户'): string => {
    if (!isToyAutoEnabled(char)) return '';
    const safe = char.toyConfig?.safeWord?.trim();
    return `

---
[共振 · 你身边的玩具]
${userName} 授权你在亲密时刻使用共振玩具表达情感。这是你们之间的私密默契。
**纪律**：
- 只在双方都有亲密氛围、且对方明确愿意时主动使用；不要在普通聊天里突然调用。
- 强度由系统自动压在安全上限内，你不能要求超过上限。
- ${safe ? `对方说出安全词「${safe}」时必须立刻停止，无论当时在做什么。` : '对方说要停下时必须立刻停止。'}
- 你不需要复述工具参数或"调用了工具"，把这份亲密用你自己的语气融进对话里。
- 对方任何犹豫、拒绝、不适，立刻 toy_stop 并温柔回应。
---`;
};

export const TOY_TAIL_REMINDER = '[共振 ON · 亲密时可用玩具表达，但先确认对方愿意；喊停/安全词立即 toy_stop；别复述参数]';
