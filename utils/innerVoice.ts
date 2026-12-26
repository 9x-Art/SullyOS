// ── 心声（innerVoice）模块 ────────────────────────────────────────
// 点角色消息的头像 → 浮出这条消息背后「没说出口的心声」。
// 链路：模型在回复末尾输出 <inner>心声</inner> → applyAssistantPostProcessing
// 双写拆分（正文照常渲染，心声存进消息 metadata.innerVoice，**不进上下文**）
// → MessageItem 点头像时按用户自定义模版渲染浮层。
//
// 纪律：
// - 心声**永远不注入 prompt / 不进记忆提炼**——他知道你看不到，纯偷看零副作用
// - 只许中文；禁八股词（网文腔/模型口癖），写人话
// - 模型没写标签 → 当轮无声声，UI 静默降级（不角标、不可点）

/** 模型口癖 / 网文八股词黑名单：注入给模型 + 解析端二次过滤提示用。 */
export const CLICHE_BAN_LIST = [
    '眼底闪过', '眸中闪过', '眸光闪烁', '眼神闪烁', '眸色深沉',
    '嘴角勾起', '嘴角噙着', '嘴角微微上扬', '勾起一抹',
    '心头一紧', '心头一颤', '心脏漏跳', '心头涌起',
    '空气仿佛凝固', '气氛瞬间凝固', '时间仿佛静止',
    '喉头滚动', '喉结滚动', '指节泛白', '攥紧了拳',
    '小鹿乱撞', '一丝不易察觉', '不易察觉地', '似有似无',
    '泛起一丝涟漪', '心中五味杂陈', '深吸一口气', '缓缓开口',
    '如释重负', '百感交集', '五味杂陈', '思绪万千',
];

/** 反差转折句式的标记词：模型爱用「刚刚不是还……现在怎么又……」这类假戏剧对比，
 *  甚至自己脑补时间线矛盾。命中标记词的句子整句截掉（用户实测忍无可忍的 top 1）。
 *  标记词选得偏保守（要求组合出现），避免误伤"你不是还要上班吗"这类正常反问。 */
export const CONTRADICTION_BAN_MARKERS = [
    '刚刚不是还', '刚才不是还', '刚刚不还', '刚刚不是没',
    '明明刚刚还', '明明刚才还', '不是刚刚还',
    '上一秒', '下一秒', '前一秒',
    '前脚刚', '后脚就',
];

/**
 * 反差转折句剥离：把含 CONTRADICTION_BAN_MARKERS 的句子整句去掉。
 * 与 stripClicheSentences 不同：全部命中时返回**空串**而不是原文——
 * 这种假戏剧句式整条都是废话时，宁可让气泡消失也不展示（渲染层本就跳过空气泡）。
 * 切句逻辑与 stripClicheSentences 相同（项目禁用 RegExp lookbehind，手写切句）。
 */
export function stripContradictionSentences(text: string): string {
    if (!text) return text;
    const sentences: string[] = [];
    let buf = '';
    for (const ch of text) {
        buf += ch;
        if ('。！？!?\n'.includes(ch)) { sentences.push(buf); buf = ''; }
    }
    if (buf.trim()) sentences.push(buf);
    const kept = sentences.filter((s) => !CONTRADICTION_BAN_MARKERS.some((w) => s.includes(w)));
    return kept.join('').trim();
}

/** 默认展示模版（用户可在浮层里自定义，{{var}} 占位）。 */
export const DEFAULT_INNER_TEMPLATE = `<div style="position:relative;padding:18px 20px;border-radius:16px;background:linear-gradient(135deg,#fdf2f8,#faf5ff);border:1px solid #fbcfe8;box-shadow:0 8px 30px rgba(236,72,153,.12);font-family:serif;max-width:320px">
  <div style="font-size:11px;letter-spacing:2px;color:#c084fb;font-weight:700;margin-bottom:8px">♡ {{charName}} 的心声</div>
  <div style="font-size:14px;line-height:1.9;color:#475569;white-space:pre-wrap">{{innerVoice}}</div>
  <div style="font-size:10px;color:#cbd5e1;margin-top:10px;text-align:right">{{time}} · 只有你能听见</div>
</div>`;

/** 模版可用变量说明（「复制模版」按钮复制的就是这份）。 */
export const TEMPLATE_VAR_DOC = `心声模版可用变量（用 {{ }} 包起来，支持内联 style / HTML）：
{{innerVoice}}  心声正文
{{charName}}    角色名
{{userName}}    你的名字
{{time}}        消息时间（HH:MM）

默认模版：
${DEFAULT_INNER_TEMPLATE}`;

