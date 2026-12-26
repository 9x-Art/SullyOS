/**
 * 主线面板（Story Arc）—— 借鉴 LiToT 「主线」页，自用。
 * 以月为单位的阶段与关键节点，按人设 + 已有记忆生成；认知边界、可手动编辑/删除。
 *
 * 2026-12-08：补上「可编辑 / 可删除 / 新增节点与阶段」，结果字段可手填
 * （成功/部分成功/失败/意外，按人设决定，不预设一律成功）。
 * 自动生成结果并落库的链路留下一批；当前 result 由用户在编辑框里填。
 */
import React, { useState } from 'react';
import type { APIConfig, CharacterProfile } from '../../types';
import { buildArcSystemPrompt, parseArcJson, dueArcBeats } from '../../utils/storyArc';
import { safeFetchJson } from '../../utils/safeApi';
import { extractContent } from '../../utils/safeApi';
import { getLocalDateKey } from '../../utils/localDate';

interface Props {
    char: CharacterProfile;
    apiConfig: APIConfig;
    onSave: (arc: NonNullable<CharacterProfile['storyArc']>) => void;
    addToast: (msg: string, type?: 'info' | 'success' | 'error') => void;
}

type EditTarget =
    | { kind: 'phase'; phaseId: string }
    | { kind: 'beat'; phaseId: string; beatId: string }
    | null;

type ArcBeat = NonNullable<CharacterProfile['storyArc']>['phases'][number]['beats'][number];

