/**
 * 关系档案（Relation Archive）—— 借鉴 LiToT，自用。
 *
 * 模型在总结时输出：
 *   <stage label="恋人" summary="..." now="..." nowCause="..." temp="55" mood="风平浪静" evidence="...">...</stage>
 * 或简写 <stage>{"label":"恋人","summary":"...","temp":55,...}</stage>
 * 落库到 CharacterProfile.relationStage / relationTemp / relationWeather / relationCore。
 *
 * 铁律（借鉴 LiToT）：
 * - label 是「你们俩之间是什么」（恋人/暧昧/刚认识），不写性格、不写谁对谁怎样。
 * - 换到下周、中间什么都没发生还成立才算关系；写某一天某一幕的是事实，不进阶段。
 * - changed/decisive 必须有逐字 evidence；看不出就原样返回。
 * - 温度/天气跟阶段互相参照但不绑定，各自按自己的证据走。
 */
import type { CharacterProfile } from '../types';
import { DB } from './db';
import { getLocalDateKey } from './localDate';

const MAX_WEATHER = 14;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const str = (v: unknown, max = 200): string | undefined => {
    const s = String(v ?? '').trim();
    return s ? s.slice(0, max) : undefined;
};

/** 解析模型输出里的 stage 标签，返回净文本与结构化变更。 */
export function parseStageDirectives(content: string): {
    text: string;
    stage?: NonNullable<CharacterProfile['relationStage']>;
    temp?: number;
    weatherMood?: string;
    core?: string;
} {
    let stage: NonNullable<CharacterProfile['relationStage']> | undefined;
    let temp: number | undefined;
    let weatherMood: string | undefined;
    let core: string | undefined;

    const text = String(content || '').replace(
        /<stage(?:\s+label="([^"]*)")?(?:\s+summary="([^"]*)")?(?:\s+temp="(-?\d+)")?(?:\s+mood="([^"]*)")?(?:\s+now="([^"]*)")?(?:\s+nowCause="([^"]*)")?(?:\s+evidence="([^"]*)")?>([\s\S]{0,1200}?)<\/stage>/gi,
        (_all, label, summary, tempAttr, mood, now, nowCause, evidence, body) => {
            let data: Record<string, any> = {};
            const raw = String(body || '').trim();
            if (raw.startsWith('{')) {
                try { data = JSON.parse(raw); } catch { /* 非 JSON 就当纯描述 */ }
            }
            const finalLabel = str(label ?? data.label, 8);
            const finalSummary = str(summary ?? data.summary, 80);
            const finalNow = str(now ?? data.now, 20);
            const finalEvidence = str(evidence ?? data.evidence, 120);
            const coreText = str(data.core, 80);

            if (finalLabel || finalSummary || finalNow) {
                stage = {
                    ...(finalLabel ? { label: finalLabel } : {}),
                    ...(finalSummary ? { summary: finalSummary } : {}),
                    ...(finalNow ? { now: finalNow } : {}),
                    ...(str(nowCause ?? data.nowCause, 30) ? { nowCause: str(nowCause ?? data.nowCause, 30) } : {}),
                    ...(str(data.reach, 40) ? { reach: str(data.reach, 40) } : {}),
                    ...(str(data.shiftYou, 60) ? { shiftYou: str(data.shiftYou, 60) } : {}),
                    ...(str(data.shiftMe, 60) ? { shiftMe: str(data.shiftMe, 60) } : {}),
                    ...(finalEvidence ? { evidence: finalEvidence } : {}),
                    ...(typeof data.changed === 'boolean' ? { changed: data.changed } : {}),
                    ...(typeof data.decisive === 'boolean' ? { decisive: data.decisive } : {}),
                    at: Date.now(),
                };
            }
            if (tempAttr != null || data.temp != null) temp = clamp(Math.round(Number(tempAttr ?? data.temp) || 0), 0, 100);
            if (str(mood ?? data.mood, 40)) weatherMood = str(mood ?? data.mood, 40);
            if (coreText) core = coreText;
            return '';
        },
    );
    return { text: text.replace(/[ \t]+\n/g, '\n').trim(), ...(stage ? { stage } : {}), ...(temp !== undefined ? { temp } : {}), ...(weatherMood ? { weatherMood } : {}), ...(core ? { core } : {}) };
}

