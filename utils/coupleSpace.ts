/**
 * 情侣空间（couple space）逻辑层。数据层 + 邀请卡 + 建立结果卡 + 悄悄话。
 *
 * 定位：不做独立 App——从聊天加号面板进；双方都能发「情侣空间邀请卡」，
 * 对方收下即建立。倒计时 / 悄悄话墙 / 礼物架 / 偏好档案都挂在这个空间里。
 *
 * 约定：
 *  - 邀请卡 content 只写**一句短提示**（角色经 normalizeMessageContent 读得到），
 *    卡片上的长文案全部走常量 / metadata，不再把大段散文注进角色上下文诱发复述。
 *  - 邀请卡三态：pending / accepted / rejected。回应后**就地改状态**，
 *    再另落一张 couple_space_result 结果卡（不是长文本气泡）。
 *  - 表态两条线：AI 用 [[ACTION:COUPLE_ACCEPT]] / [[ACTION:COUPLE_REJECT]]；
 *    用户侧留手动兜底。两条线共用 respondToCoupleInvite，避免状态分叉。
 *  - 悄悄话一条数据两处呈现：聊天 couple_whisper 卡（可翻旧账）+ 空间悄悄话墙（同源）。
 */

import type { CoupleSpace, CplWhisper, Message } from '../types';
import { openDB, DB } from './db';

const STORE_COUPLE_SPACES = 'couple_spaces';

/** 婉拒后角色主动重发邀请的冷却期（3 天）。 */
export const COUPLE_REINVITE_COOLDOWN_MS = 3 * 86_400_000;

export type CplInviteStatus = 'pending' | 'accepted' | 'rejected';
export type CplDecision = 'accepted' | 'rejected';

/** 邀请卡 metadata.invite。status 是新增字段；旧数据只有 accepted，读取时兜底。 */
export interface CplInviteMeta {
    from: 'user' | 'char';
    senderName: string;
    accepted: boolean;
    status?: CplInviteStatus;
    createdAt: number;
    respondedAt?: number;
    respondedBy?: 'user' | 'char';
}

/** 结果卡 metadata.coupleResult。 */
export interface CplResultMeta {
    kind: CplDecision;
    /** 谁做的表态（AI 角色 / 用户手动兜底） */
    by: 'user' | 'char';
    charName: string;
    userName: string;
    invitedBy: 'user' | 'char';
    at: number;
    dateLabel: string;
}

/** 兼容旧邀请卡：没有 status 时按 accepted 推。 */
export const inviteStatusOf = (inv: Partial<CplInviteMeta> | undefined): CplInviteStatus =>
    inv?.status || (inv?.accepted ? 'accepted' : 'pending');

const emptySpace = (charId: string): CoupleSpace => ({
    charId,
    established: false,
    countdowns: [], whispers: [], gifts: [],
    prefs: { char: [], user: [] },
    updatedAt: Date.now(),
});

export async function getCoupleSpace(charId: string): Promise<CoupleSpace> {
    try {
        const db = await openDB();
        return await new Promise<CoupleSpace>((resolve) => {
            const req = db.transaction(STORE_COUPLE_SPACES, 'readonly').objectStore(STORE_COUPLE_SPACES).get(charId);
            req.onsuccess = () => resolve((req.result as CoupleSpace) || emptySpace(charId));
            req.onerror = () => resolve(emptySpace(charId));
        });
    } catch { return emptySpace(charId); }
}

export async function saveCoupleSpace(space: CoupleSpace): Promise<void> {
    const db = await openDB();
    const tx = db.transaction(STORE_COUPLE_SPACES, 'readwrite');
    tx.objectStore(STORE_COUPLE_SPACES).put({ ...space, updatedAt: Date.now() });
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || new Error('saveCoupleSpace aborted'));
    });
}

// ── 卡片文案（只给 UI 读，绝不进角色上下文） ──

export const COUPLE_CARD_TEXT = {
    inviteEyebrow: '情侣空间 · 邀请',
    inviteTitle: '想和你有一个小空间',
    inviteLine: '把值得记住的日子，放进只属于你们俩的地方。',
    acceptedTitle: '小空间建立啦',
    rejectedTitle: '这次先等等',
    openLabel: '去看看小空间',
} as const;

/** 邀请语（content）：一句短提示 + 明确动作，别把大段散文注进角色上下文。 */
export const coupleInviteText = (fromName: string, toName: string): string =>
    `[系统提示：${fromName} 邀请${toName}一起建立「情侣空间」，这份邀请还等你回应。想收下就单独输出 [[ACTION:COUPLE_ACCEPT]]，想婉拒就输出 [[ACTION:COUPLE_REJECT]]；这时不要输出 [[ACTION:COUPLE_INVITE]]，也不要另发邀请卡。]`;

