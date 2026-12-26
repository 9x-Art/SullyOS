/**
 * DIY 贴纸工坊 —— P2 共享工具：断点恢复索引 + 批量导入解析 + 清理。
 *
 * 断点索引用 DB.saveAsset 固定 id 存 JSON（assets store 已在备份白名单，无需新增登记），
 * 整版 blob 走 blob_assets（putImageBlob），索引只记重建流程态所需字段。
 * 蓝图：D:/projects/sleepy/page-collection.js skSheetIndex* / page-stickers.js parseLines。
 */

import { DB } from './db';
import { putImageBlob, getBlobForRef, deleteBlobRef } from './blobRef';
import { SK_PRESETS, type StickerTarget, type StickerMode, type StickerGender } from './stickerPresets';

// ───────────────────────── 断点恢复索引 ─────────────────────────

const SHEET_INDEX_ASSET_ID = 'diy_sticker_sheets_index';
const SHEET_INDEX_MAX = 8;

/** 一条断点记录：整版 blob 的 blobref + 重建流程态所需的全部字段。 */
export interface SheetIndexEntry {
    id: string;
    /** 整版原图的 blobref 令牌（putImageBlob 生成） */
    sheetRef: string;
    at: number;
    target: StickerTarget;
    mode: StickerMode;
    genderPick: StickerGender | null;
    customPicks: (number | null)[];
    customLines: string[];
    /** 主角角色 id（身份竞态守卫用：身份变了不恢复） */
    ownerCharId: string;
}

async function readSheetIndex(): Promise<SheetIndexEntry[]> {
    try {
        const raw = await DB.getAsset(SHEET_INDEX_ASSET_ID);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed as SheetIndexEntry[] : [];
    } catch {
        return [];
    }
}

async function writeSheetIndex(list: SheetIndexEntry[]): Promise<void> {
    try {
        await DB.saveAsset(SHEET_INDEX_ASSET_ID, JSON.stringify(list.slice(0, SHEET_INDEX_MAX)));
    } catch (e) {
        console.warn('[贴纸工坊] 断点索引写入失败（不影响生成）', e);
    }
}

