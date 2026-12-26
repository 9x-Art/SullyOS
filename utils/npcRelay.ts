/**
 * 关系网 NPC 聊天 · 「由 ta 告知 char」
 *
 * 用户在关系网 NPC 的 1:1 聊天（ContactChatView）里点「让 ta 告知 char」后：
 * 把这段对话摘要交给 NPC，让 NPC 主动去找机主（char）聊这件事——
 * 生成一段 NPC ↔ char 的对话记录落进查手机 phoneState.records（type 'chat'），
 * 并同步一张 phone_card 进机主主聊（与查手机侧 handleNpcConversation 同一套落库格式）。
 *
 * 逻辑对齐 apps/CheckPhone.tsx 的 handleNpcConversation（2026-11-07 抽成共享 util，
 * 供神经链接·关系网入口复用；两边产物完全一致，可互相续写）。
 */
import { CharacterProfile, UserProfile, APIConfig } from '../types';
import { DB } from './db';
import { runNpcConversation, appendLearned, normName } from './relationshipChat';
import { buildContactNearState } from './relationshipAccounts';
import type { ContactLike } from './contactChat';

/** 与 CheckPhone 本地版同口径：续写时间感（隔多久再聊） */
const gapHintOf = (ts?: number): string => {
    if (!ts) return '';
    const mins = Math.floor((Date.now() - ts) / 60000);
    if (mins < 1) return '（你们刚刚才聊过，紧接着上一段继续）';
    if (mins < 60) return `（上次聊天是 ${mins} 分钟前，自然衔接）`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `（上次聊天是 ${hours} 小时前，自然衔接，别当没聊过）`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `（上次聊天是 ${days} 天前，可以先寒暄一句再进正题）`;
    return '（上次聊天已经是很久以前了，像久别重逢那样自然开口）';
};

export interface RelayNpcTellCharInput {
    /** 机主（关系网/查手机属于谁） */
    owner: CharacterProfile;
    /** NPC（查手机联系人或关系网条目，最小形状） */
    contact: ContactLike;
    /** 用户与 NPC 聊天的对话摘要（summarizeForRelay 的产物） */
    summary: string;
    user: UserProfile;
    api: APIConfig;
    /**
     * 更新角色（写 phoneState.records / contacts.learned）。
     * 签名对齐 OSContext.updateCharacter：(cur) => next。
     */
    update: (charId: string, fn: (cur: CharacterProfile) => CharacterProfile) => void;
}

export async function relayNpcTellChar(input: RelayNpcTellCharInput): Promise<void> {
    const { owner, contact, summary, user, api, update } = input;
    const existing = (owner.phoneState?.records || []).find(
        r => r.type === 'chat' && (r.contactId === contact.id || normName(r.title) === normName(contact.name)),
    );
    const { detail, learnedNew } = await runNpcConversation({
        host: owner, user, api: api as any,
        npcName: contact.name, identity: contact.identity, note: contact.note,
        learned: contact.learned, rounds: 4, existingDetail: existing?.detail,
        // 这个 NPC 若在关系网里，对话映射近况
        nearState: buildContactNearState(owner.relationshipAccounts || [], contact.name),
        // 用户刚和 NPC 私聊过的事，交给 NPC 主动告知机主
        relayContext: summary,
        gapHint: existing ? gapHintOf(existing.timestamp) : '',
    });
    if (!detail.trim()) throw new Error('对方没有回应');
    const now = Date.now();
    // 同步到私聊：落一张 phone_card（与查手机侧同格式；续写先删旧卡避免越堆越多）
    const pushToChat = owner.phoneState?.sendToChat !== false;
    let msgId: number | undefined;
    if (pushToChat) {
        if (existing?.systemMessageId) await DB.deleteMessage(existing.systemMessageId);
        msgId = await DB.saveMessage({
            charId: owner.id, role: 'assistant', type: 'phone_card',
            content: `[你手机的聊天软件] 你和「${contact.name}」的对话：${detail.replace(/\n/g, ' ')}`,
            metadata: { phoneCard: { app: '聊天软件', kind: 'chat', title: contact.name, detail } },
        } as any);
    }
    update(owner.id, (cur) => {
        const recs = cur.phoneState?.records || [];
        const next = existing
            ? recs.map(r => r.id === existing.id ? { ...r, detail, timestamp: now, systemMessageId: msgId ?? r.systemMessageId } : r)
            : [...recs, { id: `rec-${now}-${Math.random()}`, type: 'chat', title: contact.name, detail, timestamp: now, contactId: contact.id, systemMessageId: msgId }];
        // 这次脑补出的新设定累积进 NPC 的「了解」，保持下次一致
        const contactsNext = learnedNew
            ? (cur.phoneState?.contacts || []).map(c => c.id === contact.id ? { ...c, learned: appendLearned(c.learned, learnedNew) } : c)
            : cur.phoneState?.contacts;
        return { ...cur, phoneState: { ...cur.phoneState, records: next, ...(contactsNext ? { contacts: contactsNext } : {}) } };
    });
}
