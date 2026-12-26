// 数据库「紧急抢救导出」（移植自上游 #912，按本地备份层重写）。
//
// 针对断电 / LevelDB 文件缺失导致部分 IndexedDB 记录抛 NotReadableError、或个别表整页
// 游标读不动的场景：
//  1. 正常页继续走 backupPageReader 的高速分页游标；
//  2. 某页读取报错 → 退回 openKeyCursor（只扫键索引，不触碰外部大文件）+ 逐键独立只读
//     事务 get(key)，把完好的记录逐条救出，只跳过物理丢失的那几条；
//  3. characters 表里的坏记录 → 用同编号占位角色壳顶上（尽力从幸存的周边表捞回名字），
//     保证聊天记录 / 记忆宫殿恢复后仍挂在原角色名下。
//
// 产出 = 本地 v3 标准备份 zip（manifest.json + stores/* 分片）：Settings 里正常的
// 「导入备份」可以直接恢复，不需要任何专用导入器。与 exportSystem 的差异只有两点：
//  · 逐条容错：坏记录跳过并写进「抢救导出报告.txt」，绝不因为一条坏数据中止整个包；
//  · 不做 data:→assets 抽取（那是省体积的去重优化）：data URL 原样留在 JSON（v1 语义，
//    importFullData 一直支持），blobref 令牌仍走 blobs/* 二进制旁路。
//
// 本文件刻意不 import utils/db.ts —— 故障场景下 DB 模块的常驻连接本身就是故障源，
// 全部读取都走这里自己的「不带版本号只读打开」。

import type { CharacterProfile } from '../types';
import { isLargeValueReadError } from './indexedDbRead';
import { approxRecordBytes, readStorePage, type StorePage } from './backupPageReader';
import { writeV2Backup, type ZipFileWriter } from './backupFormat';
import { collectBlobRefs, writeBlobsToZip } from './backupBlobs';
import { BLOBREF_PREFIX, isBlobRef } from './blobRef';
import { encodeVectorsForBackup } from './memoryPalace/db';
import { listUserSpaces, spaceDatabaseName, SESSION_SPACE_ID, type UserSpace } from './userSpaces';

// ---------------------------------------------------------------------------
// 公共类型
// ---------------------------------------------------------------------------

export interface RescueSkippedRecord {
    store: string;
    key: string;
    error: string;
}

export interface RescueCharacterRecovery {
    charId: string;
    name: string;
    mode: 'placeholder';
}

export interface DatabaseRescueResult {
    blob: Blob;
    fileName: string;
    placeholderCharacters: RescueCharacterRecovery[];
    skippedRecords: RescueSkippedRecord[];
    unreadableBlobIds: string[];
    failedSections: string[];
    summaryText: string;
    reportText: string;
}

// ---------------------------------------------------------------------------
// store → backupData 字段映射（与 OSContext.exportSystem 的 switch 完全对齐，
// 导入端 importFullData 按 data.<field> 读，键名错一个字段就等于丢一整张表）
// ---------------------------------------------------------------------------

/** 普通数组 store：rescue 里逐条救出后按这个映射挂到 backupData。 */
export const RESCUE_STORE_FIELDS: Readonly<Record<string, string>> = {
    characters: 'characters',
    character_groups: 'characterGroups',
    messages: 'messages',
    themes: 'customThemes',
    emojis: 'savedEmojis',
    emoji_categories: 'emojiCategories',
    gallery: 'galleryImages',
    diaries: 'diaries',
    tasks: 'tasks',
    anniversaries: 'anniversaries',
    room_todos: 'roomTodos',
    room_notes: 'roomNotes',
    groups: 'groups',
    journal_stickers: 'savedJournalStickers',
    social_posts: 'socialPosts',
    courses: 'courses',
    games: 'games',
    worldbooks: 'worldbooks',
    story_theaters: 'storyTheaters',
    story_theater_presets: 'storyTheaterPresets',
    story_theater_masks: 'storyTheaterMasks',
    bank_transactions: 'bankTransactions',
    xhs_activities: 'xhsActivities',
    xhs_stock: 'xhsStockImages',
    quizzes: 'quizSessions',
    scheduled_messages: 'scheduledMessages',
    handbook: 'handbooks',
    trackers: 'trackers',
    tracker_entries: 'trackerEntries',
    hotnews_snapshots: 'hotNewsSnapshots',
    memory_nodes: 'memoryNodes',
    memory_links: 'memoryLinks',
    topic_boxes: 'topicBoxes',
    anticipations: 'anticipations',
    event_boxes: 'eventBoxes',
    room_plates: 'roomPlates',
    digest_reports: 'digestReports',
    daily_schedule: 'dailySchedules',
    memory_batches: 'memoryBatches',
    vr_novels: 'vrNovels',
    vr_annotations: 'vrAnnotations',
    cc_custom_parts: 'customCreatorParts',
    vr_letters: 'vrLetters',
    vr_settings: 'vrSettings',
    vr_scripts: 'vrScripts',
    vr_plays: 'vrStagedPlays',
    vr_presets: 'vrPresets',
    life_records: 'lifeRecords',
    med_plans: 'medPlans',
    life_record_settings: 'lifeRecordSettings',
    assets: 'assets',
    custom_stickers: 'customStickers',
    // 补漏 store：普通导出与急救导出都要带上，否则「急救包」也不完整
    fanwai_stories: 'fanwaiStories',
    slang_dict: 'slangDict',
    couple_spaces: 'coupleSpaces',
    wj_works: 'wjWorks',
    date_photos: 'datePhotos',
    pixel_home_assets: 'pixelHomeAssets',
    tavern_sessions: 'tavernSessions',
    tavern_messages: 'tavernMessages',
};

