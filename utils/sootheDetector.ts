/**
 * 活人系统 · B 接口 · 「哄/吵识别」（方案 A：规则启发式）
 *
 * 目的：让角色的「今日基调」是活的——被哄会缓过来（score↑），被吵/踩雷会叠加变差（score↓）。
 * 这是 `tuneTodayState` 的自动识别端。不额外调 LLM，用关键词/情感倾向启发式扫用户最近一条消息。
 *
 * 谨慎设计，避免变成新的八股：
 * - 只在有明显「哄」或「吵」信号时返回非零 delta，多数日常消息返回 0（不扰动今日基调）。
 * - delta 有界（±30），一次最多拉动一格，配合惰性：同样强度的刺激不会无限累积。
 * - 判断对象是「用户这轮对角色说的话」，不是用户自己的情绪（那属于 conversationEngagement）。
 *
 * 纯 TS 纯函数，无 React 依赖，失败静默，永不阻塞主链路。
 */

/** 哄/安抚信号：用户对角色表达安慰、道歉、亲昵、示好。 */
const SOOTHE_RE = /(抱抱|别难过|别伤心|别生气|哄哄|陪陪你|想你了|想你的|我错了|对不起|抱歉|原谅我|消消气|乖|摸摸头|么么|爱你|喜欢你|还好吗|没关系|不怪你|心疼你|是我不好|别多想|我一直在|在乎你|想你)/u;

/** 吵/踩雷信号：用户对角色表达指责、冷落、否认、贬低。 */
const CONFLICT_RE = /(烦死|真烦|别烦我|不想理你|讨厌你|失望|太差|不行就|分了吧|再见|绝交|拉黑|随便你|懒得跟你|你变了|不相信你|敷衍|呵呵|无语|算了吧.{0,6}你|真没用|别这样缠着|谁要你|不需要你|离我远点)/u;

/** 回弹上限：一次最多拉动多少分（惰性，防止单条消息把基调拉爆）。 */
export const MAX_TUNE_DELTA = 30;
/** 哄的分档；吵的负向更强一点（被人伤更重）。 */
const SOOTHE_DELTA = 20;
const CONFLICT_DELTA = -25;

/**
 * 扫用户最近一条消息，识别「哄 / 吵 / 无」。
 * @param userText 用户最近一条消息文本
 * @returns 需要写入的 delta（0 = 不扰动今日基调）
 */
export function detectSoothOrConflict(userText: string | null | undefined): number {
    return detectSoothOrConflictInTexts([userText]);
}

/**
 * 扫最近一批用户消息（多气泡形式下，哄/吵信号可能在倒数第几条而非最后一条），
 * 找到「最近一条带哄/吵信号的」返回其 delta。
 * 没找到返回 0。吵优先（被伤更重）。
 */
export function detectSoothOrConflictInTexts(userTexts: Array<string | null | undefined>): number {
    if (!Array.isArray(userTexts)) return 0;
    // 从最新往最旧扫，扫到第一条命中即返回
    let sootheHit: string | null = null;
    for (const t of userTexts) {
        if (!t || typeof t !== 'string') continue;
        const text = t.trim();
        if (!text) continue;
        if (CONFLICT_RE.test(text)) return CONFLICT_DELTA; // 吵优先，找到立刻返回
        if (!sootheHit && SOOTHE_RE.test(text)) sootheHit = text;
    }
    return sootheHit ? SOOTHE_DELTA : 0;
}

/**
 * 主链路入口：在用户发消息后调用。
 * 检测到明显哄/吵时，异步微调今日基调（fire-and-forget，不阻塞主回复）。
 * @returns 本次是否发生了微调（供日志/调试）
 */
export async function applySoothOrConflict(
    charId: string,
    userText: string | null | undefined,
    tuneTodayState: (charId: string, delta: number) => Promise<boolean>,
): Promise<boolean> {
    return applySoothOrConflictToTexts(charId, [userText], tuneTodayState);
}

/**
 * 多气泡形式入口：传最近 N 条用户消息，自动挑最近一条带信号的触发微调。
 */
export async function applySoothOrConflictToTexts(
    charId: string,
    userTexts: Array<string | null | undefined>,
    tuneTodayState: (charId: string, delta: number) => Promise<boolean>,
): Promise<boolean> {
    const delta = detectSoothOrConflictInTexts(userTexts);
    if (delta === 0) return false;
    try {
        return await tuneTodayState(charId, delta);
    } catch {
        return false;
    }
}
