const FANWAI_KEY = 'archives_fanwai_';
const TANXIN_KEY = 'archives_tanxin_';
const FANWAI_STYLE_KEY = 'archives_fanwai_style';

export type FanwaiStyleTone =
    | 'restrained'
    | 'tender'
    | 'sharp'
    | 'daily'
    | 'calm'
    | 'cinematic';

export type FanwaiStyleFlavor =
    | 'ellipsis'
    | 'dialogue-heavy'
    | 'detail-heavy'
    | 'old-object'
    | 'slow-burn'
    | 'rainy-night';

export interface FanwaiStyleConfig {
    tone: FanwaiStyleTone;
    flavors: FanwaiStyleFlavor[];
    distilledLabel?: string;
    distilledPrompt?: string;
    /** 成人向氛围开关：开启后注入一段更亲密的成年人情感/身体张力提示词（合规边界内） */
    adultTone?: boolean;
}

const GAGPOOL_KEY = 'archives_gagpool';

export interface FanwaiVersion {
    id: string;
    title: string;
    epigraph: string;      // 题记
    text: string;          // 正文（纯文字，始终保留，作为摘要/兜底）
    /** HTML 格式正文（沙盒渲染用）。无则回退纯文字 */
    html?: string;
    /** 正文格式：html 用 HtmlCard 沙盒渲染，text 用纯文字 */
    format?: 'text' | 'html';
    createdAt: number;
    origin: 'first' | 'reroll' | 'continue';
    direction?: string;    // 续写时用户给的方向
}

export interface FanwaiChapter {
    id: string;
    versions: FanwaiVersion[];  // 这一篇的多个版本（重Roll 产生）
    currentVersion: number;
}

export interface FanwaiBook {
    id: string;
    charId: string;
    gag: string;
    chapters: FanwaiChapter[];
    currentChapter: number;
    createdAt: number;
    updatedAt: number;
    styleConfig?: FanwaiStyleConfig;
    favorited?: boolean;
}

export interface TanxinTurn {
    role: 'user' | 'char';
    text: string;
    at: number;
}

export interface TanxinSession {
    id: string;
    charId: string;
    title: string;
    turns: TanxinTurn[];
    createdAt: number;
    updatedAt: number;
   favorited?: boolean;   // 星标（收藏） 
}

// ─── 番外读写 ───

export function getFanwaiBooks(charId: string): FanwaiBook[] {
    try {
        const raw = localStorage.getItem(FANWAI_KEY + charId);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list.sort((a, b) => b.updatedAt - a.updatedAt) : [];
    } catch { return []; }
}

export function saveFanwaiBook(book: FanwaiBook): void {
    try {
        const list = getFanwaiBooks(book.charId).filter(b => b.id !== book.id);
        list.push(book);
        localStorage.setItem(FANWAI_KEY + book.charId, JSON.stringify(list));
    } catch (e) { console.error('[典藏馆] 存番外失败:', e); }
}

// 首篇（新建一本番外）
export function createFanwaiBook(
    charId: string,
    gag: string,
    title: string,
    epigraph: string,
    text: string,
    styleConfig?: FanwaiStyleConfig,
    html?: string,
    format?: 'text' | 'html',
): FanwaiBook {
    const now = Date.now();
    const firstVersion: FanwaiVersion = {
        id: 'v_' + now,
        title, epigraph, text,
        html, format,
        createdAt: now,
        origin: 'first',
    };
    const firstChapter: FanwaiChapter = {
        id: 'ch_' + now,
        versions: [firstVersion],
        currentVersion: 0,
    };
    const book: FanwaiBook = {
        id: 'fw_' + now + '_' + Math.random().toString(36).slice(2, 7),
        charId, gag,
        chapters: [firstChapter],
        currentChapter: 0,
        createdAt: now,
        updatedAt: now,
        styleConfig,
    };
    saveFanwaiBook(book);
    return book;
}

// 给当前篇加新版本（重Roll）
export function addRerollVersion(
    book: FanwaiBook,
    title: string, epigraph: string, text: string,
    html?: string,
    format?: 'text' | 'html',
): FanwaiBook {
    const now = Date.now();
    const newVersion: FanwaiVersion = {
        id: 'v_' + now + '_' + Math.random().toString(36).slice(2, 5),
        title, epigraph, text,
        html, format,
        createdAt: now,
        origin: 'reroll',
    };
    const chapters = [...book.chapters];
    const cur = { ...chapters[book.currentChapter] };
    cur.versions = [...cur.versions, newVersion];
    cur.currentVersion = cur.versions.length - 1;
    chapters[book.currentChapter] = cur;
    const next: FanwaiBook = { ...book, chapters, updatedAt: now };
    saveFanwaiBook(next);
    return next;
}

// 加新篇（续写产生）
export function addContinueChapter(
    book: FanwaiBook,
    title: string, epigraph: string, text: string,
    direction?: string,
    html?: string,
    format?: 'text' | 'html',
): FanwaiBook {
    const now = Date.now();
    const newVersion: FanwaiVersion = {
        id: 'v_' + now,
        title, epigraph, text,
        html, format,
        createdAt: now,
        origin: 'continue',
        direction,
    };
    const newChapter: FanwaiChapter = {
        id: 'ch_' + now,
        versions: [newVersion],
        currentVersion: 0,
    };
    const next: FanwaiBook = {
        ...book,
        chapters: [...book.chapters, newChapter],
        currentChapter: book.chapters.length,
        updatedAt: now,
    };
    saveFanwaiBook(next);
    return next;
}

