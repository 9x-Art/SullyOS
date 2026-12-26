/**
 * char 主动收藏 / 主动批注 —— 指令执行器
 *
 * 设计取舍（为什么长这样）：
 *  1. 不新造存储。收藏卡本来就有 `ownerType: 'user' | 'char'`，char 的痕迹直接写进
 *     同一个 collectionStore，收藏馆现有列表/批注 UI 无需改动就能读到。
 *  2. 不借用「心记」动作。记忆系统是另一条线，收藏馆的痕迹应该留在收藏馆里，
 *     两者混用会让「角色收藏了什么」和「角色记住了什么」互相污染。
 *  3. 挂在 chatParser.parseAndExecuteActions 上，跟 POKE/TRANSFER/LIFE 同层。
 *     好处是本地 fetch 路径和 push 路径复用同一份执行代码。
 *
 * 标签格式（都是纯副作用，执行后从正文剥掉）：
 *   [[COLLECT:标题|内容|批注]]                批注段可省略
 *   [[COLLECT:标题|内容|批注|wing=meeting]]   显式指定收进哪个分馆
 *   [[ANNOTATE:标题关键词|批注]]              给已存在的卡补一句 char 视角的批注
 *
 * 为什么 wing 用命名参数而不是第四个位置段：批注段本身可省略，靠位置取值会让
 * 「省略批注但指定分馆」变成必须写空段占位。命名参数位置无关，也跟工程里
 * [[ACTION:TRANSFER|to=user|amount=100]] 的既有惯例一致。
 *
 * 安全边界：char 只能新增自己的卡、只能往卡上「追加」批注，不能改写 user 写过的
 * 批注正文，也不能删卡。角色不该有权覆盖用户自己写下的话。
 */

import {
    CollectionCard,
    CollectionCardWing,
    getCollectionCards,
    saveCollectionCard,
    updateCollectionCard,
} from './collectionStore';

type ToastFn = (msg: string, type: 'info' | 'success' | 'error') => void;

const COLLECT_RE = /\[\[COLLECT:([^\]]*)\]\]/g;
const ANNOTATE_RE = /\[\[ANNOTATE:([^\]]*)\]\]/g;

/** 模型可能写中文分馆名，也可能写英文 key，两种都收。 */
const WING_ALIASES: Record<string, CollectionCardWing> = {
    emotion: 'emotion',
    meeting: 'meeting',
    pages: 'pages',
    情绪糖罐: 'emotion',
    情绪: 'emotion',
    见面札记: 'meeting',
    见面: 'meeting',
    私页集: 'pages',
    私页: 'pages',
};

/** char 写的批注统一带前缀落库，收藏馆里一眼能看出是谁留的痕迹。 */
function charNoteLine(charName: string, note: string): string {
    return `【${charName}】${note.trim()}`;
}

function splitArgs(raw: string): string[] {
    return raw.split('|').map((part) => part.trim());
}

function newCardId(): string {
    return `col-char-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 从参数段里摘出 `wing=xxx`，返回归属和剩下的位置段。
 * 认不出的分馆名当作没写，回落到收藏馆自己按 source/kind 推断。
 */
function extractWing(parts: string[]): { wing?: CollectionCardWing; rest: string[] } {
    const rest: string[] = [];
    let wing: CollectionCardWing | undefined;

    for (const part of parts) {
        const m = /^wing\s*=\s*(.+)$/i.exec(part);
        if (m) {
            wing = WING_ALIASES[m[1].trim().toLowerCase()] || WING_ALIASES[m[1].trim()];
            continue;
        }
        rest.push(part);
    }

    return { wing, rest };
}

/**
 * 模糊定位一张卡：先按标题精确，再按标题包含，最后按正文包含。
 * 命中多张时取最近收藏的那张（列表本身是新的在前）。
 */
function findCard(cards: CollectionCard[], keyword: string): CollectionCard | undefined {
    const key = keyword.trim();
    if (!key) return undefined;
    return (
        cards.find((c) => c.title.trim() === key)
        || cards.find((c) => c.title.includes(key))
        || cards.find((c) => (c.content || '').includes(key))
    );
}

export interface CollectionDirectiveResult {
    /** 剥掉标签后的正文 */
    text: string;
    /** 实际执行成功的条数，调用方可据此决定要不要提示 */
    collected: number;
    annotated: number;
}

export async function executeCollectionDirectives(
    content: string,
    charId: string,
    charName: string,
    addToast?: ToastFn,
): Promise<CollectionDirectiveResult> {
    let collected = 0;
    let annotated = 0;

    // ── COLLECT：char 主动把一段东西收进自己的展柜 ──
    const collectMatches = [...content.matchAll(COLLECT_RE)];
    for (const m of collectMatches) {
        const { wing, rest } = extractWing(splitArgs(m[1]));
        const [title, body, note] = rest;
        // 标题和正文至少要有一个，否则就是空卡，直接丢弃标签
        if (!title && !body) continue;

        // 见面札记那一栏认的是「连续对话」形态，kind 跟着分馆走，
        // 否则卡片标签会显示成「句子收藏」，跟它待的地方对不上。
        const kind: CollectionCard['kind'] = wing === 'meeting' ? 'dialogue' : 'quote';

        const ok = saveCollectionCard({
            id: newCardId(),
            charId,
            ownerType: 'char',
            kind,
            source: 'chat',
            wing,
            title: title || `${charName}收藏的一段`,
            content: body || title,
            note: note ? charNoteLine(charName, note) : '',
            createdAt: Date.now(),
            tags: [],
        });
        if (ok) collected += 1;
    }

    // ── ANNOTATE：char 给已有的卡补一句自己的批注（追加，不覆盖）──
    const annotateMatches = [...content.matchAll(ANNOTATE_RE)];
    if (annotateMatches.length > 0) {
        // 每轮只读一次，避免 N 张卡 N 次 localStorage 全表解析
        const cards = getCollectionCards(charId);
        for (const m of annotateMatches) {
            const [keyword, note] = splitArgs(m[1]);
            if (!keyword || !note) continue;

            const target = findCard(cards, keyword);
            if (!target) {
                console.warn(`[Collection] ${charName} 想批注「${keyword}」，但没找到对应收藏卡，已忽略`);
                continue;
            }

            const line = charNoteLine(charName, note);
            // 同一句话不重复追加，避免模型复读把批注刷成一堵墙
            if ((target.note || '').includes(line)) continue;

            const nextNote = target.note ? `${target.note}\n${line}` : line;
            if (updateCollectionCard(target.id, { note: nextNote })) {
                annotated += 1;
                // 本地同步一份，让同一轮里后续指令看到最新批注
                target.note = nextNote;
            }
        }
    }

    const text = content.replace(COLLECT_RE, '').replace(ANNOTATE_RE, '').trim();

    if (addToast) {
        if (collected > 0) addToast(`${charName} 收藏了 ${collected} 条东西`, 'info');
        if (annotated > 0) addToast(`${charName} 在收藏馆里留下了批注`, 'info');
    }

    return { text, collected, annotated };
}
