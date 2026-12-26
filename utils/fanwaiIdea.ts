/**
 * char 主动番外灵感（P0，2026-11-15）。
 *
 * 流程：聊天中 char 输出 [[FANWAI_IDEA:type|独白]] → chatParser 剥标签、落一张
 * fanwai_idea 灵感卡（等用户表态）→ 用户点「让 TA 写」→ 选题小请求（AI 自己定
 * 标题/大纲/文风/字数/视角/世界设定）→ 复用 generateFanwai 生成正文 → char 以
 * fanwai_card 交付进聊天，用户点开预览、收藏进拾光。
 *
 * 双轨灵感（避免 char 只会复述共同记忆）：
 *  - take    取材型：选题从共同记忆里长出来（接 buildMemoryContext 取材），
 *            写「我们的故事」的番外；
 *  - fantasy 脑洞型：char 凭空想出来的架空世界/平行时空/if 线/类型小说设定，
 *            完全脱离你们的故事，只借 TA 的性格与口吻来写。
 *
 * 设计对齐：
 *  - 标签语法与 [[WRITE_LETTER: ...]] 同族（双写竖线分段，worker 不需要认识它，
 *    本地 fetch 与 push 路径都会走 chatParser.parseAndExecuteActions 消费）；
 *  - 卡片交互与 style_obs 反馈卡同族（metadata.status: pending/generating/
 *    delivered/declined/failed，MessageItem 按 status 渲染按钮）。
 */

import type { CharacterProfile, UserProfile } from '../types';
import { callFanwaiLLMDetailed, type FanwaiApiConfig } from './fanwaiGenerator';

/** 灵感类型：take = 取材型（从共同记忆取材）；fantasy = 脑洞型（架空世界自由虚构）。 */
export type FanwaiIdeaType = 'take' | 'fantasy';

/** 灵感卡 metadata.fanwaiIdea 的形状。 */
export interface FanwaiIdeaMeta {
    type: FanwaiIdeaType;
    /** char 的灵感独白（为什么想写这个） */
    monologue: string;
    /** pending 等表态 / generating 正在写 / delivered 已交付卡片 / declined 用户婉拒 / failed 生成失败 */
    status: 'pending' | 'generating' | 'delivered' | 'declined' | 'failed';
}

/**
 * 宽容解析 [[FANWAI_IDEA:type|独白]]。
 * 模型常见偏差都兜住：type 缺省（[[FANWAI_IDEA|独白]]）、type 写成中文（取材/脑洞）、
 * 冒号写成全角（[[FANWAI_IDEA：take|独白]]）。找不到标签返回 null。
 */
export function parseFanwaiIdeaTag(content: string): { type: FanwaiIdeaType; monologue: string; cleaned: string } | null {
    if (!content || !content.includes('FANWAI_IDEA')) return null;
    const re = /\[\[\s*FANWAI_IDEA\s*[:：]?\s*([^\]|]*)\|([\s\S]*?)\]\]/g;
    let matched: RegExpExecArray | null = null;
    for (const m of content.matchAll(re)) { matched = m; }
    if (!matched) return null;
    const rawType = (matched[1] || '').trim().toLowerCase();
    const type: FanwaiIdeaType = ['fantasy', '脑洞', '脑洞型', 'fantasy_idea'].includes(rawType) ? 'fantasy' : 'take';
    const monologue = (matched[2] || '').trim();
    const cleaned = content.replace(re, '').replace(/\n{3,}/g, '\n\n').trim();
    if (!monologue) return null;
    return { type, monologue, cleaned };
}

/** 选题小请求的产物（驱动 generateFanwai 的全部参数）。 */
export interface FanwaiIdeaSelection {
    title: string;
    outline: string;
    styleId: string;
    wordCount: number;
    pov: 'first' | 'second' | 'third';
    worldSetting: string;
    /** 一句话摘要，fanwai_card 卡片展示用 */
    summary: string;
}

/**
 * 组装选题小请求的 prompt：让 char 自己决定怎么写这篇番外。
 * 取材型喂记忆上下文（从「我们的过去」里长出选题）；脑洞型明确要求架空、
 * 鼓励天马行空。要求严格 JSON 输出便于解析。
 */
export function buildIdeaSelectionPrompt(
    char: CharacterProfile,
    user: UserProfile,
    idea: { type: FanwaiIdeaType; monologue: string },
    memoryContext?: string,
): string {
    const userName = user?.name || 'TA';
    const typeBlock = idea.type === 'fantasy'
        ? `### 灵感类型：脑洞型
这次的灵感是你**凭空想出来的**——一个完全架空的设定（平行时空 / if 线 / 某种职业或身份的幻想 / 类型小说世界观：星际、武侠、怪谈、民国、赛博……都可以）。
- 不要把它绑死在你和 ${userName} 的现实故事上：世界观、时代、场景都可以完全架空。
- 只保留两样真实的东西：**你的性格与说话方式**（可以让一个"另一个世界的你"当主角），以及那份让你想写的悸动。
- 大胆、天马行空、有想象力，别写成日常流水账。`
        : `### 灵感类型：取材型
这次的灵感从你们的共同记忆里长出来。下面是你可以取材的记忆材料：

${memoryContext || '（暂无记忆材料——就基于你自己的性格与你们最近的关系状态来构思。）'}

- 选题要和这份材料里的具体人事有真实关联（可以是某段记忆的另一种讲法、某天的 if 线、某个没说出口的时刻）。
- 不要复述记忆本身：记忆是种子，番外是长出来的新故事。`;

    return `你是在跟 ${userName} 聊天时忽然有了写作冲动的「${char.name}」。你刚刚吐露了这个念头：

「${idea.monologue}」

现在你要把这份冲动变成一篇真正动笔的番外。请先完成**选题与构思**，只输出一个 JSON 对象，不要输出任何其他文字：

${typeBlock}

### 你需要决定的事
- title：这篇番外的书名（短，不看书名号）
- outline：150 字以内的正文大纲（三幕或一段流的走向，具体、有画面）
- styleId：文风，从这些里选一个：healing（温柔治愈）| daily（日常甜宠）| ancient（古风）| suspense（悬疑）
- wordCount：字数档位，500 / 1000 / 2000 / 5000 里选一个（脑洞型想要铺开世界观可以选大一点）
- pov：叙事视角，first（第一人称·我）/ second（第二人称·你）/ third（第三人称·旁白）选一个
- worldSetting：一句话世界设定（脑洞型这里写你的架空世界观；取材型写故事发生的时间地点氛围）
- summary：一句话摘要（不超过 40 字， ${userName} 在卡片上看到的第一眼）

只输出 JSON，格式：
{"title":"...","outline":"...","styleId":"...","wordCount":1000,"pov":"third","worldSetting":"...","summary":"..."}`;
}

