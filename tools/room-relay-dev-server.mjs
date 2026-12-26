#!/usr/bin/env node
/**
 * 联机中继 · 本地开发服务器（**仅供本地验证，不要当生产用**）
 *
 * 为什么有它：
 *   想先验一遍联机功能，但还没打算部署 Cloudflare Worker —— 这个脚本用内存实现同样的
 *   6 个接口与同样的守卫，起一条命令就能在本机/局域网里跑通两台设备。
 *
 * 用法：
 *   node tools/room-relay-dev-server.mjs              # 默认监听 8787
 *   node tools/room-relay-dev-server.mjs 9000         # 指定端口
 *
 * 然后在 App 的联机大厅里填：http://<这台电脑的局域网IP>:8787
 *   （手机与电脑要在同一个 Wi-Fi；Windows 上用 ipconfig 看 IPv4 地址）
 *
 * 与生产版的差别（因此**不能**拿它当生产）：
 *   · 数据全在内存里，进程一停全丢；
 *   · 没有持久化、没有跨实例一致、没有真正的限流与鉴权；
 *   · 房间码强度、房间过期清理等策略都简化了。
 * 生产请部署 worker/room-relay（Cloudflare Worker + D1）。
 *
 * 复用验证：跑 `node tools/room-relay-smoke.mjs http://127.0.0.1:8787` 应全部通过。
 */
import { createServer } from 'node:http';

const PORT = Number(process.argv[2] || process.env.PORT || 8787);

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ROOM_CODE_LEN = 6;
const MAX_CONTENT_CHARS = 2000;
const MAX_MEMBERS = 8;
const PRESENCE_TTL_MS = 45_000;
const EVENT_TYPES = ['HELLO', 'MSG', 'TYPING', 'PRESENCE', 'GEN_REQ', 'MSG_UPDATE', 'MSG_RECALL', 'PROFILE_UPDATE', 'SYNC_REQ'];

const normalizeRoomCode = (raw) => String(raw ?? '').toUpperCase().replace(/[\s-]/g, '').replace(/I|L/g, '1').replace(/O/g, '0');
const isValidRoomCode = (raw) => {
    const c = normalizeRoomCode(raw);
    return c.length === ROOM_CODE_LEN && [...c].every(ch => ALPHABET.includes(ch));
};
const makeRoomCode = () => Array.from({ length: ROOM_CODE_LEN }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');
const clip = (v, n) => [...String(v ?? '')].slice(0, n).join('');
const BASE64_HINT = /data:[a-z]+\/[a-z0-9.+-]+;base64,/i;
const B64_BLOB = /[A-Za-z0-9+/]{800,}={0,2}/;

/** rooms: roomId → { hostDevice, lastSeq, members: Map<deviceId, member>, events: [] } */
const rooms = new Map();

const json = (res, data, status = 200) => {
    res.writeHead(status, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    });
    res.end(JSON.stringify(data));
};

const readBody = (req) => new Promise((resolve) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); } });
});

/** 与 worker/room-relay/src/guard.ts 的 sanitizeMember 对齐（只留白名单字段） */
function sanitizeMember(raw, now = Date.now()) {
    if (!raw || typeof raw !== 'object') return null;
    const deviceId = clip(raw.deviceId, 80);
    if (!deviceId) return null;
    const chars = Array.isArray(raw.chars) ? raw.chars.slice(0, 12).map(c => {
        const id = clip(c?.id, 80), name = clip(c?.name, 40);
        if (!id || !name) return null;
        return { id, name, avatar: c.avatar ? clip(c.avatar, 600) : undefined, bio: c.bio ? clip(c.bio, 200) : undefined, ownerDevice: deviceId };
    }).filter(Boolean) : [];
    return {
        deviceId,
        userName: clip(raw.userName, 40) || '用户',
        role: raw.role === 'host' || raw.role === 'admin' ? raw.role : 'member',
        title: raw.title ? clip(raw.title, 12) : undefined,
        avatar: raw.avatar ? clip(raw.avatar, 600) : undefined,
        presence: 'online',
        lastSeenAt: now,
        chars,
    };
}

