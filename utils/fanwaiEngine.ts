// ══════════════════════════════════════════════════════════════════
// 番外引擎 v3 · 修复记忆错乱与矫情结尾
// 替换位置：utils/fanwaiEngine.ts 整份替换
// ══════════════════════════════════════════════════════════════════

import { safeFetchJson } from './safeApi';
import { htmlToText } from './htmlPrompt';
import { TanxinTurn, FanwaiStyleConfig } from './archives';
import { retrieveMemories } from './memoryPalace/pipeline';
import type { EmbeddingConfig } from './memoryPalace/types';
// 禁词库已抽到 utils/fanwai/banWords.ts 做唯一真源：旧引擎与新 qs 番外共用同一份清单，
// 避免以后改了一边、另一边继续放「闪过一丝」「嘴角勾起」。
import { FANWAI_BAN_WORDS as BAN_WORDS, FANWAI_BAN_BLOCK as BAN_BLOCK } from './fanwai/banWords';

interface ApiCfg { baseUrl: string; apiKey: string; model: string; }

function buildStyleBlock(styleConfig: FanwaiStyleConfig | undefined): string {
    const baseStyle = `
【默认文风底色】
- 采用细腻、克制的白描。少用抽象形容和作者评判，让情绪藏在动作、停顿、视线、触感和物件里。
- 五感要落到具体现场：温度、湿度、光线、声音、气味、衣料或桌面的触感，挑真正有用的细节写，不要把感官词堆成清单。
- 可以有灵活、生活化、带个人观察的比喻，像从眼前的物和当下的情绪里长出来；拒绝陈旧的诗化套句、成语堆砌和一眼能换到别的故事里的比喻。比喻宁可少而准，不要为了“文学感”硬加。
- 句子长短交替，留出停顿和空白。重要情绪不要解释两遍，不要把读者已经看懂的意思再总结出来。
- 让场景和人物自己说话：少写“她感到”“他意识到”“气氛变得”等结论式叙述，多写人物当下做了什么、听见什么、避开什么。
`;

    if (!styleConfig) return `\n\n${baseStyle}`;

    const toneMap: Record<string, string> = {
        restrained: '整体笔调克制，情绪收着写，不外放，不喧哗。',
        tender: '整体笔调温柔，允许软一点，但不要甜腻。',
        sharp: '整体笔调锋利，句子可以更硬一点，但不要刻意伤人。',
        daily: '整体笔调偏日常流动，像真实生活里慢慢发生的事。',
        calm: '整体笔调冷静，不煽情，不堆形容词。',
        cinematic: '整体有电影感，重场景调度、光线、动作停顿，但不要空镜头堆砌。',
    };

    const flavorMap: Record<string, string> = {
        ellipsis: '保留一点留白，不要把每层心思都解释干净。',
        'dialogue-heavy': '对话比重可以更高，用说话推进关系。',
        'detail-heavy': '细节密度更高，用小动作和小物件慢慢堆情绪。',
        'old-object': '可以适当借旧物、旧纸、旧房间、旧痕迹来承情绪，但不要滥用。',
        'slow-burn': '节奏放慢一点，让情绪慢慢长出来，不要急着推高潮。',
        'rainy-night': '气氛可以微微偏向潮湿、安静、夜里的收拢感，但不要整篇只剩氛围。',
    };

    const toneText = toneMap[styleConfig.tone] || toneMap.restrained;
    const flavorTexts = (styleConfig.flavors || []).map(key => flavorMap[key]).filter(Boolean);
    const distilled = styleConfig.distilledPrompt?.trim()
        ? `\n【额外文风蒸馏约束】\n${styleConfig.distilledPrompt.trim()}\n`
        : '';

    return `\n\n${baseStyle}\n【文风要求】\n${toneText}\n${flavorTexts.map(t => '- ' + t).join('\n')}${distilled}`;
}

