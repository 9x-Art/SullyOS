/**
 * 聊天内互动小卡：掷骰子（D6）+ 石头剪刀布。
 *
 * 设计要点（2026-11-28 建，2026-12-02 改为手势随机）：
 * - 双方各自独立掷/出，不对比胜负 —— 每张卡只记录「谁、掷出了什么」，
 *   不做对战面板、不写胜负结果，也不占用模型回合。
 * - 手势一律本地随机：用户侧由加号面板「摇一摇」落 role:'user' 卡；
 *   角色侧由模型输出 [[RPS]] 标记，chatParser 本地随机定手势后落 role:'assistant' 卡。
 *   模型写死手势的旧写法 [[RPS:石头]] 仍会被剥掉，但结果以随机为准。
 * - 标记解析与提示词块集中在这里，避免 Chat / MessageItem / chatParser / payload 四处各写一份。
 */

export type RpsChoice = 'rock' | 'scissors' | 'paper';

export interface DiceCardMeta {
    /** 点数，1..6 */
    value: number;
    sides: 6;
}

export interface RpsCardMeta {
    choice: RpsChoice;
}

export const RPS_LABEL: Record<RpsChoice, string> = {
    rock: '石头',
    scissors: '剪刀',
    paper: '布',
};

export const RPS_EMOJI: Record<RpsChoice, string> = {
    rock: '✊',
    scissors: '✌️',
    paper: '🖐️',
};

export const RPS_CHOICES: RpsChoice[] = ['rock', 'scissors', 'paper'];

/** 模型可能写中文、英文或 emoji —— 仅用于兼容旧标记的归一/识别，不参与新规则定手势。 */
const RPS_ALIASES: Record<string, RpsChoice> = {
    '石头': 'rock', 'rock': 'rock', '✊': 'rock',
    '剪刀': 'scissors', 'scissors': 'scissors', '✌️': 'scissors', '✌': 'scissors',
    '布': 'paper', 'paper': 'paper', '🖐️': 'paper', '🖐': 'paper', '手掌': 'paper',
};

export function normalizeRpsChoice(raw: string | number | undefined | null): RpsChoice | null {
    if (raw == null) return null;
    const key = String(raw).trim().toLowerCase();
    return RPS_ALIASES[key] || null;
}

/** 真随机 D6。Math.random 对这种纯娱乐互动足够，不接可验证随机源。 */
export function rollD6(): number {
    return Math.floor(Math.random() * 6) + 1;
}

/** 真随机一手：三种手势等概率。 */
export function rollRps(): RpsChoice {
    return RPS_CHOICES[Math.floor(Math.random() * RPS_CHOICES.length)];
}

function clampD6(n: number): number {
    return Number.isFinite(n) ? Math.min(6, Math.max(1, Math.round(n))) : rollD6();
}

/**
 * 从模型回复里剥出掷骰标记。
 * [[DICE]]        → 随机 1..6
 * [[DICE:4]]      → 指定点数（越界夹到 1..6，非数字当随机）
 * 一条消息里多个标记全部处理，但最多 3 张卡（防止模型刷屏）。
 */
export function parseDiceTag(content: string): { cleaned: string; rolls: number[] } {
    const re = /\[\[DICE(?:\s*:\s*([^\]]*?))?\s*\]\]/gi;
    const rolls: number[] = [];
    let match: RegExpExecArray | null;
    while ((match = re.exec(content)) !== null && rolls.length < 3) {
        const raw = (match[1] || '').trim();
        if (!raw) rolls.push(rollD6());
        else {
            const n = Number(raw);
            rolls.push(Number.isFinite(n) ? clampD6(n) : rollD6());
        }
    }
    // 剥标记后合并残留的连续空格（"吧 [[DICE]] 你" → "吧 你"，别留两个空格）
    return { cleaned: content.replace(re, '').replace(/[ \t]{2,}/g, ' ').trim(), rolls };
}

/**
 * 从模型回复里剥出石头剪刀布标记。
 * [[RPS]]            → 随机一手
 * [[RPS:石头]] 等旧写法 → 兼容剥掉，手势仍以本地随机为准（模型不能指定）
 * 一条消息里最多 3 张卡，防止刷屏。
 */
export function parseRpsTag(content: string): { cleaned: string; choices: RpsChoice[] } {
    const re = /\[\[RPS(?:\s*:\s*([^\]]*?))?\s*\]\]/gi;
    const choices: RpsChoice[] = [];
    let match: RegExpExecArray | null;
    while ((match = re.exec(content)) !== null && choices.length < 3) {
        choices.push(rollRps());
    }
    return { cleaned: content.replace(re, '').replace(/[ \t]{2,}/g, ' ').trim(), choices };
}

/** 注入 stable 段：告诉模型这两个能力存在、什么时候用、标记怎么写。 */
export function buildGameCardsSystemBlock(): string {
    return [
        '## 聊天小互动：掷骰子 / 石头剪刀布（手势随机，双方各自独立，不比胜负）',
        '你和用户都可以在聊天里随手玩一下：掷一颗六面骰（D6，1~6 点），或出石头/剪刀/布。',
        '这是气氛小互动，不是对战 —— 你们各自掷各自的、各出各的，不要比较谁赢谁输，也不要追问对方为什么出这个。',
        '石头剪刀布的手势由界面随机决定：想玩时只写 [[RPS]]，不要写 [[RPS:石头]] 这种指定手势的写法，写了也会被随机结果覆盖。',
        '写标记前不要在正文里说"我出石头/我出布"——随机结果出来前你自己也不知道出什么；可以写"来猜个拳吧"这类开场，结果卡会替你宣布。',
        '想掷骰时写 [[DICE]]（随机点数）或 [[DICE:4]]（指定点数）；想出拳时只写 [[RPS]]。',
        '标记会被界面变成一张结果卡，用户看不到标记原文 —— 所以标记之外的话要能独立读懂，别写「看上面那张卡」。',
        '顺其自然就好：只在聊到运气、抉择、玩游戏或想撒个娇时用，不要每轮都掷，也不要同一条消息里塞好几个。',
    ].join('\n');
}
