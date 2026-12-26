/**
 * 世界书自检（复刻 sleepy 预设页「自察」C1 · 条目级命中清单）。
 *
 * 铁律：命中判定必须调 isWorldbookEntryActive / describeWorldbookHit，
 * 与线上注入同源。绝不在这里写第二份关键词判定——否则自检说命中、
 * 实际没注入，比没有自检更误导人。
 *
 * 只读：不发请求、不改数据、不落库。
 */
import React, { useEffect, useMemo, useState } from 'react';
import Modal from '../os/Modal';
import { useOS } from '../../context/OSContext';
import { DB } from '../../utils/db';
import { describeWorldbookHit, isWorldbookEntryActive, type WorldbookLike } from '../../utils/worldbook';
import {
    filterWorldbooksForScene,
    WORLDBOOK_SCENE_CATEGORIES,
    type WorldbookSceneId,
} from '../../utils/worldbookScenes';
import type { Message } from '../../types';

interface HitRow {
    book: WorldbookLike;
    active: boolean;
    why: string;
    tokens: number;
}

const SCENE_OPTIONS = WORLDBOOK_SCENE_CATEGORIES.flatMap(cat =>
    cat.subs.map(sub => ({ id: sub.id as WorldbookSceneId, label: `${cat.label} · ${sub.label}` })),
);

const WorldbookSelfCheckModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
    const { characters, addToast } = useOS();
    const [charId, setCharId] = useState('');
    const [scene, setScene] = useState<WorldbookSceneId>('chat.private');
    const [recentText, setRecentText] = useState('');
    const [rows, setRows] = useState<HitRow[] | null>(null);

    const char = useMemo(() => characters.find(c => c.id === charId), [characters, charId]);

    useEffect(() => {
        if (!isOpen) return;
        if (!charId && characters.length > 0) setCharId(characters[0].id);
    }, [isOpen, characters, charId]);

    // 换角色自动拉最近 30 条聊天填进文本框；用户可随意改写再自检
    useEffect(() => {
        if (!isOpen || !charId) return;
        let alive = true;
        DB.getRecentMessagesByCharId(charId, 30)
            .then((msgs: Message[]) => {
                if (!alive) return;
                const text = msgs.map(m =>
                    `${m.role === 'user' ? '用户' : '角色'}：${typeof m.content === 'string' ? m.content : ''}`,
                ).join('\n').slice(-4000);
                setRecentText(text);
                setRows(null);
            })
            .catch(() => { /* 读不到就留空，用户可手贴 */ });
        return () => { alive = false; };
    }, [charId, isOpen]);

    const run = () => {
        if (!char) { addToast('先选一个角色', 'error'); return; }
        const messages = recentText.split('\n').filter(Boolean).map(line => ({
            role: line.startsWith('用户') ? 'user' : 'assistant',
            content: line.replace(/^(用户|角色)[：:]\s*/, ''),
        }));
        // 场景过滤与线上同一函数；命中判定同一函数；原因只是展示文案
        const sceneBooks = filterWorldbooksForScene(char.mountedWorldbooks || [], scene);
        const result: HitRow[] = sceneBooks.map(book => ({
            book,
            active: isWorldbookEntryActive(book, messages),
            why: describeWorldbookHit(book, messages) + (book.useProbability ? '（概率触发）' : ''),
            tokens: Math.ceil((book.content || '').length / 1.5),
        }));
        setRows(result);
    };

    const activeRows = rows?.filter(r => r.active) || [];
    const totalTokens = activeRows.reduce((sum, r) => sum + r.tokens, 0);
    // 与 sleepy 预算条同款红黄绿；token 是粗估（中文 1.5 字/tok），只用来横向比较，不作精确计量
    const budget = totalTokens > 4000 ? 'over' : totalTokens > 2000 ? 'warn' : 'ok';

    return (
        <Modal
            isOpen={isOpen}
            title="世界书自检"
            onClose={onClose}
            footer={
                <div className="flex gap-3 w-full">
                    <button onClick={onClose} className="flex-1 py-3 bg-slate-100 text-slate-600 font-bold rounded-2xl active:scale-95">关闭</button>
                    <button onClick={run} className="flex-1 py-3 bg-indigo-500 text-white font-bold rounded-2xl shadow-lg shadow-indigo-200 active:scale-95">开始自检</button>
                </div>
            }
        >
            <div className="space-y-3 text-xs">
                <p className="text-[11px] leading-relaxed text-slate-500 bg-slate-50 rounded-xl p-3">
                    用该角色当前挂载的世界书 + 最近 30 条聊天，按「线上同一套判定」算出这轮会注入哪些条目。只读展示，不发请求、不改数据。
                </p>

                <div>
                    <label className="text-[10px] font-bold text-slate-400">角色</label>
                    <select
                        value={charId}
                        onChange={e => { setCharId(e.target.value); setRows(null); }}
                        className="mt-1 w-full bg-slate-50 rounded-xl p-2.5 text-xs text-slate-700 outline-none"
                    >
                        {characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                </div>

                <div>
                    <label className="text-[10px] font-bold text-slate-400">场景</label>
                    <select
                        value={scene}
                        onChange={e => { setScene(e.target.value as WorldbookSceneId); setRows(null); }}
                        className="mt-1 w-full bg-slate-50 rounded-xl p-2.5 text-xs text-slate-700 outline-none"
                    >
                        {SCENE_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </select>
                </div>

                <div>
                    <label className="text-[10px] font-bold text-slate-400">近期对话（可改，判定就吃这段）</label>
                    <textarea
                        value={recentText}
                        onChange={e => { setRecentText(e.target.value); setRows(null); }}
                        rows={5}
                        className="mt-1 w-full bg-slate-50 rounded-xl p-2.5 text-[11px] text-slate-600 outline-none resize-none leading-relaxed"
                        placeholder={'用户：……\n角色：……'}
                    />
                </div>

                {rows && (
                    <div className="border-t border-slate-100 pt-3 space-y-2">
                        <p className={`text-[11px] font-bold leading-relaxed ${activeRows.length ? 'text-indigo-500' : 'text-slate-400'}`}>
                            {activeRows.length
                                ? `本轮世界书命中 ${activeRows.length} 条：${activeRows.map(r => `${r.book.title || '未命名'}（${r.why}）`).join('、')}`
                                : '本轮世界书没有命中任何条目（常驻与关键词都没打中）。'}
                        </p>
                        <div className={`rounded-xl p-2.5 flex items-center justify-between ${
                            budget === 'over' ? 'bg-rose-50 text-rose-600'
                                : budget === 'warn' ? 'bg-amber-50 text-amber-600'
                                    : 'bg-emerald-50 text-emerald-600'
                        }`}>
                            <span className="text-[11px] font-bold">本轮注入量（粗估）</span>
                            <span className="text-xs font-bold">≈{totalTokens} tok</span>
                        </div>
                        <div className="space-y-1">
                            {rows.map((r, i) => (
                                <div key={i} className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 ${
                                    r.active ? 'bg-indigo-50/60' : 'bg-slate-50 opacity-60'
                                }`}>
                                    <div className="min-w-0 flex-1">
                                        <div className={`text-[11px] font-bold truncate ${r.active ? 'text-slate-700' : 'text-slate-400 line-through'}`}>
                                            {r.book.title || '未命名条目'}{!r.active && ' · 未命中'}
                                        </div>
                                        <div className="text-[10px] text-slate-400 truncate">{r.why}</div>
                                    </div>
                                    <span className="shrink-0 text-[10px] text-slate-400">≈{r.tokens} tok</span>
                                </div>
                            ))}
                            {rows.length === 0 && <p className="text-[11px] text-slate-400">这个角色还没挂载世界书。</p>}
                        </div>
                    </div>
                )}
            </div>
        </Modal>
    );
};

export default WorldbookSelfCheckModal;
