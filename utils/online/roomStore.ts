/**
 * utils/online/roomStore.ts
 * 联机群聊 · 本地房间状态仓库（UI / 传输层 / 群聊集成 共享的单一事实来源）。
 *
 * 为什么是模块单例 + 订阅：房间状态要在"房间 UI 之外"被传输层（轮询回调）和
 * 群聊集成层读写，同时面板要实时渲染。（模块单例 + 订阅 + localStorage 镜像的
 * 模式曾参考已下线的文字麻将 store；该玩法已删，本仓库独立维护，勿再回指旧路径。）
 *
 * 本仓库**只存运行时状态**（成员表、待发队列、输入中、seq 水位）。
 * 真正的聊天记录仍走 utils/db（IndexedDB），房间消息在集成层落库，
 * 这里保留最近若干条作为"内存镜像"，避免每次渲染都查库。
 */
import { useEffect, useState } from 'react';
import type { RoomEvent, RoomMember, RoomMessage, RoomPresence, RoomRole } from './roomProtocol';
import { sortBySeq } from './roomProtocol';

// ─── 匿名身份 ─────────────────────────────────────────────

const DEVICE_KEY = 'sully_online_device_v1';

/**
 * 本机联机身份：一个随机 deviceId，无登录无 PII（与彼方虚拟邮局的匿名模式一致）。
 * 它决定"我寄出的/我发的"归属，也是权限校验里唯一认的凭据。
 */
export function getOnlineDeviceId(): string {
    try {
        let id = localStorage.getItem(DEVICE_KEY);
        if (!id) {
            id = (globalThis.crypto?.randomUUID?.() || `dev-${Date.now()}-${Math.random().toString(36).slice(2)}`);
            localStorage.setItem(DEVICE_KEY, id);
        }
        return id;
    } catch {
        return 'dev-anonymous';
    }
}

/** 调试/测试用：重置本机联机身份 */
export function resetOnlineDeviceId(): void {
    try { localStorage.removeItem(DEVICE_KEY); } catch { /* ignore */ }
}

// ─── 快照 ────────────────────────────────────────────────

export interface RoomInfo {
    roomId: string;
    hostDeviceId: string;
    myDeviceId: string;
    role: RoomRole;
    /** 房间名（默认取房主昵称 + 的群聊） */
    title?: string;
    createdAt: number;
}

/** 我请求了别人家角色的发言，正在等对方设备生成 */
export interface PendingGen {
    /** 对应 GEN_REQ 事件的 id */
    requestId: string;
    targetCharId: string;
    askedAt: number;
}

export interface RoomSnapshot {
    room: RoomInfo | null;
    members: RoomMember[];
    /** 内存镜像：最近若干条房间消息（按 seq 升序） */
    messages: RoomMessage[];
    /** 已同步到的最大 seq（断线追赶的水位） */
    lastSeq: number;
    /** 待发送队列（离线时排队，连上后按序补发） */
    outbox: RoomEvent[];
    /** authorId -> 输入中状态到期时间戳 */
    typing: Record<string, number>;
    pendingGen: PendingGen[];
}

/** 内存镜像的消息条数上限（历史全文在 IndexedDB，这里只做渲染缓存） */
const MESSAGE_MIRROR_CAP = 500;
/** 输入中状态存活时长 */
export const TYPING_TTL_MS = 8000;

const LS_KEY = 'sully_room_state_v1';

const EMPTY: RoomSnapshot = {
    room: null,
    members: [],
    messages: [],
    lastSeq: 0,
    outbox: [],
    typing: {},
    pendingGen: [],
};

function loadSnap(): RoomSnapshot {
    try {
        const raw = localStorage.getItem(LS_KEY);
        if (!raw) return { ...EMPTY };
        const parsed = JSON.parse(raw) as RoomSnapshot;
        // 只有"房间还在"才恢复；输入中状态是易失的，不恢复
        if (parsed && parsed.room && typeof parsed.room.roomId === 'string') {
            return { ...EMPTY, ...parsed, typing: {}, outbox: parsed.outbox || [] };
        }
    } catch { /* 损坏就当没存过 */ }
    return { ...EMPTY };
}

let snap: RoomSnapshot = loadSnap();
const listeners = new Set<(s: RoomSnapshot) => void>();

function persist() {
    try {
        // 输入中状态是易失的（重开后必然过期），不入库，免得重开 App 还残留"正在输入"
        const { typing: _typing, ...rest } = snap;
        localStorage.setItem(LS_KEY, JSON.stringify({ ...rest, typing: {} }));
    } catch { /* 存储满就算了 */ }
}

function emit() {
    persist();
    const snapshot = { ...snap };
    listeners.forEach(l => l(snapshot));
}

