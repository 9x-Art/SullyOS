/**
 * 联机房间中继 · 服务端校验与守卫（纯函数，无 D1 依赖，可单测）
 *
 * 抽出来的理由：Worker 的 fetch 主体离不开 D1，很难直接测；但"哪些数据能进库、
 * 哪些必须拒"才是安全边界所在 —— 把这部分做成纯函数，用单测焊死。
 *
 * 三条服务端铁律：
 *  1. **身份不能伪造**：事件里的 from 必须等于请求方声明的 device，否则丢弃。
 *  2. **中继不是图床**：含 base64 data URI 或超长正文的消息一律拒 —— 图片必须走
 *     对象存储换 URL（见总纲评审"空白④"）。
 *  3. **成员名片要瘦身**：只允许最小名片进库（id/名字/头像/bio），拒绝把完整人设
 *     或记忆库整包塞进来（这是隐私红线，不是性能优化）。
 */

export const ROOM_CODE_LEN = 6;
/** Crockford base32：剔除 I / L / O / U，避免手抄出错 */
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function normalizeRoomCode(raw: unknown): string {
    return String(raw ?? '')
        .toUpperCase()
        .replace(/[\s-]/g, '')
        .replace(/I|L/g, '1')
        .replace(/O/g, '0');
}

export function isValidRoomCode(raw: unknown): boolean {
    const code = normalizeRoomCode(raw);
    return code.length === ROOM_CODE_LEN && [...code].every(ch => CODE_ALPHABET.includes(ch));
}

/**
 * 生成房间码。6 位 base32 = 32^6 ≈ **10.7 亿**组合，再叠加"房间 30 天过期 + 入房限流"，
 * 暴力扫号不现实（注意：若换成 6 位纯数字只有 100 万，那才需要房主审批）。
 */
export function makeRoomCode(rand: () => number = Math.random): string {
    let out = '';
    for (let i = 0; i < ROOM_CODE_LEN; i++) out += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length)];
    return out;
}

// ─── 容量与限制 ──────────────────────────────────────────

export const MAX_MEMBERS = 8;
export const MAX_BATCH_EVENTS = 20;
export const MAX_CONTENT_CHARS = 2000;
export const MAX_EVENT_BYTES = 16_000;
export const MAX_MEMBER_BYTES = 8_000;
/** 每个房间保留的事件条数上限（更早的滚动删除，D1 不会无限涨） */
export const MAX_EVENTS_PER_ROOM = 2000;
/** GET 单次最多返回多少条 */
export const MAX_FETCH_EVENTS = 200;
/** 超过这个时长没心跳/轮询就算离线 */
export const PRESENCE_TTL_MS = 45_000;
/** 房间静默多久后清理 */
export const ROOM_TTL_MS = 30 * 24 * 3600_000;

export const EVENT_TYPES = [
    'HELLO', 'MSG', 'TYPING', 'PRESENCE', 'GEN_REQ',
    'MSG_UPDATE', 'MSG_RECALL', 'PROFILE_UPDATE', 'SYNC_REQ',
] as const;

export const PROTOCOL_VERSION = 1;

const utf8Len = (s: string): number => {
    try { return new TextEncoder().encode(s).length; } catch { return s.length; }
};

export function bytesOf(value: unknown): number {
    try { return utf8Len(JSON.stringify(value ?? null)); } catch { return Number.MAX_SAFE_INTEGER; }
}

// ─── 成员名片 ────────────────────────────────────────────

export interface MemberPayload {
    deviceId: string;
    userName: string;
    role: 'host' | 'admin' | 'member';
    title?: string;
    avatar?: string;
    presence: 'online' | 'offline';
    lastSeenAt: number;
    chars: { id: string; name: string; avatar?: string; bio?: string; ownerDevice: string }[];
}

const clipStr = (v: unknown, cap: number): string => [...String(v ?? '')].slice(0, cap).join('').trim();

/**
 * 归一化成员名片。**只保留白名单字段** —— 客户端多塞的任何东西（人设全文、记忆、
 * 系统提示词）在这里就被丢掉，不会进库、更不会转发给别的设备。
 * @param now 服务器时间；presence 一律由服务端判定，不信客户端自称
 */
export function sanitizeMember(raw: unknown, now: number = Date.now()): MemberPayload | null {
    if (!raw || typeof raw !== 'object') return null;
    // 先按**原始输入**判体积再裁剪：否则一张塞了 base64 的头像会被静默截成半截乱码，
    // 既没用又让客户端以为存进去了。超限就直接拒收。
    if (bytesOf(raw) > MAX_MEMBER_BYTES) return null;
    const m = raw as Record<string, unknown>;
    const deviceId = clipStr(m.deviceId, 80);
    if (!deviceId) return null;

    const role = m.role === 'host' || m.role === 'admin' ? m.role : 'member';
    const chars = Array.isArray(m.chars) ? m.chars.slice(0, 12).map(c => {
        const x = (c || {}) as Record<string, unknown>;
        const id = clipStr(x.id, 80);
        const name = clipStr(x.name, 40);
        if (!id || !name) return null;
        return {
            id,
            name,
            avatar: x.avatar ? clipStr(x.avatar, 600) : undefined,
            bio: x.bio ? clipStr(x.bio, 200) : undefined,
            ownerDevice: deviceId,
        };
    }).filter(Boolean) as MemberPayload['chars'] : [];

    const payload: MemberPayload = {
        deviceId,
        userName: clipStr(m.userName, 40) || '用户',
        role,
        title: m.title ? clipStr(m.title, 12) : undefined,
        avatar: m.avatar ? clipStr(m.avatar, 600) : undefined,
        presence: 'online',
        lastSeenAt: now,
        chars,
    };
    // 整张名片仍然过大（头像塞了 base64 之类）→ 拒收，别让单条把库撑爆
    if (bytesOf(payload) > MAX_MEMBER_BYTES) return null;
    return payload;
}