const StoryArcPanel: React.FC<Props> = ({ char, apiConfig, onSave, addToast }) => {
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState<EditTarget>(null);
    const [draft, setDraft] = useState<Record<string, string>>({});
    const today = getLocalDateKey();
    const arc = char.storyArc;
    const due = dueArcBeats(char, today);

    const generate = async () => {
        if (!apiConfig.baseUrl) { addToast('请先配置主 API', 'error'); return; }
        setBusy(true);
        try {
            // 覆盖未来 4 个月
            const start = new Date();
            const end = new Date(start.getFullYear(), start.getMonth() + 4, 0);
            const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const from = fmt(start), until = fmt(end);
            const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiConfig.apiKey || 'sk-none'}` },
                body: JSON.stringify({
                    model: apiConfig.model,
                    messages: [
                        { role: 'system', content: buildArcSystemPrompt(char, 'TA', from, until) },
                        { role: 'user', content: '请按规则输出主线 JSON。' },
                    ],
                    temperature: 0.5, max_tokens: 4000, stream: false,
                }),
            }, 2, 120_000, { appName: '主线', charId: char.id, purpose: '主线生成' });
            const parsed = parseArcJson(extractContent(data), from, until);
            if (!parsed) throw new Error('模型没有返回可用的主线结构');
            onSave(parsed);
            addToast(`主线已生成：${parsed.phases.length} 个阶段`, 'success');
        } catch (e: any) {
            addToast(`主线生成失败：${e?.message || String(e)}`, 'error');
        } finally {
            setBusy(false);
        }
    };

    // ── 编辑 / 删除 / 新增 ──
    const openPhaseEdit = (phaseId: string) => {
        const p = arc?.phases.find(x => x.id === phaseId);
        if (!p) return;
        setEditing({ kind: 'phase', phaseId });
        setDraft({ title: p.title, summary: p.summary || '', from: p.from, to: p.to });
    };

    const openBeatEdit = (phaseId: string, beat: ArcBeat) => {
        setEditing({ kind: 'beat', phaseId, beatId: beat.id });
        setDraft({
            title: beat.title,
            date: beat.date,
            endTime: beat.endTime || '',
            note: beat.note || '',
            known: beat.known === false ? 'false' : 'true',
            status: beat.status || 'planned',
            result: beat.result || '',
        });
    };

    const saveEdit = () => {
        if (!arc || !editing) return;
        const phases = arc.phases.map(p => {
            if (editing.kind === 'phase' && p.id === editing.phaseId) {
                return {
                    ...p,
                    title: draft.title?.trim() || p.title,
                    summary: draft.summary !== undefined ? draft.summary : p.summary,
                    from: draft.from || p.from,
                    to: draft.to || p.to,
                };
            }
            if (editing.kind === 'beat' && p.id === editing.phaseId) {
                return {
                    ...p,
                    beats: p.beats.map(b => b.id !== editing.beatId ? b : {
                        ...b,
                        title: draft.title?.trim() || b.title,
                        date: draft.date || b.date,
                        endTime: draft.endTime !== undefined ? draft.endTime : b.endTime,
                        note: draft.note !== undefined ? draft.note : b.note,
                        known: draft.known === undefined ? b.known : draft.known === 'true',
                        status: (draft.status || b.status || 'planned') as 'planned' | 'done' | 'dropped',
                        result: draft.result !== undefined ? draft.result : b.result,
                    }),
                };
            }
            return p;
        });
        onSave({ ...arc, phases, updatedAt: Date.now() });
        setEditing(null);
        setDraft({});
        addToast('已保存', 'success');
    };

    const deletePhase = (phaseId: string) => {
        if (!arc) return;
        onSave({ ...arc, phases: arc.phases.filter(p => p.id !== phaseId), updatedAt: Date.now() });
        setEditing(null);
        addToast('阶段已删除', 'info');
    };

    const deleteBeat = (phaseId: string, beatId: string) => {
        if (!arc) return;
        onSave({
            ...arc,
            phases: arc.phases.map(p => p.id !== phaseId ? p : { ...p, beats: p.beats.filter(b => b.id !== beatId) }),
            updatedAt: Date.now(),
        });
        setEditing(null);
        addToast('节点已删除', 'info');
    };

    const addPhase = () => {
        if (!arc) return;
        onSave({
            ...arc,
            phases: [...arc.phases, { id: `ph_${Date.now()}`, title: '新阶段', from: today, to: today, beats: [] }],
            updatedAt: Date.now(),
        });
        addToast('已加阶段，点「编辑」改内容', 'info');
    };

    const addBeat = (phaseId: string) => {
        if (!arc) return;
        onSave({
            ...arc,
            phases: arc.phases.map(p => p.id !== phaseId ? p : {
                ...p,
                beats: [...p.beats, {
                    id: `bt_${Date.now()}`,
                    title: '新节点',
                    date: today,
                    known: true,
                    status: 'planned' as const,
                }],
            }),
            updatedAt: Date.now(),
        });
        addToast('已加节点，点「编辑」填内容', 'info');
    };

    const inputCls = 'w-full bg-slate-50 rounded-lg px-2 py-1.5 text-[11px] text-slate-700 outline-none focus:ring-1 focus:ring-indigo-200';

    const editForm = (target: NonNullable<EditTarget>) => (
        <div className="mt-2 rounded-xl bg-indigo-50/60 p-3 space-y-2">
            <div>
                <label className="text-[10px] font-bold text-slate-500">标题</label>
                <input value={draft.title || ''} onChange={e => setDraft({ ...draft, title: e.target.value })} className={inputCls} />
            </div>
            {target.kind === 'phase' ? (
                <>
                    <div>
                        <label className="text-[10px] font-bold text-slate-500">概述</label>
                        <textarea rows={2} value={draft.summary || ''} onChange={e => setDraft({ ...draft, summary: e.target.value })} className={inputCls} />
                    </div>
                    <div className="flex gap-2">
                        <div className="flex-1">
                            <label className="text-[10px] font-bold text-slate-500">开始</label>
                            <input type="date" value={draft.from || ''} onChange={e => setDraft({ ...draft, from: e.target.value })} className={inputCls} />
                        </div>
                        <div className="flex-1">
                            <label className="text-[10px] font-bold text-slate-500">结束</label>
                            <input type="date" value={draft.to || ''} onChange={e => setDraft({ ...draft, to: e.target.value })} className={inputCls} />
                        </div>
                    </div>
                </>
            ) : (
                <>
                    <div className="flex gap-2">
                        <div className="flex-1">
                            <label className="text-[10px] font-bold text-slate-500">日期</label>
                            <input type="date" value={draft.date || ''} onChange={e => setDraft({ ...draft, date: e.target.value })} className={inputCls} />
                        </div>
                        <div className="w-24">
                            <label className="text-[10px] font-bold text-slate-500">时间</label>
                            <input value={draft.endTime || ''} placeholder="18:00" onChange={e => setDraft({ ...draft, endTime: e.target.value })} className={inputCls} />
                        </div>
                    </div>
                    <div>
                        <label className="text-[10px] font-bold text-slate-500">备注</label>
                        <input value={draft.note || ''} onChange={e => setDraft({ ...draft, note: e.target.value })} className={inputCls} />
                    </div>
                    <div className="flex gap-2">
                        <div className="flex-1">
                            <label className="text-[10px] font-bold text-slate-500">认知</label>
                            <select value={draft.known || 'true'} onChange={e => setDraft({ ...draft, known: e.target.value })} className={inputCls}>
                                <option value="true">提前知道</option>
                                <option value="false">当天才知道</option>
                            </select>
                        </div>
                        <div className="flex-1">
                            <label className="text-[10px] font-bold text-slate-500">状态</label>
                            <select value={draft.status || 'planned'} onChange={e => setDraft({ ...draft, status: e.target.value })} className={inputCls}>
                                <option value="planned">未发生</option>
                                <option value="done">已发生</option>
                                <option value="dropped">取消</option>
                            </select>
                        </div>
                    </div>
                    <div>
                        <label className="text-[10px] font-bold text-slate-500">结果（按人设，不一定成功）</label>
                        <textarea rows={3} value={draft.result || ''} onChange={e => setDraft({ ...draft, result: e.target.value })}
                            placeholder="例如：失败——他低估了对手，方案被否；或：部分成功……" className={inputCls} />
                    </div>
                </>
            )}
            <div className="flex gap-2 pt-1">
                <button onClick={saveEdit} className="flex-1 py-1.5 rounded-lg bg-indigo-500 text-white text-[11px] font-bold active:scale-95">保存</button>
                <button onClick={() => setEditing(null)} className="flex-1 py-1.5 rounded-lg bg-slate-200 text-slate-600 text-[11px] font-bold active:scale-95">取消</button>
            </div>
        </div>
    );

    return (
        <div className="bg-white rounded-3xl p-4 shadow-sm border border-slate-100 space-y-4">
            <div className="text-center">
                <h3 className="text-[17px] font-bold text-slate-700">主线</h3>
                <p className="text-[11px] text-slate-400 mt-1">按人设 + 已有记忆生成阶段与关键节点，可随时手动改。</p>
            </div>

            <div className="space-y-2 text-[11px] text-slate-500">
                <p><b>按人设 + 记忆生成</b> · 阶段与节点接住他已有的生活，不重复、不凭空另起。</p>
                <p><b>认知边界</b> · 他只知道已公开的安排；突发事件当天才发生。</p>
                <p><b>结果不预设</b> · 每件事按他的性格、能力和处境决定：成功 / 部分成功 / 失败 / 意外转向都可以。</p>
            </div>

            <button
                onClick={() => void generate()}
                disabled={busy}
                className="w-full py-2 rounded-xl text-xs font-bold bg-primary text-white disabled:opacity-60"
            >
                {busy ? '正在按人设 + 记忆生成…' : (arc ? '重新生成主线' : '按人设 + 记忆生成主线')}
            </button>

            {due.length > 0 && (
                <div className="rounded-xl px-3 py-2 text-[11px]" style={{ background: '#fff7e6', color: '#8a6d3b' }}>
                    有 {due.length} 个节点到期等结果：{due.slice(0, 3).map(b => b.title).join('、')}
                    <span className="block text-[9px] mt-0.5">（点节点「编辑」填结果，按人设决定，不必都成功）</span>
                </div>
            )}

            {arc ? (
                <div className="space-y-3 border-t border-slate-100 pt-3">
                    {arc.arena && <p className="text-[10px] text-slate-400">场域：{arc.arena}{arc.standing ? ` · 位置：${arc.standing}` : ''} · {arc.scale === 'light' ? '简略主线' : '完整主线'}</p>}
                    {arc.phases.map(p => (
                        <div key={p.id} className="rounded-xl border border-slate-200 p-3">
                            <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                    <b className="text-[12px] text-slate-700">{p.title}</b>
                                    <span className="ml-2 text-[9px] text-slate-400">{p.from} ~ {p.to}</span>
                                </div>
                                <button onClick={() => openPhaseEdit(p.id)} className="shrink-0 text-[10px] text-indigo-500 font-bold">编辑</button>
                                <button onClick={() => deletePhase(p.id)} className="shrink-0 text-[10px] text-rose-400 font-bold">删除</button>
                            </div>
                            {p.summary && <p className="text-[10px] text-slate-500 mt-1">{p.summary}</p>}
                            {editing?.kind === 'phase' && editing.phaseId === p.id && editForm(editing)}

                            <ul className="mt-2 space-y-1">
                                {p.beats.map(b => (
                                    <li key={b.id} className="text-[10px] text-slate-500">
                                        <div className="flex items-center gap-2">
                                            <span className="tabular-nums text-slate-400">{b.date.slice(5)}</span>
                                            <span className={`flex-1 ${b.status === 'done' ? 'line-through opacity-60' : ''}`}>{b.title}</span>
                                            {b.known ? <span className="text-[9px] text-slate-300">公开</span> : <span className="text-[9px] text-rose-300">当天才知道</span>}
                                            <button onClick={() => openBeatEdit(p.id, b)} className="text-[10px] text-indigo-500 font-bold">编辑</button>
                                            <button onClick={() => deleteBeat(p.id, b.id)} className="text-[10px] text-rose-400 font-bold">删</button>
                                        </div>
                                        {b.result && <div className="mt-0.5 pl-12 text-[9px] text-slate-400">→ {b.result}</div>}
                                        {editing?.kind === 'beat' && editing.phaseId === p.id && editing.beatId === b.id && editForm(editing)}
                                    </li>
                                ))}
                            </ul>
                            <button onClick={() => addBeat(p.id)} className="mt-2 text-[10px] text-indigo-400 font-bold">+ 新增节点</button>
                        </div>
                    ))}
                    <button onClick={addPhase} className="w-full py-2 rounded-xl border border-dashed border-slate-300 text-[11px] text-slate-400 font-bold">+ 新增阶段</button>
                </div>
            ) : (
                <p className="text-[11px] text-slate-300 text-center py-4">还没有主线。点上面按人设 + 记忆生成。</p>
            )}
        </div>
    );
};

export default StoryArcPanel;
