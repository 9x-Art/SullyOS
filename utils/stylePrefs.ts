/**
 * 表达偏好（StylePreference）存取工具。
 *
 * 数据挂在 UserProfile.stylePreferences（全局清单）：所有角色共用同一份，
 * 用户填一条 = 对所有角色生效，无需「同步」动作。随完整备份走（db.ts 导出已带上该字段）。
 *
 * 约束：最多 10 条启用中的偏好（防 prompt 膨胀）；每条 avoid/prefer 截断到 60 字。
 * 格式约定（用户 2026-11-08 定稿）：「比起……，我会更喜欢……这样的做法/表达」。
 */

import { DB } from './db';
import { CharStyleObservation, CharacterProfile, StylePreference, UserProfile } from '../types';

export const STYLE_PREF_MAX_ENABLED = 10;
export const STYLE_PREF_TEXT_MAX = 60;

const clamp = (t: string): string => t.trim().slice(0, STYLE_PREF_TEXT_MAX);

export const makeStylePrefId = (): string =>
    `sp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

/** 读全局清单（含停用条目）。无资料/无字段时返回空数组。 */
export const loadStylePrefs = async (): Promise<StylePreference[]> => {
    try {
        const profile = await DB.getUserProfile();
        return Array.isArray(profile?.stylePreferences) ? profile!.stylePreferences! : [];
    } catch {
        return [];
    }
};

/** 只取启用中的条目（注入 prompt 用），按创建时间倒序（新的在前）。 */
export const loadEnabledStylePrefs = async (): Promise<StylePreference[]> =>
    (await loadStylePrefs())
        .filter((p) => p.enabled)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, STYLE_PREF_MAX_ENABLED);

const savePrefs = async (prefs: StylePreference[]): Promise<void> => {
    const profile: UserProfile = (await DB.getUserProfile()) || { name: '我', avatar: '', bio: '' };
    await DB.saveUserProfile({ ...profile, stylePreferences: prefs });
};

/** 新增一条。返回 null 表示启用中条目已满（调用方负责 UI 提示）。 */
export const addStylePref = async (
    avoid: string,
    prefer: string,
    source: 'user' | 'char' = 'user',
): Promise<StylePreference | null> => {
    const prefs = await loadStylePrefs();
    const a = clamp(avoid);
    const p = clamp(prefer);
    if (!a || !p) return null;
    const enabledCount = prefs.filter((x) => x.enabled).length;
    if (enabledCount >= STYLE_PREF_MAX_ENABLED) return null;
    const item: StylePreference = {
        id: makeStylePrefId(),
        avoid: a,
        prefer: p,
        createdAt: Date.now(),
        enabled: true,
        source,
    };
    await savePrefs([item, ...prefs]);
    return item;
};

/** 更新（编辑句式 / 启停）。找不到目标时静默返回。 */
export const updateStylePref = async (
    id: string,
    patch: Partial<Pick<StylePreference, 'avoid' | 'prefer' | 'enabled'>>,
): Promise<void> => {
    const prefs = await loadStylePrefs();
    const next = prefs.map((p) =>
        p.id === id
            ? {
                  ...p,
                  ...(patch.avoid !== undefined ? { avoid: clamp(patch.avoid) } : {}),
                  ...(patch.prefer !== undefined ? { prefer: clamp(patch.prefer) } : {}),
                  ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
              }
            : p,
    );
    await savePrefs(next);
};

export const deleteStylePref = async (id: string): Promise<void> => {
    const prefs = await loadStylePrefs();
    await savePrefs(prefs.filter((p) => p.id !== id));
};

/** 反预设开关（undefined 视同 true）。 */
export const loadNoPersonaAssumption = async (): Promise<boolean> => {
    try {
        const profile = await DB.getUserProfile();
        return profile?.noPersonaAssumption !== false;
    } catch {
        return true;
    }
};

export const saveNoPersonaAssumption = async (on: boolean): Promise<void> => {
    const profile: UserProfile = (await DB.getUserProfile()) || { name: '我', avatar: '', bio: '' };
    await DB.saveUserProfile({ ...profile, noPersonaAssumption: on });
};

// ── char 观察偏好（P3）：[[STYLE_OBS:]] 捕获进角色级清单，用户「记住」后才注入 ──

export const CHAR_STYLE_OBS_PENDING_MAX = 3;
export const CHAR_STYLE_OBS_ACCEPTED_MAX = 10;

const makeObsId = (): string =>
    `sobs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

/**
 * char 主动记录一条观察（[[STYLE_OBS:]] 捕获调用）。
 * 返回新的 styleObserved 数组（调用方 saveCharacter 落库）。
 * 去重：avoid 相同（clamp 后）→ 刷新 prefer + 重置为 pending（TA 又提了一次，等你再看一眼）。
 * 上限：pending ≤3（FIFO 淘汰最旧）、accepted ≤10（达到后新观察记为 dismissed，不再打扰）。
 */
export const buildCharStyleObsList = (
    char: CharacterProfile,
    avoid: string,
    prefer: string,
): CharStyleObservation[] => {
    const list: CharStyleObservation[] = Array.isArray(char.styleObserved) ? [...char.styleObserved] : [];
    const a = clamp(avoid);
    const p = clamp(prefer);
    if (!a || !p) return list;

    // 去重：同句式已存在（无论状态）→ 刷新
    const dupIdx = list.findIndex((o) => o.avoid === a);
    if (dupIdx !== -1) {
        const dup = list[dupIdx];
        if (dup.status === 'accepted' && dup.prefer === p) return list; // 已记住且没变，静默
        list[dupIdx] = { ...dup, prefer: p, createdAt: Date.now(), status: 'pending' };
        return list;
    }

    const acceptedCount = list.filter((o) => o.status === 'accepted').length;
    let next: CharStyleObservation;
    if (acceptedCount >= CHAR_STYLE_OBS_ACCEPTED_MAX) {
        next = { id: makeObsId(), avoid: a, prefer: p, createdAt: Date.now(), status: 'dismissed' };
        return [next, ...list];
    }

    next = { id: makeObsId(), avoid: a, prefer: p, createdAt: Date.now(), status: 'pending' };
    // pending FIFO：超过 3 条丢最旧的 pending
    const pendingIdxs = list.map((o, i) => (o.status === 'pending' ? i : -1)).filter((i) => i !== -1);
    let trimmed = list;
    if (pendingIdxs.length >= CHAR_STYLE_OBS_PENDING_MAX) {
        const dropId = list[pendingIdxs[0]].id;
        trimmed = list.filter((o) => o.id !== dropId);
    }
    return [next, ...trimmed];
};

/** 用户对一条观察表态（记住 / 忽略）。返回新数组（调用方 saveCharacter 落库）。 */
export const decideCharStyleObs = (
    char: CharacterProfile,
    obsId: string,
    accepted: boolean,
): CharStyleObservation[] =>
    (char.styleObserved || []).map((o) =>
        o.id === obsId ? { ...o, status: accepted ? 'accepted' : 'dismissed' } : o,
    );

/** 该角色已被用户记住的观察（注入 prompt 用），新的在前。 */
export const acceptedCharStyleObs = (char: CharacterProfile): CharStyleObservation[] =>
    (char.styleObserved || [])
        .filter((o) => o.status === 'accepted')
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, CHAR_STYLE_OBS_ACCEPTED_MAX);
