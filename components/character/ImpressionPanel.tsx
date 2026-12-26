/**
 * 印象档案面板（2026-12-15：新增相处栏 + 全字段可编辑）。
 * - 相处栏 = treatment_preference，char 视角下认为 user 喜欢被怎样对待；由 AI 生成/更新产出，用户可编辑。
 * - 面板内所有字段点击即可编辑；改动登记到 userEditedFields，AI「追加/更新」时 merge 保留用户版（见 utils/impression.ts）。
 * - 保存沿用 onUpdateImpression → handleChange('impression') → 自动落库，无额外 state 到 Character.tsx。
 */
import React from 'react';
import { UserImpression } from '../../types';
import { normalizeUserImpression } from '../../utils/impression';

/** 单个可编辑文本：点击变输入框，回车/失焦提交，Esc 取消。 */
const EditableText: React.FC<{
    value: string;
    onCommit: (next: string) => void;
    multiline?: boolean;
    placeholder?: string;
    className?: string;
    emptyHint?: string;
}> = ({ value, onCommit, multiline, placeholder, className = '', emptyHint = '点击填写…' }) => {
    const [editing, setEditing] = React.useState(false);
    const [draft, setDraft] = React.useState(value);
    const inputRef = React.useRef<HTMLInputElement & HTMLTextAreaElement>(null);

    React.useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
    React.useEffect(() => { if (editing) inputRef.current?.focus(); }, [editing]);

    const commit = () => {
        setEditing(false);
        const next = multiline ? draft : draft.trim();
        if (next !== value) onCommit(next);
    };

    if (!editing) {
        return (
            <span
                onClick={() => { setDraft(value); setEditing(true); }}
                title="点击编辑"
                className={`cursor-text hover:bg-indigo-50/60 hover:ring-1 hover:ring-indigo-200 rounded px-0.5 -mx-0.5 transition-colors ${className}`}
            >
                {value || <span className="opacity-40 italic">{emptyHint}</span>}
            </span>
        );
    }
    const common = {
        ref: inputRef as any,
        value: draft,
        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(e.target.value),
        onBlur: commit,
        placeholder,
        className: 'w-full bg-white border border-indigo-300 rounded-lg px-2 py-1 text-sm text-slate-700 outline-none focus:ring-2 focus:ring-indigo-200',
    };
    return multiline
        ? <textarea {...common} rows={4} onKeyDown={e => { if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} />
        : <input {...common} type="text" onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setDraft(value); setEditing(false); } }} />;
};

/** 标签组：可逐个删除、可新增（原生 tag 样式不变）。 */
const EditableTags: React.FC<{
    title: string;
    tags: string[];
    color: string;
    onChange: (next: string[]) => void;
}> = ({ title, tags, color, onChange }) => {
    const [adding, setAdding] = React.useState(false);
    const [draft, setDraft] = React.useState('');
    const inputRef = React.useRef<HTMLInputElement>(null);
    React.useEffect(() => { if (adding) inputRef.current?.focus(); }, [adding]);
    const add = () => {
        const v = draft.trim();
        if (v && !tags.includes(v)) onChange([...tags, v]);
        setDraft(''); setAdding(false);
    };
    return (
        <div className="mb-4">
            <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 flex items-center gap-2">
                <span className={`w-1.5 h-1.5 rounded-full ${color}`}></span> {title}
            </h4>
            <div className="flex flex-wrap gap-2">
                {tags.map((tag, index) => (
                    <span key={`${tag}-${index}`} className="inline-flex items-center px-2.5 py-1 rounded-lg bg-white border border-slate-100 text-xs text-slate-600 shadow-sm">
                        {tag}
                        <button onClick={() => onChange(tags.filter(t => t !== tag))} className="ml-1.5 text-slate-300 hover:text-red-400" title="删除">x</button>
                    </span>
                ))}
                {adding ? (
                    <input
                        ref={inputRef}
                        value={draft}
                        onChange={e => setDraft(e.target.value)}
                        onBlur={add}
                        onKeyDown={e => { if (e.key === 'Enter') add(); if (e.key === 'Escape') { setDraft(''); setAdding(false); } }}
                        placeholder="输入后回车"
                        className="w-28 bg-white border border-indigo-300 rounded-lg px-2 py-1 text-xs outline-none focus:ring-2 focus:ring-indigo-200"
                    />
                ) : (
                    <button onClick={() => setAdding(true)} className="px-2 py-1 rounded-lg border border-dashed border-slate-300 text-xs text-slate-400 hover:border-indigo-400 hover:text-indigo-500" title="新增">+ 添加</button>
                )}
            </div>
        </div>
    );
};

