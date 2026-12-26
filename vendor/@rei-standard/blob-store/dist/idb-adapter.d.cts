/**
 * @param {string} dbName
 * @param {{ storeName?: string }} [options]
 * @returns {import('./store.cjs').StorageAdapter}
 */
export function createIdbAdapter(dbName: string, { storeName }?: {
    storeName?: string;
}): import("./store.cjs").StorageAdapter;
