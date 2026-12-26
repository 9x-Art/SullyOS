/**
 * 字体缩放归一化。
 *
 * 背景：SullyOS 是 Capacitor 套壳的 Web App。Android/iOS 的 WebView **默认跟随系统字体缩放**
 * （用户在手机系统里调大字体后，WebView 的默认根字体被放大）。而 Tailwind 的尺寸类（text-sm / w-14 等）
 * 大量用 rem，rem 基于 html 根字体 → 系统一调大，整个 App 的图标/字体全部变大、布局变乱。
 *
 * 方案：在原生（Capacitor）环境里，把 html 根字体「按当前缩放比例补偿回用户选择的基准字号」，
 * 让 rem 始终以「用户设置的基准」为基准，UI 保持稳定，同时尊重用户想要的大字号偏好。
 *
 * 用户可在设置 App 里调整基准字号（见 utils/fontScaleSetting.ts 的档位），
 * 这里读取它替代固定 16px。
 */

import { Capacitor } from '@capacitor/core';
import { getFontScaleSetting } from './fontScaleSetting';

export const normalizeFontScale = (): void => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    // 只在 Capacitor 原生（APK/iPA）里做归一化；浏览器不干预（尊重用户浏览器字号设置）。
    let isNative = false;
    try { isNative = Capacitor.isNativePlatform(); } catch { isNative = false; }
    if (!isNative) return;

    // 用户设置的基准字号（默认 16px），替代固定 BASE_FONT_SIZE
    const baseFontSize = getFontScaleSetting();

    // 读取当前 html 实际根字体（受系统缩放影响后的像素值）
    const current = parseFloat(getComputedStyle(document.documentElement).fontSize);
    if (!current || Number.isNaN(current)) return;
    // 如果已在基准附近，不动作
    if (Math.abs(current - baseFontSize) < 0.5) return;

    // 反向补偿：把 html font-size 设成 (base/current)*100%，让最终渲染回 base px。
    // 例如系统放大到 20px、base=18px → 设 90% → 20 * 0.9 = 18px。
    document.documentElement.style.fontSize = `${((baseFontSize / current) * 100).toFixed(4)}%`;

    // 防御：一次性设置后，再做一次校验（有些 WebView 会二次缩放）。
    const after = parseFloat(getComputedStyle(document.documentElement).fontSize);
    if (after && Math.abs(after - baseFontSize) > 1) {
        document.documentElement.style.fontSize = `${baseFontSize}px`;
    }
};
