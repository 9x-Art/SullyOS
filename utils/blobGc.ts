/**
 * 孤儿 Blob 引用面清单 —— 从上游 #986 空间管家摘取的最小版本。
 *
 * 上游 blobGc.ts(229行) 是孤儿 Blob GC 的完整入口，依赖 @rei-standard/blob-store SDK
 * + DB + maintenanceLock 一套机制。本地 fork 没有接入这套 GC，空间管家只用到：
 *   - REF_SOURCE_STORES：扫描图片时要遍历哪些表（纯常量，真实逻辑）
 *   - runBlobGc：清理收尾的孤儿回收（本地暂做 no-op，不影响主清理功能）
 * 若以后本地接入 blob-store SDK，再对齐上游完整实现。
 */

/** 可能含 blobref 令牌的持久化表 —— GC 和令牌合并共用的引用面清单。 */
export const REF_SOURCE_STORES = [
    'daily_schedule',
    'anniversaries',
    'life_records',
    'workout_routines',
    'characters',
    'messages',
    'cc_custom_parts',
    'songs',
    'gallery',
    'assets',
    'themes',
    'emojis',
    'user_profile',
    'social_posts',
    'groups',
    'character_groups',
    'story_theater_masks',
    'bank_data',
    'guidebook',
    'life_sim',
    'pixel_home_assets',
    'custom_stickers', // DIY 贴纸工坊（mediaRef 是 blobref 令牌；不登记会被空间管家漏统计/未来 GC 误删）
] as const;

/**
 * 孤儿 Blob 回收 —— 本地未接入 blob-store SDK，暂无操作（清理主流程不依赖它）。
 * 返回结构与上游一致，供空间管家判断"是否需等待 GC"。deleted=0 表示这批留给后续 GC。
 */
export async function runBlobGc(_opts?: { minAgeMs?: number }, _onlyIds?: ReadonlySet<string>): Promise<{ aborted: boolean; deleted: number }> {
    // no-op：本地 fork 没有 @rei-standard/blob-store GC 底座。
    return { aborted: false, deleted: 0 };
}
