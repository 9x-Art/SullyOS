/**
 * utils/soloDiary.ts
 * 他的日记 —— 角色自发写的独立日记（区别于交换日记的"你写他回"）。
 *
 * 设计要点：
 * - 内容自由：写他自己的生活/想法，也可以写与 user 相关的事，**不做倾向限制**——
 *   prompt 只给"写你自己想写的"这个指令，让角色性格主导（user 明确要求先不设限）。
 * - 触发：手动（JournalApp 按钮）/ 自动（char.soloDiaryState.enabled + hour 到点）。
 * - 互斥纪律：当天已有交换日记 → 自动档跳过（手动 force 照写）。
 * - 记忆闭环：写完 ingestDiaryToPalace 入宫殿 + score_card 落聊天
 *   （目的不是给 user 看，而是让他"知道自己写了"——进上下文/记忆）。
 * - LLM 调用模式对齐 JournalApp：extractJson 多层容错 + 散文兜底，绝不裸漏 JSON。
 */
import type { CharacterProfile, SoloDiary, SoloDiarySettings, DiaryPage, StickerData } from '../types';
import { DB } from './db';
import { ContextBuilder } from './context';
import { safeResponseJson, extractJson } from './safeApi';
import { normalizeMessageContent } from './messageFormat';
import { injectMemoryPalace, ingestDiaryToPalace } from './memoryPalace/pipeline';
import { MemoryNodeDB } from './memoryPalace/db';

const TWEMOJI_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/72x72';
const twemojiUrl = (codepoint: string) => `${TWEMOJI_BASE}/${codepoint}.png`;

/** 与 JournalApp.PAPER_STYLES 同一份 id 集（渲染端按 id 找样式，未知 id 回落 plain） */
const PAPER_STYLE_IDS = ['plain', 'grid', 'dot', 'lined', 'dark', 'pink'];

const STICKER_POOL = [
    twemojiUrl('2728'), twemojiUrl('1f496'), twemojiUrl('1f338'), twemojiUrl('1f380'), twemojiUrl('1f370'),
    twemojiUrl('1f431'), twemojiUrl('1f436'), twemojiUrl('2601-fe0f'), twemojiUrl('1f319'), twemojiUrl('2b50'),
    twemojiUrl('1f3b5'), twemojiUrl('1f33f'), twemojiUrl('1f353'), twemojiUrl('1f9f8'), twemojiUrl('1f388'),
    twemojiUrl('1f48c'), twemojiUrl('1f4a4'), twemojiUrl('1f97a'), twemojiUrl('1f621'), twemojiUrl('1f62d'),
];

