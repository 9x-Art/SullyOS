/**
 * 酒馆正则标记渲染引擎（2026-12-20, P1）
 *
 * 借鉴 SillyTavern「正则捕获 → 前端渲染」：模型在小说体楼层末尾输出标记块，
 * 这里解析成结构化数据段，由 React 组件渲染成状态栏 / 角色属性面板。
 *
 * 安全：不渲染 AI 吐出的 HTML，只解析「键: 值」纯文本 → React 组件，天然无 XSS。
 * P2 接入 ST regex scripts 时，外部脚本映射到同一份 TavernRule 结构。
 */

export type TavernCardType = 'status' | 'profile';

export interface TavernRuleField {
    key: string;
    label: string;
    /** bar = 「当前/上限」渲染进度条；text = 普通文本 */
    format: 'bar' | 'text';
}

export interface TavernRule {
    type: TavernCardType;
    label: string;
    fields: TavernRuleField[];
}

export interface TavernCardData {
    type: TavernCardType;
    label: string;
    fields: TavernRuleField[];
    /** 解析出的键值（键已 trim） */
    values: Record<string, string>;
}

export type TavernSegment =
    | { kind: 'text'; text: string }
    | { kind: 'card'; card: TavernCardData };

/** 内置规则表（P1 起步，用户 2026-12-20 拍板） */
export const TAVERN_RULES: TavernRule[] = [
    {
        type: 'status',
        label: '状态栏',
        fields: [
            { key: '好感度', label: '好感度', format: 'bar' },
            { key: '信任', label: '信任', format: 'bar' },
            { key: '体力', label: '体力', format: 'bar' },
            { key: '金钱', label: '金钱', format: 'text' },
        ],
    },
    {
        type: 'profile',
        label: '角色属性',
        fields: [
            { key: '心情', label: '心情', format: 'text' },
            { key: '位置', label: '位置', format: 'text' },
            { key: '穿着', label: '穿着', format: 'text' },
            { key: '状态', label: '状态', format: 'text' },
        ],
    },
];

const BLOCK_RE = /\[\[TAVERN:([A-Z_]+)\]\]([\s\S]*?)\[\[\/TAVERN\]\]/g;

/** 生成模型提示词里的标记约定（追加到小说体 system prompt 末尾）。 */
export function buildTavernMarkerInstructions(rules: TavernRule[] = TAVERN_RULES): string {
    const examples = rules.map(rule => {
        const lines = rule.fields.slice(0, 3).map(f =>
            `${f.key}: ${f.format === 'bar' ? '72/100' : '内容'}`);
        return `[[TAVERN:${rule.type.toUpperCase()}]]\n${lines.join('\n')}\n[[/TAVERN]]`;
    });
    return [
        `### 状态标记（可选）`,
        `若本楼涉及角色状态变化，可在小说正文写完后**另起一段**附上标记块；没有变化就不写。`,
        `标记块不会显示给读者，只用于渲染成卡片，不要在正文里解释它。`,
        ...examples,
    ].join('\n');
}

function parseCard(typeToken: string, body: string, rules: TavernRule[]): TavernCardData | null {
    const type = typeToken.toLowerCase() as TavernCardType;
    const rule = rules.find(r => r.type === type);
    if (!rule) return null;
    const values: Record<string, string> = {};
    for (const line of body.split(/\r?\n/)) {
        const idx = line.indexOf(':');
        if (idx <= 0) continue;
        const key = line.slice(0, idx).trim();
        const value = line.slice(idx + 1).trim();
        if (key && value) values[key] = value.replace(/^["'「]|["'」]$/g, '');
    }
    if (Object.keys(values).length === 0) return null;
    return { type: rule.type, label: rule.label, fields: rule.fields, values };
}

/** 把一段楼层正文拆成「文本段 / 卡片段」；未闭合或未知类型的块原样留给文本。 */
export function parseTavernMarkup(text: string, rules: TavernRule[] = TAVERN_RULES): TavernSegment[] {
    const source = text || '';
    const segments: TavernSegment[] = [];
    let cursor = 0;
    BLOCK_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = BLOCK_RE.exec(source))) {
        const plain = source.slice(cursor, match.index);
        if (plain.trim()) segments.push({ kind: 'text', text: plain });
        const card = parseCard(match[1], match[2], rules);
        if (card) segments.push({ kind: 'card', card });
        else segments.push({ kind: 'text', text: match[0] });
        cursor = match.index + match[0].length;
    }
    const tail = source.slice(cursor);
    if (tail.trim()) segments.push({ kind: 'text', text: tail });
    if (segments.length === 0 && source) segments.push({ kind: 'text', text: source });
    return segments;
}

/** 标题/纯文本是否含标记（列表页等地方判断用）。 */
export const hasTavernMarkup = (text: string): boolean => /\[\[TAVERN:/i.test(text || '');
