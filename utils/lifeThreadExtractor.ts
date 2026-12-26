/**
 * 活人系统 · 生活支线/承诺自动提炼（主聊流后 fire-and-forget）
 *
 * 背景：addLifeThread / addPromise 之前只有数据层 API，没有调度源头——
 * 「神经链接-角色-最近」面板的生活支线/承诺线永远不会自动长出来。
 * 本模块补上缺失的一环：主聊流每完成一次，用 LLM 从最近对话里提炼
 * - 角色正在忙/打算忙的事（生活支线）→ addLifeThread
 * - 角色认真答应/打算的事（承诺线）→ addPromise(source:'reply')
 *
 * 纪律：
 * - 只提炼「角色自己说出口的」（对话原文里有依据），绝不凭空替他编事；
 * - 24h 节流（每天最多提炼一次，避免每次聊天都烧 token；清掉
 *   localStorage key `sullyos_lifeExtract_<charId>` 可立即重试）；
 * - 去重/并发上限交给 add 接口自带检查（title dup + 活跃支线上限 3 条）；
 * - 失败静默降级，永不阻塞主链路。
 */
import { addLifeThread, getLifeThreads, setLifeThreadStage } from './lifeThreads';
import { addPromise, getPromises } from './promiseEngine';
import { safeFetchJson, extractContent } from './safeApi';
import { getAccounts } from './relationshipAccounts';
import { recordFriendEvents, type FriendEvent } from './friendEvents';
import { saveRelationIntent, paceOf, type RelationDirection } from './relationIntent';

/** 提炼节流：同一角色 24h 内最多提炼一次。 */
const EXTRACT_GAP_MS = 24 * 3600 * 1000;
/** 参与提炼的最近消息条数。 */
const MESSAGE_WINDOW = 30;
/** 消息太少不提炼（刚聊几句没有足够素材）。 */
const MIN_MESSAGES = 6;

/** 提炼所需的 API 最小信息（与 relationshipFeed.NearStateApiConfig 同构）。 */
export interface ExtractApiConfig {
    baseUrl: string;
    apiKey: string;
    model: string;
}

export interface LifeExtractInput {
    charId: string;
    charName: string;
    userName: string;
    messages: { role: string; content: string }[];
    api: ExtractApiConfig;
    now?: number;
    /** 手动「补充一次」时传 true：绕过 24h 节流立即提炼（神经链接-角色-最近 刷新按钮）。 */
    force?: boolean;
}

function getLastExtractAt(charId: string): number {
    try {
        return parseInt(localStorage.getItem(`sullyos_lifeExtract_${charId}`) || '0', 10);
    } catch {
        return 0;
    }
}

function setLastExtractAt(charId: string, ts: number): void {
    try {
        localStorage.setItem(`sullyos_lifeExtract_${charId}`, String(ts));
    } catch {
        // 存储不可用静默（节流退化为仅会话内）
    }
}

function plainText(content: unknown): string {
    if (typeof content === 'string') return content;
    if (Array.isArray(content)) {
        return content
            .map((part) => (typeof part === 'string' ? part : (part as any)?.text || ''))
            .filter(Boolean)
            .join('\n');
    }
    return '';
}

/**
 * 主聊流完成后调用：从最近对话提炼生活支线 + 承诺并落库。
 * fire-and-forget，失败静默降级。
 */
