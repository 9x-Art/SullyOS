/**
 * 关系档案面板 —— 借鉴 LiToT 的 ARCHIVE / MEMORY 页面（自用）。
 * CURRENT STATE / 关系温度 / WEATHER 14 DAYS / RELATION CORE。
 * 数据与聊天里的 <stage> 标签共用 CharacterProfile 的 relation* 字段。
 */
import React from 'react';
import type { CharacterProfile } from '../../types';
import { getLocalDateKey } from '../../utils/localDate';

interface Props {
    char: CharacterProfile;
    onSave: (patch: Partial<CharacterProfile>) => void;
}

const RelationArchivePanel: React.FC<Props> = ({ char, onSave }) => {
    const st = char.relationStage;
    const temp = char.relationTemp ?? 50;
    const weather = (char.relationWeather || []).slice(-14);
    const today = getLocalDateKey();
    const hasWeatherToday = weather.some(w => w.date === today);

    const setTemp = (n: number) => onSave({ relationTemp: Math.max(0, Math.min(100, n)) });
    const setLabel = (label: string) => onSave({ relationStage: { ...(st || {}), label, at: Date.now() } });
    const setSummary = (summary: string) => onSave({ relationStage: { ...(st || {}), summary, at: Date.now() } });
    const setCore = (relationCore: string) => onSave({ relationCore });
    const addWeather = () => {
        // 手动记一条今天的天气（模型也会在总结时自己写）
        const mood = window.prompt('今天你们之间的气氛（一句话，如「风平浪静」）：');
        if (!mood?.trim()) return;
        const list = weather.filter(w => w.date !== today);
        onSave({ relationWeather: [...list, { date: today, mood: mood.trim().slice(0, 40) }].slice(-14) });
    };

    const tempWord = temp < 25 ? '冷' : temp < 50 ? '偏冷' : temp < 75 ? '稳定' : '热';

    return (
        <div className="space-y-4">
            <div className="bg-white rounded-3xl p-4 shadow-sm border border-slate-100 space-y-3">
                <div>
                    <p className="text-[10px] font-bold text-rose-500 uppercase tracking-widest">ARCHIVE · MEMORY</p>
                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">你们之间的关系会在这里逐步沉淀，也可以自己写。跟「对外关系状态」分开——这里记的是私下的你们。</p>
                </div>

                {/* CURRENT STATE */}
                <div className="rounded-2xl p-3" style={{ background: '#f5f3ef' }}>
                    <p className="text-[9px] font-bold tracking-widest text-slate-400">CURRENT STATE</p>
                    <input
                        value={st?.label || ''}
                        onChange={e => setLabel(e.target.value)}
                        placeholder="尚未形成阶段"
                        className="w-full bg-transparent text-[15px] font-bold text-slate-500 outline-none border-b border-transparent focus:border-slate-300 mt-1 pb-0.5"
                    />
                    <textarea
                        value={st?.summary || ''}
                        onChange={e => setSummary(e.target.value)}
                        placeholder="关系会在每次总结后逐步沉淀，也可以自己写。"
                        rows={2}
                        className="w-full bg-transparent text-[11px] text-slate-400 outline-none resize-none mt-2 leading-relaxed"
                    />
                    {st?.now && <p className="text-[10px] text-slate-500 mt-1">这几天：{st.now}{st.nowCause ? `（${st.nowCause}）` : ''}</p>}

                    {/* 关系温度 */}
                    <div className="mt-3 pt-3 border-t border-slate-200/70">
                        <div className="flex items-center justify-between text-[10px]">
                            <span className="font-bold text-slate-600">关系温度</span>
                            <span className="text-slate-500">{tempWord} · {temp}</span>
                        </div>
                        <input type="range" min={0} max={100} value={temp} onChange={e => setTemp(Number(e.target.value))} className="w-full accent-rose-500 mt-1.5" />
                        <div className="flex justify-between text-[9px] text-slate-400"><span>冷</span><span>50</span><span>热</span></div>
                    </div>
                </div>

                {/* WEATHER 14 DAYS */}
                <div>
                    <div className="flex items-center justify-between">
                        <p className="text-[10px] font-bold tracking-widest text-slate-500">WEATHER · 14 DAYS</p>
                        <button onClick={addWeather} className="text-[10px] text-rose-500 underline underline-offset-2">记一条</button>
                    </div>
                    {weather.length ? (
                        <>
                            <p className="text-[18px] font-bold text-slate-700 mt-2">{weather[weather.length - 1].mood}</p>
                            <div className="flex gap-1 mt-2">
                                {weather.map((w, i) => <span key={`${w.date}-${i}`} className="h-1.5 flex-1 rounded-full bg-rose-300" title={`${w.date} ${w.mood}`} />)}
                            </div>
                            <div className="flex justify-between text-[9px] text-slate-400 mt-1">
                                <span>{weather[0]?.date.slice(5)}</span><span>{weather[weather.length - 1]?.date.slice(5)}</span>
                            </div>
                        </>
                    ) : (
                        <p className="text-[11px] text-slate-300 mt-2 leading-relaxed">还在攒过去 14 天的天气 —— 多聊几天就有走势了。</p>
                    )}
                    {!hasWeatherToday && <p className="text-[9px] text-slate-300 mt-1">今天还没记。</p>}
                </div>

                {/* RELATION CORE */}
                <div className="border-t border-slate-100 pt-3">
                    <p className="text-[10px] font-bold tracking-widest text-slate-500">RELATION CORE</p>
                    <textarea
                        value={char.relationCore || ''}
                        onChange={e => setCore(e.target.value)}
                        placeholder="关系核心会在第一次有效总结后出现。"
                        rows={3}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-[11px] text-slate-600 outline-none resize-none mt-2 leading-relaxed"
                    />
                </div>

                {st?.log && st.log.length > 0 && (
                    <div className="border-t border-slate-100 pt-3">
                        <p className="text-[10px] font-bold tracking-widest text-slate-500">阶段 · {st.log.length}</p>
                        <ol className="mt-1.5 space-y-1">
                            {[...st.log].reverse().slice(-5).map((l, i) => (
                                <li key={i} className="text-[10px] text-slate-500">
                                    <span className="text-slate-400">{new Date(l.at).toLocaleDateString('zh-CN')} </span>
                                    【{l.label}】{l.summary}
                                </li>
                            ))}
                        </ol>
                    </div>
                )}
            </div>
        </div>
    );
};

export default RelationArchivePanel;
