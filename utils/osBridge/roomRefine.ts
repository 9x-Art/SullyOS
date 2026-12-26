/**
 * OS-Bridge · AI 精分记忆房间
 *
 * 背景：规则版 inferRoom 是纯关键词，一条记忆命中多个方向时只能按顺序武断取舍，
 * CSY 记忆批量进来会出现「房间对应出错」（用户实测）。
 *
 * 本模块按 SullyOS 官方房间语义（utils/memoryPalace/extraction.ts 的 LLM 房间分配指令）
 * 用 LLM 对转换出的记忆节点批量精分房间。分批请求、校验合法房间名、失败静默降级
 * 到规则版结果，绝不阻塞导入。
 */
import { safeFetchJson, extractContent } from '../safeApi';
import type { BridgeLog } from './shared';

/** 合法房间名（与 utils/memoryPalace/types.ts 的 MemoryRoom 一致）。 */
export const VALID_ROOMS = ['living_room', 'bedroom', 'study', 'user_room', 'self_room', 'attic', 'windowsill'] as const;

export interface RoomApiConfig {
    baseUrl: string;
    apiKey: string;
    model: string;
}

/** 每批喂给 LLM 的记忆条数（控制单次输出长度，防截断）。 */
const BATCH_SIZE = 40;

/** 内容截断长度（省 token，房间判定只需要大意）。 */
const SNIPPET_LEN = 80;

/**
 * 官方房间分配规则（措辞对齐 extraction.ts 的指令，去掉用户名插值改用泛指）。
 */
const ROOM_RULES = `房间分配规则（七个房间，模拟人脑七个脑区）：
- living_room（客厅）：纯日常琐事——不涉及重要人际关系、也不涉及深层情感。天气、吃啥、随口吐槽放这里。
- bedroom（卧室）：「我」和用户之间的亲密情感、深层羁绊、感动时刻（想念、表白、拥抱、纪念日这类两人之间的情感事件）。
- study（书房）：工作、学习、技能、职业相关。
- user_room（用户房间）：关于用户的一切个人信息和人际事件——生日/习惯/喜好/性格/成长经历/情绪模式，以及用户的家人、亲戚、朋友、同事相关的一切事件。这些事件哪怕是一次性的也进 user_room，因为它们构成用户的社会关系底色。
- self_room（自我房间）：我（说话者角色）自身的成长、认同变化、自我反思。
- attic（阁楼）：未解决的矛盾、困惑、受到的伤害（吵架、误会、委屈、放不下的事）。
- windowsill（窗台）：我的期盼、我们的目标、对未来的憧憬（约定、计划、想要做的事）。
判断时以记忆内容本身说的是谁的事、什么性质为准，不要只看个别词。`;

/**
 * 从 LLM 返回文本解析房间分配结果。
 * 独立导出便于测试。无效行（越界 index / 非法房间名）直接丢弃，调用方保留规则版结果。
 */
export function parseRoomAssignments(text: string): Map<number, string> {
    const out = new Map<number, string>();
    const cleaned = text.replace(/```json/g, '').replace(/```/g, '').trim();
    let arr: any;
    try {
        arr = JSON.parse(cleaned);
    } catch {
        // 宽松兜底：逐行抽 {"i":n,"room":"xxx"}
        const re = /\{\s*"i"\s*:\s*(\d+)\s*,\s*"room"\s*:\s*"([a-z_]+)"\s*\}/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(cleaned)) !== null) {
            const idx = parseInt(m[1], 10);
            if (VALID_ROOMS.includes(m[2] as any)) out.set(idx, m[2]);
        }
        return out;
    }
    if (!Array.isArray(arr)) return out;
    for (const p of arr) {
        const idx = Number(p?.i);
        const room = String(p?.room || '');
        if (Number.isInteger(idx) && idx >= 0 && VALID_ROOMS.includes(room as any)) out.set(idx, room);
    }
    return out;
}

/** 单批请求：返回 index → room 的分配表。 */
async function refineBatch(api: RoomApiConfig, batch: Array<{ i: number; title: string; content: string }>): Promise<Map<number, string>> {
    const list = batch
        .map(b => `- {"i":${b.i},"t":${JSON.stringify(b.title.slice(0, 40))},"c":${JSON.stringify(b.content.slice(0, SNIPPET_LEN))}}`)
        .join('\n');
    const prompt = `下面是某角色的记忆列表（i=编号，t=标题，c=内容）。请按规则给每条记忆分配一个房间。

${ROOM_RULES}

记忆列表：
${list}

只输出一个 JSON 数组，不要 markdown 代码块，直接返回：
[{"i":编号,"room":"房间名"}]
每一条都必须出现在输出里，房间名只能是 living_room / bedroom / study / user_room / self_room / attic / windowsill。`;

    const data = await safeFetchJson(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey}` },
        body: JSON.stringify({
            model: api.model,
            messages: [{ role: 'user', content: prompt }],
            max_tokens: 1600,
            temperature: 0.1, // 分类任务，低温求稳
        }),
    }, 0);
    const content = extractContent(data).replace(/```json/g, '').replace(/```/g, '').trim();
    return parseRoomAssignments(content);
}

/**
 * 批量精分记忆房间。失败/未配置 API 时静默保留规则版结果。
 *
 * @param nodes 转换出的 memoryNodes（会原地改写 room 字段）
 * @returns 实际被 AI 改写的条数（0 = 全程用规则版）
 */
export async function refineRoomsWithAI(nodes: Array<{ room: string; title?: string; content: string }>, api: RoomApiConfig | null, log: BridgeLog): Promise<number> {
    if (!api || !api.baseUrl || !api.apiKey) return 0;
    if (nodes.length === 0) return 0;

    log(`AI 精分房间：${nodes.length} 条，分 ${Math.ceil(nodes.length / BATCH_SIZE)} 批 …`);
    const batchList: Array<{ i: number; title: string; content: string }> = nodes.map((n, i) => ({
        i,
        title: n.title || n.content.slice(0, 24),
        content: n.content || '',
    }));

    let changed = 0;
    for (let start = 0; start < batchList.length; start += BATCH_SIZE) {
        const batch = batchList.slice(start, start + BATCH_SIZE);
        try {
            const assignments = await refineBatch(api, batch);
            for (const [idx, room] of assignments) {
                if (idx < nodes.length && VALID_ROOMS.includes(room as any) && nodes[idx].room !== room) {
                    nodes[idx].room = room;
                    changed++;
                }
            }
        } catch (e: any) {
            log(`  第 ${Math.floor(start / BATCH_SIZE) + 1} 批失败（${e?.message || e}），该批保留规则结果`);
        }
    }
    log(`AI 精分完成：改写 ${changed} 条房间归属`);
    return changed;
}