/** 与 worker 的 eventRejectReason 对齐：返回 null 表示通过 */
function eventRejectReason(evt, device, roomId) {
    if (!evt || typeof evt !== 'object') return 'not-object';
    if (typeof evt.id !== 'string' || !evt.id) return 'no-id';
    if (typeof evt.type !== 'string' || !EVENT_TYPES.includes(evt.type)) return 'bad-type';
    if (typeof evt.from !== 'string' || evt.from !== device) return 'forged-from';
    if (typeof evt.roomId === 'string' && evt.roomId !== roomId) return 'room-mismatch';
    const content = evt.type === 'MSG' ? (evt.message?.content ?? '') : (evt.content ?? '');
    if (evt.type === 'MSG' || evt.type === 'MSG_UPDATE') {
        if (!content) return 'empty-content';
        if ([...content].length > MAX_CONTENT_CHARS) return 'content-too-long';
        if (BASE64_HINT.test(content) || B64_BLOB.test(content)) return 'inline-binary';
    }
    if (evt.type === 'MSG' && (typeof evt.message?.uuid !== 'string' || typeof evt.message?.authorId !== 'string')) return 'bad-message';
    return null;
}

const presenceOf = (m, now = Date.now()) => (now - (m.lastSeenAt || 0) <= PRESENCE_TTL_MS ? 'online' : 'offline');
const memberList = (room, now = Date.now()) => [...room.members.values()].map(m => ({ ...m, presence: presenceOf(m, now) }));

