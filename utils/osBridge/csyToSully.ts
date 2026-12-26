/**
 * OS-Bridge · CSY → SullyOS 转换
 *
 * 从独立桥工具 OS-Bridge v4 移植。职责：
 * 1) buildSullyDataFromCsy：CSY 顶层对象 → SullyOS 导入端认识的顶层对象
 *    （vectorMemories → memoryNodes + memoryVectors 向量内联、
 *      graphData.relations → memoryLinks 去悬空边、表名按 FIELD_MAP 换、
 *      副 API 注入 emotionConfig.api / embedding 写入 memoryPalaceConfig）
 * 2) packSullyImportZip：转换结果 + 源包 assets 引用 → 内存 SullyOS 导入 ZIP
 *    （data.json + assets/*，直接喂 importSystem 走既有导入管线，不必落盘中转）
 *
 * 关键纪律：顶层绝不能出现 vectorMemories / extraLocalStorageConfig / graphData，
 * 否则被导入端 assertSupportedSullyBackup 判定为第三方包直接拒收。
 */
import JSZip from 'jszip';
import {
    BridgeLog, BridgeOptions, FIELD_MAP, SECRET_KEYS, SINGLETON_KEYS, THEME_KEYS,
    collectAssetRefs, filterByChar, filterCharMap, inferRoom,
} from './shared';
import { refineRoomsWithAI, type RoomApiConfig } from './roomRefine';

export interface CsyToSullyResult {
    /** 转换出的顶层对象（已剔除 SullyOS 不认识的来源字段），条目总数 */
    data: Record<string, any>;
    totalItems: number;
    /** 导入包文件名（基于源文件名 + 角色 label） */
    filename: string;
}

/** AI 精分房间的可选参数（未提供或未配 key 时用规则版 inferRoom 兜底）。 */
export interface AiRoomOptions {
    api: RoomApiConfig;
}

/** CSY vectorMemories → SullyOS memoryNodes + memoryVectors（向量内联，不需要 bin）。 */
function buildMemories(data: any, opt: BridgeOptions, known: Set<string>, log: BridgeLog) {
    const memoryNodes: any[] = [];
    const memoryVectors: any[] = [];
    let srcMems: any[] = data.vectorMemories || [];
    if (opt.charId !== 'all') srcMems = srcMems.filter((vm: any) => vm.charId === opt.charId);
    else if (opt.dropOrphan) srcMems = srcMems.filter((vm: any) => !vm.charId || known.has(vm.charId));

    for (const vm of srcMems) {
        const sullyId = 'csy_' + vm.id;
        memoryNodes.push({
            id: sullyId,
            charId: vm.charId,
            content: (vm.title ? vm.title + ': ' : '') + (vm.content || ''),
            room: inferRoom(vm),
            tags: ['CSY迁移'].concat(vm.title ? [vm.title] : []),
            importance: (vm.importance != null) ? vm.importance : 5,
            mood: 'neutral',
            embedded: Array.isArray(vm.vector) && vm.vector.length > 0,
            createdAt: vm.createdAt || Date.now(),
            lastAccessedAt: vm.lastMentioned || vm.createdAt || Date.now(),
            accessCount: vm.mentionCount || 0,
            origin: 'system',
            archived: false,
            legacyCsy: Object.assign({
                originalId: vm.id,
                title: vm.title || '',
                originalContent: vm.content || '',
                source: vm.source || 'import',
                salienceScore: vm.salienceScore || 0,
            }, vm.modelId ? { modelId: vm.modelId } : {},
               vm.sourceMessageIds ? { sourceMessageIds: vm.sourceMessageIds } : {}),
        });
        if (Array.isArray(vm.vector) && vm.vector.length > 0) {
            memoryVectors.push({
                memoryId: sullyId,
                charId: vm.charId,
                dimensions: vm.vector.length,
                model: vm.modelId || 'unknown',
                vector: vm.vector,
            });
        }
    }

    let total = 0;
    if (memoryNodes.length) {
        log(`memoryNodes ${memoryNodes.length} 条`);
        const rooms: Record<string, number> = {};
        memoryNodes.forEach(n => { rooms[n.room] = (rooms[n.room] || 0) + 1; });
        log('  房间分布 ' + Object.entries(rooms).map(([k, v]) => `${k}:${v}`).join(' '));
        total += memoryNodes.length;
    }
    if (memoryVectors.length) log(`memoryVectors ${memoryVectors.length} 条（向量内联）`);

    // 关联：graphData.relations -> memoryLinks，过滤悬空边
    const rels = (data.graphData && Array.isArray(data.graphData.relations)) ? data.graphData.relations : [];
    const idSet = new Set(memoryNodes.map(n => n.id));
    const links = rels
        .filter((r: any) => idSet.has('csy_' + r.source_id) && idSet.has('csy_' + r.target_id))
        .map((r: any, i: number) => ({
            id: 'ml_' + Date.now() + '_' + i,
            sourceId: 'csy_' + r.source_id,
            targetId: 'csy_' + r.target_id,
            type: r.relation === 'temporal_adjacent' ? 'temporal' : 'emotional',
            strength: (r.weight != null) ? r.weight : 0.3,
        }));
    if (links.length) {
        log(`memoryLinks ${links.length} 条（原 ${rels.length}，已去悬空边）`);
        total += links.length;
    }

    return { memoryNodes, memoryVectors, memoryLinks: links, total };
}

