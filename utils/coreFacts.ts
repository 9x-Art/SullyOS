import type { CharacterProfile } from '../types';

/**
 * 角色常识（coreFacts）装配纯函数。
 *
 * 设计要点：
 * - 常驻卡（buildCoreFactsCard）进 volatileTail 强注意力区，短小、每轮必到。
 *   专治「角色不知道自己几点上下班」这类固定事实——世界书靠关键词触发、
 *   埋在 stable 远端，问答时问句不含触发词就整条不注入。
 * - 详单（buildCoreFactsDetail）留待 P2 按需展开，本阶段先提供纯函数与测试。
 * - 「今天加班到 9 点」这类临时状态不属常识，留给日程表每日现算。
 */

const CARD_MAX_PER_FIELD = 48;

/** 取一段文本的首句：按中文句读 / 换行 / 分号切，空串跳过；无句读则按长度截断。 */
export const firstSentence = (text: string | undefined, max = CARD_MAX_PER_FIELD): string => {
    const raw = (text || '').trim();
    if (!raw) return '';
    const head = raw.split(/[。！？!?\n；;]/).map(s => s.trim()).find(Boolean);
    if (!head) return '';
    return head.length > max ? `${head.slice(0, max).trimEnd()}…` : head;
};

/** 角色是否配置了任何常识字段。 */
export const hasCoreFacts = (char: CharacterProfile | null | undefined): boolean => {
    const f = char?.coreFacts;
    if (!f) return false;
    return [f.schedule, f.identity, f.appearance, f.preferences, f.taboos]
        .some(v => !!(v && v.trim()));
};

/**
 * 常驻身份卡：每栏取首句拼成一句短卡，注入 volatileTail。
 * 禁区不做成「事实罗列」，而是单独一句行为约束——它的性质是「别提」而非「是」。
 */
export const buildCoreFactsCard = (char: CharacterProfile | null | undefined): string => {
    if (!hasCoreFacts(char)) return '';
    const f = char!.coreFacts!;
    const name = char!.name || 'TA';
    const parts: string[] = [];
    const schedule = firstSentence(f.schedule);
    const identity = firstSentence(f.identity);
    const appearance = firstSentence(f.appearance);
    const preferences = firstSentence(f.preferences);
    if (schedule) parts.push(`作息：${schedule}`);
    if (identity) parts.push(`身份：${identity}`);
    if (appearance) parts.push(`外貌：${appearance}`);
    if (preferences) parts.push(`喜好：${preferences}`);

    const lines: string[] = [];
    if (parts.length > 0) {
        lines.push(`### 关于 ${name} 自己的固定事实`);
        lines.push(parts.join('；') + '。');
        lines.push('这些是 TA 稳定不变的自我认知，被问到自己的作息、身份、外貌、喜好时据此回答，像想起自己的事一样自然说，不用报清单、也不用刻意强调。');
    }
    const taboos = firstSentence(f.taboos);
    if (taboos) {
        lines.push(`TA 不爱被问的话题：${taboos}。被问到时自然岔开或轻描淡写带过，不要追着展开。`);
    }
    return lines.join('\n');
};

/**
 * 是否需要展开常识详单：扫最近历史，问到具体自我事实时为真。
 * 只决定「要不要加详单」，常驻身份卡（buildCoreFactsCard）始终注入，不依赖这个判定——
 * 这正是避开世界书「问句没关键词就整条不注入」的坑。
 */
const EXPAND_PATTERNS: RegExp[] = [
    /几点|什么时候|时间|作息|上班|下班|几点睡|几点起|起床|通勤|周末|下班后/,
    /生日|多大|几岁|年龄|属什么|星座|哪里人|住哪|哪个城市|职业|做什么工作|干什么的|公司|学校/,
    /长什么样|身高|多高|头发|眼睛|穿什么|长得|好看吗|帅吗/,
    /喜欢|爱吃什么|讨厌|不喜欢|口味|口头禅|习惯|平时爱/,
    /忌讳|雷区|不爱听|别问|不能提|介意/,
];

export const shouldExpandCoreFacts = (recentText: string | undefined): boolean => {
    const t = (recentText || '').trim();
    if (!t) return false;
    return EXPAND_PATTERNS.some(re => re.test(t));
};

/**
 * 常识详单（P2 按需展开用）：五栏全文，保留换行结构。
 */
export const buildCoreFactsDetail = (char: CharacterProfile | null | undefined): string => {
    if (!hasCoreFacts(char)) return '';
    const f = char!.coreFacts!;
    const labels: Array<[keyof typeof f, string]> = [
        ['schedule', '作息'],
        ['identity', '身份'],
        ['appearance', '外貌'],
        ['preferences', '喜好'],
        ['taboos', '不爱被问的话题'],
    ];
    return labels
        .map(([key, label]) => {
            const v = f[key];
            return typeof v === 'string' && v.trim() ? `${label}：${v.trim()}` : '';
        })
        .filter(Boolean)
        .join('\n');
};
