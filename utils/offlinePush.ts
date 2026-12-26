/**
 * utils/offlinePush.ts
 * 离线推送池（第二步 · 预生成预约制）—— APK 锁屏也能收到他的消息。
 *
 * 原理：App 活着时（主动消息刚发完 / 补算结束时）**预生成** 1~2 条"未来消息"，
 * 用 LocalNotifications.schedule（底层 AlarmManager）预约到点弹系统通知——
 * Android 上 App 进程被杀通知照弹（系统级闹钟）。用户点通知或下次打开 App 时，
 * 到期的预生成消息从池子里 flush 进聊天，**timestamp = 预约的发送时刻**。
 *
 * 为什么不实时生成：APK 进程被杀后 WebView/SW 全死，没有任何 JS 能跑；
 * 预生成是把"生成"留在活着的时候、"弹出"交给系统闹钟——零自定义原生代码。
 *
 * 一致性纪律：
 * - 池子按角色覆盖式刷新（每次 refresh 替换该角色全部 pending），内容永远基于最新上下文
 * - 打开 App / 可见心跳时 flush 到期项；顺手取消未到期通知（活着时交给在线主动消息，
 *   避免人正聊着天托盘还弹"他给你发消息了"）
 * - flush 的消息 metadata.source = 'offline_push'，normalize/上下文按普通 assistant 文本走
 * - 仅 native 平台（APK）真正预约系统通知；Web 端池子照建（打开时 flush，无锁屏提醒）
 */
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { DB } from './db';
import { ContextBuilder } from './context';
import { normalizeMessageContent } from './messageFormat';

/**
 * 离线推送池总开关。2026-11-17 按用户要求关闭：
 * generateFutureText 走轻调用（核心上下文 + 近20条截断文本），不衔接上下文、
 * 质量差，锁屏弹出来的单气泡观感差。置为 true 即可恢复整条链路。
 * 关闭时仍会主动清掉该角色/全池已预约的旧通知，避免残留闹钟继续弹。
 */
const OFFLINE_PUSH_ENABLED = false;

const POOL_KEY = 'offline_push_pool_v1';
/** 每角色预生成的未来消息条数 */
const POOL_SIZE_PER_CHAR = 2;
/** 预约时间硬顶：再远的未来不预约（24h） */
const SCHEDULE_CAP_MS = 24 * 60 * 60 * 1000;

export interface PendingOfflinePush {
    id: string;
    charId: string;
    charName: string;
    text: string;
    /** 预约的"发送时刻"（epoch ms）——flush 进聊天时用它当 timestamp */
    plannedAt: number;
    /** 系统通知 id（native 预约时有），flush/覆盖时用来取消 */
    notifId?: number;
}

function loadPool(): PendingOfflinePush[] {
    try {
        const raw = localStorage.getItem(POOL_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
}

function savePool(pool: PendingOfflinePush[]): void {
    try { localStorage.setItem(POOL_KEY, JSON.stringify(pool)); } catch { /* 静默 */ }
}

async function cancelNotification(notifId?: number): Promise<void> {
    if (!notifId || !Capacitor.isNativePlatform()) return;
    try { await LocalNotifications.cancel({ notifications: [{ id: notifId }] }); } catch { /* 静默 */ }
}

/** 总开关关闭时：清空整个池子 + 取消所有已预约的旧通知，杜绝残留闹钟。 */
async function purgePoolWhenDisabled(): Promise<void> {
    if (OFFLINE_PUSH_ENABLED) return;
    const pool = loadPool();
    if (pool.length === 0) return;
    for (const item of pool) await cancelNotification(item.notifId);
    savePool([]);
    console.log(`📒 [OfflinePush] 总开关已关闭，清掉 ${pool.length} 条残留预约消息`);
}

/** 预约一条系统通知（native only）。返回通知 id，失败返回 undefined（池子照建，打开时 flush 兜底）。 */
async function scheduleNotification(item: { charName: string; text: string; plannedAt: number; charId: string }): Promise<number | undefined> {
    if (!Capacitor.isNativePlatform()) return undefined;
    try {
        const perm = await LocalNotifications.checkPermissions();
        if (perm.display !== 'granted') {
            const req = await LocalNotifications.requestPermissions();
            if (req.display !== 'granted') return undefined;
        }
        const notifId = Math.floor(Math.random() * 1_000_000_000);
        await LocalNotifications.schedule({
            notifications: [{
                title: item.charName,
                body: item.text.slice(0, 120),
                id: notifId,
                schedule: { at: new Date(item.plannedAt), allowWhileIdle: true },
                smallIcon: 'ic_stat_icon_config_sample',
                extra: { charId: item.charId, source: 'offline_push' },
            }],
        });
        return notifId;
    } catch (e) {
        console.warn('📒 [OfflinePush] 预约通知失败（打开 App 时仍会 flush）', e);
        return undefined;
    }
}

/**
 * 生成一条"未来消息"文本（轻调用：核心上下文 + 近期消息摘要，纯文本输出，
 * 不走 applyAssistantPostProcessing 的副作用管线——预生成内容必须无副作用）。
 */
async function generateFutureText(
    char: { id: string; name: string } & Record<string, any>,
    userProfile: { name: string },
    api: { baseUrl: string; apiKey: string; model: string },
    plannedAt: number,
): Promise<string | null> {
    if (!api?.baseUrl || !api?.apiKey) return null;
    try {
        const recentMsgs = await DB.getRecentMessagesByCharId(char.id, 20);
        const recentContext = recentMsgs.map(m => {
            const content = normalizeMessageContent(m, char.name, userProfile.name);
            return `${m.role === 'user' ? 'User' : 'You'}: ${content}`;
        }).join('\n').slice(-3000);

        const when = new Date(plannedAt);
        const timeStr = `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
        const systemPrompt = `${ContextBuilder.buildCoreContext(char as any, { name: userProfile.name } as any, true, undefined, undefined, { worldbookScene: 'proactive.self' })}

### [Future Message Task]
你在预写一条**稍后（约 ${timeStr} 前后）会主动发给${userProfile.name}的消息**。现在还没到发送时间，所以请写一条"到时候依然成立"的消息：结合你最近的生活和你们最近的互动，可以分享你在做的事、突然想到 ta 的话、或随口的一句关心。
要求：只输出消息正文本身（1~2 句，符合你的性格和你们的关系），不要时间戳、不要名字前缀、不要任何标签、不要引号包裹。`;

        const response = await fetch(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey}` },
            body: JSON.stringify({
                model: api.model,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: '写这条未来的消息吧。' },
                ],
                temperature: 0.9,
            }),
        });
        if (!response.ok) return null;
        const data = await response.json();
        let text = String(data?.choices?.[0]?.message?.content ?? '').trim();
        // 兜底清洗：剥掉可能的包裹符号/标签残渣
        text = text.replace(/^["'「『]+|["'」』]+$/g, '').replace(/\[\[[^\]]*\]\]/g, '').trim();
        if (!text || text.length > 200) text = text.slice(0, 200);
        return text || null;
    } catch (e) {
        console.warn('📒 [OfflinePush] 未来消息生成失败', e);
        return null;
    }
}