/** 把解析出的变更合并进角色档案并写库。 */
export async function applyStageDirectives(
    charId: string,
    parsed: ReturnType<typeof parseStageDirectives>,
): Promise<{ changed: boolean }> {
    if (!parsed.stage && parsed.temp === undefined && !parsed.weatherMood && !parsed.core) return { changed: false };
    const chars = await DB.getAllCharacters();
    const char = chars.find(c => c.id === charId);
    if (!char) return { changed: false };

    const now = Date.now();
    const next: CharacterProfile = { ...char };
    let changed = false;

    if (parsed.stage) {
        const prev = char.relationStage;
        const merged: NonNullable<CharacterProfile['relationStage']> = {
            ...(prev || {}),
            ...parsed.stage,
            log: [
                ...(prev?.log || []),
                { label: parsed.stage.label || prev?.label || '尚未形成阶段', summary: parsed.stage.summary || prev?.summary, at: now },
            ].slice(-30),
        };
        next.relationStage = merged;
        changed = true;
    }
    if (parsed.temp !== undefined) { next.relationTemp = parsed.temp; changed = true; }
    if (parsed.weatherMood) {
        const today = getLocalDateKey();
        const list = (char.relationWeather || []).filter(w => w.date !== today);
        next.relationWeather = [...list, { date: today, mood: parsed.weatherMood }].slice(-MAX_WEATHER);
        changed = true;
    }
    if (parsed.core) { next.relationCore = parsed.core; changed = true; }

    if (!changed) return { changed: false };
    await DB.saveCharacter(next);
    return { changed: true };
}

/** 注入提示词块（放 volatile，跟钢印前）。 */
export function buildRelationArchiveInjection(char: CharacterProfile): string {
    const st = char.relationStage;
    const hasAny = st?.label || st?.summary || char.relationTemp !== undefined || (char.relationWeather?.length || 0) > 0 || char.relationCore;
    if (!hasAny) return '';

    const lines: string[] = ['### 你们之间的关系（关系档案 · 角色自己记的）'];
    if (st?.label || st?.summary) lines.push(`关系阶段：【${st.label || '尚未形成阶段'}】${st.summary ? ` —— ${st.summary}` : ''}`);
    if (st?.now) lines.push(`这几天的气氛：${st.now}${st.nowCause ? `（${st.nowCause}）` : ''}`);
    if (st?.reach) lines.push(`此刻谁在靠近谁：${st.reach}`);
    if (st?.shiftYou || st?.shiftMe) lines.push(`彼此被改变的地方：你「${st.shiftYou || '（空）'}」；我「${st.shiftMe || '（空）'}」`);
    if (char.relationTemp !== undefined) lines.push(`关系温度：${char.relationTemp} / 100（冷 ↔ 热；只是参考，不决定你怎么回应）`);
    const weather = (char.relationWeather || []).slice(-14);
    if (weather.length) lines.push(`最近 ${weather.length} 天的气氛：${weather.map(w => `${w.date.slice(5)} ${w.mood}`).join('、')}`);
    if (char.relationCore) lines.push(`关系核心：${char.relationCore}`);
    lines.push('');
    lines.push('- 阶段写「你们俩之间是什么」，不写某一方性格、不写某天某一幕；换到下周什么都没发生还成立才算关系。');
    lines.push('- 只有真改变了你们之间是什么、或你对这段关系的理解，才更新阶段；单独一件事（哪怕很重要）不算。');
    lines.push('- 要更新时用 <stage>{"label":"...","summary":"...","temp":0-100,"mood":"...","evidence":"改变的那句原话"}</stage>（字段可省略）；没变化就别输出。');

    return `\n\n${lines.join('\n')}`;
}
