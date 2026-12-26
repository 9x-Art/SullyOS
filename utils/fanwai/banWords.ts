/**
 * 番外「语言红线」共用真源（2026-11-13；2026-11-15 调整口径）。
 *
 * - 禁词表（FANWAI_BAN_BLOCK）原是 utils/fanwaiEngine.ts（旧番外引擎）的私有块，
 *   抽到这里做唯一真源，新旧引擎共用，避免两份清单漂移。**禁词表保持硬性要求。**
 * - 「比起这样说」（UserProfile.stylePreferences 启用条目 + char 级已记住的
 *   styleObserved）：2026-11-15 起在番外里**降级为建议**——以「char 知道的喜好」
 *   姿态注入（生成 + 续写两条链路），不再是硬性要求；聊天侧 promptAssembler
 *   不受影响，依旧是硬规则。
 *
 * 注入点：buildFanwaiPrompt（生成，含随机模式 / HTML 模式）与 buildContinueFanwaiPrompt（续写）。
 */

import type { CharacterProfile, CharStyleObservation, StylePreference, UserProfile } from '../../types';

/** 严禁出现的陈词滥调（按类归组）。顺序与旧引擎保持一致，方便对照。 */
export const FANWAI_BAN_WORDS = [
    // 眼神与表情
    '闪过一丝', '眼底闪过', '眼神复杂', '深邃的眼眸', '不易察觉', '意味不明',
    '嘴角勾起', '嘴角微扬', '相视一笑',
    // 内心活动
    '心中一暖', '心头一颤', '五味杂陈', '若有所思', '不由自主', '鬼使神差',
    // 空气与时间
    '空气仿佛凝固', '空气中弥漫着', '仿佛过了一个世纪', '沉默了片刻', '定格成永恒',
    // 叙述惯性
    '缓缓开口', '深吸一口气', '话锋一转',
    // 音效化的痛苦描写
    '惨叫', '凄厉', '撕心裂肺', '哀嚎', '声嘶力竭',
    // 升华式结尾
    '也许这就是', '时间会给出答案', '仿佛在诉说着',
    '命中注定', '未完待续', '命运的齿轮', '从那以后',
] as const;

/** 旧引擎原文的禁词块，逐字保留（生成/续写直接复用）。 */
export const FANWAI_BAN_BLOCK = `
【严禁使用的陈词滥调】以下词一个字都不许出现：
${FANWAI_BAN_WORDS.join('、')}
【另外严禁两种写法】
1. 痛苦不许音效化。人再难受也是闷哼、抽气、把脸埋进枕头，不是拍恐怖片。
2. 不许事后清算式反诘——把对方刚做完的事翻出来质问或嘲弄（例如「现在知道躲了？刚才不是挺能耐的吗」）。角色要调侃，就给当下的新动作或新信息，不要把已经发生的事再嘲一遍。
宁可写得朴素直白，也不要用这些套话。写具体的动作、具体的物、具体的话。
`;

const STYLE_PREF_INJECT_MAX = 10;

/** 启用中的全局表达偏好（与聊天侧同口径：enabled + 非空 + 新的在前 + ≤10 条）。 */
export function collectEnabledStylePrefs(
    user?: UserProfile | null,
    override?: StylePreference[] | null,
): StylePreference[] {
    const list = override ?? user?.stylePreferences;
    if (!Array.isArray(list)) return [];
    return list
        .filter(p => p && p.enabled && p.avoid?.trim() && p.prefer?.trim())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, STYLE_PREF_INJECT_MAX);
}

/** 该角色已被用户「记住」的观察偏好（char 级，只影响写这个角色的番外）。 */
export function collectAcceptedCharObs(char?: CharacterProfile | null): CharStyleObservation[] {
    const list = char?.styleObserved;
    if (!Array.isArray(list)) return [];
    return list
        .filter(o => o && o.status === 'accepted' && o.avoid?.trim() && o.prefer?.trim())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, STYLE_PREF_INJECT_MAX);
}

export interface FanwaiLanguageRulesInput {
    /** 直接给偏好清单（异步从 DB 读到的最新清单）；不给则从 user.stylePreferences 取 */
    prefs?: StylePreference[] | null;
    user?: UserProfile | null;
    /** 番外主角，用来带出角色级观察偏好 */
    char?: CharacterProfile | null;
    /** 用户名字，写进规则块让模型知道是谁的偏好；续写链路拿不到时留空 */
    userName?: string;
}

/**
 * 拼出注入番外 prompt 的语言规则块。
 *
 * 2026-11-15 调整（用户要求）：「比起这样说」在**番外**里从硬性要求降级为
 * 「char 知道的喜好」——以建议的姿态注入，让模型像"懂得对方的人"那样自然贴近，
 * 不再强制；与剧情/指令/表达自然度冲突时可以不采用。**禁词表保持硬性**不变。
 * 聊天侧（promptAssembler）不受影响，依旧是硬规则。
 *
 * 禁词表永远注入；表达偏好 / 角色观察两条都没内容时，只返回禁词表（不产生空块）。
 */
export function buildFanwaiLanguageRulesBlock(input: FanwaiLanguageRulesInput = {}): string {
    const { prefs, user, char } = input;
    const who = (input.userName || user?.name || '用户').trim() || '用户';
    const charName = (char?.name || '角色').trim() || '角色';
    // 硬性部分只剩禁词表；「比起这样说」独立成建议块（见下）。
    const blocks: string[] = [
        '### 语言红线（硬性要求，全篇每一句都适用）',
        FANWAI_BAN_BLOCK.trim(),
    ];

    const prefLines = collectEnabledStylePrefs(user, prefs).map(p =>
        `- 比起「${p.avoid.trim()}」，${who}更喜欢${p.prefer.trim()}这样的做法/表达`,
    );
    const obsLines = collectAcceptedCharObs(char).map(o =>
        `- 比起「${o.avoid.trim()}」，${who}更喜欢${o.prefer.trim()}这样的做法/表达`,
    );

    if (prefLines.length > 0 || obsLines.length > 0) {
        const sources: string[] = [];
        if (prefLines.length > 0) {
            sources.push(`【${who} 亲口说过的喜好】${charName} 记得 ${who} 在意这些：`);
        }
        if (obsLines.length > 0) {
            sources.push(`【${charName} 相处中观察到的喜好】${charName} 亲眼见过、也记在了心里：`);
        }
        blocks.push(
            `### ${charName} 知道的喜好（建议参考，不是硬性要求）\n`
            + sources.join('\n')
            + '\n'
            + prefLines.concat(obsLines).join('\n')
            + `\n\n写作时把这份「了解」当参考素材：让 ${charName} 像一个真正懂得 ${who} 的人，`
            + `在合适的地方自然贴近这些喜好；**这是建议，不是必须执行的硬性要求**——`
            + `若与剧情、指令或当下表达的自然度冲突，可以不采用，也不要为凑喜好而生硬插入。`,
        );
    }

    return blocks.join('\n\n');
}
