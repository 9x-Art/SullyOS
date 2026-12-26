/**
 * utils/online/groupBridge.ts
 * 联机房间 ↔ 本地群聊 的桥接层（纯逻辑，零副作用，可单测）
 *
 * 【核心手法：影子角色】
 *  本地群聊的说话人解析全部是 `characters.find(c => c.id === m.charId)` —— 名字、头像、
 *  气泡主题、提示词里的历史行、成员档案块，全都指向这一个查找。
 *  于是只要把"房间里的其他人"包成 **CharacterProfile 形状的影子角色**（不进角色库、
 *  不出现在神经链接里），群聊那 4000 行就能像对待本地角色一样对待他们：
 *  零改动拿到名字、头像、气泡、历史命名。
 *
 *  影子的 id 前缀固定，便于在需要"排除远端成员"的地方（本地生成循环）一眼识别。
 */
import type { CharacterProfile, Message } from '../../types';
import { PACKET_EXPIRY_MS, type GroupPacketMeta } from '../groupChat/redpacket';
import type { RoomMember, RoomMessage } from './roomProtocol';
import { findsMyCharName, mentionsMyChar } from './roomProtocol';

/** 远端真人（对方用户本人）的影子 id 前缀 */
export const ONLINE_USER_PREFIX = 'online:user:';
/** 远端角色 的影子 id 前缀 */
export const ONLINE_CHAR_PREFIX = 'online:char:';

export const onlineUserCharId = (deviceId: string): string => `${ONLINE_USER_PREFIX}${deviceId}`;
export const onlineCharCharId = (charId: string): string => `${ONLINE_CHAR_PREFIX}${charId}`;

export function isOnlineShadowId(id: string | undefined | null): boolean {
    return typeof id === 'string'
        && (id.startsWith(ONLINE_USER_PREFIX) || id.startsWith(ONLINE_CHAR_PREFIX));
}

/** 反查：影子 id → 它是哪个设备带来的（供权限/归属判断用） */
export function ownerDeviceOfShadowId(id: string, members: RoomMember[]): string | null {
    if (id.startsWith(ONLINE_USER_PREFIX)) return id.slice(ONLINE_USER_PREFIX.length) || null;
    if (id.startsWith(ONLINE_CHAR_PREFIX)) {
        const charId = id.slice(ONLINE_CHAR_PREFIX.length);
        for (const m of members) {
            if (m.chars?.some(c => c.id === charId)) return m.deviceId;
        }
    }
    return null;
}

/**
 * 房间成员表 → 影子角色列表（**不含自己**）。
 * @param myDeviceId 自己带来的角色由本地角色库直接提供，不重复造影子
 */
export function buildShadowChars(members: RoomMember[], myDeviceId: string): CharacterProfile[] {
    const out: CharacterProfile[] = [];
    for (const m of members) {
        if (!m || m.deviceId === myDeviceId) continue;
        // 对方本人
        out.push({
            id: onlineUserCharId(m.deviceId),
            name: m.userName || '朋友',
            avatar: m.avatar || '',
            description: m.title ? `联机房间里的「${m.title}」` : '联机房间里的一位朋友',
            systemPrompt: '',      // 影子角色永远不会在本地被生成，不给它 prompt
            memories: [],
        });
        // 对方带来的角色
        for (const c of m.chars || []) {
            if (!c?.id || !c?.name) continue;
            out.push({
                id: onlineCharCharId(c.id),
                name: c.name,
                avatar: c.avatar || '',
                description: c.bio || `${m.userName || '朋友'} 带来的角色`,
                systemPrompt: '',
                memories: [],
            });
        }
    }
    return out;
}

/**
 * 哪些消息类型参与同步。
 * 文本 / 表情包 / 图片 / 红包（展示级，见下）—— 四类。
 * 有意排除的：
 *  · voice：媒体要走对象存储换 URL 再同步，直接把 base64 塞中继是红线；
 *  · 红包领取回执（packetReceipt）：红包是"展示级同步"——红包消息本体广播，
 *    抢/退的结算各自设备本地记账（方案 A）。回执是本地结算的产物，不广播，
 *    否则两端的 claims 会各自算出不一致的状态。
 */