export async function extractLifeThreadsAndPromises(input: LifeExtractInput): Promise<void> {
    try {
        const now = input.now ?? Date.now();
        if (!input.force && now - getLastExtractAt(input.charId) < EXTRACT_GAP_MS) return;
        const messages = (input.messages || []).slice(-MESSAGE_WINDOW);
        if (messages.length < MIN_MESSAGES) return;
        if (!input.api?.baseUrl || !input.api?.apiKey) return;

        const existingThreads = await getLifeThreads(input.charId);
        const existingPromises = await getPromises(input.charId);
        const accounts = await getAccounts(input.charId);
        const threadTitles = existingThreads.map((t) => t.title);
        const promiseTitles = existingPromises.map((p) => p.title);
        const accountRoster = accounts
            .map((a) => {
                const open = (a.openThreads ?? []).filter((t) => t.open).map((t) => t.title).join('、');
                return `- ${a.name}${a.relation ? `（${a.relation}）` : ''}${open ? `，悬着的事：${open}` : ''}`;
            })
            .join('\n');
        const transcript = messages
            .map((m) => {
                const text = plainText(m.content).trim();
                if (!text) return null;
                const speaker = m.role === 'user' ? input.userName : input.charName;
                return `${speaker}: ${text}`;
            })
            .filter((x): x is string => !!x)
            .join('\n');

        const prompt = `你是「${input.charName}」的生活助理。下面是「${input.charName}」和「${input.userName}」最近的一段对话节选。

请从中提炼两类信息：

1. lifeThreads（他最近在忙的事）：「${input.charName}」自己正在忙/打算忙的具体事情（如装修、赶稿、练琴、处理家里的事）。只收「角色自己生活里的事」，不含「和${input.userName}一起做的事」（那是关系不是支线）。每条给：
   - title：5-15 字，如「在装修新家」
   - impact：这件事此刻对他的影响，一句话
   - resolution：打算怎么收尾（可选）
   - attitude：他对这件事的态度，如「有点累但期待」（可选）
   - mentionProb：0-1，值得主动跟${input.userName}提起的概率（默认 0.4）
   - done：如果对话里明确说这件事已经办完/黄了/翻篇了，填 true（可选）

2. promises（他认真答应/打算的事）：「${input.charName}」在对话里【明确答应】${input.userName}的事，或【自己明确打算做】的事（如「明天陪你去医院」「周末想去爬山」）。泛泛的客套不算。每条给：
   - title：一句话
   - raisedBy：固定填 "char"

3. friendEvents（他和关系网里的人之间发生的事）：对话里「${input.charName}」提到他和下面名单里的人之间的事（吵架、和好、帮忙、一起吃饭、某人出了什么事…）。人物只从名单里挑，名单外的不要编。每条给：
   - name：人名（名单里的）
   - state：一句话说清这件事的最新发展（他做了什么/现在怎样），替代旧近况
   - resolved：如果名单里这人「悬着的事」在对话里已经了结（骂完了/和好了/说开了/办妥了），填 true

4. relation（他对这段关系的心事）：以「${input.charName}」的视角，从对话里读出他对和「${input.userName}」这段关系的判断与打算。每项都从对话里有依据的地方来，没有依据就不要编：
   - currentReading：他此刻对这段关系的主观理解，一两句（如「最近聊得多了一些，但感觉${input.userName}有点忙」）
   - intent.direction：maintain（维持）/ closer（想靠近）/ repair（想修复）/ step_back（想退一步）/ hold（观望）之一
   - intent.pace：1=暂停 2=保持陪伴 3=轻微试探 4=明确表达 5=推动阶段变化。⚠️ 对话里只有情绪、态度这类信号，没有明确的行为信号（表白、约定、冷淡回避等实际举动）时，pace 不得超过 3
   - intent.nextAction：他下一步想做的具体小事（如「找个周末约${input.userName}出来走走」），没有就空字符串
   - intent.requiredSignal：他在等${input.userName}给出什么信号才敢往下走（如「${input.userName}主动找他一次」），没有就空字符串
   - intent.avoid：他最近想避免的事（如「不要在${input.userName}忙的时候频繁打扰」），没有就空字符串

硬性要求：
- 只从对话原文提炼，角色没说过的事绝不编造
- 不要重复已存在的条目（见下面已有清单）
- 没有就留空数组，宁缺毋滥，不要硬凑
- 【promises 的严格边界 · 借鉴 LiToT threads】只写真正尚未完成的一次性承诺 / 已提出的具体计划 / 未回应的问题 / 修复中的事。随口聊过的想法、故事设想、假设、愿望、性幻想、举例，且没人明确说要执行 → 一律不得写进 promises。角色单方面提的、对方没答应的，写成「他想要的事」，不写成双方约定。稳定模式（每周都这样）不是承诺，不写这里。
- 【日程证据判断】只有原话明确说了未来日期（含"明天/下周四"这类可换算的相对日期）才算约好了时间；只说"想做/以后可以做/讨论过"没有未来日期的，不要自行补日期。没说几点就不要编造时间。
- 【一时的感受不是状态】冷、热、累、困、饿、吵、闷、哪里疼这类当下身体/环境感受是一瞬的，不写进 lifeThreads 当成长期状态；真成了要一直照顾的事实（长期失眠、确诊的病）才算。
- 【≥2 次是事情，不是嘴】同一个人把同一件事说了好几遍，是说了几遍，不是发生了几遍；不因此建条目。
- 只输出纯 JSON，不要 markdown 代码块：
{"lifeThreads":[{"title":"...","impact":"...","resolution":"...","attitude":"...","mentionProb":0.4,"done":false}],"promises":[{"title":"...","raisedBy":"char"}],"friendEvents":[{"name":"...","state":"...","resolved":false}],"relation":{"currentReading":"...","intent":{"direction":"closer","pace":3,"nextAction":"...","requiredSignal":"...","avoid":"...","validUntil":""}}}

已有生活支线：${threadTitles.length ? threadTitles.join('、') : '（无）'}
已有承诺：${promiseTitles.length ? promiseTitles.join('、') : '（无）'}
关系网名单：
${accountRoster || '（空——此时 friendEvents 一律留空数组）'}

对话节选：
${transcript}`;

        const data = await safeFetchJson(`${input.api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${input.api.apiKey}` },
            body: JSON.stringify({
                model: input.api.model,
                messages: [{ role: 'user', content: prompt }],
                max_tokens: 1200,
                temperature: 0.7,
            }),
        }, 0);
        const content = extractContent(data).replace(/```json/gi, '').replace(/```/gi, '').trim();
        const parsed = JSON.parse(content) as {
            lifeThreads?: { title?: string; impact?: string; resolution?: string; attitude?: string; mentionProb?: number; done?: boolean }[];
            promises?: { title?: string; raisedBy?: string }[];
            friendEvents?: FriendEvent[];
            relation?: {
                currentReading?: string;
                intent?: {
                    direction?: string; pace?: unknown; nextAction?: string;
                    requiredSignal?: string; avoid?: string; validUntil?: string;
                };
            };
        };
        if (!parsed || typeof parsed !== 'object') return;

        // relation.intent：整块替换（sleepy 同款：本次没产出不覆盖旧状态）
        const rel = parsed.relation;
        const it0 = rel?.intent;
        const relHasContent = !!(rel?.currentReading?.trim() ||
            (it0 && (it0.direction || it0.nextAction || it0.requiredSignal || it0.avoid || it0.validUntil || paceOf(it0.pace) !== null)));
        if (rel && relHasContent) {
            const pace = it0 ? paceOf(it0.pace) : null;
            saveRelationIntent(input.charId, {
                currentReading: String(rel.currentReading || '').trim(),
                intent: {
                    direction: (['maintain', 'closer', 'repair', 'step_back', 'hold'].includes(String(it0?.direction))
                        ? it0!.direction : '') as RelationDirection | '',
                    pace,
                    nextAction: String(it0?.nextAction || '').trim(),
                    requiredSignal: String(it0?.requiredSignal || '').trim(),
                    avoid: String(it0?.avoid || '').trim(),
                    validUntil: String(it0?.validUntil || '').trim(),
                },
                updatedAt: now,
            });
        }

        // 落库：add 接口自带 title 去重 + 活跃支线并发上限(3)，超出静默失败即可
        for (const t of parsed.lifeThreads ?? []) {
            const title = String(t?.title || '').trim();
            if (!title) continue;
            try {
                // 对话里明说办完/黄了的：直接落阶段（聊天回写推进，别等惰性推进）
                if (t.done) {
                    await setLifeThreadStage(input.charId, title, '结束');
                    continue;
                }
                await addLifeThread(input.charId, {
                    title,
                    impact: String(t.impact || '').trim() || undefined,
                    resolution: String(t.resolution || '').trim() || undefined,
                    attitude: String(t.attitude || '').trim() || undefined,
                    mentionProb: Number.isFinite(Number(t.mentionProb)) ? Number(t.mentionProb) : 0.4,
                });
            } catch { /* 单条失败不影响其余 */ }
        }
        for (const p of parsed.promises ?? []) {
            const title = String(p?.title || '').trim();
            if (!title) continue;
            try {
                await addPromise(input.charId, { title, raisedBy: 'char', weight: 0.6 }, 'reply');
            } catch { /* 单条失败不影响其余 */ }
        }
        // C 方案：朋友事件回写关系网（推进近况 + 关闭已了结的悬置线程）
        if (Array.isArray(parsed.friendEvents) && parsed.friendEvents.length) {
            await recordFriendEvents(input.charId, parsed.friendEvents, accounts);
        }

        setLastExtractAt(input.charId, now);
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('sully_life_threads_updated', { detail: { charId: input.charId } }));
            window.dispatchEvent(new CustomEvent('sully_promise_updated', { detail: { charId: input.charId } }));
        }
    } catch {
        // 静默降级：提炼失败不阻塞主链路，下轮节流到了再试
    }
}
