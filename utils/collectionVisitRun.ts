/**
 * 「逛私藏馆」会话运行器 —— 一次自主到访的完整闭环。
 *
 * 对应彼方的 utils/vrWorld/runSession.ts，但只有一件事要做，所以短很多：
 *   1. 挑一个分馆（用户指定 > 随机；空分馆会被跳过）
 *   2. 从该分馆抽几张卡（最近的优先，带正文摘要）
 *   3. 取角色人设/记忆/最近上下文（buildChatRequestPayload），叠加私藏馆现场
 *   4. 调一次 LLM（角色覆盖 > 逛馆独立 API > 聊天默认）
 *   5. 解析 [[NOTE:编号|批注]]，追加到对应卡片上
 *   6. 向 1v1 聊天落一条记录，让「他来过」这件事进上下文和记忆
 *
 * 落库消息类型用 `collection_visit_card`（在 MessageItem.tsx 有专属卡片渲染），
 * content 保留一行行纯文字作为兜底/无障碍，metadata.collectionVisit 存结构化
 * { wingName, activity, notes } 供卡片渲染。
 */

import type { CharacterProfile, UserProfile, GroupProfile, RealtimeConfig, APIConfig } from '../types';
import { DB } from './db';
import { buildChatRequestPayload } from './chatRequestPayload';
import { safeFetchJson } from './safeApi';
import {
    getCollectionCards,
    resolveCardWing,
    updateCollectionCard,
    type CollectionCard,
    type CollectionCardWing,
} from './collectionStore';
import {
    COLLECTION_WINGS,
    getWing,
    COLLECTION_VISIT_CARDS_PER_TRIP,
} from './collectionVisitConstants';
import { getCollectionVisitApi, logCollectionVisitApiCall } from './collectionVisitApi';
import { buildVisitSystemAddendum, buildWingTurn, parseVisitOutput } from './collectionVisitPrompts';

interface MemoryConfigLike {
    embedding?: { baseUrl?: string; apiKey?: string; model?: string; dimensions?: number };
    lightLLM?: { baseUrl?: string; apiKey?: string; model?: string };
}

export interface CollectionVisitDeps {
    char: CharacterProfile;
    apiConfig: APIConfig;
    userProfile: UserProfile;
    groups: GroupProfile[];
    realtimeConfig?: RealtimeConfig;
    memoryPalaceConfig?: MemoryConfigLike;
    /** 用户手动指定的分馆；省略 = 随机。指定的分馆是空的时会回退随机。 */
    forcedWing?: CollectionCardWing;
}

export interface CollectionVisitResult {
    ok: boolean;
    wing?: CollectionCardWing;
    reason?: string;
    activity?: string;
    /** 实际落库的批注条数 */
    noted?: number;
}

const running = new Set<string>();

/**
 * 挑分馆：优先用户指定，否则在**非空**分馆里随机。
 * 全空时返回 null —— 一张卡都没有就没什么可逛的，别白花一次调用。
 */
function pickWing(cards: CollectionCard[], prefer?: CollectionCardWing): CollectionCardWing | null {
    const counts = new Map<CollectionCardWing, number>();
    for (const card of cards) {
        const wing = resolveCardWing(card);
        counts.set(wing, (counts.get(wing) || 0) + 1);
    }
    // 用户明确指定且该分馆有卡 → 尊重选择
    if (prefer && (counts.get(prefer) || 0) > 0) return prefer;
    const nonEmpty = COLLECTION_WINGS.map(w => w.id).filter(id => (counts.get(id) || 0) > 0);
    if (nonEmpty.length === 0) return null;
    return nonEmpty[Math.floor(Math.random() * nonEmpty.length)];
}

/**
 * 从分馆里抽卡。取最近的 N 张。
 *
 * 为什么不随机抽：随机会让角色反复翻到很久以前那几张，而「最近收的」才是他更可能
 * 有话说、也更贴当下的。想让老卡有机会被翻到，靠的是用户手动指定分馆，不是靠抽签。
 */
