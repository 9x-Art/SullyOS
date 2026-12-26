/**
 * 活人系统 · L1 关系人账户表核心
 *
 * 以 char 为主键的第一方持久关系网（独立建表，不挂查手机名下）。
 * 用户填骨架（name/relation/bond/note），系统养近况（currentState/openThread/lastMentioned）。
 *
 * 数据哲学抄自查手机 PhoneContact 三字段：
 * - note：用户手写确立事实，系统推进**永不覆盖**
 * - learned：他对此人的「印象」，注入时强制「未必属实」措辞；只有他「亲历」的事件才可升级为事实
 * - openThread：悬置话题（= openThread 本体）
 *
 * 生命周期铁律：进了账户表的人就持久存在，除非用户手动删；系统只许更新 currentState、开关 openThread，严禁默默换人。
 *
 * 全部静默降级：读不到素材返回空数组/空串，绝不抛错阻塞主链路。
 */
import { CharacterProfile, OpenThread, RelationshipAccount } from '../types';
import { DB } from './db';

/** 一个角色的关系网建议骨架数量上限（3~6 个够了，别贪多）。 */
export const ACCOUNT_SOFT_LIMIT = 6;

function genId(prefix: string): string {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function normName(name: string): string {
    return (name || '').trim();
}

/** 读一个角色的关系网账户表；角色不存在或没建过返回空数组。 */
export async function getAccounts(charId: string): Promise<RelationshipAccount[]> {
    try {
        const chars = await DB.getAllCharacters();
        const char = chars.find((c) => c.id === charId);
        return char?.relationshipAccounts ?? [];
    } catch {
        return [];
    }
}

/**
 * 读一个角色并按不可变方式替换其账户表落库。
 * 返回替换后的账户表；任何一步失败返回 null（调用方自行降级）。
 */
async function saveAccounts(charId: string, accounts: RelationshipAccount[]): Promise<RelationshipAccount[] | null> {
    try {
        const chars = await DB.getAllCharacters();
        const idx = chars.findIndex((c) => c.id === charId);
        if (idx === -1) return null;
        const updated: CharacterProfile = { ...chars[idx], relationshipAccounts: accounts };
        await DB.saveCharacter(updated);
        return accounts;
    } catch {
        return null;
    }
}

/** 新增一个关系人账户（用户填骨架）。重名自动去重，超过软上限拒绝新增。 */
export async function addAccount(
    charId: string,
    input: { name: string; relation?: string; bond?: string; note?: string },
): Promise<{ ok: true; account: RelationshipAccount } | { ok: false; reason: 'duplicate' | 'limit' | 'empty' }> {
    const name = normName(input.name);
    if (!name) return { ok: false, reason: 'empty' };
    const accounts = await getAccounts(charId);
    if (accounts.some((a) => normName(a.name) === name)) return { ok: false, reason: 'duplicate' };
    if (accounts.length >= ACCOUNT_SOFT_LIMIT) return { ok: false, reason: 'limit' };

    const account: RelationshipAccount = {
        id: genId('racc'),
        charId,
        name,
        relation: input.relation,
        bond: input.bond,
        note: input.note,
        createdAt: Date.now(),
    };
    const saved = await saveAccounts(charId, [...accounts, account]);
    if (!saved) return { ok: false, reason: 'empty' }; // 落库失败，复用空串哨兵
    return { ok: true, account };
}

/** 删除一个关系人账户（唯一允许把人移出关系网的入口——生命周期铁律）。 */
export async function removeAccount(charId: string, accountId: string): Promise<boolean> {
    const accounts = await getAccounts(charId);
    const next = accounts.filter((a) => a.id !== accountId);
    if (next.length === accounts.length) return false;
    const saved = await saveAccounts(charId, next);
    return saved !== null;
}

/**
 * 更新账户的「骨架」字段（relation/bond/note）。
 * 只允许改用户定的骨架；currentState/openThread/learned 由系统养，不在这个入口碰。
 */
export async function updateAccountSkeleton(
    charId: string,
    accountId: string,
    patch: { relation?: string; bond?: string; note?: string },
): Promise<boolean> {
    const accounts = await getAccounts(charId);
    const idx = accounts.findIndex((a) => a.id === accountId);
    if (idx === -1) return false;
    const next = accounts.map((a, i) =>
        i === idx
            ? { ...a, relation: patch.relation ?? a.relation, bond: patch.bond ?? a.bond, note: patch.note ?? a.note }
            : a,
    );
    const saved = await saveAccounts(charId, next);
    return saved !== null;
}

/** 标记某人在对话里被提到了一次（刷新 lastMentioned 冷却）。 */
export async function touchMention(charId: string, accountId: string, at = Date.now()): Promise<void> {
    const accounts = await getAccounts(charId);
    const idx = accounts.findIndex((a) => a.id === accountId);
    if (idx === -1) return;
    const next = accounts.map((a, i) => (i === idx ? { ...a, lastMentioned: at } : a));
    await saveAccounts(charId, next);
}

/**
 * 系统「养近况」：推进一个角色的关系网动态。
 *
 * - 对每个账户，如果 currentState 为空或超过 N 天没动，给它更新一次（素材来自传入的近况文本）。
 * - 可以开一个新 openThread、关掉一个旧的（传入 desiredOpenThreads 做收敛）。
 * - 生命周期铁律：只更新 currentState / 开关 openThread，严禁新增/删除/换人。
 *
 * @param charId 角色主键
 * @param feed 系统给这些人的近况素材（由上层调用方生成，可能是生活线/承诺/LLM 产出）
 */
export async function advanceAccounts(
    charId: string,
    feed: { accountId: string; currentState?: string; openThreads?: { title: string; intimacyGate?: OpenThread['intimacyGate']; tone?: OpenThread['tone'] }[] }[],
): Promise<void> {
    try {
        const accounts = await getAccounts(charId);
        const now = Date.now();
        const next = accounts.map((acc) => {
            const f = feed.find((x) => x.accountId === acc.id);
            if (!f) return acc;
            const updated: RelationshipAccount = { ...acc };

            // currentState 有内容就推进（note 永不覆盖）
            if (f.currentState && normName(f.currentState)) {
                updated.currentState = f.currentState;
                updated.lastMentioned = now; // 近况变动 = 他刚聊过这件事，起冷却
            }

            // openThread 收敛：传入的悬置事全量替换，旧的 open=true 不再传入即视为已了结/关掉
            if (Array.isArray(f.openThreads)) {
                const existing = acc.openThreads ?? [];
                const kept = existing.filter((t) => !t.open || f.openThreads!.some((nt) => nt.title === t.title));
                const fresh = f.openThreads
                    .filter((nt) => !existing.some((t) => t.title === nt.title))
                    .map((nt): OpenThread => ({
                        id: genId('oth'),
                        title: nt.title,
                        open: true,
                        intimacyGate: nt.intimacyGate,
                        tone: nt.tone,
                        createdAt: now,
                    }));
                updated.openThreads = [...kept, ...fresh];
            }
            return updated;
        });
        await saveAccounts(charId, next);
    } catch {
        // 静默吞错：附加系统失败永不阻塞主链路
    }
}

/**
 * 把关系网拼成注入素材（供今日状态块 / 主动消息 / 溢出用）。
 *
 * 返回字符串，含每个活账户的近况 + 悬置事。强调「未必属实」措辞，防幻觉。
 * 空材料返回空串（合法）。
 */
/**
 * 活人系统 · 按名字取某联系人对应的关系人账户，拼出「和 TA 之间最近发生的事」。
 * 供查手机生成聊天时注入（让对话映射关系网里记录下的近况/悬着的事）。
 * 没匹配或没近况返回空串（合法）。只读，不改动关系网数据。
 */
export function buildContactNearState(accounts: RelationshipAccount[], contactName: string): string {
    const name = normName(contactName);
    if (!name) return '';
    const ra = accounts.find((a) => normName(a.name) === name);
    if (!ra) return '';
    const bits: string[] = [];
    if (ra.currentState) bits.push(ra.currentState);
    const open = (ra.openThreads ?? []).filter((t) => t.open);
    if (open.length) bits.push(`还有件悬着的事：${open[0].title}`);
    return bits.join('；');
}

export function buildAccountsSummary(accounts: RelationshipAccount[], opts?: { maxAccounts?: number; now?: number }): string {
    const now = opts?.now ?? Date.now();
    // 只要进了关系网（用户确定存在的人）就都保留——哪怕还没养出近况，
    // 也至少要让角色知道「有这么个人、跟他是什么关系」，否则被问"你身边有谁"时
    // 会因摘要里查无此人而复述用户设定。按冷却最久优先。
    const active = [...accounts]
        .filter((a) => (a.name || '').trim())
        .sort((a, b) => (a.lastMentioned ?? 0) - (b.lastMentioned ?? 0));
    const limited = active.slice(0, opts?.maxAccounts ?? 5);

    if (!limited.length) return '';

    // 输出用第一人称「记忆」句式而非「档案」句式：identity 直接说「他是我同事」，
    // note 变成「我印象里他……」，避免模型把设定条目当台词整段背出来。
    const lines = limited.map((a) => {
        const bits: string[] = [];
        const rel = a.relation ? `，他是我${a.relation}` : '';
        const bond = a.bond ? `（我跟他算是${a.bond}）` : '';
        const identity = `${a.name}${rel}${bond}`;
        if (a.currentState) {
            bits.push(a.currentState);
        } else if (a.note) {
            bits.push(`我印象里他${a.note}`);
        }
        const open = (a.openThreads ?? []).filter((t) => t.open);
        if (open.length) bits.push(`我们还有件悬着的事：${open[0].title}`);
        if (a.learned) bits.push(`（关于他，我【未必属实】的印象：${a.learned}）`);
        // 只有很久没提才点一句，避免「上次提他是X天前」这种系统感元信息诱发复述
        const gap = a.lastMentioned ? Math.floor((now - a.lastMentioned) / 86400000) : -1;
        if (gap >= 7) bits.push('（有些日子没怎么提他了）');
        return bits.length ? `${identity}：${bits.join('；')}` : identity;
    });

    return `【我身边的人（都是我的熟人）】${lines.join('\n')}`;
}