const SYNCABLE_TYPES = new Set(['text', 'emoji', 'image', 'transfer']);

/** 红包跨设备载荷：只带"发包时不可变"的字段，claims/status 由各设备本地状态机维护 */
interface PacketWirePayload {
    kind: 'sully-packet';
    packetType: 'direct' | 'lucky';
    totalAmount: number;
    shares: number;
    targetId?: string;
    note?: string;
    expiresAt: number;
}

/** 红包 metadata → 跨设备 JSON 载荷（不可同步的红包返回 null） */
export function packetMetaToWire(meta: unknown): string | null {
    const m = meta as Partial<GroupPacketMeta> | undefined;
    if (!m || m.packet !== true) return null;               // 旧 legacy 简卡不同步
    return JSON.stringify({
        kind: 'sully-packet',
        packetType: m.packetType === 'direct' ? 'direct' : 'lucky',
        totalAmount: m.totalAmount || 0,
        shares: m.shares || 1,
        ...(m.packetType === 'direct' && m.targetId ? { targetId: m.targetId } : {}),
        note: m.note || '恭喜发财',
        expiresAt: m.expiresAt || Date.now() + PACKET_EXPIRY_MS,
    } satisfies PacketWirePayload);
}

/** 跨设备 JSON 载荷 → 红包 metadata（解析失败返回 null，调用方降级为普通文本） */
export function packetWireToMeta(content: string): GroupPacketMeta | null {
    try {
        const p = JSON.parse(content) as PacketWirePayload;
        if (p?.kind !== 'sully-packet' || !p.packetType) return null;
        return {
            packet: true,
            packetType: p.packetType === 'direct' ? 'direct' : 'lucky',
            totalAmount: p.totalAmount || 0,
            shares: p.packetType === 'direct' ? 1 : Math.max(1, Math.floor(p.shares || 1)),
            ...(p.packetType === 'direct' && p.targetId ? { targetId: p.targetId } : {}),
            note: p.note || '恭喜发财',
            claims: [],
            status: 'pending',
            expiresAt: p.expiresAt || Date.now() + PACKET_EXPIRY_MS,
        };
    } catch { return null; }
}

/**
 * 本地消息 → 房间消息（广播用）。不可同步的类型返回 null。
 * 注意：**含 base64 的正文一律不发** —— 服务端守卫会拒，且那代表图片没走 URL（设计红线）。
 */
export function localMessageToRoom(
    m: Message,
    opts: { myDeviceId: string; authorId: string; authorName: string },
): RoomMessage | null {
    if (!m || !m.charId) return null;
    if (m.type && !SYNCABLE_TYPES.has(m.type)) return null;
    // 红包领取/退回回执是本地结算产物，不参与广播（见 SYNCABLE_TYPES 注释）
    if (m.type === 'transfer' && (m.metadata as any)?.packetReceipt) return null;

    let content = typeof m.content === 'string' ? m.content : '';
    if (m.type === 'transfer') {
        // 红包：正文换成跨设备 JSON 载荷（金额/份数/祝福语），对端再还原成红包卡片
        const wire = packetMetaToWire(m.metadata);
        if (!wire) return null;
        content = wire;
    }
    if (!content.trim()) return null;
    if (/^data:/i.test(content.trim())) return null;   // base64 / data URI：绝不入中继

    const isChar = m.charId !== 'user';
    return {
        uuid: m.metadata?.onlineUuid || `local-${m.id}-${opts.myDeviceId}`,
        seq: 0,                                        // 权威序号由服务端回填
        originDevice: opts.myDeviceId,
        authorKind: isChar ? 'char' : 'localUser',
        authorId: isChar ? m.charId : opts.authorId,
        authorName: isChar ? (m.metadata?.speakerName || opts.authorName) : opts.authorName,
        type: m.type === 'emoji' ? 'emoji' : (m.type === 'image' ? 'image' : (m.type === 'transfer' ? 'transfer' : 'text')),
        content,
        at: m.timestamp || Date.now(),
    };
}