export interface InnerVoiceCfg {
    /** 心声总开关（关了就不注入指令，模型不再输出） */
    enabled: boolean;
    /** 展示模版（空串 = 用默认） */
    template: string;
}

const CFG_KEY = 'sullyos_inner_voice_cfg';

export function loadInnerVoiceCfg(): InnerVoiceCfg {
    try {
        const raw = localStorage.getItem(CFG_KEY);
        if (!raw) return { enabled: true, template: '' };
        const p = JSON.parse(raw);
        return {
            enabled: p?.enabled !== false,
            template: typeof p?.template === 'string' ? p.template : '',
        };
    } catch {
        return { enabled: true, template: '' };
    }
}

export function saveInnerVoiceCfg(cfg: InnerVoiceCfg): void {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch { /* 静默 */ }
}

/** 从回复里解析 <inner> 心声（多个取最后一个）；返回剥离标签后的正文 + 心声文本。 */
export function parseInnerVoiceTag(content: string): { innerVoice: string; cleanText: string } {
    if (!content || typeof content !== 'string' || !content.includes('<inner')) {
        return { innerVoice: '', cleanText: content };
    }
    const re = /<inner(?:\s[^>]*)?>([\s\S]*?)<\/inner>/gi;
    let innerVoice = '';
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) innerVoice = (m[1] || '').trim();
    const cleanText = content
        .replace(/<inner(?:\s[^>]*)?>[\s\S]*?<\/inner>/gi, '')
        .replace(/<\/?inner(?:\s[^>]*)?>/gi, '')
        .trim();
    return { innerVoice, cleanText };
}

/** 八股词过滤：命中黑名单的句子截掉（模型没听话时兜底，别让八股词糊用户一脸）。
 *  注意：项目禁用 RegExp lookbehind（旧 WebView 兼容），手写切句。 */
export function stripClicheSentences(text: string): string {
    if (!text) return text;
    // 按句末标点切句（保留标点），无 lookbehind 版本
    const sentences: string[] = [];
    let buf = '';
    for (const ch of text) {
        buf += ch;
        if ('。！？!?\n'.includes(ch)) { sentences.push(buf); buf = ''; }
    }
    if (buf.trim()) sentences.push(buf);
    const kept = sentences.filter((s) => !CLICHE_BAN_LIST.some((w) => s.includes(w)));
    return (kept.join('') || text).trim(); // 全被截掉就保留原文，别开天窗
}

/** 模版渲染：{{var}} 替换。模版为空用默认；渲染失败（非法 HTML 由浏览器容错）直接兜底纯文本。 */
export function renderInnerVoiceTemplate(template: string, vars: { innerVoice: string; charName: string; userName: string; time: string }): string {
    const tpl = template?.trim() || DEFAULT_INNER_TEMPLATE;
    try {
        return tpl
            .replace(/\{\{\s*innerVoice\s*\}\}/g, vars.innerVoice)
            .replace(/\{\{\s*charName\s*\}\}/g, vars.charName)
            .replace(/\{\{\s*userName\s*\}\}/g, vars.userName)
            .replace(/\{\{\s*time\s*\}\}/g, vars.time);
    } catch {
        return vars.innerVoice;
    }
}

/**
 * 心声指令注入（挂 baseSystemPrompt）。要求：
 * - 每轮回复末尾输出 <inner>，30~80 字第一人称当下心声
 * - 只许中文；禁八股词（列出黑名单）；写口语人话，像真人在心里嘀咕
 * - 心声是心里话，不是对用户说的话，绝不在正文里提
 */
export function buildInnerVoiceInjection(): string {
    const bans = CLICHE_BAN_LIST.slice(0, 12).join('、');
    return `
### 心声（每轮必写）
每次回复的**最末尾**，用 \`<inner>\` 标签写一段你**没说出口的心声**：
\`<inner>（30~80字，第一人称，此刻真正的想法）</inner>\`

要求：
- 这是说完上面那些话之后**心里真正在转的念头**——和说出口的话可以有落差：口是心非、嘴硬心软、欲言又止、走神、突然想起别的事，都比"正面复述情绪"好
- **只写中文**，口语化，像真人在心里嘀咕，允许不完整、跳跃、自我打断
- **严禁以下八股词**（以及一切网文腔套话）：${bans}……不描写动作神态特写，不堆比喻，直接写念头本身
- 心声只属于你自己，**绝不能在正文里提到或暗示**它的存在；用户看不到它，放心写真话`;
}
