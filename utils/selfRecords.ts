/**
 * 活人系统 · 角色自我记录引擎（从角色回复里沉淀「他自己的事」）
 *
 * 让角色更记得自己说过的话、自己的打算、值得纪念的日子：
 * - [[PROMISE:一句话]]          → 承诺/约定（角色认真答应的事），落 CharacterProfile.promises
 * - [[PLAN:一句话]]             → 角色自己的打算（想做的事/计划），同样落 promises（raisedBy:'char'）
 * - [[ANNIVERSARY:标题|YYYY-MM-DD]] → 值得纪念的日子（时光契约），落 DB anniversaries
 *
 * 模式完全照 [[MEMO]]（memoStorage.ts）：最源头同步剥离标签（防分块切断），
 * 落库用 fire-and-forget 异步后台写，不阻塞主回复。标签在气泡里不可见（下游 sanitize 兜底）。
 *
 * 来源纪律：只记录角色**真实说出口**的话（这里就是在角色回复里输出的标记），禁止凭空替他记。
 * 去重：承诺靠 addPromise 内置 dup 检查；纪念日按「标题+日期」去重。
 */
import { DB } from './db';
import { addPromise } from './promiseEngine';

// 兼容 [[PROMISE:...]] 与 [PROMISE:...]，兼容换行与空格；内容到第一个 | 为止（后续参数忽略）
// 大小写不敏感（模型可能输出小写）
const PROMISE_TAG_RE = /\[{1,2}(?:PROMISE|PLAN):([\s\S]+?)\]{1,2}/gi;
// [[ANNIVERSARY:标题|YYYY-MM-DD]]
const ANNIVERSARY_TAG_RE = /\[{1,2}ANNIVERSARY:([\s\S]+?)\|([\d]{4})-([\d]{2})-([\d]{2})\]{1,2}/gi;

function hasAnyTag(text: string): boolean {
    return /(?:PROMISE|PLAN|ANNIVERSARY):/i.test(text);
}

/**
 * 从角色回复里抽取承诺/打算/纪念日标记。
 * 同步返回剥掉标签后的干净文本（防分块切断，和 extractAndSaveMemos 一致）；
 * 落库用 fire-and-forget 后台写，不阻塞主回复。
 */
export function extractAndSaveSelfRecords(charId: string, text: string): string {
    if (!text || typeof text !== 'string' || !hasAnyTag(text)) return text;

    let cleanText = text;

    // 承诺 / 打算
    const promiseMatches = [...text.matchAll(PROMISE_TAG_RE)];
    for (const m of promiseMatches) {
        const fullTag = m[0];
        const title = m[1]?.trim();
        if (title) {
            // fire-and-forget，静默失败不阻塞主链路
            addPromise(charId, { title, raisedBy: 'char', weight: 0.6 }, 'reply')
                .then((r) => {
                    if (!r.ok) return;
                    // 派发事件，通知「最近」面板实时刷新
                    if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('sully_promise_updated', { detail: { charId } }));
                    }
                })
                .catch(() => {});
        }
        cleanText = cleanText.replace(fullTag, '');
    }

    // 纪念日
    const anniMatches = [...text.matchAll(ANNIVERSARY_TAG_RE)];
    for (const m of anniMatches) {
        const fullTag = m[0];
        const title = m[1]?.trim();
        const date = `${m[2]}-${m[3]}-${m[4]}`;
        if (title && date) {
            void (async () => {
                try {
                    // 去重：同一角色同一标题同一日期不重复记
                    const existing = await DB.getAllAnniversaries();
                    const dup = existing.some(
                        (a) => a.charId === charId && a.title === title && a.date === date,
                    );
                    if (dup) return;
                    await DB.saveAnniversary({
                        id: `anni-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        title,
                        date,
                        charId,
                    });
                    if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('sully_anniversary_updated', { detail: { charId } }));
                    }
                } catch {
                    // 静默降级
                }
            })();
        }
        cleanText = cleanText.replace(fullTag, '');
    }

    return cleanText.trim();
}