/** 特殊形状 store（单对象 / 组装）：不在 RESCUE_STORE_FIELDS 里，走各自分支。 */
export const SPECIAL_STORES = new Set(['user_profile', 'bank_data', 'vr_music', 'vr_guestbook', 'memory_vectors']);

// ---------------------------------------------------------------------------
// 底层只读工具（全部容错，绝不抛出导致整个导出中止）
// ---------------------------------------------------------------------------

function formatErrorBrief(error: unknown): string {
    if (!error) return '未知读取错误';
    if (typeof error === 'string') return error.slice(0, 160);
    const rec = error as { name?: unknown; message?: unknown };
    const name = typeof rec.name === 'string' && rec.name ? rec.name : 'Error';
    const msg = typeof rec.message === 'string' && rec.message ? rec.message : '';
    return (msg ? `${name}: ${msg}` : name).slice(0, 200);
}

/** 不带版本号只读打开已存在的数据库：不触发升级事务、不凭空新建空库。 */
export function openExistingDatabaseRaw(dbName: string, timeoutMs = 10_000): Promise<IDBDatabase | null> {
    return new Promise(resolve => {
        if (typeof indexedDB === 'undefined') { resolve(null); return; }
        let settled = false;
        let created = false;
        const finish = (db: IDBDatabase | null) => {
            if (settled) { try { db?.close(); } catch { /* ignore */ } return; }
            settled = true;
            clearTimeout(timer);
            resolve(db);
        };
        const timer = setTimeout(() => finish(null), timeoutMs);
        let req: IDBOpenDBRequest;
        try {
            req = indexedDB.open(dbName);
        } catch {
            finish(null);
            return;
        }
        req.onupgradeneeded = () => {
            created = true;
            try { req.transaction?.abort(); } catch { /* ignore */ }
        };
        req.onsuccess = () => {
            const db = req.result;
            if (created) {
                db.close();
                try { indexedDB.deleteDatabase(dbName); } catch { /* ignore */ }
                finish(null);
                return;
            }
            finish(db);
        };
        req.onerror = () => finish(null);
        req.onblocked = () => finish(null);
    });
}

/** 单条读取（新只读事务）。大值读取失败往往是暂时的，重试一次仍失败才放弃。 */
function readSingleRecordIsolated(db: IDBDatabase, table: string, key: IDBValidKey, isRetry = false): Promise<{ ok: true; value: any } | { ok: false; error: unknown }> {
    return new Promise(resolve => {
        try {
            const tx = db.transaction(table, 'readonly');
            const req = tx.objectStore(table).get(key);
            req.onsuccess = () => resolve({ ok: true, value: req.result });
            req.onerror = event => {
                event.preventDefault();
                const err = req.error;
                // 大值错误在新事务里重试一次（上游 3e2b79265：可能是暂时的，别急着跳过用户数据）
                if (!isRetry && isLargeValueReadError(err)) {
                    void readSingleRecordIsolated(db, table, key, true).then(resolve);
                    return;
                }
                resolve({ ok: false, error: err });
            };
            tx.onabort = () => {
                if (!isRetry && isLargeValueReadError(tx.error)) {
                    void readSingleRecordIsolated(db, table, key, true).then(resolve);
                    return;
                }
                resolve({ ok: false, error: tx.error || req.error });
            };
        } catch (error) {
            resolve({ ok: false, error });
        }
    });
}

