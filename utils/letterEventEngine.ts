/**
 * 小信箱 · 日期事件写信引擎
 *
 * 目标（2026-11-04 用户需求）：生日 / 节日 / 纪念日 / 或者「他想写」/ 发生大事时，
 * 由 char 写一封信入库。**必须读取记忆**——信里要引用真实发生过的事，不能凭空编。
 *
 * 与既有两条写信链路的区别：
 *  - runHuishen：只拿用户刚写的一句原话，不读记忆。
 *  - [[WRITE_LETTER:]]：正文由主聊天 LLM 顺手生成，也不读记忆。
 *  - 本引擎：先读「记忆宫殿召回 + 门牌 + 今日状态块 + 关系网/生活支线/承诺素材」，
 *    再把素材作为**唯一事实来源**交给模型写信，并把引用到的素材记进 Letter.memorySources
 *    供追溯（呼应 sleepy 帷境「取材 ≠ 知情」的纪律：读了什么要留痕）。
 *
 * 三层纪律：
 *  1. 事件去重：同一 char + 同一 dedupeKey + 同一天只写一封（localStorage 幂等）。
 *  2. 事实纪律：prompt 明令「只能用下面素材里真实出现过的事，不得虚构共同经历」。
 *  3. 静默降级：任何一步失败都不阻塞，不重复付费重试。
 */
import { DB } from './db';
import { Anniversary, APIConfig, CharacterProfile, Message } from '../types';
import { getFestivalBadges } from './calendarFestivals';
import {
    getLetters, saveLetter, LetterEvent, LetterEventKind,
} from './letterbox';
import { getTodayInjectables, buildMaterialSummary } from './todayStateBlock';
import { getAccounts } from './relationshipAccounts';
import { getLifeThreads } from './lifeThreads';
import { getPromises } from './promiseEngine';
import { buildRoomPlatesInjection } from './memoryPalace/roomPlates';
import { buildMemoryContext } from './memoryPalace/buildMemoryContext';
import { safeFetchJson } from './safeApi';

const DEDUPE_PREFIX = 'letter_event_done_';

export interface LetterEventContext {
    char: CharacterProfile;
    event: LetterEvent;
    api: APIConfig;
    userName: string;
    embedding?: { baseUrl: string; apiKey: string; model?: string } | undefined;
}

/** 供「大事 / 他想写」手动构造事件的便捷工厂。 */
export function makeManualEvent(title: string, kind: LetterEventKind = 'big_event'): LetterEvent {
    const today = new Date().toISOString().slice(0, 10);
    return {
        kind,
        title,
        date: today,
        dedupeKey: `${kind}:${title}:${today}`,
    };
}

const mmdd = (date: string) => date.slice(5);
const todayStr = (now: Date) =>
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/**
 * 陪伴核心公历节日（MM-DD → 名称）。
 * 这些日子既非法定节假日也不在农历表里，getFestivalBadges 扫不到，
 * 但对角色与用户有意义（平安夜/圣诞/跨年夜/情人节/520），单独补上以触发来信。
 * 与 ShinQ-qs SPECIAL_DATES 的 tier==='core' 公历项对齐。
 */
const CORE_SOLAR_FESTIVALS: Record<string, string> = {
    '02-14': '情人节',
    '05-20': '520',
    '12-24': '平安夜',
    '12-25': '圣诞节',
    '12-31': '跨年夜',
};

/**
 * 扫描某角色今天有哪些该写信的事件（纯函数，不读库之外的东西）。
 * - 生日 / 纪念日：来自 Anniversary（用户手填，date=YYYY-MM-DD，按 MM-DD 年年匹配）。
 * - 节日：getFestivalBadges（法定 + 农历传统，已内置去重）+ CORE_SOLAR_FESTIVALS（核心公历节日）。
 * - 大事 / 主动想写：由调用方通过 makeManualEvent 传入，这里不扫描。
 */
