/**
 * 字体大小档位设置。
 *
 * 在 APK/浏览器里，用户可在设置 App 中调整全局字体大小（基准字号，单位 px）。
 * 它影响 html 根字体 → 进而通过 rem 放大/缩小整个 App 的字号和图标。
 * 存在 localStorage，normalizeFontScale 读取它来归一化。
 */

export const FONT_SCALE_KEY = 'sully_font_scale';

// 档位（基准字号 px）：小 / 默认 / 大 / 特大
export const FONT_SCALE_OPTIONS = [
    { value: 15, label: '小' },
    { value: 16, label: '默认' },
    { value: 17.5, label: '大' },
    { value: 19, label: '特大' },
] as const;

export const FONT_SCALE_MIN = 14;
export const FONT_SCALE_MAX = 20;
export const DEFAULT_FONT_SCALE = 16;

/** 读取当前基准字号（px），非法值回退到默认 16。 */
export function getFontScaleSetting(): number {
    try {
        const raw = localStorage.getItem(FONT_SCALE_KEY);
        if (!raw) return DEFAULT_FONT_SCALE;
        const n = parseFloat(raw);
        if (Number.isNaN(n) || n < FONT_SCALE_MIN || n > FONT_SCALE_MAX) return DEFAULT_FONT_SCALE;
        return n;
    } catch {
        return DEFAULT_FONT_SCALE;
    }
}

/** 保存基准字号并立即应用到 html 根字体（rem 基准）。 */
export function setFontScaleSetting(value: number): void {
    const clamped = Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, value));
    try {
        localStorage.setItem(FONT_SCALE_KEY, String(clamped));
    } catch { /* ignore */ }
    applyFontScale(clamped);
}

/** 把 html 根字体设为指定基准（px），让 rem 以它为基准。 */
export function applyFontScale(basePx: number): void {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    document.documentElement.style.fontSize = `${basePx}px`;
}