function readNextPrimaryKeys(db: IDBDatabase, table: string, after: IDBValidKey | undefined, limit: number): Promise<{ keys: IDBValidKey[]; done: boolean }> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(table, 'readonly');
        const range = after === undefined ? undefined : IDBKeyRange.lowerBound(after, true);
        const req = tx.objectStore(table).openKeyCursor(range);
        const keys: IDBValidKey[] = [];
        let done = false;
        req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) { done = true; return; }
            keys.push(cursor.primaryKey);
            if (keys.length >= limit) return;
            cursor.continue();
        };
        tx.oncomplete = () => resolve({ keys, done });
        tx.onerror = tx.onabort = () => reject(tx.error || req.error || new Error(`无法读取 ${table} 的主键索引`));
    });
}

const KEY_BATCH_LIMIT = 200;

/**
 * 抢救式读一整张表：先走整页快路径；某页失败就切「键索引 + 逐键隔离读」，
 * 完好的记录照常吐给 visit，坏记录记进 skippedRecords。任何一步失败都不抛出。
 */
export async function readStoreResilient(
    db: IDBDatabase,
    table: string,
    visit: (rows: any[]) => Promise<void> | void,
    onSkipped: (key: string, error: unknown) => void,
): Promise<void> {
    let after: IDBValidKey | undefined;
    for (;;) {
        let page: StorePage | null = null;
        try {
            page = await readStorePage(db, table, after);
            if (!page.done && page.rows.length === 0) page = null;
        } catch {
            page = null;
        }
        if (page) {
            await visit(page.rows);
            if (page.done) return;
            after = page.lastKey;
            continue;
        }

        // 整页游标碰到坏记录：逐键隔离抢救这一段。
        let keyBatch: { keys: IDBValidKey[]; done: boolean };
        try {
            keyBatch = await readNextPrimaryKeys(db, table, after, KEY_BATCH_LIMIT);
        } catch {
            return; // 键索引也读不动：这张表剩下的部分只能放弃
        }
        if (!keyBatch.keys.length) return;

        let rows: any[] = [];
        for (const key of keyBatch.keys) {
            after = key;
            const single = await readSingleRecordIsolated(db, table, key);
            if (single.ok && single.value !== undefined) {
                rows.push(single.value);
                if (rows.length >= KEY_BATCH_LIMIT) { await visit(rows); rows = []; }
            } else if (!single.ok) {
                onSkipped(String(key), single.error);
            }
        }
        if (rows.length) await visit(rows);
        if (keyBatch.done) return;
    }
}

// ---------------------------------------------------------------------------
// 占位角色壳 + 周边表捞名字
// ---------------------------------------------------------------------------

export function buildPlaceholderCharacter(charId: string, hint?: { name?: string }): CharacterProfile {
    const shortId = charId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 8) || 'char';
    const name = hint?.name || (charId === 'preset-sully-v2' ? 'Sully' : `抢救恢复角色 (${shortId})`);
    // 本地没有 generateAvatar：用一张极小的内联 SVG 占位（首字母 + 圆底），importFullData 直接吃 data:。
    const initial = (name.trim()[0] || '?').toUpperCase();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#c4b5fd"/><text x="32" y="41" font-family="sans-serif" font-size="30" font-weight="bold" fill="#ffffff" text-anchor="middle">${initial.replace(/[<>&"]/g, '')}</text></svg>`;
    const avatar = hint?.name ? `data:image/svg+xml;utf8,${encodeURIComponent(svg)}` : '';
    return {
        id: charId,
        name,
        avatar,
        description: '原角色档案因设备断电或存储文件缺失无法读取，抢救导出时已按原编号保留占位档案；聊天记录与记忆均已挂回该角色名下，请在此补回人设。',
        systemPrompt: '',
        memories: [],
    } as CharacterProfile;
}

