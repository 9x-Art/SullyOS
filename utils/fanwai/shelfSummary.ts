/**
 * 拾光书架的本地聚合（自 qs utils/letter/shelf 裁剪适配，2026-11-08）。
 *
 * 信件线（LetterRecord/collectedLetters）暂未移植——本地有自己的信箱 App。
 * 这里保持 CharShelfSummary 结构与上游一致（letters 恒为空数组）：
 * 来信卡在书架主页置灰占位，未来接入信件线时本文件补聚合即可，UI 零改动。
 */

import type { CharacterProfile, FanwaiStory } from '../../types';

/** 一个角色在拾光里的汇总（L1 角色卡 / L2 角色主页用）。 */
export interface CharShelfSummary {
    charId: string;
    charName: string;
    /** 角色头像（角色被删后为空，用首字母兜底）。 */
    avatar: string;
    /** 信件线未接入：恒为空数组（来信卡置灰占位）。宽松元素类型只用到 createdAt。 */
    letters: { createdAt?: number }[];
    stories: FanwaiStory[];
    /** 该角色最近一条收藏的时间，用于 L1 排序。 */
    latestAt: number;
}

/**
 * 按角色聚合番外（只返回**有番外**的角色；角色被删后用 charName 快照兜底显示）。
 */
export function buildShelfSummaries(characters: CharacterProfile[], stories: FanwaiStory[]): CharShelfSummary[] {
    const byChar = new Map<string, FanwaiStory[]>();
    for (const story of stories) {
        const list = byChar.get(story.charId) || [];
        list.push(story);
        byChar.set(story.charId, list);
    }
    const summaries: CharShelfSummary[] = [];
    for (const [charId, charStories] of byChar) {
        const sorted = charStories.slice().sort((a, b) => b.createdAt - a.createdAt);
        const live = characters.find(c => c.id === charId);
        summaries.push({
            charId,
            charName: sorted[0]?.charName || live?.name || '已删除的角色',
            avatar: live?.avatar || '',
            letters: [],
            stories: sorted,
            latestAt: sorted[0]?.createdAt || 0,
        });
    }
    return summaries.sort((a, b) => b.latestAt - a.latestAt);
}

export function shelfCountText(entry: CharShelfSummary): string {
    const parts: string[] = [];
    if (entry.letters.length > 0) parts.push(`${entry.letters.length} 封信`);
    if (entry.stories.length > 0) parts.push(`${entry.stories.length} 篇`);
    return parts.join(' · ') || '还没有内容';
}

/** 相对时间文案（拾光列表用）。 */
export function shelfDateText(ts: number): string {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) return '今天';
    const sameYear = d.getFullYear() === now.getFullYear();
    const md = `${d.getMonth() + 1}.${String(d.getDate()).padStart(2, '0')}`;
    return sameYear ? md : `${d.getFullYear()}.${md}`;
}
