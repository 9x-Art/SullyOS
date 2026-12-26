/**
 * 互动番外内核（2026-11-17）——把一次性番外变成「轨道式文游」。
 *
 * 设计：
 *  - 模型每段输出「三件套」：正文 <<BODY>> / 决策选项 <<CHOICES>> / 状态变化 <<STATE>>，
 *    用特殊标记分段（兼容所有模型/中转，失败可降级为纯正文）。
 *  - 铁轨约束：用户最初创作要求（worldSetting）是大方向/铁轨，锁死起点、关键事件、结尾；
 *    用户的每次选择只在轨道内微调细节，不改主线、不提前改结局。
 *  - 状态：字段:值 + 用户锁定标记；用户改过的字段模型下轮只读不可覆盖（自定义权限高）。
 *  - 每段字数范围：全局默认 + 每段覆盖；soft（写进 prompt）+ hard（算 max_tokens）。
 */

/** 三件套标记。成对出现，正文标记在最前。 */
export const MARK_BODY = '<<BODY>>';
export const MARK_CHOICES = '<<CHOICES>>';
export const MARK_STATE = '<<STATE>>';

export interface InteractiveChoice {
    label: string;   // 选项文字，如「追出去问清楚」
}

export interface StateField {
    key: string;
    value: string;
    /** 用户锁定：用户手动编辑过 → 模型只读、不得覆盖（自定义权限高）。 */
    locked?: boolean;
}

export interface ParsedInteractiveSegment {
    body: string;
    choices: InteractiveChoice[];
    /** 模型 propose 的状态变化（键:值），调用方与现有状态合并（locked 字段保留用户值）。 */
    stateChanges: Record<string, string>;
    /** BODY 标记前的文字（开场生成时的书名），没有则空串。 */
    title?: string;
    /** 是否成功解析出标记（false = 模型没按格式输出，降级为纯正文）。 */
    structured: boolean;
}

/** 一段选择记录（供回溯/展示）。 */
export interface InteractiveHistoryEntry {
    segmentIndex: number;
    /** 用户选了哪个（选项下标）；自由输入时为 -1。 */
    choiceIndex: number;
    /** 用户自由输入内容（choiceIndex=-1 时有效）。 */
    freeText?: string;
    /** 该段用户指定的字数范围（覆盖全局默认）。 */
    wordRange?: { min: number; max: number };
    at: number;
}

/**
 * 解析模型输出的三件套。
 * 容错：
 *  - 标记可能带空格/大小写差异 → 统一按出现的标记切；
 *  - 缺某个标记 → 对应字段留空；
 *  - 一个标记都没有 → structured=false，整段当 body（降级，绝不丢正文）。
 *  - 选项支持每行一条（A. / 1. / - 开头）或纯行。
 */
export function parseInteractiveSegment(raw: string): ParsedInteractiveSegment {
    const text = (raw || '').trim();
    const bodyIdx = text.indexOf(MARK_BODY);
    const choicesIdx = text.indexOf(MARK_CHOICES);
    const stateIdx = text.indexOf(MARK_STATE);

    if (bodyIdx < 0 && choicesIdx < 0 && stateIdx < 0) {
        return { body: text, choices: [], stateChanges: {}, structured: false };
    }

    // BODY 之前的文字 = 开场书名（只在 withTitle 的开场生成里有）。
    const firstMark = Math.min(...[bodyIdx, choicesIdx, stateIdx].filter(i => i >= 0));
    const title = firstMark > 0
        ? text.slice(0, firstMark).split('\n').map(l => l.trim()).find(l => !!l) || ''
        : '';

    const sliceBetween = (startMark: string, endMark?: string): string => {
        const s = text.indexOf(startMark);
        if (s < 0) return '';
        const from = s + startMark.length;
        let to = text.length;
        if (endMark) {
            const e = text.indexOf(endMark, from);
            if (e >= 0) to = e;
        }
        return text.slice(from, to).trim();
    };

    // 正文：BODY 到下一个标记（CHOICES/STATE，取更早者）之间。
    let body = '';
    if (bodyIdx >= 0) {
        const nexts = [choicesIdx, stateIdx].filter(i => i > bodyIdx);
        const to = nexts.length ? Math.min(...nexts) : text.length;
        body = text.slice(bodyIdx + MARK_BODY.length, to).trim();
    } else if (choicesIdx >= 0 && stateIdx < 0) {
        // 没 BODY 但整体是结构化 → 第一个标记前的文字当正文
        body = text.slice(0, choicesIdx).trim();
    }

    // 选项：CHOICES 到 STATE 之间，逐行解析。
    const choicesRaw = sliceBetween(MARK_CHOICES, MARK_STATE);
    const choices: InteractiveChoice[] = choicesRaw
        .split('\n')
        .map(l => l.trim().replace(/^(?:[A-Za-z][.、)]|[0-9]+[.、)]|[-•])\s*/, '').trim())
        .filter(l => l.length > 0 && l.length < 120)
        .slice(0, 6)
        .map(label => ({ label }));

    // 状态：STATE 到末尾，每行 key: value（兼容全角冒号/等号）。
    const stateRaw = sliceBetween(MARK_STATE);
    const stateChanges: Record<string, string> = {};
    for (const line of stateRaw.split('\n')) {
        const m = line.trim().match(/^(.+?)\s*[:：=＝]\s*(.+)$/);
        if (m) stateChanges[m[1].trim().slice(0, 24)] = m[2].trim().slice(0, 120);
    }

    return { body, choices, stateChanges, ...(title ? { title } : {}), structured: true };
}

