/**
 * 活人系统 · L2 今日状态块
 *
 * 一天一次生成（mood / occupation / towardYou / smallThing），挂系统提示最前面。
 * - 触发/过期判定沿用 dailySchedule.ts 模式：date 是否属今天的角色当地日；旧记录迁移而非复用。
 * - 素材只从账本读（关系网 / lifeThreads / 负面账本 / innerState），不随机。
 * - 空材料合法：抽不出就留空。
 * - 第2层跨时段恢复：隔一段时间重算时，先按「这段在忙/闲」回拉旧基调，再叠加当天新账本。
 * - 第1层活基线：当天内可被 tuneTodayState 微调（被哄↑/被吵↓），预留 B 接口锚点。
 *
 * 附加系统失败静默降级，永不阻塞主链路。
 */
import { CharacterProfile, TodayStateBlock } from '../types';
import { DB } from './db';
import { getLocalDateKey } from './localDate';
import { nowInTimeZone, resolveCharTimeZone } from './timezone';
import {
    collectNegativeSources,
    collectPositiveSources,
    computeRecoveryCoeff,
    pickLeadingMood,
    recoveryAmount,
    NegativeLedgerInput,
} from './negativeMoodLedger';
import { buildAccountsSummary, getAccounts } from './relationshipAccounts';
import { buildLifeThreadsSummary, getLifeThreads } from './lifeThreads';
import { getRelationIntent, buildRelationSafeBlock } from './relationIntent';
import { buildFestivalAwarenessBlock } from './realtimeWorld';
import { buildWeijingAwarenessBlock } from './weijing';
import { buildCoupleSpaceBlock } from './coupleSpace';

/** 读角色的今日状态块。 */
export async function getTodayState(charId: string): Promise<TodayStateBlock | null> {
    try {
        const chars = await DB.getAllCharacters();
        const char = chars.find((c) => c.id === charId);
        return char?.todayState ?? null;
    } catch {
        return null;
    }
}

/** 该块的 date 是否属于「今天」（角色当地日）。沿用 dailySchedule 的判定。 */
export function belongsToToday(block: TodayStateBlock | null, tz?: string, at: Date = new Date()): boolean {
    if (!block) return false;
    return block.date === getLocalDateKey(nowInTimeZone(tz, at));
}

/**
 * 今日状态块是否应该（重新）生成：没建过，或 date 不是今天的角色当地日。
 */
export function shouldRegenerate(char: Pick<CharacterProfile, 'customTimezoneEnabled' | 'customTimezone'>, block: TodayStateBlock | null, at: Date = new Date()): boolean {
    const tz = resolveCharTimeZone(char);
    return !belongsToToday(block, tz, at);
}

/**
 * 生成今日状态块（一天一次）。只从账本读素材，空材料合法。
 *
 * @param char 角色
 * @param input 额外素材（promises / 纪念日 / 断联天数 / innerState），由调用方组装
 * @param at 当前时刻
 */
