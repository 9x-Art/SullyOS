/**
 * OS-Bridge · SullyOS → CSY 转换
 *
 * 从独立桥工具 OS-Bridge v4 移植。职责：
 * 1) parseSullyZip：解析 SullyOS v2 分片备份（stores/*.json + 向量 bin + 索引 + metadata）
 * 2) getVector：按 memory_vectors.index.json 的偏移从 bin 里切出 Float32 向量
 * 3) sullyNodeToCsyMemory / buildCsyJsonFromSully：memoryNodes → vectorMemories（还原
 *    legacyCsy 里的原始 title/content）、memoryLinks → graphData.relations（去悬空边）
 * 4) packCsyZip：data.json + 被引用的 assets → CSY 包 Blob
 */
import JSZip from 'jszip';
import {
    BridgeLog, BridgeOptions, SECRET_KEYS, THEME_KEYS,
    collectAssetRefs, filterByChar, filterCharMap, splitTitleContent, stripCsy,
} from './shared';

/** parseSullyZip 的解析结果（喂给 buildCsyJsonFromSully）。 */
export interface ParsedSullyBackup {
    manifest: any;
    stores: Record<string, any[]>;
    vectors: Uint8Array | null;
    vectorsIndex: Array<{ memoryId: string; byteOffset: number; byteLength: number }> | null;
    meta: any;
}

/** 解析 SullyOS v2 分片备份 ZIP。 */
export async function parseSullyZip(zip: JSZip, log: BridgeLog): Promise<ParsedSullyBackup> {
    const files = Object.keys(zip.files).filter(f => !f.startsWith('__MACOSX') && !f.endsWith('/'));
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));

    const stores: Record<string, any[]> = {};
    const storeFiles = files.filter(f => f.startsWith('stores/') && f.endsWith('.json') && !f.includes('memory_vectors'));
    for (const sf of storeFiles) {
        const name = sf.replace('stores/', '').replace(/\.\d+\.json$/, '');
        try {
            const data = JSON.parse(await zip.file(sf)!.async('string'));
            if (!stores[name]) stores[name] = [];
            stores[name].push(...(Array.isArray(data) ? data : [data]));
        } catch { /* 单片损坏不阻塞其它表 */ }
    }

    let vectors: Uint8Array | null = null;
    const vecBin = files.find(f => f.includes('memory_vectors.bin') || f.includes('vectors_'));
    if (vecBin) {
        vectors = await zip.file(vecBin)!.async('uint8array');
        log(`向量 ${vectors.length} bytes`);
    }
    let vectorsIndex: ParsedSullyBackup['vectorsIndex'] = null;
    const vecIdx = files.find(f => f.includes('memory_vectors.index.json'));
    if (vecIdx) vectorsIndex = JSON.parse(await zip.file(vecIdx)!.async('string'));

    let meta: any = null;
    if (files.includes('metadata.json')) {
        try { meta = JSON.parse(await zip.file('metadata.json')!.async('string')); log('metadata 已读取'); } catch { /* ignore */ }
    }

    log(`数据表 ${Object.keys(stores).length} 个 · 共 ${Object.values(stores).reduce((s, a) => s + a.length, 0)} 条`);
    return { manifest, stores, vectors, vectorsIndex, meta };
}

/** 按 memoryId 从向量 bin 里切出 Float32 数组（小端）。找不到返回空数组。 */
export function getVector(
    memoryId: string,
    vectors: Uint8Array | null,
    vectorsIndex: ParsedSullyBackup['vectorsIndex'],
): number[] {
    if (!vectors || !vectorsIndex || !Array.isArray(vectorsIndex)) return [];
    const e = vectorsIndex.find(x => x.memoryId === memoryId);
    if (!e) return [];
    const n = Math.floor(e.byteLength / 4);
    const view = new DataView(vectors.buffer, vectors.byteOffset + e.byteOffset, e.byteLength);
    const out = new Array<number>(n);
    for (let i = 0; i < n; i++) out[i] = view.getFloat32(i * 4, true);
    return out;
}

