/**
 * 角色视觉拓展（2026-12-16）：把「用户头像 / 双方最近表情包 / 角色头像」纳入角色视觉上下文。
 *
 * 设计要点：
 *  - 四类图全纳入：用户头像（perCharAvatars[charId] || avatar）、用户发的表情包、
 *    角色发的表情包（各取最近 3 张）、角色头像（CharacterProfile.avatar）。
 *  - 两者结合：主模型支持视觉时把真图以 image_url 直传；否则只带文字标签（纯文本模型不 400）。
 *  - 红线「换头像才算新」：用图片引用字符串（blobref token / data URL / http URL）做稳定指纹，
 *    和上次存的对比——没变就标「（持续）」不反复介绍，变了才标「（新换）」并更新指纹。
 *    同一张图无论编码/引用如何，只要引用串不变就当成同一张，符合用户「没真换就不算新」的要求。
 *  - 开关：userProfile.visualIdentityEnabled（默认 true，undefined 视同 true）。关掉返回空。
 *
 * 数据读 input 已有字段，同步无 IO；图片解析成 data URL 是 async（resolveRefToDataUrl）。
 */
import type { CharacterProfile, UserProfile, Emoji, Message } from '../types';
import { resolveRefToDataUrl, isImageValue } from './blobRef';
import { stickerNameFromUrl } from './messageFormat';
import { stickerScopeHint, stickerScopedName, type StickerScope } from './stickerScope';

const FP_KEY = (charId: string) => `os_visual_identity_fp_${charId}`;
const MAX_RECENT = 3;

export interface VisualIdentityImage {
    /** 给模型看的标签，例如「用户当前的头像」「用户刚发的表情包：笑哭」。 */
    label: string;
    /** 可直接放进 image_url 的 data URL（http(s) 原样返回）。 */
    url: string;
}

export interface VisualIdentityContext {
    /** 注入 stable 段的文字块（空串=无内容）。 */
    text: string;
    /** 主模型支持视觉时才 attach 的真图列表。 */
    images: VisualIdentityImage[];
    /** 本轮总指纹（图片引用串拼接），供调用方/测试读取。 */
    fingerprint: string;
}

const readLastFingerprint = (charId: string): string => {
    try { return localStorage.getItem(FP_KEY(charId)) || ''; } catch { return ''; }
};
const writeFingerprint = (charId: string, fp: string): void => {
    try { localStorage.setItem(FP_KEY(charId), fp); } catch { /* 存不下不影响本轮 */ }
};

/** 单张图转可用 data URL；失败返回 null（绝不让一张坏图拖垮整轮）。 */
const toUrl = async (value: string | undefined | null): Promise<string | null> => {
    if (!value || !isImageValue(value)) return null;
    try { return await resolveRefToDataUrl(value) || null; } catch { return null; }
};

/**
 * 采集角色本轮应看到的「身份视觉」上下文。
 * 纯函数式：不改 input，只读写自己的指纹 localStorage key。
 */
