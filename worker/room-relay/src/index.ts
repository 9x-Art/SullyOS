/**
 * SullyOS · 联机房间中继 —— 多真人联机群聊的中转后端（Cloudflare Worker + D1）
 *
 * 为什么是"中继"而不是 WebRTC：P2P 建连要先交换 SDP/ICE，那本身就需要一台双方都能访问
 * 的服务器（信令）；对称 NAT 下打不通还得再上 TURN，服务器一样省不掉。而文字群聊的带宽
 * 需求极小（一场 200 条 × 100 字 ≈ 60KB），轮询中继完全够用，还天然支持"离线排队 + 上线补答"。
 * 将来上 WebRTC 时，只需再写一个传输实现 —— 协议与业务层零改动。
 *
 * 匿名：客户端只带一个随机 deviceId（无登录、无 PII），与彼方虚拟邮局同一套身份模式。
 *
 * ── 三件事只有服务端能做，所以必须在这里做 ──────────────────────────
 *  1. **seq 分配**：顺序以服务端单调序号为准。客户端时间戳一定会有偏差，绝不能用它排序。
 *  2. **在线状态**：presence 由服务端按"最后活跃时间"判定，不信客户端自称。
 *  3. **身份与内容守卫**：from 必须等于请求方的 device（防伪造）；含 base64 的消息一律拒
 *     （中继不是图床）；成员名片只留白名单字段（人设全文/记忆不许过境）。
 *
 * 路由（按 path 结尾匹配，兼容挂在根路径或 /room 前缀下）：
 *   GET  …/health                                              健康检查
 *   POST …/room/create    { device, member, roomId? }          建房（返回 6 位房间码）
 *   POST …/room/join      { device, roomId, member }           入房
 *   POST …/room/events    { device, roomId, events:[...] }     发布事件（批量）
 *   GET  …/room/events    ?device&roomId&since                 拉取增量（同时续命在线状态）
 *   POST …/room/heartbeat { device, roomId }                   只续命，不拉取
 *   POST …/room/leave     { device, roomId }                   退房（最后一人退房即销毁房间）
 *   POST …/room/kick      { device, roomId, target }           房主移除成员（拉黑 + KICK 事件广播）
 *   GET  …/room/admin-rooms      (+ token)                     [管理] 列房间
 *   POST …/room/admin-delete     { roomId } (+ token)          [管理] 删房间
 *  注：管理路由用连字符（admin-rooms）而不是 /room/admin/rooms —— 与邮局同因，
 *      避免被其它 worker 的 /admin/* 后缀规则截走。
 *
 * 表结构由 Worker 自动建（加性、不破坏老数据）。也可手动跑 schema.sql。
 */
import {
    EVENT_TYPES,
    MAX_BATCH_EVENTS,
    MAX_EVENTS_PER_ROOM,
    MAX_FETCH_EVENTS,
    MAX_MEMBERS,
    computePresence,
    eventKind,
    filterEvents,
    isValidRoomCode,
    makeRoomCode,
    normalizeRoomCode,
    sanitizeMember,
    type MemberPayload,
} from './guard';

export interface Env {
    DB: D1Database;
    /** R2 桶（可选）：群聊图片的"上传换 URL"管线。未绑定时媒体端点 503。 */
    MEDIA?: R2Bucket;
    /** 管理令牌（secret）。未配置时管理接口一律 503 关闭。 */
    ADMIN_TOKEN?: string;
    /** 限流哈希盐（secret）。仅用于不可逆化 IP，建议配置。 */
    RR_IP_SALT?: string;
    /** 单房间人数上限（默认 8） */
    RR_MAX_MEMBERS?: string;
    /** 每分钟入房尝试上限（默认 20） */
    RR_RATE_JOIN?: string;
    /** 每分钟发布事件条数上限（默认 240，防刷屏） */
    RR_RATE_EVENTS?: string;
}

