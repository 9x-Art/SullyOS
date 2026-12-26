/**
 * utils/online/relayTransport.ts
 * 联机群聊 · 中继传输层（HTTP 轮询版）
 *
 * 为什么先不用 WebRTC：P2P 建连要先交换 SDP/ICE，那本身就需要一台双方都能访问的服务器
 * （信令），而且对称 NAT 下打不通还得再上 TURN —— 服务器一样省不掉，却多了打洞与维护成本。
 * 文字群聊的带宽需求极小（一场 200 条 × 100 字 ≈ 60KB），轮询中继完全够用，
 * 且天然支持"离线排队 + 上线补答"。
 *
 * 【与协议层的关系】本文件只负责"怎么把事件送到对端"，不解析业务语义。
 * 将来上 WebRTC，只需再写一个实现同一组方法的传输类，上层（房间 store / 群聊集成）零改动。
 *
 * 【服务端接口约定】由 Cloudflare Worker 实现（复用彼方虚拟邮局的匿名 deviceId 模式）：
 *   POST /room/create    { device, member, roomId? }        → { roomId, hostDeviceId, seq, members }
 *   POST /room/join      { device, roomId, member }         → { hostDeviceId, seq, members }
 *   POST /room/events    { device, roomId, events: [] }     → { accepted, seq }
 *   GET  /room/events    ?device&roomId&since               → { events, seq, members }
 *   POST /room/heartbeat { device, roomId }                 → { seq }
 *   POST /room/leave     { device, roomId }
 * 约定：seq 由服务端单调分配；since 之后的事件按 seq 升序返回。
 */
import type { RoomEvent, RoomMember } from './roomProtocol';
import { parseRoomEvent, normalizeRoomCode } from './roomProtocol';

// ─── 中继地址配置 ────────────────────────────────────────

const BASE_KEY = 'sully_room_relay_base';

/**
 * 内置默认中继地址：**部署一次、所有用户开箱可用**（与彼方虚拟邮局同一模式）。
 *
 * 2026-09-11 已部署并跑通 27/27 冒烟：chacha-memory.de5.net/rr（她自己的 Cloudflare 域名）。
 * 注意不能用 *.workers.dev —— 那个域名在国内被 DNS 污染（解析到不相干 IP，直连超时）。
 *
 * 隔离性：**所有人必须用同一个地址**才能互相找到 —— 不同中继上的同一个房间码
 * 是两个互不相通的房间。用户自建中继时，要把地址同步给要一起玩的人。
 */
export const DEFAULT_RELAY_BASE = 'https://chacha-memory.de5.net/rr';

export function getRelayBase(): string {
    try {
        const saved = localStorage.getItem(BASE_KEY);
        if (saved) return saved.replace(/\/+$/, '');
    } catch { /* ignore */ }
    return DEFAULT_RELAY_BASE.replace(/\/+$/, '');
}

/** 当前用的是内置地址（而非用户自填）——UI 里据此显示"内置中继"，避免用户误以为没配置 */
export function isUsingBuiltinRelay(): boolean {
    try {
        return !localStorage.getItem(BASE_KEY) && !!DEFAULT_RELAY_BASE;
    } catch {
        return !!DEFAULT_RELAY_BASE;
    }
}

export function setRelayBase(url: string): void {
    try {
        const v = (url || '').trim().replace(/\/+$/, '');
        if (v) localStorage.setItem(BASE_KEY, v); else localStorage.removeItem(BASE_KEY);
    } catch { /* ignore */ }
}

/** 没配置中继地址时，房间 UI 应引导用户去设置里填，而不是静默失败 */
export function isRelayConfigured(): boolean {
    return !!getRelayBase();
}

// ─── 传输实现 ────────────────────────────────────────────

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface RelayTransportOptions {
    /** 缺省读 getRelayBase() */
    baseUrl?: string;
    /** 注入用（测试传假 fetch） */
    fetchImpl?: FetchLike;
    /** 单请求超时 */
    timeoutMs?: number;
}

export interface JoinResult {
    roomId: string;
    hostDeviceId: string;
    /** 房主建房时填的房间名（未填则缺省） */
    title?: string;
    seq: number;
    members: RoomMember[];
}

export interface PollResult {
    events: RoomEvent[];
    /** 房间最新水位（服务端 last_seq）。注意它可能**大于**本页实际返回到的位置 */
    seq: number;
    /**
     * 本页实际覆盖到的最大 seq（没有更多事件时等于请求的 since）。
     * **水位推进必须用它** —— 用房间 seq 推进会在"单页截断（>200 条）"时把
     * 没拉回来的那段事件永久跳过（实测丢消息的根因）。
     */
    pageSeq?: number;
    members?: RoomMember[];
}

export class RelayError extends Error {
    constructor(message: string, readonly status?: number) {
        super(message);
        this.name = 'RelayError';
    }
}

export class RelayTransport {
    private readonly baseUrl: string;
    private readonly fetchImpl: FetchLike;
    private readonly timeoutMs: number;