/** 从幸存的周边表里尽力捞回损坏角色的显示名，失败静默忽略。 */
async function collectBrokenCharacterHints(
    db: IDBDatabase,
    targetIds: ReadonlySet<string>,
): Promise<Map<string, { name?: string }>> {
    const hints = new Map<string, { name?: string }>();
    if (!targetIds.size) return hints;
    const note = (id: unknown, name?: unknown) => {
        if (typeof id !== 'string' || !targetIds.has(id)) return;
        if (!hints.get(id)?.name && typeof name === 'string' && name.trim()) hints.set(id, { name: name.trim() });
    };
    const scanBounded = (table: string, limit: number, inspect: (row: any) => void) => new Promise<void>(resolve => {
        if (!db.objectStoreNames.contains(table)) { resolve(); return; }
        try {
            const tx = db.transaction(table, 'readonly');
            const req = tx.objectStore(table).openCursor();
            let seen = 0;
            req.onsuccess = () => {
                const cursor = req.result;
                if (!cursor || seen >= limit) return;
                seen++;
                try { inspect(cursor.value); } catch { /* ignore */ }
                cursor.continue();
            };
            req.onerror = event => { event.preventDefault(); resolve(); };
            tx.oncomplete = tx.onabort = () => resolve();
        } catch { resolve(); }
    });
    await scanBounded('social_posts', 400, row => note(row?.authorId, row?.authorName));
    await scanBounded('handbook', 200, row => note(row?.charId, row?.charName));
    await scanBounded('diaries', 200, row => note(row?.charId, row?.charName));
    await scanBounded('story_theaters', 200, row => note(row?.charId, row?.charName));
    return hints;
}

// ---------------------------------------------------------------------------
// 空间发现
// ---------------------------------------------------------------------------

/** localStorage 目录 + 浏览器库名列表兜底（目录行丢了也能找到所有空间的库）。 */
export async function discoverSpaces(): Promise<UserSpace[]> {
    const byId = new Map<string, UserSpace>();
    try {
        for (const space of listUserSpaces()) {
            if (space?.id) byId.set(space.id, { id: space.id, name: space.name || space.id });
        }
    } catch { /* 目录行损坏不拦抢救 */ }
    if (!byId.has(SESSION_SPACE_ID)) byId.set(SESSION_SPACE_ID, { id: SESSION_SPACE_ID, name: '默认用户' });

    const anyIdb = typeof indexedDB !== 'undefined' ? (indexedDB as IDBFactory & { databases?: () => Promise<Array<{ name?: string }>> }) : undefined;
    if (typeof anyIdb?.databases === 'function') {
        try {
            for (const entry of await anyIdb.databases()) {
                const match = /^(?:AetherOS_Data|SullyOS_Collaboration)__(u_[a-zA-Z0-9_-]+)$/.exec(entry.name || '');
                if (match && !byId.has(match[1])) {
                    byId.set(match[1], { id: match[1], name: `恢复用户 (${match[1].slice(0, 8)})` });
                }
            }
        } catch { /* ignore */ }
    }
    return [...byId.values()];
}

// ---------------------------------------------------------------------------
// 报告
// ---------------------------------------------------------------------------

export function buildRescueReportText(input: {
    spaceName: string;
    placeholderCharacters: readonly RescueCharacterRecovery[];
    skippedRecords: readonly RescueSkippedRecord[];
    unreadableBlobIds: readonly string[];
    failedSections: readonly string[];
    otherSpaces: readonly string[];
}): string {
    const { spaceName, placeholderCharacters, skippedRecords, unreadableBlobIds, failedSections, otherSpaces } = input;
    const lines = [
        'SullyOS 数据库紧急抢救导出报告',
        `导出时间：${new Date().toISOString()}`,
        `导出空间：${spaceName}`,
        '',
        `因档案损坏自动生成同编号占位的角色：${placeholderCharacters.length} 个`,
        `因底层文件缺失/损坏跳过的表记录：${skippedRecords.length} 条`,
        `因底层文件缺失/损坏跳过的二进制素材：${unreadableBlobIds.length} 个`,
    ];
    if (otherSpaces.length) {
        lines.push('', `【本机还发现了其他用户空间的数据库（本次未包含，可在切换空间后再次抢救）】`);
        for (const name of otherSpaces) lines.push(`- ${name}`);
    }
    if (placeholderCharacters.length) {
        lines.push('', '【已生成同编号占位壳的角色（恢复后聊天记录与记忆仍归在其名下，请手动补回人设）】');
        for (const c of placeholderCharacters) lines.push(`- ${c.name} (${c.charId})`);
    }
    if (skippedRecords.length) {
        lines.push('', '【跳过的损坏记录明细（仅列出表名与键名，不含隐私正文）】');
        for (const r of skippedRecords.slice(0, 500)) lines.push(`- ${r.store} · 主键 ${r.key}：${r.error}`);
        if (skippedRecords.length > 500) lines.push(`- …（其余 ${skippedRecords.length - 500} 条见 diagnostics/rescue-report.json）`);
    }
    if (unreadableBlobIds.length) {
        lines.push('', '【跳过的不可读素材编号】');
        for (const id of unreadableBlobIds.slice(0, 200)) lines.push(`- ${id}`);
        if (unreadableBlobIds.length > 200) lines.push(`- …（其余 ${unreadableBlobIds.length - 200} 个见 diagnostics/rescue-report.json）`);
    }
    if (failedSections.length) {
        lines.push('', '【未能读取的区域】');
        for (const sec of failedSections) lines.push(`- ${sec}`);
    }
    return lines.join('\n');
}

