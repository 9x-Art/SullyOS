/**
 * 酒馆随机事件卡（2026-12-21）
 *
 * 前端本地随机：不依赖模型输出，也不消耗 token。楼层渲染时按「楼层 id」做确定性 hash，
 * 同一楼层永远抽到同一张（刷新不闪动），只有 reroll 换了楼层 id 才会换卡。
 *
 * 让位规则：会话启用了导入的酒馆预设，或有启用的正则脚本时，说明用户有自己的规则，
 * 内置随机卡完全让位（调用方 gate），不插进来打架。
 *
 * 纯文本 → React 渲染，无 HTML 注入面。
 */

import type { TavernEventCardMode } from '../types';

export type { TavernEventCardMode } from '../types';

export interface TavernEventCard {
    kind: 'mood' | 'event' | 'fortune' | 'encounter';
    label: string;
    text: string;
}

interface EventPool {
    kind: TavernEventCard['kind'];
    label: string;
    lines: string[];
}

/** 内置文案池：通用氛围/小事件，不绑具体角色，避免跟剧情人设冲突。 */
export const TAVERN_EVENT_POOL: EventPool[] = [
    {
        kind: 'mood',
        label: '此刻天气',
        lines: [
            '☀️ 阳光刚好，心事很轻。',
            '🌤️ 云层松松的，像没说完的话。',
            '🌧️ 窗外落着细雨，适合回想。',
            '🌙 夜色温柔，适合慢慢讲。',
            '❄️ 空气清冽，念头也跟着清亮。',
            '🌈 雨停了，天边挂着一截彩虹。',
        ],
    },
    {
        kind: 'event',
        label: '小事件',
        lines: [
            '📜 信箱里躺着一封没署名的信。',
            '🎵 街角有人弹着旧吉他。',
            '☕ 桌上的咖啡还冒着热气。',
            '🍃 风把书页翻到了某一章。',
            '🕯️ 停电的夜晚，烛火摇了摇。',
            '📷 旧相册滑落，停在那一页。',
        ],
    },
    {
        kind: 'fortune',
        label: '今日签',
        lines: [
            '🍀 今日宜：把没说的话说完。',
            '🎐 小吉 · 会有不期而遇的回应。',
            '🔮 运行平稳，宜按心意行事。',
            '🀄 宜静不宜动，等一句回音。',
            '⭐ 上上签 · 心想的事正在靠近。',
        ],
    },
    {
        kind: 'encounter',
        label: '路上偶遇',
        lines: [
            '🐈 一只橘猫蹭了蹭脚边。',
            '🌸 花摊最后一枝，正好是你喜欢的。',
            '🍂 银杏叶落在肩头，像谁轻轻拍了拍。',
            '🕊️ 广场的鸽子停在掌心。',
            '🎐 风铃响了一声，像是打了个招呼。',
        ],
    },
];

/** 各档触发概率（hash 落在 [0, rate) 才出卡）。 */
const MODE_RATE: Record<TavernEventCardMode, number> = {
    off: 0,
    rare: 0.15,
    normal: 0.35,
    often: 0.6,
};

/** 确定性字符串 hash（FNV-1a + murmur finalizer），返回 32 位无符号整数。
 *  末位字符变化也要能充分打散，否则同类 id（tv-floor-0/1/2…）低位会挤在一起。 */
export function hashFloorId(id: string): number {
    let h = 2166136261;
    for (let i = 0; i < id.length; i++) {
        h ^= id.charCodeAt(i);
        h = Math.imul(h, 16777619) >>> 0;
    }
    // avalanche：让高低位都均匀
    h ^= h >>> 16;
    h = Math.imul(h, 2246822507) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 3266489909) >>> 0;
    h ^= h >>> 16;
    return h >>> 0;
}

/**
 * 按楼层 id 抽一张随机事件卡。
 * @param floorId 楼层 id（同一 id 恒定；reroll 换 id 才换卡）
 * @param mode 档位，off 恒返回 null
 */
export function pickTavernEventCard(floorId: string, mode: TavernEventCardMode = 'normal'): TavernEventCard | null {
    const rate = MODE_RATE[mode] ?? MODE_RATE.normal;
    if (!floorId || rate <= 0) return null;
    const h = hashFloorId(floorId);
    // 低 16 位判触发，高 16 位选池/文案，两路独立避免相关
    const roll = (h & 0xffff) / 0x10000;
    if (roll >= rate) return null;
    const pool = TAVERN_EVENT_POOL[(h >>> 16) % TAVERN_EVENT_POOL.length];
    const line = pool.lines[(h >>> 24) % pool.lines.length];
    return { kind: pool.kind, label: pool.label, text: line };
}
