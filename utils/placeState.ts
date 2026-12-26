/**
 * 地点追踪 —— 共用工具（2026-11-28）
 *
 * 目的：防止模型上一句说在家、下一句说在公司。
 * 做法：每轮提示词只告知「此刻在哪」这一个地点（不塞整份清单，
 *       塞多了模型反而更容易挑错一个说出来），切换那一轮额外补一句来处。
 *
 * 数据挂在 CharacterProfile.places / currentPlaceId / lastPlaceId，
 * 每个角色各自一套，随角色备份走，不建新 store、不动 DB_VERSION。
 *
 * 注入位置：调用方动态拼（chatPrompts 的 volatile / datePrompts 的 system），
 * 不走预设条目 —— 避免碰 promptAssembler 的 parity 冻结测试。
 */

import type { CharacterPlace, CharacterProfile } from '../types';

/** 生成地点 id，跟 stylePrefs 的 makeStylePrefId 同一套套路。 */
export function makePlaceId(): string {
    return `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** 按 id 找地点；名称比对一律 trim，大小写不敏感。 */
export function findPlaceById(char: CharacterProfile, id: string | undefined | null): CharacterPlace | null {
    if (!id) return null;
    return (char.places || []).find(p => p.id === id) || null;
}

/** 按名字找地点（trim + 全字符串匹配，不模糊——防 [[PLACE:家]] 误匹配「回家路上」）。 */
export function findPlaceByName(char: CharacterProfile, name: string | undefined | null): CharacterPlace | null {
    const key = (name || '').trim();
    if (!key) return null;
    return (char.places || []).find(p => p.name.trim() === key) || null;
}

/**
 * 角色报备切换地点：返回更新后的 places / currentPlaceId / lastPlaceId。
 * - 名字已在清单 → 直接切（没变化则返回原样）
 * - 名字不在清单 → 自动新建一条再切（用户选的「双轨」策略）
 */
export function switchPlace(
    char: CharacterProfile,
    placeName: string,
): { places: CharacterPlace[]; currentPlaceId: string; lastPlaceId?: string; placeChangedAt: number; place: CharacterPlace; from?: CharacterPlace; created: boolean } | null {
    const name = (placeName || '').trim();
    if (!name) return null;

    const places = [...(char.places || [])];
    const current = findPlaceById(char, char.currentPlaceId);
    if (current && current.name.trim() === name) return null; // 已经是当前地点，幂等

    let place = findPlaceByName(char, name);
    let created = false;
    if (!place) {
        place = { id: makePlaceId(), name };
        places.push(place);
        created = true;
    }

    return {
        places,
        currentPlaceId: place.id,
        lastPlaceId: current?.id,
        placeChangedAt: Date.now(),
        place,
        from: current || undefined,
        created,
    };
}

/**
 * 每轮注入的提示词块。只说当前地点，绝不带整份清单。
 * lastPlaceId 只在「刚切换」那一轮有值（切换后由调用方清掉），
 * 所以过渡句只出现一轮，不会让模型老惦记旧地点。
 */
export function buildPlaceBlock(char: CharacterProfile): string {
    const current = findPlaceById(char, char.currentPlaceId);
    if (!current) return '';

    const name = current.name.trim();
    const from = findPlaceById(char, char.lastPlaceId);
    // 过渡句只在切换后 10 分钟内出现——否则 lastPlaceId 不清理，模型会一直被提醒旧地点。
    const recentlySwitched = typeof char.placeChangedAt === 'number'
        && Date.now() - char.placeChangedAt < 10 * 60 * 1000;
    const transition = from && from.id !== current.id && recentlySwitched
        ? `\n你们刚从「${from.name.trim()}」来到这里，如果提到刚才的事，按这个过渡。`
        : '';

    return `\n\n【当前位置】你们此刻在「${name}」。自己对身处何地的描述必须与此一致，不要说在别的地方。${transition}\n如果你确实要换个地方，在回复末尾写 [[PLACE:新地点名]] 报备（界面会更新位置提示、也会落一张地点卡）。不确定是不是真的要换时就别写，别随手报备。`;
}