export function buildSummaryBanner(input: {
    placeholderCount: number;
    skippedCount: number;
    unreadableBlobCount: number;
    failedCount: number;
}): string {
    const parts: string[] = ['已将本机可读取的全部存档打包成标准备份 zip，用「导入备份」即可恢复。'];
    if (input.placeholderCount > 0) {
        parts.push(`有 ${input.placeholderCount} 个角色档案已损坏，自动生成同编号占位档案，恢复后聊天记录与记忆仍归在该角色名下，补回人设即可继续对话。`);
    }
    const otherSkipped = Math.max(0, input.skippedCount - input.placeholderCount) + input.unreadableBlobCount;
    if (otherSkipped > 0) {
        parts.push(`另有 ${otherSkipped} 项已损坏无法读取的记录或素材被自动跳过（详见包内「抢救导出报告.txt」）。`);
    }
    if (input.failedCount > 0) {
        parts.push(`另有 ${input.failedCount} 个区域无法完整导出，请查看包内抢救报告。`);
    }
    return parts.join('');
}

// ---------------------------------------------------------------------------
// localStorage 类配置（与 exportSystem full 模式字段一致；不依赖 React state）
// ---------------------------------------------------------------------------

const ls = (key: string): string | undefined => {
    try { return localStorage.getItem(key) || undefined; } catch { return undefined; }
};
const lsJson = <T,>(key: string): T | undefined => {
    try { const s = localStorage.getItem(key); return s ? JSON.parse(s) as T : undefined; } catch { return undefined; }
};

/** 遍历 localStorage 收集按前缀归组的键值。 */
function collectPrefixed(prefixes: readonly string[]): Record<string, string> | undefined {
    try {
        const out: Record<string, string> = {};
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key) continue;
            if (prefixes.some(p => key.startsWith(p))) out[key] = localStorage.getItem(key) || '';
        }
        return Object.keys(out).length ? out : undefined;
    } catch { return undefined; }
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

/** 从本机原始 blob_assets 表（隔离事务）解析 blobref 令牌对应的 Blob。 */
function makeRescueGetBlob(db: IDBDatabase | null, onUnreadable: (id: string, error: unknown) => void): (token: string) => Promise<Blob | null> {
    return async (token: string) => {
        if (!isBlobRef(token)) return null;
        const id = token.slice(BLOBREF_PREFIX.length);
        if (!db || !db.objectStoreNames.contains('blob_assets')) return null;
        const result = await readSingleRecordIsolated(db, 'blob_assets', id);
        if (!result.ok) { onUnreadable(id, result.error); return null; }
        const row = result.value;
        return row?.blob || null;
    };
}

