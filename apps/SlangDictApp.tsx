import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOS } from '../context/OSContext';
import { SlangEntry } from '../types';
import { DB } from '../utils/db';
import { loadSlangs, saveSlangEntry, removeSlangEntry, notifySlangForward } from '../utils/slangStorage';
import { CaretLeft, CaretDown, MagnifyingGlass, Plus, PaperPlaneTilt, BookmarkSimple, Trash } from '@phosphor-icons/react';

type CatFilter = 'all' | 'char' | 'lies' | 'codes' | 'mistakes' | 'daily';

const CAT_LABEL: Record<SlangEntry['cat'], string> = {
    lies: '谎言抓包',
    codes: '专属暗号',
    mistakes: '口误黑历史',
    daily: '日常默契',
};
const CAT_EMOJI: Record<SlangEntry['cat'], string> = {
    lies: '🚨',
    codes: '✨',
    mistakes: '💣',
    daily: '🤝',
};

const LAST_READ_KEY = (charId: string) => `slang_last_read_${charId}`;

// 空表单模板
const EMPTY_FORM = {
    word: '', phonetic: '', cat: 'daily' as SlangEntry['cat'], definition: '', example: '', charNote: '',
};

const SlangDictApp: React.FC = () => {
    const { closeApp, characters, activeCharacterId, setActiveCharacterId, addToast, userProfile } = useOS();
    const char = characters.find(c => c.id === activeCharacterId);

    const [entries, setEntries] = useState<SlangEntry[]>([]);
    const [filter, setFilter] = useState<CatFilter>('all');
    const [search, setSearch] = useState('');
    const [showAdd, setShowAdd] = useState(false);
    const [form, setForm] = useState({ ...EMPTY_FORM });
    const [lastRead, setLastRead] = useState<number>(Date.now());
    const [unreadCount, setUnreadCount] = useState(0);
    const [showCharPicker, setShowCharPicker] = useState(false);

    // 加载当前角色的词条
    const load = useCallback(async () => {
        if (!activeCharacterId) { setEntries([]); return; }
        const rows = await loadSlangs(activeCharacterId);
        setEntries(rows);
        const last = Number(localStorage.getItem(LAST_READ_KEY(activeCharacterId))) || Date.now();
        setLastRead(last);
        setUnreadCount(rows.filter(r => r.createdAt > last).length);
    }, [activeCharacterId]);

    useEffect(() => { load(); }, [load]);

    // 记录"已读到现在"，角标清零
    const markRead = () => {
        if (activeCharacterId) {
            localStorage.setItem(LAST_READ_KEY(activeCharacterId), String(Date.now()));
            setUnreadCount(0);
        }
    };

    // 过滤 + 搜索
    const filtered = useMemo(() => {
        let list = entries;
        if (filter === 'char') list = list.filter(e => e.author === 'char');
        else if (filter !== 'all') list = list.filter(e => e.cat === filter);
        const q = search.trim().toLowerCase();
        if (q) {
            list = list.filter(e =>
                e.word.toLowerCase().includes(q) ||
                e.definition.toLowerCase().includes(q) ||
                (e.example || '').toLowerCase().includes(q) ||
                (e.charNote || '').toLowerCase().includes(q)
            );
        }
        return list;
    }, [entries, filter, search]);

    // 提交新词条
    const submit = async () => {
        const word = form.word.trim();
        const definition = form.definition.trim();
        if (!word || !definition) { addToast('请至少填写词头和真实释义', 'error'); return; }
        const entry: SlangEntry = {
            id: `slang_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            charId: activeCharacterId,
            word,
            phonetic: form.phonetic.trim(),
            cat: form.cat,
            author: 'user', // 弹窗录入一定是用户
            definition,
            example: form.example.trim() || undefined,
            charNote: form.charNote.trim() || undefined,
            createdAt: Date.now(),
            isNew: true,
        };
        await saveSlangEntry(entry);
        setShowAdd(false);
        setForm({ ...EMPTY_FORM });
        await load();
        markRead();
        addToast('已收录「' + word + '」', 'success');
    };

    // 删除词条
    const remove = async (id: string, word: string) => {
        if (!window.confirm(`要删除词条「${word}」吗？`)) return;
        await removeSlangEntry(id);
        await load();
        addToast('已删除', 'info');
    };

    // 转发词条给他
    const forward = async (entry: SlangEntry) => {
        if (!char) return;
        const display = `📖【${entry.word}】\n${char.name}释义：${entry.definition}`;
        await DB.saveMessage({
            charId: char.id,
            role: 'user',
            type: 'slang_card',
            content: display,
            metadata: { slang: entry },
        } as any);
        notifySlangForward(entry); // 通知 Chat.tsx 刷新 + 触发角色回应
        addToast('已转发给 ' + char.name, 'success');
    };

    const authorName = (e: SlangEntry) => (e.author === 'char' ? `${char?.name || 'TA'}偷偷收录` : '我录入的');

    return (
        <div className="w-full h-full flex flex-col bg-[#0e0d0c] text-[#e6dfd5]" style={{ fontFamily: "'Playfair Display','Songti SC','Source Han Serif SC','Noto Serif CJK SC','PingFang SC',Georgia,serif" }}>
            {/* 顶部书封 */}
            <div className="px-5 pt-4 pb-3 bg-gradient-to-b from-[#2a2018]/90 to-transparent border-b border-[#d2aa6e]/15">
                <div className="flex items-center gap-1 mb-2">
                    <button onClick={closeApp} className="p-1 -ml-1 rounded-lg hover:bg-white/5 text-[#a89a86]"><CaretLeft className="w-5 h-5" weight="bold" /></button>
                </div>
                <div className="flex items-start justify-between gap-2 relative">
                    <div className="flex-1 min-w-0">
                        <h1 className="text-[19px] font-bold text-[#f7eedf] flex items-center gap-2">📖 私人黑话词典</h1>
                        {/* 副标题 = 角色切换按钮：点击展开所有角色 popover（每个角色一份独立档案） */}
                        <button
                            type="button"
                            disabled={!char}
                            onClick={() => setShowCharPicker(v => !v)}
                            className={`text-left text-[11px] text-[#a89a86] mt-1 inline-flex items-center gap-1 ${characters.length > 1 ? 'hover:text-[#e5c07b]' : ''}`}
                        >
                            <span className="truncate max-w-[200px]">
                                {char ? `${char.name} & ${userProfile?.name || '我'} · 专属暗号与黑历史百科 (Vol. ${entries.length ? Math.floor(entries.length / 5) + 1 : 1})` : '请先选择一个角色'}
                            </span>
                            {characters.length > 1 && (
                                <CaretDown className={`w-3 h-3 transition-transform ${showCharPicker ? 'rotate-180' : ''}`} weight="bold" />
                            )}
                        </button>
                        {/* 角色切换 popover */}
                        {showCharPicker && characters.length > 0 && (
                            <div className="absolute z-50 top-[58px] left-0 bg-[#1e1a16] border border-[#d2aa6e]/35 rounded-2xl py-1.5 shadow-2xl w-[220px] max-h-[260px] overflow-y-auto">
                                <div className="px-3 py-1 text-[10px] text-[#a89a86] uppercase tracking-widest">切换词条档案</div>
                                {characters.map(c => {
                                    const active = c.id === activeCharacterId;
                                    return (
                                        <button
                                            key={c.id}
                                            type="button"
                                            onClick={() => { setActiveCharacterId(c.id); setShowCharPicker(false); }}
                                            className={`w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-[#d2aa6e]/15 transition-all ${active ? 'bg-[#d2aa6e]/15' : ''}`}
                                        >
                                            <span className="w-1.5 h-1.5 rounded-full" style={{ background: active ? '#e5c07b' : 'transparent', border: active ? 'none' : '1px solid #6d6458' }} />
                                            <span className={`flex-1 truncate text-[12.5px] ${active ? 'text-[#f7eedf] font-medium' : 'text-[#cfc6b8]'}`}>{c.name || '未命名角色'}</span>
                                            {active && <span className="text-[10px] text-[#d4a359]">当前</span>}
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                    {char && (
                        <button
                            onClick={() => setShowAdd(true)}
                            className="bg-[#d2aa6e]/15 border border-[#d2aa6e]/35 text-[#e5c07b] rounded-full px-3 py-1.5 text-[12px] whitespace-nowrap hover:bg-[#d2aa6e]/25 transition-all"
                        >
                            <span className="inline-flex items-center gap-1"><Plus className="w-3.5 h-3.5" weight="bold" /> 收录新词</span>
                        </button>
                    )}
                </div>
                {/* 搜索栏 */}
                <div className="flex items-center gap-2 bg-black/35 border border-white/10 rounded-[14px] px-3 py-1.5 mt-3">
                    <MagnifyingGlass className="w-4 h-4 text-[#7d7162]" weight="bold" />
                    <input
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                        placeholder="搜索暗号、梗、释义或拼音..."
                        className="bg-transparent border-none outline-none text-[13px] text-[#f0e8dc] flex-1 placeholder-[#6d6458]"
                    />
                    <span className="text-[10px] text-[#b5a48f] bg-[#d2aa6e]/15 px-2 py-0.5 rounded-lg whitespace-nowrap">
                        {filtered.length} 个词条{unreadCount > 0 ? ` · ${unreadCount} 新` : ''}
                    </span>
                </div>
                {/* 新词角标横幅 */}
                {unreadCount > 0 && (
                    <button onClick={markRead} className="mt-2 w-full py-1.5 rounded-xl bg-[#d2aa6e]/20 border border-[#d2aa6e]/40 text-[#f7eedf] text-[11px] font-medium">
                        🔔 {unreadCount} 条新收录 · 点此标记已读
                    </button>
                )}
            </div>

            {/* 分类胶囊 */}
            <div className="flex gap-1.5 px-4 py-2 overflow-x-auto border-b border-white/5">
                {([['all', '全部词条'], ['char', '🔒 TA偷偷收录'], ['lies', '🚨 谎言抓包'], ['codes', '✨ 专属暗号'], ['mistakes', '💣 口误黑历史'], ['daily', '🤝 日常默契']] as [CatFilter, string][]).map(([key, label]) => (
                    <button
                        key={key}
                        onClick={() => setFilter(key)}
                        className={`px-2.5 py-1 rounded-[12px] text-[11px] whitespace-nowrap transition-all ${
                            filter === key
                                ? 'bg-[#d2aa6e]/20 border border-[#d4a359] text-[#f7eedf] font-medium'
                                : 'bg-white/3 border border-white/6 text-[#8c8070]'
                        }`}
                    >
                        {label}
                    </button>
                ))}
            </div>

            {/* 词条列表 */}
            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3.5">
                {!char ? (
                    <div className="text-center pt-16 text-[12px] text-[#6d6458]">请先在「神经链接」选择一个角色</div>
                ) : filtered.length === 0 ? (
                    <div className="text-center pt-16 text-[12px] text-[#6d6458]">
                        暂未收录相关暗号词条
                        <div className="text-[10px] opacity-70 mt-1">点击右上角收录第一条吧</div>
                    </div>
                ) : (
                    filtered.map(e => (
                        <div key={e.id} className={`rounded-2xl border p-3.5 relative transition-all ${e.createdAt > lastRead ? 'border-[#d4a359]/70 bg-[#241d14]/80' : 'border-[#d2aa6e]/20 bg-[#1e1a16]/75'}`}>
                            {/* 词头行 */}
                            <div className="flex items-start justify-between gap-2 mb-1.5">
                                <div>
                                    <span className="text-[17px] font-bold text-[#fcefd6]">【{e.word}】</span>
                                    {e.phonetic && <span className="text-[11px] text-[#a89a86] font-mono ml-1">{e.phonetic}</span>}
                                </div>
                                <span className="text-[11px] text-[#d4a359] italic">{CAT_EMOJI[e.cat]} {CAT_LABEL[e.cat]}</span>
                            </div>
                            {/* 归属标签 */}
                            <div className="flex gap-1.5 mb-2">
                                <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${e.author === 'char' ? 'bg-[#b43c3c]/20 border border-[#dc5050]/40 text-[#fca5a5]' : 'bg-[#6495ed]/15 border border-[#6495ed]/35 text-[#93c5fd]'}`}>
                                    {e.author === 'char' ? `🔒 ${authorName(e)}` : `✏️ ${authorName(e)}`}
                                </span>
                            </div>
                            {/* 释义 */}
                            <div className="text-[13px] text-[#f0e6d6] leading-relaxed">{e.definition}</div>
                            {/* 例句 */}
                            {e.example && (
                                <div className="mt-2 bg-black/25 border-l-2 border-[#d2aa6e]/35 rounded-r-lg px-2.5 py-2 text-[11px] text-[#b5a896] italic">{e.example}</div>
                            )}
                            {/* 他的手写便签 */}
                            {e.charNote && (
                                <div className="mt-1.5 bg-[#d4a359]/10 border border-dashed border-[#d4a359]/40 rounded-lg px-2.5 py-2 text-[11.5px] text-[#f7eedf] flex items-start gap-1.5">
                                    <span className="text-[#d4a359] text-[11px]">📌</span>
                                    <span>{e.charNote}</span>
                                </div>
                            )}
                            {/* 操作按钮 */}
                            <div className="flex items-center justify-end gap-2 mt-2.5">
                                <button
                                    onClick={() => forward(e)}
                                    className="inline-flex items-center gap-1 text-[11px] text-[#e5c07b] bg-[#d2aa6e]/15 border border-[#d2aa6e]/30 rounded-full px-2.5 py-1 hover:bg-[#d2aa6e]/25 transition-all"
                                >
                                    <PaperPlaneTilt className="w-3 h-3" weight="bold" /> 转发给他
                                </button>
                                <button
                                    onClick={() => remove(e.id, e.word)}
                                    className="inline-flex items-center gap-1 text-[11px] text-[#8c8070] hover:text-[#fca5a5] transition-all"
                                >
                                    <Trash className="w-3.5 h-3.5" />
                                </button>
                            </div>
                        </div>
                    ))
                )}
            </div>

            {/* 收录弹窗 */}
            {showAdd && (
                <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-5 z-[100]">
                    <div className="bg-[#201c18] border border-[#d2aa6e]/35 rounded-[20px] w-full max-w-[360px] p-5">
                        <h3 className="text-[16px] text-[#f7eedf] mb-3 flex items-center gap-1.5">
                            <BookmarkSimple className="w-4 h-4 text-[#e5c07b]" weight="fill" /> 收录专属暗号词条
                        </h3>
                        <div className="space-y-2.5">
                            <div>
                                <label className="block text-[11px] text-[#a89b88] mb-0.5">词头（如：马上就睡）</label>
                                <input value={form.word} onChange={e => setForm(f => ({ ...f, word: e.target.value }))} placeholder="输入词条名" className="w-full bg-[#13110e] border border-white/10 text-[#fff] rounded-lg px-2.5 py-1.5 text-[12px] outline-none focus:border-[#d2aa6e]/50" />
                            </div>
                            <div>
                                <label className="block text-[11px] text-[#a89b88] mb-0.5">音标 + 词性（可选）</label>
                                <input value={form.phonetic} onChange={e => setForm(f => ({ ...f, phonetic: e.target.value }))} placeholder="[pīn yīn] · 词性" className="w-full bg-[#13110e] border border-white/10 text-[#fff] rounded-lg px-2.5 py-1.5 text-[12px] outline-none focus:border-[#d2aa6e]/50" />
                            </div>
                            <div>
                                <label className="block text-[11px] text-[#a89b88] mb-0.5">分类</label>
                                <select value={form.cat} onChange={e => setForm(f => ({ ...f, cat: e.target.value as SlangEntry['cat'] }))} className="w-full bg-[#13110e] border border-white/10 text-[#fff] rounded-lg px-2.5 py-1.5 text-[12px] outline-none">
                                    <option value="lies">🚨 谎言抓包</option>
                                    <option value="codes">✨ 专属暗号</option>
                                    <option value="mistakes">💣 口误黑历史</option>
                                    <option value="daily">🤝 日常默契</option>
                                </select>
                            </div>
                            <div>
                                <label className="block text-[11px] text-[#a89b88] mb-0.5">真实释义</label>
                                <textarea value={form.definition} onChange={e => setForm(f => ({ ...f, definition: e.target.value }))} rows={2} placeholder="在你们关系里的真实潜台词" className="w-full bg-[#13110e] border border-white/10 text-[#fff] rounded-lg px-2.5 py-1.5 text-[12px] outline-none resize-none focus:border-[#d2aa6e]/50" />
                            </div>
                            <div>
                                <label className="block text-[11px] text-[#a89b88] mb-0.5">名场面例句（可选）</label>
                                <input value={form.example} onChange={e => setForm(f => ({ ...f, example: e.target.value }))} placeholder="当时某人说这句话的名场面" className="w-full bg-[#13110e] border border-white/10 text-[#fff] rounded-lg px-2.5 py-1.5 text-[12px] outline-none focus:border-[#d2aa6e]/50" />
                            </div>
                            <div>
                                <label className="block text-[11px] text-[#a89b88] mb-0.5">给 TA 的便签（可选）</label>
                                <input value={form.charNote} onChange={e => setForm(f => ({ ...f, charNote: e.target.value }))} placeholder="想对他说的批注，可选填" className="w-full bg-[#13110e] border border-white/10 text-[#fff] rounded-lg px-2.5 py-1.5 text-[12px] outline-none focus:border-[#d2aa6e]/50" />
                            </div>
                        </div>
                        <div className="flex justify-end gap-2 mt-3.5">
                            <button onClick={() => setShowAdd(false)} className="border border-white/15 text-[#aaa] px-3.5 py-1.5 rounded-lg text-[12px]">取消</button>
                            <button onClick={submit} className="bg-[#d4a359] text-[#1a140d] font-semibold px-4 py-1.5 rounded-lg text-[12px] hover:bg-[#dab05f] transition-all">入册封印</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default SlangDictApp;
