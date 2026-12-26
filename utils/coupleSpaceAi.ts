/**
 * 情侣空间 AI 提炼：
 *  - proposeCountdowns：让 TA 从「你们俩的事实」里提议值得倒数的日子。
 *  - extractPrefs：让 TA 整理双方偏好档案。
 *
 * ⚠️ 素材源纪律（2026-11-06 修）：
 *  旧版取 getTodayInjectables().materialSummary，而它拼的是
 *  「我身边的人（都是我的熟人）」= 同事 / NPC / 关系网，和「我最近在忙」= TA 自己的事，
 *  完全没有「我们俩」的对话事实；prompt 还写了「按常识提议即可」当兜底，
 *  于是模型拿 NPC 的生日、别人的故事凑纪念日。
 *  现在只喂：最近私聊（纯聊天文本）+ 用户资料 + 空间里已收录的条目。
 *  并且：无日期/偏好线索直接返回空、每条必须带 evidence、结果层二次过滤第三方词。
 *
 * 都是**提案**性质：结果须经用户逐条收录，不直接写进空间。
 */

import type { APIConfig, CharacterProfile } from '../types';
import { DB } from './db';
import { getCoupleSpace } from './coupleSpace';
import { safeFetchJson } from './safeApi';
import { getLocalDateKey } from './localDate';

/** 素材里必须出现这类线索，才值得调一次 LLM；否则直接空提案，杜绝凭空编。 */
const DATE_CLUE_RE = /(\d{4}[-/.年]\d{1,2})|(\d{1,2}\s*月\s*\d{1,2}\s*[日号])|(生日|纪念日|周年|第一次|在一起|交往|领证|订婚|相遇|认识的那天)/;
const PREF_CLUE_RE = /(喜欢|不喜欢|讨厌|爱吃|不爱吃|忌口|过敏|怕辣|口味|习惯|雷点|偏好|不吃|最爱)/;
/** 指向第三方的词：出现在提案标题/理由里一律丢弃（evidence 是原话，不参与此判定）。 */
const THIRD_PARTY_RE = /(同事|朋友|同学|家人|爸爸妈妈|妈妈|爸爸|NPC|npc|剧情|设定|其他人|别人|第三人)/;

