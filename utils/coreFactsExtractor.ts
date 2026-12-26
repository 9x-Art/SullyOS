import type { CharacterProfile, MountedWorldbook } from '../types';
import { safeFetchJson, extractContent, extractJson } from './safeApi';

/**
 * 角色常识（coreFacts）AI 抽取。
 *
 * 扫角色现有的 description / worldview / 挂载世界书，抽出稳定的自我事实五栏候选。
 * 只返回候选，不直接覆盖角色——调用方负责把候选填进编辑 UI 让用户确认修改。
 * 走主 API（与「人格重总结」等一次性分析同路，非每轮生成），失败降级返回 null，永不阻塞。
 */

export interface CoreFactsExtraction {
    schedule?: string;
    identity?: string;
    appearance?: string;
    preferences?: string;
    taboos?: string;
}

const FIELDS: Array<[keyof CoreFactsExtraction, string]> = [
    ['schedule', '时间作息：角色每天固定的作息规律（几点起、几点上班/下班、通勤、周末节奏）。只写稳定规律，不写「今天加班」这类临时状态。'],
    ['identity', '身份硬事实：年龄、生日、职业、居住城市等可核实的固定身份信息。'],
    ['appearance', '外貌特征：身高、发色、体型、常穿风格等。若角色是意识系（不虚构物理生活），此栏留空。'],
    ['preferences', '稳定偏好：爱吃的、讨厌的、长期习惯、口头禅等。'],
    ['taboos', '禁区雷区：角色不爱被问、被提起会回避或生气的话题。没有就留空，不要臆造。'],
];

/** 拼抽取 prompt（纯函数，便于测试与审阅）。 */
export const buildCoreFactsExtractionPrompt = (char: CharacterProfile): string => {
    const books: MountedWorldbook[] = char.mountedWorldbooks || [];
    const bookText = books
        .filter(b => !b.disable && (b.content || '').trim())
        .map(b => `【${b.title || '未命名条目'}】\n${b.content.trim()}`)
        .join('\n\n');
    const mindful = char.scheduleStyle === 'mindful';
    return `你是角色设定整理助手。请从下面这位角色的现有设定里，抽取 TA 关于自己的**稳定事实**，按五类输出 JSON。

要求：
- 只抽取原文明确写了的事实；原文没写的留空字符串，**严禁脑补编造**。
- 只写稳定不变的规律/身份/特征，不写临时状态、剧情事件、或「此刻正在做的事」。
- 每栏用自然语言写 1-3 句，保留原文的具体细节（具体时间、数字、城市名等），不要抽象概括。
${mindful ? '- 这位角色是「意识系」设定：不虚构物理外貌与生活细节。外貌栏请留空。\n' : ''}
角色名：${char.name || 'TA'}
【角色描述 / 备注】
${(char.description || '').trim() || '（无）'}
【核心指令 / 人设】
${(char.systemPrompt || '').trim() || '（无）'}
【世界观 / 设定补充】
${(char.worldview || '').trim() || '（无）'}
【挂载的世界书条目】
${bookText.trim() || '（无）'}

请严格输出如下 JSON（只输出 JSON，不要解释、不要 markdown 围栏）：
{
${FIELDS.map(([key, desc]) => `  "${key}": "${desc}"`).join(',\n')}
}`;
};

/** 把模型输出规整成五栏候选：只保留字符串、去首尾空白、过滤掉「无/无相关设定」等占位。 */
export const normalizeExtraction = (raw: any): CoreFactsExtraction => {
    const obj = raw && typeof raw === 'object' ? raw : {};
    const out: CoreFactsExtraction = {};
    for (const [key] of FIELDS) {
        const v = obj[key];
        if (typeof v !== 'string') continue;
        const t = v.trim();
        if (!t || /^(无|没有|无相关设定|未提及|none|n\/a)$/i.test(t)) continue;
        (out as any)[key] = t;
    }
    return out;
};

export interface ExtractCoreFactsInput {
    char: CharacterProfile;
    apiConfig: { baseUrl: string; apiKey: string; model: string };
}

/**
 * 调 API 抽候选。返回 null 表示失败或设定里没有可抽内容（调用方据此提示）。
 * 不抛错：所有异常都吞掉并返回 null，保持「辅助功能永不阻塞主链路」。
 */
export const extractCoreFacts = async ({ char, apiConfig }: ExtractCoreFactsInput): Promise<CoreFactsExtraction | null> => {
    if (!apiConfig?.apiKey || !apiConfig?.baseUrl) return null;
    const prompt = buildCoreFactsExtractionPrompt(char);
    try {
        const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
            body: JSON.stringify({
                model: apiConfig.model,
                messages: [{ role: 'user', content: prompt }],
                temperature: 0.3,
                max_tokens: 2000,
                stream: false,
            }),
        }, 0, 0, {
            appName: '角色常识抽取',
            charId: char.id,
            charName: char.name,
            purpose: '从现有设定抽取角色固定事实',
        });
        const content = extractContent(data);
        const parsed = extractJson(content);
        if (!parsed) return null;
        const facts = normalizeExtraction(parsed);
        return Object.keys(facts).length > 0 ? facts : null;
    } catch (e) {
        console.warn('[coreFacts] 抽取失败（非致命）:', e);
        return null;
    }
};
