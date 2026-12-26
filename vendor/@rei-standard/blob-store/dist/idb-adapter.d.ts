/**
 * @param {string} dbName
 * @param {{ storeName?: string }} [options]
 * @returns {import('./store.js').StorageAdapter}
 */
export function createIdbAdapter(dbName: string, { storeName }?: {
    storeName?: string;
}): import("./store.js").StorageAdapter;
