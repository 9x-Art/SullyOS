"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.js
var src_exports = {};
__export(src_exports, {
  DEFAULT_PREFIX: () => DEFAULT_PREFIX,
  blobToDataUrl: () => blobToDataUrl,
  createBlobStore: () => createBlobStore,
  createIdbAdapter: () => createIdbAdapter,
  dataUrlToBlob: () => dataUrlToBlob,
  extractRefs: () => extractRefs,
  hashBlob: () => hashBlob
});
module.exports = __toCommonJS(src_exports);

// src/token.js
var DEFAULT_PREFIX = "blobref:";
var ID_CHAR = /[A-Za-z0-9_]/;
var ID_CHARSET = new RegExp(`^${ID_CHAR.source}+$`);
var seq = 0;
function genId() {
  return `b_${Date.now().toString(36)}_${(seq++).toString(36)}_${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`;
}
function parseIdTimestamp(id, now = Date.now()) {
  const m = /^b_([0-9a-z]+)_/.exec(id);
  if (!m) return null;
  const ts = parseInt(m[1], 36);
  if (!Number.isFinite(ts)) return null;
  if (ts > now + 24 * 3600 * 1e3) return null;
  return ts;
}
function isIdCharset(id) {
  return ID_CHARSET.test(id);
}
function extractRefs(str, prefix = DEFAULT_PREFIX) {
  if (typeof str !== "string") return [];
  if (!prefix) throw new TypeError("extractRefs: prefix \u4E0D\u80FD\u4E3A\u7A7A");
  const refs = [];
  let i = 0;
  let runEnd = 0;
  while ((i = str.indexOf(prefix, i)) !== -1) {
    let j = i + prefix.length;
    if (j < runEnd) j = runEnd;
    while (j < str.length && ID_CHAR.test(str[j])) j++;
    runEnd = j;
    if (j > i + prefix.length) refs.push(str.slice(i, j));
    i += prefix.length;
  }
  return refs;
}

// src/dataurl.js
function dataUrlToBlob(dataUrl) {
  if (typeof dataUrl !== "string") throw new TypeError("Invalid data URL");
  const comma = dataUrl.indexOf(",");
  if (!/^data:/i.test(dataUrl) || comma < 0) throw new TypeError("Invalid data URL");
  const header = dataUrl.slice(0, comma);
  const mimeMatch = header.match(/^data:([^;,]+)/i);
  const mime = mimeMatch && mimeMatch[1].trim() || "application/octet-stream";
  if (!/;[ \t]*base64[ \t]*$/i.test(header)) {
    const text = dataUrl.slice(comma + 1).replace(/(?:%[0-9A-Fa-f]{2})+/g, (m) => {
      try {
        return decodeURIComponent(m);
      } catch {
        return m;
      }
    });
    return new Blob([text], { type: mime });
  }
  const b64 = dataUrl.slice(comma + 1).replace(/(?:%[0-9A-Fa-f]{2})+/g, (m) => {
    try {
      return decodeURIComponent(m);
    } catch {
      return m;
    }
  });
  let bytes;
  if (typeof Uint8Array.fromBase64 === "function") {
    bytes = Uint8Array.fromBase64(b64);
  } else {
    const binary = atob(b64);
    bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}
async function blobToDataUrl(blob) {
  if (typeof FileReader !== "undefined" && blob.type) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(
        /** @type {string} */
        reader.result
      );
      reader.onerror = () => reject(reader.error || new Error("blobToDataUrl failed"));
      reader.readAsDataURL(blob);
    });
  }
  const mime = blob.type || "application/octet-stream";
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let b64;
  if (typeof bytes.toBase64 === "function") {
    b64 = bytes.toBase64();
  } else {
    let binary = "";
    const CHUNK = 32768;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    b64 = btoa(binary);
  }
  return `data:${mime};base64,${b64}`;
}