export function collectTodayEvents(
    charId: string,
    anniversaries: Anniversary[],
    now: Date = new Date(),
): LetterEvent[] {
    const date = todayStr(now);
    const out: LetterEvent[] = [];
    const mine = anniversaries.filter(a => a.charId === charId || !a.charId);
    for (const a of mine) {
        if (mmdd(a.date) !== mmdd(date)) continue;
        const isBirthday = /生日|生辰|birthday/i.test(a.title);
        out.push({
            kind: isBirthday ? 'birthday' : 'anniversary',
            title: a.title,
            date,
            dedupeKey: `anniversary:${a.id}:${date}`,
        });
    }
    const seenFestivals = new Set<string>();
    for (const f of getFestivalBadges(date)) {
        // 补班日不是值得写信的日子
        if (f.kind === 'workday') continue;
        seenFestivals.add(f.name);
        out.push({
            kind: 'festival',
            title: f.shortName || f.name,
            date,
            dedupeKey: `festival:${f.name}:${date}`,
        });
    }
    const coreName = CORE_SOLAR_FESTIVALS[mmdd(date)];
    if (coreName && !seenFestivals.has(coreName)) {
        out.push({
            kind: 'festival',
            title: coreName,
            date,
            dedupeKey: `festival:${coreName}:${date}`,
        });
    }
    return out;
}

/** 幂等：同一 char + dedupeKey + 同一天只写一封。 */
export function hasWritten(charId: string, event: LetterEvent): boolean {
    try {
        const key = `${DEDUPE_PREFIX}${charId}_${event.dedupeKey}`;
        if (localStorage.getItem(key)) return true;
        // 双保险：库里已有同源事件信也不重复写
        return getLetters(charId).some(l => l.origin === 'event' && l.event?.dedupeKey === event.dedupeKey);
    } catch {
        return false;
    }
}

function markWritten(charId: string, event: LetterEvent): void {
    try {
        localStorage.setItem(`${DEDUPE_PREFIX}${charId}_${event.dedupeKey}`, String(Date.now()));
    } catch { /* 存储不可用时靠库内去重兜底 */ }
}

export interface MemoryBundle {
    /** 拼好的、可直接塞进 prompt 的素材正文 */
    text: string;
    /** 各类素材的非空标签，写进 Letter.memorySources 供追溯 */
    sources: string[];
}

/**
 * 读取该 char 的真实记忆，拼成写信素材。
 * 全部走现成入口，不新造检索：
 *  - 记忆宫殿向量召回 buildMemoryContext（统一 guard / 失败兜底 / 回执 / 6000 字上限；queryHint = 事件标题，让召回往这件事靠）
 *  - 常驻门牌 buildRoomPlatesInjection
 *  - 今日状态块 + 关系网/生活支线/承诺素材 getTodayInjectables / buildMaterialSummary
 */
export async function readLetterMemories(
    ctx: LetterEventContext,
    opts?: { skipVector?: boolean },
): Promise<MemoryBundle> {
    const { char, event, embedding, userName } = ctx;
    const parts: string[] = [];
    const sources: string[] = [];

    // 1) 记忆宫殿召回（统一走 buildMemoryContext：统一 guard / 失败兜底 / 回执 / 6000 字上限；
    //    缺失 embedding 或未开启时返回 skipped，静默跳过，其余素材照常；状态写入记忆状态灯）
    if (!opts?.skipVector) {
        try {
            const mem = await buildMemoryContext({
                charId: char.id,
                charName: char.name,
                enabled: char.memoryPalaceEnabled,
                charEmbeddingConfig: embedding as any,
                recentMessages: [] as Message[],
                queryHint: `${event.title} 相关的回忆`,
                userName,
                entryPoint: 'letter',
                includeRoomPlates: false,
                wrapHeader: false,
            });
            if (mem.context?.trim()) {
                parts.push(`【你们共同经历的往事】\n${mem.context.trim()}`);
                sources.push('记忆宫殿召回');
            }
        } catch { /* 召回失败不阻塞写信 */ }
    }

    // 2) 常驻门牌（他对自己的认知、对你的了解、雷区）
    try {
        const plates = await buildRoomPlatesInjection(char.id, userName);
        if (plates?.trim()) {
            parts.push(`【你一直记着的事】\n${plates.trim()}`);
            sources.push('常驻门牌');
        }
    } catch { /* noop */ }

    // 3) 今日状态 + 关系网/生活支线/承诺三合一素材
    try {
        const promises = await getPromises(char.id);
        const injectables = await getTodayInjectables(char, { promises: promises as any });
        if (injectables.todayStateText?.trim()) {
            parts.push(`【你今天的状态】\n${injectables.todayStateText.trim()}`);
            sources.push('今日状态块');
        }
        const accounts = await getAccounts(char.id);
        const threads = await getLifeThreads(char.id);
        const material = buildMaterialSummary(accounts, threads, promises as any);
        if (material?.trim()) {
            parts.push(`【你身边的人和事】\n${material.trim()}`);
            sources.push('关系网·生活支线·承诺');
        }
    } catch { /* noop */ }

    return { text: parts.join('\n\n'), sources };
}