/** 从模型输出里抠 JSON（容忍 ```json 围栏 / 前后废话）。解析失败返回 null。 */
export function parseIdeaSelection(raw: string): FanwaiIdeaSelection | null {
    if (!raw) return null;
    let text = raw.trim();
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) text = fenced[1].trim();
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
        const obj = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
        const title = String(obj.title || '').trim();
        const outline = String(obj.outline || '').trim();
        if (!title || !outline) return null;
        const povRaw = String(obj.pov || '').toLowerCase();
        const pov: FanwaiIdeaSelection['pov'] = povRaw === 'first' ? 'first' : povRaw === 'second' ? 'second' : 'third';
        const wcNum = Number(obj.wordCount);
        const wordCount = [500, 1000, 2000, 5000].includes(wcNum) ? wcNum : 1000;
        const styleRaw = String(obj.styleId || '').toLowerCase();
        const styleId = ['healing', 'daily', 'ancient', 'suspense'].includes(styleRaw) ? styleRaw : 'healing';
        return {
            title: title.slice(0, 60),
            outline: outline.slice(0, 600),
            styleId,
            wordCount,
            pov,
            worldSetting: String(obj.worldSetting || '').trim().slice(0, 400),
            summary: String(obj.summary || '').trim().slice(0, 80),
        };
    } catch {
        return null;
    }
}

// ── 频率控制（P1-B）：per-char 冷却，防 AI 每三句话就冒一次灵感 ──
// prompt 里的「克制使用」是软约束，模型不一定听话；这里加硬闸：
// 冷却期内模型再输出 FANWAI_IDEA 标签时，chatParser 静默剥掉、不落灵感卡。
export const FANWAI_IDEA_COOLDOWN_MS = 3 * 60 * 60 * 1000; // 3 小时/角色
const FANWAI_IDEA_COOLDOWN_PREFIX = 'sullyos_fanwai_idea_last_';

function readCooldownTs(charId: string): number {
    try {
        return parseInt(localStorage.getItem(FANWAI_IDEA_COOLDOWN_PREFIX + charId) || '0', 10) || 0;
    } catch { return 0; }
}

function writeCooldownTs(charId: string, ts: number): void {
    try { localStorage.setItem(FANWAI_IDEA_COOLDOWN_PREFIX + charId, String(ts)); } catch { /* 隐私模式等静默忽略 */ }
}

/** 该角色是否处于灵感冷却期。 */
export function isFanwaiIdeaCoolingDown(charId: string, now: number = Date.now()): boolean {
    if (!charId) return false;
    const last = readCooldownTs(charId);
    return last > 0 && now - last < FANWAI_IDEA_COOLDOWN_MS;
}

/** 落一张灵感卡时记录冷却起点（落卡即冷却，而不是用户表态才开始）。 */
export function markFanwaiIdeaFired(charId: string, now: number = Date.now()): void {
    if (!charId) return;
    writeCooldownTs(charId, now);
}

/** 选题失败时的兜底：按灵感独白直接起一个最朴素的构思，保证链路不因选题步挂掉而中断。 */export function fallbackSelection(idea: { type: FanwaiIdeaType; monologue: string }): FanwaiIdeaSelection {
    return {
        title: idea.type === 'fantasy' ? '某个遥远世界的注脚' : '关于我们的一页',
        outline: idea.monologue.slice(0, 150),
        styleId: idea.type === 'fantasy' ? 'ancient' : 'healing',
        wordCount: 1000,
        pov: 'third',
        worldSetting: idea.type === 'fantasy' ? '架空世界，氛围与灵感独白一致' : '',
        summary: idea.monologue.slice(0, 40),
    };
}

/** 跑选题小请求。返回 null 表示 API 不可用/请求失败（调用方可用 fallbackSelection 兜底）。 */
export async function runIdeaSelection(
    char: CharacterProfile,
    user: UserProfile,
    idea: { type: FanwaiIdeaType; monologue: string },
    memoryContext: string | undefined,
    api: FanwaiApiConfig,
): Promise<FanwaiIdeaSelection | null> {
    const prompt = buildIdeaSelectionPrompt(char, user, idea, memoryContext);
    try {
        const res = await callFanwaiLLMDetailed(prompt, api, {
            temperature: 0.9,
            maxTokens: 1024,
            meta: { appName: '番外灵感', charId: char.id, charName: char.name, purpose: '番外选题构思' },
        });
        if (!res?.content) return null;
        return parseIdeaSelection(res.content);
    } catch (e) {
        console.error('[FanwaiIdea] 选题请求失败:', e);
        return null;
    }
}
