/**
 * 把字段值解析成可直接用于 <img src> / CSS url() 的字符串。
 *   · 令牌 → 读 Blob 建 objectURL，卸载 / value 变化时 revoke，不泄漏；
 *   · 非令牌（data: / http(s) / 渐变串 / undefined）→ 渲染期直接透传，不等 effect、无一帧滞后；
 *   · 令牌解析完成前返回 undefined（首帧无图；切换令牌时旧值会显示到本次 effect 清空为止，
 *     随后先空一下再出新图，属预期——React 的 effect 在提交后才跑，切换那一次提交仍是旧值）。
 * @param {{ isRef: (v: unknown) => boolean, get: (token: string) => Promise<Blob | null> }} store
 *   createBlobStore 的返回值（只用到 isRef/get，结构化声明以免 allowJs 声明生成翻车）。
 *   须身份稳定——模块级常量或 useMemo 持有；它进了 effect 依赖，每次渲染新建会把读取打成循环。
 * @param {string | undefined | null} value
 * @returns {string | undefined}
 */
export function useBlobUrl(store: {
    isRef: (v: unknown) => boolean;
    get: (token: string) => Promise<Blob | null>;
}, value: string | undefined | null): string | undefined;