// src/gc.js
var DEFAULT_MIN_AGE_MS = 72 * 3600 * 1e3;
async function runGc({ adapter, prefix }, opts) {
  const { refSources, minAgeMs = DEFAULT_MIN_AGE_MS, now = Date.now() } = opts || {};
  if (typeof refSources === "string") {
    throw new TypeError("gc: refSources \u8981\u7684\u662F\u5410\u5B57\u7B26\u4E32\u7684\u53EF\u8FED\u4EE3\u5BF9\u8C61\uFF0C\u4E0D\u662F\u5355\u4E2A\u5B57\u7B26\u4E32\uFF08\u4F1A\u88AB\u9010\u5B57\u7B26\u8FED\u4EE3\u3001\u4EC0\u4E48\u90FD\u6807\u8BB0\u4E0D\u5230\uFF09\uFF1B\u53EA\u6709\u4E00\u6BB5\u5C31\u4F20 [str]");
  }
  if (!refSources) throw new TypeError("gc: refSources is required");
  if (!(Symbol.asyncIterator in Object(refSources)) && !(Symbol.iterator in Object(refSources))) {
    throw new TypeError("gc: refSources \u5FC5\u987B\u662F\uFF08\u5F02\u6B65\uFF09\u53EF\u8FED\u4EE3\u5BF9\u8C61");
  }
  for (const [name, value] of [["minAgeMs", minAgeMs], ["now", now]]) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new TypeError(`gc: ${name} \u53EA\u80FD\u4E0D\u4F20\uFF08\u8D70\u9ED8\u8BA4\uFF09\u6216\u4F20\u975E\u8D1F\u6709\u9650\u6570\u5B57\uFF0C\u62FF\u5230 ${String(value)}\u2014\u2014NaN/null \u8FD9\u7C7B\u503C\u4F1A\u8BA9\u65B0\u9C9C\u8C41\u514D\u9759\u9ED8\u5931\u6548\uFF0C\u4E0D\u80FD\u5E26\u75C5\u8DD1`);
    }
  }
  const used = /* @__PURE__ */ new Set();
  let nonStringChunk = false;
  try {
    for await (const chunk of refSources) {
      if (chunk == null) continue;
      if (typeof chunk !== "string") {
        nonStringChunk = true;
        break;
      }
      for (const ref of extractRefs(chunk, prefix)) used.add(ref.slice(prefix.length));
    }
  } catch {
    return { deleted: 0, kept: 0, keptBoundary: 0, aborted: true };
  }
  if (nonStringChunk) throw new TypeError("gc: refSources \u53EA\u80FD\u5410\u5B57\u7B26\u4E32\uFF08\u6574\u884C\u5BF9\u8C61\u8BF7\u81EA\u5DF1 JSON.stringify \u540E\u518D\u5410\uFF09");
  let ids;
  try {
    ids = await adapter.keys();
  } catch {
    return { deleted: 0, kept: 0, keptBoundary: 0, aborted: true };
  }
  let deleted = 0;
  let kept = 0;
  let keptBoundary = 0;
  const usedIds = [...used];
  for (const id of ids) {
    if (used.has(id)) {
      kept++;
      continue;
    }
    if (!isIdCharset(id)) {
      kept++;
      continue;
    }
    const ts = parseIdTimestamp(id, now);
    if (ts !== null && now - ts < minAgeMs) {
      kept++;
      continue;
    }
    if (usedIds.some((u) => u.startsWith(id) || id.startsWith(u))) {
      kept++;
      keptBoundary++;
      continue;
    }
    try {
      await adapter.delete(id);
      deleted++;
    } catch {
      kept++;
    }
  }
  return { deleted, kept, keptBoundary, aborted: false };
}

