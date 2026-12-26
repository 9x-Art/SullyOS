/**
 * 活人系统 · L1 关系网近况自动推进（调度辅助）
 *
 * 关系人账户表 `advanceAccounts` 已经有了数据层 API（喂 currentState / openThreads），
 * 但缺"调度源头"——什么时候、用什么素材驱动它。
 *
 * 本模块提供轻量的派生：
 * - 从最近的生活支线 / 承诺，生成 L1 账户的近况 feed
 * - 主聊流每完成一次，自动推进一次（fire-and-forget，不阻塞主回复）
 * - 失败静默降级，永不阻塞主链路
 *
 * 约束：
 * - 只更新 currentState（动态近况），不动 note（用户手写）
 * - openThread 只在「确实有相关支线卡壳」时打开，绝不凭空制造
 * - 推进有节流：同关系人一天内不重复被喂（lastMentioned 已充当近似冷却）
 */
import { LifeThread, PromiseLine, RelationshipAccount } from '../types';
import { advanceAccounts } from './relationshipAccounts';
import { safeFetchJson, extractContent } from './safeApi';

/** LLM 造近况的节流：同关系人最近 N 天内被喂过，就不重复造（lastMentioned 作哨兵）。 */
const NEAR_STATE_GAP_MS = 3 * 86400000;

/** 给 LLM 的近况生成所需的最小 API 信息。 */
export interface NearStateApiConfig {
    baseUrl: string;
    apiKey: string;
    model: string;
}

type Gate = '私人' | '可分享' | '得更熟才说';

interface FeedItem {
    accountId: string;
    currentState?: string;
    openThreads?: { title: string; intimacyGate?: Gate; tone?: 'good' | 'bad' }[];
}

/**
 * 从 lifeThreads + promises 派生 L1 账户的近况 feed。
 *
 * 启发式匹配：账户的 `name` / `relation` / `bond` 与生活支线或承诺的 title 任意匹配，
 * 视为「这条线涉及这个人」→ 推进他的 currentState，并按线的状态开线程：
 * - 卡壳（收尾+烦/放不下）→ tone:'bad' 悬着线程（原有行为）
 * - 顺利推进（进行中+attitude 偏正）→ tone:'good' 开心线程（B 方案：朋友不只是麻烦制造机）
 * - 结束的线 → currentState 记「弄完了」，不开线程 → advanceAccounts 自动关掉旧的 open 线程
 *
 * @returns 喂料列表（可能为空）
 */
export function deriveAccountsFeed(accounts: RelationshipAccount[], lifeThreads: LifeThread[], promises: PromiseLine[]): FeedItem[] {
    const feed: FeedItem[] = [];

    for (const acc of accounts) {
        const keywords = [acc.name, acc.relation, acc.bond].filter((s): s is string => !!s && !!s.trim());
        if (keywords.length === 0) continue;

        const matched = lifeThreads.filter((t) => keywords.some((kw) => t.title && t.title.includes(kw)));
        const matchedPromises = promises.filter((p) => keywords.some((kw) => p.title && p.title.includes(kw)));

        if (matched.length === 0 && matchedPromises.length === 0) continue;

        const stuck = matched.filter((t) => t.stage === '收尾' && t.attitude && /烦|放不下/.test(t.attitude));
        const active = matched.filter((t) => t.stage === '进行中');
        const done = matched.filter((t) => t.stage === '结束');
        const unresolved = matchedPromises.filter((p) => p.status === '悬着' || p.status === '推进中');
        const fulfilled = matchedPromises.filter((p) => p.status === '已兑现');

        // 派生当前状态文本
        const parts: string[] = [];
        if (active.length) parts.push(`那件「${active[0].title}」还在弄着`);
        if (stuck.length) parts.push(`「${stuck[0].title}」卡着没完，有点烦`);
        if (done.length) parts.push(`「${done[0].title}」总算是弄完了`);
        if (fulfilled.length) parts.push(`答应的「${fulfilled[0].title}」也办妥了`);
        if (unresolved.length) parts.push(`答应过「${unresolved[0].title}」的事还悬着`);
        const currentState = parts.length ? parts.join('；') : undefined;

        // 派生 openThread：卡壳→bad（原有），顺利推进→good（B 方案）。
        // 结束的线/已兑现的承诺不传线程 → advanceAccounts 把旧的 open 线程收敛关闭。
        const openThreads: FeedItem['openThreads'] = [];
        if (stuck.length) openThreads.push({ title: `${stuck[0].title}没弄完`, intimacyGate: '可分享', tone: 'bad' });
        if (unresolved.length) openThreads.push({ title: `${unresolved[0].title}的承诺`, intimacyGate: '可分享', tone: 'bad' });
        const activePositive = active.find((t) => t.attitude && /顺|开心|满意|期待|踏实|轻松|成就/.test(t.attitude));
        if (activePositive) openThreads.push({ title: `「${activePositive.title}」弄着挺顺`, intimacyGate: '可分享', tone: 'good' });

        feed.push({ accountId: acc.id, currentState, openThreads });
    }

    return feed;
}

