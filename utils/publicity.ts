/**
 * 对外关系状态（publicity）—— 借鉴 LiToT，自用。
 *
 * 角色在回复里输出 <publicity>谁：现在什么情况</publicity>，或 <publicity note="...">…</publicity>
 * 记录「你们俩在外面是什么样」：谁知道多少、在别人眼里是什么关系、对外说定了什么。
 * 与私下的关系阶段分开存，两者互不影响。
 *
 * 铁律：
 * - 只写「刚刚真的变了」的事（说了/被发现了/发帖了/有人反应了）；打算、设想不算变化。
 * - 同一个 who 再写 = 覆盖那一行；<publicity>who：</publicity>（空值）= 删除该行。
 * - 每条带 evidence（事件流里促成变化的那一句原话），无证据不写。
 * - history 留最近 12 次变更，可追溯。
 */
import type { CharacterProfile } from '../types';
import { DB } from './db';

const MAX_LINES = 20;
const MAX_HISTORY = 12;

export interface PublicityLine { who: string; text: string; evidence?: string; at?: number }

const clean = (v: unknown, max: number): string => String(v ?? '').trim().slice(0, max);

/** 从模型输出里剥出所有 <publicity> 标签，返回净文本与变更。 */
export function parsePublicityDirectives(content: string): {
    text: string;
    lines: PublicityLine[];
    note?: string;
    noteEvidence?: string;
} {
    const lines: PublicityLine[] = [];
    let note: string | undefined;
    let noteEvidence: string | undefined;

    const text = String(content || '').replace(
        /<publicity(?:\s+note="([^"]*)")?(?:\s+evidence="([^"]*)")?>([\s\S]{0,600}?)<\/publicity>/gi,
        (_all, noteAttr: string | undefined, evAttr: string | undefined, body: string) => {
            if (typeof noteAttr === 'string' && noteAttr.trim()) note = clean(noteAttr, 80);
            if (typeof evAttr === 'string' && evAttr.trim()) noteEvidence = clean(evAttr, 120);
            // 一行一个 who：text；也容许整段只有一句 note（无冒号）
            String(body || '').split(/[\n；;]/).forEach(raw => {
                const line = raw.trim();
                if (!line) return;
                const m = /^([^：:]{1,20})[：:]\s*([\s\S]*)$/.exec(line);
                if (m) {
                    lines.push({
                        who: clean(m[1], 20),
                        text: clean(m[2], 80), // 空串 = 删除该行
                        ...(evAttr ? { evidence: clean(evAttr, 120) } : {}),
                    });
                } else if (typeof noteAttr !== 'string') {
                    // 没有 who：的整段当作 note 兜底
                    note = clean(line, 80);
                }
            });
            return '';
        },
    );

    return { text: text.replace(/[ \t]+\n/g, '\n').trim(), lines, ...(note ? { note } : {}), ...(noteEvidence ? { noteEvidence } : {}) };
}

/** 把解析出的变更合并进角色的 publicity（same who 覆盖、空值删除），写库。 */
export async function applyPublicityDirectives(
    charId: string,
    parsed: ReturnType<typeof parsePublicityDirectives>,
): Promise<{ changed: boolean; publicity?: CharacterProfile['publicity'] }> {
    if (!parsed.lines.length && !parsed.note && !parsed.noteEvidence) return { changed: false };
    const chars = await DB.getAllCharacters();
    const char = chars.find(c => c.id === charId);
    if (!char) return { changed: false };

    const prev = char.publicity;
    const now = Date.now();
    const lines: PublicityLine[] = (prev?.lines || []).map(l => ({ ...l }));

    let changed = false;
    for (const incoming of parsed.lines) {
        if (!incoming.who) continue;
        const idx = lines.findIndex(l => l.who === incoming.who);
        if (!incoming.text) {
            // 空值 = 删除该行
            if (idx >= 0) { lines.splice(idx, 1); changed = true; }
            continue;
        }
        const next: PublicityLine = {
            who: incoming.who,
            text: incoming.text,
            ...(incoming.evidence ? { evidence: incoming.evidence } : {}),
            at: now,
        };
        if (idx >= 0) {
            if (lines[idx].text !== next.text || lines[idx].evidence !== next.evidence) { lines[idx] = next; changed = true; }
        } else {
            lines.push(next);
            changed = true;
        }
    }
    const note = parsed.note !== undefined ? parsed.note : prev?.note;
    const noteEvidence = parsed.noteEvidence !== undefined ? parsed.noteEvidence : prev?.noteEvidence;
    if (note !== prev?.note || noteEvidence !== prev?.noteEvidence) changed = true;
    if (!changed) return { changed: false };

    const trimmed = lines.slice(-MAX_LINES);
    const publicity: NonNullable<CharacterProfile['publicity']> = {
        lines: trimmed,
        ...(note ? { note } : {}),
        ...(noteEvidence ? { noteEvidence } : {}),
        at: now,
        by: 'char',
        history: [
            ...(prev?.history || []),
            { lines: trimmed.map(l => ({ who: l.who, text: l.text })), ...(note ? { note } : {}), at: now, by: 'char' },
        ].slice(-MAX_HISTORY),
    };
    const updated = { ...char, publicity };
    await DB.saveCharacter(updated);
    return { changed: true, publicity };
}

/** 生成注入提示词块（放 stable 或 volatile，按调用方决定）。 */
export function buildPublicityInjection(char: CharacterProfile): string {
    const p = char.publicity;
    if (!p || (!p.lines?.length && !p.note)) return '';
    const lines = (p.lines || []).map(l => `  · ${l.who}：${l.text}`).join('\n') || '  （还没有记录）';
    return `\n\n### 你们在外面的样子（对外关系状态 · 角色自己记的）\n这是 ${char.name} 自己的记录：你们在某个人、某个圈子、某个平台那里是什么情况——谁知道多少、在别人眼里你们是什么样。现在记着：\n${lines}\n你们就「对外怎么处理这段关系」说定的：${p.note || '（没有）'}\n\n- 这一段聊天里，某一处的情况真的变了（说了 / 被发现了 / 发了帖 / 有人反应了），就用 <publicity>谁：现在什么情况</publicity> 写一条；打算、设想、假设不算变化。\n- 同一个「谁」再写就是改那一条；写 <publicity>谁：</publicity>（空值）就是删除。\n- 平时约好要做的事属于约定，不进这里。对外说定的规则用 <publicity note="说定的内容"> 给出。`;
}