    constructor(opts: RelayTransportOptions = {}) {
        this.baseUrl = (opts.baseUrl ?? getRelayBase()).replace(/\/+$/, '');
        this.fetchImpl = opts.fetchImpl || ((input, init) => fetch(input, init));
        // 30s：移动网络/校园网到 Cloudflare 偶尔会慢，12s 时会把还没回来的请求掐掉
        //（用户实测见过 "signal is aborted without reason"）。掐掉无害（下轮会补拉），但少掐为妙。
        this.timeoutMs = opts.timeoutMs ?? 30_000;
    }

    get configured(): boolean {
        return !!this.baseUrl;
    }

    private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
        if (!this.baseUrl) throw new RelayError('尚未配置联机中继地址');
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), this.timeoutMs) : null;
        try {
            const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
                ...init,
                signal: ctrl?.signal,
                headers: {
                    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
                    ...(init.headers as Record<string, string> | undefined),
                },
            });
            const data = await res.json().catch(() => ({} as any));
            if (!res.ok || (data && data.ok === false)) {
                throw new RelayError((data && data.error) || `HTTP ${res.status}`, res.status);
            }
            return data as T;
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    /** 建房：生成 6 位房间码（可指定），房主 = 本机 deviceId */
    async createRoom(deviceId: string, member: RoomMember, roomCode?: string): Promise<JoinResult> {
        const data = await this.call<JoinResult>('/room/create', {
            method: 'POST',
            body: JSON.stringify({ device: deviceId, member, roomId: roomCode ? normalizeRoomCode(roomCode) : undefined }),
        });
        return { ...data, members: data.members || [] };
    }

    /** 入房：房间码大小写/易混字符已归一化 */
    async joinRoom(deviceId: string, roomId: string, member: RoomMember): Promise<JoinResult> {
        const data = await this.call<JoinResult>('/room/join', {
            method: 'POST',
            body: JSON.stringify({ device: deviceId, roomId: normalizeRoomCode(roomId), member }),
        });
        return { ...data, members: data.members || [] };
    }

    /** 发布事件（离线排队的 outbox 批量补发也走这里） */
    async publish(deviceId: string, roomId: string, events: RoomEvent[]): Promise<{ accepted: number; seq: number }> {
        if (!events?.length) return { accepted: 0, seq: 0 };
        return this.call<{ accepted: number; seq: number }>('/room/events', {
            method: 'POST',
            body: JSON.stringify({ device: deviceId, roomId: normalizeRoomCode(roomId), events }),
        });
    }

    /**
     * 图片上传换 URL（P1 媒体管线）：dataURI → 中继 R2 → 返回可直接放进消息正文的 http URL。
     * 只有房间成员能传；base64 永远不进事件流（服务端守卫本就拒收）。
     */
    async uploadImage(deviceId: string, roomId: string, dataUri: string): Promise<string> {
        const m = /^data:(image\/(?:png|jpe?g|gif|webp));base64,(.+)$/i.exec(dataUri.trim());
        if (!m) throw new RelayError('只支持 dataURI 图片的上传');
        const blob = this.dataUriToBlob(dataUri);
        if (!this.baseUrl) throw new RelayError('尚未配置联机中继地址');
        const res = await this.fetchImpl(
            `${this.baseUrl}/media?roomId=${encodeURIComponent(normalizeRoomCode(roomId))}&device=${encodeURIComponent(deviceId)}`,
            { method: 'POST', body: blob, headers: { 'Content-Type': m[1] } },
        );
        const data = await res.json().catch(() => ({} as any));
        if (!res.ok || data?.ok === false) throw new RelayError(data?.error || `HTTP ${res.status}`, res.status);
        return String(data.url);
    }

    /** dataURI → Blob（浏览器 / RN 环境通用兜底：手工解码 base64） */
    private dataUriToBlob(dataUri: string): Blob {
        const [head, b64] = dataUri.split(',');
        const ct = (head.match(/^data:([^;]+)/) || [])[1] || 'application/octet-stream';
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Blob([bytes], { type: ct });
    }

    /**
     * 拉取 since 之后的事件。**逐条过 parseRoomEvent 白名单校验**：
     * 中继与对端都不可信，畸形数据一律丢弃而不是让轮询崩掉。
     */
    async fetchEvents(deviceId: string, roomId: string, sinceSeq: number): Promise<PollResult> {
        const qs = new URLSearchParams({
            device: deviceId,
            roomId: normalizeRoomCode(roomId),
            since: String(Math.max(0, Math.floor(sinceSeq) || 0)),
        }).toString();
        const data = await this.call<{ events?: unknown[]; seq?: number; pageSeq?: number; members?: RoomMember[] }>(`/room/events?${qs}`);
        const events: RoomEvent[] = [];
        for (const raw of data.events || []) {
            const evt = parseRoomEvent(raw);
            if (evt) events.push(evt);
        }
        const sinceNum = Math.max(0, Math.floor(sinceSeq) || 0);
        // 旧服务端没有 pageSeq 字段：回落到 seq（有截断丢消息风险，但至少兼容）
        const pageSeq = typeof data.pageSeq === 'number' ? Math.max(data.pageSeq, sinceNum) : (typeof data.seq === 'number' ? data.seq : sinceNum);
        return {
            events,
            seq: typeof data.seq === 'number' ? data.seq : sinceNum,
            pageSeq,
            members: data.members,
        };
    }

    async heartbeat(deviceId: string, roomId: string): Promise<number> {
        const data = await this.call<{ seq?: number }>('/room/heartbeat', {
            method: 'POST',
            body: JSON.stringify({ device: deviceId, roomId: normalizeRoomCode(roomId) }),
        });
        return typeof data.seq === 'number' ? data.seq : 0;
    }

    async leave(deviceId: string, roomId: string): Promise<void> {
        await this.call('/room/leave', {
            method: 'POST',
            body: JSON.stringify({ device: deviceId, roomId: normalizeRoomCode(roomId) }),
        });
    }

    /** 房主移除成员：服务端校验发起者必须是房主，并把目标拉黑（房间存活期内不可再入） */
    async kick(deviceId: string, roomId: string, target: string): Promise<void> {
        await this.call('/room/kick', {
            method: 'POST',
            body: JSON.stringify({ device: deviceId, roomId: normalizeRoomCode(roomId), target }),
        });
    }
}