function extractJson(text: string): string | null {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
    const raw = fenced ? fenced[1] : text;
    const start = raw.search(/[[{]/);
    if (start < 0) return null;
    const open = raw[start];
    const close = open === '[' ? ']' : '}';
    const end = raw.lastIndexOf(close);
    return end > start ? raw.slice(start, end + 1) : null;
}

async function callAi(api: APIConfig, prompt: string, charName: string, purpose: string): Promise<string> {
    if (!api?.apiKey || !api?.baseUrl) throw new Error('未配置 API');
    const data = await safeFetchJson(
        `${api.baseUrl.replace(/\/+$/, '')}/chat/completions`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
            body: JSON.stringify({
                model: api.model,
                messages: [{ role: 'user', content: prompt }],
                temperature: 0.2,
                max_tokens: 800,
                stream: false,
            }),
        },
        0, 120_000,
        { appName: '情侣空间', charName, purpose },
    );
    return (data?.choices?.[0]?.message?.content || '').trim();
}

/**
 * 只取「我们俩」的事实：最近私聊纯文本 + 用户资料 + 空间已收录条目。
 * 明确不读关系网 / 生活支线 / 今日状态块 —— 那些全是 NPC 和 TA 自己的事。
 */
async function buildCoupleFacts(char: CharacterProfile, charId: string, userName: string): Promise<string> {
    const parts: string[] = [];

    try {
        const profile = await DB.getUserProfile();
        if (profile?.name || profile?.bio?.trim()) {
            const bits = [
                profile.name ? `名字：${profile.name}` : '',
                profile.bio?.trim() ? `自述：${profile.bio.trim().slice(0, 200)}` : '',
            ].filter(Boolean);
            parts.push(`【${userName} 的资料】${bits.join('；')}`);
        }
    } catch { /* 无资料合法 */ }

    try {
        const space = await getCoupleSpace(charId);
        if (space.countdowns.length) {
            parts.push(`【空间里已经记下的日子】${space.countdowns.map((c) => `${c.title}（${c.targetDate}）`).join('、')}`);
        }
        if (space.prefs.char.length || space.prefs.user.length) {
            parts.push(`【空间里已经记下的偏好】TA 栏：${space.prefs.char.join('、') || '空'}；我栏：${space.prefs.user.join('、') || '空'}`);
        }
        if (space.whispers.length) {
            parts.push(`【悄悄话墙（最近 5 张）】${space.whispers.slice(-5).map((w) => w.text.slice(0, 60)).join(' / ')}`);
        }
    } catch { /* 空间读不到合法 */ }

    try {
        const msgs = await DB.getMessagesByCharId(charId, true);
        const lines = msgs
            .filter((m) => !m.groupId && (m.type === 'text' || m.type === 'couple_whisper'))
            .filter((m) => typeof m.content === 'string')
            .map((m) => ({ role: m.role, text: (m.content as string).trim() }))
            .filter(({ text }) => {
                if (text.length < 2) return false;
                if (text.startsWith('[系统') || text.startsWith('[[记录:') || text.startsWith('[[ACTION:')) return false;
                if (text.startsWith('data:') || text.startsWith('http')) return false;
                return true;
            })
            .slice(-40)
            .map(({ role, text }) => {
                const clean = text.replace(/\[\[[^\]]*\]\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
                return `${role === 'user' ? userName : 'TA'}：${clean}`;
            });
        if (lines.length) parts.push(`【你们最近的对话（只摘纯聊天）】\n${lines.join('\n')}`);
    } catch { /* 读不到历史合法 */ }

    // ── 相处记忆（2026-11-08 补）：之前只喂最近 40 条私聊，半年前的事完全翻不到，
    // 倒计时/偏好提案自然「总结不出任何有效信息」。这里把 TA 自己攒的关系记忆接进来：
    // refinedMemories 月度精炼（最近 4 个月）+ memories 片段均匀采样（≤24 条）。
    // 这些记忆本来就是 TA 视角里「我们俩」的事，不违反「只喂我们俩」素材纪律。
    try {
        const memLines: string[] = [];
        if (char.refinedMemories) {
            const monthKeys = Object.keys(char.refinedMemories)
                .filter((k) => /^\d{4}-\d{2}/.test(k))
                .sort()
                .slice(-4);
            for (const k of monthKeys) {
                const text = (char.refinedMemories[k] || '').replace(/\s+/g, ' ').trim().slice(0, 240);
                if (text) memLines.push(`- [${k}] ${text}`);
            }
        }
        const frags = (char.memories || [])
            .slice()
            .sort((a, b) => (a.date < b.date ? -1 : 1));
        if (frags.length > 0) {
            // 均匀采样：再老的月份也能摊到名额，避免全被最近几周占满
            const step = Math.max(1, Math.ceil(frags.length / 24));
            for (let i = 0; i < frags.length && memLines.length < 28; i += step) {
                const f = frags[i];
                const s = (f.summary || '').replace(/\s+/g, ' ').trim().slice(0, 60);
                if (s) memLines.push(`- [${f.date}] ${s}`);
            }
        }
        if (memLines.length) parts.push(`【你们相处以来 TA 记得的事（含很久以前的）】\n${memLines.join('\n')}`);
    } catch { /* 记忆读不到合法 */ }

    return parts.join('\n\n');
}

export interface CplCountdownProposal {
    title: string;
    date: string; // YYYY-MM-DD（下一次到来的日期）
    reason?: string;
    /** 素材里支持这条的原话 / 条目；没有依据的提案会被丢掉。 */
    evidence?: string;
    recurring: 'annual' | 'once';
}

/** 让 TA 提议倒计时。素材不足或无日期线索时返回空数组，绝不硬凑。 */
export async function proposeCountdowns(
    char: CharacterProfile, api: APIConfig, userName: string,
): Promise<CplCountdownProposal[]> {
    const today = getLocalDateKey(new Date());
    const facts = await buildCoupleFacts(char, char.id, userName);
    if (!facts.trim() || !DATE_CLUE_RE.test(facts)) return [];

    const prompt = `你在帮 ${char.name} 为「你（${char.name}）和 ${userName} 两个人」的情侣空间提议值得倒数的日子。
今天是 ${today}。

下面这些是**唯一允许使用的素材**——只有你们俩的对话、${userName} 的资料、空间里已收录的条目。
素材之外的人、事、设定都不存在。

${facts}

### 硬性规则
1. 只能写你们两个人之间的日子：一起经历过、约定过、或对话里明确提过日期的事。
2. **禁止任何第三方**：同事、朋友、家人、NPC、角色设定里的其他人、故事里的人物，一律不算；他们的生日和纪念日全部作废。
3. **禁止编造**：素材里没写清楚的日期或事件就不要写。不要用「按常识」「一般情侣都会」补，也不要把今天的日期硬套成纪念日。
4. 每条必须给 "evidence"：素材里支持它的原话或条目（≤30 字）。写不出依据的条目直接删掉。
5. 凑不出 3 条就少给，宁可只给 1 条，甚至返回空数组 []，也不要凑数。
6. 不要重复【空间里已经记下的日子】里已有的条目。

### 输出
只输出 JSON 数组（不要解释、不要 markdown）：
[{"title":"一句话名字","date":"YYYY-MM-DD","reason":"为什么值得记（可省）","evidence":"素材里的依据原话","recurring":"annual"}]`;

    const text = await callAi(api, prompt, char.name, '倒计时提议');
    const json = extractJson(text);
    if (!json) return [];
    let arr: CplCountdownProposal[];
    try { arr = JSON.parse(json) as CplCountdownProposal[]; } catch { return []; }
    if (!Array.isArray(arr)) return [];

    const seen = new Set<string>();
    return arr
        .filter((p) => p?.title && /^\d{4}-\d{2}-\d{2}$/.test(p.date || ''))
        .filter((p) => typeof p.evidence === 'string' && p.evidence.trim().length >= 4)
        .filter((p) => !THIRD_PARTY_RE.test(`${p.title} ${p.reason || ''}`))
        .filter((p) => {
            const key = `${p.title}|${p.date}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        })
        .slice(0, 4)
        .map((p) => ({
            ...p,
            title: p.title.trim().slice(0, 24),
            evidence: (p.evidence || '').trim().slice(0, 40),
            reason: (p.reason || '').trim().slice(0, 40) || undefined,
            recurring: p.recurring === 'once' ? 'once' : 'annual',
        }));
}

/** 让 TA 整理双方偏好。素材不足或无偏好线索时返回空，绝不硬凑。 */
export async function extractPrefs(
    char: CharacterProfile, api: APIConfig, userName: string,
): Promise<{ char: string[]; user: string[] }> {
    const facts = await buildCoupleFacts(char, char.id, userName);
    if (!facts.trim() || !PREF_CLUE_RE.test(facts)) return { char: [], user: [] };

    const prompt = `你在帮 ${char.name} 整理「情侣空间」的偏好档案——饮食的喜好和厌恶、口味、生活习惯、小雷点。

下面这些是**唯一允许使用的素材**——只有你们俩的对话、${userName} 的资料、空间里已收录的条目。

${facts}

### 硬性规则
1. "char" 只能是 ${char.name} 自己在对话里表现/说过的偏好；"user" 只能是 ${userName} 的偏好。
2. **禁止把第三方的偏好算进来**：同事、朋友、家人、NPC、设定里其他人，素材里出现了也不算。
3. **禁止编造**：素材里没有明说的不要写，不要用「按常识」补。
4. 每条 ≤12 字；凑不出就少给，宁可返回空数组，也不要凑数。
5. 不要重复【空间里已经记下的偏好】里已有的短语。

### 输出
只输出 JSON（不要解释、不要 markdown）：
{"char":["不吃香菜","爱吃辣"],"user":["怕辣","喜欢甜品"]}`;

    const text = await callAi(api, prompt, char.name, '偏好档案整理');
    const json = extractJson(text);
    if (!json) return { char: [], user: [] };
    let obj: { char?: string[]; user?: string[] };
    try { obj = JSON.parse(json) as { char?: string[]; user?: string[] }; } catch { return { char: [], user: [] }; }

    const clean = (a?: string[]) => (Array.isArray(a)
        ? a.filter((s) => typeof s === 'string' && s.trim())
            .map((s) => s.trim().slice(0, 20))
            .filter((s) => !THIRD_PARTY_RE.test(s))
        : []);
    return { char: clean(obj.char).slice(0, 8), user: clean(obj.user).slice(0, 8) };
}
