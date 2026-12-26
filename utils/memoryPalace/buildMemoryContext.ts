/**
 * 统一的「记忆上下文」适配层（2026-11-14，T2-P0）。
 *
 * 背景：私聊/见面/群聊走 `injectMemoryPalace`（utils/chatRequestPayload.ts:254），
 * 但它有强副作用——会改写 char.memoryPalaceInjection / roomPlatesInjection，
 * 这两个字段还会被 saveCharacter 持久化（utils/context.ts:253 自认）。
 * 番外、剧场、票根、信件这些「旁路」直接调 `retrieveMemories`，又绕开了门牌、
 * featureFlags、失败兜底；当前可达的 qs 番外更是完全没接记忆宫殿。
 *
 * 本模块提供一个**无副作用**的统一入口：
 *  - 门牌（常驻语义层）+ 本次召回（向量 85% / BM25 15%）一次拿齐；
 *  - 通过 recallReceipts 拿到「本次实际用了哪几条记忆」，给取材回执用；
 *  - 统一 guard（宫殿开关 / embedding 配置）、统一失败原因、统一长度上限；
 *  - 不写 char、不推进水位、不碰 featureFlags 快照（快照仍由 inject 内部 trace 处理）。
 *
 * 主聊链路保持原样；旁路可逐个迁移到本函数（帷境/剧场有各自的取材档位与
 * actor 级语义，留后续单独验收）。
 */
import type { Message } from '../../types';
import { retrieveMemories, getEmbeddingConfig, getRemoteVectorConfig } from './pipeline';
import { buildRoomPlatesInjection } from './roomPlates';
import { getLatestRecallReceipt } from './recallReceipts';
import { MemoryNodeDB } from './db';
import { reportMemoryStatus } from './statusStore';

export interface MemorySourcePreview {
    /** 记忆节点 id */
    id: string;
    /** 截断后的正文摘要，供取材回执展示 */
    text: string;
}

export interface MemoryContextResult {
    /** 可直接注入 prompt 的文本（门牌 + 召回） */
    context: string;
    /** 本次实际注入的记忆节点，供「取材回执」展示 */
    sources: MemorySourcePreview[];
    status: 'ok' | 'empty' | 'skipped' | 'error';
    /** skipped / error 时说明为什么没拿到记忆（给记忆状态灯用） */
    reason?: string;
}

export interface BuildMemoryContextInput {
    charId: string;
    charName?: string;
    /** char.memoryPalaceEnabled */
    enabled?: boolean;
    /** char.embeddingConfig（全局 localStorage 配置缺失时回退） */
    charEmbeddingConfig?: { baseUrl?: string; apiKey?: string; model?: string; dimensions?: number };
    personalityStyle?: 'emotional' | 'narrative' | 'imagery' | 'analytical';
    ruminationTendency?: number;
    /** 当前情绪 buff 名（actor 级语义，传给检索做 mood 偏向；旁路如剧场按角色传） */
    buffName?: string;
    /** 近期对话，用来生成检索 spike；旁路没有就传 [] */
    recentMessages?: Message[];
    /** 主题线索（番外用世界设定 / 信件用事件标题） */
    queryHint?: string;
    userName?: string;
    /** 场景标签，仅用于日志 */
    entryPoint?: string;
    /** 调用方自己拼门牌时传 false，避免重复 */
    includeRoomPlates?: boolean;
    /** formatter 输出的记忆条数上限 */
    maxOutputItems?: number;
    /** 整段注入的字符上限，防长 prompt 膨胀 */
    maxChars?: number;
    /** 召回文本前是否加「### 记忆宫殿」小标题；旁路已有自己的包裹层（如剧场信封）时传 false */
    wrapHeader?: boolean;
    /**
     * 记忆作用域过滤（T3-A）：只召回 scope 命中的节点（无 scope 旧节点视同 private）。
     * 不传 = 不过滤（等价于全部可见，主聊既有行为）。
     *  - 角色本人主聊/旁路：['private', 'shared']
     *  - NPC 聊天：['shared', 'rumor']
     *  - 群聊共享块：['shared']
     */
    scopes?: Array<'private' | 'shared' | 'rumor'>;
}

