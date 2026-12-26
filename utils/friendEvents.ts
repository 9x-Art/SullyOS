/**
 * 活人系统 · 聊天回写关系网（C 方案）
 *
 * 病根：主聊流只往「生活支线/承诺」里 add 新条目，关系网（relationshipAccounts）
 * 几乎没有自动推进入口——角色在聊天里说「我把老张骂了一顿」，最近页面还挂着
 * 「打算骂他」的悬置线程，朋友的影响永远是同一件事。
 *
 * 本模块在主聊流后（与生活支线提炼同一次 LLM 调用）抽「他和关系网里的人之间
 * 发生了什么」，回写到账户表：
 * - currentState → 这个人的近况推进（堆积式：新近况直接替换旧的，lastMentioned 起冷却）
 * - resolved: true → 该人名下 open 的悬置线程全部关闭（事情了结了）
 * - 线程不凭空新增：对话里没提到的人一律不动
 *
 * 纯函数 deriveAccountFeedFromEvents 便于测试；recordFriendEvents 负责落库，静默降级。
 */
import { RelationshipAccount } from '../types';
import { advanceAccounts } from './relationshipAccounts';

/** 从对话里抽出的朋友事件（LLM 产出，字段都可选防幻觉）。 */
export interface FriendEvent {
    /** 关系网里的人名（应能匹配到某个账户） */
    name?: string;
    /** 一句话新近况：这件事怎么发展的 / 他做了什么 */
    state?: string;
    /** 之前悬着的事是否已经了结（骂完了/和好了/办妥了） */
    resolved?: boolean;
}

/** LLM 事件与账户的匹配：精确名 → 名字互相包含，都不中视为没提到这个人。 */
export function matchAccount(accounts: RelationshipAccount[], name: string): RelationshipAccount | null {
    const n = (name || '').trim();
    if (!n) return null;
    return (
        accounts.find((a) => (a.name || '').trim() === n) ||
        accounts.find((a) => n.includes((a.name || '').trim()) || (a.name || '').trim().includes(n)) ||
        null
    );
}

/**
 * 纯函数：把朋友事件折算成 advanceAccounts 的 feed。
 * - 有 state → currentState 推进
 * - resolved → openThreads 传空数组（advanceAccounts 会把该人所有 open 线程关闭）
 * - 匹配不到人 / 事件为空 → 跳过
 */
export function deriveAccountFeedFromEvents(
    accounts: RelationshipAccount[],
    events: FriendEvent[],
): { accountId: string; currentState?: string; openThreads?: never[] }[] {
    const feed: { accountId: string; currentState?: string; openThreads?: never[] }[] = [];
    for (const ev of events || []) {
        const acc = matchAccount(accounts, ev?.name || '');
        if (!acc) continue;
        const state = String(ev.state || '').trim();
        if (!state && !ev.resolved) continue;
        feed.push({
            accountId: acc.id,
            currentState: state || undefined,
            // 传空数组 = 关闭该人所有 open 线程（事情了结）
            openThreads: ev.resolved ? [] : undefined,
        });
    }
    // 同一个人多条事件：后面的覆盖前面的（最新发展为准）——保留每个账户最后一次
    return dedupeKeepLast(feed);
}

/** 保留每个 accountId 的最后一条 feed（后面的覆盖前面的）。 */
function dedupeKeepLast(feed: { accountId: string; currentState?: string; openThreads?: never[] }[]) {
    const seen = new Set<string>();
    const out: typeof feed = [];
    for (let i = feed.length - 1; i >= 0; i--) {
        if (seen.has(feed[i].accountId)) continue;
        seen.add(feed[i].accountId);
        out.unshift(feed[i]);
    }
    return out;
}

/**
 * 落库入口：把事件回写到关系网。静默降级，绝不阻塞主链路。
 */
export async function recordFriendEvents(charId: string, events: FriendEvent[], accounts: RelationshipAccount[]): Promise<void> {
    try {
        const feed = deriveAccountFeedFromEvents(accounts, events);
        if (!feed.length) return;
        await advanceAccounts(charId, feed);
        // 通知「最近」面板实时拉取最新账户表
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('sully_accounts_updated', { detail: { charId } }));
        }
    } catch {
        // 静默吞错
    }
}