/** 组装写信 prompt（纯函数，便于单测锁住事实纪律）。 */
export function buildLetterPrompt(
    ctx: LetterEventContext,
    memories: MemoryBundle,
): string {
    const { char, event, userName } = ctx;
    const persona = [char.description, char.systemPrompt].filter(Boolean).join('\n').slice(0, 900);
    const opening = `今天是 ${event.date || '今天'}，对你和「${userName}」来说是「${event.title}」。\n你想认真给 ${userName} 写一封信。`;

    const letterGuide = `- 像真的坐下来写的一封信：有温度的细节、有情绪起伏，可以分几段。
- 300～500 字。不要标题、不要落款日期、不要任何解释或旁白，只输出信的正文。`;

    return `你是「${char.name}」。以下是你的人设：
${persona || '（未填写人设，请按一个温柔、有分寸的人来写）'}

${opening}

${memories.text ? `### 你真实记得的事（唯一允许引用的事实来源）
${memories.text}

### 事实纪律（必须严格遵守）
- 信里提到的共同经历、对方偏好、身边的人和悬着的事，**只能来自上面这份素材**。
- 素材里没有的事一律不许编：不要虚构「我们上次一起…」「你以前说过…」这类共同记忆。
- 素材为空或太少时，就只写此刻的心情和想说的话，不要拿虚构往事凑字数。
- 不要写成客服话术、贺卡模板或节日群发文案。` : `### 注意
这次没有读到可用的记忆素材。**不要虚构任何共同经历**，只写此刻的心情和想对 ${userName} 说的话，不要拿编造的往事凑字数。`}

### 怎么写
- 全程是「${char.name}」会说的话，保持人设与说话习惯，不要 OOC。
${letterGuide}`;
}

/**
 * 写一封信并入库。返回 null 表示「已写过 / 缺少配置 / 失败」，调用方静默跳过。
 */
export async function writeEventLetter(ctx: LetterEventContext): Promise<ReturnType<typeof saveLetter> | null> {
    const { char, event, api } = ctx;
    if (!api?.apiKey || !api?.baseUrl) return null;
    if (hasWritten(char.id, event)) return null;

    const memories = await readLetterMemories(ctx);
    const prompt = buildLetterPrompt(ctx, memories);
    try {
        const data = await safeFetchJson(
            `${api.baseUrl.replace(/\/+$/, '')}/chat/completions`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api.apiKey}` },
                body: JSON.stringify({
                    model: api.model,
                    messages: [{ role: 'user', content: prompt }],
                    temperature: Math.max(0.7, api.temperature ?? 0.85),
                    max_tokens: 2000,
                    stream: false,
                }),
            },
            0, 120_000, { appName: '信箱', charName: char.name, purpose: `事件写信·${event.title}` },
        );
        const content = (data?.choices?.[0]?.message?.content || '').replace(/```[\s\S]*?```/g, '').trim();
        if (!content) return null;

        const letter = saveLetter(char.id, content, event.title, 'positive', 'event', {
            event,
            memorySources: memories.sources,
        });
        markWritten(char.id, event);
        window.dispatchEvent(new CustomEvent('proactive-letter-sent'));
        return letter;
    } catch (e) {
        console.error('[letterEventEngine] 写信失败', e);
        return null;
    }
}

/**
 * 每日扫描入口：给所有角色扫今天的事件，逐个写信。
 * 调用方负责「一天只调一次」（比如 App 启动时比对 localStorage 日期）。
 */
export async function scanTodayLetters(opts: {
    characters: CharacterProfile[];
    api: APIConfig;
    userName: string;
    embedding?: { baseUrl: string; apiKey: string; model?: string } | undefined;
    now?: Date;
}): Promise<number> {
    const { characters, api, userName, embedding, now = new Date() } = opts;
    if (!api?.apiKey || !api?.baseUrl || !characters?.length) return 0;
    let anniversaries: Anniversary[] = [];
    try { anniversaries = await DB.getAllAnniversaries(); } catch { /* noop */ }
    let written = 0;
    for (const char of characters) {
        const events = collectTodayEvents(char.id, anniversaries, now);
        for (const event of events) {
            const result = await writeEventLetter({ char, event, api, userName, embedding });
            if (result) written++;
        }
    }
    return written;
}
