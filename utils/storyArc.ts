/**
 * 主线（Story Arc）—— 借鉴 LiToT，自用。
 *
 * 以月为单位的阶段 + 关键节点，按人设/世界观生成；日程和聊天随之推进。
 * 铁律：
 * - 主线只来自人设/世界书/已有生活：他的职业、身份与环境本身固有的时间结构；
 *   不为制造戏剧另起与他的世界无关的事件。
 * - 每个节点在他的世界里都有出处；known=true 是他提前知道的公开安排，
 *   known=false 是到那天才落到他身上的事——节点不预写结果，输赢那天过去后再定。
 * - 阶段首尾相接、不重叠；以日常为主的角色只生成简略主线（scale=light）。
 */
import type { CharacterProfile } from '../types';
import { DB } from './db';

const MAX_PHASES = 12;

/** 给人设 + 世界书生成主线的提示词（返回严格 JSON）。 */
export function buildArcSystemPrompt(char: CharacterProfile, userName: string, from: string, until: string): string {
    const persona = String(char.systemPrompt || char.description || '').slice(0, 6000);
    const world = String((char as any).worldview || '').slice(0, 2000);
    // 2026-12-08：主线不再只读人设。char.memories 是已经发生过的生活，
    // 阶段/节点必须接住这些既成事实（不重复、不矛盾），否则生成的线会凭空另起。
    const memories = (char.memories || [])
        .slice(-24)
        .map(m => `${m.date || ''}${m.mood ? `（${m.mood}）` : ''}：${String(m.summary || '').slice(0, 120)}`)
        .filter(Boolean)
        .join('\n');
    return `你是「${char.name}」这条生活线的编排者。为 ${from} 到 ${until} 安排以月为单位的阶段与关键节点，日程和聊天会随之推进。

资料：
【人设】${persona || '（空）'}
【世界书】${world || '（空）'}
【已有生活 / 记忆（按时间，最近 24 条）】${memories || '（空）'}

规则（严格遵守）：
1. 主线只来自人设 / 世界书 / 已有生活（含上面的记忆）：他的职业、身份和所处环境本身固有的时间结构。不为制造戏剧另起与他的世界无关的事件。
2. 每个节点在他的世界里都有出处，且要与【已有生活 / 记忆】接得上——已经发生过的事不重复安排、不与之矛盾。世界书里写明的机构、对手、同事、作品照用；没有名字的按他的世界起一个，前后保持一致。
3. known=true 是他提前知道的事（公开日程、已定安排）；known=false 是到那天才落到他身上的事。节点不预写结果——输赢、成败、反响在那一天过去之后才定。
4. 阶段首尾相接、不重叠；后一阶段由前一阶段的走向决定；节点间隔符合这一行的真实节奏。
5. 以日常为主、外部周期弱的角色 scale 填 light：阶段 1-3 个、节点稀疏，只写他生活里实际会有的变化；外部周期清晰（职业节点明确）填 full。
6. 评论/朋友圈/对外平台只写人物本来就会公开的事实；不要把与 ${userName} 的私密关系写进去。
7. 标题 4-16 字，phase.summary ≤60 字，beat.note ≤30 字。

只输出严格 JSON，不要代码围栏：
{"scale":"full|light","arena":"≤24字，这条主线所在的场域","standing":"top|strong|mid|low","phases":[{"title":"","summary":"","from":"YYYY-MM-DD","to":"YYYY-MM-DD","beats":[{"title":"","date":"YYYY-MM-DD","endTime":"HH:MM 或空","note":"","known":true}]}]}`;
}

