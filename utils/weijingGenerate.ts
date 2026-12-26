/**
 * 帷境 AI 生成（P1a）—— 按取材授权起草/重写段落。
 *
 * 红线在 prompt 层写死：
 *  - 取材包只是「塑造人物口吻与关系底色」的写作参考，不是人物的知情内容；
 *  - 正文是虚构创作，可以虚构情节；但取材里没有的现实共同记忆不许冒充「已发生的事实」；
 *  - 正文里不得出现「小说 / 设定 / 平行世界」等设定层字眼，不打破叙事。
 *
 * 调用模式与信箱引擎一致：safeFetchJson + chat/completions，apiLog 记 appName「帷境」。
 */

import type { APIConfig, CharacterProfile, WjChapter, WjParagraph, WjWork } from '../types';
import { safeFetchJson } from './safeApi';
import type { WjMaterialBundle } from './weijing';

export type WjGenMode = 'draft' | 'rewrite';

export interface WjGenerateOpts {
    work: WjWork;
    chapter: WjChapter;
    api: APIConfig;
    userName: string;
    /** 取材锚定的角色（第一选景） */
    char: CharacterProfile;
    /** 同章最近几段有正文的段落（作为上文） */
    recent: WjParagraph[];
    /** rewrite 模式的目标段落 */
    target?: WjParagraph;
    mode: WjGenMode;
    /** 用户给的写作提示（可选） */
    instruction?: string;
    material: WjMaterialBundle;
}

const TRUTH_HINTS: Record<WjWork['truth'], string> = {
    undecided: '这篇的真实性尚未定（写成独立的故事即可）',
    parallel: '这是一条与「现实」平行的世界线',
    canon_candidate: '这篇是正史候选（内容将来可能被认定为「真的发生过」）',
    canon: '这篇已是正史',
};

const POSITION_HINTS: Record<WjWork['userPosition'], string> = {
    as_character: '「我」（用户）以化身身份出现在故事里',
    outside: '「我」（用户）是旁观者，不在故事里',
    hidden: '「我」（用户）的存在是隐藏的，不出现也不被提及',
};

function buildWeijingPrompt(o: WjGenerateOpts): string {
    const castNames = o.work.ownerCharIds
        .map((id) => (id === o.char.id ? o.char.name : id))
        .join('、');
    const material = o.material.text?.trim()
        ? o.material.text.trim()
        : '（该取材档位下没有可读到的记忆——按人物名与常识塑造即可，不许虚构现实共同经历。）';
    const recent = o.recent.filter((p) => p.text.trim()).slice(-6);
    const context = recent.length
        ? recent.map((p) => p.text.trim()).join('\n\n')
        : '（本章还没有正文，这一段就是开篇。）';

    const task = o.mode === 'rewrite'
        ? `【任务】原地重写下面这段正文：保持它在全篇中的位置与情节含义，写得更生动、更有质感。
【原文】
${o.target?.text || ''}`
        : `【任务】接着上面的上文，续写一段新正文。${o.instruction?.trim() ? `这一段的方向：${o.instruction.trim()}` : ''}`;

    return `【这是一次虚构创作】你在为私密小说《${o.work.title || '未命名作品'}》${o.mode === 'rewrite' ? '重写' : '起草'}一段正文。

【世界观落点】${TRUTH_HINTS[o.work.truth]}${o.work.timeAnchor ? `；时间落点：${o.work.timeAnchor}` : ''}。${POSITION_HINTS[o.work.userPosition]}。
【出场人物】${castNames || o.char.name}

【取材包（仅用于塑造人物口吻与关系底色，是写作参考，不是任何人物的知情内容）】
${material}

【本章《${o.chapter.title}》的上文】
${context}

${task}

### 要求
- 只输出正文本身：不要标题、序号、锚点、解释、旁白或任何元信息。
- 一段 200～350 字。
- 情节可以虚构（这是小说）；但取材包里没有的现实共同记忆，不许冒充「已经发生过的事」写进正文。
- 不要出现「小说」「设定」「平行世界」这类设定层字眼，不打破叙事。
- 人物言行贴合取材包里的人设与说话习惯。`;
}

/** 起草/重写一段正文，返回纯文本。失败抛错（调用方负责 toast）。 */
export async function generateWeijingParagraph(o: WjGenerateOpts): Promise<string> {
    if (!o.api?.apiKey || !o.api?.baseUrl) throw new Error('未配置 API');
    const prompt = buildWeijingPrompt(o);
    const data = await safeFetchJson(
        `${o.api.baseUrl.replace(/\/+$/, '')}/chat/completions`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${o.api.apiKey}` },
            body: JSON.stringify({
                model: o.api.model,
                messages: [{ role: 'user', content: prompt }],
                temperature: 0.9,
                max_tokens: 1500,
                stream: false,
            }),
        },
        0, 120_000,
        { appName: '帷境', charName: o.char.name, purpose: o.mode === 'rewrite' ? '帷境·重写段落' : `帷境·起草《${o.chapter.title}》` },
    );
    const content = (data?.choices?.[0]?.message?.content || '')
        .replace(/```[\s\S]*?```/g, '')
        .trim();
    if (!content) throw new Error('模型没有返回正文');
    return content;
}