export async function generateTodayState(
    char: CharacterProfile,
    input: Omit<NegativeLedgerInput, 'charId' | 'accounts' | 'lifeThreads'> = {},
    at: Date = new Date(),
): Promise<TodayStateBlock | null> {
    try {
        const tz = resolveCharTimeZone(char);
        const dateKey = getLocalDateKey(nowInTimeZone(tz, at));
        const prev = char.todayState;

        // 第2层 · 跨时段恢复：距上次生成过了一段时间，先按「这段在忙/闲」回拉旧基调
        let baseScore = 0;
        let prevSmallThing = '';
        let prevTowardYou = '';
        if (prev && prev.date !== dateKey && prev.generatedAt) {
            const accounts = await getAccounts(char.id);
            const lifeThreads = await getLifeThreads(char.id);
            const coeff = computeRecoveryCoeff(lifeThreads, accounts);
            const recover = recoveryAmount(at.getTime() - prev.generatedAt, coeff);
            // 回拉：把旧分值往 0 拉（回归均值），恢复越多越接近 0
            baseScore = prev.score > 0 ? Math.round(prev.score * (1 - recover)) : Math.round(prev.score + Math.abs(prev.score) * recover);
            prevSmallThing = prev.smallThing ?? '';
            prevTowardYou = prev.towardYou ?? '';
        }

        // 读取账本素材（关系网 / lifeThreads）
        const accounts = await getAccounts(char.id);
        const lifeThreads = await getLifeThreads(char.id);

        // 负面账本 → 主导负面（只从账本读）
        const sources = collectNegativeSources({ charId: char.id, accounts, lifeThreads, ...input });
        // 正面账本（A 方案）：好事也记账，与负面按权重对冲
        const posSources = collectPositiveSources({ accounts, lifeThreads });

        // occupation：他（char）这阵子在忙什么，只从自己的生活支线读（有就用，没有就空）
        // ⚠️ 别掺关系网朋友的近况（currentState 是「朋友的一天」，不是他的）
        const occupation = buildOccupation(lifeThreads);
        // towardYou：主导负面若是关于用户的，towardYou 倾向负面；否则中性/想你了
        const towardYou = buildTowardYou(sources, prevTowardYou);
        // smallThing：从生活支线/承诺/关系网 openThread 抽一件，抽不出留空
        const smallThing = buildSmallThing(lifeThreads, accounts, input.promises ?? [], prevSmallThing);

        // score：负面来源扣分 + 正面来源加分（好事对冲），加生理压力，扣掉恢复后叠加到当日
        const negScore = sources.reduce((sum, s) => sum + Math.min(15, s.weight / 6), 0);
        const posScore = posSources.reduce((sum, s) => sum + Math.min(12, s.weight / 6), 0);
        const physio = sources.find((s) => s.kind === 'self_physio');
        const physioPenalty = physio ? Math.round(physio.strength * 20) : 0;
        const score = Math.max(-100, Math.min(100, baseScore - negScore + posScore - physioPenalty));

        const block: TodayStateBlock = {
            date: dateKey,
            mood: pickLeadingMood(sources, posSources)
                || (score < 0 ? '今天有点闷' : score > 30 ? '今天状态不错' : undefined),
            occupation: occupation || undefined,
            towardYou: towardYou || undefined,
            smallThing: smallThing || undefined,
            score,
            generatedAt: at.getTime(),
        };

        // 落库（不可变更新 char.todayState）
        const chars = await DB.getAllCharacters();
        const idx = chars.findIndex((c) => c.id === char.id);
        if (idx !== -1) {
            const updated: CharacterProfile = { ...chars[idx], todayState: block };
            await DB.saveCharacter(updated);
        }
        return block;
    } catch {
        return null; // 静默降级，不阻塞主链路
    }
}

/** occupation：他（char）这阵子在忙什么，素材只来自自己的生活支线（有素材才非空）。 */
function buildOccupation(lifeThreads: import('../types').LifeThread[]): string {
    const active = lifeThreads.filter((t) => t.stage !== '结束').map((t) => t.title);
    return active.slice(0, 3).join('；');
}

/** towardYou：主导负面若关于用户→负面；有想说的→想你了；否则中性。 */
function buildTowardYou(
    sources: import('./negativeMoodLedger').NegativeSource[],
    fallback = '',
): string {
    const userSource = sources.find((s) => s.kind.startsWith('user_'));
    if (userSource) return '有点小情绪';
    if (sources.some((s) => s.kind === 'self_physio')) return '有点累，想被理理';
    return fallback || '想你了';
}

/** smallThing：从生活支线/承诺/关系网 openThread 抽一件「今天想跟他说的小事」；抽不出留空（合法）。 */
function buildSmallThing(
    lifeThreads: import('../types').LifeThread[],
    accounts: import('../types').RelationshipAccount[],
    promises: import('./negativeMoodLedger').PromiseLedgerItem[],
    fallback = '',
): string {
    const fromThread = lifeThreads.find((t) => t.stage === '进行中' && t.mentionProb >= 0.4);
    if (fromThread) return `今天想把${fromThread.title}的事跟他聊聊`;
    const fromOpen = accounts.find((a) => (a.openThreads ?? []).some((t) => t.open));
    if (fromOpen) return `想跟他说说${fromOpen.name}那件事`;
    const fromPromise = promises.find((p) => p.status === '悬着' || p.status === '推进中');
    if (fromPromise) return `想问他还记不记得${fromPromise.title}`;
    return fallback || '';
}

/** 把今日状态块拼成注入文本（每轮挂系统提示最前面）。空块返回空串（合法）。 */
export function buildTodayStateInjection(block: TodayStateBlock | null): string {
    if (!block) return '';
    const parts = [
        block.mood && `心情：${block.mood}`,
        block.occupation && `这阵子在忙：${block.occupation}`,
        block.towardYou && `对你的状态：${block.towardYou}`,
        block.smallThing && `今天想跟你说：${block.smallThing}`,
    ].filter(Boolean);
    return parts.length ? `【今天的我】${parts.join('；')}` : '';
}