/** 结果卡 content：状态记录，明确告诉角色别复述。 */
export const coupleResultText = (kind: CplDecision, actorName: string): string =>
    kind === 'accepted'
        ? `[系统提示：${actorName} 收下了情侣空间邀请，你们的小空间已建立。这是状态记录，不要在回复里复述它。]`
        : `[系统提示：${actorName} 婉拒了这次情侣空间邀请，空间还没建立。这是状态记录，不要在回复里复述它。]`;

/** 邀请卡 metadata（发送方调用）。 */
export const buildInviteMeta = (from: 'user' | 'char', senderName: string) => ({
    invite: {
        from, senderName, accepted: false,
        status: 'pending' as CplInviteStatus,
        createdAt: Date.now(),
    } as CplInviteMeta,
});

/** 发卡后把「待回应」写进空间（轻量状态，buildCoupleSpaceBlock 用，避免每次扫全表消息）。 */
export async function markInvitePending(
    charId: string, msgId: number, from: 'user' | 'char', senderName: string,
): Promise<void> {
    const space = await getCoupleSpace(charId);
    space.pendingInvite = { msgId, from, senderName, createdAt: Date.now() };
    await saveCoupleSpace(space);
}

/** 旧数据兼容：老版本发的邀请卡没写 space.pendingInvite，扫一遍消息兜底。 */
export async function findLegacyPendingInvite(charId: string): Promise<Message | null> {
    try {
        const list = await DB.getMessagesByCharId(charId, true);
        const cards = list
            .filter((m) => m.type === 'couple_space_invite' && m.metadata?.invite)
            .filter((m) => inviteStatusOf(m.metadata.invite as CplInviteMeta) === 'pending')
            .sort((a, b) => (b.id || 0) - (a.id || 0));
        return cards[0] || null;
    } catch { return null; }
}

/** 取出当前待回应的邀请卡（AI 表态链路用）；旧卡没登记时回退到扫表。 */
export async function findPendingInviteMessage(charId: string): Promise<Message | null> {
    try {
        const space = await getCoupleSpace(charId);
        const p = space.pendingInvite;
        if (p) {
            const m = await DB.getMessageById(p.msgId);
            if (m && m.charId === charId && m.type === 'couple_space_invite'
                && inviteStatusOf(m.metadata?.invite as CplInviteMeta | undefined) === 'pending') return m;
        }
        return await findLegacyPendingInvite(charId);
    } catch { return null; }
}

/**
 * 统一收口一次邀请表态：改邀请卡状态 → 更新空间（接受才建立）→ 落一张精简结果卡。
 * AI 链路与用户手动兜底都走这里，保证不会出现「一边建了空间、一边还挂着待回应」。
 */
export async function respondToCoupleInvite(params: {
    charId: string;
    charName: string;
    userName: string;
    decision: CplDecision;
    by: 'user' | 'char';
    /** 手动兜底时直接把卡片传进来；AI 链路留空，由 pendingInvite 反查。 */
    invite?: Message;
}): Promise<{ ok: boolean; reason?: 'no_invite' | 'already' | 'established' }> {
    const { charId, charName, userName, decision, by } = params;
    const invite = params.invite || await findPendingInviteMessage(charId);
    if (!invite) return { ok: false, reason: 'no_invite' };
    const inv = invite.metadata?.invite as CplInviteMeta | undefined;
    if (!inv) return { ok: false, reason: 'no_invite' };
    if (inviteStatusOf(inv) !== 'pending') return { ok: false, reason: 'already' };

    const space = await getCoupleSpace(charId);
    if (decision === 'accepted' && space.established) return { ok: false, reason: 'established' };

    // 1) 邀请卡就地变状态（旧长文 content 保持不动，只改 metadata）
    await DB.updateMessageMetadata(invite.id, (prev: any) => ({
        ...prev,
        invite: {
            ...inv,
            accepted: decision === 'accepted',
            status: decision,
            respondedAt: Date.now(),
            respondedBy: by,
        },
    }));

    // 2) 空间状态
    space.pendingInvite = undefined;
    if (decision === 'accepted') {
        space.established = true;
        space.establishedAt = Date.now();
        space.invitedBy = inv.from === 'char' ? 'char' : 'user';
    } else {
        space.lastDeclinedAt = Date.now();
    }
    await saveCoupleSpace(space);

    // 3) 精简结果卡（3 行信息，不是仪式长文气泡）
    const actor = by === 'char' ? charName : userName;
    const d = new Date();
    const dateLabel = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
    const resultMeta: CplResultMeta = {
        kind: decision, by, charName, userName,
        invitedBy: inv.from === 'char' ? 'char' : 'user',
        at: Date.now(), dateLabel,
    };
    await DB.saveMessage({
        charId, role: 'assistant', type: 'couple_space_result',
        content: coupleResultText(decision, actor),
        metadata: { coupleResult: resultMeta },
    } as never);

    return { ok: true };
}