function buildEndingBlock(): string {
    return `\n\n【结尾要求（极重要）】\n1. 这一篇必须像一篇真正写完的故事，不能停在半空。\n2. 你不需要升华、总结、讲大道理，但必须把当前这场情绪或冲突落到一个可以停下的点。\n3. 可以停在一句说完的话、一个动作完成、一件事终于做出来、一个决定落下、一个场景真正安静下来的时刻。\n4. 不允许停在明显的中途连接位：例如“他正要说什么”“门刚被推开”“她忽然想起……”这种还没落地的地方。\n5. 不允许最后一段只剩氛围，没有事件落点。\n`;
}

// ── 自定义前置高权重提示词 ────────────────────────────
// 原固定成人向提示词已移除，改由用户在「番外高级设置」里自填的 customPrefixPrompt
// 决定（想加什么自己写）。该段以「最高优先级指令」放在系统提示**最前面**，权重最大。
function buildCustomPromptBlock(customPrefixPrompt: string | undefined): string {
    const text = (customPrefixPrompt || '').trim();
    if (!text) return '';
    return `【最高优先级指令（绝对优先于以下所有要求，必须严格遵循）】\n${text}\n`;
}

function buildNoStageDirectionBlock(): string {
    return `\n\n【表达限制】\n不要使用括号包裹动作、神态或旁白。不要写成舞台说明或角色扮演脚本。像真人说话一样直接表达。`;
}

// 视角与时态锁：严格区分记忆里的你我，并锁死当下时态
function buildMemoryBlock(memoryContext: string | undefined, forWho: '番外' | '谈心', charName: string, userName: string): string {
    if (!memoryContext || !memoryContext.trim()) return '';
    if (forWho === '番外') {
        return `\n\n【你们之间真实发生过的事（来自记忆检索）】\n${memoryContext.trim()}\n\n⚠️ **记忆使用警告（极度重要，严格遵守）**：\n1. **认清是谁做的**：记忆片段里如果出现“我/AI”，指的是 ${charName}；如果出现“你/用户”，指的是 ${userName}。**绝对禁止张冠李戴**，不要把 ${userName} 说过的话、做过的事写成是 ${charName} 做的！\n2. **这是背景，不是正文**：这只是两人过去的相处细节，供你参考。你要写的是**基于当前梗的、当下正在发生的全新故事**，不要把整篇故事写成过去的回忆录，也不要写时间错乱的闪回。\n`;
    }
    return `\n\n【你记得的、和${userName}相关的事（来自记忆检索）】\n${memoryContext.trim()}\n\n⚠️ **注意**：记忆里的“我/AI”是你（${charName}），“你/用户”是 ${userName}。绝对不要记混是谁做了什么。这些是你真实记得的过去，如果和当前谈的事相关，可以自然提起；不相关就不用强行关联。\n`;
}