// 版本切换
export function switchVersion(book: FanwaiBook, delta: 1 | -1): FanwaiBook {
    const chapters = [...book.chapters];
    const cur = { ...chapters[book.currentChapter] };
    const next = cur.currentVersion + delta;
    if (next < 0 || next >= cur.versions.length) return book;
    cur.currentVersion = next;
    chapters[book.currentChapter] = cur;
    const nextBook: FanwaiBook = { ...book, chapters, updatedAt: Date.now() };
    saveFanwaiBook(nextBook);
    return nextBook;
}

// 篇切换
export function switchChapter(book: FanwaiBook, delta: 1 | -1): FanwaiBook {
    const next = book.currentChapter + delta;
    if (next < 0 || next >= book.chapters.length) return book;
    const nextBook: FanwaiBook = { ...book, currentChapter: next, updatedAt: Date.now() };
    saveFanwaiBook(nextBook);
    return nextBook;
}

export function getCurrentVersion(book: any): any {
 if (!book) return null;

 // 新版：chapters/currentChapter
 if (Array.isArray(book.chapters)) {
 const ch = book.chapters[book.currentChapter ?? 0];
 if (!ch || !Array.isArray(ch.versions)) return null;
 return ch.versions[ch.currentVersion ?? 0] || null;
 }

 // 旧版：versions/currentVersion
 if (Array.isArray(book.versions)) {
 return book.versions[book.currentVersion ?? 0] || null;
 }

 return null;
}

// ─── 谈心（保持不变） ───

export function getTanxinSessions(charId: string): TanxinSession[] {
    try {
        const raw = localStorage.getItem(TANXIN_KEY + charId);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list.sort((a, b) => b.updatedAt - a.updatedAt) : [];
    } catch { return []; }
}

export function saveTanxinSession(s: TanxinSession): void {
    try {
        const list = getTanxinSessions(s.charId).filter(x => x.id !== s.id);
        list.push(s);
        localStorage.setItem(TANXIN_KEY + s.charId, JSON.stringify(list));
    } catch (e) { console.error('[典藏馆] 存谈心失败:', e); }
}

export function createTanxinSession(charId: string, firstUserText: string): TanxinSession {
    const now = Date.now();
    const s: TanxinSession = {
        id: 'tx_' + now + '_' + Math.random().toString(36).slice(2, 7),
        charId,
        title: firstUserText.slice(0, 16),
        turns: [{ role: 'user', text: firstUserText, at: now }],
        createdAt: now,
        updatedAt: now,
    };
    saveTanxinSession(s);
    return s;
}

export function appendTanxinTurn(s: TanxinSession, role: 'user' | 'char', text: string): TanxinSession {
    const next: TanxinSession = {
        ...s,
        turns: [...s.turns, { role, text, at: Date.now() }],
        updatedAt: Date.now(),
    };
    saveTanxinSession(next);
    return next;
}

// ─── 梗池 ───

const DEFAULT_GAGS = [
    '雨夜的一场误会',
    '他听见了你说的梦话',
    '一封没有寄出的信',
    '停电的那个晚上',
    '你发烧了，他守了一夜',
    '在旧书店偶然翻到他的名字',
    '他第一次叫你的小名',
    '争吵之后谁都没先说话',
];

export function getGagPool(): string[] {
    try {
        const raw = localStorage.getItem(GAGPOOL_KEY);
        const list = raw ? JSON.parse(raw) : null;
        if (Array.isArray(list) && list.length > 0) return list;
    } catch {}
    return [...DEFAULT_GAGS];
}

export function saveGagPool(list: string[]): void {
    try { localStorage.setItem(GAGPOOL_KEY, JSON.stringify(list)); } catch {}
}

export function addGag(gag: string): void {
    const list = getGagPool();
    if (!list.includes(gag)) { list.push(gag); saveGagPool(list); }
}

export function randomGag(): string {
    const list = getGagPool();
    return list[Math.floor(Math.random() * list.length)] || DEFAULT_GAGS[0];
}

export function getFanwaiStyleConfig(): FanwaiStyleConfig {
    try {
        const raw = localStorage.getItem(FANWAI_STYLE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            return {
                tone: parsed?.tone || 'restrained',
                flavors: Array.isArray(parsed?.flavors) ? parsed.flavors : [],
                distilledLabel: parsed?.distilledLabel || '',
                distilledPrompt: parsed?.distilledPrompt || '',
                adultTone: parsed?.adultTone === true,
            };
        }
    } catch {}
    return {
        tone: 'restrained',
        flavors: [],
        distilledLabel: '',
        distilledPrompt: '',
        adultTone: false,
    };
}

export function saveFanwaiStyleConfig(config: FanwaiStyleConfig): void {
    try {
        localStorage.setItem(FANWAI_STYLE_KEY, JSON.stringify(config));
    } catch {}
}

export function toggleFanwaiFavorite(book: FanwaiBook): FanwaiBook {
    const next: FanwaiBook = { ...book, favorited: !book.favorited, updatedAt: Date.now() };
    saveFanwaiBook(next);
    return next;
}

export function deleteFanwaiBook(charId: string, bookId: string): void {
    try {
        const list = getFanwaiBooks(charId).filter(b => b.id !== bookId);
        localStorage.setItem(FANWAI_KEY + charId, JSON.stringify(list));
    } catch (e) { console.error('[典藏馆] 删番外失败:', e); }
}

export function deleteTanxinSession(charId: string, sessionId: string): void {
    try {
        const list = getTanxinSessions(charId).filter(s => s.id !== sessionId);
        localStorage.setItem(TANXIN_KEY + charId, JSON.stringify(list));
    } catch (e) { console.error('[典藏馆] 删谈心失败:', e); }
}