/**
 * 房间消息 → 本地 Message（落库用）。
 *
 * 关键映射：**远端真人的消息也存成 role:'assistant'**。
 * 因为群聊里 `isUser = m.role === 'user'` —— 若把别人的话存成 user，
 * 它会在我的界面里变成"我发的"（右侧、我的头像）。远端消息一律走成员气泡。
 */
export function roomMessageToLocal(
    msg: RoomMessage,
    opts: { groupId: string; myDeviceId: string; sourceId?: number },
): Partial<Message> {
    const fromMe = msg.originDevice === opts.myDeviceId;
    const isMyChar = fromMe && msg.authorKind === 'char';
    const charId = fromMe
        ? (msg.authorKind === 'char' ? msg.authorId : 'user')
        : (msg.authorKind === 'char' ? onlineCharCharId(msg.authorId) : onlineUserCharId(msg.originDevice));

    // 红包：正文是跨设备 JSON 载荷 → 还原成本地红包 metadata；解析失败降级为普通文本
    let type: 'text' | 'emoji' | 'image' | 'transfer' =
        msg.type === 'emoji' ? 'emoji' : (msg.type === 'image' ? 'image' : (msg.type === 'transfer' ? 'transfer' : 'text'));
    let packetMeta: GroupPacketMeta | null = null;
    if (type === 'transfer') {
        packetMeta = packetWireToMeta(msg.content);
        if (!packetMeta) type = 'text';
    }

    return {
        charId,
        groupId: opts.groupId,
        role: isMyChar ? 'assistant' : (fromMe ? 'user' : 'assistant'),
        type,
        content: type === 'transfer' ? '[红包]' : msg.content,
        timestamp: msg.at || Date.now(),
        metadata: {
            ...(type === 'transfer' && packetMeta ? packetMeta : {}),
            // 耳语标记：气泡渲染加"悄悄话"标识；耳语不参与广播差分（whisperTo 只到一台设备）
            ...(msg.whisperTo ? { whisper: true } : {}),
            online: {
                uuid: msg.uuid,
                originDevice: msg.originDevice,
                authorId: msg.authorId,
                authorName: msg.authorName,
                seq: msg.seq,
            },
        },
    } as Partial<Message>;
}

// ─── 社交兜底：谁说话还没被回应 ──────────────────────────

/**
 * 从最近的群消息里找出"说了话但还没被本地这边接话"的远端成员名。
 *
 * 这是社交礼貌硬规则的**代码兜底**（评审第 11.3 节）：提示词里的纪律模型可能不遵守，
 * 但"远端成员说完话、本地还没人接"这个事实可以算出来。返回非空时，上层把它注进
 * 下一轮提示词，明确要求至少有一句是接给他们的话 —— 比指望模型自觉可靠得多。
 *
 * 判定（从最新往回走）：
 *  · 远端成员（影子 id）发言 → 记下名字，继续往回看
 *  · 本地发言（'user' 或本地角色）→ 停止（说明已经有人接过了）
 *  · 认不出的 charId → 停止（宁可少提醒也不误报）
 */
export function unansweredRemoteNames(
    msgs: { charId?: string; role?: string }[],
    opts: {
        resolveName: (charId: string) => string;
        /** 本地发言判定：'user' 与本地角色都算"本地已接话" */
        isLocalSpeaker: (charId?: string) => boolean;
        lookback?: number;
    },
): string[] {
    const lookback = opts.lookback ?? 12;
    const names: string[] = [];
    const seen = new Set<string>();
    for (let i = msgs.length - 1; i >= 0 && i >= msgs.length - lookback; i--) {
        const m = msgs[i];
        if (!m || m.role === 'system') continue;
        const id = m.charId || '';
        if (opts.isLocalSpeaker(id)) break;
        if (!isOnlineShadowId(id)) break;    // 认不出 → 停止，不误报
        const name = opts.resolveName(id);
        if (name && !seen.has(name)) { seen.add(name); names.push(name); }
    }
    return names;
}

// ─── 接话策略（角色该不该为这条消息发言）──────────────────

/** off = 只在我 @ 时；mention = 被提到就接；auto = 主动参与 */
export type AutoSpeak = 'off' | 'mention' | 'auto';