/** 把三件套重新拼成一段可存档的正文（只有 body 进 content，标记/选项/状态不进正文）。 */
export function interactiveBodyOnly(parsed: ParsedInteractiveSegment): string {
    return parsed.body || '';
}

/** 展示用：把当前状态字段拼成 prompt 块。locked 字段明确标注「用户设定，不可更改」。 */
export function buildStateBlock(fields: StateField[]): string {
    if (!fields || fields.length === 0) return '';
    const lines = fields.map(f =>
        f.locked
            ? `- ${f.key}：${f.value}【用户亲自设定，绝对不可更改】`
            : `- ${f.key}：${f.value}`,
    ).join('\n');
    return `\n### 当前故事状态（你的世界现状，写续写时保持一致）\n${lines}\n`;
}

/**
 * 铁轨约束 prompt 块。把用户最初要求升级为「主线大纲（强约束）」，
 * 并明确选择只影响细节。
 */
export function buildRailBlock(worldSetting: string): string {
    if (!worldSetting || !worldSetting.trim()) return '';
    return `\n### 主线大纲（强约束，不可偏离）
下面是这篇故事最初确定的主线。它是铁轨：起点、关键事件、以及你要到达的结局，都已锁定。
- **你写的每一段都必须在这条铁轨上推进**：可以决定角色此刻用什么语气、做什么小动作、怎么回应对方——这些是「小走向」，由读者选择决定。
- **绝不允许**：改变既定关键事件、跳过或改写主线步骤、提前抵达或更改结局、另起一条完全不同的故事线。读者的选择再特别，也只能用细节去丰富铁轨，不能把火车开到别的轨道上。
- 若读者的选择看起来会冲撞主线，就把它消化成「在铁轨内的一种表现方式」，继续朝既定结局推进。

主线原文：
${worldSetting.trim()}
`;
}

/** 互动模式的输出格式契约块（追加到续写 prompt 末尾）。 */
export function buildInteractiveOutputBlock(
    wordRange?: { min: number; max: number },
    opts?: { withTitle?: boolean },
): string {
    const lenLine = wordRange
        ? `本段正文控制在 ${wordRange.min}~${wordRange.max} 字之间。`
        : '';
    const titleLine = opts?.withTitle
        ? `第一行写一个简短书名（纯标题文字，不加书名号），空一行后再开始下面的三件套。\n`
        : '';
    return `\n${titleLine}${lenLine}
依次输出三段，每段用独占一行的标记开头：
${MARK_BODY}
（这里只写这一段的正文，具体、有画面，结尾落在一个动作或画面上就停笔，不写感想/总结/展望）
${MARK_CHOICES}
（给出 2~4 个下一步的选项，每行一个，只写选项文字；这些选项必须都在主线铁轨内，只是细节走向不同）
${MARK_STATE}
（给出本段后故事状态的变化，每行「字段: 值」，如「好感: 升温」「地点: 天台」；只写有变化的字段；不要输出用户已锁定字段的新值）
只输出这三段，不要任何前言或解释。`;
}

/**
 * 合并模型 propose 的状态变化到现有字段：locked 字段保持用户值，不被覆盖。
 */
export function mergeStateChanges(fields: StateField[], changes: Record<string, string>): StateField[] {
    const next = fields.map(f => ({ ...f }));
    for (const [key, value] of Object.entries(changes || {})) {
        const found = next.find(f => f.key === key);
        if (found) {
            if (!found.locked) found.value = value;
        } else {
            next.push({ key, value });
        }
    }
    return next;
}