export const roomStore = {
    get: (): RoomSnapshot => snap,

    set(patch: Partial<RoomSnapshot>): void {
        snap = { ...snap, ...patch };
        emit();
    },

    /** 退出/解散房间：清空全部运行时状态 */
    clear(): void {
        snap = { ...EMPTY, members: [], messages: [], outbox: [], typing: {}, pendingGen: [] };
        emit();
    },

    subscribe(l: (s: RoomSnapshot) => void): () => void {
        listeners.add(l);
        return () => { listeners.delete(l); };
    },

    // ── 房间与成员 ──

    /** 建房/入房成功后落状态 */
    openRoom(room: RoomInfo, members: RoomMember[], lastSeq = 0): void {
        snap = { ...snap, room, members, lastSeq, typing: {}, outbox: [] };
        emit();
    },

    upsertMember(member: RoomMember): void {
        const members = [...snap.members];
        const i = members.findIndex(m => m.deviceId === member.deviceId);
        if (i === -1) members.push(member);
        else members[i] = { ...members[i], ...member };
        snap = { ...snap, members };
        emit();
    },

    /** 合并服务端/对端给的成员表（以对方给的信息覆盖，保留本地未知成员） */
    mergeMembers(incoming: RoomMember[]): void {
        if (!incoming?.length) return;
        const map = new Map(snap.members.map(m => [m.deviceId, m]));
        for (const m of incoming) {
            if (!m || typeof m.deviceId !== 'string') continue;
            map.set(m.deviceId, { ...(map.get(m.deviceId) || {}), ...m });
        }
        snap = { ...snap, members: [...map.values()] };
        emit();
    },

    setPresence(deviceId: string, presence: RoomPresence, now: number = Date.now()): void {
        const members = snap.members.map(m => m.deviceId === deviceId
            ? { ...m, presence, lastSeenAt: now }
            : m);
        snap = { ...snap, members };
        emit();
    },

    // ── 消息 ──

    /** 按 uuid 去重后合并消息；seq 缺失的用当前水位占位，最终以 seq 排序 */
    upsertMessages(incoming: RoomMessage[], now: number = Date.now()): RoomMessage[] {
        if (!incoming?.length) return snap.messages;
        const map = new Map(snap.messages.map(m => [m.uuid, m]));
        const members = [...snap.members];
        let maxSeq = snap.lastSeq;
        for (const m of incoming) {
            if (!m || typeof m.uuid !== 'string') continue;
            const prev = map.get(m.uuid);
            // 同一 uuid 的更完整版本（例如 UPDATE 后的正文）覆盖旧值
            map.set(m.uuid, { ...(prev || {}), ...m });
            if (typeof m.seq === 'number' && m.seq > maxSeq) maxSeq = m.seq;
            // 顺手刷新发送者最后活跃时间（presence 的兜底来源）
            const mi = members.findIndex(x => x.deviceId === m.originDevice);
            if (mi !== -1) members[mi] = { ...members[mi], lastSeenAt: now };
        }
        const messages = sortBySeq([...map.values()]).slice(-MESSAGE_MIRROR_CAP);
        snap = { ...snap, members, messages, lastSeq: maxSeq };
        emit();
        return messages;
    },

    replaceMessageContent(uuid: string, content: string): void {
        const messages = snap.messages.map(m => m.uuid === uuid ? { ...m, content } : m);
        snap = { ...snap, messages };
        emit();
    },

    removeMessage(uuid: string): void {
        snap = { ...snap, messages: snap.messages.filter(m => m.uuid !== uuid) };
        emit();
    },

    setLastSeq(seq: number): void {
        if (!Number.isFinite(seq) || seq <= snap.lastSeq) return;
        snap = { ...snap, lastSeq: seq };
        emit();
    },

    // ── 输入中 ──

    setTyping(authorId: string, on: boolean, now: number = Date.now()): void {
        const typing = { ...snap.typing };
        if (on) typing[authorId] = now + TYPING_TTL_MS;
        else delete typing[authorId];
        snap = { ...snap, typing };
        emit();
    },

    /** 清理过期的"输入中"（轮询 tick 时调一次即可） */
    pruneTyping(now: number = Date.now()): string[] {
        const alive: Record<string, number> = {};
        const expired: string[] = [];
        for (const [id, until] of Object.entries(snap.typing)) {
            if (until > now) alive[id] = until; else expired.push(id);
        }
        if (expired.length) {
            snap = { ...snap, typing: alive };
            emit();
        }
        return expired;
    },

    /** 当前正在输入的名字（排除 expiresAt 已过的） */
    typingNames(now: number = Date.now()): string[] {
        return Object.entries(snap.typing)
            .filter(([, until]) => until > now)
            .map(([id]) => id);
    },

    // ── 等待对方生成（typing 的另一种来源：跨设备生成有秒级延迟） ──

    addPendingGen(p: PendingGen): void {
        snap = { ...snap, pendingGen: [...snap.pendingGen.filter(x => x.requestId !== p.requestId), p] };
        emit();
    },

    resolvePendingGen(targetCharId: string): void {
        snap = { ...snap, pendingGen: snap.pendingGen.filter(x => x.targetCharId !== targetCharId) };
        emit();
    },

    // ── 待发队列（离线排队） ──

    enqueueOutgoing(event: RoomEvent): void {
        snap = { ...snap, outbox: [...snap.outbox, event] };
        emit();
    },

    /** 取出并清空待发队列（传输层发送成功后调用；失败则需外部回填） */
    takeOutbox(): RoomEvent[] {
        const outbox = snap.outbox;
        if (outbox.length) {
            snap = { ...snap, outbox: [] };
            emit();
        }
        return outbox;
    },

    /** 发送失败时回填队列头部（保持原顺序） */
    requeueOutgoing(events: RoomEvent[]): void {
        if (!events?.length) return;
        snap = { ...snap, outbox: [...events, ...snap.outbox] };
        emit();
    },
};

/** React 订阅钩子：房间 UI 与群聊集成层用它拿实时快照 */
export function useRoomSnapshot(): RoomSnapshot {
    const [snapshot, setSnapshot] = useState<RoomSnapshot>(snap);
    useEffect(() => roomStore.subscribe(setSnapshot), []);
    return snapshot;
}

/** 当前是否在某个房间里 */
export function hasActiveRoom(): boolean {
    return !!snap.room;
}

/** 房间里的所有人（含自己） */
export function allMembers(): RoomMember[] {
    return snap.members;
}

/** 别人的角色（用于提示词里区分"我的角色"和"别人的角色"） */
export function remoteChars(deviceId: string): RoomMember[] {
    return snap.members.filter(m => m.deviceId !== deviceId);
}
