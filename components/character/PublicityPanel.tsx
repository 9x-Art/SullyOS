/**
 * 对外关系状态（publicity）编辑面板 —— 借鉴 LiToT，自用。
 * 展示角色自己记录的「你们在外面是什么样」：谁知道多少、在谁眼里是什么样。
 * 数据与聊天里的 <publicity> 标签共用同一份 CharacterProfile.publicity。
 */
import React, { useState } from 'react';
import type { CharacterProfile } from '../../types';

interface PublicityPanelProps {
    char: CharacterProfile;
    onSave: (publicity: NonNullable<CharacterProfile['publicity']>) => void;
}

const PublicityPanel: React.FC<PublicityPanelProps> = ({ char, onSave }) => {
    const p = char.publicity;
    const [who, setWho] = useState('');
    const [text, setText] = useState('');
    const [note, setNote] = useState(p?.note || '');

    const lines = p?.lines || [];

    const commit = (nextLines: typeof lines, nextNote: string) => {
        onSave({
            lines: nextLines,
            ...(nextNote.trim() ? { note: nextNote.trim() } : {}),
            at: Date.now(),
            by: 'user',
            history: [
                ...(p?.history || []),
                { lines: nextLines.map(l => ({ who: l.who, text: l.text })), ...(nextNote.trim() ? { note: nextNote.trim() } : {}), at: Date.now(), by: 'user' },
            ].slice(-12),
        });
    };

    const addLine = () => {
        if (!who.trim()) return;
        const next = [...lines.filter(l => l.who !== who.trim()), { who: who.trim().slice(0, 20), text: text.trim().slice(0, 80), at: Date.now() }];
        commit(next.slice(-20), note);
        setWho(''); setText('');
    };

    return (
        <div className="bg-white rounded-3xl p-4 shadow-sm border border-slate-100 space-y-3">
            <div>
                <label className="text-[10px] font-bold text-rose-500 uppercase tracking-widest block">对外关系状态</label>
                <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">谁在外面知道多少、在别人眼里你们是什么样——和私下的关系阶段分开。聊天里 ta 也会自己记（只有真的变了才记）。</p>
            </div>

            {lines.length > 0 ? (
                <div className="space-y-1.5 border-t border-slate-100 pt-3">
                    {lines.map((l, i) => (
                        <div key={`${l.who}-${i}`} className="flex items-start gap-2 text-[11px] py-1.5" style={{ borderBottom: '1px dashed #eee' }}>
                            <span className="font-bold text-slate-600 shrink-0 max-w-[90px] truncate">{l.who}</span>
                            <span className="flex-1 text-slate-500 leading-relaxed">{l.text}</span>
                            <button onClick={() => commit(lines.filter((_, j) => j !== i), note)} className="text-slate-300 hover:text-rose-400 shrink-0">✕</button>
                        </div>
                    ))}
                </div>
            ) : (
                <p className="text-[11px] text-slate-300 border-t border-slate-100 pt-3">还没有记录。可以手动加一条，或让 ta 在聊天里自己记。</p>
            )}

            <div className="flex gap-2 border-t border-slate-100 pt-3">
                <input value={who} onChange={e => setWho(e.target.value)} placeholder="谁 / 哪里（如：她妈妈）" className="w-28 min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] outline-none" />
                <input value={text} onChange={e => setText(e.target.value)} placeholder="现在外面是什么情况" className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] outline-none" />
                <button onClick={addLine} className="shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-primary text-white">加</button>
            </div>

            <div className="border-t border-slate-100 pt-3">
                <p className="text-[10px] text-slate-400 mb-1">你们就「对外怎么处理」说定的（可选）</p>
                <div className="flex gap-2">
                    <input value={note} onChange={e => setNote(e.target.value)} placeholder="如：暂时不公开" className="flex-1 min-w-0 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 text-[11px] outline-none" />
                    <button onClick={() => commit(lines, note)} className="shrink-0 px-3 py-1.5 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-500">存</button>
                </div>
            </div>

            {p?.at && <p className="text-[9px] text-slate-300">最近更新：{new Date(p.at).toLocaleString('zh-CN')} · 来自{p.by === 'user' ? '你手记' : '聊天里 ta 记的'}</p>}
        </div>
    );
};

export default PublicityPanel;
