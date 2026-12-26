import { describe, expect, it } from 'vitest';
import {
    AUTO_SPEAK_LIMIT_BOUNDS,
    DEFAULT_AUTO_SPEAK_LIMITS,
    ONLINE_CHAR_PREFIX,
    ONLINE_USER_PREFIX,
    buildShadowChars,
    clampAutoSpeakLimits,
    decideSpeak,
    isOnlineShadowId,
    localMessageToRoom,
    onlineCharCharId,
    onlineUserCharId,
    ownerDeviceOfShadowId,
    unansweredRemoteNames,
    roomMessageToLocal,
} from './groupBridge';
import type { Message } from '../../types';
import type { RoomMember, RoomMessage } from './roomProtocol';

const ME = 'dev-me';
const FRIEND = 'dev-friend';

const member = (over: Partial<RoomMember> = {}): RoomMember => ({
    deviceId: FRIEND, userName: '小林', role: 'member', presence: 'online',
    lastSeenAt: 0, chars: [{ id: 'c-xue', name: '阿雪', bio: '冷淡但心软', ownerDevice: FRIEND }],
    ...over,
});

const roomMsg = (over: Partial<RoomMessage> = {}): RoomMessage => ({
    uuid: 'm1', seq: 1, originDevice: FRIEND, authorKind: 'remoteUser',
    authorId: FRIEND, authorName: '小林', type: 'text', content: '在吗', at: 1000,
    ...over,
});

describe('影子角色 id', () => {
    it('前缀可识别，且能反查归属设备', () => {
        const members = [member()];
        expect(isOnlineShadowId(onlineUserCharId(FRIEND))).toBe(true);
        expect(isOnlineShadowId(onlineCharCharId('c-xue'))).toBe(true);
        expect(isOnlineShadowId('c-xue')).toBe(false);
        expect(ownerDeviceOfShadowId(onlineUserCharId(FRIEND), members)).toBe(FRIEND);
        expect(ownerDeviceOfShadowId(onlineCharCharId('c-xue'), members)).toBe(FRIEND);
        expect(ownerDeviceOfShadowId(onlineCharCharId('不存在'), members)).toBeNull();
    });

    it('影子 id 不会与本地角色 id 撞车（带前缀）', () => {
        expect(onlineUserCharId(ME).startsWith(ONLINE_USER_PREFIX)).toBe(true);
        expect(onlineCharCharId('c1').startsWith(ONLINE_CHAR_PREFIX)).toBe(true);
    });
});

describe('buildShadowChars', () => {
    it('把对方本人与对方角色都包成角色档案，且跳过自己', () => {
        const chars = buildShadowChars([member(), member({ deviceId: ME, userName: '我' })], ME);
        expect(chars.map(c => c.id)).toEqual([
            onlineUserCharId(FRIEND),
            onlineCharCharId('c-xue'),
        ]);
        expect(chars[0]).toMatchObject({ name: '小林', systemPrompt: '', memories: [] });
        expect(chars[1]).toMatchObject({ name: '阿雪', description: '冷淡但心软' });
    });

    it('缺名字/缺 id 的角色卡被跳过，不产生半成品影子', () => {
        const chars = buildShadowChars([
            member({ chars: [{ id: '', name: '坏' } as any, { id: 'c2', name: '' } as any, { id: 'c3', name: '可用' } as any] }),
        ], ME);
        expect(chars.map(c => c.id)).toEqual([onlineUserCharId(FRIEND), onlineCharCharId('c3')]);
    });

    it('没有名单/空角色也返回对方本人的影子', () => {
        const chars = buildShadowChars([member({ chars: undefined as any, userName: '' })], ME);
        expect(chars).toHaveLength(1);
        expect(chars[0].name).toBe('朋友');
    });
});