// ── 悄悄话 ──

/** 把一条悄悄话写进空间（墙），msgId 关联聊天卡片。 */
export async function addWhisper(charId: string, text: string, from: 'user' | 'char', msgId?: number): Promise<CplWhisper> {
    const space = await getCoupleSpace(charId);
    const w: CplWhisper = { id: `cw_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, from, text, createdAt: Date.now(), msgId };
    space.whispers.push(w);
    await saveCoupleSpace(space);
    return w;
}

/** 悄悄话卡正文（角色读得到）。 */
export const whisperText = (fromName: string, text: string): string =>
    `${fromName} 塞给你一张小纸条：\n\n${text}\n\n—— 悄悄话 · 只有你们俩知道`;

// ── 空间知情注入（挂 getTodayInjectables，主聊/主动消息/信箱全链路共享） ──

const dayMs = 86_400_000;

/** 下一次到来的日期（annual 每年循环；once 到期即止）。 */
function nextOccurrenceOf(dateKey: string, recurring: 'annual' | 'once' | undefined, now = new Date()): { date: Date; passed: boolean } {
    const [y, m, d] = dateKey.split('-').map(Number);
    if (recurring === 'annual') {
        let target = new Date(y, m - 1, d);
        const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        if (target.getTime() < today0.getTime()) target = new Date(now.getFullYear() + 1, m - 1, d);
        return { date: target, passed: false };
    }
    const target = new Date(y, m - 1, d);
    const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return { date: target, passed: target.getTime() < today0.getTime() };
}

/**
 * 情侣空间知情块：只注结构化事实——
 * 未建立时的「待回应邀请 / 婉拒冷却」、临近倒计时、24h 内的悄悄话、双方偏好、随身礼物。
 * 不注任何长文；没有空间或没有临近事项时返回空串。
 */
export async function buildCoupleSpaceBlock(charId: string): Promise<string> {
    try {
        const space = await getCoupleSpace(charId);
        if (!space.established) {
            const p = space.pendingInvite;
            if (p?.from === 'user') {
                return `【情侣空间】${p.senderName} 给你发来一份情侣空间邀请，还没回应。想收下就在回复里单独输出 [[ACTION:COUPLE_ACCEPT]]，想婉拒就输出 [[ACTION:COUPLE_REJECT]]；这时不要输出 [[ACTION:COUPLE_INVITE]]，也不要另发邀请卡。`;
            }
            if (p?.from === 'char') {
                return `【情侣空间】你已经发过一份「情侣空间」邀请卡，正等对方收下，别重复发。`;
            }
            if (space.lastDeclinedAt && Date.now() - space.lastDeclinedAt < COUPLE_REINVITE_COOLDOWN_MS) {
                return `【情侣空间】对方刚婉拒过建立小空间，最近别再主动提这件事，也别重新发邀请卡。`;
            }
            return '';
        }
        const parts: string[] = [];

        for (const cd of space.countdowns) {
            const { date, passed } = nextOccurrenceOf(cd.targetDate, cd.recurring);
            if (passed) continue;
            const left = Math.round((date.getTime() - new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime()) / dayMs);
            if (left === 0) parts.push(`「${cd.title}」就是今天`);
            else if (left === 1) parts.push(`明天就是「${cd.title}」了`);
            else if (left <= 3) parts.push(`还有 ${left} 天就到「${cd.title}」`);
        }

        const fresh = space.whispers.filter((w) => Date.now() - w.createdAt < 12 * 3_600_000);
        if (fresh.length) {
            const last = fresh[fresh.length - 1];
            parts.push(last.from === 'user'
                ? `你刚收到一张悄悄话纸条：「${last.text.slice(0, 60)}」（还没正经回应过它）`
                : `你刚塞过一张悄悄话纸条：「${last.text.slice(0, 60)}」`);
        }

        if (space.prefs.user.length) parts.push(`你记住的 TA 的偏好：${space.prefs.user.join('、')}`);
        if (space.prefs.char.length) parts.push(`你自己的偏好：${space.prefs.char.join('、')}`);

        const carried = space.gifts.filter((g) => g.carried === 'on_person' || g.oftenSeen).slice(-3);
        if (carried.length) {
            parts.push(carried.map((g) =>
                `${g.from === 'char' ? `你送出去的「${g.name}」` : `你收到的「${g.name}」`}被${g.carried === 'on_person' ? '随身带着' : '经常看'}`
            ).join('；'));
        }

        if (!parts.length) return '';
        return `【情侣空间】${parts.join('；')}。`;
    } catch { return ''; }
}
