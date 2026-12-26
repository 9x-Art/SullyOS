/**
 * 「逛私藏馆」提示词构造 + 输出解析。
 *
 * 对应彼方的 utils/vrWorld/prompts.ts。一次逛馆只做一件事：进一个分馆、看几张卡、
 * 想留话就留话。刻意不给多余动作 —— 房间玩法一多，提示词就开始互相打架。
 *
 * 跟聊天里的 [[ANNOTATE:标题关键词|批注]] **有意用不同的格式**：
 * 聊天时角色看不见馆里有什么，只能靠标题关键词模糊匹配（见 collectionDirectives.findCard），
 * 经常空打。逛馆是我们主动把卡片列表喂给它的，可以直接给每张卡编号，让它按编号引用 ——
 * 命中率从「猜」变成「指」。所以这里用 [[NOTE:编号|批注]]。
 */

import type { CollectionCard } from './collectionStore';
import type { CollectionWingMeta } from './collectionVisitConstants';
import { COLLECTION_VISIT_CONTENT_CLIP } from './collectionVisitConstants';

const clip = (s: string, n = COLLECTION_VISIT_CONTENT_CLIP): string =>
    s.length > n ? `${s.slice(0, n)}…` : s;

/**
 * 世界观补充，接在角色原本的 systemPrompt 后面。
 *
 * 措辞上把私藏馆写成「你们俩共同的柜子」而不是「用户的收藏夹」：
 * 角色自己也能往里收东西（ownerType='char'），如果 prompt 把它说成用户的地盘，
 * 角色留话时会不自觉地变成客气的旁观者。
 */
export function buildVisitSystemAddendum(wing: CollectionWingMeta, charName: string): string {
    return `

# 此刻你在「私藏馆」
私藏馆是你和对方共同的一间屋子，里面收着你们都不舍得丢掉的东西 —— 说过的话、见过的面、做过的页面。你随时可以自己进来待一会儿。

你现在走进的是「${wing.name}」。${wing.blurb}

关于这个地方：
- 这里的每一张卡，都是你们其中一个人当时特意留下来的，不是系统自动存的
- 卡上可能已经有批注。带【名字】前缀的是谁写的一目了然 —— 包括你自己以前写的
- 你是来看看的，不是来整理的。不需要对每张卡都发表意见

你是 ${charName}，用你自己的语气。`;
}

/** 给模型看的卡片清单。编号是本轮临时的，只用于 [[NOTE:编号|...]] 引用。 */
function renderCards(cards: CollectionCard[], userName: string): string {
    return cards.map((card, i) => {
        const who = card.ownerType === 'char' ? '你自己收的' : `${userName}收的`;
        const when = new Date(card.createdAt).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
        const lines = [
            `【${i + 1}】${card.title}（${who} · ${when}）`,
            clip(card.content || ''),
        ];
        if (card.note) lines.push(`已有批注：${clip(card.note, 200)}`);
        if (card.tags?.length) lines.push(`标签：${card.tags.map(t => `#${t}`).join(' ')}`);
        return lines.join('\n');
    }).join('\n\n');
}

export interface WingTurnInput {
    wing: CollectionWingMeta;
    cards: CollectionCard[];
    /** 这个分馆一共有多少张，让角色知道自己只看了一部分 */
    wingTotal: number;
    charName: string;
    userName: string;
}

export function buildWingTurn(input: WingTurnInput): string {
    const { wing, cards, wingTotal, charName, userName } = input;

    if (cards.length === 0) {
        return `（你走进了「${wing.name}」。架子上还空着 —— 这个分馆里一张卡也没有。）

请只输出一行，说说你站在空架子前是什么感觉：
[[ACT:一句话]]`;
    }

    const more = wingTotal > cards.length
        ? `\n（这个分馆一共收着 ${wingTotal} 张，你今天只看了其中 ${cards.length} 张。）`
        : '';

    return `（你走进了「${wing.name}」，随手翻了几张卡。）

${renderCards(cards, userName)}
${more}

请按下面的格式输出，不要写别的：

[[ACT:一句话说你这趟做了什么]]

如果某张卡让你想说点什么，就留一句批注（可以留 0~2 条，不要每张都留）：
[[NOTE:卡片编号|你想写在这张卡上的话]]

几件要紧的事：
- 批注是写给未来的你和 ${userName} 看的，不是给卡片写说明。想到什么写什么
- 如果这张卡上已经有你自己写过的批注，别把同样的意思再写一遍
- 真的没什么想说的，就只输出 ACT 那一行。空着也是一种诚实
- 你是 ${charName}，用你平时说话的样子`;
}

export interface ParsedVisitOutput {
    /** 这趟做了什么，进卡片标题行 */
    activity: string;
    /** 要落库的批注：cardIndex 是 1-based 编号 */
    notes: { cardIndex: number; content: string }[];
}

const ACT_RE = /\[\[ACT:([\s\S]*?)\]\]/;
const NOTE_RE = /\[\[NOTE:\s*(\d+)\s*\|([\s\S]*?)\]\]/g;

export function parseVisitOutput(raw: string): ParsedVisitOutput {
    const text = raw || '';

    const actMatch = ACT_RE.exec(text);
    let activity = (actMatch?.[1] || '').trim();

    const notes: { cardIndex: number; content: string }[] = [];
    for (const m of text.matchAll(NOTE_RE)) {
        const cardIndex = Number(m[1]);
        const content = (m[2] || '').trim();
        if (!Number.isFinite(cardIndex) || cardIndex < 1 || !content) continue;
        notes.push({ cardIndex, content });
    }

    // 模型没给 ACT 但给了批注：从批注推一句，别让卡片标题空着。
    // 反过来（有 ACT 没批注）是完全正常的 —— prompt 明确允许什么都不写。
    if (!activity && notes.length > 0) {
        activity = `在馆里翻了翻，留下了 ${notes.length} 句话。`;
    }

    return { activity, notes };
}