export interface AutoSpeakLimits {
    cooldownMs: number;
    windowMs: number;
    maxPerWindow: number;
}

/**
 * 自动接话的默认闸门：间隔 12 秒 / 10 分钟内最多 6 次。
 * 放在这里是为了**大厅（改设置）与群聊（执行限制）用同一份默认值**，不会两边各写一份。
 */
export const DEFAULT_AUTO_SPEAK_LIMITS: AutoSpeakLimits = {
    cooldownMs: 12_000,
    windowMs: 10 * 60_000,
    maxPerWindow: 6,
};

/** 允许用户调的范围。间隔下限压到 2 秒：再快就不是聊天，是在烧 API 额度。 */
export const AUTO_SPEAK_LIMIT_BOUNDS = {
    cooldownMs: [2_000, 10 * 60_000] as [number, number],
    windowMs: [60_000, 24 * 3600_000] as [number, number],
    maxPerWindow: [1, 100] as [number, number],
};

const clampNum = (v: unknown, [lo, hi]: [number, number], fallback: number): number => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(hi, Math.max(lo, Math.round(n)));
};

/** 归一化用户填的闸门：非法值回落默认、越界夹到边界、整数化 */
export function clampAutoSpeakLimits(raw?: Partial<AutoSpeakLimits> | null): AutoSpeakLimits {
    return {
        cooldownMs: clampNum(raw?.cooldownMs, AUTO_SPEAK_LIMIT_BOUNDS.cooldownMs, DEFAULT_AUTO_SPEAK_LIMITS.cooldownMs),
        windowMs: clampNum(raw?.windowMs, AUTO_SPEAK_LIMIT_BOUNDS.windowMs, DEFAULT_AUTO_SPEAK_LIMITS.windowMs),
        maxPerWindow: clampNum(raw?.maxPerWindow, AUTO_SPEAK_LIMIT_BOUNDS.maxPerWindow, DEFAULT_AUTO_SPEAK_LIMITS.maxPerWindow),
    };
}

export interface SpeakDecision {
    speak: boolean;
    /** 决定发言的角色（本地角色 id） */
    charId?: string;
    reason: 'mention' | 'name' | 'auto' | 'policy-off' | 'self' | 'none';
}

/**
 * 判定"要不要让我带来的某个角色说话"。
 * **只在归属设备上调用** —— 别人无权替我的角色决定发言（这是联机的根本原则）。
 */
export function decideSpeak(opts: {
    policy: AutoSpeak;
    message: RoomMessage;
    myDeviceId: string;
    myChars: { id: string; name: string }[];
    rng?: () => number;
    /** auto 策略下的接话概率 */
    autoProbability?: number;
    /** mention 策略下"文本提到名字"的命中概率 */
    mentionProbability?: number;
}): SpeakDecision {
    const { policy, message, myDeviceId, myChars } = opts;
    const rng = opts.rng || Math.random;

    // 自己发的 → 不自我触发
    if (message.originDevice === myDeviceId) return { speak: false, reason: 'self' };
    if (!myChars.length) return { speak: false, reason: 'none' };

    // 被明确 @ 到：任何策略都必回（社交礼貌的底线）
    const mentioned = mentionsMyChar(message, myChars.map(c => c.id));
    if (mentioned) return { speak: true, charId: mentioned, reason: 'mention' };

    if (policy === 'off') return { speak: false, reason: 'policy-off' };

    // 文本里出现角色名字 → 按概率判为"被叫到"
    const named = findsMyCharName(message.content, myChars);
    if (named && rng() < (opts.mentionProbability ?? 0.3)) {
        return { speak: true, charId: named, reason: 'name' };
    }

    if (policy === 'auto' && rng() < (opts.autoProbability ?? 0.6)) {
        // 主动参与：随机挑一个角色接话（真实群里也不会人人同时开口）
        const pick = myChars[Math.floor(rng() * myChars.length)] || myChars[0];
        return { speak: true, charId: pick.id, reason: 'auto' };
    }

    return { speak: false, reason: 'none' };
}