// ─── 轮询循环 ────────────────────────────────────────────

export interface PollingOptions {
    transport: RelayTransport;
    deviceId: string;
    roomId: string;
    /** 拉取间隔，默认 1.5s */
    intervalMs?: number;
    /** 读当前水位（每轮拉取都以此为 since） */
    getLastSeq: () => number;
    onEvents: (events: RoomEvent[]) => void;
    onMembers?: (members: RoomMember[]) => void;
    onSeq?: (seq: number) => void;
    onError?: (e: unknown) => void;
    /** 页面隐藏时暂停轮询（省电），回到前台立即补拉一次。默认 true */
    visibilityAware?: boolean;
}

/**
 * 启动房间轮询，返回停止函数。
 * 特性：① 单个请求失败只上报不中断（网络抖动不能杀死房间）
 *      ② 页面隐藏时暂停，可见时立刻补拉（断线追赶由 since 水位天然实现）
 *      ③ 每次 tick 用 getLastSeq() 取实时水位，避免闭包里的旧值。
 *      ④ 发布消息后可调 pokeRoomPolling() 让本机轮询立刻补一轮，降低体感延迟。
 */
const activePollPokes = new Set<() => void>();

/** 让本机所有活跃的房间轮询立刻补拉一轮（发布消息后调用，压体感延迟） */
export function pokeRoomPolling(): void {
    for (const poke of activePollPokes) {
        try { poke(); } catch { /* 单个房间异常不影响其它 */ }
    }
}

export function startRoomPolling(opts: PollingOptions): () => void {
    const interval = Math.max(500, opts.intervalMs ?? 900);
    const visibilityAware = opts.visibilityAware !== false;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    /** 连续失败次数：网络抖动/断网时自动拉长间隔（最多 6 倍），恢复后立刻回正常节奏 */
    let failStreak = 0;

    const canRun = () => !stopped && (!visibilityAware || typeof document === 'undefined' || !document.hidden);

    const tick = async () => {
        if (!canRun() || inFlight) return;
        inFlight = true;
        try {
            const res = await opts.transport.fetchEvents(opts.deviceId, opts.roomId, opts.getLastSeq());
            failStreak = 0;
            if (res.members?.length) opts.onMembers?.(res.members);
            if (res.events.length) opts.onEvents(res.events);
            // 水位推进用「本页实际覆盖到的 seq」而不是房间最新水位：
            // 服务端单页最多返回 200 条，突发超量时用房间水位会跳过没拉到的那段（丢消息）。
            const watermark = typeof res.pageSeq === 'number' && res.pageSeq > 0 ? res.pageSeq : res.seq;
            if (watermark > 0) opts.onSeq?.(watermark);
        } catch (e) {
            failStreak += 1;
            opts.onError?.(e);
        } finally {
            inFlight = false;
            // 失败退避：1x → 2x → … → 6x。既不杀死房间，也不在断网时把请求打成一挺机枪
            schedule(Math.min(6, 1 + failStreak));
        }
    };

    const schedule = (mult = 1) => {
        if (!canRun()) return;
        timer = setTimeout(tick, interval * mult);
    };

    const poke = () => {
        if (stopped || inFlight) return;
        if (timer) { clearTimeout(timer); timer = null; }
        void tick();
    };
    activePollPokes.add(poke);

    const onVisible = () => { if (canRun()) void tick(); };

    if (visibilityAware && typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onVisible);
    }

    void tick();

    return () => {
        stopped = true;
        activePollPokes.delete(poke);
        if (timer) clearTimeout(timer);
        if (visibilityAware && typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', onVisible);
        }
    };
}
