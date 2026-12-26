/**
 * @typedef {Object} GcOptions
 * @property {(Iterable<string> | AsyncIterable<string>) & object} refSources 全部可能含令牌的持久化面；吐字符串。`& object` 把裸字符串挡在类型层——string 本身满足 Iterable<string>，而那恰是会「逐字符迭代、什么都标记不到」的最危险误用
 * @property {number} [minAgeMs] 新鲜豁免窗口，默认 72h；0 = 关掉第二道阀（只应出现在测试里）。只接受非负有限数字，NaN/null/Infinity 直接抛 TypeError（见 runGc 里的护栏）
 * @property {number} [now] 注入的当前时间（测试用），默认 Date.now()。同款只接受非负有限数字
 */
/**
 * @typedef {Object} GcResult
 * @property {number} deleted 实际删除数
 * @property {number} kept 保留数 = 被引用的 + 新鲜豁免的 + 删除失败的 + 超出令牌字符集豁免的 + 边界歧义豁免的
 * @property {number} keptBoundary kept 里被边界歧义豁免（安全阀 6）拦下的那部分，单独计数。
 *   它接近库存量时，多半是某个引用面里混进了杂散的令牌前缀文本（比如把 'blobref:b_' 当例子
 *   写进了会被扫到的文案）——提出来的短 id 是每个 SDK 生成 id 的前缀，GC 从此整轮空转，
 *   而 deleted:0 与「本来就没垃圾」同形，这个计数是宿主唯一能察觉的信号。
 * @property {boolean} aborted 安全阀触发（来源出错 / keys 读不出）→ 整轮放弃，一个都没删
 */
/**
 * @param {{ adapter: import('./store.cjs').StorageAdapter, prefix: string }} ctx
 * @param {GcOptions} opts
 * @returns {Promise<GcResult>}
 * @throws {TypeError} refSources 缺失/是裸字符串/不可迭代/吐出非字符串，或 minAgeMs/now 传成 NaN、null 等非「非负有限数字」——都是编程错误，吵着抛，不静默
 */
export function runGc({ adapter, prefix }: {
    adapter: import("./store.cjs").StorageAdapter;
    prefix: string;
}, opts: GcOptions): Promise<GcResult>;
export type GcOptions = {
    /**
     * 全部可能含令牌的持久化面；吐字符串。`& object` 把裸字符串挡在类型层——string 本身满足 Iterable<string>，而那恰是会「逐字符迭代、什么都标记不到」的最危险误用
     */
    refSources: (Iterable<string> | AsyncIterable<string>) & object;
    /**
     * 新鲜豁免窗口，默认 72h；0 = 关掉第二道阀（只应出现在测试里）。只接受非负有限数字，NaN/null/Infinity 直接抛 TypeError（见 runGc 里的护栏）
     */
    minAgeMs?: number;
    /**
     * 注入的当前时间（测试用），默认 Date.now()。同款只接受非负有限数字
     */
    now?: number;
};
export type GcResult = {
    /**
     * 实际删除数
     */
    deleted: number;
    /**
     * 保留数 = 被引用的 + 新鲜豁免的 + 删除失败的 + 超出令牌字符集豁免的 + 边界歧义豁免的
     */
    kept: number;
    /**
     * kept 里被边界歧义豁免（安全阀 6）拦下的那部分，单独计数。
     * 它接近库存量时，多半是某个引用面里混进了杂散的令牌前缀文本（比如把 'blobref:b_' 当例子
     * 写进了会被扫到的文案）——提出来的短 id 是每个 SDK 生成 id 的前缀，GC 从此整轮空转，
     * 而 deleted:0 与「本来就没垃圾」同形，这个计数是宿主唯一能察觉的信号。
     */
    keptBoundary: number;
    /**
     * 安全阀触发（来源出错 / keys 读不出）→ 整轮放弃，一个都没删
     */
    aborted: boolean;
};