/**
 * 刷新某角色的离线推送池（覆盖式）：预生成 POOL_SIZE_PER_CHAR 条未来消息，
 * 时间点 = now + i * interval（封顶 24h），预约系统通知。LLM 失败的槽位静默跳过
 * （池子宁缺毋滥，绝不塞兜底废话）。
 */
export async function refreshOfflinePool(
    char: { id: string; name: string } & Record<string, any>,
    userProfile: { name: string },
    api: { baseUrl: string; apiKey: string; model: string },
    intervalMs: number,
): Promise<void> {
    // 总开关关闭：不再预生成，顺手清掉该角色可能残留的旧预约通知。
    if (!OFFLINE_PUSH_ENABLED) {
        const stale = loadPool().filter(p => p.charId === char.id);
        for (const old of stale) await cancelNotification(old.notifId);
        if (stale.length) {
            savePool(loadPool().filter(p => p.charId !== char.id));
            console.log(`📒 [OfflinePush] 总开关已关闭，清掉 ${char.name} 的 ${stale.length} 条残留预约`);
        }
        return;
    }
    try {
        // 覆盖式：先清掉该角色旧 pending + 取消其通知
        const pool = loadPool().filter(p => p.charId !== char.id);
        for (const old of loadPool().filter(p => p.charId === char.id)) {
            await cancelNotification(old.notifId);
        }

        const step = Math.max(30 * 60 * 1000, intervalMs);
        const newItems: PendingOfflinePush[] = [];
        for (let i = 1; i <= POOL_SIZE_PER_CHAR; i++) {
            const plannedAt = Date.now() + step * i;
            if (plannedAt - Date.now() > SCHEDULE_CAP_MS) break;
            const text = await generateFutureText(char, userProfile, api, plannedAt);
            if (!text) continue;
            const item: PendingOfflinePush = {
                id: `op-${char.id}-${plannedAt}-${Math.floor(Math.random() * 1e6)}`,
                charId: char.id,
                charName: char.name,
                text,
                plannedAt,
            };
            item.notifId = await scheduleNotification(item);
            newItems.push(item);
        }
        savePool([...pool, ...newItems]);
        if (newItems.length) console.log(`📒 [OfflinePush] ${char.name} 预约了 ${newItems.length} 条未来消息`);
    } catch (e) {
        console.warn('📒 [OfflinePush] 刷新推送池失败', e);
    }
}

export interface FlushResult {
    flushed: PendingOfflinePush[];
    /** 仍在池里等未来的项（通知已取消，等下次 refresh 重排） */
    kept: number;
}

/**
 * flush 所有到期的预生成消息进聊天（timestamp = plannedAt），取消对应通知。
 * 幂等：flush 即从池子移除。App 打开时和可见心跳时调用。
 */
export async function flushDueOfflinePushes(): Promise<FlushResult> {
    // 总开关关闭：不落库任何预生成气泡，并清掉全池残留预约。
    if (!OFFLINE_PUSH_ENABLED) {
        await purgePoolWhenDisabled();
        return { flushed: [], kept: 0 };
    }
    const now = Date.now();
    const pool = loadPool();
    const due = pool.filter(p => p.plannedAt <= now);
    const future = pool.filter(p => p.plannedAt > now);

    for (const item of due) {
        try {
            await DB.saveMessage({
                charId: item.charId,
                role: 'assistant',
                type: 'text',
                content: item.text,
                timestamp: item.plannedAt,
                metadata: { source: 'offline_push' },
            } as any);
            await cancelNotification(item.notifId);
            try { window.dispatchEvent(new CustomEvent('active-msg-progress', { detail: { charId: item.charId } })); } catch { /* 静默 */ }
        } catch (e) {
            console.warn('📒 [OfflinePush] flush 失败，保留待下次', e);
            continue;
        }
    }
    // 未来项：通知取消（活着时在线主动消息接管），文本保留等 refresh 重排
    for (const item of future) {
        await cancelNotification(item.notifId);
    }
    savePool(future.map(({ notifId: _n, ...rest }) => rest));
    return { flushed: due, kept: future.length };
}

/** 池子里是否有某角色的待发项（UI 可用作小标记） */
export function hasPendingOfflinePush(charId: string): boolean {
    return loadPool().some(p => p.charId === charId);
}
