/**
 * IndexedDB 大值读取失败的识别与降级重试（从上游 3e2b79265 移植）。
 *
 * Chromium 把较大的 IndexedDB 值存成外部文件；文件临时读不到时会抛
 * `UnknownError: Failed to read large IndexedDB value`，这往往是**暂时性**的。
 * 备份导出用 getAll/游标整表读时一旦命中就会整次失败。这里提供：
 *   - isLargeValueReadError：沿 cause 链识别该错误（只认这一种，绝不放宽到别的错误）；
 *   - scanStoreByKey：openKeyCursor（只扫键索引、不碰大 value）+ 单键 get 降级；
 *   - readStoreByKey：在新只读快照里按主键分页重试，严格保持请求的行数上限。
 *
 * ⚠️ 只用于「读」的降级，绝不授权任何修复/删除数据的操作。
 * ⚠️ 单键 get 失败必须向上抛 onError 中止事务，绝不能当成空行静默跳过。
 */

/** 大值读取错误识别：沿 cause 链最多 5 层，只匹配 Chromium 那一条错误文本。 */
export function isLargeValueReadError(error: unknown): boolean {
    for (let depth = 0; depth < 5 && error && typeof error === 'object'; depth++) {
        const { name, message, cause } = error as { name?: string; message?: string; cause?: unknown };
        if ((!name || name === 'UnknownError' || name === 'Error')
            && typeof message === 'string'
            && /^Failed to read large IndexedDB value(?: \[\d+\])?$/i.test(message)) return true;
        error = cause;
    }
    return false;
}

/**
 * 逐键扫描降级：openKeyCursor 只走键索引（不读大 value），对每个键单独 get。
 * 同一只读事务内可暂停等 ZIP 写盘后再 next()（调用方控制节奏）。
 * get 出错 → onError（中止事务），绝不当空行。
 */
export function scanStoreByKey(
    source: IDBObjectStore,
    after: IDBValidKey | undefined,
    visit: (row: any, key: IDBValidKey, next: () => void) => void,
    finish: () => void,
    onError: (error: unknown) => void,
    acceptKey?: (key: IDBValidKey) => boolean,
): void {
    const request = source.openKeyCursor(after === undefined ? undefined : IDBKeyRange.lowerBound(after, true));
    request.onerror = () => onError(request.error);
    request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) { finish(); return; }
        const key = cursor.primaryKey;
        if (acceptKey && !acceptKey(key)) { cursor.continue(); return; }
        try {
            const get = source.get(key);
            get.onerror = () => onError(get.error);
            get.onsuccess = () => visit(get.result, key, () => cursor.continue());
        } catch (error) {
            onError(error);
        }
    };
}

/**
 * 在新只读快照里按主键分页重试。严格保持请求的 limit（GC 调用把短页当表尾）。
 * 返回 {rows, last, done}；last 是最后消费的主键，供下一页续读。
 */
export function readStoreByKey(
    db: IDBDatabase,
    table: string,
    after: IDBValidKey | undefined,
    limit: number,
): Promise<{ rows: any[]; last?: IDBValidKey; done: boolean }> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(table, 'readonly');
        const rows: any[] = [];
        let last: IDBValidKey | undefined;
        let done = false;
        tx.onabort = () => reject(tx.error ?? new Error('读取本机数据时事务中断'));
        tx.oncomplete = () => resolve({ rows, last, done });
        scanStoreByKey(
            tx.objectStore(table),
            after,
            (row, key, next) => {
                rows.push(row);
                last = key;
                if (rows.length < limit) next();
            },
            () => { done = true; },
            reject,
        );
    });
}
