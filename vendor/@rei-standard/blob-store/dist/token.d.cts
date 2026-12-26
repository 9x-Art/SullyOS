/**
 * 生成新 blob id。
 * @returns {string}
 */
export function genId(): string;
/**
 * 反解 id 里的创建时间（毫秒时间戳）。格式不匹配、或时间明显不合理（未来 24 小时之后）时返回 null。
 * 反解出的时间戳如果落在未来（超出当前时刻 24 小时），说明这不是本包生成的 id
 * （多半是宿主存量的其他格式撞上了 `b_` 前缀），同样返回 null——交给 GC 按「老」处理，
 * 避免这类外来 id 被新鲜豁免永久保护、造成泄漏。
 * @param {string} id
 * @param {number} [now] 注入的当前时间（测试用；GC 会把它的时钟传进来，避免两个钟不一致），默认 Date.now()
 * @returns {number | null}
 */
export function parseIdTimestamp(id: string, now?: number): number | null;
/**
 * 整个 id 是否非空且完整落在令牌字符集内。
 * 字符集外的 id（比如存量数据直接拿带 `-` 的 UUID 当 id）在引用面上提不全——
 * extractRefs 扫到越界字符就收尾，提出来的只是半截。所以 GC 只能豁免这类 id、
 * content-scan 只能跳过、restore 干脆拒收，判定都落在这个函数上。
 * @param {string} id
 * @returns {boolean}
 */
export function isIdCharset(id: string): boolean;
/**
 * 从任意字符串提取全部令牌。prefix 之后取最长的 [A-Za-z0-9_] 段作为 id，
 * 所以 JSON 串里内嵌的令牌（后随引号）也能正确截断。
 * 返回值含前缀；喂给 parseIdTimestamp 前需先切掉前缀。
 * @param {string} str
 * @param {string} [prefix]
 * @returns {string[]}
 */
export function extractRefs(str: string, prefix?: string): string[];
export const DEFAULT_PREFIX: "blobref:";
