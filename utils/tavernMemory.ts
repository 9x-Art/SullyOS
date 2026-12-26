/**
 * utils/tavernMemory.ts
 * 酒馆试点 App 的「记忆手动沉淀」写回（2026-12-20, P2-C）
 *
 * 设计约束（用户拍板：写回放 P2、不污染主聊）：
 *  - 只把用户**手动点「沉淀」**的酒馆楼层喂给记忆宫殿的提取管线，绝不自动、绝不随发送触发。
 *  - 复用 extractMemoriesFromBuffer + vectorizeAndStore（与交换日记 DiaryIngest 同款），
 *    但不调用 processNewMessages、不写 char.memories、不推进 mp_lastMsgId 水位——
 *    酒馆楼层是沙盒内容，沉淀结果只进记忆宫殿节点/向量，主聊上下文不受影响。
 *  - 防重复：用 localStorage 记录该会话已沉淀的楼层 id，重复点只沉淀新增楼层。
 *  - lightLLM 副 API + embedding 配置从 os_memory_palace_config 读（与项目全局一致）。
 */
import type { Message, CharacterProfile, UserProfile } from '../types';
import type { TavernMessage } from '../types';
import { extractMemoriesFromBuffer } from './memoryPalace/extraction';
import { vectorizeAndStore } from './memoryPalace/vectorStore';
import { getEmbeddingConfig, getRemoteVectorConfig, type LightLLMConfig } from './memoryPalace/pipeline';

export const TAVERN_SETTLED_KEY = 'sullyos_tavern_settled_v1';

/** 读取/写入已沉淀楼层 id（按 sessionId 分组） */
function readSettled(): Record<string, string[]> {
    try {
        const raw = localStorage.getItem(TAVERN_SETTLED_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
}

export function getSettledMessageIds(sessionId: string): string[] {
    return readSettled()[sessionId] || [];
}

/** 标记一批楼层已沉淀（幂等，重复 id 去重） */
export function markSettled(sessionId: string, ids: string[]): void {
    const all = readSettled();
    const set = new Set(all[sessionId] || []);
    ids.forEach(id => set.add(id));
    all[sessionId] = Array.from(set);
    try { localStorage.setItem(TAVERN_SETTLED_KEY, JSON.stringify(all)); } catch { /* 配额满忽略 */ }
}

/** 从全局配置读记忆宫殿副 API（lightLLM），与 DiaryIngest 同源 */
function readLightLLMConfig(): LightLLMConfig | null {
    try {
        const raw = localStorage.getItem('os_memory_palace_config');
        if (!raw) return null;
        const cfg = JSON.parse(raw);
        const l = cfg?.lightLLM;
        if (l?.baseUrl && l?.apiKey && l?.model) {
            return { baseUrl: l.baseUrl, apiKey: l.apiKey, model: l.model, fallbacks: l.fallbacks };
        }
    } catch { /* ignore */ }
    return null;
}

export interface SettleResult {
    status: 'ok' | 'nothing_new' | 'palace_disabled' | 'lightllm_missing' | 'embedding_missing' | 'no_memory' | 'error';
    stored: number;
    skipped: number;
    settledCount: number;
    message?: string;
}

/**
 * 手动沉淀：把未沉淀的酒馆楼层喂给记忆宫殿提取 + 向量化。
 * @param char 角色（需 memoryPalaceEnabled）
 * @param user 用户档案（取名字）
 * @param sessionId 会话 id（防重复分组）
 * @param messages 该会话全部楼层
 */
export async function settleTavernToPalace(
    char: CharacterProfile,
    user: UserProfile,
    sessionId: string,
    messages: TavernMessage[],
): Promise<SettleResult> {
    if (!char.memoryPalaceEnabled) return { status: 'palace_disabled', stored: 0, skipped: 0, settledCount: 0, message: '该角色未开启记忆宫殿' };

    const already = new Set(getSettledMessageIds(sessionId));
    const fresh = messages.filter(m => !already.has(m.id) && (m.content || '').trim());
    if (fresh.length === 0) return { status: 'nothing_new', stored: 0, skipped: 0, settledCount: 0, message: '没有新的楼层需要沉淀' };

    const light = readLightLLMConfig();
    if (!light) return { status: 'lightllm_missing', stored: 0, skipped: 0, settledCount: 0, message: '记忆宫殿副 API 未配置（设置 → 记忆宫殿 → 副 API）' };
    const embeddingConfig = getEmbeddingConfig(char.embeddingConfig);
    if (!embeddingConfig) return { status: 'embedding_missing', stored: 0, skipped: 0, settledCount: 0, message: 'Embedding 配置未就绪' };

    // 酒馆楼层 → 伪装成 Message（负数 id，不入库不冲突；与主聊消息体系兼容）
    const fakeMessages: Message[] = fresh.map((m, idx) => ({
        id: -(idx + 1),
        charId: char.id,
        role: m.role === 'user' ? 'user' : 'assistant',
        type: 'text',
        content: m.role === 'user'
            ? `【酒馆故事】${user?.name || '用户'}写道：\n${m.content.trim()}`
            : `【酒馆故事】${char.name}的叙述：\n${m.content.trim()}`,
        timestamp: m.createdAt,
    } as Message));

    let charContext = `[角色档案]\n名字: ${char.name}\n核心设定:\n${char.systemPrompt || '无'}\n`;
    if (char.worldview?.trim()) charContext += `世界观: ${char.worldview}\n`;
    charContext += `\n[用户档案]\n名字: ${user?.name || '用户'}\n\n[来源说明]\n这是来自【酒馆】试点 App 的长文故事楼层，由用户手动选择沉淀，不是普通聊天。\n`;

    try {
        const extracted = await extractMemoriesFromBuffer(
            fakeMessages, char.id, char.name, light, charContext, user?.name || '用户', [], [],
        );
        if (extracted.memories.length === 0) {
            // 没提取出记忆也标记已处理，避免每次点都重复跑 LLM
            markSettled(sessionId, fresh.map(m => m.id));
            return { status: 'no_memory', stored: 0, skipped: 0, settledCount: fresh.length, message: 'LLM 未从这些楼层提取出明确记忆（已标记处理）' };
        }
        const now = Date.now();
        for (const node of extracted.memories) {
            node.createdAt = now;
            node.lastAccessedAt = now;
            node.origin = 'system';
        }
        const result = await vectorizeAndStore(extracted.memories, embeddingConfig, getRemoteVectorConfig());
        markSettled(sessionId, fresh.map(m => m.id));
        return {
            status: 'ok', stored: result.stored, skipped: result.skipped, settledCount: fresh.length,
            message: `沉淀完成：提取 ${extracted.memories.length} 条，入宫 ${result.stored} 条，去重 ${result.skipped} 条`,
        };
    } catch (e) {
        console.error('[Tavern] 记忆沉淀失败:', e);
        return { status: 'error', stored: 0, skipped: 0, settledCount: 0, message: e instanceof Error ? e.message : String(e) };
    }
}
