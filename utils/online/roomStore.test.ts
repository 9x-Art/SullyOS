import { beforeEach, describe, expect, it } from 'vitest';
import {
    TYPING_TTL_MS,
    getOnlineDeviceId,
    hasActiveRoom,
    remoteChars,
    resetOnlineDeviceId,
    roomStore,
} from './roomStore';
import type { RoomEvent, RoomMember, RoomMessage } from './roomProtocol';

const T0 = 1_700_000_000_000;

const member = (deviceId: string, over: Partial<RoomMember> = {}): RoomMember => ({
    deviceId, userName: deviceId, role: 'member', chars: [],
    presence: 'online', lastSeenAt: T0, ...over,
});

const message = (uuid: string, seq: number, over: Partial<RoomMessage> = {}): RoomMessage => ({
    uuid, seq, originDevice: 'devA', authorKind: 'localUser', authorId: 'devA',
    authorName: '我', type: 'text', content: uuid, at: T0, ...over,
});

beforeEach(() => roomStore.clear());

describe('联机身份', () => {
    it('同一个 deviceId 稳定复用，重置后换新', () => {
        const a = getOnlineDeviceId();
        expect(getOnlineDeviceId()).toBe(a);
        resetOnlineDeviceId();
        expect(getOnlineDeviceId()).toBeTruthy();
    });
});

describe('房间与成员', () => {
    it('开房后 hasActiveRoom 为真，退出后为假', () => {
        expect(hasActiveRoom()).toBe(false);
        roomStore.openRoom(
            { roomId: 'ABC123', hostDeviceId: 'devA', myDeviceId: 'devA', role: 'host', createdAt: T0 },
            [member('devA')],
        );
        expect(hasActiveRoom()).toBe(true);
        roomStore.clear();
        expect(hasActiveRoom()).toBe(false);
    });

    it('upsertMember 按 deviceId 更新而不是新增', () => {
        roomStore.openRoom(
            { roomId: 'R', hostDeviceId: 'devA', myDeviceId: 'devA', role: 'host', createdAt: T0 },
            [member('devA')],
        );
        roomStore.upsertMember(member('devA', { userName: '改名了', title: '群主' }));
        const all = roomStore.get().members;
        expect(all).toHaveLength(1);
        expect(all[0]).toMatchObject({ userName: '改名了', title: '群主' });
    });

    it('mergeMembers 合并对端成员表且不动本地未知成员', () => {
        roomStore.openRoom(
            { roomId: 'R', hostDeviceId: 'devA', myDeviceId: 'devA', role: 'host', createdAt: T0 },
            [member('devA')],
        );
        roomStore.mergeMembers([member('devA', { userName: 'A' }), member('devB'), { ...member('bad'), deviceId: undefined as any }]);
        expect(roomStore.get().members.map(m => m.deviceId).sort()).toEqual(['devA', 'devB']);
    });

    it('setPresence 会更新在线状态与最后活跃时间', () => {
        roomStore.openRoom(
            { roomId: 'R', hostDeviceId: 'devA', myDeviceId: 'devA', role: 'host', createdAt: T0 },
            [member('devB', { presence: 'online' })],
        );
        roomStore.setPresence('devB', 'offline', T0 + 100);
        expect(roomStore.get().members[0]).toMatchObject({ presence: 'offline', lastSeenAt: T0 + 100 });
    });

    it('remoteChars 只返回别人的成员', () => {
        roomStore.openRoom(
            { roomId: 'R', hostDeviceId: 'devA', myDeviceId: 'devA', role: 'host', createdAt: T0 },
            [member('devA'), member('devB'), member('devC')],
        );
        expect(remoteChars('devA').map(m => m.deviceId)).toEqual(['devB', 'devC']);
    });
});

describe('消息镜像', () => {
    it('按 uuid 去重、按 seq 排序、推进水位；重复投递以服务端最新版本覆盖', () => {
        roomStore.upsertMessages([message('m3', 3), message('m1', 1), message('m2', 2)]);
        roomStore.upsertMessages([message('m2', 2, { content: '服务端最新版本' })]);
        const snap = roomStore.get();
        expect(snap.messages.map(m => m.uuid)).toEqual(['m1', 'm2', 'm3']);
        expect(snap.lastSeq).toBe(3);
        expect(snap.messages[1].content).toBe('服务端最新版本');
    });

    it('编辑与撤回只影响目标消息', () => {
        roomStore.upsertMessages([message('m1', 1), message('m2', 2)]);
        roomStore.replaceMessageContent('m1', '改过了');
        roomStore.removeMessage('m2');
        const snap = roomStore.get();
        expect(snap.messages).toHaveLength(1);
        expect(snap.messages[0].content).toBe('改过了');
    });

    it('setLastSeq 只前进不后退（水位不会被旧响应拉回去）', () => {
        roomStore.setLastSeq(10);
        roomStore.setLastSeq(4);
        expect(roomStore.get().lastSeq).toBe(10);
    });
});

describe('输入中状态', () => {
    it('到期后 prune 掉，未到期的保留', () => {
        roomStore.setTyping('devB', true, T0);
        roomStore.setTyping('devC', true, T0 + TYPING_TTL_MS);
        expect(roomStore.typingNames(T0 + 1000)).toEqual(['devB', 'devC']);

        const expired = roomStore.pruneTyping(T0 + TYPING_TTL_MS + 1);
        expect(expired).toEqual(['devB']);
        expect(roomStore.typingNames(T0 + TYPING_TTL_MS + 2)).toEqual(['devC']);
    });

    it('关掉输入中即移除', () => {
        roomStore.setTyping('devB', true, T0);
        roomStore.setTyping('devB', false, T0);
        expect(roomStore.typingNames(T0)).toEqual([]);
    });
});

describe('等待对方生成 / 离线队列', () => {
    it('pendingGen 按角色去重、可解析', () => {
        roomStore.addPendingGen({ requestId: 'r1', targetCharId: 'c1', askedAt: T0 });
        roomStore.addPendingGen({ requestId: 'r1', targetCharId: 'c1', askedAt: T0 + 1 });
        expect(roomStore.get().pendingGen).toHaveLength(1);
        roomStore.resolvePendingGen('c1');
        expect(roomStore.get().pendingGen).toHaveLength(0);
    });

    it('outbox 取出即清空，失败可回填到队首保持顺序', () => {
        const evt = (id: string): RoomEvent => ({ v: 1, id, type: 'MSG', roomId: 'R', from: 'me', at: T0 } as RoomEvent);
        roomStore.enqueueOutgoing(evt('e1'));
        roomStore.enqueueOutgoing(evt('e2'));
        const taken = roomStore.takeOutbox();
        expect(taken.map(e => e.id)).toEqual(['e1', 'e2']);
        expect(roomStore.get().outbox).toHaveLength(0);

        roomStore.enqueueOutgoing(evt('e3'));
        roomStore.requeueOutgoing(taken);
        expect(roomStore.get().outbox.map(e => e.id)).toEqual(['e1', 'e2', 'e3']);
    });
});

describe('持久化', () => {
    it('开房后落 localStorage，输入中状态不持久化', () => {
        roomStore.openRoom(
            { roomId: 'PERSIST1', hostDeviceId: 'devA', myDeviceId: 'devA', role: 'host', createdAt: T0 },
            [member('devA')],
        );
        roomStore.setTyping('devB', true, T0);
        const raw = JSON.parse(localStorage.getItem('sully_room_state_v1') || '{}');
        expect(raw.room.roomId).toBe('PERSIST1');
        expect(raw.typing).toEqual({});
    });
});