// src/content-scan.js
async function hashBlob(blob) {
  if (!blob || typeof blob.arrayBuffer !== "function") {
    throw new TypeError("hashBlob: \u9700\u8981 Blob");
  }
  return hashBytes(await blob.arrayBuffer());
}
async function hashBytes(buffer) {
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (!subtle) throw new Error("hashBlob: \u5F53\u524D\u73AF\u5883\u6CA1\u6709 crypto.subtle\uFF08\u6D4F\u89C8\u5668\u91CC\u5B83\u53EA\u5728 https / localhost \u8FD9\u7C7B\u5B89\u5168\u4E0A\u4E0B\u6587\u53EF\u7528\uFF09");
  const bytes = new Uint8Array(await subtle.digest("SHA-256", buffer));
  let hex = "";
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
  return hex;
}
async function runContentScan({ adapter, prefix }, opts) {
  const { onProgress } = opts || {};
  if (onProgress !== void 0 && typeof onProgress !== "function") {
    throw new TypeError("scanContent: onProgress \u53EA\u80FD\u4E0D\u4F20\uFF0C\u6216\u8005\u4F20\u4E00\u4E2A\u51FD\u6570");
  }
  let ids;
  try {
    ids = await adapter.keys();
  } catch {
    return { byHash: /* @__PURE__ */ new Map(), duplicateGroups: [], scanned: 0, skipped: 0, wastedBytes: 0, aborted: true };
  }
  const total = ids.length;
  const now = Date.now();
  const buckets = /* @__PURE__ */ new Map();
  let scanned = 0;
  let skipped = 0;
  let done = 0;
  for (const id of ids) {
    try {
      if (!isIdCharset(id)) {
        skipped++;
        continue;
      }
      const blob = await adapter.get(id);
      if (!blob || typeof blob.arrayBuffer !== "function") {
        skipped++;
        continue;
      }
      const buffer = await blob.arrayBuffer();
      const hash = await hashBytes(buffer);
      let bucket = buckets.get(hash);
      if (!bucket) {
        bucket = { size: buffer.byteLength, entries: [] };
        buckets.set(hash, bucket);
      }
      bucket.entries.push({ id, ts: parseIdTimestamp(id, now) });
      scanned++;
    } catch {
      skipped++;
    } finally {
      done++;
      onProgress?.(done, total);
    }
  }
  const byHash = /* @__PURE__ */ new Map();
  const duplicateGroups = [];
  let wastedBytes = 0;
  for (const [hash, bucket] of buckets) {
    bucket.entries.sort(compareByAge);
    const tokens = bucket.entries.map((e) => prefix + e.id);
    byHash.set(hash, tokens);
    if (tokens.length > 1) {
      const duplicates = tokens.slice(1);
      const groupWasted = bucket.size * duplicates.length;
      wastedBytes += groupWasted;
      duplicateGroups.push({ canonical: tokens[0], duplicates, size: bucket.size, wastedBytes: groupWasted });
    }
  }
  duplicateGroups.sort((a, b) => b.wastedBytes - a.wastedBytes || compareId(a.canonical, b.canonical));
  return { byHash, duplicateGroups, scanned, skipped, wastedBytes, aborted: false };
}
function compareByAge(a, b) {
  const ta = a.ts === null ? Infinity : a.ts;
  const tb = b.ts === null ? Infinity : b.ts;
  if (ta !== tb) return ta < tb ? -1 : 1;
  return compareId(a.id, b.id);
}
function compareId(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// src/store.js
function createBlobStore(options) {
  const { adapter, prefix = DEFAULT_PREFIX } = options || {};
  if (!adapter) throw new TypeError("createBlobStore: adapter is required");
  if (typeof prefix !== "string" || !prefix) throw new TypeError("createBlobStore: prefix must be a non-empty string");
  const isRef = (v) => typeof v === "string" && v.startsWith(prefix);
  const idOf = (ref) => ref.slice(prefix.length);
  const store = {
    prefix,
    isRef,
    /**
     * 存入 Blob，返回令牌。适配器失败会上抛。
     * @param {Blob} blob
     * @returns {Promise<string>}
     * @throws {TypeError} 入参不是 Blob——非 Blob 往往能被适配器存下，但 get 侧会归一成
     *   null，等于静默产出一个永远解析为空的死令牌。编程错误吵着抛；
     *   跨 realm 的 instanceof 不可靠，按能力鸭子判定。
     */
    async put(blob) {
      if (!blob || typeof blob.arrayBuffer !== "function" || typeof blob.slice !== "function") {
        throw new TypeError("put: \u9700\u8981 Blob\uFF1Bdata URL \u5B57\u7B26\u4E32\u8BF7\u8D70 migrateDataUrl");
      }
      const id = genId();
      await adapter.put(id, blob);
      return prefix + id;
    },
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
    async restore(token, blob) {
      if (!isRef(token)) {
        throw new TypeError(`restore: \u9700\u8981\u672C store \u524D\u7F00\u7684\u4EE4\u724C\uFF08\u5F62\u5982 ${prefix}<id>\uFF09`);
      }
      if (!isIdCharset(idOf(token))) {
        throw new TypeError("restore: \u4EE4\u724C id \u987B\u975E\u7A7A\u4E14\u5B8C\u6574\u843D\u5728 [A-Za-z0-9_] \u5185\u2014\u2014\u5B57\u7B26\u96C6\u5916\u7684 id \u5F15\u7528\u63D0\u53D6\u4E0D\u5168\u3001GC \u6C38\u4E0D\u80FD\u56DE\u6536");
      }
      if (!blob || typeof blob.arrayBuffer !== "function" || typeof blob.slice !== "function") {
        throw new TypeError("restore: \u9700\u8981 Blob");
      }
      await adapter.put(idOf(token), blob);
    },
    /**
     * 令牌 → Blob。非令牌 / 不存在 / 读失败一律 null。
     * @param {unknown} token
     * @returns {Promise<Blob | null>}
     */
    async get(token) {
      if (!isRef(token)) return null;
      try {
        return await adapter.get(idOf(token)) ?? null;
      } catch {
        return null;
      }
    },
    /**
     * best-effort 删除；非令牌不动，失败静默。
     * @param {unknown} token
     * @returns {Promise<void>}
     */
    async delete(token) {
      if (!isRef(token)) return;
      try {
        await adapter.delete(idOf(token));
      } catch {
      }
    },
    /**
     * 令牌 → data URL；非令牌透传；Blob 已丢、或读到的 Blob 编码失败同样返回空串（别把死令牌当 src 用）。
     * @param {string} value
     * @returns {Promise<string>}
     */
    async resolveToDataUrl(value) {
      if (!isRef(value)) return value;
      const blob = await store.get(value);
      if (!blob) return "";
      try {
        return await blobToDataUrl(blob);
      } catch {
        return "";
      }
    },
    /**
     * data URL → 令牌；失败回退原串，调用方永远拿到可渲染的值。
     * @param {string} dataUrl
     * @returns {Promise<string>}
     */
    async migrateDataUrl(dataUrl) {
      try {
        return await store.put(dataUrlToBlob(dataUrl));
      } catch {
        return dataUrl;
      }
    },
    /** 深度遍历对象树，令牌原地替换成 data URL（备份导出前调用）。 */
    async resolveDeep(root) {
      return resolveDeep(store, root);
    },
    /**
     * 内容查重：扫全库、按内容哈希分组，找出哪些令牌指着同一份内容。纯只读，语义见 content-scan.js。
     * 合并引用由宿主自己做（引用面长什么样只有宿主知道），合并完多出来的 Blob 交给 GC 收。
     * @param {import('./content-scan.js').ContentScanOptions} [opts]
     * @returns {Promise<import('./content-scan.js').ContentScanResult>}
     */
    async scanContent(opts) {
      return runContentScan({ adapter, prefix }, opts);
    },
    /**
     * 孤儿 GC，语义见 gc.js。
     * @param {import('./gc.js').GcOptions} opts
     * @returns {Promise<import('./gc.js').GcResult>}
     */
    async gc(opts) {
      return runGc({ adapter, prefix }, opts);
    }
  };
  return store;
}
async function resolveDeep(store, root) {
  if (root === null || typeof root !== "object") return;
  const hits = [];
  const seen = /* @__PURE__ */ new WeakSet();
  const stack = [root];
  while (stack.length) {
    const node = stack.pop();
    if (seen.has(node)) continue;
    seen.add(node);
    if (ArrayBuffer.isView(node)) continue;
    const keys = Object.keys(node);
    for (const key of keys) {
      const v = node[key];
      if (store.isRef(v)) {
        hits.push({ container: node, key, ref: v });
      } else if (v !== null && typeof v === "object") {
        stack.push(v);
      }
    }
  }
  if (!hits.length) return;
  const cache = /* @__PURE__ */ new Map();
  for (const { container, key, ref } of hits) {
    let dataUrl = cache.get(ref);
    if (dataUrl === void 0) {
      dataUrl = await store.resolveToDataUrl(ref);
      cache.set(ref, dataUrl);
    }
    container[key] = dataUrl;
  }
}

// src/idb-adapter.js
function createIdbAdapter(dbName, { storeName = "blobs" } = {}) {
  if (typeof dbName !== "string" || !dbName) {
    throw new TypeError("createIdbAdapter: dbName must be a non-empty string");
  }
  let dbPromise = null;
  const open = () => {
    if (!dbPromise) {
      let pending;
      const dropCache = () => {
        if (dbPromise === pending) dbPromise = null;
      };
      pending = new Promise((resolve, reject) => {
        const req = indexedDB.open(dbName, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
        };
        req.onsuccess = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(storeName)) {
            db.close();
            reject(new Error(`createIdbAdapter: \u5E93 "${dbName}" \u5DF2\u5B58\u5728\u4F46\u6CA1\u6709 store "${storeName}"\u2014\u2014\u4E00\u4E2A dbName \u53EA\u6709\u9996\u6B21\u521B\u5EFA\u65F6\u7684 storeName \u751F\u6548\uFF0C\u8981\u53E6\u4E00\u4E2A store \u8BF7\u6362 dbName`));
            return;
          }
          db.onversionchange = () => {
            db.close();
            dropCache();
          };
          db.onclose = dropCache;
          resolve(db);
        };
        req.onerror = () => reject(req.error || new Error("indexedDB open failed"));
      });
      pending.catch(dropCache);
      dbPromise = pending;
    }
    return dbPromise;
  };
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(storeName, mode);
      const req = fn(t.objectStore(storeName));
      t.oncomplete = () => resolve(req && req.result);
      t.onerror = () => reject(req && req.error || t.error || new Error("transaction failed"));
      t.onabort = () => reject(t.error || req && req.error || new Error("transaction aborted"));
    });
  };
  return {
    get: (id) => tx("readonly", (s) => s.get(id)).then((v) => v instanceof Blob ? v : null),
    put: (id, blob) => tx("readwrite", (s) => s.put(blob, id)).then(() => void 0),
    delete: (id) => tx("readwrite", (s) => s.delete(id)).then(() => void 0),
    keys: () => tx("readonly", (s) => s.getAllKeys()).then((ks) => ks.map(String))
  };
}