const server = createServer(async (req, res) => {
    if (req.method === 'OPTIONS') return json(res, {}, 200);
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const path = url.pathname.replace(/\/+$/, '');
    const ends = (p) => path === p || path.endsWith(p);

    if (req.method === 'GET' && ends('/health')) {
        return json(res, { ok: true, service: 'sullyos-room-relay', protocol: 1, eventTypes: EVENT_TYPES, local: true });
    }

    if (req.method === 'POST' && ends('/room/create')) {
        const body = await readBody(req);
        const device = clip(body.device, 80);
        const member = sanitizeMember({ ...(body.member || {}), deviceId: device, role: 'host' });
        if (!device || !member) return json(res, { ok: false, error: 'bad request' }, 400);
        let roomId = isValidRoomCode(body.roomId) ? normalizeRoomCode(body.roomId) : '';
        for (let i = 0; i < 5; i++) {
            const candidate = roomId || makeRoomCode();
            if (rooms.has(candidate)) { if (roomId) return json(res, { ok: false, error: '房间码已被占用' }, 409); continue; }
            const room = { hostDevice: device, lastSeq: 0, members: new Map(), events: [] };
            room.members.set(device, { ...member, lastSeenAt: Date.now() });
            rooms.set(candidate, room);
            console.log(`[dev-relay] 建房 ${candidate} by ${device}`);
            return json(res, { ok: true, roomId: candidate, hostDeviceId: device, seq: 0, members: memberList(room) });
        }
        return json(res, { ok: false, error: '房间码生成失败' }, 503);
    }

    if (req.method === 'POST' && ends('/room/join')) {
        const body = await readBody(req);
        const device = clip(body.device, 80);
        const roomId = normalizeRoomCode(body.roomId);
        if (!device || !isValidRoomCode(roomId)) return json(res, { ok: false, error: 'bad request' }, 400);
        const room = rooms.get(roomId);
        if (!room) return json(res, { ok: false, error: '房间不存在或已过期' }, 404);
        const member = sanitizeMember({ ...(body.member || {}), deviceId: device });
        if (!member) return json(res, { ok: false, error: 'member 名片不合法（或过大）' }, 400);
        // 角色由服务端判定，不接受客户端自称 admin
        member.role = device === room.hostDevice ? 'host' : 'member';
        if (!room.members.has(device) && room.members.size >= MAX_MEMBERS) {
            return json(res, { ok: false, error: `房间已满（上限 ${MAX_MEMBERS} 人）` }, 409);
        }
        room.members.set(device, { ...member, lastSeenAt: Date.now() });
        console.log(`[dev-relay] 入房 ${roomId} by ${device}（${room.members.size} 人）`);
        return json(res, { ok: true, hostDeviceId: room.hostDevice, seq: room.lastSeq, members: memberList(room) });
    }

    if (req.method === 'POST' && ends('/room/events')) {
        const body = await readBody(req);
        const device = clip(body.device, 80);
        const roomId = normalizeRoomCode(body.roomId);
        const room = rooms.get(roomId);
        if (!room) return json(res, { ok: false, error: '房间不存在或已过期' }, 404);
        if (!room.members.has(device)) return json(res, { ok: false, error: 'not a member' }, 403);
        const list = Array.isArray(body.events) ? body.events.slice(0, 20) : [];
        const accepted = [], rejected = [];
        for (const e of list) {
            const reason = eventRejectReason(e, device, roomId);
            if (reason) rejected.push(reason); else accepted.push(e);
        }
        for (const e of accepted) {
            room.lastSeq += 1;
            const seq = room.lastSeq;
            const payload = { ...e, seq };
            if (payload.type === 'MSG' && payload.message) payload.message = { ...payload.message, seq };
            room.events.push(payload);
        }
        room.members.get(device).lastSeenAt = Date.now();
        return json(res, { ok: true, accepted: accepted.length, rejected: rejected.length, seq: room.lastSeq });
    }

    if (req.method === 'GET' && ends('/room/events')) {
        const device = clip(url.searchParams.get('device'), 80);
        const roomId = normalizeRoomCode(url.searchParams.get('roomId'));
        const room = rooms.get(roomId);
        if (!room) return json(res, { ok: false, error: '房间不存在或已过期' }, 404);
        if (!room.members.has(device)) return json(res, { ok: false, error: 'not a member' }, 403);
        const since = Math.max(0, parseInt(url.searchParams.get('since') || '0', 10) || 0);
        room.members.get(device).lastSeenAt = Date.now();
        return json(res, {
            ok: true,
            events: room.events.filter(e => e.seq > since).slice(0, 200),
            seq: room.lastSeq,
            members: memberList(room),
        });
    }

    if (req.method === 'POST' && ends('/room/heartbeat')) {
        const body = await readBody(req);
        const roomId = normalizeRoomCode(body.roomId);
        const room = rooms.get(roomId);
        if (!room) return json(res, { ok: false, error: '房间不存在或已过期' }, 404);
        const device = clip(body.device, 80);
        if (!room.members.has(device)) return json(res, { ok: false, error: 'not a member' }, 403);
        room.members.get(device).lastSeenAt = Date.now();
        return json(res, { ok: true, seq: room.lastSeq });
    }

    if (req.method === 'POST' && ends('/room/leave')) {
        const body = await readBody(req);
        const device = clip(body.device, 80);
        const roomId = normalizeRoomCode(body.roomId);
        const room = rooms.get(roomId);
        if (!room) return json(res, { ok: false, error: '房间不存在或已过期' }, 404);
        room.members.delete(device);
        if (room.members.size === 0) {
            rooms.delete(roomId);
            console.log(`[dev-relay] 房间 ${roomId} 已销毁（最后一人离开）`);
            return json(res, { ok: true, closed: true });
        }
        return json(res, { ok: true, closed: false, members: memberList(room) });
    }

    return json(res, { ok: false, error: 'not found' }, 404);
});

server.listen(PORT, () => {
    console.log(`\n联机中继（本地开发版）已启动：http://127.0.0.1:${PORT}`);
    console.log(`同一 Wi-Fi 下的设备请填：http://<本机局域网IP>:${PORT}`);
    console.log(`自检：node tools/room-relay-smoke.mjs http://127.0.0.1:${PORT}`);
    console.log('注意：内存态，进程一停数据全丢；仅供验证，不可当生产。\n');
});
