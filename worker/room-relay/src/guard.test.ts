import { describe, expect, it } from 'vitest';
import {
    MAX_BATCH_EVENTS,
    MAX_CONTENT_CHARS,
    MAX_MEMBERS,
    PROTOCOL_VERSION,
    computePresence,
    eventKind,
    eventRejectReason,
    filterEvents,
    isValidRoomCode,
    makeRoomCode,
    normalizeRoomCode,
    sanitizeMember,
} from './guard';

const T0 = 1_700_000_000_000;
const DEV = 'dev-abc';
const ROOM = 'ABC123';

const msgEvent = (over: Record<string, unknown> = {}) => ({
    v: 1, id: 'e1', type: 'MSG', roomId: ROOM, from: DEV, at: T0,
    message: {
        uuid: 'm1', seq: 1, originDevice: DEV, authorKind: 'localUser', authorId: DEV,
        authorName: '我', type: 'text', content: '大家好', at: T0,
    },
    ...over,
});

describe('房间码', () => {
    it('6 位 base32，且不含易混字符 I/L/O/U', () => {
        for (let i = 0; i < 60; i++) {
            const code = makeRoomCode(() => (i % 31) / 31);
            expect(code).toHaveLength(6);
            expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
        }
    });

    it('归一化与校验：纠正 I/L→1、O→0，去掉空格连字符', () => {
        expect(normalizeRoomCode(' ab c-1o ')).toBe('ABC10');
        expect(isValidRoomCode('abc123')).toBe(true);
        expect(isValidRoomCode('abc12')).toBe(false);
    });

    it('字母表里没有 U（Crockford 特意剔除），含 U 的码应当判非法', () => {
        expect(isValidRoomCode('ABC12U')).toBe(false);
        expect(isValidRoomCode('ABC12V')).toBe(true);
    });
});

describe('成员名片白名单（隐私红线）', () => {
    it('只保留白名单字段，多余的（人设全文/记忆）一律丢掉', () => {
        const m = sanitizeMember({
            deviceId: DEV,
            userName: '小A',
            systemPrompt: '这是完整人设，绝不许过境',
            memories: ['记忆1', '记忆2'],
            title: '群主',
            chars: [{ id: 'c1', name: '阿雪', systemPrompt: '角色的完整人设', memories: ['私密记忆'] }],
        }, T0);

        expect(m).not.toBeNull();
        expect(m!.deviceId).toBe(DEV);
        expect(m!.title).toBe('群主');
        expect((m as any).systemPrompt).toBeUndefined();
        expect((m as any).memories).toBeUndefined();
        expect(m!.chars[0]).toEqual({ id: 'c1', name: '阿雪', avatar: undefined, bio: undefined, ownerDevice: DEV });
        expect((m!.chars[0] as any).systemPrompt).toBeUndefined();
    });

    it('presence 一律由服务端判定，不信客户端自称', () => {
        const m = sanitizeMember({ deviceId: DEV, userName: 'A', presence: 'online', lastSeenAt: 0 }, T0);
        expect(m!.presence).toBe('online');
        expect(m!.lastSeenAt).toBe(T0);
    });

    it('缺 deviceId 或名片过大（头像塞 base64）时拒收', () => {
        expect(sanitizeMember({ userName: '没有设备号' }, T0)).toBeNull();
        expect(sanitizeMember({ deviceId: DEV, avatar: 'x'.repeat(9000) }, T0)).toBeNull();
    });

    it('角色名片条数有上限，非法项被剔除', () => {
        const chars = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, name: `角色${i}` }));
        chars.push({ id: '', name: '坏角色' } as any);
        const m = sanitizeMember({ deviceId: DEV, userName: 'A', chars }, T0);
        expect(m!.chars).toHaveLength(12);
        expect(m!.chars.every(c => c.id && c.name)).toBe(true);
    });

    it('role 只认 host/admin，其余回落 member', () => {
        expect(sanitizeMember({ deviceId: DEV, role: 'admin' }, T0)!.role).toBe('admin');
        expect(sanitizeMember({ deviceId: DEV, role: '超级管理员' }, T0)!.role).toBe('member');
    });
});