/** SullyOS 记忆节点 → CSY vectorMemory（优先还原 legacyCsy 里的原始形态）。 */
export function sullyNodeToCsyMemory(n: any, vec: number[]): any {
    const legacy = n.legacyCsy;
    const base = {
        charId: n.charId,
        importance: (n.importance != null) ? n.importance : 5,
        mentionCount: n.accessCount || 0,
        lastMentioned: n.lastAccessedAt || 0,
        createdAt: n.createdAt,
        vector: vec || [],
        evidenceStatus: 'legacy',
        syncState: 'local',
        cloudSynced: false,
        salienceScore: 0,
        updatedAt: n.lastAccessedAt || n.createdAt,
    };
    if (legacy && legacy.originalId) {
        return Object.assign(base, {
            id: legacy.originalId,
            title: legacy.title || splitTitleContent(n.content).title,
            content: legacy.originalContent || n.content,
            source: legacy.source || 'import',
            salienceScore: legacy.salienceScore || 0,
        }, legacy.modelId ? { modelId: legacy.modelId } : {},
           legacy.sourceMessageIds ? { sourceMessageIds: legacy.sourceMessageIds } : {});
    }
    const tc = splitTitleContent(n.content);
    return Object.assign(base, { id: n.id, title: tc.title, content: tc.content, source: 'import' });
}

