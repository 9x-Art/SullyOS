/**
 * `data:<mime>[;base64],<payload>` → Blob。非 data URL 抛错。
 * 只取媒体类型，`;charset=` 等参数丢弃。
 * @param {string} dataUrl
 * @returns {Blob}
 */
export function dataUrlToBlob(dataUrl: string): Blob;
/**
 * Blob → `data:<mime>;base64,xxxx`。
 * @param {Blob} blob
 * @returns {Promise<string>}
 */
export function blobToDataUrl(blob: Blob): Promise<string>;