function pickCards(cards: CollectionCard[], wing: CollectionCardWing): CollectionCard[] {
    return cards
        .filter(card => resolveCardWing(card) === wing)
        .slice()
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, COLLECTION_VISIT_CARDS_PER_TRIP);
}

export async function runCollectionVisit(deps: CollectionVisitDeps): Promise<CollectionVisitResult> {
    const { char, apiConfig, userProfile, groups, realtimeConfig, memoryPalaceConfig, forcedWing } = deps;

    if (running.has(char.id)) return { ok: false, reason: 'busy' };

    // API 优先级：角色自带覆盖 > 逛馆独立 API > 聊天默认（同彼方）
    const visitGlobalApi = getCollectionVisitApi();
    const charOverride = char.collectionVisitState?.api;
    const api = charOverride?.baseUrl
        ? charOverride
        : (visitGlobalApi?.baseUrl ? visitGlobalApi : apiConfig);
    if (!api.baseUrl) return { ok: false, reason: 'no-api' };

    const allCards = getCollectionCards(char.id);
    const wingId = pickWing(allCards, forcedWing);
    if (!wingId) return { ok: false, reason: 'no-content' };
    const wing = getWing(wingId);
    const picked = pickCards(allCards, wingId);
    const wingTotal = allCards.filter(c => resolveCardWing(c) === wingId).length;

    running.add(char.id);
    try {
        window.dispatchEvent(new CustomEvent('collection-visit-start', {
            detail: { charId: char.id, charName: char.name, wing: wingId },
        }));
    } catch { /* SSR */ }

    try {
        const emojis = await DB.getEmojis();
        const categories = await DB.getEmojiCategories();
        const contextLimit = char.contextLimit || 500;
        const historyMsgs = await DB.getRecentMessagesByCharId(char.id, contextLimit);

        // 让向量召回带上「这几张卡讲的是什么」，角色才想得起当时的事，
        // 而不是只按最近聊天召回。同彼方 recallQueryHint 的用法。
        const recallQueryHint = picked.length > 0
            ? `在私藏馆的「${wing.name}」里翻到这些：\n${picked.map(c => `${c.title}：${(c.content || '').slice(0, 120)}`).join('\n')}`
            : undefined;

        const payload = await buildChatRequestPayload({
            char, worldbookScene: 'chat.private', userProfile, groups, emojis, categories,
            historyMsgs, contextLimit, realtimeConfig, recallQueryHint,
            // 独立 API 可能不支持视觉（如 DeepSeek 对 image_url 直接 400），
            // 且纯文本情景里历史图片只是撑上下文的噪声
            stripImages: true,
        });
        const systemPrompt = payload.systemPrompt + buildVisitSystemAddendum(wing, char.name);
        const wingTurn = buildWingTurn({
            wing, cards: picked, wingTotal,
            charName: char.name, userName: userProfile?.name || '对方',
        });

        const baseUrl = api.baseUrl.replace(/\/+$/, '');
        const callStart = Date.now();
        let data: any;
        try {
            data = await safeFetchJson(`${baseUrl}/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey || 'sk-none'}` },
                body: JSON.stringify({
                    model: api.model,
                    messages: [
                        { role: 'system', content: systemPrompt },
                        ...payload.cleanedApiMessages,
                        { role: 'user', content: wingTurn },
                    ],
                    temperature: 0.9, stream: false,
                }),
            }, 2, 0, { appName: '私藏馆', charId: char.id, charName: char.name, purpose: '逛馆' });
            logCollectionVisitApiCall({
                ts: callStart, charName: char.name, wing: wing.name,
                model: api.model, baseUrl, ok: true, ms: Date.now() - callStart,
            });
        } catch (e: any) {
            logCollectionVisitApiCall({
                ts: callStart, charName: char.name, wing: wing.name,
                model: api.model, baseUrl, ok: false, ms: Date.now() - callStart,
                error: (e?.message || String(e)).slice(0, 160),
            });
            throw e;
        }

        let aiContent: string = data.choices?.[0]?.message?.content || '';
        aiContent = aiContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

        const parsed = parseVisitOutput(aiContent);

        // 落批注：编号映射回卡片，追加不覆盖（同 collectionDirectives 的边界 ——
        // 角色不该有权改写用户写过的话）
        const notedLines: string[] = [];
        let noted = 0;
        for (const note of parsed.notes) {
            const target = picked[note.cardIndex - 1];
            if (!target) continue;
            const line = `【${char.name}】${note.content}`;
            if ((target.note || '').includes(line)) continue;
            const nextNote = target.note ? `${target.note}\n${line}` : line;
            if (updateCollectionCard(target.id, { note: nextNote })) {
                target.note = nextNote;
                notedLines.push(`《${target.title}》：${note.content}`);
                noted += 1;
            }
        }

        const activity = parsed.activity || `去私藏馆的「${wing.name}」待了一会儿。`;
        const cardLines = [`「私藏馆 · ${wing.name}」`, `${char.name}${activity.startsWith(char.name) ? activity.slice(char.name.length) : activity}`];
        for (const l of notedLines) cardLines.push(`批注 ${l}`);

        // 结构化批注：编号映射回卡片（title → 批注内容）
        const visitNotes: Array<{ title: string; content: string }> = [];
        for (const note of parsed.notes) {
            const target = picked[note.cardIndex - 1];
            if (target) visitNotes.push({ title: target.title, content: note.content });
        }

        await DB.saveMessage({
            charId: char.id, role: 'assistant', type: 'collection_visit_card',
            content: cardLines.join('\n'),
            metadata: {
                collectionVisit: {
                    wingName: wing.name,
                    activity: activity.startsWith(char.name) ? activity.slice(char.name.length) : activity,
                    notes: visitNotes,
                },
            },
        });

        // 更新到访痕迹：让「他什么时候来过、去了哪个厅」本身成为一件事
        const prevState = char.collectionVisitState || { enabled: true, intervalMinutes: 120 };
        await DB.saveCharacter({
            ...char,
            collectionVisitState: { ...prevState, lastWing: wingId, lastVisitAt: Date.now() },
        });

        // 记忆管线（fire-and-forget，失败不影响主流程）
        try {
            const mpEmb = memoryPalaceConfig?.embedding;
            const mpLLMConfigured = memoryPalaceConfig?.lightLLM;
            const mpLLM = mpLLMConfigured?.baseUrl
                ? mpLLMConfigured
                : { baseUrl: apiConfig.baseUrl, apiKey: apiConfig.apiKey, model: apiConfig.model };
            if (char.memoryPalaceEnabled && mpEmb?.baseUrl && mpEmb?.apiKey && mpLLM.baseUrl) {
                const { processNewMessages } = await import('./memoryPalace/pipeline');
                const recentMsgs = await DB.getRecentMessagesByCharId(char.id, 50);
                void processNewMessages(recentMsgs, char.id, char.name, mpEmb as any, mpLLM as any, userProfile?.name || '', false).catch(() => {});
            }
        } catch { /* 记忆失败不影响主流程 */ }

        try {
            window.dispatchEvent(new CustomEvent('collection-visit-done', {
                detail: { charId: char.id, wing: wingId, activity, noted },
            }));
        } catch { /* SSR */ }

        return { ok: true, wing: wingId, activity, noted };
    } catch (err) {
        console.error('[CollectionVisit] session error:', err);
        return { ok: false, wing: wingId, reason: 'error' };
    } finally {
        running.delete(char.id);
        try {
            window.dispatchEvent(new CustomEvent('collection-visit-end', { detail: { charId: char.id } }));
        } catch { /* SSR */ }
    }
}