// 最小 D1 类型（避免依赖 @cloudflare/workers-types，与其它 worker 同做法）
interface D1Database {
    prepare(q: string): D1PreparedStatement;
    batch(s: D1PreparedStatement[]): Promise<unknown[]>;
    exec(q: string): Promise<unknown>;
}
interface D1PreparedStatement {
    bind(...a: unknown[]): D1PreparedStatement;
    run(): Promise<unknown>;
    first<T = unknown>(c?: string): Promise<T | null>;
    all<T = unknown>(): Promise<{ results: T[] }>;
}
// 最小 R2 类型（同做法，避免依赖 workers-types）
interface R2Object {
    key: string;
    body: ReadableStream;
    httpEtag: string;
    httpMetadata?: { contentType?: string; cacheControl?: string };
}
interface R2Bucket {
    put(key: string, value: ArrayBuffer | ReadableStream | string, opts?: {
        httpMetadata?: { contentType?: string; cacheControl?: string };
        customMetadata?: Record<string, string>;
    }): Promise<R2Object>;
    get(key: string): Promise<(R2Object & { bodyUsed: boolean; arrayBuffer(): Promise<ArrayBuffer> }) | null>;
}

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Max-Age': '86400',
};

// 媒体管线约束：群聊图片"上传换 URL"。上限 6MB（生图输出一般 <1MB），只收图片类型。
const MEDIA_MAX_BYTES = 6 * 1024 * 1024;
const MEDIA_CT_ALLOWED = /^image\/(png|jpe?g|gif|webp)$/i;
const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...CORS } });

const WINDOW_MS = 60_000;
const num = (v: string | undefined, dflt: number) => {
    const n = parseInt(v || '', 10);
    return Number.isFinite(n) && n > 0 ? n : dflt;
};
const clip = (v: unknown, cap: number) => [...String(v ?? '')].slice(0, cap).join('');

let schemaReady = false;
async function ensureSchema(db: D1Database) {
    if (schemaReady) return;
    await db.exec(`CREATE TABLE IF NOT EXISTS rr_rooms (room_id TEXT PRIMARY KEY, host_device TEXT NOT NULL, title TEXT, created_at INTEGER NOT NULL, last_active_at INTEGER NOT NULL, last_seq INTEGER NOT NULL DEFAULT 0);`);
    await db.exec(`CREATE INDEX IF NOT EXISTS idx_rr_rooms_active ON rr_rooms(last_active_at);`);
    // 成员：member_json 只存 guard.sanitizeMember 归一化后的白名单字段
    await db.exec(`CREATE TABLE IF NOT EXISTS rr_members (room_id TEXT NOT NULL, device TEXT NOT NULL, member_json TEXT NOT NULL, joined_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, PRIMARY KEY (room_id, device));`);
    // 被踢名单：房主踢出后房间存活期内不可再入（随房间一起过期清理）
    await db.exec(`CREATE TABLE IF NOT EXISTS rr_banned (room_id TEXT NOT NULL, device TEXT NOT NULL, banned_at INTEGER NOT NULL, PRIMARY KEY (room_id, device));`);
    // 事件：seq 由服务端分配；(room_id, seq) 主键天然保证不重不跳
    await db.exec(`CREATE TABLE IF NOT EXISTS rr_events (room_id TEXT NOT NULL, seq INTEGER NOT NULL, kind TEXT NOT NULL, from_device TEXT NOT NULL, payload TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (room_id, seq));`);
    await db.exec(`CREATE INDEX IF NOT EXISTS idx_rr_events_room_seq ON rr_events(room_id, seq);`);
    // 限流计数（固定窗口）
    await db.exec(`CREATE TABLE IF NOT EXISTS rr_ratelimit (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL);`);
    schemaReady = true;
}