describe('localMessageToRoom', () => {
    const base = (over: Partial<Message> = {}): Message => ({
        id: 7, charId: 'user', role: 'user', type: 'text', content: '你好',
        timestamp: 5000, ...over,
    } as Message);

    it('用户文本消息 → 房间消息，作者是本人', () => {
        const r = localMessageToRoom(base(), { myDeviceId: ME, authorId: ME, authorName: '我' });
        expect(r).toMatchObject({
            originDevice: ME, authorKind: 'localUser', authorId: ME, seq: 0, content: '你好', at: 5000,
        });
    });

    it('角色消息 → authorKind=char', () => {
        const r = localMessageToRoom(base({ charId: 'c-xue', role: 'assistant' }), { myDeviceId: ME, authorId: ME, authorName: '我' });
        expect(r).toMatchObject({ authorKind: 'char', authorId: 'c-xue' });
    });

    it('图片/系统卡片等不可同步类型返回 null', () => {
        expect(localMessageToRoom(base({ type: 'image' as any, content: 'data:image/jpeg;base64,AAA' }), { myDeviceId: ME, authorId: ME, authorName: '我' })).toBeNull();
        expect(localMessageToRoom(base({ type: 'group_topic_card' as any }), { myDeviceId: ME, authorId: ME, authorName: '我' })).toBeNull();
    });

    it('红包暂不同步（共享可变状态，需房主权威结算，属 P2）', () => {
        const packet = base({ type: 'transfer' as any, content: '', metadata: { packet: { totalAmount: 10 } } } as any);
        expect(localMessageToRoom(packet, { myDeviceId: ME, authorId: ME, authorName: '我' })).toBeNull();
    });

    it('表情包可以同步（纯内容，无歧义）', () => {
        const r = localMessageToRoom(base({ type: 'emoji' as any, content: 'https://img/x.png' }), { myDeviceId: ME, authorId: ME, authorName: '我' });
        expect(r!.type).toBe('emoji');
    });

    it('含 base64 / 空正文一律不发（中继不是图床）', () => {
        expect(localMessageToRoom(base({ content: 'data:image/png;base64,AAAA' }), { myDeviceId: ME, authorId: ME, authorName: '我' })).toBeNull();
        expect(localMessageToRoom(base({ content: '   ' }), { myDeviceId: ME, authorId: ME, authorName: '我' })).toBeNull();
    });

    it('已带 onlineUuid 的消息沿用同一个 uuid（重发不产生重复气泡）', () => {
        const m = base({ metadata: { onlineUuid: 'uuid-1' } } as any);
        const a = localMessageToRoom(m, { myDeviceId: ME, authorId: ME, authorName: '我' });
        const b = localMessageToRoom(m, { myDeviceId: ME, authorId: ME, authorName: '我' });
        expect(a!.uuid).toBe('uuid-1');
        expect(a!.uuid).toBe(b!.uuid);
    });

    it('心声（metadata.innerVoice）绝不随广播出设备 —— 这是隐私红线', () => {
        const m = base({ charId: 'c-xue', role: 'assistant', metadata: { innerVoice: '其实我很难过' } } as any);
        const r = localMessageToRoom(m, { myDeviceId: ME, authorId: ME, authorName: '我' });
        expect(r).not.toBeNull();
        expect(JSON.stringify(r)).not.toContain('其实我难过');
        expect((r as any).metadata).toBeUndefined();
    });
});

describe('roomMessageToLocal', () => {
    it('远端真人的话存成成员气泡（不能变成"我发的"）', () => {
        const local = roomMessageToLocal(roomMsg(), { groupId: 'g1', myDeviceId: ME });
        expect(local.role).toBe('assistant');
        expect(local.charId).toBe(onlineUserCharId(FRIEND));
        expect(local.groupId).toBe('g1');
        expect((local.metadata as any).online.uuid).toBe('m1');
    });

    it('远端角色的话映射成影子角色 id', () => {
        const local = roomMessageToLocal(roomMsg({ authorKind: 'char', authorId: 'c-xue' }), { groupId: 'g1', myDeviceId: ME });
        expect(local.charId).toBe(onlineCharCharId('c-xue'));
        expect(local.role).toBe('assistant');
    });

    it('我自己的消息与本机角色消息保持原身份', () => {
        expect(roomMessageToLocal(roomMsg({ originDevice: ME, authorKind: 'localUser', authorId: ME }), { groupId: 'g1', myDeviceId: ME }))
            .toMatchObject({ charId: 'user', role: 'user' });
        expect(roomMessageToLocal(roomMsg({ originDevice: ME, authorKind: 'char', authorId: 'c-mine' }), { groupId: 'g1', myDeviceId: ME }))
            .toMatchObject({ charId: 'c-mine', role: 'assistant' });
    });
});

