/**
 * 帷境 · 数据层与取材纪律（P0 地基）
 *
 * 移植自 sleepy《方案-帷境-v1》，地基换成 SullyOS：
 *  - 取景：选 char（ownerCharIds），不搬「岛 / 群岛 / 马甲 / 皮套」四元组。
 *  - 取材：四档授权映射到 SullyOS 现成记忆入口（记忆宫殿召回 / 常驻门牌 /
 *    今日状态块 / 关系网·生活支线·承诺），不新造检索。
 *
 * 三条红线（全部做成可测的纯函数，别只写在注释里）：
 *  1. 取材 ≠ 知情：读了记忆不代表角色知道这篇作品存在。
 *  2. 读过 ≠ 经历：共读批注是读后感，不是亲历。
 *  3. 定史只写结构化事实，绝不把正文写进角色记忆。
 */
import { openDB } from './db';
import type {
    CharacterProfile, WjAwareness, WjCanonEntry, WjMaterialScope, WjParagraph, WjTruthLevel, WjWork,
} from '../types';
import { getTodayInjectables, buildMaterialSummary } from './todayStateBlock';
import { getAccounts } from './relationshipAccounts';
import { getLifeThreads } from './lifeThreads';
import { getPromises } from './promiseEngine';
import { buildRoomPlatesInjection } from './memoryPalace/roomPlates';
import { buildMemoryContext } from './memoryPalace/buildMemoryContext';
import type { APIConfig, Message } from '../types';

// ── 数据层（复用 IndexedDB，store 名 wj_works，幂等建表见 db.ts） ──

const STORE_WJ_WORKS = 'wj_works';

export async function getWjWorks(): Promise<WjWork[]> {
    try {
        const db = await openDB();
        return await new Promise<WjWork[]>((resolve) => {
            const req = db.transaction(STORE_WJ_WORKS, 'readonly').objectStore(STORE_WJ_WORKS).getAll();
            req.onsuccess = () => resolve((req.result || []) as WjWork[]);
            req.onerror = () => resolve([]);
        });
    } catch { return []; }
}

export async function saveWjWork(work: WjWork): Promise<void> {
    const db = await openDB();
    const tx = db.transaction(STORE_WJ_WORKS, 'readwrite');
    tx.objectStore(STORE_WJ_WORKS).put({ ...work, updatedAt: Date.now() });
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || new Error('saveWjWork aborted'));
    });
}

export async function deleteWjWork(id: string): Promise<void> {
    const db = await openDB();
    const tx = db.transaction(STORE_WJ_WORKS, 'readwrite');
    tx.objectStore(STORE_WJ_WORKS).delete(id);
    return new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || new Error('deleteWjWork aborted'));
    });
}

/** 生成一个永不可变的 anchorId。展示用序号 (displayNo) 与它分开。 */
export function makeAnchorId(chapterOrder: number): string {
    return `p_${chapterOrder}_${Math.random().toString(36).slice(2, 10)}`;
}

// ── 三条红线的可执行版本 ──

/** 取材授权只决定模型能看到什么，绝不自动让角色知情。 */
export function materialDoesNotGrantAwareness(scope: WjMaterialScope, awareness: WjAwareness[]): boolean {
    const granted = scope !== 'none';
    if (!granted) return true;
    // 即使读了全部资料，除非用户显式分享，否则出场角色的 knowsWork 必须保持 false
    return awareness.every(a => !a.knowsWork || a.seenAnchorIds.length > 0);
}

/** 共读只记录「我们一起读过」这一现实事件，绝不把剧情写成亲历。 */
export function coReadFactOnly(workTitle: string, anchorId: string): string {
    return `一起读过《${workTitle}》的某一段（锚点 ${anchorId}）`;
}

/**
 * 定史：只把结构化事实落成候选，**绝不返回正文**。
 * 返回 null 表示这次提交不合法（空事实 / 找不到锚点 / 已审过）。
 */
