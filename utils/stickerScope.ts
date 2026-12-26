/**
 * 贴纸归属三态工具（user / char / couple）。
 *
 * 背景：DIY 贴纸工坊生成期有 StickerTarget='char'|'user'|'both'，但老版本入库时被压扁成
 * `ownerCharId + global` 两个字段，导致「char 专属」和「二人专属」落库完全相同、无法区分。
 * 现在 CustomSticker 增加 `scope` 三态字段；本模块统一负责：
 *   1) 从新字段/旧字段推导归属（stickerScopeOf）——旧数据零迁移、读时兼容；
 *   2) 可见性判断（isStickerVisibleToChar）——等价旧 `global || ownerCharId===charId`；
 *   3) 归属中文标签（stickerScopeLabel）——写进 prompt，让角色知道表情是谁的。
 *
 * 纯函数、无 IO、无 React，便于单测与主聊/工坊/备份多处复用。
 */

import type { CustomSticker, StickerScope } from '../types';
import type { StickerTarget } from './stickerPresets';

// re-export 供消费方（visualIdentityContext 等）直接引用，避免各处去 types 里翻。
export type { StickerScope } from '../types';

/** 生成期 StickerTarget → 落库 scope。both → couple（二人专属）。 */
export const targetToScope = (target: StickerTarget): StickerScope =>
    target === 'user' ? 'user' : target === 'both' ? 'couple' : 'char';

/**
 * 推导一张贴纸的归属。新 scope 字段优先；旧数据（无 scope）按 global/ownerCharId 回退：
 *   - global=true（旧『通用/用户本人』）→ user，对所有角色可见；
 *   - global=false → char（绑 ownerCharId），二人专属在旧数据里无法区分，统一按 char。
 * 这样旧库不迁移也能保持原可见性，新库三态精确。
 */
export function stickerScopeOf(sticker: Pick<CustomSticker, 'scope' | 'global' | 'ownerCharId'>): StickerScope {
    if (sticker.scope === 'user' || sticker.scope === 'char' || sticker.scope === 'couple') return sticker.scope;
    // 旧数据：global=true=通用/用户本人 → user；global=false 一律按 char 专属处理（二人专属旧库无法区分）。
    // 注意 global=false 且 ownerCharId='' 是脏数据，也归 char —— 保持与旧可见性逻辑完全等价。
    return sticker.global === true ? 'user' : 'char';
}

/**
 * 某角色会话是否可见/可用这张贴纸。
 *   - user 专属：用户本人的表情，所有角色会话可见可用；
 *   - char / couple：仅绑定角色（ownerCharId）的会话可见可用。
 * 与旧逻辑 `global === true || ownerCharId === charId` 完全等价（见 stickerScope.test.ts）。
 */
export function isStickerVisibleToChar(
    sticker: Pick<CustomSticker, 'scope' | 'global' | 'ownerCharId'>,
    charId: string,
): boolean {
    const scope = stickerScopeOf(sticker);
    if (scope === 'user') return true;
    // 不加 !!charId 守卫：旧逻辑 `global || ownerCharId === charId` 在 charId='' 且 ownerCharId='' 时为真，
    // 这里保持一致（脏数据行为对齐），避免 getCustomStickersForChar('') 的可见集合发生回归。
    return sticker.ownerCharId === charId;
}

/** 归属中文标签，用于 prompt 告诉角色这条表情「是谁的」。 */
export function stickerScopeLabel(scope: StickerScope): string {
    switch (scope) {
        case 'user': return '用户本人的专属表情';
        case 'char': return '你自己的专属表情';
        case 'couple': return '你和用户的二人专属表情';
    }
}

/** 给 prompt 用的一句话归属说明（带角色名）。 */
export function stickerScopeHint(sticker: Pick<CustomSticker, 'scope' | 'global' | 'ownerCharId'>, charName: string): string {
    const scope = stickerScopeOf(sticker);
    if (scope === 'char') return `${charName}的专属表情`;
    if (scope === 'couple') return `${charName}和用户的二人专属表情`;
    return '用户的专属表情';
}

/** prompt / 视觉标签里给贴纸名加的归属前缀，让同名贴纸（如 user 与 char 都有「早安」）一眼可辨。 */
export const STICKER_SCOPE_PREFIX: Record<StickerScope, string> = {
    user: 'user-',
    char: 'char-',
    couple: '情侣-',
};

/** 给贴纸名拼上归属前缀（用于 prompt 展示、[[SEND_STICKER]] 名字、视觉标签）。不改库里的 name。 */
export function stickerScopedName(sticker: Pick<CustomSticker, 'scope' | 'global' | 'ownerCharId'> & { name?: string }, fallback = '表情'): string {
    const scope = stickerScopeOf(sticker);
    return `${STICKER_SCOPE_PREFIX[scope]}${sticker.name || fallback}`;
}

/** 从带前缀的名字解析「期望归属 + 裸名」；无前缀时 scope 为 null，保持旧匹配行为。 */
function parseScopedName(input: string): { scope: StickerScope | null; bare: string } {
    const text = String(input || '').trim();
    for (const scope of ['user', 'char', 'couple'] as const) {
        const prefix = STICKER_SCOPE_PREFIX[scope];
        if (text.toLowerCase().startsWith(prefix.toLowerCase())) {
            return { scope, bare: text.slice(prefix.length).trim() };
        }
    }
    return { scope: null, bare: text };
}

/**
 * char 想主动发一张贴纸时，按名字解析 + 归属权限判断。
 * 规则：user 专属（所有角色可用）/ char、couple 专属（仅 ownerCharId 匹配当前角色可用）。
 * 支持带归属前缀的名字（user- / char- / 情侣-）精确消歧：同名贴纸也能定位到正确归属；
 * 无前缀时保持旧行为（可见集合里精确名匹配，取第一张）。
 * 返回可落库的 { mediaRef, name, scope }，不可用时返回 null（模型写了没权限的名字 → 静默忽略，不落库）。
 */
export function resolveCharStickerForUse(
    stickers: ReadonlyArray<CustomSticker>,
    charId: string,
    name: string,
): { mediaRef: string; name: string; scope: StickerScope; emotion?: string } | null {
    const { scope: wantScope, bare } = parseScopedName(name);
    if (!bare) return null;
    const matches = stickers.filter(s =>
        (s.name === bare || s.name?.toLowerCase() === bare.toLowerCase())
        && isStickerVisibleToChar(s, charId)
        && (wantScope === null || stickerScopeOf(s) === wantScope),
    );
    const found = matches[0];
    if (!found) return null;
    return { mediaRef: found.mediaRef, name: found.name, scope: stickerScopeOf(found), emotion: found.emotion };
}