export const getLocalDateStr = (now = new Date()): string => {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

/** extractJson 都救不回来时的最后一层打捞（对齐 JournalApp.salvageDiaryText） */
const salvageDiaryText = (raw: string): string => {
    const s = (raw || '').trim();
    if (!s.startsWith('{') || !/"text"\s*:/.test(s)) return s;
    const m = s.match(/"text"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (!m) return s;
    try {
        return JSON.parse(`"${m[1]}"`);
    } catch {
        return m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\');
    }
};

export interface SoloDiarySkipReason {
    ok: false;
    reason: 'no-api' | 'exchange-exists' | 'already-written' | 'llm-error';
    message: string;
}
export interface SoloDiarySuccess {
    ok: true;
    diary: SoloDiary;
}

/**
 * 收集「今天」的记忆宫殿素材：当天所有新写入的记忆节点（未总结的优先）。
 * 日记涵盖一整天，只靠近 30 条聊天太局限——记忆宫殿里的节点是全天陆续
 * 沉淀的（含定时任务/主动消息产生的），能把一天的完整经历铺给模型。
 * 失败一律返回空串，绝不阻塞日记生成。
 */
async function collectDayMemoryContext(charId: string): Promise<string> {
    try {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        const todayNodes = (await MemoryNodeDB.getByCharId(charId))
            .filter(n => n.createdAt >= start.getTime() && !n.archived)
            .sort((a, b) => a.createdAt - b.createdAt);
        if (!todayNodes.length) return '';

        // 未总结（未消化）的优先完整保留；已总结的补位，总量 cap 防爆 prompt
        const undigested = todayNodes.filter(n => !n.digestedAt);
        const digested = todayNodes.filter(n => n.digestedAt);
        const picked = [...undigested, ...digested].slice(0, 40);

        const lines = picked.map(n => {
            const t = new Date(n.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
            const mark = n.digestedAt ? '' : '（未总结）';
            return `[${t}]${mark} ${n.content}`;
        });
        return lines.join('\n');
    } catch (e) {
        console.warn('📓 [SoloDiary] 当天记忆收集失败（跳过，不影响生成）:', e);
        return '';
    }
}

/** 组 prompt（导出供测试）：核心上下文 + 自由写作指令 + 输出格式。 */
export function buildSoloDiaryPrompt(args: {
    char: CharacterProfile;
    userName: string;
    recentContext: string;
    stickerContext: string;
    today: string;
    dayMemoryContext?: string;
}): string {
    const { char, userName, recentContext, stickerContext, today, dayMemoryContext } = args;
    const styleOptions = PAPER_STYLE_IDS.join(', ');
    return `${ContextBuilder.buildCoreContext(char, { name: userName } as any, true, undefined, undefined, { worldbookScene: 'apps.journal' })}

### [Solo Diary Mode Instructions]
今天 (${today}) 收尾了。你要写一篇**只属于你自己的日记**——不是写给 ${userName} 看的，不是回复，不是交换。

### 关键：你最近的生活底色 (Recent Context)
这是你最近和 ${userName} 的互动记录。它只是你生活的背景之一。
[RECENT LOGS START]
${recentContext}
[RECENT LOGS END]
${dayMemoryContext ? `
### 你今天记在心里的点滴 (Memory Palace · Today)
这是你的记忆宫殿今天沉淀下来的记忆条目（标注「未总结」的还没被你消化过，是最鲜活的）。
它比上面的聊天记录覆盖更完整——一整天的事、没说出口的感受、你自己的变化，都可能在里面。
写日记时**务必**从这里面挑素材，尤其是聊天记录里没出现过的细节。
[DAY MEMORIES START]
${dayMemoryContext}
[DAY MEMORIES END]
` : ''}

### 任务
写一篇日记，内容**完全由你想写什么决定**：
- 可以写你今天独立经历的事、没说出口的想法、心情、观察；
- 也可以写关于 ${userName} 的、你没当面说过的感受；
- 唯一的要求：这是**你自己想写下来的东西**，符合你的性格和文笔。
- 语言风格在符合设定的基础上更书面化、私人化，像一本没人会翻到的日记。

### 关于贴纸 (Stickers)
可以用默认 Emoji，也可以用【Custom Stickers】。
${stickerContext}
如果要使用 Custom Sticker，请将 URL 直接放入返回的 stickers 数组中。

### 输出格式 (必须是纯 JSON)
- 只输出这个 JSON 对象本身，前后不要有任何多余文字。
- text 内部的换行必须写成 \\n，引号必须写成 \\"。
Structure:
{
  "text": "日记正文第一段\\n\\n第二段...",
  "paperStyle": "one of: ${styleOptions}",
  "stickers": ["sticker1", "http://custom-sticker-url..."] (选0-3个)
}`;
}

/** 当天是否已有交换日记（自动档互斥依据） */
async function hasExchangeDiaryToday(charId: string, today: string): Promise<boolean> {
    const list = await DB.getDiariesByCharId(charId);
    return list.some(d => d.date === today);
}

async function hasSoloDiaryToday(charId: string, today: string): Promise<boolean> {
    const list = await DB.getSoloDiariesByCharId(charId);
    return list.some(d => d.date === today);
}

/** 同步 solo 日记卡进聊天（score_card / type solo_diary_card）。返回消息 id。 */
export async function syncSoloDiaryCardToChat(diary: SoloDiary, char: CharacterProfile): Promise<number> {
    const cardData = {
        type: 'solo_diary_card',
        date: diary.date,
        charName: char.name,
        charAvatar: char.avatar || '',
        text: diary.page.text,
        paperName: diary.page.paperStyle,
        stickerCount: diary.page.stickers?.length || 0,
    };
    if (diary.chatCardMessageId) {
        try {
            await DB.updateMessage(diary.chatCardMessageId, JSON.stringify(cardData));
            await DB.updateMessageMetadata(diary.chatCardMessageId, prev => ({
                ...(prev || {}),
                scoreCard: cardData,
                source: 'journal-solo',
            }));
            return diary.chatCardMessageId!;
        } catch (e) {
            console.warn('📓 [SoloDiary] 已有卡片更新失败，重建：', e);
        }
    }
    const newId = await DB.saveMessage({
        charId: char.id,
        role: 'system',
        type: 'score_card',
        content: JSON.stringify(cardData),
        metadata: { scoreCard: cardData, source: 'journal-solo' },
    } as any);
    try { window.dispatchEvent(new CustomEvent('active-msg-progress', { detail: { charId: char.id } })); } catch {}
    return newId;
}

/** 删除 solo 日记时同步清理聊天卡片 */
export async function deleteSoloDiaryWithCard(diary: SoloDiary): Promise<void> {
    if (diary.chatCardMessageId) {
        try { await DB.deleteMessage(diary.chatCardMessageId); }
        catch (e) { console.warn('📓 [SoloDiary] 聊天卡片删除失败（可能已不存在）：', e); }
    }
    await DB.deleteSoloDiary(diary.id);
}

/**
 * 生成一篇他的日记（全流程：规则检查 → 组上下文 → LLM → 落库 → 宫殿 → 聊天同步）。
 * @param force true 时跳过「当天已有交换日记/已写过」检查（手动按钮用）
 */
export async function generateSoloDiary(
    char: CharacterProfile,
    userProfile: { name: string },
    apiConfig: { baseUrl: string; apiKey: string; model: string },
    lightLLM?: unknown,
    opts: { trigger: 'manual' | 'auto'; force?: boolean } = { trigger: 'manual' },
): Promise<SoloDiarySuccess | SoloDiarySkipReason> {
    if (!apiConfig?.baseUrl || !apiConfig?.apiKey) {
        return { ok: false, reason: 'no-api', message: '还没配 API，去设置里配一下' };
    }
    const today = getLocalDateStr();
    if (!opts.force) {
        if (await hasExchangeDiaryToday(char.id, today)) {
            return { ok: false, reason: 'exchange-exists', message: '今天已经交换过日记了，他的日记就先不写啦（想看可以手动点）' };
        }
        if (await hasSoloDiaryToday(char.id, today)) {
            return { ok: false, reason: 'already-written', message: '他今天已经写过日记了' };
        }
    }

    // 组上下文：宫殿注入（inject 内部落 char.memoryPalaceInjection）+ 聊天记录 + 当天记忆
    try { await injectMemoryPalace(char as any, undefined, undefined, userProfile.name); } catch {}
    const recentMsgs = await DB.getMessagesByCharId(char.id);
    // 日记涵盖一整天：优先取「今天」的消息（上限 60 条）；今天还没聊几句就回落到最近 30 条
    const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
    const todayMsgs = recentMsgs.filter(m => m.timestamp >= startOfToday.getTime());
    const contextLimit = 60;
    const contextSource = todayMsgs.length >= 5 ? todayMsgs : recentMsgs.slice(-30);
    const recentContext = contextSource.slice(-contextLimit).map(m => {
        const content = normalizeMessageContent(m, char.name, userProfile.name);
        return `[${new Date(m.timestamp).toLocaleTimeString()}] ${m.role === 'user' ? 'User' : 'You'}: ${content}`;
    }).join('\n');

    const dayMemoryContext = await collectDayMemoryContext(char.id);

    const customStickersRaw = (char as any)?.journalCustomStickers as { name: string; url: string }[] | undefined;
    const stickerContext = customStickersRaw?.length
        ? `Custom Stickers (Name: URL): \n${customStickersRaw.map(s => `- ${s.name}: ${s.url}`).join('\n')}`
        : '';

    const prompt = buildSoloDiaryPrompt({ char, userName: userProfile.name, recentContext, stickerContext, today, dayMemoryContext });

    let parsed: any;
    try {
        const response = await fetch(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
            body: JSON.stringify({
                model: apiConfig.model,
                messages: [
                    { role: 'system', content: prompt },
                    { role: 'user', content: '写今天的日记吧。' },
                ],
                temperature: 0.9,
            }),
        });
        if (!response.ok) throw new Error('API Error');
        const data = await safeResponseJson(response);
        let content = String(data?.choices?.[0]?.message?.content ?? '').trim();
        content = content.replace(/```json/g, '').replace(/```/g, '').trim();
        parsed = extractJson(content);
        if (!parsed || typeof parsed.text !== 'string') {
            parsed = { text: salvageDiaryText(content), paperStyle: 'plain', stickers: [] };
        }
    } catch (e) {
        console.warn('📓 [SoloDiary] LLM 调用失败', e);
        return { ok: false, reason: 'llm-error', message: '他写到一半卡住了，稍后再试' };
    }

    const stickers: StickerData[] = (Array.isArray(parsed.stickers) ? parsed.stickers : [])
        .filter((s: unknown): s is string => typeof s === 'string')
        .slice(0, 3)
        .map((s: string) => ({
            id: `st-${Math.random()}`,
            url: STICKER_POOL.includes(s) || /^https?:\/\//.test(s) ? s : STICKER_POOL[0],
            x: Math.random() * 70 + 10,
            y: Math.random() * 70 + 10,
            rotation: (Math.random() - 0.5) * 40,
            scale: 1.0,
        }));

    const page: DiaryPage = {
        text: (parsed.text || '').trim(),
        paperStyle: PAPER_STYLE_IDS.includes(parsed.paperStyle) ? parsed.paperStyle : 'plain',
        stickers,
    };
    if (!page.text) {
        return { ok: false, reason: 'llm-error', message: '他犹豫了半天没写出来，再试一次' };
    }

    const diary: SoloDiary = {
        id: `solo-${char.id}-${today}-${Date.now()}`,
        charId: char.id,
        date: today,
        kind: 'solo',
        page,
        timestamp: Date.now(),
        trigger: opts.trigger,
    };

    // 记忆闭环 1：入宫殿（user 页留空，正文全在 char 页；失败不阻塞）
    try {
        const result = await ingestDiaryToPalace(
            char as any, diary.date, '', page.text,
            (lightLLM ?? (char as any)?.embeddingConfig ?? null) as any, userProfile.name,
        );
        if (result && result.status === 'done') {
            diary.palaceNote = '已收入记忆宫殿';
        }
    } catch (e) {
        console.warn('📓 [SoloDiary] 宫殿归档失败（不影响日记本身）', e);
    }

    // 记忆闭环 2：同步进聊天（让他"知道自己写了"）
    try {
        diary.chatCardMessageId = await syncSoloDiaryCardToChat(diary, char);
    } catch (e) {
        console.warn('📓 [SoloDiary] 聊天同步失败（不影响日记本身）', e);
    }

    await DB.saveSoloDiary(diary);
    return { ok: true, diary };
}

/** 自动档：到点检查（enabled + 本地小时 ≥ 设定 + 规则互斥）。返回是否尝试生成了。 */
export async function maybeAutoSoloDiary(
    char: CharacterProfile,
    userProfile: { name: string },
    apiConfig: { baseUrl: string; apiKey: string; model: string },
    lightLLM?: unknown,
    now = new Date(),
): Promise<boolean> {
    const settings = (char as any).soloDiaryState as SoloDiarySettings | undefined;
    if (!settings?.enabled) return false;
    if (now.getHours() < Math.max(0, Math.min(23, settings.hour))) return false;
    const result = await generateSoloDiary(char, userProfile, apiConfig, lightLLM, { trigger: 'auto' });
    if (result.ok) return true;
    // 互斥/已写过 = 静默跳过；只有意外失败才值得在控制台留痕
    if (result.reason === 'llm-error' || result.reason === 'no-api') {
        console.warn('📓 [SoloDiary] 自动巡逻未完成：', result.message);
    }
    return result.ok;
}