/** CSY 顶层对象 → SullyOS 导入端顶层对象。 */
export async function buildSullyDataFromCsy(data: any, origName: string, opt: BridgeOptions, log: BridgeLog, aiRoom?: AiRoomOptions): Promise<CsyToSullyResult> {
    const out: Record<string, any> = {};
    let totalItems = 0;

    const known = new Set<string>((data.characters || []).map((c: any) => c.id));
    const scope = opt.charId;

    // ① 记忆三件套
    const mem = buildMemories(data, opt, known, log);
    if (mem.memoryNodes.length) out.memoryNodes = mem.memoryNodes;
    if (mem.memoryVectors.length) out.memoryVectors = mem.memoryVectors;
    if (mem.memoryLinks.length) out.memoryLinks = mem.memoryLinks;
    totalItems += mem.total;

    // ② 其余顶层数组：按映射表换成 SullyOS 的顶层字段名
    for (const [name, items] of Object.entries(data)) {
        if (!Array.isArray(items) || items.length === 0) continue;
        if (name === 'vectorMemories') continue;

        let outItems: any[] = items;
        if (name === 'characters') {
            if (scope !== 'all') outItems = items.filter((c: any) => c.id === scope);
            // 副 API 注入 emotionConfig.api
            if (!opt.dropSecret && data.extraLocalStorageConfig && data.extraLocalStorageConfig.sub_api_key) {
                const el = data.extraLocalStorageConfig;
                outItems = outItems.map((c: any) => {
                    const clone = Object.assign({}, c);
                    clone.emotionConfig = Object.assign({ enabled: true }, clone.emotionConfig || {}, {
                        api: { baseUrl: el.sub_api_base_url || '', apiKey: el.sub_api_key || '', model: el.sub_api_model || '' },
                    });
                    return clone;
                });
                log('characters 已注入副 API 到 emotionConfig.api');
            }
        } else {
            outItems = filterByChar(items, scope, known, opt.dropOrphan);
        }

        if (outItems.length === 0) continue;
        const field = FIELD_MAP[name] || name;
        if (opt.dropTheme && THEME_KEYS.includes(field)) { log(`跳过 ${field}（整体外观）`); continue; }
        if (SINGLETON_KEYS.includes(field)) { log(`跳过 ${field}（单条记录表，避免覆盖目标库）`); continue; }
        out[field] = outItems;
        totalItems += outItems.length;
        const tag = field !== name ? `${name} → ${field}` : name;
        if (outItems.length !== items.length) log(`${tag} ${items.length} → ${outItems.length}`);
        else log(`${tag} ${outItems.length} 条`);
    }

    // ③ AI 精分房间（可选）：按官方七房间语义用 LLM 重分，规则版结果作兜底。
    //    关键词规则对批量记忆必然有误判（房间对应出错的主要来源），有 API 时建议开启。
    if (mem.memoryNodes.length && aiRoom?.api) {
        const changed = await refineRoomsWithAI(mem.memoryNodes as any, aiRoom.api, log);
        if (changed === 0) log('（AI 精分未生效，全部保留规则版房间分配）');
    }

    // ④ 配置类：直接放顶层，不再单独 metadata.json
    out.timestamp = Date.now();
    out.version = 3;
    for (const k of ['apiConfig', 'realtimeConfig', 'theme', 'socialAppData', 'userProfile', 'bankState', 'bankDollhouse']) {
        if (data[k] === undefined) continue;
        if (opt.dropSecret && SECRET_KEYS.includes(k)) { log(`跳过 ${k}（含密钥）`); continue; }
        if (opt.dropTheme && THEME_KEYS.includes(k)) { log(`跳过 ${k}（整体外观）`); continue; }
        if (SINGLETON_KEYS.includes(k)) { log(`跳过 ${k}（单条记录表，避免覆盖目标库）`); continue; }
        out[k] = (k === 'socialAppData' && data[k] && typeof data[k] === 'object')
            ? filterCharMap(data[k], scope, known, opt.dropOrphan)
            : data[k];
    }
    if (!opt.dropSecret && data.extraLocalStorageConfig &&
        (data.extraLocalStorageConfig.embedding_api_key || data.extraLocalStorageConfig.embedding_base_url)) {
        const el = data.extraLocalStorageConfig;
        out.memoryPalaceConfig = Object.assign({}, out.memoryPalaceConfig || {}, {
            embedding: {
                baseUrl: el.embedding_base_url || '', apiKey: el.embedding_api_key || '',
                model: el.embedding_model || '', dimensions: 1024,
            },
        });
        log('embedding 已写入 memoryPalaceConfig');
    }

    // 关键：顶层绝不能出现 vectorMemories / extraLocalStorageConfig / graphData，
    // 否则被导入端判定为第三方包直接拒收
    delete out.vectorMemories;
    delete out.extraLocalStorageConfig;
    delete out.graphData;

    const label = scope === 'all'
        ? 'all'
        : (((data.characters || []).find((c: any) => c.id === scope)?.name || scope) as string).replace(/[^\w\u4e00-\u9fa5-]/g, '');
    const filename = origName.replace(/\.(zip|json)$/i, '') + '_' + label + '_SullyOS.zip';
    return { data: out, totalItems, filename };
}

/** 把转换结果打成 SullyOS 导入 ZIP（data.json + 源包里被引用的 assets），返回 Blob。 */
export async function packSullyImportZip(
    converted: CsyToSullyResult,
    srcZip: JSZip | null,
    log: BridgeLog,
): Promise<Blob> {
    const zip = new JSZip();
    const json = JSON.stringify(converted.data);
    zip.file('data.json', json);
    log(`data.json ${(json.length / 1048576).toFixed(1)} MB`);

    // 按引用从源包搬 assets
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
    log(`完成，共 ${converted.totalItems} 条 · ${(blob.size / 1048576).toFixed(1)} MB`);
    return blob;
}
