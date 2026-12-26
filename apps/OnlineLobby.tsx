// 联机大厅 —— 多真人联机群聊的房间入口（建房 / 输房间码入房 / 成员表 / 房间动态）
//
// 【本页职责边界】只做"房间层"：中继连接、身份名片、成员表、消息流。
// 群聊渲染（气泡/话题盒/红包/记忆）留待 S4 复用现有 apps/GroupChat.tsx ——
// 房间在本地会落成一个带 online 字段的 GroupProfile，进房后直接渲染现成的群聊本体。
//
// 【这一页本身就是联机能力的验收现场】两台设备进同一房间后可以互发消息，
// 能看到对方的在线状态与「正在输入…」——S4 只是把这段消息流换成群聊界面。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOS } from '../context/OSContext';
import { AppID, type GroupProfile } from '../types';
import {
    CaretLeft, Copy, SignIn, SignOut, PlusCircle, WifiHigh, WifiSlash, ChatsCircle,
} from '@phosphor-icons/react';
import { getOnlineDeviceId, roomStore, useRoomSnapshot } from '../utils/online/roomStore';
import {
    clampAutoSpeakLimits, DEFAULT_AUTO_SPEAK_LIMITS, type AutoSpeak, type AutoSpeakLimits,
} from '../utils/online/groupBridge';
import {
    RelayTransport, getRelayBase, isRelayConfigured, isUsingBuiltinRelay, setRelayBase, startRoomPolling,
} from '../utils/online/relayTransport';
import {
    makeEventBase, makeMessageUuid, normalizeRoomCode, isValidRoomCode,
    type RoomMember, type RoomMessage, type RoomEvent, type MsgEvent, type RoomRole,
} from '../utils/online/roomProtocol';

/** 接话策略本身定义在 groupBridge（大厅改、群聊执行，共用同一份默认值） */
const AUTOSPEAK_KEY = (roomId: string) => `sully_room_autospeak_${roomId}`;

/**
 * 名片里的头像：短 http(s) 链接直接带；base64 data URI 压缩成 96px JPEG 再带
 * （本机头像动辄几十 KB，直接带会把 8KB 名片顶爆——压缩后只有几 KB）。
 * 压缩失败才放弃头像（对方看到的是无头像的名字气泡）。
 */
const shortAvatar = (url?: string): string | undefined =>
    url && url.length <= 500 && !url.startsWith('data:') ? url : undefined;

const compressAvatarForCard = async (url?: string): Promise<string | undefined> => {
    if (!url) return undefined;
    if (!url.startsWith('data:')) return shortAvatar(url);
    try {
        const img = await new Promise<HTMLImageElement>((res, rej) => {
            const i = new Image();
            i.onload = () => res(i);
            i.onerror = () => rej(new Error('image load failed'));
            i.src = url;
        });
        const canvas = document.createElement('canvas');
        canvas.width = 96; canvas.height = 96;
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;
        // cover 裁剪：短边铺满 96px，居中
        const scale = Math.max(96 / img.width, 96 / img.height);
        const w = img.width * scale, h = img.height * scale;
        ctx.drawImage(img, (96 - w) / 2, (96 - h) / 2, w, h);
        const out = canvas.toDataURL('image/jpeg', 0.72);
        return out.length <= 6000 ? out : undefined;
    } catch {
        return undefined;
    }
};

