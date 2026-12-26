/**
 * 全局世界常识（所有角色共用一份）。
 *
 * 2026-12-08：替代原「角色常识 coreFacts」——那套五栏是「关于角色自己」的，
 * 语义错位且每角色存一份。这里只保留一个框，填的是「这个世界上所有人都知道的
 * 常识」，全局共享，所有角色每轮都能读到。
 *
 * 存 localStorage、纯函数直读，与 buildMoodStampLine 同款模式：
 * 聊天链路是纯函数装配层，不该为了读一个字符串去依赖 React context。
 */

export const GLOBAL_COMMON_SENSE_KEY = 'os_global_common_sense';

export function getGlobalCommonSense(): string {
    try { return (localStorage.getItem(GLOBAL_COMMON_SENSE_KEY) || '').trim(); } catch { return ''; }
}

export function setGlobalCommonSense(text: string): void {
    try { localStorage.setItem(GLOBAL_COMMON_SENSE_KEY, text); } catch { /* 存储失败静默降级 */ }
}

/**
 * 常驻卡：全文注入 volatileTail 强注意力区，每轮必到、不靠关键词触发。
 * 内容由用户自己控制长度（设置页有提示），代码不再截断——截断会丢设定，
 * 这正是原 coreFacts「只取首句」被吐槽的地方。
 */
export function buildCommonSenseCard(text: string | undefined): string {
    const raw = (text || '').trim();
    if (!raw) return '';
    return [
        '### 这个世界所有人都知道的常识（不是某个角色的私事）',
        raw,
        '角色据此理解世界、回答关于世界的事；像知道常识一样自然带出，不要念清单、不要逐条解释。',
    ].join('\n');
}