describe('事件守卫', () => {
    it('正常消息放行', () => {
        expect(eventRejectReason(msgEvent(), DEV, ROOM)).toBeNull();
    });

    it('身份不能伪造：from 与自己不一致一律拒', () => {
        expect(eventRejectReason(msgEvent({ from: 'dev-别人' }), DEV, ROOM)).toBe('forged-from');
    });

    it('房间不匹配 / 未知类型 / 未来版本 / 缺 id 都拒', () => {
        expect(eventRejectReason(msgEvent({ roomId: 'ZZZ999' }), DEV, ROOM)).toBe('room-mismatch');
        expect(eventRejectReason(msgEvent({ type: '摸鱼' }), DEV, ROOM)).toBe('bad-type');
        expect(eventRejectReason(msgEvent({ v: PROTOCOL_VERSION + 1 }), DEV, ROOM)).toBe('future-version');
        expect(eventRejectReason(msgEvent({ id: '' }), DEV, ROOM)).toBe('no-id');
    });

    it('中继不是图床：base64 图片与超长正文一律拒', () => {
        const b64 = `data:image/jpeg;base64,${'A'.repeat(900)}`;
        expect(eventRejectReason(msgEvent({ message: { ...msgEvent().message, content: b64 } }), DEV, ROOM)).toBe('inline-binary');
        const longText = '字'.repeat(MAX_CONTENT_CHARS + 1);
        expect(eventRejectReason(msgEvent({ message: { ...msgEvent().message, content: longText } }), DEV, ROOM)).toBe('content-too-long');
        // 无 data: 前缀但明显是裸 base64 大块，同样拒（模型偶尔会这么吐）
        expect(eventRejectReason(msgEvent({ message: { ...msgEvent().message, content: 'A'.repeat(900) } }), DEV, ROOM)).toBe('inline-binary');
    });

    it('MSG 缺 uuid/authorId 时拒', () => {
        expect(eventRejectReason(msgEvent({ message: { ...msgEvent().message, uuid: '' } }), DEV, ROOM)).toBe('bad-message');
        expect(eventRejectReason(msgEvent({ message: { ...msgEvent().message, authorId: undefined } }), DEV, ROOM)).toBe('bad-message');
    });

    it('GEN_REQ / TYPING / MSG_RECALL / SYNC_REQ 的字段校验', () => {
        const base = { v: 1, roomId: ROOM, from: DEV, at: T0 };
        expect(eventRejectReason({ ...base, id: 'g1', type: 'GEN_REQ', targetCharId: 'c1', ownerDevice: 'devB' }, DEV, ROOM)).toBeNull();
        expect(eventRejectReason({ ...base, id: 'g2', type: 'GEN_REQ', targetCharId: 'c1' }, DEV, ROOM)).toBe('bad-genreq');
        expect(eventRejectReason({ ...base, id: 't1', type: 'TYPING', authorId: 'c1', on: true }, DEV, ROOM)).toBeNull();
        expect(eventRejectReason({ ...base, id: 't2', type: 'TYPING', authorId: 'c1', on: 'yes' }, DEV, ROOM)).toBe('bad-typing');
        expect(eventRejectReason({ ...base, id: 'r1', type: 'MSG_RECALL', uuid: 'm1' }, DEV, ROOM)).toBeNull();
        expect(eventRejectReason({ ...base, id: 'r2', type: 'MSG_RECALL' }, DEV, ROOM)).toBe('bad-recall');
        expect(eventRejectReason({ ...base, id: 's1', type: 'SYNC_REQ', lastSeq: 3 }, DEV, ROOM)).toBeNull();
        expect(eventRejectReason({ ...base, id: 's2', type: 'SYNC_REQ', lastSeq: '3' }, DEV, ROOM)).toBe('bad-syncreq');
    });

    it('批量裁剪：一次最多 MAX_BATCH_EVENTS 条，且逐条过滤', () => {
        const list = [
            ...Array.from({ length: MAX_BATCH_EVENTS + 5 }, (_, i) => msgEvent({ id: `ok${i}` })),
            msgEvent({ id: 'forged', from: 'dev-别人' }),
        ];
        const { accepted, rejected } = filterEvents(list, DEV, ROOM);
        expect(accepted).toHaveLength(MAX_BATCH_EVENTS);
        expect(rejected).toHaveLength(0);   // 超出的部分是被"截断"，不是"拒收"
    });

    it('filterEvents 能挑出混在合法事件里的伪造事件', () => {
        const { accepted, rejected } = filterEvents([msgEvent(), msgEvent({ id: 'bad', from: 'dev-别人' })], DEV, ROOM);
        expect(accepted).toHaveLength(1);
        expect(rejected).toEqual(['forged-from']);
    });
});

describe('在线状态与辅助', () => {
    it('45 秒内有活跃算在线，超时算离线', () => {
        expect(computePresence(T0, T0 + 1000)).toBe('online');
        expect(computePresence(T0, T0 + 45_001)).toBe('offline');
        expect(computePresence(0, T0)).toBe('offline');
    });

    it('eventKind 兜底 unknown', () => {
        expect(eventKind({ type: 'MSG' })).toBe('MSG');
        expect(eventKind({})).toBe('unknown');
    });

    it('房间人数上限是 8（3 真人房留足余量）', () => {
        expect(MAX_MEMBERS).toBe(8);
    });
});
