/**
 * utils/online/roomProtocol.ts
 * 联机群聊 · 房间协议层（纯数据 / 零副作用 / 可单测）
 *
 * 设计原则（与总纲评审一致）：
 *  1. 协议层与传输层解耦：本文件只定义"事件长什么样"，怎么送出去是 relayTransport 的事。
 *     将来把中继换成 WebRTC，本文件一行不用改。
 *  2. 只传消息与状态，绝不传 Prompt / 人设全文 / 记忆库。
 *  3. 每个事件自带 uuid + from(deviceId)，权限校验（谁能改谁能撤）只认 from。
 *
 * 事件序号 seq 由服务端统一分配（单调递增），客户端展示顺序一律以 seq 为准，
 * 不用客户端时间戳排序 —— 两台设备的时钟一定会有偏差。
 */

export const ROOM_PROTOCOL_VERSION = 1;

// ─── 房间码 ──────────────────────────────────────────────

/** Crockford base32：剔除了 I / L / O / U，避免抄错和视觉混淆 */
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const ROOM_CODE_LEN = 6;

/** 生成房间码（rng 可注入，便于测试） */
export function makeRoomCode(len: number = ROOM_CODE_LEN, rng: () => number = Math.random): string {
    let out = '';
    for (let i = 0; i < len; i++) out += CODE_ALPHABET[Math.floor(rng() * CODE_ALPHABET.length)];
    return out;
}

/**
 * 归一化用户手输的房间码：大写、剔除空格与连字符、纠正易混字符（I/L → 1，O → 0）。
 * 用户抄房间码时最容易犯的就是这两个错。
 */
export function normalizeRoomCode(raw: string): string {
    return (raw || '')
        .toUpperCase()
        .replace(/[\s-]/g, '')
        .replace(/I|L/g, '1')
        .replace(/O/g, '0');
}

export function isValidRoomCode(raw: string): boolean {
    const code = normalizeRoomCode(raw);
    return code.length === ROOM_CODE_LEN && [...code].every(ch => CODE_ALPHABET.includes(ch));
}

// ─── 成员与消息 ──────────────────────────────────────────

export type RoomRole = 'host' | 'admin' | 'member';
export type RoomPresence = 'online' | 'offline';

/** 一个账号带来的角色（只同步"最小名片"：够对方渲染气泡和称呼即可） */
export interface RoomCharCard {
    id: string;
    name: string;
    avatar?: string;
    /** 一句话人设摘要（对方角色要在群里跟它对话时需要的最低信息，不是完整人设） */
    bio?: string;
    ownerDevice: string;
}

/** 房间里的一名真人成员（一个设备 = 一名真人） */
export interface RoomMember {
    deviceId: string;
    userName: string;
    /** 头衔：群主 / 管理员 / 群宠……自由文本，气泡上高亮显示 */
    title?: string;
    role: RoomRole;
    avatar?: string;
    /** 该成员带来的角色 */
    chars: RoomCharCard[];
    presence: RoomPresence;
    lastSeenAt: number;
}

export type RoomMessageType = 'text' | 'image' | 'emoji' | 'transfer' | 'system';
export type RoomAuthorKind = 'localUser' | 'remoteUser' | 'char';

/** 同步用的消息信封（与本地 Message 的映射在集成层做，这里只保证跨设备可识别） */
export interface RoomMessage {
    uuid: string;
    seq: number;
    originDevice: string;
    authorKind: RoomAuthorKind;
    /** 真人发言 = deviceId；角色发言 = charId */
    authorId: string;
    authorName: string;
    type: RoomMessageType;
    content: string;
    at: number;
    /** 引用回复：指向被引用消息的 uuid */
    replyToUuid?: string;
    /**
     * 耳语（跨设备悄悄话）：只允许目标设备渲染/落库，其余设备收到即丢弃。
     * 注意走的是房间广播（协议无定向投递），保密依赖客户端过滤 + 明文中继前提已知。
     */
    whisperTo?: string;
    /** @ 到谁：charId 与 deviceId 混排 */
    mentions?: string[];
}

// ─── 事件 ────────────────────────────────────────────────

export type RoomEventType =
    | 'HELLO'
    | 'MSG'
    | 'TYPING'
    | 'PRESENCE'
    | 'GEN_REQ'
    | 'MSG_UPDATE'
    | 'MSG_RECALL'
    | 'PROFILE_UPDATE'
    | 'SYNC_REQ'
    | 'KICK';

interface RoomEventBase {
    /** 协议版本 */
    v: number;
    /** 事件 id（uuid） */
    id: string;
    type: RoomEventType;
    roomId: string;
    /** 发起设备 */
    from: string;
    /** 定向事件的接收设备；缺省 = 广播给房间所有人 */
    to?: string;
    /** 客户端时间戳，仅用于展示 */
    at: number;
}