const MBTIBar: React.FC<{ labelLeft: string; labelRight: string; value: number; color: string }> = ({ labelLeft, labelRight, value, color }) => (
    <div className="flex items-center gap-2 text-[10px] font-bold text-slate-500 w-full">
        <span className={`w-4 text-center ${value < 50 ? color : 'opacity-50'}`}>{labelLeft}</span>
        <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden relative">
            <div className={`absolute top-0 bottom-0 w-1.5 rounded-full ${color} transition-all duration-1000`} style={{ left: `${value}%`, transform: 'translateX(-50%)' }}></div>
        </div>
        <span className={`w-4 text-center ${value > 50 ? color : 'opacity-50'}`}>{labelRight}</span>
    </div>
);

interface ImpressionPanelProps {
    impression: UserImpression | undefined;
    isGenerating: boolean;
    onGenerate: (type: 'initial' | 'update') => void;
    onUpdateImpression: (newImp: UserImpression) => void;
    onDelete?: () => void;
}

const ImpressionPanel: React.FC<ImpressionPanelProps> = ({ impression, isGenerating, onGenerate, onUpdateImpression, onDelete }) => {
    const [showDeleteConfirm, setShowDeleteConfirm] = React.useState(false);
    const [draft, setDraft] = React.useState<UserImpression | undefined>(() => normalizeUserImpression(impression));
    const [dirty, setDirty] = React.useState(false);

    // 外部 impression 变化（含 AI 生成完成、切角色）时重置 draft。
    React.useEffect(() => {
        setDraft(normalizeUserImpression(impression));
        setDirty(false);
    }, [impression]);

    /** 改某字段并登记路径，供 AI 更新时保留。 */
    const edit = (path: string, apply: (d: UserImpression) => void) => {
        if (!draft) return;
        const next = JSON.parse(JSON.stringify(draft)) as UserImpression;
        apply(next);
        const edited = new Set(next.userEditedFields || []);
        edited.add(path);
        next.userEditedFields = Array.from(edited);
        setDraft(next);
        setDirty(true);
    };

    const setSimple = (path: string, value: string) => edit(path, d => { (d as any)[path] = value; });
    const setNested = (group: keyof UserImpression, path: string, value: string | string[]) =>
        edit(`${String(group)}.${path}`, d => { (d as any)[group][path] = value; });

    const save = () => { if (draft && dirty) { onUpdateImpression(draft); setDirty(false); } };
    const cancel = () => { setDraft(normalizeUserImpression(impression)); setDirty(false); };

    if (!draft && !isGenerating) {
        return (
            <div className="flex flex-col items-center justify-center h-full text-center p-8 space-y-6">
                <div className="w-24 h-24 bg-indigo-50 rounded-full flex items-center justify-center text-indigo-200">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1} stroke="currentColor" className="w-12 h-12">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.042 21.672 13.684 16.6m0 0-2.51 2.225.569-9.47 5.227 7.917-3.286-.672ZM12 2.25V4.5m5.834.166-1.591 1.591M20.25 10.5H18M7.757 14.743l-1.59 1.59M6 10.5H3.75m4.007-4.243-1.59-1.59" />
                    </svg>
                </div>
                <div>
                    <h3 className="text-lg font-bold text-slate-700">尚未生成印象档案</h3>
                    <p className="text-sm text-slate-400 mt-2 max-w-xs mx-auto">让 AI 回顾你们的长期记忆和近期互动，生成一份角色视角下的私密印象档案。生成后所有内容都可以直接点开修改。</p>
                </div>
                <button
                    onClick={() => onGenerate('initial')}
                    className="px-8 py-3 bg-indigo-600 text-white rounded-full font-bold shadow-lg shadow-indigo-200 hover:bg-indigo-700 active:scale-95 transition-all"
                >
                    开始深度分析
                </button>
            </div>
        );
    }

    if (isGenerating) {
        return (
            <div className="flex flex-col items-center justify-center h-full space-y-4">
                <div className="relative w-20 h-20">
                    <div className="absolute inset-0 border-4 border-slate-100 rounded-full"></div>
                    <div className="absolute inset-0 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
                </div>
                <p className="text-sm text-slate-500 font-medium animate-pulse">正在整理你们的长期互动印象...</p>
                <p className="text-xs text-slate-400">构建思维侧写 / 梳理情绪轨迹</p>
            </div>
        );
    }
    if (!draft) return null;

    return (
        <div className="space-y-6 animate-fade-in pb-10">
            <div className="flex justify-between items-center bg-white p-4 rounded-2xl border border-slate-100 shadow-sm">
                <div>
                    <div className="text-[10px] text-slate-400 uppercase tracking-widest font-bold">版本 {draft.version.toFixed(1)}</div>
                    <div className="text-xs text-slate-600">上次更新: {new Date(draft.lastUpdated || Date.now()).toLocaleDateString()}</div>
                </div>
                <div className="flex gap-2 flex-wrap justify-end">
                    {onDelete && <button onClick={() => setShowDeleteConfirm(true)} className="px-3 py-1.5 text-xs font-bold text-red-400 bg-red-50 rounded-lg hover:bg-red-100">删除</button>}
                    <button onClick={() => onGenerate('initial')} className="px-3 py-1.5 text-xs font-bold text-slate-400 bg-slate-50 rounded-lg hover:bg-slate-100">重置</button>
                    <button onClick={() => onGenerate('update')} className="px-4 py-1.5 text-xs font-bold text-white bg-indigo-500 rounded-lg shadow-md shadow-indigo-200 hover:bg-indigo-600 active:scale-95 transition-all">追加/更新</button>
                </div>
            </div>

            {/* 相处栏：char 视角下认为 user 喜欢被怎样对待（AI 生成/更新，用户可改） */}
            <div className="relative bg-gradient-to-br from-rose-50 to-amber-50 rounded-3xl p-6 border border-rose-100 shadow-sm">
                <div className="absolute top-0 right-0 -mt-3 -mr-3 w-20 h-20 bg-rose-100/40 rounded-full blur-2xl"></div>
                <h3 className="text-sm font-bold text-rose-600 mb-1 flex items-center gap-2 relative z-10">💛 TA 喜欢被怎样对待</h3>
                <p className="text-[10px] text-rose-400/80 mb-3 relative z-10">TA 眼中的你 · 相处偏好由 TA 生成，你改过的内容会被保留</p>
                <div className="relative z-10 text-sm text-slate-700 leading-relaxed">
                    <EditableText
                        value={draft.treatment_preference || ''}
                        onCommit={v => setSimple('treatment_preference', v)}
                        multiline
                        placeholder="例如：TA 觉得你希望被认真倾听、被记住随口说过的小事；不喜欢被敷衍或催着回复…"
                        emptyHint="点击补充 TA 眼中你喜欢的相处方式…"
                        className="block whitespace-pre-wrap"
                    />
                </div>
            </div>

            <div className="relative bg-gradient-to-br from-indigo-500 to-purple-600 rounded-3xl p-6 text-white shadow-lg overflow-hidden">
                <div className="absolute top-0 right-0 -mt-4 -mr-4 w-24 h-24 bg-white/10 rounded-full blur-2xl"></div>
                <h3 className="text-xs font-bold text-white/60 uppercase tracking-widest mb-3">核心印象</h3>
                <p className="text-lg font-light leading-relaxed italic opacity-95">
                    "<EditableText value={draft.personality_core.summary} onCommit={v => setNested('personality_core', 'summary', v)} multiline className="inline" emptyHint="点击补充核心印象…" />"
                </p>
                <div className="mt-6 pt-4 border-t border-white/20 grid grid-cols-2 gap-4">
                    <div>
                        <div className="text-[10px] text-white/60 uppercase mb-1">互动模式</div>
                        <div className="text-sm font-medium"><EditableText value={draft.personality_core.interaction_style} onCommit={v => setNested('personality_core', 'interaction_style', v)} /></div>
                    </div>
                    <div>
                        <div className="text-[10px] text-white/60 uppercase mb-1">语气感知</div>
                        <div className="text-sm font-medium"><EditableText value={draft.behavior_profile.tone_style} onCommit={v => setNested('behavior_profile', 'tone_style', v)} /></div>
                    </div>
                </div>
            </div>

            {draft.mbti_analysis && (
                <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm relative overflow-hidden">
                    <div className="absolute -right-6 -top-6 w-24 h-24 bg-teal-50 rounded-full blur-xl pointer-events-none"></div>
                    <div className="flex justify-between items-start mb-4 relative z-10">
                        <h3 className="text-sm font-bold text-slate-700 flex items-center gap-2">
                            <img src="https://cdnjs.cloudflare.com/ajax/libs/twemoji/14.0.2/72x72/1f9e9.png" alt="" className="w-5 h-5" /> MBTI 侧写
                        </h3>
                        <span className="text-2xl font-black text-slate-800 tracking-tighter bg-teal-100/50 px-2 rounded-lg text-teal-700">
                            <EditableText value={draft.mbti_analysis.type} onCommit={v => edit('mbti_analysis.type', d => { if (d.mbti_analysis) d.mbti_analysis.type = v; })} />
                        </span>
                    </div>
                    <div className="space-y-3 mb-5">
                        <MBTIBar labelLeft="E" labelRight="I" value={draft.mbti_analysis.dimensions.e_i} color="text-teal-500 bg-teal-500" />
                        <MBTIBar labelLeft="S" labelRight="N" value={draft.mbti_analysis.dimensions.s_n} color="text-teal-500 bg-teal-500" />
                        <MBTIBar labelLeft="T" labelRight="F" value={draft.mbti_analysis.dimensions.t_f} color="text-teal-500 bg-teal-500" />
                        <MBTIBar labelLeft="J" labelRight="P" value={draft.mbti_analysis.dimensions.j_p} color="text-teal-500 bg-teal-500" />
                    </div>
                    <div className="bg-slate-50 p-3 rounded-xl">
                        <p className="text-xs text-slate-600 leading-relaxed italic">"<EditableText value={draft.mbti_analysis.reasoning} onCommit={v => edit('mbti_analysis.reasoning', d => { if (d.mbti_analysis) d.mbti_analysis.reasoning = v; })} multiline className="inline" />"</p>
                    </div>
                </div>
            )}

            <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm">
                <h3 className="text-sm font-bold text-slate-700 mb-6 flex items-center gap-2">
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 text-indigo-500" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4a1 1 0 001.414 0l4-4a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                    价值地图
                </h3>
                <EditableTags title="观察到的特质" tags={draft.personality_core.observed_traits} color="bg-blue-400" onChange={v => setNested('personality_core', 'observed_traits', v)} />
                <EditableTags title="TA 喜欢的" tags={draft.value_map.likes} color="bg-pink-400" onChange={v => setNested('value_map', 'likes', v)} />
                <EditableTags title="TA 讨厌的" tags={draft.value_map.dislikes} color="bg-slate-400" onChange={v => setNested('value_map', 'dislikes', v)} />
                <div className="mt-4 p-4 bg-slate-50 rounded-xl">
                    <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">核心价值观推测</div>
                    <p className="text-sm text-slate-600"><EditableText value={draft.value_map.core_values} onCommit={v => setNested('value_map', 'core_values', v)} multiline /></p>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-4">
                <div className="bg-white/60 p-4 rounded-2xl border border-white/60 shadow-sm">
                    <h4 className="text-xs font-bold text-slate-500 mb-2">情绪状态总结</h4>
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap"><EditableText value={draft.behavior_profile.emotion_summary} onCommit={v => setNested('behavior_profile', 'emotion_summary', v)} multiline emptyHint="点击填写…" /></p>
                </div>
                <div className="bg-white rounded-2xl p-5 border border-slate-100 shadow-sm">
                    <div className="grid grid-cols-2 gap-6">
                        <div>
                            <div className="text-[10px] font-bold text-green-500 uppercase tracking-widest mb-2">正向触发器</div>
                            <div className="text-xs text-slate-600 space-y-1">
                                <EditableTags title="" tags={draft.emotion_schema.triggers.positive} color="bg-green-400" onChange={v => edit('emotion_schema.triggers.positive', d => { d.emotion_schema.triggers.positive = v; })} />
                            </div>
                        </div>
                        <div>
                            <div className="text-[10px] font-bold text-red-400 uppercase tracking-widest mb-2">压力/雷区</div>
                            <div className="text-xs text-slate-600 space-y-1">
                                <EditableTags title="" tags={draft.emotion_schema.triggers.negative} color="bg-red-400" onChange={v => edit('emotion_schema.triggers.negative', d => { d.emotion_schema.triggers.negative = v; })} />
                            </div>
                        </div>
                    </div>
                </div>
                <div className="bg-white rounded-2xl p-5 border border-slate-100 shadow-sm">
                    <div className="text-[10px] font-bold text-indigo-400 uppercase tracking-widest mb-2">舒适区</div>
                    <p className="text-sm text-slate-600"><EditableText value={draft.emotion_schema.comfort_zone} onCommit={v => setNested('emotion_schema', 'comfort_zone', v)} multiline /></p>
                </div>
                <div className="bg-white rounded-2xl p-5 border border-slate-100 shadow-sm">
                    <EditableTags title="压力信号" tags={draft.emotion_schema.stress_signals} color="bg-orange-400" onChange={v => setNested('emotion_schema', 'stress_signals', v)} />
                </div>
            </div>

            {draft.observed_changes && draft.observed_changes.length > 0 && (
                <div className="bg-amber-50 p-4 rounded-2xl border border-amber-100">
                    <h4 className="text-[10px] font-bold text-amber-500 uppercase tracking-widest mb-2">最近观察到的变化</h4>
                    <EditableTags title="" tags={draft.observed_changes} color="bg-amber-400" onChange={v => setSimple('observed_changes', v as any)} />
                </div>
            )}

            {/* 保存 / 取消（有改动才显示） */}
            {dirty && (
                <div className="sticky bottom-4 z-20 flex gap-3 bg-white/95 backdrop-blur rounded-2xl border border-indigo-200 shadow-lg p-3">
                    <button onClick={cancel} className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-600 font-bold text-sm">取消</button>
                    <button onClick={save} className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white font-bold text-sm shadow-md shadow-indigo-200 active:scale-[0.98]">保存修改</button>
                </div>
            )}

            {showDeleteConfirm && (
                <div className="fixed inset-0 z-[999] bg-black/40 backdrop-blur-sm flex items-center justify-center px-6">
                    <div className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl">
                        <div className="text-base font-bold text-slate-700">删除印象档案？</div>
                        <p className="mt-2 text-sm text-slate-500 leading-relaxed">这份深度分析报告（含相处栏）将被彻底删除，删除后可以重新生成。</p>
                        <div className="mt-5 flex gap-3">
                            <button onClick={() => setShowDeleteConfirm(false)} className="flex-1 py-2.5 rounded-2xl bg-slate-100 text-slate-600 font-bold text-sm">取消</button>
                            <button onClick={() => { setShowDeleteConfirm(false); onDelete?.(); }} className="flex-1 py-2.5 rounded-2xl bg-red-500 text-white font-bold text-sm shadow-lg shadow-red-200">删除</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default ImpressionPanel;
