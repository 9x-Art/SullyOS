/**
 * 神经链接 · 地点录入面板（2026-11-28）
 *
 * 用户给角色填常去地点（只有名字），点一下「设为当前」决定本轮提示词注入哪个。
 * 数据存 CharacterProfile.places / currentPlaceId / lastPlaceId，
 * 走父组件 handleChange → 自动保存（跟关系网面板同一套）。
 *
 * 角色也能在聊天里用 [[PLACE:地点名]] 报备切换；清单里没有会自动新建。
 * 但这里永远是「用户说了算」——手点覆盖角色报备。
 */
import React, { useState } from 'react';
import type { CharacterPlace, CharacterProfile } from '../../types';
import { makePlaceId } from '../../utils/placeState';

interface Props {
    char: CharacterProfile;
    /** 改整个地点清单 */
    onChange: (places: CharacterPlace[]) => void;
    /** 切换当前地点：传 placeId；清除传 null。切换时自动记 lastPlaceId */
    onCurrentChange: (placeId: string | null) => void;
}

const PlacesPanel: React.FC<Props> = ({ char, onChange, onCurrentChange }) => {
    const [draft, setDraft] = useState('');
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingName, setEditingName] = useState('');
    const places = char.places || [];
    const currentId = char.currentPlaceId;
    const current = places.find(p => p.id === currentId);

    const add = () => {
        const name = draft.trim();
        if (!name) return;
        if (places.some(p => p.name.trim() === name)) return; // 同名不重复加
        onChange([...places, { id: makePlaceId(), name }]);
        setDraft('');
    };

    const commitEdit = () => {
        if (!editingId) return;
        const name = editingName.trim();
        if (name) {
            onChange(places.map(p => p.id === editingId ? { ...p, name } : p));
        }
        setEditingId(null);
        setEditingName('');
    };

    const remove = (id: string) => {
        const next = places.filter(p => p.id !== id);
        onChange(next);
        if (currentId === id) onCurrentChange(null);
    };

    const setCurrent = (id: string) => {
        if (currentId === id) return;
        onCurrentChange(id);
    };

    return (
        <div className="space-y-4 animate-fade-in">
            <div className="rounded-2xl bg-white/70 border border-slate-200/70 p-4">
                <div className="flex items-center gap-2 mb-1">
                    <span className="text-base">📍</span>
                    <h3 className="text-sm font-bold text-slate-700">地点</h3>
                    <span className="ml-auto text-[10px] text-slate-400">{places.length} 处</span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                    记录 {char.name || 'TA'} 常去的地方。点「设为当前」，聊天时每轮都会提醒 TA 此刻在哪，
                    不再上一句在家、下一句在公司。TA 自己也能在聊天里报备换地方。
                </p>
                <div className="mt-3 flex gap-2">
                    <input
                        value={draft}
                        onChange={e => setDraft(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') add(); }}
                        placeholder="例如：家 / 公司 / 常去的咖啡店"
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 outline-none focus:border-primary/50"
                    />
                    <button
                        onClick={add}
                        disabled={!draft.trim()}
                        className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold active:scale-95 transition-transform disabled:opacity-40">
                        添加
                    </button>
                </div>
            </div>

            {current ? (
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-xs text-emerald-700">
                    <span className="font-bold">此刻在：</span>「{current.name}」
                    <span className="ml-2 text-[10px] text-emerald-500">提示词每轮都会带上</span>
                </div>
            ) : (
                <div className="rounded-2xl bg-slate-50 border border-dashed border-slate-300 px-4 py-3 text-xs text-slate-400">
                    还没设当前地点 —— 现在不会给 TA 注入位置提示。
                </div>
            )}

            {places.length > 0 && (
                <div className="space-y-2">
                    {places.map(p => {
                        const isCurrent = p.id === currentId;
                        return (
                            <div
                                key={p.id}
                                className={`rounded-2xl border px-3 py-3 flex items-center gap-2 ${isCurrent ? 'bg-emerald-50/60 border-emerald-200' : 'bg-white border-slate-200'}`}>
                                {editingId === p.id ? (
                                    <>
                                        <input
                                            value={editingName}
                                            onChange={e => setEditingName(e.target.value)}
                                            onKeyDown={e => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') setEditingId(null); }}
                                            autoFocus
                                            className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-slate-200 text-xs outline-none focus:border-primary/50"
                                        />
                                        <button onClick={commitEdit} className="text-[11px] font-bold text-primary px-2">保存</button>
                                        <button onClick={() => setEditingId(null)} className="text-[11px] text-slate-400 px-1">取消</button>
                                    </>
                                ) : (
                                    <>
                                        <button
                                            onClick={() => setCurrent(p.id)}
                                            disabled={isCurrent}
                                            className={`shrink-0 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-colors ${isCurrent ? 'bg-emerald-500 border-emerald-500' : 'border-slate-300 hover:border-emerald-400'}`}
                                            title={isCurrent ? '当前地点' : '设为当前'}>
                                            {isCurrent && <svg viewBox="0 0 24 24" className="w-4 h-4 text-white" fill="none" stroke="currentColor" strokeWidth={3}><path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" /></svg>}
                                        </button>
                                        <span
                                            onClick={() => { setEditingId(p.id); setEditingName(p.name); }}
                                            className={`flex-1 min-w-0 text-xs truncate cursor-pointer ${isCurrent ? 'font-bold text-emerald-800' : 'text-slate-700'}`}>
                                            {p.name}
                                        </span>
                                        <button
                                            onClick={() => remove(p.id)}
                                            className="shrink-0 text-[11px] text-slate-300 hover:text-rose-400 px-2"
                                            title="删除地点">
                                            删除
                                        </button>
                                    </>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default PlacesPanel;
