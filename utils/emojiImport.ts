/**
 * 表情包多格式导入解析（2026-12-08）。
 * 支持：图片文件（png/jpg/gif/webp → processImage 转 dataURL）、
 *       txt 行清单、JSON 条目表、docx（抽文本后按行清单解析）。
 *
 * 与 sleepy page-stickers.js 对齐的要点：
 * - 行清单先用正则抓整条 URL 再切，别按冒号 split（否则 https: 被劈开）。
 * - 图片走 dataURL 存 Emoji.url（不新增 IndexedDB store，避免 DB_VERSION 迁移坑）。
 */
import type { Emoji } from '../types';
import { processImage } from './file';
import { readDocxAsText } from './worldbook';

export type ParsedEmoji = Pick<Emoji, 'name' | 'url'>;

const URL_RE = /https?:\/\/[^\s,，、；;]+/i;

const cleanName = (raw: string): string => String(raw || '')
    .replace(/^[-*\s]+|[-*\s]+$/g, '')
    .trim()
    .slice(0, 40);

/**
 * 行清单：兼容三种写法
 *   Name--URL        （SullyOS 原有格式）
 *   名称: URL / 名称：URL
 *   URL 名称         （sleepy 格式）
 * `#` / `//` 开头当注释跳过。
 */
export function parseEmojiLines(raw: string): ParsedEmoji[] {
    const out: ParsedEmoji[] = [];
    for (const line of String(raw || '').split(/\r?\n/)) {
        const text = line.trim();
        if (!text || text.startsWith('#') || text.startsWith('//')) continue;
        const found = text.match(URL_RE);
        if (!found || found.index === undefined) continue;
        const url = found[0].replace(/[),，。]+$/, '');
        let name = '';

        const dashIdx = text.indexOf('--');
        if (dashIdx > 0 && dashIdx < found.index) {
            name = text.slice(0, dashIdx);
        } else {
            const cnColon = text.indexOf('：');
            const enColon = text.indexOf(':');
            const colon = cnColon > 0 ? cnColon : (enColon > 0 && enColon < found.index ? enColon : -1);
            if (colon > 0 && colon < found.index) {
                name = text.slice(0, colon);
            } else {
                name = text.slice(0, found.index) || text.slice(found.index + found[0].length);
            }
        }
        name = cleanName(name) || cleanName(url.split('/').pop()?.split('?')[0] || '') || '表情';
        out.push({ name, url });
    }
    return out;
}

/**
 * JSON：认三种常见形态
 *   [{name,url}, ...] / {emojis|entries|stickers:[...]} / {"名字": "URL", ...}
 */
export function parseEmojiJson(raw: string): ParsedEmoji[] {
    let data: any;
    try { data = JSON.parse(String(raw || '')); } catch { return []; }

    const arr: any[] | null = Array.isArray(data)
        ? data
        : Array.isArray(data?.emojis) ? data.emojis
            : Array.isArray(data?.entries) ? data.entries
                : Array.isArray(data?.stickers) ? data.stickers
                    : null;

    if (arr) {
        return arr.map((x: any): ParsedEmoji | null => {
            const name = cleanName(x?.name || x?.title || x?.comment || '');
            const url = String(x?.url || x?.src || x?.content || '').trim();
            return name && url ? { name, url } : null;
        }).filter((x): x is ParsedEmoji => !!x);
    }

    if (data && typeof data === 'object') {
        return Object.entries(data)
            .filter(([, v]) => typeof v === 'string' && /^(https?:\/\/|data:image\/)/i.test(v))
            .map(([k, v]) => ({ name: cleanName(k), url: v as string }))
            .filter(x => !!x.name);
    }
    return [];
}

/** 按文件后缀分派文本类导入；图片返回空数组（走 importEmojiImages）。 */
export async function parseEmojiFile(file: File): Promise<ParsedEmoji[]> {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.json')) return parseEmojiJson(await file.text());
    if (lower.endsWith('.docx')) return parseEmojiLines(await readDocxAsText(await file.arrayBuffer()));
    if (/\.(txt|text)$/.test(lower)) return parseEmojiLines(await file.text());
    return [];
}

/**
 * 图片多选 → dataURL 条目。串行处理，避免一次 decode 多张大图把 WebView 内存撑爆。
 * GIF 由 processImage 内部跳过压缩，保住动图。
 */
export async function importEmojiImages(files: File[]): Promise<ParsedEmoji[]> {
    const out: ParsedEmoji[] = [];
    for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        try {
            const url = await processImage(file, { maxWidth: 512, quality: 0.85 });
            const name = cleanName(file.name.replace(/\.[^.]+$/, '')) || '表情';
            out.push({ name, url });
        } catch { /* 单张失败不影响其他张 */ }
    }
    return out;
}