/** 一次取齐「今日状态块 + 素材摘要」注入文本，供 buildChatRequestPayload 注入。空返回空串（合法）。 */
export async function getTodayInjectables(
    char: CharacterProfile,
    extra?: Omit<NegativeLedgerInput, 'charId' | 'accounts' | 'lifeThreads'>,
    now: Date = new Date(),
    opts: { includeRealtimeWorld?: boolean; includeWeijing?: boolean; includeCoupleSpace?: boolean } = {},
): Promise<{ todayStateText: string; materialSummary: string }> {
    try {
        // 需要重新生成时才生成（一天一次），否则读已有的
        let block = char.todayState && belongsToToday(char.todayState, resolveCharTimeZone(char), now)
            ? char.todayState
            : await generateTodayState(char, extra ?? {}, now);
        if (!block) {
            // 连生成都失败：至少给出素材摘要（可能为空），静默降级
            const accounts = await getAccounts(char.id);
            const lifeThreads = await getLifeThreads(char.id);
            return { todayStateText: '', materialSummary: buildMaterialSummary(accounts, lifeThreads, extra?.promises ?? []) };
        }
        const accounts = await getAccounts(char.id);
        const lifeThreads = await getLifeThreads(char.id);
        // 关系意向安全块（心态/方向/节奏/避免）拼进日常注入；剧透字段（nextAction/requiredSignal）只走主动消息
        const relationBlock = buildRelationSafeBlock(getRelationIntent(char.id));
        // 真实世界感知（P2a）：节日块，让角色"因世界变化而发"；零依赖、无节日时返回空串。
        // 平行世界（帷境）等不该被现实日历串戏 → includeRealtimeWorld=false 时不注入（默认 true）。
        const worldBlock = opts.includeRealtimeWorld !== false ? buildFestivalAwarenessBlock(char, now) : '';
        // 帷境知情块（P1b）：知道某篇作品存在的角色收到「读过≠经历」的结构化事实；默认注入。
        const weijingBlock = opts.includeWeijing !== false ? await buildWeijingAwarenessBlock(char.id) : '';
        // 情侣空间知情块（P2）：临近倒计时/新悄悄话/偏好/随身礼物；默认注入。
        const coupleBlock = opts.includeCoupleSpace !== false ? await buildCoupleSpaceBlock(char.id) : '';
        return {
            todayStateText: buildTodayStateInjection(block) + (relationBlock || '') + (worldBlock || '') + (weijingBlock || '') + (coupleBlock || ''),
            materialSummary: buildMaterialSummary(accounts, lifeThreads, extra?.promises ?? []),
        };
    } catch {
        return { todayStateText: '', materialSummary: '' };
    }
}

/** 素材摘要：关系网近况 + 生活支线 + 承诺（同入口，勿分头注入）。 */
export function buildMaterialSummary(
    accounts: import('../types').RelationshipAccount[],
    lifeThreads: import('../types').LifeThread[],
    promises: import('./negativeMoodLedger').PromiseLedgerItem[] = [],
): string {
    const parts: string[] = [];
    const acc = buildAccountsSummary(accounts);
    if (acc) parts.push(acc);
    const thr = buildLifeThreadsSummary(lifeThreads);
    if (thr) parts.push(thr);
    const pending = promises.filter((p) => p.status === '悬着' || p.status === '推进中').map((p) => p.title);
    if (pending.length) parts.push(`【还悬着的约定】${pending.join('、')}`);
    return parts.join('\n');
}

/**
 * 第1层 · 活基线微调：被哄→回弹（score↑），被吵/踩雷→叠加变差（score↓）。
 * ⚠️ 预留 B 接口：主聊流的「哄/吵识别」将来在这里接（当轮情感微调入口锚点）。
 * 本期（A 起步）提供手动调用入口，不接自动识别。
 */
export async function tuneTodayState(charId: string, delta: number): Promise<boolean> {
    try {
        const chars = await DB.getAllCharacters();
        const idx = chars.findIndex((c) => c.id === charId);
        if (idx === -1 || !chars[idx].todayState) return false;
        const cur = chars[idx].todayState!;
        const next = Math.max(-100, Math.min(100, cur.score + Math.max(-100, Math.min(100, Math.round(delta)))));
        const updated: CharacterProfile = {
            ...chars[idx],
            todayState: {
                ...cur,
                score: next,
                mood: next <= -50 ? '今天挺down' : next < 0 ? '今天有点闷' : next > 30 ? '今天状态不错' : cur.mood,
                lastTunedAt: Date.now(),
            },
        };
        await DB.saveCharacter(updated);
        return true;
    } catch {
        return false;
    }
}
