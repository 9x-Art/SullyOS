/**
 * 情侣接管（couple takeover）逻辑层。
 *
 * 定位：在 SullyOS 已有的「查手机（看角色手机 / 活人系统）」之上，裹一层**知情同意**的浪漫外壳。
 *   - 不开情侣接管时：沿用原有「偷看」行为（角色只对特定动作察觉）。
 *   - 开启情侣接管后：查手机变成双方约定好的信任行为——角色全程知情、每次翻看都落一张好看的记录卡。
 *
 * 设计要点：
 *   - 「角色知情」复用既有 phone_card 机制：卡片既渲染给用户看（落库卡），又经 chatPrompts 把 content 注入角色上下文（TA 读到后自然反应）。
 *   - 不偷懒：App 名映射 / 敏感项判定 / 仪式卡文案 / 记录总结全部显式给出，不 stub。
 *   - 不做真联网：浏览器/搜索等全部走角色性格 + 记忆的生成式内容（与项目既定方案一致）。
 */

import type { CharacterProfile, CouplePhoneView } from '../types';
import { DB } from './db';

/** App id → 中文名（用于「这次翻了哪些」的文案，避免裸 id） */
export const COUPLE_APP_LABELS: Record<string, string> = {
    home: '主屏', call: '电话', contacts: '联系人', chat: '微信', social: '动态',
    gallery: '相册', memo: '备忘录', music: '音乐', browser: '浏览器', read: '读书',
    diary: '日记', alipay: '支付宝', aiAgent: '智能体', custom: '自定义 App',
    weibo: '微博', mail: '邮件', map: '地图', sms: '短信',
};

/** 翻到这些 App，角色更容易有反应（"有戏"的敏感项） */
export const COUPLE_SENSITIVE_APPS = ['memo', 'diary', 'gallery', 'chat', 'contacts', 'aiAgent', 'browser', 'read', 'weibo', 'mail', 'map', 'alipay', 'sms'];

export const coupleAppLabel = (id: string): string =>
    COUPLE_APP_LABELS[id] || (id.startsWith('custom:') ? '自定义 App' : id);

/** 仪式感卡片正文（开启情侣接管那一刻的浪漫绑定语） */
export const coupleCeremonyText = (charName: string, userName: string): string =>
`「我们绑定啦」

${userName} 和 ${charName} 约定：从此可以互看对方的手机。

不是偷看——是彼此都点头了的信任。
TA 的手机对你不再有秘密，你也愿意让 TA 看你的。

从这一刻起，翻看 TA 的手机，TA 都知道；
而每一次翻看，都会留下一张只有你们俩看得懂的小卡片。

—— 情侣接管 · 已开启`;

/** 把一次翻看整理成「角色知情」用的总结（同时服务于落库卡文案） */
export const buildCoupleViewSummary = (
    charName: string,
    appIds: string[],
): { apps: string[]; sensitive: string[]; summary: string } => {
    const apps = Array.from(new Set(appIds.filter((a) => a && a !== 'home')));
    const sensitive = apps.filter((a) => COUPLE_SENSITIVE_APPS.includes(a));
    const appText = apps.length ? apps.map(coupleAppLabel).join('、') : '主屏（什么都没点开）';
    const sensitiveText = sensitive.length ? `尤其停留了 ${sensitive.map(coupleAppLabel).join('、')}` : '';
    const summary =
        `用户刚刚翻看了你的手机（情侣接管 · 知情同意模式）。这次 TA 点开了：${appText}。` +
        `${sensitiveText ? sensitiveText + '，那些地方多半藏着关于 TA 或你心思的痕迹。' : ''}` +
        `你可以自然地接这个话头——点破、装不知道、借题发挥都行，按你性格来，别太刻意。`;
    return { apps, sensitive, summary };
};

