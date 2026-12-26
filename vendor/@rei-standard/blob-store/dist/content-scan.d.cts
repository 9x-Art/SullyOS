/**
 * @typedef {Object} DuplicateGroup
 * @property {string} canonical 这份内容留下来的那个令牌（含前缀）：组内创建时间最早的一个
 * @property {string[]} duplicates 组内其余令牌（含前缀），同样按创建时间升序
 * @property {number} size 这份内容单份占的字节数
 * @property {number} wastedBytes 这一组多存的字节 = size × duplicates.length
 */
/**
 * @typedef {Object} ContentScanOptions
 * @property {(done: number, total: number) => void} [onProgress] 每处理完一条回调一次（被跳过的也算），
 *   `total` 是 `keys()` 返回的条数。整库扫描要逐条读 Blob，界面上一般得有个进度条。
 *   回调里抛错会让整轮 reject——扫描是只读的，抛出去不会留下半拉状态
 */
/**
 * @typedef {Object} ContentScanResult
 * @property {Map<string, string[]>} byHash 内容哈希（小写 hex）→ 该内容的全部令牌（含前缀），
 *   组内按 id 创建时间升序。迁移期拿它当 cache 用：新图算完哈希一查，命中就复用已有令牌
 * @property {DuplicateGroup[]} duplicateGroups 只含组内多于一个令牌的，按 `wastedBytes` 从大到小排
 * @property {number} scanned 成功读到并算出哈希的条数
 * @property {number} skipped 跳过的条数：id 超出令牌字符集、Blob 读不出来、哈希算不出来。
 *   它等于全库条数时别读成「没有重复」：非安全上下文里根本没有 crypto.subtle，每条都会算不出哈希
 * @property {number} wastedBytes 全库因重复多占的字节数 = 各组 `wastedBytes` 之和
 * @property {boolean} aborted `keys()` 读不出来 → 整轮放弃，结果为空。为 true 时其余字段全是零值，
 *   别把它当成「库里没有重复」
 */
/**
 * 算 Blob 内容的 SHA-256，返回小写 hex 串。
 * 走 `globalThis.crypto.subtle`——浏览器里它只在安全上下文（https / localhost）里有，
 * 拿不到直接抛：算不出哈希时返回个假值，宿主会拿它去合并引用，那是要破图的。
 * @param {Blob} blob
 * @returns {Promise<string>}
 * @throws {TypeError} 入参不是 Blob（鸭子判定，跨 realm 的 instanceof 不可靠，与 put 同款）
 * @throws {Error} 当前环境没有 crypto.subtle
 */
export function hashBlob(blob: Blob): Promise<string>;
/**
 * 扫全库、按内容分组。语义见文件头与 ContentScanResult。
 * @param {{ adapter: import('./store.cjs').StorageAdapter, prefix: string }} ctx
 * @param {ContentScanOptions} [opts]
 * @returns {Promise<ContentScanResult>}
 * @throws {TypeError} onProgress 传了但不是函数——编程错误，吵着抛
 */
export function runContentScan({ adapter, prefix }: {
    adapter: import("./store.cjs").StorageAdapter;
    prefix: string;
}, opts?: ContentScanOptions): Promise<ContentScanResult>;
export type DuplicateGroup = {
    /**
     * 这份内容留下来的那个令牌（含前缀）：组内创建时间最早的一个
     */
    canonical: string;
    /**
     * 组内其余令牌（含前缀），同样按创建时间升序
     */
    duplicates: string[];
    /**
     * 这份内容单份占的字节数
     */
    size: number;
    /**
     * 这一组多存的字节 = size × duplicates.length
     */
    wastedBytes: number;
};
export type ContentScanOptions = {
    /**
     * 每处理完一条回调一次（被跳过的也算），
     * `total` 是 `keys()` 返回的条数。整库扫描要逐条读 Blob，界面上一般得有个进度条。
     * 回调里抛错会让整轮 reject——扫描是只读的，抛出去不会留下半拉状态
     */
    onProgress?: (done: number, total: number) => void;
};
export type ContentScanResult = {
    /**
     * 内容哈希（小写 hex）→ 该内容的全部令牌（含前缀），
     * 组内按 id 创建时间升序。迁移期拿它当 cache 用：新图算完哈希一查，命中就复用已有令牌
     */
    byHash: Map<string, string[]>;
    /**
     * 只含组内多于一个令牌的，按 `wastedBytes` 从大到小排
     */
    duplicateGroups: DuplicateGroup[];
    /**
     * 成功读到并算出哈希的条数
     */
    scanned: number;
    /**
     * 跳过的条数：id 超出令牌字符集、Blob 读不出来、哈希算不出来。
     * 它等于全库条数时别读成「没有重复」：非安全上下文里根本没有 crypto.subtle，每条都会算不出哈希
     */
    skipped: number;
    /**
     * 全库因重复多占的字节数 = 各组 `wastedBytes` 之和
     */
    wastedBytes: number;
    /**
     * `keys()` 读不出来 → 整轮放弃，结果为空。为 true 时其余字段全是零值，
     * 别把它当成「库里没有重复」
     */
    aborted: boolean;
};