export async function exportDamagedDatabaseRescue(
    onProgress?: (text: string) => void,
): Promise<DatabaseRescueResult> {
    const skippedRecords: RescueSkippedRecord[] = [];
    const placeholderCharacters: RescueCharacterRecovery[] = [];
    const unreadableBlobIds: string[] = [];
    const failedSections: string[] = [];
    const openedDatabases: IDBDatabase[] = [];
    const openRaw = async (name: string) => {
        const db = await openExistingDatabaseRaw(name);
        if (db) openedDatabases.push(db);
        return db;
    };

    // 抢救当前会话所在空间（多空间各自一条 App 会话，恢复时也是逐空间导入）。
    const spaces = await discoverSpaces();
    const space = spaces.find(s => s.id === SESSION_SPACE_ID) || spaces[0];
    if (!space) throw new Error('未找到任何本地用户空间');
    const otherSpaces = spaces.filter(s => s.id !== space.id).map(s => s.name);

    onProgress?.(`正在打开 ${space.name} 的本地数据库…`);
    const db = await openRaw(spaceDatabaseName('AetherOS_Data', space.id));
    if (!db) throw new Error(`无法打开本地数据库 ${spaceDatabaseName('AetherOS_Data', space.id)}（底层存储目录可能已不可访问）`);

    const missingAssets = new Map<string, true>();
    const onUnreadableBlob = (id: string) => {
        if (!missingAssets.has(id)) { missingAssets.set(id, true); unreadableBlobIds.push(id); }
    };

    const backupData: Record<string, any> = { timestamp: Date.now(), version: 3 };

    // -- localStorage 类配置（full 模式全集，逐项容错）--
    onProgress?.('正在收集本机设置…');
    try {
        backupData.apiConfig = lsJson('os_api_config');
        backupData.apiPresets = lsJson('os_api_presets');
        backupData.availableModels = lsJson('os_available_models');
        backupData.realtimeConfig = lsJson('os_realtime_config');
        backupData.memoryPalaceConfig = lsJson('os_memory_palace_config');
        backupData.studyApiConfig = lsJson('study_api_config');
        backupData.studyTutorPresets = lsJson('study_tutor_presets');
        backupData.cloudBackupConfig = lsJson('os_cloud_backup_config');
        backupData.remoteVectorConfig = lsJson('os_remote_vector_config');
        backupData.instantPushConfig = lsJson('instant_push_config_v1');
        backupData.pushVapid = lsJson('push_vapid_v1');
        backupData.theme = lsJson('os_theme');
        backupData.socialAppData = {
            charHandles: lsJson('spark_char_handles') ?? {},
            userId: ls('spark_user_id'),
        };
        backupData.roomCustomAssets = lsJson('room_custom_assets_list') ?? [];
        backupData.memoryPalaceHighWaterMarks = collectPrefixed(['mp_lastMsgId_']);
        backupData.memoryPalaceFlags = collectPrefixed(['mp_personality_tried_', 'mp_first_archive_notice_']);
        backupData.chatTranslateSourceLang = ls('chat_translate_source_lang');
        backupData.chatTranslateTargetLang = ls('chat_translate_lang');
        backupData.chatTranslateEnabledByChar = mapPrefixedToBool('chat_translate_enabled_');
        backupData.chatTranslateSourceLangByChar = mapPrefixedStripped('chat_translate_source_lang_');
        backupData.chatTranslateTargetLangByChar = mapPrefixedStripped('chat_translate_lang_');
        backupData.chatArchivePrompts = lsJson('chat_archive_prompts');
        backupData.chatActiveArchivePromptId = ls('chat_active_archive_prompt_id');
        backupData.characterRefinePrompts = lsJson('character_refine_prompts');
        backupData.characterActiveRefinePromptId = ls('character_active_refine_prompt_id');
        backupData.scheduleAppTheme = ls('schedule_app_theme');
        backupData.handbookLifestreamDepth = ls('handbook_lifestream_depth');
        backupData.browserConfig = (() => {
            const braveKey = ls('browser_brave_key');
            const raw = ls('browser_use_real_search');
            if (!braveKey && raw === undefined) return undefined;
            return { braveKey, useRealSearch: raw === undefined ? undefined : raw === 'true' };
        })();
        backupData.bm25Mode = ls('bm25_mode');
        backupData.lastActiveCharId = ls('os_last_active_char_id');
        backupData.eventNotifFlags = collectPrefixed(['sullyos_']);
        backupData.dreamCollection = lsJson('os_dream_collection');
        backupData.gotchiAccentHue = ls('tama_accent_hue');
        const { exportPostOfficeLocal } = await import('./vrWorld/postOffice');
        const { exportSignalLocal } = await import('./vrWorld/signal');
        const { exportLuckinLocal } = await import('./luckinMcpClient');
        const { exportMcdLocal } = await import('./mcdMcpClient');
        const { exportMcpLocal } = await import('./mcpClient');
        const { exportCollectionHallLocal } = await import('./collectionStore');
        const { exportDesktopSkinLocal } = await import('./desktopSkinBackup');
        backupData.vrPostOffice = exportPostOfficeLocal();
        backupData.vrSignal = exportSignalLocal();
        backupData.luckinLocal = exportLuckinLocal();
        backupData.mcdLocal = exportMcdLocal();
        backupData.mcpLocal = exportMcpLocal();
        backupData.collectionHallLocal = exportCollectionHallLocal();
        backupData.desktopSkinLocal = await exportDesktopSkinLocal(true);
    } catch (error) {
        failedSections.push(`本机设置（${formatErrorBrief(error)}）`);
    }

    // -- social app 头像等资产（assets 表整体导出时会带走，这里只补 JSON 字段）--
    try {
        if (db.objectStoreNames.contains('assets')) {
            const profile = await readSingleRecordIsolated(db, 'assets', 'spark_social_profile');
            if (profile.ok && typeof profile.value?.data === 'string') {
                backupData.socialAppData = { ...(backupData.socialAppData || {}), userProfile: JSON.parse(profile.value.data) };
            }
            const bg = await readSingleRecordIsolated(db, 'assets', 'spark_user_bg');
            if (bg.ok && typeof bg.value?.data === 'string') {
                backupData.socialAppData = { ...(backupData.socialAppData || {}), userBg: bg.value.data };
            }
        }
    } catch (error) {
        failedSections.push(`社交资料（${formatErrorBrief(error)}）`);
    }

    // -- 逐 store 抢救 --
    const tableNames = Array.from(db.objectStoreNames).filter(name => name !== 'blob_assets' && name !== 'api_call_log');
    const vectorRows: Array<{ memoryId?: string; charId?: string; dimensions?: number; model?: string; vector?: unknown }> = [];
    let vectorStoreSeen = false;
    // 大表逐页 push 进本地数组，循环结束后一次性挂到 backupData：
    // 避免每页 [...prev, ...rows] 的 O(n²) 复制（messages 这类几万条的表会拖垮手机）。
    const collected: Record<string, any[]> = {};

    for (const store of tableNames) {
        if (!(store in RESCUE_STORE_FIELDS) && !SPECIAL_STORES.has(store)) continue;
        onProgress?.(`正在抢救 ${store}…`);
        const skipInStore: RescueSkippedRecord[] = [];
        try {
            await readStoreResilient(db, store, async rows => {
                if (store === 'memory_vectors') { vectorStoreSeen = true; vectorRows.push(...rows); return; }
                if (store === 'user_profile') { if (rows[0]) backupData.userProfile = rows[0]; return; }
                if (store === 'bank_data') {
                    const mainState = rows.find(d => d?.id === 'main_state');
                    const dollhouse = rows.find(d => d?.id === 'dollhouse_state');
                    if (mainState) backupData.bankState = { ...mainState, id: undefined };
                    if (dollhouse) backupData.bankDollhouse = dollhouse.data;
                    return;
                }
                if (store === 'vr_music') { backupData.vrMusicRoom = rows[0] || undefined; return; }
                if (store === 'vr_guestbook') { backupData.vrGuestbook = rows[0] || undefined; return; }
                const field = RESCUE_STORE_FIELDS[store];
                if (field) { (collected[field] ??= []).push(...rows); }
            }, (key, error) => {
                skipInStore.push({ store, key, error: formatErrorBrief(error) });
            });
        } catch (error) {
            failedSections.push(`${store}（${formatErrorBrief(error)}）`);
        }
        skippedRecords.push(...skipInStore);
        if (skipInStore.length && store === 'characters') {
            // 坏角色占位壳：主键从键索引已知（skipInStore 里有 key），补进 characters 数组尾部。
            try {
                const brokenIds = new Set(skipInStore.map(r => r.key));
                const rescuedIds = new Set((collected.characters)?.map(c => c.id) || []);
                const missingIds = [...brokenIds].filter(id => !rescuedIds.has(id));
                if (missingIds.length) {
                    const hints = await collectBrokenCharacterHints(db, new Set(missingIds));
                    const shells = missingIds.map(id => {
                        const shell = buildPlaceholderCharacter(id, hints.get(id));
                        placeholderCharacters.push({ charId: id, name: shell.name, mode: 'placeholder' });
                        return shell;
                    });
                    (collected.characters ??= []).push(...shells);
                }
            } catch { /* 占位壳失败只影响角色归属，不拦导出 */ }
        }
    }

    // 捞回的整表一次性挂上 backupData
    for (const [field, rows] of Object.entries(collected)) backupData[field] = rows;

    if (vectorStoreSeen) {
        onProgress?.('正在归一化记忆向量…');
        try {
            backupData.vectorsPayload = encodeVectorsForBackup(vectorRows);
        } catch (error) {
            failedSections.push(`memory_vectors（${formatErrorBrief(error)}）`);
        }
    }

// -- 打包准备（zip 先建好，协同工作资产直接落包）--
    onProgress?.('正在初始化打包引擎…');
    const JSZipCtor = (await import('jszip')).default;
    const zip = new JSZipCtor();

    // -- 协同工作（独立库，尽力而为）--
    try {
        onProgress?.('正在抢救协同工作数据…');
        const { CollaborationStore } = await import('../features/collaboration/store');
        const collab = await CollaborationStore.exportBackup(true, true);
        backupData.collaborationBackupVersion = 1;
        backupData.collaborationBackupMode = 'full';
        backupData.collaborationSessions = collab.sessions || [];
        backupData.collaborationMessages = collab.messages || [];
        backupData.collaborationCategories = collab.categories || [];
        backupData.collaborationSettings = collab.settings;
        backupData.collaborationAssetIndex = [];
        if (Array.isArray(collab.assets)) {
            const assetsFolder = zip.folder('collaboration/assets');
            for (let index = 0; index < collab.assets.length; index++) {
                const asset = collab.assets[index];
                const safeId = String(asset.id).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || `asset-${index}`;
                const path = `collaboration/assets/${String(index).padStart(5, '0')}-${safeId}.bin`;
                assetsFolder?.file(String(index).padStart(5, '0') + '-' + safeId + '.bin', new Uint8Array(await asset.blob.arrayBuffer()), { compression: 'STORE' });
                backupData.collaborationAssetIndex.push({ id: asset.id, path, mimeType: asset.blob.type || 'application/octet-stream', size: asset.blob.size, createdAt: asset.createdAt });
            }
        }
    } catch (error) {
        failedSections.push(`协同工作（${formatErrorBrief(error)}）`);
    }

    // -- 序列化（v3 分片格式，Settings「导入备份」可直接恢复）--
    const referencedBlobTokens = new Set<string>();
    const collectSerialized = (s: string) => collectBlobRefs(s, referencedBlobTokens);
    const vectors = (backupData.vectorsPayload as ReturnType<typeof encodeVectorsForBackup> | undefined);
    delete backupData.vectorsPayload;

    await writeV2Backup(zip as unknown as ZipFileWriter, backupData, {
        mode: 'full',
        createdAt: Date.now(),
        vectors,
        onYield: () => new Promise<void>(r => setTimeout(r, 0)),
        onSerialized: collectSerialized,
    });

    if (referencedBlobTokens.size > 0) {
        onProgress?.('正在打包图片二进制…');
        const rescueGetBlob = makeRescueGetBlob(db, id => onUnreadableBlob(id));
        const { missing } = await writeBlobsToZip(zip as unknown as ZipFileWriter, referencedBlobTokens, rescueGetBlob, {
            onYield: () => new Promise<void>(r => setTimeout(r, 0)),
        });
        for (const token of missing) onUnreadableBlob(token);
    }

    // -- 抢救报告 --
    const reportInput = {
        spaceName: space.name,
        placeholderCharacters,
        skippedRecords,
        unreadableBlobIds,
        failedSections,
        otherSpaces,
    };
    const reportText = buildRescueReportText(reportInput);
    zip.file('抢救导出报告.txt', reportText);
    zip.file('diagnostics/rescue-report.json', JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), ...reportInput }, null, 2));

    const blob = await zip.generateAsync({ type: 'blob', streamFiles: true, compression: 'DEFLATE', compressionOptions: { level: 6 } });
    for (const open of openedDatabases) { try { open.close(); } catch { /* ignore */ } }

    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    return {
        blob,
        fileName: `Sully_Rescue_Backup_${stamp}.zip`,
        placeholderCharacters,
        skippedRecords,
        unreadableBlobIds,
        failedSections,
        summaryText: buildSummaryBanner({
            placeholderCount: placeholderCharacters.length,
            skippedCount: skippedRecords.length,
            unreadableBlobCount: unreadableBlobIds.length,
            failedCount: failedSections.length,
        }),
        reportText,
    };
}

// -- localStorage 辅助 --
function mapPrefixedToBool(prefix: string): Record<string, boolean> | undefined {
    try {
        const out: Record<string, boolean> = {};
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || !key.startsWith(prefix)) continue;
            out[key.slice(prefix.length)] = localStorage.getItem(key) === 'true';
        }
        return Object.keys(out).length ? out : undefined;
    } catch { return undefined; }
}
function mapPrefixedStripped(prefix: string): Record<string, string> | undefined {
    try {
        const out: Record<string, string> = {};
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key || !key.startsWith(prefix)) continue;
            const value = localStorage.getItem(key);
            if (key.slice(prefix.length) && value) out[key.slice(prefix.length)] = value;
        }
        return Object.keys(out).length ? out : undefined;
    } catch { return undefined; }
}