// ─── 事件守卫 ────────────────────────────────────────────

const BASE64_HINT = /data:[a-z]+\/[a-z0-9.+-]+;base64,/i;
const B64_BLOB = /[A-Za-z0-9+/]{800,}={0,2}/;

/**
 * 事件是否可入库。返回 null = 通过；返回字符串 = 拒收原因（只用于日志，不回给对端）。
 * @param device 请求方身份：事件 from 必须与之一致，否则视为伪造
 * @param roomId 路径/请求里声明的房间：事件 roomId 必须一致
 */
export function eventRejectReason(evt: unknown, device: string, roomId: string, now: number = Date.now()): string | null {
    if (!evt || typeof evt !== 'object') return 'not-object';
    const e = evt as Record<string, any>;
    if (typeof e.id !== 'string' || !e.id) return 'no-id';
    if (typeof e.type !== 'string' || !(EVENT_TYPES as readonly string[]).includes(e.type)) return 'bad-type';
    if (e.v != null && typeof e.v === 'number' && e.v > PROTOCOL_VERSION) return 'future-version';
    // 身份不能伪造：只能以自己的名义发事件
    if (typeof e.from !== 'string' || e.from !== device) return 'forged-from';
    if (typeof e.roomId === 'string' && e.roomId !== roomId) return 'room-mismatch';

    if (bytesOf(e) > MAX_EVENT_BYTES) return 'too-large';

    if (e.type === 'MSG' || e.type === 'MSG_UPDATE') {
        const content = typeof e.content === 'string' ? e.content
            : (e.message && typeof e.message.content === 'string' ? e.message.content : '');
        if (!content) return 'empty-content';
        if ([...content].length > MAX_CONTENT_CHARS) return 'content-too-long';
        // 中继不是图床：图片必须换 URL 之后再发（base64 会让每条历史同步都重传一遍）
        if (BASE64_HINT.test(content) || B64_BLOB.test(content)) return 'inline-binary';
    }

    if (e.type === 'MSG') {
        const m = e.message;
        if (!m || typeof m.uuid !== 'string' || !m.uuid) return 'bad-message';
        if (typeof m.authorId !== 'string' || !m.authorId) return 'bad-message';
        if (bytesOf(m.content) > MAX_EVENT_BYTES) return 'too-large';
    }

    if (e.type === 'GEN_REQ') {
        if (typeof e.targetCharId !== 'string' || typeof e.ownerDevice !== 'string') return 'bad-genreq';
        if (Array.isArray(e.context) && bytesOf(e.context) > MAX_EVENT_BYTES) return 'genreq-context-too-large';
    }

    if (e.type === 'TYPING' && (typeof e.authorId !== 'string' || typeof e.on !== 'boolean')) return 'bad-typing';
    if (e.type === 'PRESENCE' && typeof e.deviceId !== 'string') return 'bad-presence';
    if (e.type === 'MSG_RECALL' && typeof e.uuid !== 'string') return 'bad-recall';
    if (e.type === 'SYNC_REQ' && typeof e.lastSeq !== 'number') return 'bad-syncreq';

    void now;
    return null;
}

/** 批量裁剪：只取前 MAX_BATCH_EVENTS 条，并逐条过守卫 */
export function filterEvents(list: unknown, device: string, roomId: string): { accepted: unknown[]; rejected: string[] } {
    const arr = Array.isArray(list) ? list.slice(0, MAX_BATCH_EVENTS) : [];
    const accepted: unknown[] = [];
    const rejected: string[] = [];
    for (const evt of arr) {
        const reason = eventRejectReason(evt, device, roomId);
        if (reason) rejected.push(reason); else accepted.push(evt);
    }
    return { accepted, rejected };
}

/** 事件类型（用于建索引/统计；取不到就归到 unknown） */
export function eventKind(evt: unknown): string {
    const t = (evt as any)?.type;
    return typeof t === 'string' ? t : 'unknown';
}

/** 服务端判定的在线状态：以最后活跃时间为准，覆盖客户端自称的 presence */
export function computePresence(lastSeenAt: number, now: number = Date.now()): 'online' | 'offline' {
    return now - (Number(lastSeenAt) || 0) <= PRESENCE_TTL_MS ? 'online' : 'offline';
}