/** 解析模型输出成 storyArc.phases（失败返回 null）。 */
export function parseArcJson(raw: string, from: string, until: string): NonNullable<CharacterProfile['storyArc']> | null {
    const cleaned = String(raw || '').replace(/```(?:json)?\s*/gi, '').replace(/```\s*$/g, '').trim();
    const a = cleaned.indexOf('{');
    const b = cleaned.lastIndexOf('}');
    if (a < 0 || b <= a) return null;
    let data: any;
    try { data = JSON.parse(cleaned.slice(a, b + 1)); } catch { return null; }
    if (!Array.isArray(data?.phases)) return null;

    const phases = data.phases.slice(0, MAX_PHASES).map((p: any, i: number) => ({
        id: `ph_${Date.now()}_${i}`,
        title: String(p?.title || '').slice(0, 16) || `阶段 ${i + 1}`,
        ...(p?.summary ? { summary: String(p.summary).slice(0, 60) } : {}),
        from: String(p?.from || from).slice(0, 10),
        to: String(p?.to || until).slice(0, 10),
        beats: (Array.isArray(p?.beats) ? p.beats : []).slice(0, 20).map((bt: any, j: number) => ({
            id: `bt_${Date.now()}_${i}_${j}`,
            title: String(bt?.title || '').slice(0, 16) || `节点 ${j + 1}`,
            date: String(bt?.date || from).slice(0, 10),
            ...(bt?.endTime ? { endTime: String(bt.endTime).slice(0, 5) } : {}),
            ...(bt?.note ? { note: String(bt.note).slice(0, 30) } : {}),
            known: bt?.known !== false,
            status: 'planned' as const,
        })),
    }));
    if (!phases.length) return null;
    const now = Date.now();
    return {
        enabled: true,
        ...(data.scale === 'light' || data.scale === 'full' ? { scale: data.scale } : {}),
        ...(data.arena ? { arena: String(data.arena).slice(0, 24) } : {}),
        ...(data.standing ? { standing: String(data.standing).slice(0, 16) } : {}),
        phases,
        generatedAt: now,
        updatedAt: now,
    };
}

/** 注入提示词块（volatile，告诉角色他现在处在哪段主线、哪些节点他知道）。 */
export function buildArcInjection(char: CharacterProfile, today: string): string {
    const arc = char.storyArc;
    if (!arc?.enabled || !arc.phases?.length) return '';
    const current = arc.phases.find(p => today >= p.from && today <= p.to) || arc.phases[0];
    if (!current) return '';

    const knownBeats = current.beats.filter(b => b.known && b.status === 'planned' && b.date >= today).slice(0, 5);
    const lines = [
        `### 你的主线（${arc.arena || '你现在的生活'}）`,
        `当前阶段：${current.title}${current.summary ? ` —— ${current.summary}` : ''}（${current.from} ~ ${current.to}）`,
    ];
    if (knownBeats.length) {
        lines.push('你已经知道的、在这段里的安排：');
        knownBeats.forEach(b => lines.push(`- ${b.date}${b.endTime ? ` ${b.endTime}` : ''} ${b.title}${b.note ? `（${b.note}）` : ''}`));
    }
    lines.push('- 这些是你自己生活里的阶段与安排，不是和对方的约定；到点会自然发生，结果到那天之后才知道。');
    lines.push('- 结果由他的性格、能力、处境与当天发生的事决定：可能成功、部分成功、失败、或意外转向——绝不预设一律成功，也不要报喜不报忧。');
    lines.push('- 对方不知道的（没公开、没说过的）不要主动透露；别人问起按你知道多少来答。');

    // 到期节点：让模型在本轮回复里顺带判定结果。
    // 只在有 due 时加这段，正常聊天零额外 token；标记由 parseArcResultTag 剥掉不显示。
    const due = dueArcBeats(char, today).slice(0, 3);
    if (due.length) {
        lines.push('');
        lines.push('【内部指令 · 主线节点结果判定（这条不要说给用户听）】');
        lines.push(`以下 ${due.length} 个节点已经到期。请按${char.name || 'TA'}的性格、能力、处境和已经发生的事判定结果——可能成功、部分成功、失败或意外转向，不要一律成功，也不要每次都同一种结果。`);
        due.forEach(b => lines.push(`- beatId=${b.beatId}｜${b.date}｜${b.title}`));
        lines.push('在回复正文末尾单独输出一行标记（整条回复只输出一次，不要解释它）：');
        lines.push('[[ARC_RESULT:beatId|outcome|一句话结果叙述]]');
        lines.push('outcome 只能是 success / partial / fail / twist 之一。这句标记不会显示给用户，只用于内部记录；正文照常说话，不要因为它改变语气。');
    }
    return `\n\n${lines.join('\n')}`;
}