describe('自动接话闸门（可调 + 归一化）', () => {
    it('没填就用默认：12 秒 / 10 分钟 6 次', () => {
        expect(clampAutoSpeakLimits()).toEqual(DEFAULT_AUTO_SPEAK_LIMITS);
        expect(clampAutoSpeakLimits(null)).toEqual(DEFAULT_AUTO_SPEAK_LIMITS);
    });

    it('默认值本身落在允许范围内（否则用户永远调不回去）', () => {
        const d = DEFAULT_AUTO_SPEAK_LIMITS;
        expect(d.cooldownMs).toBeGreaterThanOrEqual(AUTO_SPEAK_LIMIT_BOUNDS.cooldownMs[0]);
        expect(d.cooldownMs).toBeLessThanOrEqual(AUTO_SPEAK_LIMIT_BOUNDS.cooldownMs[1]);
        expect(d.maxPerWindow).toBeGreaterThanOrEqual(AUTO_SPEAK_LIMIT_BOUNDS.maxPerWindow[0]);
        expect(d.maxPerWindow).toBeLessThanOrEqual(AUTO_SPEAK_LIMIT_BOUNDS.maxPerWindow[1]);
    });

    it('用户填的值被保留（取整）', () => {
        expect(clampAutoSpeakLimits({ cooldownMs: 30_000, windowMs: 300_000, maxPerWindow: 3 }))
            .toEqual({ cooldownMs: 30_000, windowMs: 300_000, maxPerWindow: 3 });
        expect(clampAutoSpeakLimits({ cooldownMs: 5_500.7 }).cooldownMs).toBe(5_501);
    });

    it('越界夹到边界：间隔不低于 2 秒（再快就是在烧 API 额度）', () => {
        expect(clampAutoSpeakLimits({ cooldownMs: 0 }).cooldownMs).toBe(2_000);
        expect(clampAutoSpeakLimits({ cooldownMs: 999_999_999 }).cooldownMs).toBe(10 * 60_000);
        expect(clampAutoSpeakLimits({ maxPerWindow: 0 }).maxPerWindow).toBe(1);
        expect(clampAutoSpeakLimits({ maxPerWindow: 9999 }).maxPerWindow).toBe(100);
    });

    it('填了乱七八糟的东西也回落默认，不会把闸门弄坏', () => {
        expect(clampAutoSpeakLimits({ cooldownMs: NaN, maxPerWindow: 'abc' as any }))
            .toEqual(DEFAULT_AUTO_SPEAK_LIMITS);
    });
});

describe('decideSpeak（只在归属设备上调用）', () => {
    const mine = [{ id: 'c-mine', name: '小满' }];

    it('自己发的消息不自我触发', () => {
        const d = decideSpeak({ policy: 'auto', message: roomMsg({ originDevice: ME }), myDeviceId: ME, myChars: mine });
        expect(d).toEqual({ speak: false, reason: 'self' });
    });

    it('被 @ 到：任何策略都必须回（社交礼貌底线）', () => {
        for (const policy of ['off', 'mention', 'auto'] as const) {
            const d = decideSpeak({
                policy, myDeviceId: ME, myChars: mine,
                message: roomMsg({ mentions: ['c-mine'] }),
            });
            expect(d.speak).toBe(true);
            expect(d.charId).toBe('c-mine');
        }
    });

    it('off 策略下没被 @ 就不接话', () => {
        const d = decideSpeak({ policy: 'off', message: roomMsg(), myDeviceId: ME, myChars: mine });
        expect(d).toEqual({ speak: false, reason: 'policy-off' });
    });

    it('mention 策略：文本出现角色名字时按概率接', () => {
        const hit = decideSpeak({
            policy: 'mention', myDeviceId: ME, myChars: mine,
            message: roomMsg({ content: '小满你觉得呢' }), rng: () => 0.1,
        });
        expect(hit).toMatchObject({ speak: true, charId: 'c-mine', reason: 'name' });

        const miss = decideSpeak({
            policy: 'mention', myDeviceId: ME, myChars: mine,
            message: roomMsg({ content: '小满你觉得呢' }), rng: () => 0.9,
        });
        expect(miss.speak).toBe(false);
    });

    it('auto 策略：没人叫也会按概率主动接话', () => {
        const d = decideSpeak({
            policy: 'auto', myDeviceId: ME, myChars: mine,
            message: roomMsg({ content: '今天天气不错' }), rng: () => 0.1,
        });
        expect(d).toMatchObject({ speak: true, charId: 'c-mine', reason: 'auto' });

        const quiet = decideSpeak({
            policy: 'auto', myDeviceId: ME, myChars: mine,
            message: roomMsg({ content: '今天天气不错' }), rng: () => 0.95,
        });
        expect(quiet.speak).toBe(false);
    });

    it('没带角色进房就永远不发言', () => {
        const d = decideSpeak({ policy: 'auto', message: roomMsg({ mentions: ['c-mine'] }), myDeviceId: ME, myChars: [] });
        expect(d).toEqual({ speak: false, reason: 'none' });
    });
});