/** 入房握手：带上自己的成员名片，对方据此把 charId 映射成"某某的角色" */
export interface HelloEvent extends RoomEventBase { type: 'HELLO'; member: RoomMember }
export interface MsgEvent extends RoomEventBase { type: 'MSG'; message: RoomMessage }
export interface TypingEvent extends RoomEventBase { type: 'TYPING'; authorId: string; on: boolean }
export interface PresenceEvent extends RoomEventBase { type: 'PRESENCE'; deviceId: string; presence: RoomPresence }
/** 请求某角色发言：只有其归属设备会处理（角色发言权 100% 归归属设备） */
export interface GenReqEvent extends RoomEventBase {
    type: 'GEN_REQ';
    targetCharId: string;
    ownerDevice: string;
    /** 触发原因，用于归属设备侧的日志与提示 */
    reason: 'mention' | 'name-in-text' | 'auto';
    /** 触发时房间最近的上下文（尾若干条），让归属设备不必先同步全量历史 */
    context?: RoomMessage[];
}
export interface MsgUpdateEvent extends RoomEventBase { type: 'MSG_UPDATE'; uuid: string; content: string }
export interface MsgRecallEvent extends RoomEventBase { type: 'MSG_RECALL'; uuid: string }
export interface ProfileUpdateEvent extends RoomEventBase { type: 'PROFILE_UPDATE'; patch: Partial<Pick<RoomMember, 'userName' | 'avatar' | 'title' | 'chars'>> }
/** 房主移除成员：target 设备收到后清空本地房间状态并退回大厅 */
export interface KickEvent extends RoomEventBase { type: 'KICK'; target: string; targetName?: string }
/** 断线追赶：按 seq 而不是时间戳（时钟有偏差） */
export interface SyncReqEvent extends RoomEventBase { type: 'SYNC_REQ'; lastSeq: number }

export type RoomEvent =
    | HelloEvent | MsgEvent | TypingEvent | PresenceEvent
    | GenReqEvent | MsgUpdateEvent | MsgRecallEvent | ProfileUpdateEvent | SyncReqEvent
    | KickEvent;

// ─── 构造与校验 ──────────────────────────────────────────

export function makeEventId(rng: () => number = Math.random): string {
    const g = (globalThis as any).crypto;
    if (typeof g?.randomUUID === 'function') return g.randomUUID();
    return `ev-${Date.now().toString(36)}-${Math.floor(rng() * 1e9).toString(36)}`;
}

export function makeMessageUuid(rng: () => number = Math.random): string {
    return makeEventId(rng);
}

/** 组装一条基础事件（type 由调用方补充具体字段） */
export function makeEventBase<T extends RoomEventType>(
    type: T,
    roomId: string,
    from: string,
    to?: string,
): Omit<RoomEventBase, 'type'> & { type: T } {
    return {
        v: ROOM_PROTOCOL_VERSION,
        id: makeEventId(),
        type,
        roomId,
        from,
        ...(to ? { to } : {}),
        at: Date.now(),
    };
}

interface RawEventLike {
    v?: unknown; id?: unknown; type?: unknown; roomId?: unknown; from?: unknown;
    to?: unknown; at?: unknown; [k: string]: unknown;
}

const VALID_TYPES: RoomEventType[] = [
    'HELLO', 'MSG', 'TYPING', 'PRESENCE', 'GEN_REQ',
    'MSG_UPDATE', 'MSG_RECALL', 'PROFILE_UPDATE', 'SYNC_REQ', 'KICK',
];

/**
 * 校验并归一化一条来自网络的事件。**对端与中继都不可信**：
 * 字段缺失、类型不对、版本不认识 → 一律返回 null 丢弃，绝不抛异常打断轮询。
 */
