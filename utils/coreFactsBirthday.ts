import type { Anniversary, CharacterProfile } from '../types';
import { DB } from './db';

/**
 * 角色常识（coreFacts）里的生日 → 纪念日联动。
 *
 * 生日写在常识的身份栏里只是「角色知道」，不会触发任何日期事件。
 * 这里把它同步成一条 Anniversary（title 含「生日」→ letterEventEngine 自动走 birthday 分支，
 * 到日写生日信）。只认明确的数字日期，宁可漏不瞎编；幂等，重复调用不建重复条目。
 */

export interface BirthdayCandidate {
    /** 可归一化的 YYYY-MM-DD；年份缺省时补 2000（每年按 MM-DD 匹配，年份不参与） */
    date: string;
    /** 原文片段（用于审阅） */
    raw: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * 从身份栏文本里抽生日日期（纯函数）。
 * 支持：1996-03-15 / 1996年3月15日 / 3月15日 / 03-15 / 三月十五（中文数字）。
 * 只在「生日/生辰/birthday」附近（同句，前后 24 字）找，避免把别的日期当生日。
 */
export const parseBirthday = (identityText: string | undefined): BirthdayCandidate | null => {
    if (!identityText) return null;
    const cn: Record<string, number> = {
        一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
        十一: 11, 十二: 12, 十三: 13, 十四: 14, 十五: 15, 十六: 16, 十七: 17, 十八: 18,
        十九: 19, 二十: 20, 二十一: 21, 二十二: 22, 二十三: 23, 二十四: 24, 二十五: 25,
        二十六: 26, 二十七: 27, 二十八: 28, 二十九: 29, 三十: 30, 三十一: 31,
    };
    // 以生日关键词切窗口：关键词所在句 ± 24 字
    const lower = identityText.toLowerCase();
    const kw = /生日|生辰|birthday/.exec(lower);
    if (!kw || kw.index === undefined) return null;
    // 只看关键词之后的短窗口：日期通常紧跟「生日」；往前扫会把「2020-01-01 入职，生日不详」
    // 这种无关日期误认成生日。「不详/未知/没写」直接判空。
    const after = identityText.slice(kw.index + kw[0].length, kw.index + kw[0].length + 20);
    if (/^(是|在|为|：:)?\s*(不详|未知|没写|不清楚|不记得)/.test(after)) return null;
    const window = after;

    // 1) 完整年月日
    let m = window.match(/(\d{4})[-/.年]\s*(\d{1,2})[-/.月]\s*(\d{1,2})/);
    if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) {
        return { date: `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`, raw: m[0] };
    }
    // 2) 中文年月日（如 一九九六年三月十五日 取后段）
    m = window.match(/([一二三四五六七八九十]{1,3})月\s*([一二三四五六七八九十]{1,3})[日号]?/);
    if (m && cn[m[1]] && cn[m[2]] && cn[m[1]] >= 1 && cn[m[1]] <= 12 && cn[m[2]] >= 1 && cn[m[2]] <= 31) {
        return { date: `2000-${pad(cn[m[1]])}-${pad(cn[m[2]])}`, raw: m[0] };
    }
    // 3) 月-日（阿拉伯数字）
    m = window.match(/(?:^|[^\d])(\d{1,2})[-/.月]\s*(\d{1,2})[日号]?(?!\d)/);
    if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) {
        return { date: `2000-${pad(+m[1])}-${pad(+m[2])}`, raw: m[0].trim() };
    }
    return null;
};

/** 现有纪念日里是否已有这条生日（按 charId + 标题含「生日」+ MM-DD 比对）。 */
export const hasBirthdayAnniversary = (list: Anniversary[], charId: string, date: string): boolean => {
    const md = date.slice(5);
    return list.some(a => {
        if (a.charId !== charId) return false;
        if (!/生日|生辰|birthday/i.test(a.title)) return false;
        return a.date.slice(5) === md;
    });
};

/**
 * 把角色常识里的生日同步成纪念日条目（幂等）。
 * 返回新建的 Anniversary；无可识别生日 / 已存在 / 异常时返回 null，不阻塞调用方。
 */
export const syncBirthdayAnniversary = async (char: CharacterProfile): Promise<Anniversary | null> => {
    try {
        const candidate = parseBirthday(char.coreFacts?.identity);
        if (!candidate) return null;
        const existing = await DB.getAllAnniversaries();
        if (hasBirthdayAnniversary(existing, char.id, candidate.date)) return null;
        const anni: Anniversary = {
            id: `anni-birthday-${char.id}-${candidate.date.slice(5)}`,
            title: `${char.name || 'TA'} 的生日`,
            date: candidate.date,
            charId: char.id,
        };
        await DB.saveAnniversary(anni);
        return anni;
    } catch (e) {
        console.warn('[coreFacts] 生日联动失败（非致命）:', e);
        return null;
    }
};