/** 生成整版成功后登记断点：整版 blob 存库 + 索引记流程态。返回索引条目。 */
export async function rememberSheet(params: {
    blob: Blob;
    target: StickerTarget;
    mode: StickerMode;
    genderPick: StickerGender | null;
    customPicks: (number | null)[];
    customLines: string[];
    ownerCharId: string;
}): Promise<SheetIndexEntry> {
    const sheetRef = await putImageBlob(params.blob);
    const entry: SheetIndexEntry = {
        id: `shx_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        sheetRef,
        at: Date.now(),
        target: params.target,
        mode: params.mode,
        genderPick: params.genderPick,
        customPicks: [...params.customPicks],
        customLines: [...params.customLines],
        ownerCharId: params.ownerCharId,
    };
    const list = await readSheetIndex();
    list.unshift(entry);
    // 淘汰超限索引时顺手回收其整版 blob（超限的不再需要恢复）
    const kept = list.slice(0, SHEET_INDEX_MAX);
    const dropped = list.slice(SHEET_INDEX_MAX);
    await writeSheetIndex(kept);
    for (const d of dropped) void deleteBlobRef(d.sheetRef);
    return entry;
}

/** 取最新一条可恢复的整版（按 ownerCharId 过滤，身份变了不提示恢复）。 */
export async function getLatestRecoverableSheet(ownerCharId: string): Promise<SheetIndexEntry | null> {
    const list = await readSheetIndex();
    const hit = list.find(e => e.ownerCharId === ownerCharId);
    if (!hit) return null;
    const blob = await getBlobForRef(hit.sheetRef);
    if (!blob) {
        // 整版图已丢 → 清掉这条死索引
        await forgetSheet(hit.sheetRef);
        return null;
    }
    return hit;
}

/** 读整版 blob（恢复时用）。 */
export async function getSheetBlob(entry: SheetIndexEntry): Promise<Blob | null> {
    return getBlobForRef(entry.sheetRef);
}

/** 按 sheetRef 清索引（不删 blob，由调用方决定是否回收）。 */
export async function forgetSheet(sheetRef: string): Promise<void> {
    const list = await readSheetIndex();
    const next = list.filter(e => e.sheetRef !== sheetRef);
    if (next.length !== list.length) await writeSheetIndex(next);
}

/** 清索引并回收整版 blob（整版删除时用）。 */
export async function forgetSheetAndBlob(sheetRef: string): Promise<void> {
    await forgetSheet(sheetRef);
    await deleteBlobRef(sheetRef);
}

// ───────────────────────── 批量导入解析 ─────────────────────────

export interface ParsedStickerItem {
    name: string;
    url: string;
}

export interface ParseLinesResult {
    items: ParsedStickerItem[];
    /** 无法识别的行（原样返回，供 UI 提示） */
    bad: string[];
}

/** 名字清洗：去掉首尾冒号/顿号/逗号/横线和多余空白。 */
function cleanName(s: string): string {
    return s.replace(/^[\s：:、，,\-–—]+|[\s：:、，,\-–—]+$/g, '').replace(/\s+/g, ' ').trim();
}

/** 网址兜底名：去 query/hash、去扩展名、截 12 字。 */
function nameFromUrl(url: string): string {
    try {
        const u = new URL(url);
        const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '') || u.hostname;
        return (last.replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 12) || '表情');
    } catch {
        return '表情';
    }
}

/**
 * 批量导入三种语法解析（逐字移植 sleepy parseLines 的顺序纪律）：
 *   `解释：URL` / `解释:URL` / `URL 解释`
 * ⚠️ 必须先用正则把网址整条抓出来，再处理剩下的；不能按冒号切——
 *    网址自带 `https:` 的冒号，按冒号切会劈成两边都不像网址的碎片。
 * 注释行（# / // 开头）与空行跳过；无法识别的行进 bad[]。
 */
export function parseStickerLines(text: string): ParseLinesResult {
    const items: ParsedStickerItem[] = [];
    const bad: string[] = [];
    String(text || '').split(/\r?\n/).forEach(raw => {
        const line = String(raw).trim();
        if (!line) return;
        if (line.charAt(0) === '#' || line.slice(0, 2) === '//') return;

        // ① 首选：整条带协议的网址（URL 在前在后都认）
        const m = /https?:\/\/[^\s]+/i.exec(line);
        if (m) {
            const url = m[0];
            const rest = line.slice(0, m.index) + ' ' + line.slice(m.index + url.length);
            items.push({ url, name: cleanName(rest) || nameFromUrl(url) });
            return;
        }

        // ② 没写协议：找「长得像域名开头」的 token
        const parts = line.split(/\s+/);
        const at = parts.findIndex(p => /^[\w.-]+\.[a-z]{2,}\//i.test(p));
        if (at >= 0) {
            const url2 = parts[at];
            const name2 = parts.filter((_, k) => k !== at).join(' ');
            items.push({ url: url2, name: cleanName(name2) || nameFromUrl(url2) });
            return;
        }

        // ③ 兜底：「解释:网址」，网址只要带斜杠就收
        const c = /^([\s\S]*?)[：:]([\s\S]*)$/.exec(line);
        if (c) {
            const tail = c[2]!.trim().split(/\s+/)[0] || '';
            if (/\//.test(tail)) {
                items.push({ url: tail, name: cleanName(c[1]!) || nameFromUrl(tail) });
                return;
            }
        }
        bad.push(line);
    });
    return { items, bad };
}

/** 文件名猜分组名（"小熊.txt" → "小熊"）。 */
export function groupFromFileName(fileName: string): string {
    return (fileName || '').replace(/\.[^.]+$/, '').trim().slice(0, 20) || '批量导入';
}

// ───────────────────────── 数量/体积上限与清理 ─────────────────────────

export const STICKER_COUNT_LIMIT = 300;
export const STICKER_BLOB_BYTES_LIMIT = 8 * 1024 * 1024; // 单张贴纸 8MB 上限

export interface StickerUsage {
    count: number;
    totalBytes: number;
    overCount: boolean;
    overBytes: boolean;
}

/** 估算当前贴纸占用（数量 + blob 字节数），供工坊提示清理。 */
export async function getStickerUsage(): Promise<StickerUsage> {
    const all = await DB.getAllCustomStickers();
    let totalBytes = 0;
    for (const s of all) {
        const blob = await getBlobForRef(s.mediaRef);
        totalBytes += blob?.size || 0;
    }
    return {
        count: all.length,
        totalBytes,
        overCount: all.length > STICKER_COUNT_LIMIT,
        overBytes: totalBytes > STICKER_BLOB_BYTES_LIMIT,
    };
}

/** 删除单张贴纸及其 blob（best-effort）。 */
export async function deleteStickerWithBlob(id: string, mediaRef: string): Promise<void> {
    await DB.deleteCustomSticker(id);
    await deleteBlobRef(mediaRef);
}
