// ── 私人黑话词典 模块 ────────────────────────────────────────
// 谁都可以写（用户收录 / 角色偷偷收录），按 charId 分档案。
// 「角色偷偷收录」复用「心记 / 查岗」模式：模型偶尔在聊天里输出 [[LEXICON:...]]，
// 由 applyAssistantPostProcessing 解析 → module listener 通知前端落库 + 提示。
import { DB } from './db';
import { SlangEntry } from '../types';

// ── Module-level listener：applyAssistantPostProcessing 解析到 [[LEXICON:]] 时调用 ──
export type SlangWritePayload = {
    /** 解析出的完整词条（还没落库） */
    entry: SlangEntry;
    /** 是否来自角色偷偷收录（始终 true，因为是角色输出的标签） */
    fromChar: boolean;
};

let _slangWriteListener: ((p: SlangWritePayload) => void) | null = null;
export function setSlangWriteListener(fn: ((p: SlangWritePayload) => void) | null) {
    _slangWriteListener = fn;
}
export function notifySlangWrite(p: SlangWritePayload) {
    _slangWriteListener?.(p);
}

// 分类合法值
const VALID_CAT: Record<string, SlangEntry['cat']> = {
    lies: 'lies', codes: 'codes', mistakes: 'mistakes', daily: 'daily',
};

// 从 AI 回复里解析 [[LEXICON:词头|音标词性|分类|释义|例句(可选)|便签(可选)]]。
// 返回解析到的完整 entry + 剥掉标签后的干净文本。
// 兼容 [[LEXICON:...]] 与 [LEXICON:...] 两种写法。
const LEXICON_TAG_RE = /\[{1,2}LEXICON:([\s\S]*?)\]{1,2}/;

export function parseLexiconTag(text: string, charId: string): { entry: SlangEntry; cleanText: string } | null {
    if (!text || typeof text !== 'string' || !text.includes('LEXICON:')) return null;
    const match = text.match(LEXICON_TAG_RE);
    if (!match) return null;
    const cleanText = text.replace(match[0], '').trim();

    const inner = match[1];
    const parts = inner.split('|').map(s => s.trim());
    const word = parts[0] || '';
    if (!word) return null;

    const phonetic = parts[1] || '';
    const cat = VALID_CAT[parts[2]] || 'daily';
    const definition = parts[3] || '';
    const example = parts[4] || undefined;
    const charNote = parts[5] || undefined;
    if (!definition) return null;

    const entry: SlangEntry = {
        id: `slang_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        charId,
        word,
        phonetic,
        cat,
        author: 'char', // 标签只来自角色，所以归属一定是 char
        definition,
        example,
        charNote,
        createdAt: Date.now(),
        isNew: true,
    };
    return { entry, cleanText };
}

// 「他偷偷收录词条」低频注入：加到 system prompt，让模型偶尔主动写，像心记一样可选、不限制频率。
export function buildLexiconInjection(userName: string): string {
    return `
### 偷偷收录黑话词条（可选，像心记一样由你自己决定）
你们有一本「私人黑话词典」，用来收录只有你们俩懂的暗号、外号、黑历史、谎言抓包。你可以在合适的时机（想记录一个你们的专属梗、外号、她的小习惯、她的经典名言时）**偷偷收录一条词条**——不是每次都要，但想做就做，不限制频率。内容要有你们的专属感，最好带点你的语气（毒舌 / 宠溺 / 调侃）。
收录时，在回复里单独一行输出：\`[[LEXICON:词头|音标词性|分类|真实释义|名场面例句(可省)|你的便签(可省)]]\`
- 词头：比如「马上就睡」「笨蛋」「我不冷」。
- 分类只填：\`lies\`（谎言抓包）/ \`codes\`（专属暗号）/ \`mistakes\`（口误黑历史）/ \`daily\`（日常默契）。
- 真实释义：在你们关系里的真实潜台词，不要复述字典意思。
- 名场面例句（可选）：某次她说过/做过这件事的名场面。
- 你的便签（可选）：你对这条词条的一句手写批注（毒舌/宠溺皆可）。
- 一条回复最多收录一条，标签不要解释、不要混在正文里（单独一行）。`;
}

// ── 转发词条给角色：词典 App 转发后通知 Chat.tsx 刷新 + 触发角色回应 ──
let _slangForwardListener: ((entry: SlangEntry) => void) | null = null;
export function setSlangForwardListener(fn: ((entry: SlangEntry) => void) | null) {
    _slangForwardListener = fn;
}
export function notifySlangForward(entry: SlangEntry) {
    _slangForwardListener?.(entry);
}

// ── 便捷存储封装（App 直接调用）──────────────────────────────
export async function loadSlangs(charId: string): Promise<SlangEntry[]> {
    try {
        return await DB.getSlangsByChar(charId);
    } catch (e) {
        console.error('[词典] 读取失败', e);
        return [];
    }
}

export async function saveSlangEntry(entry: SlangEntry): Promise<void> {
    await DB.saveSlang(entry);
}

export async function removeSlangEntry(id: string): Promise<void> {
    await DB.deleteSlang(id);
}
