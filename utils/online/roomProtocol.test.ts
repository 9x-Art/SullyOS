import { describe, expect, it } from 'vitest';
import {
    ROOM_PROTOCOL_VERSION,
    canAuthorUpdateMessage,
    findsMyCharName,
    isValidRoomCode,
    makeEventBase,
    makeRoomCode,
    mentionsMyChar,
    normalizeRoomCode,
    parseRoomEvent,
    sortBySeq,
    type RoomMessage,
} from './roomProtocol';

const msg = (over: Partial<RoomMessage> = {}): RoomMessage => ({
    uuid: 'm1', seq: 1, originDevice: 'devA', authorKind: 'char',
    authorId: 'char1', authorName: '阿雪', type: 'text', content: '在', at: 1,
    ...over,
});

describe('房间码', () => {
    it('生成的房间码长度正确且只含 Crockford 字符（不含 I/L/O/U）', () => {
        for (let i = 0; i < 50; i++) {
            const code = makeRoomCode(6, () => 0.01 * i);
            expect(code).toHaveLength(6);
            expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
        }
    });

    it('归一化用户手输：小写、空格、连字符、易混字符都纠正', () => {
        expect(normalizeRoomCode('ab c-1o')).toBe('ABC10');
        expect(normalizeRoomCode('i l 0')).toBe('110');
    });

    it('校验长度与字符合法性', () => {
        expect(isValidRoomCode('ABC123')).toBe(true);
        expect(isValidRoomCode('abc 1-23')).toBe(true);
        expect(isValidRoomCode('ABC12')).toBe(false);
        expect(isValidRoomCode('ABC12!')).toBe(false);
    });
});

describe('事件校验（对端与中继都不可信）', () => {
    it('丢弃缺字段/未知类型/未来版本的事件', () => {
        expect(parseRoomEvent(null)).toBeNull();
        expect(parseRoomEvent('字符串')).toBeNull();
        expect(parseRoomEvent({})).toBeNull();
        expect(parseRoomEvent({ id: 'e1', roomId: 'R1', from: 'd1', type: '摸鱼' })).toBeNull();
        expect(parseRoomEvent({ v: 99, id: 'e1', roomId: 'R1', from: 'd1', type: 'MSG', message: msg() })).toBeNull();
    });

    it('MSG 缺正文或作者时丢弃', () => {
        const base = { id: 'e1', roomId: 'R1', from: 'd1', type: 'MSG' };
        expect(parseRoomEvent({ ...base, message: { uuid: 'm1' } })).toBeNull();
        expect(parseRoomEvent({ ...base, message: undefined })).toBeNull();
    });

    it('通过合法事件并补齐版本与时间戳', () => {
        const parsed = parseRoomEvent({ id: 'e1', roomId: 'R1', from: 'd1', type: 'MSG', message: msg() });
        expect(parsed).not.toBeNull();
        expect(parsed!.v).toBe(ROOM_PROTOCOL_VERSION);
        expect(typeof parsed!.at).toBe('number');
    });

    it('GEN_REQ 校验核心字段并保留触发原因', () => {
        const ok = parseRoomEvent({ id: 'e', roomId: 'R', from: 'd', type: 'GEN_REQ', targetCharId: 'c1', ownerDevice: 'devA', reason: 'name-in-text' });
        expect(ok).toMatchObject({ type: 'GEN_REQ', targetCharId: 'c1', reason: 'name-in-text' });
        expect(parseRoomEvent({ id: 'e', roomId: 'R', from: 'd', type: 'GEN_REQ', targetCharId: 'c1' })).toBeNull();
    });

    it('构造基础事件带版本与自增 id', () => {
        const a = makeEventBase('MSG', 'R1', 'devA');
        const b = makeEventBase('MSG', 'R1', 'devA');
        expect(a.v).toBe(ROOM_PROTOCOL_VERSION);
        expect(a.id).not.toBe(b.id);
    });
});

describe('权限与顺序', () => {
    it('只有生成者能改自己的消息', () => {
        expect(canAuthorUpdateMessage(msg({ originDevice: 'devA' }), 'devA')).toBe(true);
        expect(canAuthorUpdateMessage(msg({ originDevice: 'devA' }), 'devB')).toBe(false);
        expect(canAuthorUpdateMessage(msg(), '')).toBe(false);
    });

    it('按 seq 排序，缺 seq 的排到末尾', () => {
        const sorted = sortBySeq([{ seq: 3 }, { seq: 1 }, { seq: 0 }, { seq: 2 }]);
        expect(sorted.map(x => x.seq)).toEqual([0, 1, 2, 3]);
    });
});

describe('@ 与点名判定（只在归属设备上调用）', () => {
    it('mentionsMyChar 只在 @ 到我方角色时返回该角色', () => {
        expect(mentionsMyChar(msg({ mentions: ['charX', 'char2'] }), ['char2'])).toBe('char2');
        expect(mentionsMyChar(msg({ mentions: ['charX'] }), ['char2'])).toBeNull();
        expect(mentionsMyChar(msg({}), ['char2'])).toBeNull();
    });

    it('findsMyCharName 按名字命中，空名字不误伤', () => {
        const mine = [{ id: 'c1', name: '阿雪' }, { id: 'c2', name: '' }];
        expect(findsMyCharName('阿雪你怎么看', mine)).toBe('c1');
        expect(findsMyCharName('没人提我', mine)).toBeNull();
        expect(findsMyCharName('', mine)).toBeNull();
    });
});

describe('耳语 whisperTo 字段校验', () => {
    const baseMsg = {
        uuid: 'w1', seq: 1, originDevice: 'dev-b', authorKind: 'char' as const,
        authorId: 'c-xue', authorName: '阿雪', type: 'text' as const, content: '悄悄话', at: 1,
    };
    it('whisperTo 合法字符串通过', () => {
        const evt = { v: 1, id: 'e1', type: 'MSG', roomId: 'ABC123', from: 'dev-b', at: 1, message: { ...baseMsg, whisperTo: 'dev-a' } };
        const parsed = parseRoomEvent(evt);
        expect(parsed && parsed.type === 'MSG' ? parsed.message.whisperTo : undefined).toBe('dev-a');
    });
    it('whisperTo 类型不对 → 丢弃', () => {
        const evt = { v: 1, id: 'e2', type: 'MSG', roomId: 'ABC123', from: 'dev-b', at: 1, message: { ...baseMsg, whisperTo: 42 } };
        expect(parseRoomEvent(evt)).toBeNull();
    });
});
