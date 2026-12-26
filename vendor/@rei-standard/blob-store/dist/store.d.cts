/**
 * @typedef {Object} StorageAdapter
 * @property {(id: string) => Promise<Blob | null>} get
 * @property {(id: string, blob: Blob) => Promise<void>} put
 * @property {(id: string) => Promise<void>} delete
 * @property {() => Promise<string[]>} keys GC 扫描用；blob 表行数是千级，全量返回没有压力
 */
/**
 * @param {{ adapter: StorageAdapter, prefix?: string }} options
 */
export function createBlobStore(options: {
    adapter: StorageAdapter;
    prefix?: string;
}): {
    prefix: string;
    isRef: (v: unknown) => v is string;
    /**
     * 存入 Blob，返回令牌。适配器失败会上抛。
     * @param {Blob} blob
     * @returns {Promise<string>}
     * @throws {TypeError} 入参不是 Blob——非 Blob 往往能被适配器存下，但 get 侧会归一成
     *   null，等于静默产出一个永远解析为空的死令牌。编程错误吵着抛；
     *   跨 realm 的 instanceof 不可靠，按能力鸭子判定。
     */
    put(blob: Blob): Promise<string>;
    /**
     * 备份导入用：把 Blob 写回令牌原有的 id 下。put 永远生成新 id，而导入要的是
     * 「原令牌继续有效」——业务字段里存的还是旧令牌，Blob 必须回到旧 id 上，令牌身份才不丢。
     * 同一 id 重复 restore 是覆盖，属预期语义（同一份备份导两遍幂等）。
     * 适配器失败会上抛（调用方必须知道没写进去），与 put 同族哲学。
     * @param {string} token 本 store 前缀的令牌，id 段须完整落在 [A-Za-z0-9_] 内
     * @param {Blob} blob
     * @returns {Promise<void>}
     * @throws {TypeError} token 不是本 store 的令牌、id 为空或含字符集外字符——这是编程/
     *   数据错误，吵着抛（字符集外的 id 会成为 GC 永不可回收的存量，见 token.js 的 isIdCharset）；
     *   blob 的鸭子判定与 put 相同，拒收非 Blob。
     */
    restore(token: string, blob: Blob): Promise<void>;
    /**
     * 令牌 → Blob。非令牌 / 不存在 / 读失败一律 null。
     * @param {unknown} token
     * @returns {Promise<Blob | null>}
     */
    get(token: unknown): Promise<Blob | null>;
    /**
     * best-effort 删除；非令牌不动，失败静默。
     * @param {unknown} token
     * @returns {Promise<void>}
     */
    delete(token: unknown): Promise<void>;
    /**
     * 令牌 → data URL；非令牌透传；Blob 已丢、或读到的 Blob 编码失败同样返回空串（别把死令牌当 src 用）。
     * @param {string} value
     * @returns {Promise<string>}
     */
    resolveToDataUrl(value: string): Promise<string>;
    /**
     * data URL → 令牌；失败回退原串，调用方永远拿到可渲染的值。
     * @param {string} dataUrl
     * @returns {Promise<string>}
     */
    migrateDataUrl(dataUrl: string): Promise<string>;
    /** 深度遍历对象树，令牌原地替换成 data URL（备份导出前调用）。 */
    resolveDeep(root: any): Promise<void>;
    /**
     * 内容查重：扫全库、按内容哈希分组，找出哪些令牌指着同一份内容。纯只读，语义见 content-scan.js。
     * 合并引用由宿主自己做（引用面长什么样只有宿主知道），合并完多出来的 Blob 交给 GC 收。
     * @param {import('./content-scan.cjs').ContentScanOptions} [opts]
     * @returns {Promise<import('./content-scan.cjs').ContentScanResult>}
     */
    scanContent(opts?: import("./content-scan.cjs").ContentScanOptions): Promise<import("./content-scan.cjs").ContentScanResult>;
    /**
     * 孤儿 GC，语义见 gc.js。
     * @param {import('./gc.cjs').GcOptions} opts
     * @returns {Promise<import('./gc.cjs').GcResult>}
     */
    gc(opts: import("./gc.cjs").GcOptions): Promise<import("./gc.cjs").GcResult>;
};
export type StorageAdapter = {
    get: (id: string) => Promise<Blob | null>;
    put: (id: string, blob: Blob) => Promise<void>;
    delete: (id: string) => Promise<void>;
    /**
     * GC 扫描用；blob 表行数是千级，全量返回没有压力
     */
    keys: () => Promise<string[]>;
};