/** SullyOS 解析结果 → CSY data.json 字符串。返回 null 表示没有任何可导出的内容。 */
export function buildCsyJsonFromSully(parsed: ParsedSullyBackup, origName: string, opt: BridgeOptions, log: BridgeLog): { json: string; totalItems: number; filename: string } | null {
    const stores = parsed.stores || {};
    const scope = opt.charId;
    const known = new Set<string>((stores.characters || []).map((c: any) => c.id));
    let totalItems = 0;

    // 记忆：memoryNodes → vectorMemories（带向量）
    let nodes: any[] = stores.memoryNodes || [];
    if (scope !== 'all') nodes = nodes.filter(n => n.charId === scope);
    else if (opt.dropOrphan) nodes = nodes.filter(n => !n.charId || known.has(n.charId));

    const vectorMemories = nodes.map(n => sullyNodeToCsyMemory(n, getVector(n.id, parsed.vectors, parsed.vectorsIndex)));
    const withVec = vectorMemories.filter(v => v.vector && v.vector.length).length;
    if (vectorMemories.length) log(`vectorMemories ${vectorMemories.length} 条（含向量 ${withVec}）`);

    // 关联：memoryLinks → graphData.relations，过滤悬空边
    const idSet = new Set(vectorMemories.map(v => v.id));
    const relMap: Record<string, string> = { temporal: 'temporal_adjacent', emotional: '高度相关' };
    const relations = (stores.memoryLinks || [])
        .map(l => ({
            source_id: stripCsy(l.sourceId),
            target_id: stripCsy(l.targetId),
            relation: relMap[l.type] || l.type || '高度相关',
            weight: (l.strength != null) ? l.strength : 0.3,
            created_at: Date.now(),
        }))
        .filter(r => idSet.has(String(r.source_id)) && idSet.has(String(r.target_id)));
    if (relations.length) log(`graphData.relations ${relations.length} 条`);

    // 其余 stores 数组表：按角色筛选后原字段名输出
    const parts: string[] = [];
    parts.push('"timestamp":' + JSON.stringify(parsed.manifest?.createdAt || Date.now()));
    parts.push('"version":3');

    for (const [name, items] of Object.entries(stores)) {
        if (!Array.isArray(items) || items.length === 0) continue;
        if (name === 'memoryNodes' || name === 'memoryLinks') continue;
        let out = (name === 'characters' && scope !== 'all')
            ? items.filter((c: any) => c.id === scope)
            : filterByChar(items, scope, known, opt.dropOrphan);
        if (out.length === 0) continue;
        if (opt.dropTheme && THEME_KEYS.includes(name)) { log(`跳过 ${name}（整体外观）`); continue; }
        parts.push(JSON.stringify(name) + ':' + JSON.stringify(out));
        totalItems += out.length;
        if (out.length !== items.length) log(`${name} ${items.length} → ${out.length}`);
        else log(`${name} ${out.length} 条`);
    }

    if (vectorMemories.length) { parts.push('"vectorMemories":' + JSON.stringify(vectorMemories)); totalItems += vectorMemories.length; }
    if (relations.length) { parts.push('"graphData":' + JSON.stringify({ relations, l1Memories: [] })); totalItems += relations.length; }

    // metadata 里的配置类
    if (parsed.meta) {
        for (const k of ['apiConfig', 'realtimeConfig', 'theme', 'socialAppData', 'userProfile', 'bankState', 'bankDollhouse']) {
            if (parsed.meta[k] === undefined) continue;
            if (opt.dropSecret && SECRET_KEYS.includes(k)) { log(`跳过 ${k}（含密钥）`); continue; }
            if (opt.dropTheme && THEME_KEYS.includes(k)) { log(`跳过 ${k}（整体外观）`); continue; }
            const v = (k === 'socialAppData' && parsed.meta[k] && typeof parsed.meta[k] === 'object')
                ? filterCharMap(parsed.meta[k], scope, known, opt.dropOrphan)
                : parsed.meta[k];
            parts.push(JSON.stringify(k) + ':' + JSON.stringify(v));
        }

        // 副 API / embedding 反向还原到 extraLocalStorageConfig
        if (!opt.dropSecret) {
            const extra: Record<string, any> = {};
            const chars: any[] = stores.characters || [];
            const sullyChar = chars.find(c => c.id === 'preset-sully-v2') || chars.find(c => c.emotionConfig && c.emotionConfig.api);
            const emoApi = sullyChar && sullyChar.emotionConfig && sullyChar.emotionConfig.api;
            if (emoApi && (emoApi.apiKey || emoApi.baseUrl)) {
                extra.sub_api_key = emoApi.apiKey || '';
                extra.sub_api_base_url = emoApi.baseUrl || '';
                extra.sub_api_model = emoApi.model || '';
                log('副 API 已写入 extraLocalStorageConfig');
            }
            const mp = parsed.meta.memoryPalaceConfig && parsed.meta.memoryPalaceConfig.embedding;
            if (mp && (mp.apiKey || mp.baseUrl)) {
                extra.embedding_provider = 'openai';
                extra.embedding_api_key = mp.apiKey || '';
                extra.embedding_base_url = mp.baseUrl || '';
                extra.embedding_model = mp.model || '';
                log('embedding 已写入 extraLocalStorageConfig');
            }
            if (Object.keys(extra).length) parts.push('"extraLocalStorageConfig":' + JSON.stringify(extra));
        }
    }

    const json = '{' + parts.join(',') + '}';
    log(`data.json ${(json.length / 1048576).toFixed(1)} MB`);

    const label = scope === 'all'
        ? 'all'
        : (((stores.characters || []).find((c: any) => c.id === scope)?.name || scope) as string).replace(/[^\w\u4e00-\u9fa5-]/g, '');
    const filename = origName.replace(/\.(zip|json)$/i, '') + '_' + label + '_CSY.zip';
    return { json, totalItems, filename };
}

/** CSY data.json + 源包被引用的 assets → CSY 包 Blob。 */
export async function packCsyZip(json: string, srcZip: JSZip | null, totalItems: number, filename: string, log: BridgeLog): Promise<Blob> {
    const zip = new JSZip();
    zip.file('data.json', json);
    if (srcZip) {
        const refs = collectAssetRefs(json);
        let copied = 0, missing = 0;
        for (const p of refs) {
            const f = srcZip.file(p);
            if (f) { zip.file(p, await f.async('uint8array')); copied++; }
            else missing++;
        }
        if (refs.size) log(`assets 引用 ${refs.size} 个，复制 ${copied}${missing ? `，缺失 ${missing}` : ''}`);
    }
    log('打包 …');
    const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    log(`完成，共 ${totalItems} 条 · ${(blob.size / 1048576).toFixed(1)} MB`);
    return blob;
}