export function parseRoomEvent(raw: unknown): RoomEvent | null {
    if (!raw || typeof raw !== 'object') return null;
    const e = raw as RawEventLike;
    if (typeof e.id !== 'string' || !e.id) return null;
    if (typeof e.roomId !== 'string' || !e.roomId) return null;
    if (typeof e.from !== 'string' || !e.from) return null;
    if (typeof e.type !== 'string' || !VALID_TYPES.includes(e.type as RoomEventType)) return null;

    // 缺版本号的事件按当前协议版本对待（只有自家客户端会缺，宽松一点更利于兼容）；
    // 但**更高**的版本一律丢弃 —— 宁可不显示，也不要误解未来字段的含义。
    const v = typeof e.v === 'number' ? e.v : ROOM_PROTOCOL_VERSION;
    if (v > ROOM_PROTOCOL_VERSION) return null;

    const at = typeof e.at === 'number' && Number.isFinite(e.at) ? e.at : Date.now();
    const base = { v, id: e.id, type: e.type as RoomEventType, roomId: e.roomId, from: e.from, at, to: typeof e.to === 'string' ? e.to : undefined };

    switch (e.type as RoomEventType) {
        case 'MSG': {
            const m = e.message as RoomMessage | undefined;
            if (!m || typeof m.uuid !== 'string' || typeof m.content !== 'string') return null;
            if (typeof m.authorId !== 'string') return null;
            if (m.whisperTo !== undefined && typeof m.whisperTo !== 'string') return null;
            return { ...base, type: 'MSG', message: m } as MsgEvent;
        }
        case 'HELLO': {
            const member = e.member as RoomMember | undefined;
            if (!member || typeof member.deviceId !== 'string') return null;
            return { ...base, type: 'HELLO', member } as HelloEvent;
        }
        case 'TYPING':
            if (typeof e.authorId !== 'string' || typeof e.on !== 'boolean') return null;
            return { ...base, type: 'TYPING', authorId: e.authorId, on: e.on } as TypingEvent;
        case 'KICK':
            if (typeof e.target !== 'string' || !e.target) return null;
            return { ...base, type: 'KICK', target: e.target, targetName: typeof e.targetName === 'string' ? e.targetName : undefined } as KickEvent;
        case 'PRESENCE':
            if (typeof e.deviceId !== 'string') return null;
            if (e.presence !== 'online' && e.presence !== 'offline') return null;
            return { ...base, type: 'PRESENCE', deviceId: e.deviceId, presence: e.presence } as PresenceEvent;
        case 'GEN_REQ':
            if (typeof e.targetCharId !== 'string' || typeof e.ownerDevice !== 'string') return null;
            return {
                ...base, type: 'GEN_REQ',
                targetCharId: e.targetCharId,
                ownerDevice: e.ownerDevice,
                reason: (e.reason as GenReqEvent['reason']) || 'mention',
                context: Array.isArray(e.context) ? (e.context as RoomMessage[]) : undefined,
            } as GenReqEvent;
        case 'MSG_UPDATE':
            if (typeof e.uuid !== 'string' || typeof e.content !== 'string') return null;
            return { ...base, type: 'MSG_UPDATE', uuid: e.uuid, content: e.content } as MsgUpdateEvent;
        case 'MSG_RECALL':
            if (typeof e.uuid !== 'string') return null;
            return { ...base, type: 'MSG_RECALL', uuid: e.uuid } as MsgRecallEvent;
        case 'PROFILE_UPDATE':
            if (!e.patch || typeof e.patch !== 'object') return null;
            return { ...base, type: 'PROFILE_UPDATE', patch: e.patch as ProfileUpdateEvent['patch'] } as ProfileUpdateEvent;
        case 'SYNC_REQ':
            if (typeof e.lastSeq !== 'number') return null;
            return { ...base, type: 'SYNC_REQ', lastSeq: e.lastSeq } as SyncReqEvent;
        default:
            return null;
    }
}

// ─── 权限与顺序 ──────────────────────────────────────────

/**
 * 谁能改/撤这条消息？—— 只有生成它的那台设备。
 * 「谁生成，谁才有权改和撤」是跨设备安全的唯一铁律：B 不能撤回 A 角色的消息，
 * A 也不能编辑 B 发的话。
 */
export function canAuthorUpdateMessage(message: RoomMessage, deviceId: string): boolean {
    return !!deviceId && message.originDevice === deviceId;
}

/**
 * 消息按 seq 升序排列。
 * 注意 seq 可能是 0（房间第一条消息），**不能**用 `seq || MAX` 判空 —— 那会把 0 排到队尾。
 */
export function sortBySeq<T extends { seq: number }>(items: T[]): T[] {
    return [...items].sort((a, b) => {
        const sa = Number.isFinite(a.seq) ? a.seq : Number.MAX_SAFE_INTEGER;
        const sb = Number.isFinite(b.seq) ? b.seq : Number.MAX_SAFE_INTEGER;
        return sa - sb;
    });
}

/**
 * 一条新消息是否在 @ 我带来的某个角色 —— 归属设备据此决定要不要生成。
 * 只在归属设备上调用，别人无权替它决定。
 */
export function mentionsMyChar(message: RoomMessage, myCharIds: string[]): string | null {
    const mentions = message.mentions || [];
    return mentions.find(id => myCharIds.includes(id)) || null;
}

/** 文本里是否出现了我某个角色的名字（被动 Call 的判定输入） */
export function findsMyCharName(text: string, myChars: { id: string; name: string }[]): string | null {
    const t = text || '';
    for (const c of myChars) {
        if (c.name && t.includes(c.name)) return c.id;
    }
    return null;
}