// ── 核心请求（带截断检测） ──
async function callLLM(
    api: ApiCfg,
    systemPrompt: string,
    userPrompt: string,
    purpose: string,
    maxTokens = 16000,
): Promise<{ content: string; finishReason?: string }> {
    const data = await safeFetchJson(
        `${api.baseUrl.replace(/\/+$/, '')}/chat/completions`,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${api.apiKey}`,
            },
            body: JSON.stringify({
                model: api.model,
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt },
                ],
                temperature: 0.92,
                max_tokens: maxTokens,
                stream: false,
            }),
        },
        2, 180_000, { appName: '番外', purpose },
    );
    const choice = data.choices?.[0];
    return {
        content: (choice?.message?.content || '').trim(),
        finishReason: choice?.finish_reason,
    };
}

// ── 格式解析（防题记串台、防标题退化成梗） ──
// 核心改进：不再依赖 AI 严格使用【】方括号标记——标题/题记支持多种常见写法
//（【标题】/标题：/题目：等）；识别不到就留空（上层显示「无题」），
// **绝不用梗当标题兜底**（这是之前"标题变成梗的第一句话"的根因）。
const FW_TITLE_RE = /(?:【标题】|标题\s*[:：]|题目\s*[:：]|书名\s*[:：]|篇名\s*[:：])/i;
const FW_EPI_RE = /(?:【题记】|题记\s*[:：]|题注\s*[:：]|题头\s*[:：])/i;
const FW_BODY_RE = /(?:【正文】|正文\s*[:：])/i;

/** 取跟在标记后面的内容（到下一个标记或行尾，长度受限），并返回去掉该段后的剩余文本。 */
const FW_NEXT_MARK_RE = /(?:【标题】|【题记】|【正文】|标题\s*[:：]|题目\s*[:：]|篇名\s*[:：]|书名\s*[:：]|题记\s*[:：]|题注\s*[:：]|题头\s*[:：]|正文\s*[:：])/i;
function pickMarkedLine(section: string, re: RegExp, maxLen: number): { value: string; rest: string } {
    const m = section.match(re);
    if (!m || m.index == null) return { value: '', rest: section };
    const after = section.slice(m.index + m[0].length);
    const clean = (v: string) => {
        v = v.replace(/[《》"「」『』【】]/g, '').trim();
        return v.length > maxLen ? v.slice(0, maxLen) : v;
    };
    // 找下一个标记作为本段结束（支持同行连写，如「【标题】xx【题记】yy」）
    const n = after.search(FW_NEXT_MARK_RE);
    if (n >= 0) {
        return { value: clean(after.slice(0, n)), rest: section.slice(0, m.index) + after.slice(n) };
    }
    // 没有下一个标记：只取本标记的第一行，其余保留在 rest（可能是正文，不能丢）
    const nl = after.indexOf('\n');
    return {
        value: clean(nl >= 0 ? after.slice(0, nl) : after),
        rest: section.slice(0, m.index) + (nl >= 0 ? after.slice(nl) : ''),
    };
}

// ── HTML 卡片模式说明（HTML 番外模式：强制用 HTML 卡片呈现正文）──
// 用户显式选了"HTML 番外"时才注入。模型把【正文】写成一块自包含 HTML 卡片（[html]...[/html]）。
// 模板：小手机（phone）/ 论坛（forum）/ 状态栏（statusbar）；或自由发挥。
// 沙盒渲染规范：单外层 div、内联样式、宽度受限、禁 <script>/外链/弹窗、高度自适应、纯 CSS 交互。
function BUILD_HTML_BLOCK_REQUIRED(): string {
    return `【正文必须是 HTML 卡片】
用户这次明确要「HTML 卡片式番外」：请把【正文】写成一块自包含的 HTML 卡片，用 \`[html]...[/html]\` 包裹（正文里的文字就是这段 HTML，不要再用【标题】/【题记】以外的方括号标记）。
根据梗的题材选最合适的卡片形式，参考但不限于：
- 手机聊天：深色界面 + 两条气泡对话（对方左、我方右，不同底色）+ 底部输入框提示。
- 论坛帖子：列表头（板块/发帖人）+ 主题帖正文 + 若干回复，简洁。
- 状态栏/朋友圈：头像占位 + 昵称 + 一句动态 + 时间。
- 也可自由发挥成小票、便签、日程、页面等，但要贴合故事。
HTML 沙盒硬性规范：
- 必须只有一个最外层 <div>（width 不超过 300px，居中）；所有样式都用内联 style，不要写 <style>/<link>。
- **绝对禁止** <script>、<iframe>、外部图片链接、<a> 跳转、表单提交、弹窗。
- 高度自适应：内容多高就多高，不要写死高度；背景可用渐变/半透明，文字要清晰。
- 只允许纯 CSS 的 :hover/:checked 交互，不要任何 JS。
- 【正文】标记之后那段 HTML 就是完整卡片；同时题记/标题照常输出。`;
}

function parseFanwaiOutput(
    raw: string,
    finishReason?: string,
): { title: string; epigraph: string; text: string; html?: string; format: 'text' | 'html'; truncated: boolean } {
    const s = (raw || '').trim();
    let title = '';
    let epigraph = '';
    let text = '';
    let html: string | undefined;

    // 先抽 HTML 卡片块：[html]...[/html]（模型按 BUILD_HTML_BLOCK 产出）。抽到后从正文剔除，body 用纯文字。
    let work = s;
    const htmlBlock = s.match(/\[html\]([\s\S]*?)\[\/html\]/i);
    if (htmlBlock && htmlBlock[1]?.trim() && typeof htmlBlock.index === 'number') {
        html = htmlBlock[1].trim();
        work = (s.slice(0, htmlBlock.index) + s.slice(htmlBlock.index + htmlBlock[0].length)).trim();
    }

    const bodyMatch = work.match(FW_BODY_RE);
    if (bodyMatch && bodyMatch.index != null) {
        // 有【正文】/正文：标记 → 标记前是头部（拆标题/题记），标记后是正文
        const head = work.slice(0, bodyMatch.index);
        text = work.slice(bodyMatch.index + bodyMatch[0].length).trim();
        const t = pickMarkedLine(head, FW_TITLE_RE, 20);
        title = t.value;
        const e = pickMarkedLine(t.rest, FW_EPI_RE, 80);
        epigraph = e.value;
    } else {
        // 没有正文标记：依次剥离标题、题记标记，剩余当正文
        const t = pickMarkedLine(work, FW_TITLE_RE, 20);
        title = t.value;
        const e = pickMarkedLine(t.rest, FW_EPI_RE, 80);
        epigraph = e.value;
        text = e.rest.trim();
    }

    // 正文如果还残留"标题：xxx / 题记：xxx"之类的行头，剥掉（常见于 AI 把标记写进正文首行）
    text = text
        .replace(/^【标题】.*(?:\n|$)/, '')
        .replace(/^【题记】.*(?:\n|$)/, '')
        .replace(/^(?:标题|题目|篇名|题记|题注|正文)\s*[:：].*(?:\n|$)/, '')
        .replace(/^正文\s*(?:\n|$)/, '')
        .trim();

    // 完全没解析出正文（比如 AI 只输出了几个字）时，原样保留；标题/题记不兜底成梗
    if (!text) text = work;

    // 有 HTML 块时：text 作为纯文字摘要（若 text 为空或就是 HTML 块，用剥离 HTML 后的文字兜底）
    if (html) {
        const plain = htmlToText(html).trim();
        if (!text || text === html) text = plain || text;
    }

    return { title, epigraph, text, html, format: html ? 'html' : 'text', truncated: finishReason === 'length' };
}

// ── 1. 首次生成 ──
export async function generateFanwai(
    charName: string,
    charPersona: string,
    userName: string,
    userPersona: string,
    gag: string,
    api: ApiCfg,
    memoryContext?: string,
    styleConfig?: FanwaiStyleConfig,
    customPrefixPrompt?: string,
    htmlMode?: boolean,
): Promise<{ title: string; epigraph: string; text: string; html?: string; format: 'text' | 'html' }> {
    const memoryBlock = buildMemoryBlock(memoryContext, '番外', charName, userName);
    const styleBlock = buildStyleBlock(styleConfig);
    const endingBlock = buildEndingBlock();
    const customPromptBlock = buildCustomPromptBlock(customPrefixPrompt);
    const systemPrompt = `${customPromptBlock}你是一位擅长写角色向故事的作者，负责为读者写一篇短篇小说。这不是角色的日记，也不是角色的自述——**你是站在第三视角的讲述者，用文学化但自然的笔触写一个完整的故事**。

【故事里的两个人】
· ${charName}的人设：
${(charPersona || '（未提供人设）').slice(0, 1200)}

· ${userName}的性格：
${(userPersona || '（未提供）').slice(0, 800)}
${memoryBlock}${styleBlock}
【写作要求】
1. **第三视角叙事**：用“他”和“她”，不要用“我”。
2. **符合两个人的人设**：${charName} 和 ${userName} 都必须像他们自己，不要写成抽象恋爱模板。
3. **长度不少于5000字**，要有起、承、转、收，不能像片段。
4. **有具体场景、动作、对话、气味、光线**，让人能看见画面。
5. **对话像真人说话**：短一点，有停顿，有没说完的话，不要整段抒情台词。
6. **情绪靠细节长出来**：不要直接判词式地说“她很难过”“他很痛苦”。
7. 不要写成回忆录，不要让记忆片段吞掉当前剧情。
${endingBlock}
8. **标题要自己起**：根据梗和这篇故事自拟一个贴切的标题，**不要照抄梗的原话**，也不要截取梗的前几个字。
9. **题记只写一句话**：题记是正文前面那句有分量的引语，克制、准确，**正文一定不要以题记式的话开头**，正文第一句就进入故事场景。
${BAN_BLOCK}
【输出格式，三个标记各自另起一行，正文直接从故事场景开始】
【标题】（12字以内，不要书名号，不要用梗原句）
【题记】（只写一句话，40字以内）
【正文】
（正文从这里才开始，第一句就进入场景）
${htmlMode ? BUILD_HTML_BLOCK_REQUIRED() : ''}`;

    const userPrompt = `请以这个梗为核心写一篇故事：\n\n${gag}\n\n开始写。`;

    let { content: raw, finishReason } = await callLLM(api, systemPrompt, userPrompt, '生成番外', 16000);

    let guard = 0;
    while (finishReason === 'length' && guard < 2) {
        guard++;
        const contPrompt = `你刚才的输出在正文中途被截断了。这是你已经写出的最后一部分：\n\n${raw.slice(-1500)}\n\n请直接接着上面的内容继续往下写，直到故事完整写完、有一个自然的收尾。不要重复前面已经写过的内容，不要重新输出【标题】【题记】【正文】这些标记，直接从断掉的地方接着往下写正文。`;
        const more = await callLLM(api, systemPrompt, contPrompt, '生成番外(续写截断部分)', 16000);
        raw += '\n' + more.content;
        finishReason = more.finishReason;
    }

    const parsed = parseFanwaiOutput(raw, finishReason);
    return { title: parsed.title, epigraph: parsed.epigraph, text: parsed.text, html: parsed.html, format: parsed.format };
}

// ── 2. 重 Roll ──
export async function rerollFanwai(
    charName: string,
    charPersona: string,
    userName: string,
    userPersona: string,
    gag: string,
    previousText: string,
    api: ApiCfg,
    memoryContext?: string,
    styleConfig?: FanwaiStyleConfig,
    customPrefixPrompt?: string,
    htmlMode?: boolean,
): Promise<{ title: string; epigraph: string; text: string; html?: string; format: 'text' | 'html' }> {
    const memoryBlock = buildMemoryBlock(memoryContext, '番外', charName, userName);
    const styleBlock = buildStyleBlock(styleConfig);
    const endingBlock = buildEndingBlock();
    const customPromptBlock = buildCustomPromptBlock(customPrefixPrompt);
    const systemPrompt = `${customPromptBlock}你是一位擅长写角色向故事的作者。你之前已经就同一个梗写过一版故事了，读者想看**完全不同的另一种写法**。

【故事里的两个人】
· ${charName}的人设：
${(charPersona || '（未提供人设）').slice(0, 1200)}

· ${userName}的性格：
${(userPersona || '（未提供）').slice(0, 800)}
${memoryBlock}${styleBlock}
【写作要求】
1. **第三视角叙事**：用“他”和“她”，不要用“我”。
2. **符合两个人的人设**：${charName} 和 ${userName} 都必须像他们自己，不要写成抽象恋爱模板。
3. **长度不少于5000字**，要有起、承、转、收，不能像片段。
4. **有具体场景、动作、对话、气味、光线**，让人能看见画面。
5. **对话像真人说话**：短一点，有停顿，有没说完的话，不要整段抒情台词。
6. **情绪靠细节长出来**：不要直接判词式地说“她很难过”“他很痛苦”。
7. 不要写成回忆录，不要让记忆片段吞掉当前剧情。
${endingBlock}
8. **标题要自己起**：根据梗和这一版自拟一个贴切的标题，**不要照抄梗的原话**，也不要截取梗的前几个字。
9. **题记只写一句话**：题记是正文前面那句有分量的引语，要克制、准确、像从正文里自然长出来，不要追求金句感，**正文一定不要以题记式的话开头**，正文第一句就进入故事场景。
${BAN_BLOCK}
【输出格式，三个标记各自另起一行，正文直接从故事场景开始】
【标题】（12字以内，不要书名号，不要用梗原句）
【题记】（只写一句话，40字以内）
【正文】
（正文从这里才开始，第一句就进入场景）
${htmlMode ? BUILD_HTML_BLOCK_REQUIRED() : ''}`;

    const userPrompt = `梗：${gag}\n\n上一版是这样写的（避免重复这个思路）：\n${previousText.slice(0, 1500)}...\n\n现在换一种完全不同的写法。`;

    let { content: raw, finishReason } = await callLLM(api, systemPrompt, userPrompt, '重Roll番外', 16000);

    let guard = 0;
    while (finishReason === 'length' && guard < 2) {
        guard++;
        const contPrompt = `你刚才的输出在正文中途被截断了。这是你已经写出的最后一部分：\n\n${raw.slice(-1500)}\n\n请直接接着上面的内容继续往下写，直到故事完整写完、有一个自然的收尾。不要重复前面内容，不要重新输出任何标记，直接接着写正文。`;
        const more = await callLLM(api, systemPrompt, contPrompt, '重Roll番外(续写截断部分)', 16000);
        raw += '\n' + more.content;
        finishReason = more.finishReason;
    }

    const parsed = parseFanwaiOutput(raw, finishReason);
    return { title: parsed.title, epigraph: parsed.epigraph, text: parsed.text, html: parsed.html, format: parsed.format };
}

// ── 3. 续写 ──
export async function continueFanwai(
    charName: string,
    charPersona: string,
    userName: string,
    userPersona: string,
    gag: string,
    previousText: string,
    direction: string | undefined,
    api: ApiCfg,
    memoryContext?: string,
    styleConfig?: FanwaiStyleConfig,
    customPrefixPrompt?: string,
    htmlMode?: boolean,
): Promise<{ title: string; epigraph: string; text: string; html?: string; format: 'text' | 'html' }> {
    const memoryBlock = buildMemoryBlock(memoryContext, '番外', charName, userName);
    const styleBlock = buildStyleBlock(styleConfig);
    const endingBlock = buildEndingBlock();
    const dirBlock = direction && direction.trim()
        ? `\n\n【读者希望这一篇的走向】\n${direction.trim()}\n请顺着这个方向写，但不要生硬地把这句话搬进去，让它自然长出来。`
        : `\n\n【走向】读者没有指定，你自己决定这一篇发生什么。`;
    const customPromptBlock = buildCustomPromptBlock(customPrefixPrompt);

    const systemPrompt = `${customPromptBlock}你是一位擅长写角色向故事的作者。这个故事之前已经有一篇了，现在读者想接着看下一篇。

【故事里的两个人】
· ${charName}的人设：
${(charPersona || '（未提供人设）').slice(0, 1200)}

· ${userName}的性格：
${(userPersona || '（未提供）').slice(0, 800)}
${memoryBlock}${styleBlock}
【写作要求】
1. **第三视角叙事**：用“他”和“她”，不要用“我”。
2. **符合两个人的人设**：${charName} 和 ${userName} 都必须像他们自己，不要写成抽象恋爱模板。
3. **长度不少于5000字**，要有起、承、转、收，不能像片段。
4. **有具体场景、动作、对话、气味、光线**，让人能看见画面。
5. **对话像真人说话**：短一点，有停顿，有没说完的话，不要整段抒情台词。
6. **情绪靠细节长出来**：不要直接判词式地说“她很难过”“他很痛苦”。
7. 不要写成回忆录，不要让记忆片段吞掉当前剧情。
${endingBlock}
8. **标题要自己起**：根据这一篇和梗自拟一个贴切的标题，**不要照抄梗的原话**，也不要截取梗的前几个字。
9. **题记只写一句话**：题记是正文前面那句有分量的引语，克制、准确，**正文一定不要以题记式的话开头**，正文第一句就进入故事场景。
${BAN_BLOCK}
【输出格式，三个标记各自另起一行，正文直接从故事场景开始】
【标题】（12字以内，不要书名号，不要用梗原句）
【题记】（只写一句话，40字以内）
【正文】
（正文从这里才开始，第一句就进入场景）
${htmlMode ? BUILD_HTML_BLOCK_REQUIRED() : ''}`;

    const head = previousText.slice(0, 800);
    const tail = previousText.length > 3000 ? previousText.slice(-2200) : previousText;
    const ctx = previousText.length > 3000 ? `${head}\n\n……（中间略）……\n\n${tail}` : previousText;

    const userPrompt = `原梗：${gag}\n\n上一篇是这样写的：\n${ctx}\n\n请接着往下写新的一篇。`;

    let { content: raw, finishReason } = await callLLM(api, systemPrompt, userPrompt, '续写番外', 14000);

    let guard = 0;
    while (finishReason === 'length' && guard < 2) {
        guard++;
        const contPrompt = `你刚才的输出在正文中途被截断了。这是你已经写出的最后一部分：\n\n${raw.slice(-1500)}\n\n请直接接着上面的内容继续往下写，直到这一篇完整写完、有一个自然的收尾。不要重复前面内容，不要重新输出任何标记，直接接着写正文。`;
        const more = await callLLM(api, systemPrompt, contPrompt, '续写番外(续写截断部分)', 14000);
        raw += '\n' + more.content;
        finishReason = more.finishReason;
    }

    const parsed = parseFanwaiOutput(raw, finishReason);
    return { title: parsed.title, epigraph: parsed.epigraph, text: parsed.text, html: parsed.html, format: parsed.format };
}

// ── 4. 谈心 ──
export async function talkHeart(
    charName: string,
    charPersona: string,
    userName: string,
    turns: TanxinTurn[],
    api: ApiCfg,
    memoryContext?: string,
): Promise<string> {
    const memoryBlock = buildMemoryBlock(memoryContext, '谈心', charName, userName);
    const noStageDirectionBlock = buildNoStageDirectionBlock();
    const systemPrompt = `你是${charName}。你的人设：
${(charPersona || '（未提供人设）').slice(0, 1200)}
${memoryBlock}
${userName}找你谈心。

这不是日常闲聊——TA专门留出这段时间，想跟你说一些平时不容易说出口的话。

【你要记住的】
- 这里只有你们两个人。可以放下平时的顾虑。
- ${userName}愿意对你说心里话，你也可以。
- 不用急着安慰，也不用急着给建议。先真的听懂TA在说什么。
- 可以问，可以沉默一下再说，可以承认自己也不知道该怎么办。
- 不要说教。不要说“你要相信自己”这种空话。
- 如果你想起了和TA一起经历过的什么事，可以提。
- 回应长度自然就好。真诚比字数重要。

【这三种写法不许要】
1. 不要用金句收尾。不说“也许这就是…”“时间会给出答案”这种空总结。
2. 不要翻旧账反问。不要拿 TA 刚做过的事回头质问或嘲。
3. 不要使用括号动作描写，不要写“（沉默了一会）”“（轻轻叹气）”这种舞台说明。
${noStageDirectionBlock}

用你平时的方式说话。`;

    const msgs: any[] = [{ role: 'system', content: systemPrompt }];
    turns.forEach(t => {
        msgs.push({ role: t.role === 'user' ? 'user' : 'assistant', content: t.text });
    });

    const data = await safeFetchJson(
        `${api.baseUrl.replace(/\/+$/, '')}/chat/completions`,
        {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${api.apiKey}`,
            },
            body: JSON.stringify({
                model: api.model,
                messages: msgs,
                temperature: 0.88,
                max_tokens: 3000,
                stream: false,
            }),
        },
        2, 120_000, { appName: '谈心', purpose: '谈心回复' },
    );
    return (data.choices?.[0]?.message?.content || '').trim();
}