/**
 * 用 LLM 给「没被任何生活支线/承诺匹配到」的关系人补一条当下近况。
 * 让那些标题碰不上关键词的人也有血肉，而不是一直只有用户手写的 note。
 * 一次调用批量生成多个人的近况，省 token；失败静默返回空数组。
 */
async function generateNearStateByLLM(api: NearStateApiConfig, charName: string, targets: RelationshipAccount[]): Promise<FeedItem[]> {
    try {
        const roster = targets.map((a) => {
            const rel = a.relation ? `，${a.relation}` : '';
            const bond = a.bond ? `（跟他${a.bond}）` : '';
            const note = a.note ? `，人设：${a.note}` : '';
            return `- ${a.name}${rel}${bond}${note}`;
        }).join('\n');
        const prompt = `你是角色「${charName}」身边的人。下面这些是「${charName}」关系网里已确认存在的人，但他们最近的生活近况还空白。请为每个人造一句「此刻的近况」（一句现在进行时的生活细节，让这个人是活的：在忙的事、近来的状态、刚发生的琐事），要贴合每人的关系/亲疏/人设，别写模板套话、别彼此重复、别编得超出其人设太多。

情绪要像真人一样有起伏：正面（帮上忙了、有喜事、处得开心）、中性（各忙各的日常）、负面（闹别扭、有麻烦）都要有可能，按人设自然分布，不要清一色写成烦心事。

${roster}

只输出一个 JSON 数组，不要 markdown 代码块，直接返回：
[{"name":"人名","currentState":"一句话近况"}]`;
        const data = await safeFetchJson(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey}` },
            body: JSON.stringify({
                model: api.model,
                messages: [{ role: 'user', content: prompt }],
                max_tokens: 600,
                temperature: 0.8,
            }),
        }, 0);
        const content = extractContent(data).replace(/```json/g, '').replace(/```/g, '').trim();
        const parsed = JSON.parse(content) as { name?: string; currentState?: string }[];
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map((p) => {
                const acc = targets.find((a) => (a.name || '').trim() === (p?.name || '').trim());
                if (!acc || !p?.currentState || !String(p.currentState).trim()) return null;
                return { accountId: acc.id, currentState: String(p.currentState).trim() } as FeedItem;
            })
            .filter((x): x is FeedItem => !!x);
    } catch {
        // LLM 生成失败静默降级：至少保留支线/承诺匹配的部分
        return [];
    }
}

/**
 * 主聊流完成后调用：把派生出的 feed 喂给 advanceAccounts。
 * fire-and-forget，失败静默降级，永不阻塞主链路。
 *
 * @param opts.api 可选；提供时，会对「没被支线/承诺覆盖」的关系人用 LLM 补近况，
 *                 保证关系网里的人即使标题碰不上支线也有活的近况。
 * @param opts.charName 角色名，用于 LLM 生成时的语境
 */
export async function feedAccountsFromRecent(
    charId: string,
    accounts: RelationshipAccount[],
    lifeThreads: LifeThread[],
    promises: PromiseLine[],
    opts?: { api?: NearStateApiConfig; charName?: string },
): Promise<void> {
    try {
        // 1. 支线/承诺匹配的近况（原有逻辑）
        const matched = deriveAccountsFeed(accounts, lifeThreads, promises);
        const matchedIds = new Set(matched.map((m) => m.accountId));

        // 2. 未覆盖且过了节流期的关系人，交给 LLM 补近况
        let llmFeed: FeedItem[] = [];
        if (opts?.api?.baseUrl && opts?.api?.apiKey) {
            const now = Date.now();
            const uncovered = accounts.filter((a) => {
                if (matchedIds.has(a.id)) return false;
                // 已有近况且最近 3 天内喂过 → 跳过，避免每次聊天都造、烧钱
                if (a.currentState && (a.lastMentioned ?? a.createdAt) > now - NEAR_STATE_GAP_MS) return false;
                return true;
            });
            if (uncovered.length) {
                llmFeed = await generateNearStateByLLM(opts.api, opts.charName || '角色', uncovered);
            }
        }

        const feed = [...matched, ...llmFeed];
        if (feed.length === 0) return;
        await advanceAccounts(charId, feed);
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('sully_accounts_updated', { detail: { charId } }));
        }
    } catch {
        // 静默吞错
    }
}