export function buildCanonEntry(
    fact: string,
    chapterId: string,
    anchorId: string,
    paragraphs: WjParagraph[],
): WjCanonEntry | null {
    const trimmed = fact.trim();
    if (!trimmed) return null;
    if (!paragraphs.some(p => p.anchorId === anchorId && p.chapterId === chapterId)) return null;
    // 事实里不许夹带正文（防止调用方把整段剧情塞进来当"事实"）
    const leaked = paragraphs.some(p => p.text.length > 12 && trimmed.includes(p.text.slice(0, 12)));
    if (leaked) return null;
    return {
        id: `canon_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fact: trimmed,
        sourceChapterId: chapterId,
        sourceAnchorId: anchorId,
        review: 'pending',
        createdAt: Date.now(),
    };
}

/** 局部重写：原地改字，anchorId 必须保持不变。 */
export function rewriteParagraph(p: WjParagraph, newText: string): WjParagraph {
    return {
        ...p,
        anchorId: p.anchorId,
        text: newText,
        rewrites: [...(p.rewrites || []), { text: p.text, at: Date.now() }],
        status: 'done',
    };
}

// ── 取材：四档授权 → SullyOS 记忆入口 ──

export interface WjMaterialInput {
    char: CharacterProfile;
    scope: WjMaterialScope;
    userName: string;
    /** 选择性读取时用户勾的来源标签 */
    tags?: string[];
    query?: string;
    embedding?: { baseUrl: string; apiKey: string; model?: string };
}

export interface WjMaterialBundle {
    text: string;
    sources: string[];
}

const TAG_LABELS: Record<string, string> = {
    palace: '记忆宫殿召回',
    plates: '常驻门牌',
    today: '今日状态块',
    material: '关系网·生活支线·承诺',
};

/**
 * 按授权档位读记忆。返回可直接注入 prompt 的文本 + 来源标签（写进 work.materialSnapshot 留痕）。
 *  - none      → 什么都不读
 *  - persona   → 只读门牌（他对自己的认知、对你的了解）
 *  - selective → 按 tags 逐项读
 *  - world     → 全读
 * 任何一路失败都静默跳过，不阻塞开帷。
 */
export async function readWjMaterial(input: WjMaterialInput): Promise<WjMaterialBundle> {
    const { char, scope, userName, tags, query, embedding } = input;
    if (scope === 'none') return { text: '', sources: [] };
    const want = (tag: string) =>
        scope === 'world' || (scope === 'persona' && tag === 'plates') ||
        (scope === 'selective' && (tags || []).includes(tag));

    const parts: string[] = [];
    const sources: string[] = [];

    if (want('palace')) {
        try {
            const mem = await buildMemoryContext({
                charId: char.id,
                charName: char.name,
                enabled: char.memoryPalaceEnabled,
                charEmbeddingConfig: embedding as any,
                recentMessages: [] as Message[],
                queryHint: query || char.name,
                userName,
                entryPoint: 'weijing',
                includeRoomPlates: false,
                wrapHeader: false,
            });
            if (mem.context?.trim()) {
                parts.push(`【往事】\n${mem.context.trim()}`);
                sources.push(TAG_LABELS.palace);
            }
        } catch { /* noop */ }
    }
    if (want('plates')) {
        try {
            const plates = await buildRoomPlatesInjection(char.id, userName);
            if (plates?.trim()) {
                parts.push(`【一直记着的事】\n${plates.trim()}`);
                sources.push(TAG_LABELS.plates);
            }
        } catch { /* noop */ }
    }
    if (want('today')) {
        try {
            // 帷境走平行世界 / 别的时间节点，不该被现实日历（节日）串戏：关掉真实世界感知；
            // 也不注入帷境知情块与情侣空间块（取材是记忆素材，不是知情链路，避免循环读取）。
            const inj = await getTodayInjectables(char, undefined, undefined, { includeRealtimeWorld: false, includeWeijing: false, includeCoupleSpace: false });
            if (inj.todayStateText?.trim()) {
                parts.push(`【今天的状态】\n${inj.todayStateText.trim()}`);
                sources.push(TAG_LABELS.today);
            }
        } catch { /* noop */ }
    }
    if (want('material')) {
        try {
            const [accounts, threads, promises] = await Promise.all([
                getAccounts(char.id), getLifeThreads(char.id), getPromises(char.id),
            ]);
            const summary = buildMaterialSummary(accounts, threads, promises as any);
            if (summary?.trim()) {
                parts.push(`【身边的人和事】\n${summary.trim()}`);
                sources.push(TAG_LABELS.material);
            }
        } catch { /* noop */ }
    }
    return { text: parts.join('\n\n'), sources };
}

/** 开帷确认单里的边界说明（UI 复用，保证每层都写明「它不等于什么」）。 */
export function boundaryNotes(): Array<{ title: string; notEqual: string }> {
    return [
        { title: '创作取材', notEqual: '取材了 ≠ 他知道这篇作品' },
        { title: '人物知情', notEqual: '他读过 ≠ 他经历过' },
        { title: '现实写回', notEqual: '作品公开 ≠ 所有出场人物知情' },
    ];
}

// ── P1b：知情注入（读过 ≠ 经历，只注结构化事实，绝不注正文） ──

const WJ_TRUTH_FACT: Record<WjTruthLevel, string> = {
    undecided: '真实性未定',
    parallel: '一条与「现实」平行的世界线',
    canon_candidate: '正史候选',
    canon: '已认定为正史',
};

/**
 * 帷境知情块：拼给「知道这篇作品存在」的角色。
 * 只注入：作品存在 + 真实性 + 共读进度（结构化事实）+ 已审定的正史事实。
 * 绝不注入任何正文；共读只是「一起读过文字」这一现实事件。
 */
export async function buildWeijingAwarenessBlock(charId: string): Promise<string> {
    try {
        const works = await getWjWorks();
        const parts: string[] = [];
        for (const w of works) {
            const a = w.awareness.find((x) => x.charId === charId);
            if (!a?.knowsWork) continue;
            const coRead = a.seenAnchorIds.length
                ? `你们一起读过其中 ${a.seenAnchorIds.length} 个段落（共读只是「一起读过文字」这件事）`
                : '还没有和你共读过具体段落';
            const canonFacts = w.canonEntries
                .filter((e) => e.review === 'approved')
                .map((e) => e.fact);
            const canonLine = canonFacts.length ? `已被认定为正史的事实：${canonFacts.join('；')}。` : '';
            parts.push(
                `你知道一篇私密作品《${w.title || '未命名作品'}》——${WJ_TRUTH_FACT[w.truth]}。${coRead}。${canonLine}`,
            );
        }
        if (!parts.length) return '';
        return `【帷境知情】${parts.join(' ')}（读过 ≠ 经历过：除非事实被定为正史，作品情节对你只是「读过的故事」。不要背诵原文，以「读过它」的印象自然反应即可。）`;
    } catch { return ''; }
}