describe('unansweredRemoteNames（社交兜底：谁还没被回应）', () => {
    const shadows = buildShadowChars([member()], ME);
    const nameOf = (id: string) => shadows.find(c => c.id === id)?.name || '';
    const isLocal = (id?: string) => !!id && (id === 'user' || id === 'c-mine');
    const m = (charId?: string) => ({ charId, role: charId === 'user' ? 'user' : 'assistant' });

    it('远端成员连说两句话、本地没接 → 返回他们的名字（新的在前）', () => {
        const msgs = [m('user'), m(onlineUserCharId(FRIEND)), m(onlineCharCharId('c-xue'))];
        expect(unansweredRemoteNames(msgs, { resolveName: nameOf, isLocalSpeaker: isLocal }))
            .toEqual(['阿雪', '小林']);
    });

    it('本地接过话就停止（不打扰）', () => {
        const msgs = [m(onlineUserCharId(FRIEND)), m('c-mine'), m(onlineUserCharId(FRIEND))];
        // 最新的又是远端 → 提醒；再往回被本地发言截断
        expect(unansweredRemoteNames(msgs, { resolveName: nameOf, isLocalSpeaker: isLocal }))
            .toEqual(['小林']);
        expect(unansweredRemoteNames([m('user'), m(onlineUserCharId(FRIEND))], { resolveName: nameOf, isLocalSpeaker: isLocal }))
            .toEqual(['小林']);
        expect(unansweredRemoteNames([m(onlineUserCharId(FRIEND)), m('user')], { resolveName: nameOf, isLocalSpeaker: isLocal }))
            .toEqual([]);
    });

    it('认不出的 charId 不误报', () => {
        expect(unansweredRemoteNames([m('c-unknown')], { resolveName: nameOf, isLocalSpeaker: isLocal }))
            .toEqual([]);
    });

    it('lookback 限制回看范围', () => {
        const msgs = [m(onlineUserCharId(FRIEND)), m('c-mine'), m('c-mine'), m('c-mine')];
        expect(unansweredRemoteNames(msgs, { resolveName: nameOf, isLocalSpeaker: isLocal, lookback: 2 }))
            .toEqual([]);
    });
});

describe('耳语（whisperTo）——跨设备悄悄话红线', () => {
    it('roomMessageToLocal 透传 whisper 标记进 metadata', () => {
        const whisper: any = {
            uuid: 'w1', seq: 5, originDevice: FRIEND, authorKind: 'char',
            authorId: 'c-xue', authorName: '阿雪', type: 'text',
            content: '别告诉别人', at: 123, whisperTo: ME,
        };
        const out = roomMessageToLocal(whisper, { groupId: 'g1', myDeviceId: ME }) as any;
        expect(out.metadata.whisper).toBe(true);
        expect(out.content).toBe('别告诉别人');
    });

    it('普通消息不带 whisper 标记', () => {
        const plain: any = {
            uuid: 'p1', seq: 6, originDevice: FRIEND, authorKind: 'char',
            authorId: 'c-xue', authorName: '阿雪', type: 'text', content: '大家好', at: 124,
        };
        const out = roomMessageToLocal(plain, { groupId: 'g1', myDeviceId: ME }) as any;
        expect(out.metadata.whisper).toBeUndefined();
    });
});