const DEFAULT_MAX_CHARS = 6000;
const MAX_SOURCES = 20;

function result(
    status: MemoryContextResult['status'],
    reason?: string,
): MemoryContextResult {
    return { context: '', sources: [], status, reason };
}

export async function buildMemoryContext(input: BuildMemoryContextInput): Promise<MemoryContextResult> {
    const { charId } = input;
    if (!charId) return result('skipped', '缺少角色 id');
    if (input.enabled === false) {
        reportMemoryStatus(charId, { status: 'skipped', reason: '该角色未开启记忆宫殿', chars: 0, ts: Date.now(), entryPoint: input.entryPoint });
        return result('skipped', '该角色未开启记忆宫殿');
    }

    // 配置来源与 injectMemoryPalace 完全一致：全局 localStorage 优先，回退角色级。
    const embedding = getEmbeddingConfig(input.charEmbeddingConfig);
    if (!embedding?.baseUrl || !embedding?.apiKey) {
        reportMemoryStatus(charId, { status: 'skipped', reason: '未配置记忆宫殿 embedding', chars: 0, ts: Date.now(), entryPoint: input.entryPoint });
        return result('skipped', '未配置记忆宫殿 embedding');
    }

    // retrieveMemories 内部（formatter.expandAndFormat）会写一条召回回执，
    // 用调用前的时间戳把它精确取回来，就是「本次用了哪几条」。
    const sinceTs = Date.now() - 1;
    try {
        const [plates, recalled] = await Promise.all([
            input.includeRoomPlates === false
                ? Promise.resolve('')
                : buildRoomPlatesInjection(charId, input.userName).catch(() => ''),
            retrieveMemories(
                input.recentMessages || [],
                charId,
                embedding,
                input.buffName,
                input.personalityStyle || 'emotional',
                input.ruminationTendency ?? 0.3,
                input.queryHint,
                input.userName,
                getRemoteVectorConfig(),
                input.charName,
                undefined,
                input.maxOutputItems || input.scopes
                    ? { formatterMaxOutputItems: input.maxOutputItems, allowedScopes: input.scopes }
                    : undefined,
            ),
        ]);

        const sources: MemorySourcePreview[] = [];
        const ids = [...new Set(getLatestRecallReceipt(charId, sinceTs)?.ids || [])].slice(0, MAX_SOURCES);
        for (const id of ids) {
            try {
                const node = await MemoryNodeDB.getById(id);
                const text = (node?.content || '').replace(/\s+/g, ' ').trim().slice(0, 70);
                sources.push({ id, text: text || '（正文已归档或不可读）' });
            } catch {
                sources.push({ id, text: '（正文读取失败）' });
            }
        }

        const parts: string[] = [];
        if (plates?.trim()) parts.push(plates.trim());
        if (recalled?.trim()) {
            const body = recalled.trim();
            parts.push(input.wrapHeader === false ? body : `### 记忆宫殿（本次召回，只作人物与关系的底色，不是本次剧情的事实）\n${body}`);
        }
        let context = parts.join('\n\n');
        const cap = input.maxChars ?? DEFAULT_MAX_CHARS;
        if (context.length > cap) context = `${context.slice(0, cap)}\n…（记忆过长已截断）`;

        const status = context ? 'ok' : 'empty';
        reportMemoryStatus(charId, {
            status,
            reason: context ? undefined : '本次没有召回到相关记忆',
            chars: context.length,
            ts: Date.now(),
            entryPoint: input.entryPoint,
        });
        return {
            context,
            sources,
            status,
            reason: context ? undefined : '本次没有召回到相关记忆',
        };
    } catch (e) {
        const reason = e instanceof Error ? e.message : String(e);
        console.warn(`[MemoryContext] ${input.entryPoint || 'unknown'} 召回失败：`, e);
        reportMemoryStatus(charId, { status: 'error', reason, chars: 0, ts: Date.now(), entryPoint: input.entryPoint });
        return result('error', reason);
    }
}