async function hashIp(ip: string, salt: string): Promise<string> {
    const data = new TextEncoder().encode(`${salt}:${ip}`);
    const buf = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

/** 固定窗口限流：单条 upsert 原子累加，超阈值返回 true。cost 用于批量端点按条数计费。 */
async function rateLimited(db: D1Database, ipHash: string, action: string, limit: number, windowMs = WINDOW_MS, cost = 1): Promise<boolean> {
    if (!ipHash || limit <= 0) return false;
    const now = Date.now();
    const bucket = `${ipHash}:${action}`;
    const row = await db.prepare(
        `INSERT INTO rr_ratelimit (bucket, count, reset_at) VALUES (?, ?, ?)
         ON CONFLICT(bucket) DO UPDATE SET
           count    = CASE WHEN reset_at <= ? THEN ? ELSE count + ? END,
           reset_at = CASE WHEN reset_at <= ? THEN ? ELSE reset_at END
         RETURNING count`
    ).bind(bucket, cost, now + windowMs, now, cost, cost, now, now + windowMs).first<{ count: number }>();
    return (row?.count ?? cost) > limit;
}

function isAdmin(req: Request, url: URL, env: Env): boolean {
    if (!env.ADMIN_TOKEN) return false;
    const auth = req.headers.get('Authorization') || '';
    const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const token = bearer || url.searchParams.get('token') || '';
    return token === env.ADMIN_TOKEN;
}

interface MemberRow { device: string; member_json: string; last_seen_at: number }

/** 读成员表，并把 presence 换成服务端判定结果（客户端自称不算） */
async function loadMembers(db: D1Database, roomId: string, now = Date.now()): Promise<MemberPayload[]> {
    const rows = await db.prepare(
        `SELECT device, member_json, last_seen_at FROM rr_members WHERE room_id = ? ORDER BY joined_at ASC`
    ).bind(roomId).all<MemberRow>();
    const out: MemberPayload[] = [];
    for (const r of rows.results || []) {
        try {
            const m = JSON.parse(r.member_json) as MemberPayload;
            m.deviceId = r.device;
            m.lastSeenAt = r.last_seen_at;
            m.presence = computePresence(r.last_seen_at, now);
            out.push(m);
        } catch { /* 单条坏数据不影响整表 */ }
    }
    return out;
}

async function roomLastSeq(db: D1Database, roomId: string): Promise<number | null> {
    const row = await db.prepare(`SELECT last_seq FROM rr_rooms WHERE room_id = ?`).bind(roomId).first<{ last_seq: number }>();
    return row ? row.last_seq : null;
}

async function isMember(db: D1Database, roomId: string, device: string): Promise<boolean> {
    const row = await db.prepare(`SELECT 1 AS x FROM rr_members WHERE room_id = ? AND device = ?`).bind(roomId, device).first<{ x: number }>();
    return !!row;
}

async function touchMember(db: D1Database, roomId: string, device: string, now = Date.now()): Promise<void> {
    await db.prepare(`UPDATE rr_members SET last_seen_at = ? WHERE room_id = ? AND device = ?`).bind(now, roomId, device).run();
}

async function touchRoom(db: D1Database, roomId: string, now = Date.now()): Promise<void> {
    await db.prepare(`UPDATE rr_rooms SET last_active_at = ? WHERE room_id = ?`).bind(now, roomId).run();
}

/** 房间长期无人 → 清理（建房时机顺手做，避免依赖 cron） */
async function pruneStaleRooms(db: D1Database, ttlMs: number, now = Date.now()): Promise<number> {
    const cutoff = now - ttlMs;
    const stale = await db.prepare(`SELECT room_id FROM rr_rooms WHERE last_active_at < ? LIMIT 20`).bind(cutoff).all<{ room_id: string }>();
    const ids = (stale.results || []).map(r => r.room_id);
    for (const id of ids) await destroyRoom(db, id);
    return ids.length;
}

async function destroyRoom(db: D1Database, roomId: string): Promise<void> {
    await db.prepare(`DELETE FROM rr_events WHERE room_id = ?`).bind(roomId).run();
    await db.prepare(`DELETE FROM rr_members WHERE room_id = ?`).bind(roomId).run();
    await db.prepare(`DELETE FROM rr_rooms WHERE room_id = ?`).bind(roomId).run();
}

/** 房间事件滚动裁剪：只保留最近 MAX_EVENTS_PER_ROOM 条 */
async function pruneEvents(db: D1Database, roomId: string, keep = MAX_EVENTS_PER_ROOM): Promise<void> {
    await db.prepare(
        `DELETE FROM rr_events WHERE room_id = ? AND seq <= (
             SELECT COALESCE(MAX(seq), 0) - ? FROM rr_events WHERE room_id = ?
         )`
    ).bind(roomId, keep, roomId).run();
}

export default {
    async fetch(req: Request, env: Env): Promise<Response> {
        if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
        if (!env.DB) return json({ ok: false, error: 'D1 binding "DB" 未配置' }, 500);

        const url = new URL(req.url);
        const path = url.pathname.replace(/\/+$/, '');
        const ends = (p: string) => path === p || path.endsWith(p);
        const maxMembers = num(env.RR_MAX_MEMBERS, MAX_MEMBERS);

        const ip = req.headers.get('CF-Connecting-IP') || req.headers.get('X-Forwarded-For') || '';
        const ipHash = ip ? await hashIp(ip, env.RR_IP_SALT || 'rr') : '';
        const tooMany = (action: string, limit: number, windowMs?: number, cost = 1) =>
            rateLimited(env.DB, ipHash, action, limit, windowMs, cost);

        try {
            await ensureSchema(env.DB);

            if (req.method === 'GET' && ends('/health')) {
                return json({
                    ok: true,
                    service: 'sullyos-room-relay',
                    protocol: 1,
                    eventTypes: EVENT_TYPES,
                    maxMembers,
                    maxBatchEvents: MAX_BATCH_EVENTS,
                    admin: !!env.ADMIN_TOKEN,
                });
            }

            // ── [管理] 列房间 / 删房间 ─────────────────────────
            if (ends('/room/admin-rooms') && req.method === 'GET') {
                if (!env.ADMIN_TOKEN) return json({ ok: false, error: 'admin disabled' }, 503);
                if (!isAdmin(req, url, env)) return json({ ok: false, error: 'unauthorized' }, 401);
                const limit = Math.min(Math.max(num(url.searchParams.get('limit') || '', 50), 1), 200);
                const rows = await env.DB.prepare(
                    `SELECT r.room_id, r.host_device, r.created_at, r.last_active_at, r.last_seq,
                            (SELECT COUNT(*) FROM rr_members m WHERE m.room_id = r.room_id) AS member_count
                     FROM rr_rooms r ORDER BY r.last_active_at DESC LIMIT ?`
                ).bind(limit).all<Record<string, unknown>>();
                return json({ ok: true, rooms: rows.results || [] });
            }
            if (ends('/room/admin-delete') && req.method === 'POST') {
                if (!env.ADMIN_TOKEN) return json({ ok: false, error: 'admin disabled' }, 503);
                if (!isAdmin(req, url, env)) return json({ ok: false, error: 'unauthorized' }, 401);
                const body: any = await req.json().catch(() => ({}));
                const roomId = normalizeRoomCode(body.roomId);
                if (!isValidRoomCode(roomId)) return json({ ok: false, error: 'bad request' }, 400);
                await destroyRoom(env.DB, roomId);
                return json({ ok: true, deleted: roomId });
            }

            // ── 建房 ───────────────────────────────────────────
            if (req.method === 'POST' && ends('/room/create')) {
                if (await tooMany('create', num(env.RR_RATE_JOIN, 20))) return json({ ok: false, error: 'rate limited' }, 429);
                const body: any = await req.json().catch(() => ({}));
                const device = clip(body.device, 80);
                if (!device) return json({ ok: false, error: 'bad request' }, 400);
                const member = sanitizeMember({ ...(body.member || {}), deviceId: device, role: 'host' });
                if (!member) return json({ ok: false, error: 'member 名片不合法（或过大）' }, 400);

                // 房间码：客户端可指定（便于重连），否则服务端生成；撞车就重试
                let roomId = isValidRoomCode(body.roomId) ? normalizeRoomCode(body.roomId) : '';
                const now = Date.now();
                for (let attempt = 0; attempt < 5; attempt++) {
                    const candidate = roomId || makeRoomCode();
                    const exists = await roomLastSeq(env.DB, candidate);
                    if (exists !== null) {
                        if (roomId) return json({ ok: false, error: '房间码已被占用' }, 409);
                        continue;   // 随机撞车，换一个
                    }
                    await env.DB.prepare(
                        `INSERT INTO rr_rooms (room_id, host_device, title, created_at, last_active_at, last_seq) VALUES (?, ?, ?, ?, ?, 0)`
                    ).bind(candidate, device, clip(body.title, 40) || null, now, now).run();
                    await env.DB.prepare(
                        `INSERT INTO rr_members (room_id, device, member_json, joined_at, last_seen_at) VALUES (?, ?, ?, ?, ?)`
                    ).bind(candidate, device, JSON.stringify({ ...member, presence: 'online', lastSeenAt: now }), now, now).run();
                    void pruneStaleRooms(env.DB, 30 * 24 * 3600_000, now).catch(() => {});
                    return json({ ok: true, roomId: candidate, hostDeviceId: device, seq: 0, members: await loadMembers(env.DB, candidate, now) });
                }
                return json({ ok: false, error: '房间码生成失败，请重试' }, 503);
            }

            // ── 入房 ───────────────────────────────────────────
            if (req.method === 'POST' && ends('/room/join')) {
                if (await tooMany('join', num(env.RR_RATE_JOIN, 20))) return json({ ok: false, error: 'rate limited' }, 429);
                const body: any = await req.json().catch(() => ({}));
                const device = clip(body.device, 80);
                const roomId = normalizeRoomCode(body.roomId);
                if (!device || !isValidRoomCode(roomId)) return json({ ok: false, error: 'bad request' }, 400);

                const room = await env.DB.prepare(`SELECT host_device, last_seq, title FROM rr_rooms WHERE room_id = ?`)
                    .bind(roomId).first<{ host_device: string; last_seq: number; title: string | null }>();
                if (!room) return json({ ok: false, error: '房间不存在或已过期' }, 404);

                // 房主踢出名单：房间存活期内不可再入
                const banned = await env.DB.prepare(`SELECT 1 FROM rr_banned WHERE room_id = ? AND device = ?`)
                    .bind(roomId, device).first();
                if (banned && device !== room.host_device) {
                    return json({ ok: false, error: '你已被房主请出本房间' }, 403);
                }

                const member = sanitizeMember({ ...(body.member || {}), deviceId: device });
                if (!member) return json({ ok: false, error: 'member 名片不合法（或过大）' }, 400);
                // 角色/头衔由服务端说了算：**不接受客户端自称 admin**（房主可后续授予，属 P1）
                member.role = device === room.host_device ? 'host' : 'member';

                const now = Date.now();
                const countRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM rr_members WHERE room_id = ?`).bind(roomId).first<{ n: number }>();
                const already = await isMember(env.DB, roomId, device);
                if (!already && (countRow?.n ?? 0) >= maxMembers) {
                    return json({ ok: false, error: `房间已满（上限 ${maxMembers} 人）` }, 409);
                }
                // 重连/重复入房：更新名片与活跃时间，不重复占位
                await env.DB.prepare(
                    `INSERT INTO rr_members (room_id, device, member_json, joined_at, last_seen_at) VALUES (?, ?, ?, ?, ?)
                     ON CONFLICT(room_id, device) DO UPDATE SET member_json = excluded.member_json, last_seen_at = excluded.last_seen_at`
                ).bind(roomId, device, JSON.stringify({ ...member, presence: 'online', lastSeenAt: now }), now, now).run();
                await touchRoom(env.DB, roomId, now);

                // 成员表就是唯一的在场事实来源：每次拉取都带 members，
                // 在线状态由服务端按 last_seen_at 实算 —— 不额外伪造 PRESENCE 事件。
                const members = await loadMembers(env.DB, roomId, now);
                return json({ ok: true, hostDeviceId: room.host_device, title: room.title || undefined, seq: (await roomLastSeq(env.DB, roomId)) ?? room.last_seq, members });
            }

            // ── 发布事件 ───────────────────────────────────────
            if (req.method === 'POST' && ends('/room/events')) {
                const body: any = await req.json().catch(() => ({}));
                const device = clip(body.device, 80);
                const roomId = normalizeRoomCode(body.roomId);
                if (!device || !isValidRoomCode(roomId)) return json({ ok: false, error: 'bad request' }, 400);

                const exists = await roomLastSeq(env.DB, roomId);
                if (exists === null) return json({ ok: false, error: '房间不存在或已过期' }, 404);
                if (!(await isMember(env.DB, roomId, device))) return json({ ok: false, error: 'not a member' }, 403);

                const rawList = Array.isArray(body.events) ? body.events : [];
                if (await tooMany('events', num(env.RR_RATE_EVENTS, 240), WINDOW_MS, Math.max(1, rawList.length))) {
                    return json({ ok: false, error: 'rate limited' }, 429);
                }

                const { accepted, rejected } = filterEvents(rawList, device, roomId);
                const now = Date.now();
                const seq = await appendEvents(env.DB, roomId, accepted as any[], now);
                // 记账类写入互相独立，并行跑（发布路径的延迟直接决定对方多快能看到消息）
                await Promise.all([
                    touchMember(env.DB, roomId, device, now),
                    touchRoom(env.DB, roomId, now),
                    pruneEvents(env.DB, roomId),
                ]);

                return json({ ok: true, accepted: accepted.length, rejected: rejected.length, seq });
            }

            // ── 拉取增量（顺带续命在线状态，省一次心跳）──────────
            if (req.method === 'GET' && ends('/room/events')) {
                const device = clip(url.searchParams.get('device'), 80);
                const roomId = normalizeRoomCode(url.searchParams.get('roomId'));
                if (!device || !isValidRoomCode(roomId)) return json({ ok: false, error: 'bad request' }, 400);

                if (await roomLastSeq(env.DB, roomId) === null) return json({ ok: false, error: '房间不存在或已过期' }, 404);
                if (!(await isMember(env.DB, roomId, device))) return json({ ok: false, error: 'not a member' }, 403);

                const since = Math.max(0, parseInt(url.searchParams.get('since') || '0', 10) || 0);
                const now = Date.now();

                // 并行跑四个子查询（此前串行 4 连击是轮询延迟的大头）：
                // 续命 / 事件页 / 房间水位 / 成员表
                const [eventsPage, roomSeq, members] = await Promise.all([
                    env.DB.prepare(
                        `SELECT seq, payload FROM rr_events WHERE room_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?`
                    ).bind(roomId, since, MAX_FETCH_EVENTS).all<{ seq: number; payload: string }>(),
                    roomLastSeq(env.DB, roomId),
                    loadMembers(env.DB, roomId, now),
                    touchMember(env.DB, roomId, device, now),
                ]);

                const events: unknown[] = [];
                // pageSeq = 本页实际覆盖到的最大 seq（不看 payload 是否可解析，坏行也要推进水位，
                // 否则一条坏数据会让轮询永远卡在同一页）。旧客户端忽略该字段，行为不变。
                let pageSeq = since;
                for (const r of eventsPage.results || []) {
                    const s = Number((r as { seq: number }).seq);
                    if (Number.isFinite(s) && s > pageSeq) pageSeq = s;
                    try { events.push(JSON.parse((r as { payload: string }).payload)); } catch { /* 单条坏数据跳过 */ }
                }

                return json({
                    ok: true,
                    events,
                    seq: roomSeq ?? since,
                    pageSeq,
                    members,
                });
            }

            // ── 心跳（只续命，不拉取）──────────────────────────
            if (req.method === 'POST' && ends('/room/heartbeat')) {
                const body: any = await req.json().catch(() => ({}));
                const device = clip(body.device, 80);
                const roomId = normalizeRoomCode(body.roomId);
                if (!device || !isValidRoomCode(roomId)) return json({ ok: false, error: 'bad request' }, 400);
                const now = Date.now();
                if (!(await isMember(env.DB, roomId, device))) return json({ ok: false, error: 'not a member' }, 403);
                await touchMember(env.DB, roomId, device, now);
                return json({ ok: true, seq: (await roomLastSeq(env.DB, roomId)) ?? 0 });
            }

            // ── 退房：最后一人离开即销毁房间（不留垃圾数据）──────
            if (req.method === 'POST' && ends('/room/leave')) {
                const body: any = await req.json().catch(() => ({}));
                const device = clip(body.device, 80);
                const roomId = normalizeRoomCode(body.roomId);
                if (!device || !isValidRoomCode(roomId)) return json({ ok: false, error: 'bad request' }, 400);

                const now = Date.now();
                await env.DB.prepare(`DELETE FROM rr_members WHERE room_id = ? AND device = ?`).bind(roomId, device).run();
                const left = await env.DB.prepare(`SELECT COUNT(*) AS n FROM rr_members WHERE room_id = ?`).bind(roomId).first<{ n: number }>();
                if ((left?.n ?? 0) === 0) {
                    await destroyRoom(env.DB, roomId);
                    return json({ ok: true, closed: true });
                }
                // 其余成员在下次轮询时，从 members 数组里就看不到这个 device 了
                await touchRoom(env.DB, roomId, now);
                return json({ ok: true, closed: false, members: await loadMembers(env.DB, roomId, now) });
            }

            // ── 踢人：仅房主可调用；被踢者拉黑（房间存活期内不可再入）──────────
            // 动作本身作为 KICK 事件入房间流：其余成员的成员表随下次轮询自动收敛，
            // 被踢设备收到后清空本地房间状态并退回大厅。
            if (req.method === 'POST' && ends('/room/kick')) {
                if (await tooMany('kick', num(env.RR_RATE_JOIN, 20))) return json({ ok: false, error: 'rate limited' }, 429);
                const body: any = await req.json().catch(() => ({}));
                const device = clip(body.device, 80);
                const roomId = normalizeRoomCode(body.roomId);
                const target = clip(body.target, 80);
                if (!device || !isValidRoomCode(roomId) || !target) return json({ ok: false, error: 'bad request' }, 400);

                const room = await env.DB.prepare(`SELECT host_device FROM rr_rooms WHERE room_id = ?`)
                    .bind(roomId).first<{ host_device: string }>();
                if (!room) return json({ ok: false, error: '房间不存在或已过期' }, 404);
                if (device !== room.host_device) return json({ ok: false, error: '只有房主可以移除成员' }, 403);
                if (target === device) return json({ ok: false, error: '不能踢自己' }, 400);
                if (!(await isMember(env.DB, roomId, target))) return json({ ok: false, error: '对方已不在房间里' }, 404);

                const now = Date.now();
                const memberRow = await env.DB.prepare(`SELECT member_json FROM rr_members WHERE room_id = ? AND device = ?`)
                    .bind(roomId, target).first<{ member_json: string }>();
                let targetName = '成员';
                try { targetName = JSON.parse(memberRow?.member_json || '{}')?.userName || targetName; } catch { /* 保底 */ }

                await env.DB.prepare(`INSERT INTO rr_banned (room_id, device, banned_at) VALUES (?, ?, ?)
                                      ON CONFLICT(room_id, device) DO UPDATE SET banned_at = excluded.banned_at`).bind(roomId, target, now).run();
                await env.DB.prepare(`DELETE FROM rr_members WHERE room_id = ? AND device = ?`).bind(roomId, target).run();
                await appendEvents(env.DB, roomId, [{
                    v: 1, id: `kick-${roomId}-${target}-${now}`, type: 'KICK', roomId, from: device,
                    target, targetName,
                }], now);
                await touchRoom(env.DB, roomId, now);

                const left = await env.DB.prepare(`SELECT COUNT(*) AS n FROM rr_members WHERE room_id = ?`).bind(roomId).first<{ n: number }>();
                if ((left?.n ?? 0) === 0) {
                    await destroyRoom(env.DB, roomId);
                    return json({ ok: true, closed: true });
                }
                return json({ ok: true, closed: false, members: await loadMembers(env.DB, roomId, now) });
            }

            // ── 媒体管线：图片上传换 URL（base64 永远不进事件流）─────────
            // POST /rr/media?roomId=XX&device=yy —— 二进制 body，仅房间成员可传
            if ((req.method === 'POST' || req.method === 'PUT') && ends('/media')) {
                if (!env.MEDIA) return json({ ok: false, error: 'media storage 未绑定（R2）' }, 503);
                const roomId = normalizeRoomCode(url.searchParams.get('roomId') || '');
                const device = clip(url.searchParams.get('device') || '', 80);
                if (!device || !isValidRoomCode(roomId)) return json({ ok: false, error: 'bad request' }, 400);
                if (!(await isMember(env.DB, roomId, device))) return json({ ok: false, error: 'not a member' }, 403);
                if (await tooMany('media', 20)) return json({ ok: false, error: 'rate limited' }, 429);

                const ct = (req.headers.get('Content-Type') || '').split(';')[0].trim();
                if (!MEDIA_CT_ALLOWED.test(ct)) return json({ ok: false, error: `不支持的类型: ${ct || '未知'}` }, 415);
                const buf = await req.arrayBuffer();
                if (buf.byteLength === 0) return json({ ok: false, error: 'empty body' }, 400);
                if (buf.byteLength > MEDIA_MAX_BYTES) return json({ ok: false, error: 'too large (>6MB)' }, 413);

                const key = `m/${roomId}/${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
                await env.MEDIA.put(key, buf, {
                    httpMetadata: { contentType: ct, cacheControl: 'public, max-age=31536000, immutable' },
                    customMetadata: { room: roomId, device },
                });
                // URL 去掉 /rr 前缀的双关：客户端 base 已含 /rr，这里返回相对挂载点下的绝对路径
                const mount = path.slice(0, path.length - '/media'.length);
                return json({ ok: true, key, url: `${url.origin}${mount}/media/${key}` });
            }

            // GET /rr/media/m/<roomId>/<id> —— 公开只读（key 含房间前缀 + 随机 id，不可枚举）
            if (req.method === 'GET' && path.includes('/media/')) {
                if (!env.MEDIA) return json({ ok: false, error: 'media storage 未绑定（R2）' }, 503);
                const idx = path.indexOf('/media/');
                const key = path.slice(idx + '/media/'.length);
                if (!key.startsWith('m/') || key.includes('..')) return json({ ok: false, error: 'bad key' }, 400);
                const obj = await env.MEDIA.get(key);
                if (!obj) return json({ ok: false, error: 'not found' }, 404);
                return new Response(obj.body, {
                    headers: {
                        'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
                        'Cache-Control': 'public, max-age=31536000, immutable',
                        'Access-Control-Allow-Origin': '*',
                    },
                });
            }

            return json({ ok: false, error: 'not found' }, 404);
        } catch (e: any) {
            console.error('[room-relay] error:', e?.stack || e);
            return json({ ok: false, error: 'internal error' }, 500);
        }
    },
};

/** 把服务端分配的 seq 写进事件本体；MSG 事件同时写进 message.seq（客户端按它排序） */
function withSeq(evt: unknown, seq: number): Record<string, unknown> {
    const src = (evt && typeof evt === 'object') ? evt as Record<string, unknown> : {};
    const e: Record<string, unknown> = { ...src, seq };
    if (e.type === 'MSG' && e.message && typeof e.message === 'object') {
        e.message = { ...(e.message as Record<string, unknown>), seq };
    }
    return e;
}

/**
 * 原子追加事件：`UPDATE … SET last_seq = last_seq + n … RETURNING last_seq` 一条语句
 * 拿到整段序号（D1 支持 RETURNING，邮局已在使用同一写法），再由 (room_id, seq) 主键保证不重。
 * **落库前把 seq 回写进载荷** —— 客户端只认这个权威序号，不拿自己的时钟排序。
 * 返回追加后的最新 seq；没有事件时返回当前水位。
 */
async function appendEvents(db: D1Database, roomId: string, events: unknown[], now = Date.now()): Promise<number> {
    if (events.length === 0) return (await roomLastSeq(db, roomId)) ?? 0;
    const n = events.length;
    const alloc = await db.prepare(
        `UPDATE rr_rooms SET last_seq = last_seq + ?, last_active_at = ? WHERE room_id = ? RETURNING last_seq`
    ).bind(n, now, roomId).first<{ last_seq: number }>();
    const last = alloc?.last_seq;
    if (typeof last !== 'number') return (await roomLastSeq(db, roomId)) ?? 0;
    const first = last - n + 1;

    const stmts = events.map((evt, i) => {
        const payload = withSeq(evt, first + i);
        return db.prepare(
            `INSERT OR IGNORE INTO rr_events (room_id, seq, kind, from_device, payload, at) VALUES (?, ?, ?, ?, ?, ?)`
        ).bind(
            roomId,
            first + i,
            eventKind(payload),
            clip((payload as any)?.from, 80),
            JSON.stringify(payload),
            now,
        );
    });
    await db.batch(stmts);

    return last;
}
