/**
 * 未处理卡片提醒 —— 借鉴 LiToT，自用。
 *
 * 角色发完邀请卡/转账/礼物后，下一轮把还没被点开的卡重新注入提示词，明确告诉模型：
 * - 你发的你知道，别当没发过又发一遍
 * - 对方没点 ≠ 拒绝，可以自然提起但别重发
 * - 我发的待处理卡要用对应动作回应，别装看不见
 *
 * 本地 Message 没有统一 status：靠各类卡自己的 metadata（transfer.receipt / couple invite.status）
 * 和「后面有没有回执消息」判断。扫描最近窗口即可，不落库、不改数据结构。
 */
import type { Message } from '../types';

/** 判断一条发起卡是否仍「未处理」。 */
function isPendingCard(msg: Message, all: Message[]): boolean {
    const meta = msg.metadata || {};
    if (msg.type === 'transfer') {
        return !meta.receipt && meta.status !== 'accepted' && meta.status !== 'returned';
    }
    if (msg.type === 'couple_space_invite') {
        const status = meta.invite?.status || (meta.invite?.accepted ? 'accepted' : 'pending');
        return status === 'pending';
    }
    if (msg.type === 'gift') {
        // 礼物回执：后面有没有类型/内容提到这份礼的回应消息
        return !all.some(m => m.timestamp > msg.timestamp && m.metadata?.giftRef === (meta.id || msg.id));
    }
    if (msg.type === 'music_card' && meta.kind === 'invite') {
        return !meta.answered && !meta.status;
    }
    return false;
}

function describe(msg: Message): string {
    const meta = msg.metadata || {};
    const who = msg.role === 'assistant' ? '你发给 TA 的' : 'TA 发给你的';
    switch (msg.type) {
        case 'transfer':
            return `- 转账 ¥${meta.amount ?? ''}（${who}）：还没处理`;
        case 'couple_space_invite':
            return `- 情侣空间邀请（${who}）：还没回应`;
        case 'gift':
            return `- 礼物「${meta.itemName || meta.name || meta.content || ''}」（${who}）：还没回应`;
        case 'music_card':
            return `- 一起听邀请（${meta.song?.title || ''}）（${who}）：还没回应`;
        default:
            return '';
    }
}

/** 生成「未处理卡片」注入块；没有待处理卡时返回空串。 */
export function buildPendingCardsInjection(messages: Message[]): string {
    const recent = (messages || []).slice(-30);
    const pending = recent.filter(m => isPendingCard(m, recent)).slice(-6);
    if (!pending.length) return '';

    const lines = pending.map(describe).filter(Boolean);
    if (!lines.length) return '';

    return [
        '=== 还没被点开的卡片 · 别当成没发生过 ===',
        ...lines,
        '- 你自己发出去的东西，你知道它已经发了。别当成没发过又发一遍。',
        '- 对方还没点开，多半是还没顾上，不是拒绝。你可以自然提起，也可以不提，但不要重复发卡。',
        '- TA 发你的待处理转账 / 邀请，要用对应的回应动作表态，别装作没看见；你自己发的卡和对方发你的邀请除外。',
    ].join('\n');
}