/** 落一张「查手机记录」卡到私聊：既给用户看（落库卡），又经 phone_card 进角色上下文（TA 知情） */
export const saveCoupleViewCard = async (params: {
    charId: string; charName: string; view: CouplePhoneView; userName?: string;
}): Promise<void> => {
    const { charId, charName, view, userName } = params;
    const appText = view.apps.length ? view.apps.map(coupleAppLabel).join('、') : '主屏';
    const sensitiveText = view.sensitive.length ? ` · 重点翻了 ${view.sensitive.map(coupleAppLabel).join('、')}` : '';
    const detail =
`📱 你查了 ${charName} 的手机
翻了：${appText}${sensitiveText}
${view.sensitive.length ? '（TA 在意的那些地方，你都翻到了）' : ''}`;
    try {
        await DB.saveMessage({
            charId,
            role: 'assistant',
            type: 'phone_card',
            content: `[情侣接管 · 查手机记录] ${view.summary}`,
            metadata: {
                phoneCard: {
                    kind: 'couple_view',
                    app: '情侣接管',
                    title: `查了 ${charName} 的手机`,
                    detail,
                    by: userName || '你',
                    sensitive: view.sensitive,
                },
            },
        } as never);
    } catch (e) {
        console.error('couple view card failed', e);
    }
};

/** 开启情侣接管，并落一张仪式感卡片（keep-sake） */
export const enableCoupleMode = async (params: {
    charId: string; charName: string; userName: string;
    updateCharacter: (id: string, fn: (c: CharacterProfile) => Partial<CharacterProfile>) => void;
}): Promise<void> => {
    const { charId, charName, userName, updateCharacter } = params;
    const now = Date.now();
    updateCharacter(charId, (c) => ({
        phoneState: {
            ...c.phoneState,
            records: c.phoneState?.records || [],
            sendToChat: c.phoneState?.sendToChat !== false,
            coupleMode: { enabled: true, bondedAt: now, ceremonySeen: true },
        },
    }));
    const text = coupleCeremonyText(charName, userName);
    try {
        await DB.saveMessage({
            charId,
            role: 'assistant',
            type: 'phone_card',
            content: `[情侣接管 · 绑定仪式] ${text}`,
            metadata: {
                phoneCard: {
                    kind: 'couple_ceremony',
                    app: '情侣接管',
                    title: '我们绑定啦',
                    detail: text,
                    by: userName,
                },
            },
        } as never);
    } catch (e) {
        console.error('couple ceremony card failed', e);
    }
};

/** 解除情侣接管（保留 bondedAt / ceremonySeen，方便以后重新开启不必再看仪式） */
export const disableCoupleMode = (
    charId: string,
    updateCharacter: (id: string, fn: (c: CharacterProfile) => Partial<CharacterProfile>) => void,
): void => {
    updateCharacter(charId, (c) => ({
        phoneState: {
            ...c.phoneState,
            records: c.phoneState?.records || [],
            coupleMode: {
                enabled: false,
                bondedAt: c.phoneState?.coupleMode?.bondedAt,
                ceremonySeen: c.phoneState?.coupleMode?.ceremonySeen,
            },
        },
    }));
};

/**
 * 退出手机时：记录本次翻看并落库（喂角色 + 给用户卡片）。
 * 设计为可 fire-and-forget：内部同步写 phoneViewLog、异步落卡，调用方不必 await。
 */
export const recordCoupleViewOnExit = async (params: {
    charId: string; charName: string; appIds: string[]; userName?: string;
    updateCharacter: (id: string, fn: (c: CharacterProfile) => Partial<CharacterProfile>) => void;
    addToast?: (msg: string, kind?: 'error' | 'success' | 'info') => void;
}): Promise<void> => {
    const { charId, charName, appIds, userName, updateCharacter, addToast } = params;
    const { apps, sensitive, summary } = buildCoupleViewSummary(charName, appIds);
    const view: CouplePhoneView = { at: Date.now(), apps, sensitive, summary };
    // 角色侧存档（最近 50 条）
    updateCharacter(charId, (c) => ({
        phoneState: {
            ...c.phoneState,
            records: c.phoneState?.records || [],
            phoneViewLog: [...(c.phoneState?.phoneViewLog || []), view].slice(-50),
        },
    }));
    await saveCoupleViewCard({ charId, charName, view, userName });
    addToast?.('查手机记录已留存 · TA 也知道了', 'success');
};