/** 找出到期但还没生成结果的节点（供后台推进用）。 */
export function dueArcBeats(char: CharacterProfile, today: string): Array<{ phaseId: string; beatId: string; title: string; date: string }> {
    const arc = char.storyArc;
    if (!arc?.enabled) return [];
    const out: Array<{ phaseId: string; beatId: string; title: string; date: string }> = [];
    for (const p of arc.phases || []) {
        for (const b of p.beats || []) {
            if (b.status === 'planned' && b.date <= today) out.push({ phaseId: p.id, beatId: b.id, title: b.title, date: b.date });
        }
    }
    return out;
}

/** 把节点结果落库（status=done，写 result）。保留给手工调用；聊天链路走下面的 applyArcResults 批量版。 */
export async function resolveArcBeat(charId: string, phaseId: string, beatId: string, result: string): Promise<boolean> {
    const chars = await DB.getAllCharacters();
    const char = chars.find(c => c.id === charId);
    const arc = char?.storyArc;
    if (!char || !arc) return false;
    const phases = arc.phases.map(p => p.id !== phaseId ? p : {
        ...p,
        beats: p.beats.map(b => b.id !== beatId ? b : { ...b, status: 'done' as const, result: String(result).slice(0, 400) }),
    });
    await DB.saveCharacter({ ...char, storyArc: { ...arc, phases, updatedAt: Date.now() } });
    return true;
}

// ── 2026-12-08：节点自动生成结果并落库 ──

export type ArcOutcome = 'success' | 'partial' | 'fail' | 'twist';

export interface ArcResultItem {
    beatId: string;
    outcome: ArcOutcome;
    narration: string;
}

const ARC_OUTCOMES = new Set<string>(['success', 'partial', 'fail', 'twist']);

/**
 * 剥掉模型正文里的 [[ARC_RESULT:...]] 标记。
 * 照 parseRpsTag / parseInnerVoiceTag 的惯例：try 不抛，解析不出来的行当没写。
 * 返回 cleaned 供正常消息处理使用（标记绝不显示给用户、也不落库进消息）。
 */
export function parseArcResultTag(raw: string): { cleaned: string; results: ArcResultItem[] } {
    const text = String(raw || '');
    const re = /\[\[\s*ARC_RESULT\s*:\s*([^\]|]+)\s*\|\s*([^\]|]+)\s*\|\s*([\s\S]*?)\s*\]\]/gi;
    const results: ArcResultItem[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
        const beatId = m[1]?.trim() || '';
        const outcome = String(m[2] || '').trim().toLowerCase();
        const narration = String(m[3] || '').trim();
        if (!beatId || !narration || !ARC_OUTCOMES.has(outcome)) continue;
        results.push({ beatId, outcome: outcome as ArcOutcome, narration: narration.slice(0, 400) });
    }
    return { cleaned: text.replace(re, '').trim(), results };
}

/**
 * 一次读库、一次写库把多个节点结果写回 storyArc。
 * 为什么批量：DB.saveCharacter 是整条 put，逐条 resolveArcBeat 会多次读旧快照再写，
 * 和主聊后的关系网/生活支线后台推进并发时容易后写覆盖。调用方在 apply 之后 await 本函数。
 * @returns 实际写入的节点数（只有 planned 的会被写，done/dropped 不翻案）
 */
export async function applyArcResults(charId: string, results: ArcResultItem[]): Promise<number> {
    if (!results.length) return 0;
    try {
        const chars = await DB.getAllCharacters();
        const char = chars.find(c => c.id === charId);
        const arc = char?.storyArc;
        if (!char || !arc?.phases?.length) return 0;
        let applied = 0;
        const phases = arc.phases.map(p => ({
            ...p,
            beats: p.beats.map(b => {
                const r = results.find(x => x.beatId === b.id);
                if (!r || (b.status !== 'planned' && b.status !== undefined)) return b;
                applied += 1;
                return {
                    ...b,
                    status: 'done' as const,
                    result: `[${r.outcome}] ${r.narration}`.slice(0, 400),
                };
            }),
        }));
        if (!applied) return 0;
        await DB.saveCharacter({ ...char, storyArc: { ...arc, phases, updatedAt: Date.now() } });
        return applied;
    } catch {
        return 0; // 附加系统失败静默降级，永不阻塞主链路
    }
}