export async function buildVisualIdentityContext(input: {
    char: CharacterProfile;
    userProfile: UserProfile;
    emojis: Emoji[];
    historyMsgs: Message[];
}): Promise<VisualIdentityContext> {
    const empty: VisualIdentityContext = { text: '', images: [], fingerprint: '' };
    if (input.userProfile.visualIdentityEnabled === false) return empty;

    const { char, userProfile, emojis, historyMsgs } = input;

    // 用户头像：私聊按角色取专属头像，回落整体头像。
    const userAvatarRef = userProfile.perCharAvatars?.[char.id] || userProfile.avatar || '';
    // 角色头像。
    const charAvatarRef = char.avatar || '';

    // 最近表情包：从历史里按 role 分，倒序取最近 N 张（type==='emoji'）。
    // DIY 贴纸（type==='sticker'）同收：content 是 blobref 令牌，resolveRefToDataUrl 能还原成图。
    interface StickerVisualRef { ref: string; name: string; scopeHint: string; scope: StickerScope }
    const userEmojiRefs: string[] = [];
    const charEmojiRefs: string[] = [];
    const stickerRefs: StickerVisualRef[] = [];
    for (let i = historyMsgs.length - 1; i >= 0; i--) {
        const m = historyMsgs[i];
        if (m.type === 'sticker' && m.content) {
            if (stickerRefs.length >= MAX_RECENT || stickerRefs.some(s => s.ref === m.content)) continue;
            const md = (m.metadata || {}) as { name?: string; scope?: StickerScope; ownerCharId?: string };
            const scope: StickerScope = md.scope === 'user' || md.scope === 'char' || md.scope === 'couple'
                ? md.scope
                : (md.ownerCharId ? 'char' : 'user'); // 老贴纸无 scope：按 ownerCharId 兜底
            const scopeRef = { scope, global: false, ownerCharId: md.ownerCharId || '' };
            stickerRefs.push({
                ref: m.content,
                name: stickerScopedName({ ...scopeRef, name: md.name }, '贴纸'),
                scopeHint: stickerScopeHint(scopeRef, char.name || '你'),
                scope,
            });
            continue;
        }
        if (m.type !== 'emoji' || !m.content) continue;
        const bucket = m.role === 'user' ? userEmojiRefs : charEmojiRefs;
        if (bucket.length >= MAX_RECENT) continue;
        if (!bucket.includes(m.content)) bucket.push(m.content);
        if (userEmojiRefs.length >= MAX_RECENT && charEmojiRefs.length >= MAX_RECENT && stickerRefs.length >= MAX_RECENT) break;
    }

    // 指纹 = 各引用的稳定串拼接（用 \u0001 分隔避免偶然碰撞）。
    const fingerprint = [
        'U:' + userAvatarRef,
        'C:' + charAvatarRef,
        ...userEmojiRefs.map(v => 'UE:' + v),
        ...charEmojiRefs.map(v => 'CE:' + v),
        ...stickerRefs.map(s => 'ST:' + s.ref),
    ].join('\u0001');
    const last = readLastFingerprint(char.id);
    const changed = last !== fingerprint;
    // 首次（last 为空）也算「已建立」而非「换图」——避免第一次就喊「你换头像了」。
    const firstTime = !last;
    writeFingerprint(char.id, fingerprint);

    const ChangeTag = (isUserAvatar: boolean) => {
        if (!changed) return '（一直如此）';
        if (firstTime) return '';
        return isUserAvatar ? '（刚换过）' : '';
    };

    const images: VisualIdentityImage[] = [];
    const lines: string[] = [];

    // ① 用户头像
    const userAvatarUrl = await toUrl(userAvatarRef);
    if (userAvatarUrl) {
        lines.push(`- 用户当前的头像${ChangeTag(true)}：就是随这条消息附上的「用户头像」图，你在对话里认得出本人即可。`);
        images.push({ label: '用户头像', url: userAvatarUrl });
    }

    // ② 用户最近发的表情包
    for (const ref of userEmojiRefs) {
        const url = await toUrl(ref);
        if (!url) continue;
        const name = stickerNameFromUrl(emojis, ref);
        lines.push(`- 用户发过的表情包「${name}」：见附图「用户表情包·${name}」。`);
        images.push({ label: `用户表情包·${name}`, url });
    }

    // ③ 角色自己最近发的表情包
    for (const ref of charEmojiRefs) {
        const url = await toUrl(ref);
        if (!url) continue;
        const name = stickerNameFromUrl(emojis, ref);
        lines.push(`- 你自己发过的表情包「${name}」：见附图「我的表情包·${name}」。`);
        images.push({ label: `我的表情包·${name}`, url });
    }

    // ③b 最近 DIY 贴纸：带归属标签，让角色知道是谁的专属表情；图仅在支持视觉时附上。
    // user 贴纸画的是用户本人的脸/形象，容易被误当成角色自己，明确点出「不是你」。
    for (const st of stickerRefs) {
        const url = await toUrl(st.ref);
        if (!url) continue; // 图丢了就跳过（chatPrompts 的文字分支仍会告诉角色发了这张贴纸）
        const clarifier = st.scope === 'user' ? '（画面里是用户本人的样子，不是你）' : '';
        lines.push(`- 一张${st.scopeHint}「${st.name}」${clarifier}：见附图「贴纸·${st.name}」。`);
        images.push({ label: `贴纸·${st.name}`, url });
    }

    // ④ 角色头像
    const charAvatarUrl = await toUrl(charAvatarRef);
    if (charAvatarUrl) {
        lines.push(`- 你自己的头像${ChangeTag(false)}：见附图「我的头像」。`);
        images.push({ label: '我的头像', url: charAvatarUrl });
    }

    if (!images.length) return { text: '', images: [], fingerprint };

    const header = changed && !firstTime
        ? '[视觉线索·身份]\n以下是你熟悉的人与你自己的样子。注意：只有标注「刚换过」的才是新变化，其余是长久以来一直如此，不要当成新信息反复评价。\n'
        : '[视觉线索·身份]\n以下是你熟悉的人与你自己的样子，一直如此，不必特意提起。\n';

    return { text: header + lines.join('\n') + '\n', images, fingerprint };
}