const OnlineLobby: React.FC = () => {
    const { closeApp, userProfile, characters, addToast, openApp, groups, upsertGroup } = useOS();

    const snap = useRoomSnapshot();
    const room = snap.room;
    const members = snap.members;

    const myDeviceId = useMemo(() => getOnlineDeviceId(), []);
    const [relayBase, setRelayBaseState] = useState(() => getRelayBase());
    const [baseDraft, setBaseDraft] = useState(() => getRelayBase());

    const [busy, setBusy] = useState(false);
    const [joinCode, setJoinCode] = useState('');
    const [roomTitle, setRoomTitle] = useState('');
    // 默认把全部角色带进房间（用户可取消勾选）。
    // 选择要持久化：大厅每次重开都重置成全选的话，用户明明只带了 1 个角色，
    // 随便一次 syncOnlineGroup 就会把成员悄悄膨胀成全部角色（实测踩坑）。
    const [pickedCharIds, setPickedCharIds] = useState<string[]>(() => {
        try {
            const saved = JSON.parse(localStorage.getItem('online_picked_char_ids') || '[]') as string[];
            const valid = Array.isArray(saved) ? saved.filter(id => characters.some(c => c.id === id)) : [];
            if (valid.length > 0) return valid;
        } catch { /* 损坏就当没存过 */ }
        return characters.map(c => c.id);
    });
    useEffect(() => {
        try { localStorage.setItem('online_picked_char_ids', JSON.stringify(pickedCharIds)); } catch { /* ignore */ }
    }, [pickedCharIds]);
    const [chatDraft, setChatDraft] = useState('');
    const [autoSpeak, setAutoSpeak] = useState<AutoSpeak>('mention');
    /** 自动接话频次闸门（可调）：间隔 / 窗口 / 窗口内上限 */
    const [limits, setLimits] = useState<AutoSpeakLimits>(() => ({ ...DEFAULT_AUTO_SPEAK_LIMITS }));
    const [, forceRender] = useState(0);

    const stopPollingRef = useRef<(() => void) | null>(null);
    const transport = useMemo(() => new RelayTransport(), [relayBase]);

    useEffect(() => {
        if (!room) return;
        try {
            const saved = localStorage.getItem(AUTOSPEAK_KEY(room.roomId)) as AutoSpeak | null;
            if (saved) setAutoSpeak(saved);
        } catch { /* ignore */ }
    }, [room?.roomId]);

    // 频次闸门以「联机群 profile」为权威来源（群聊执行时读的就是它）。
    // 依赖里带 groups.length：App 重开时群列表是异步加载的，等它到位再读一次，别把人家的设置冲掉。
    useEffect(() => {
        if (!room) return;
        const g = groups.find(x => x.id === `online-${room.roomId}`);
        setLimits(clampAutoSpeakLimits(g?.online?.autoSpeakLimits));
    }, [room?.roomId, groups.length]);

    const myChars = useMemo(
        () => characters.filter(c => pickedCharIds.includes(c.id)),
        [characters, pickedCharIds],
    );

    // ─── 「正在输入…」上报（节流：最多每 4 秒一条，别把中继刷满）──────
    const lastTypingAtRef = useRef(0);
    const pingTyping = useCallback((on: boolean) => {
        const current = roomStore.get().room;
        if (!current || !isRelayConfigured()) return;
        const now = Date.now();
        if (on && now - lastTypingAtRef.current < 4000) return;
        lastTypingAtRef.current = on ? now : 0;
        const event = {
            ...makeEventBase('TYPING', current.roomId, myDeviceId),
            type: 'TYPING' as const,
            authorId: myDeviceId,
            on,
        };
        void transport.publish(myDeviceId, current.roomId, [event]).catch(() => { /* 输入中丢一条无所谓 */ });
    }, [transport, myDeviceId]);

    // ─── 名片（只放最小信息：足够对方渲染气泡与称呼即可）─────────────
    // async：base64 头像需要 canvas 压缩，压缩失败的角色不带头像
    const buildMemberCard = useCallback(async (role: RoomRole): Promise<RoomMember> => ({
        deviceId: myDeviceId,
        userName: userProfile?.name || '用户',
        role,
        avatar: await compressAvatarForCard(userProfile?.avatar),
        presence: 'online',
        lastSeenAt: Date.now(),
        chars: await Promise.all(characters
            .filter(c => pickedCharIds.includes(c.id))
            .map(async c => ({
                id: c.id,
                name: c.name,
                avatar: await compressAvatarForCard(c.avatar),
                // 一句话人设摘要：对方角色要在群里跟它对话，需要的最低信息。
                // 完整人设与记忆绝不出本机（协议层与服务端守卫双重保证）。
                bio: (c.description || '').slice(0, 200),
                ownerDevice: myDeviceId,
            }))),
    }), [myDeviceId, userProfile?.name, userProfile?.avatar, characters, pickedCharIds]);

    // ─── 收到房间事件 ─────────────────────────────────────────────
    const handleEvents = useCallback((events: RoomEvent[]) => {
        for (const e of events) {
            switch (e.type) {
                case 'MSG':
                    roomStore.upsertMessages([e.message]);
                    if (e.message.authorId === myDeviceId || e.message.originDevice === myDeviceId) {
                        roomStore.resolvePendingGen(e.message.authorId);
                    }
                    if (e.message.originDevice !== myDeviceId) roomStore.setTyping(e.message.authorId, false);
                    break;
                case 'TYPING':
                    roomStore.setTyping(e.authorId, e.on);
                    break;
                case 'PRESENCE':
                    roomStore.setPresence(e.deviceId, e.presence);
                    break;
                case 'MSG_UPDATE':
                    roomStore.replaceMessageContent(e.uuid, e.content);
                    break;
                case 'MSG_RECALL':
                    roomStore.removeMessage(e.uuid);
                    break;
                case 'PROFILE_UPDATE':
                    // 成员表的权威来源是轮询返回的 members；这里只做兼容占位
                    break;
                case 'KICK':
                    // 只可能是自己被踢（发起者就是房主本机）；清空房间退回大厅
                    if (e.target === myDeviceId) {
                        stopPollingRef.current?.();
                        stopPollingRef.current = null;
                        roomStore.clear();
                        addToast('你已被房主请出房间', 'error');
                    } else {
                        addToast(`${e.targetName || '一位成员'} 已被房主请出房间`, 'info');
                    }
                    break;
                default:
                    break;   // GEN_REQ / SYNC_REQ 由 S4 的群聊集成层消费
            }
        }
    }, [myDeviceId]);

    // ─── 离线队列：每次轮询成功后补发 ─────────────────────────────
    const flushOutbox = useCallback(async () => {
        const pending = roomStore.get().outbox;
        if (!pending.length || !roomStore.get().room) return;
        const taken = roomStore.takeOutbox();
        try {
            await transport.publish(myDeviceId, roomStore.get().room!.roomId, taken);
        } catch {
            roomStore.requeueOutgoing(taken);
        }
    }, [transport, myDeviceId]);

    // ─── 进房后启动轮询 ──────────────────────────────────────────
    useEffect(() => {
        if (!room || !isRelayConfigured()) return;
        stopPollingRef.current?.();
        stopPollingRef.current = startRoomPolling({
            transport,
            deviceId: myDeviceId,
            roomId: room.roomId,
            getLastSeq: () => roomStore.get().lastSeq,
            onEvents: (evts) => { handleEvents(evts); },
            onMembers: (ms) => roomStore.mergeMembers(ms),
            onSeq: (seq) => { roomStore.setLastSeq(seq); void flushOutbox(); },
            onError: () => { /* 网络抖动不打断房间，下一轮继续 */ },
        });
        return () => { stopPollingRef.current?.(); stopPollingRef.current = null; };
    }, [room?.roomId, transport, myDeviceId, handleEvents, flushOutbox]);

    // 「正在输入…」到期刷新（本地秒级重渲染，与网络无关）
    useEffect(() => {
        if (!room) return;
        const timer = window.setInterval(() => { roomStore.pruneTyping(); forceRender(n => n + 1); }, 2000);
        return () => window.clearInterval(timer);
    }, [room?.roomId]);

    // ─── 建房 / 入房 / 退房 ──────────────────────────────────────
    const doCreate = async () => {
        if (!isRelayConfigured()) { addToast('请先填写联机中继地址', 'error'); return; }
        if (characters.length === 0) { addToast('至少需要一个角色才能建房', 'error'); return; }
        setBusy(true);
        try {
            const hostCard = await buildMemberCard('host');
            const res = await transport.createRoom(myDeviceId, hostCard, undefined);
            roomStore.openRoom(
                {
                    roomId: res.roomId,
                    hostDeviceId: res.hostDeviceId || myDeviceId,
                    myDeviceId,
                    role: 'host',
                    title: roomTitle.trim() || undefined,
                    createdAt: Date.now(),
                },
                res.members?.length ? res.members : [hostCard],
                res.seq || 0,
            );
            setJoinCode(res.roomId);
            // 顺手把房间落成一个本地群，群聊 App 里立刻就能看到它
            await syncOnlineGroup({
                roomId: res.roomId, hostDeviceId: res.hostDeviceId || myDeviceId,
                myDeviceId, role: 'host', title: roomTitle.trim() || undefined,
            });
            addToast(`房间已开好：${res.roomId}，把房号发给朋友吧`, 'success');
        } catch (e: any) {
            addToast(`建房失败：${e?.message || e}`, 'error');
        } finally {
            setBusy(false);
        }
    };

    const doJoin = async () => {
        const code = normalizeRoomCode(joinCode);
        if (!isValidRoomCode(code)) { addToast('房间码是 6 位（数字+字母），请检查', 'error'); return; }
        if (!isRelayConfigured()) { addToast('请先填写联机中继地址', 'error'); return; }
        setBusy(true);
        try {
            const res = await transport.joinRoom(myDeviceId, code, await buildMemberCard('member'));
            roomStore.openRoom(
                {
                    roomId: code,
                    hostDeviceId: res.hostDeviceId || '',
                    myDeviceId,
                    role: res.hostDeviceId === myDeviceId ? 'host' : 'member',
                    createdAt: Date.now(),
                },
                res.members || [],
                res.seq || 0,
            );
            // 群名必须能看出「这是谁的房」：用房主的昵称命名。
            // 之前兜底成自己的昵称，加进去的群看起来像自己建的，
            // 两边都会以为「加不到对方的群」（实际房间是对的）。
            const hostName = res.members?.find(m => m.deviceId === res.hostDeviceId)?.userName || '朋友';
            await syncOnlineGroup({
                roomId: code, hostDeviceId: res.hostDeviceId || '',
                myDeviceId, role: res.hostDeviceId === myDeviceId ? 'host' : 'member',
                hostName,
                // 房主建房填的房间名优先展示（服务端 join 响应带回）
                title: res.title || undefined,
            });
            addToast(`进房了～已加入 ${hostName} 的联机房`, 'success');
        } catch (e: any) {
            addToast(`进房失败：${e?.message || e}`, 'error');
        } finally {
            setBusy(false);
        }
    };

    const doLeave = async () => {
        const current = roomStore.get().room;
        stopPollingRef.current?.();
        stopPollingRef.current = null;
        roomStore.clear();
        if (current && isRelayConfigured()) {
            try { await transport.leave(myDeviceId, current.roomId); } catch { /* 尽力而为 */ }
        }
        addToast('已退出房间', 'info');
    };

    /** 房主把成员请出房间（服务端拉黑 + KICK 事件广播，全房收敛） */
    const doKick = async (m: RoomMember) => {
        const current = roomStore.get().room;
        if (!current || room?.role !== 'host') return;
        if (!window.confirm(`把 ${m.userName || '这位成员'} 请出房间？\n对方将被拉黑，房间存活期内不可再入。`)) return;
        setBusy(true);
        try {
            await transport.kick(myDeviceId, current.roomId, m.deviceId);
            addToast(`已请出 ${m.userName || '成员'}`, 'success');
        } catch (e: any) {
            addToast(`移除失败：${e?.message || e}`, 'error');
        } finally {
            setBusy(false);
        }
    };

    // ─── 发消息（S3 用最小消息流验证同步；S4 换成群聊界面）─────────
    const doSend = async () => {
        const text = chatDraft.trim();
        const current = roomStore.get().room;
        if (!text || !current) return;
        setChatDraft('');

        const message: RoomMessage = {
            uuid: makeMessageUuid(),
            seq: 0,                       // 权威序号由服务端回填，回声到达后自动归位
            originDevice: myDeviceId,
            authorKind: 'localUser',
            authorId: myDeviceId,
            authorName: userProfile?.name || '我',
            type: 'text',
            content: text,
            at: Date.now(),
        };
        // 先本地落地（回声去重靠 uuid），体感立刻跟手
        roomStore.upsertMessages([message]);
        pingTyping(false);

        const event: MsgEvent = { ...makeEventBase('MSG', current.roomId, myDeviceId), type: 'MSG', message };
        try {
            await transport.publish(myDeviceId, current.roomId, [event]);
        } catch {
            roomStore.enqueueOutgoing(event);
            addToast('消息已排队，网络恢复后自动补发', 'info');
        }
    };

    const saveRelayBase = () => {
        setRelayBase(baseDraft);
        setRelayBaseState(getRelayBase());
        addToast(getRelayBase() ? '中继地址已保存' : '已清空中继地址', 'success');
    };

    const copyCode = async () => {
        if (!room) return;
        try {
            await navigator.clipboard.writeText(room.roomId);
            addToast('房间码已复制', 'success');
        } catch {
            addToast(`房间码：${room.roomId}`, 'info');
        }
    };

    // ─── 把「联机房间」落成一个本地群 ─────────────────────────────
    // 群 id 由房间码决定 → 反复进出同一个房间就是同一个群，不会越进越多。
    // 之后进群聊 App 直接渲染这个群；联机相关状态全部挂在 online 字段上。
    const syncOnlineGroup = useCallback(async (
        r: { roomId: string; hostDeviceId: string; myDeviceId: string; role: RoomRole; title?: string; hostName?: string },
        speakOverride?: AutoSpeak,
        limitsOverride?: AutoSpeakLimits,
    ) => {
        const id = `online-${r.roomId}`;
        const existing = groups.find(g => g.id === id);
        // 群名始终按「房主是谁」重算：优先房主填的房间名，其次「房主昵称 的联机房」。
        // 不能沿用 existing 的旧名——早期版本兜底成自己的昵称，加进去的群看起来
        // 像自己建的（实测踩坑：朋友的房显示成「蓝溪 的联机房」其实房主是程雨诺）。
        const hostMember = members.find(m => m.deviceId === r.hostDeviceId);
        const hostDisplay = r.hostName || hostMember?.userName || (r.role === 'host' ? (userProfile?.name || '我') : '房主');
        const profile: GroupProfile = {
            ...(existing || { id, name: '', members: [], createdAt: Date.now() }),
            id,
            name: r.title || `${hostDisplay} 的联机房`,
            // members 只放**本地角色**：远端成员以影子角色参与渲染与提示词，
            // 这样本地生成循环天然只跑自己的角色（角色发言权归归属设备）。
            members: pickedCharIds,
            online: {
                roomId: r.roomId,
                hostDeviceId: r.hostDeviceId,
                myDeviceId,
                role: r.role,
                myCharIds: pickedCharIds,
                autoSpeak: speakOverride || autoSpeak,
                autoSpeakLimits: clampAutoSpeakLimits(limitsOverride || limits),
                joinedAt: existing?.online?.joinedAt || Date.now(),
            },
        };
        await upsertGroup(profile);
        return id;
    }, [groups, pickedCharIds, userProfile?.name, myDeviceId, autoSpeak, limits, upsertGroup, members]);

    const setSpeak = (v: AutoSpeak) => {
        setAutoSpeak(v);
        if (!room) return;
        try { localStorage.setItem(AUTOSPEAK_KEY(room.roomId), v); } catch { /* ignore */ }
        void syncOnlineGroup(room, v);   // 顺手同步进联机群，群聊生成时读它
    };

    /** 改频次闸门：立刻夹到合法范围，并写进联机群（群聊执行时读它） */
    const applyLimits = (next: Partial<AutoSpeakLimits>) => {
        const merged = clampAutoSpeakLimits({ ...limits, ...next });
        setLimits(merged);
        if (room) void syncOnlineGroup(room, undefined, merged);
    };

    const enterGroupChat = async () => {
        if (!room) return;
        await syncOnlineGroup(room);
        openApp(AppID.GroupChat);
    };

    const myName = userProfile?.name || '我';
    const nameOf = (authorId: string) => {
        if (authorId === myDeviceId) return myName;
        const m = members.find(x => x.deviceId === authorId);
        return m?.userName || '成员';
    };
    const typingIds = roomStore.typingNames().filter(id => id !== myDeviceId);
    const recent = snap.messages.slice(-30);

    // ─── 渲染 ────────────────────────────────────────────────────
    return (
        <div className="h-full w-full bg-[#fbf9f6] flex flex-col animate-fade-in text-slate-800">
            {/* 顶栏 */}
            <div className="flex items-center px-4 py-3 shrink-0 border-b border-slate-900/5 bg-[#fbf9f6]/85 backdrop-blur-md z-10">
                <button onClick={closeApp} className="p-2 -ml-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform text-slate-600">
                    <CaretLeft size={22} weight="bold" />
                </button>
                <div className="flex-1 text-center">
                    <h1 className="text-base font-bold tracking-[0.2em] text-slate-700">联 机</h1>
                    <p className="text-[10px] text-slate-400 -mt-0.5">
                        {room ? `房间 ${room.roomId}` : '和朋友的角色在同一个群里聊天'}
                    </p>
                </div>
                <div className="w-9 flex justify-end">
                    {isRelayConfigured()
                        ? <WifiHigh size={18} className="text-emerald-500" weight="bold" />
                        : <WifiSlash size={18} className="text-slate-300" weight="bold" />}
                </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 no-scrollbar">
                {/* 中继地址未配置：一台中继大家共用，只有部署者需要一次性配置 */}
                {!isRelayConfigured() && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3">
                        <div className="text-xs font-bold text-amber-700 mb-1">还差一个中继地址</div>
                        <p className="text-[11px] text-amber-700/80 leading-relaxed mb-2">
                            联机要有一台「中转站」（自己部署的 Cloudflare Worker，见
                            <span className="font-mono"> worker/room-relay </span>）。
                            <b>只需要一个人部署</b>，其他人把同一个地址填在这里就能进同一个房间；
                            填得不一样 = 互相看不见。
                        </p>
                        <div className="flex gap-2">
                            <input
                                value={baseDraft}
                                onChange={e => setBaseDraft(e.target.value)}
                                placeholder="把朋友给你的地址填这里，如 https://你的域名/rr"
                                className="flex-1 min-w-0 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs outline-none focus:border-amber-400"
                            />
                            <button onClick={saveRelayBase} className="px-3 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-bold active:scale-95 transition-transform">
                                保存
                            </button>
                        </div>
                    </div>
                )}

                {!room ? (
                    <>
                        {/* 带哪些角色 */}
                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-3">
                            <div className="text-xs font-bold text-slate-600 mb-2">带哪些角色进房间</div>
                            <div className="flex flex-wrap gap-1.5">
                                {characters.map(c => {
                                    const on = pickedCharIds.includes(c.id);
                                    return (
                                        <button
                                            key={c.id}
                                            onClick={() => setPickedCharIds(prev => on ? prev.filter(x => x !== c.id) : [...prev, c.id])}
                                            className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${on
                                                ? 'bg-violet-500 text-white border-violet-500'
                                                : 'bg-white text-slate-400 border-slate-200'}`}
                                        >{c.name}</button>
                                    );
                                })}
                                {characters.length === 0 && <span className="text-[11px] text-slate-400">还没有角色</span>}
                            </div>
                            <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">
                                <b className="text-slate-500">记忆照常在</b>：角色进房间后仍带着自己完整的记忆思考
                                （推理就在这台手机上跑）。带出去的只有给别人看的「名片」——
                                名字和一句人设摘要，<b className="text-slate-500">记忆内容不会上传</b>，也不会出现在别人手机上。
                            </p>
                        </div>

                        {/* 建房 */}
                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-3">
                            <div className="text-xs font-bold text-slate-600 mb-2">开一个房间</div>
                            <input
                                value={roomTitle}
                                onChange={e => setRoomTitle(e.target.value)}
                                placeholder="房间名（可留空）"
                                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-violet-400 mb-2"
                            />
                            <button
                                onClick={doCreate}
                                disabled={busy}
                                className="w-full py-2 rounded-lg bg-slate-800 text-white text-xs font-bold active:scale-[0.98] transition-transform disabled:opacity-40 flex items-center justify-center gap-1.5"
                            >
                                <PlusCircle size={15} /> 建房并生成房间码
                            </button>
                        </div>

                        {/* 入房 */}
                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-3">
                            <div className="text-xs font-bold text-slate-600 mb-2">加入朋友的房间</div>
                            <div className="flex gap-2">
                                <input
                                    value={joinCode}
                                    onChange={e => setJoinCode(e.target.value.toUpperCase())}
                                    placeholder="6 位房间码"
                                    maxLength={8}
                                    className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-mono tracking-[0.2em] outline-none focus:border-violet-400"
                                />
                                <button
                                    onClick={doJoin}
                                    disabled={busy}
                                    className="px-3 py-1.5 rounded-lg bg-violet-500 text-white text-xs font-bold active:scale-95 transition-transform disabled:opacity-40 flex items-center gap-1"
                                >
                                    <SignIn size={14} /> 进房
                                </button>
                            </div>
                        </div>

                        {relayBase && (
                            <div className="text-center pt-1">
                                <div className="text-[10px] text-slate-300 break-all">
                                    中继：{relayBase}{isUsingBuiltinRelay() ? '（内置）' : ''}
                                </div>
                                <button
                                    onClick={() => { setBaseDraft(''); setRelayBase(''); setRelayBaseState(''); }}
                                    className="text-[10px] text-slate-300 hover:text-slate-500 py-1"
                                >改用别的中继地址</button>
                            </div>
                        )}
                    </>
                ) : (
                    <>
                        {/* 房间码 */}
                        <div className="rounded-xl border border-violet-200 bg-violet-50 px-3 py-3">
                            <div className="flex items-center justify-between mb-1">
                                <span className="text-[11px] text-violet-600 font-bold">房间码</span>
                                <button onClick={copyCode} className="text-[11px] text-violet-500 flex items-center gap-1 active:scale-95">
                                    <Copy size={12} /> 复制
                                </button>
                            </div>
                            <div className="text-2xl font-mono font-bold tracking-[0.3em] text-violet-700">{room.roomId}</div>
                            {room.title && <div className="text-[11px] text-violet-500 mt-1">{room.title}</div>}
                        </div>

                        {/* 进群聊：复用现成的群聊本体（气泡/话题盒/红包/记忆全都在那边） */}
                        <button
                            onClick={() => void enterGroupChat()}
                            className="w-full py-2.5 rounded-xl bg-slate-800 text-white text-xs font-bold active:scale-[0.98] transition-transform flex items-center justify-center gap-1.5"
                        >
                            <ChatsCircle size={15} /> 进入群聊
                        </button>

                        {/* 成员 */}
                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-3">
                            <div className="text-xs font-bold text-slate-600 mb-2">
                                房间成员 {members.length}
                            </div>
                            <div className="space-y-2">
                                {members.map(m => (
                                    <div key={m.deviceId} className="flex items-center gap-2">
                                        <span className={`w-2 h-2 rounded-full shrink-0 ${m.presence === 'online' ? 'bg-emerald-400' : 'bg-slate-300'}`} />
                                        <span className="text-xs text-slate-700 truncate">
                                            {m.deviceId === myDeviceId ? `${m.userName}（我）` : m.userName}
                                        </span>
                                        {m.role === 'host' && <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 font-bold">房主</span>}
                                        {m.title && <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">{m.title}</span>}
                                        {room?.role === 'host' && m.deviceId !== myDeviceId && (
                                            <button
                                                onClick={() => void doKick(m)}
                                                disabled={busy}
                                                className="ml-1 text-[9px] px-1.5 py-0.5 rounded bg-rose-50 text-rose-500 hover:bg-rose-100 active:scale-95 transition-transform shrink-0"
                                                title={`把 ${m.userName} 请出房间（对方将被拉黑，不可再入本房）`}
                                            >
                                                请出
                                            </button>
                                        )}
                                        <span className="text-[10px] text-slate-400 ml-auto shrink-0">
                                            {m.chars?.length ? m.chars.map(c => c.name).join('·') : '未带角色'}
                                        </span>
                                    </div>
                                ))}
                            </div>
                            {typingIds.length > 0 && (
                                <div className="text-[10px] text-violet-500 mt-2">
                                    {typingIds.map(id => nameOf(id)).join('、')} 正在输入…
                                </div>
                            )}
                        </div>

                        {/* 房间动态（S4 会换成真正的群聊界面） */}
                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-3">
                            <div className="text-xs font-bold text-slate-600 mb-2 flex items-center gap-1">
                                房间动态
                                <span className="text-[10px] text-slate-300 font-normal">（临时消息流，下一步接入群聊界面）</span>
                            </div>
                            <div className="space-y-1.5 max-h-56 overflow-y-auto no-scrollbar">
                                {recent.length === 0 && <div className="text-[11px] text-slate-300 py-2 text-center">还没有消息</div>}
                                {recent.map(m => (
                                    <div key={m.uuid} className={`text-[11px] leading-relaxed ${m.originDevice === myDeviceId ? 'text-right' : ''}`}>
                                        <span className="text-slate-400">{nameOf(m.authorId)}：</span>
                                        <span className="text-slate-700">{m.content}</span>
                                    </div>
                                ))}
                            </div>
                            <div className="flex gap-2 mt-2">
                                <input
                                    value={chatDraft}
                                    onChange={e => { setChatDraft(e.target.value); if (e.target.value.trim()) pingTyping(true); }}
                                    onKeyDown={e => { if (e.key === 'Enter') void doSend(); }}
                                    placeholder="发一条消息试试（对方能收到）"
                                    className="flex-1 min-w-0 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-violet-400"
                                />
                                <button
                                    onClick={() => void doSend()}
                                    disabled={!chatDraft.trim()}
                                    className="px-3 py-1.5 rounded-lg bg-slate-800 text-white text-xs font-bold active:scale-95 disabled:opacity-40"
                                >发送</button>
                            </div>
                        </div>

                        {/* 房间设置 */}
                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-3">
                            <div className="text-xs font-bold text-slate-600 mb-2">角色接话策略</div>
                            <div className="flex gap-1.5">
                                {([['off', '被 @ 才回'], ['mention', '被叫就接'], ['auto', '主动插话']] as const).map(([v, label]) => (
                                    <button
                                        key={v}
                                        onClick={() => setSpeak(v)}
                                        className={`flex-1 px-2 py-1.5 rounded-lg text-[11px] font-bold border transition ${autoSpeak === v
                                            ? 'bg-violet-500 text-white border-violet-500'
                                            : 'bg-white text-slate-400 border-slate-200'}`}
                                    >{label}</button>
                                ))}
                            </div>
                            {/* 选中哪档就把那档的语义说人话 —— 三档都是「你的角色被叫到时」的反应 */}
                            <p className="text-[10px] text-slate-500 mt-2 leading-relaxed bg-slate-50 rounded-lg px-2 py-1.5">
                                {autoSpeak === 'off'
                                    ? <>只有别人<b>@ 你的角色</b>（消息里出现 @名字）才回话；只是聊到名字不算。</>
                                    : autoSpeak === 'mention'
                                        ? <>别人 <b>@ 你的角色</b>时必回；聊天里<b>叫到角色的名字</b>也大概率会接一句。推荐。</>
                                        : <>没被叫到，你的角色也可能<b>自己找话插</b>。最热闹，也最容易抢话。</>}
                            </p>
                            <p className="text-[10px] text-slate-400 mt-2 leading-relaxed">
                                这三档说的都是「<b>你的角色被叫到时</b>」的反应，只管<b>你带来的 {myChars.length} 个角色</b>。
                                反过来，你想叫<b>别人的角色</b>，在群里打出 ta 的名字就行（对方的设备会让 ta 回）——这一条不受这三档影响。
                            </p>

                            {/* 频次闸门：联机群最怕的不是角色不说话，而是朋友 @ 一次、这边几个角色一起刷屏 */}
                            <div className="mt-3 pt-2.5 border-t border-slate-100">
                                <div className="text-[11px] font-bold text-slate-500 mb-0.5">自动接话频次</div>
                                <p className="text-[10px] text-slate-400 mb-2 leading-relaxed">
                                    别人 @ 到你的角色时才会计数。间隔最短 2 秒（再快就是在烧 API 额度）。
                                </p>
                                <div className="flex items-end gap-2">
                                    <label className="flex-1 min-w-0">
                                        <span className="text-[10px] text-slate-400 block mb-0.5">最小间隔（秒）</span>
                                        <input
                                            type="number" inputMode="numeric" min={2} max={600}
                                            value={Math.round(limits.cooldownMs / 1000)}
                                            onChange={e => applyLimits({ cooldownMs: Number(e.target.value) * 1000 })}
                                            className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs text-center outline-none focus:border-violet-400"
                                        />
                                    </label>
                                    <label className="flex-1 min-w-0">
                                        <span className="text-[10px] text-slate-400 block mb-0.5">统计窗口（分钟）</span>
                                        <input
                                            type="number" inputMode="numeric" min={1} max={1440}
                                            value={Math.round(limits.windowMs / 60000)}
                                            onChange={e => applyLimits({ windowMs: Number(e.target.value) * 60000 })}
                                            className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs text-center outline-none focus:border-violet-400"
                                        />
                                    </label>
                                    <label className="flex-1 min-w-0">
                                        <span className="text-[10px] text-slate-400 block mb-0.5">窗口内最多（次）</span>
                                        <input
                                            type="number" inputMode="numeric" min={1} max={100}
                                            value={limits.maxPerWindow}
                                            onChange={e => applyLimits({ maxPerWindow: Number(e.target.value) })}
                                            className="w-full rounded-lg border border-slate-200 px-2 py-1 text-xs text-center outline-none focus:border-violet-400"
                                        />
                                    </label>
                                </div>
                                <div className="flex items-center justify-between mt-2">
                                    <span className="text-[10px] text-slate-400">
                                        当前：{Math.round(limits.cooldownMs / 1000)} 秒 / {Math.round(limits.windowMs / 60000)} 分钟 {limits.maxPerWindow} 次
                                    </span>
                                    <button
                                        onClick={() => applyLimits(DEFAULT_AUTO_SPEAK_LIMITS)}
                                        className="text-[10px] text-violet-500 active:scale-95"
                                    >恢复默认</button>
                                </div>
                            </div>
                        </div>

                        {/* 退房 */}
                        <button
                            onClick={doLeave}
                            className="w-full py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-600 text-xs font-bold active:scale-[0.98] transition-transform flex items-center justify-center gap-1.5"
                        >
                            <SignOut size={15} /> 退出房间
                        </button>
                        {/* 同一房间码只有在同一个中继上才通 —— 显出来，方便大家核对地址 */}
                        <div className="text-[10px] text-slate-300 text-center break-all pb-1">
                            中继：{getRelayBase() || '未配置'}{isUsingBuiltinRelay() ? '（内置）' : ''}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

export default OnlineLobby;
