/**
 * 表达偏好设置面板（档案 App 内，2026-11-08 P1）。
 *
 * 管理 UserProfile.stylePreferences 全局清单（≤10 条，所有角色共享 = 天然同步）
 * 与反预设开关（noPersonaAssumption）。注入侧见 utils/promptAssembler.ts buildUserGlobalInjection。
 * 条目句式定稿：比起「xxx」，我会更喜欢yyy这样的做法/表达（防句式，不防单句）。
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
    StylePreference,
} from '../../types';
import {
    STYLE_PREF_MAX_ENABLED,
    addStylePref,
    deleteStylePref,
    loadNoPersonaAssumption,
    loadStylePrefs,
    saveNoPersonaAssumption,
    updateStylePref,
} from '../../utils/stylePrefs';

/** 单条偏好的展示/编辑行 */
const PrefRow: React.FC<{
    pref: StylePreference;
    onSaved: () => void;
}> = ({ pref, onSaved }) => {
    const [editing, setEditing] = useState(false);
    const [avoid, setAvoid] = useState(pref.avoid);
    const [prefer, setPrefer] = useState(pref.prefer);
    const [busy, setBusy] = useState(false);

    const startEdit = () => {
        setAvoid(pref.avoid);
        setPrefer(pref.prefer);
        setEditing(true);
    };

    const saveEdit = async () => {
        if (!avoid.trim() || !prefer.trim() || busy) return;
        setBusy(true);
        try {
            await updateStylePref(pref.id, { avoid, prefer });
            setEditing(false);
            onSaved();
        } finally {
            setBusy(false);
        }
    };

    const toggle = async () => {
        if (busy) return;
        setBusy(true);
        try {
            await updateStylePref(pref.id, { enabled: !pref.enabled });
            onSaved();
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        if (busy) return;
        setBusy(true);
        try {
            await deleteStylePref(pref.id);
            onSaved();
        } finally {
            setBusy(false);
        }
    };

    if (editing) {
        return (
            <div className="rounded-2xl border border-primary/30 bg-primary/5 p-3 space-y-2">
                <input
                    value={avoid}
                    onChange={(e) => setAvoid(e.target.value)}
                    placeholder='比起……（句式，如：别告诉我……）'
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-700 outline-none focus:border-primary/50"
                />
                <input
                    value={prefer}
                    onChange={(e) => setPrefer(e.target.value)}
                    placeholder='我会更喜欢……（如：直接温和的询问）'
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm text-slate-700 outline-none focus:border-primary/50"
                />
                <div className="flex justify-end gap-2">
                    <button onClick={() => setEditing(false)} className="px-3 py-1.5 rounded-full text-xs text-slate-400 bg-slate-100">取消</button>
                    <button
                        onClick={saveEdit}
                        disabled={!avoid.trim() || !prefer.trim() || busy}
                        className="px-3 py-1.5 rounded-full text-xs font-bold bg-primary text-white disabled:opacity-40"
                    >保存</button>
                </div>
            </div>
        );
    }

    return (
        <div className={`rounded-2xl border p-3 ${pref.enabled ? 'border-slate-100 bg-slate-50/60' : 'border-slate-100 bg-slate-50/30 opacity-55'}`}>
            <p className="text-[13px] leading-relaxed text-slate-600">
                比起「<span className="text-rose-400 font-medium">{pref.avoid}</span>」，
                我会更喜欢<span className="text-primary font-medium">{pref.prefer}</span>这样的做法/表达
            </p>
            <div className="flex items-center justify-end gap-1.5 mt-2">
                {!pref.enabled && <span className="text-[10px] text-slate-400 mr-auto">已停用</span>}
                <button onClick={toggle} className="px-2.5 py-1 rounded-full text-[11px] bg-slate-100 text-slate-500">
                    {pref.enabled ? '停用' : '启用'}
                </button>
                <button onClick={startEdit} className="px-2.5 py-1 rounded-full text-[11px] bg-slate-100 text-slate-500">编辑</button>
                <button onClick={remove} className="px-2.5 py-1 rounded-full text-[11px] bg-rose-50 text-rose-400">删除</button>
            </div>
        </div>
    );
};

const StylePrefsPanel: React.FC = () => {
    const [prefs, setPrefs] = useState<StylePreference[]>([]);
    const [noAssumption, setNoAssumption] = useState(true);
    const [avoid, setAvoid] = useState('');
    const [prefer, setPrefer] = useState('');
    const [hint, setHint] = useState('');
    const [busy, setBusy] = useState(false);

    const reload = useCallback(() => {
        loadStylePrefs().then(setPrefs);
        loadNoPersonaAssumption().then(setNoAssumption);
    }, []);

    useEffect(() => { reload(); }, [reload]);

    const enabledCount = prefs.filter((p) => p.enabled).length;

    const flash = (msg: string) => {
        setHint(msg);
        window.setTimeout(() => setHint(''), 2500);
    };

    const handleAdd = async () => {
        if (!avoid.trim() || !prefer.trim() || busy) return;
        setBusy(true);
        try {
            const item = await addStylePref(avoid, prefer, 'user');
            if (!item) {
                flash(`启用中的偏好已满 ${STYLE_PREF_MAX_ENABLED} 条，先停用或删除一条再添加~`);
            } else {
                setAvoid('');
                setPrefer('');
            }
        } finally {
            setBusy(false);
        }
    };

    const handleToggleAssumption = async () => {
        const next = !noAssumption;
        setNoAssumption(next);
        await saveNoPersonaAssumption(next);
    };

    return (
        <div className="bg-white rounded-[1.75rem] shadow-[0_10px_30px_-12px_rgba(80,70,120,0.18)] border border-slate-100 p-5">
            <div className="flex items-center gap-2 mb-1">
                <span className="w-7 h-7 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                    <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-4 h-4">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.76c0 1.6 1.123 2.994 2.707 3.227 1.087.16 2.185.283 3.293.369V21l4.076-4.076a1.526 1.526 0 0 1 1.037-.443 48.282 48.282 0 0 0 5.68-.494c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0 0 12 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018Z" />
                    </svg>
                </span>
                <h2 className="text-sm font-bold text-slate-700">表达偏好</h2>
                <span className="ml-auto text-[10px] text-slate-300">{enabledCount}/{STYLE_PREF_MAX_ENABLED} 生效中</span>
            </div>
            <p className="text-[11px] text-slate-400 mb-3 leading-relaxed">
                告诉所有角色怎么跟你说话：比起某种说法，你更喜欢什么方式。填<strong className="text-slate-500">句式</strong>（如「别告诉我……」）比填某句原话更能防住同类话；对 TA 们全部生效。
            </p>

            {/* 添加表单 */}
            <div className="rounded-2xl border border-dashed border-slate-200 p-3 space-y-2 mb-3">
                <input
                    value={avoid}
                    onChange={(e) => setAvoid(e.target.value)}
                    placeholder='比起……（句式，如：别告诉我……）'
                    className="w-full bg-slate-50 border border-transparent focus:border-primary/30 rounded-xl px-3 py-2 text-sm text-slate-700 outline-none transition-all"
                />
                <input
                    value={prefer}
                    onChange={(e) => setPrefer(e.target.value)}
                    placeholder='我会更喜欢……（如：直接温和的询问）'
                    className="w-full bg-slate-50 border border-transparent focus:border-primary/30 rounded-xl px-3 py-2 text-sm text-slate-700 outline-none transition-all"
                />
                <div className="flex items-center justify-between">
                    <span className={`text-[11px] ${hint ? 'text-rose-400' : 'text-transparent'}`}>{hint || '·'}</span>
                    <button
                        onClick={handleAdd}
                        disabled={!avoid.trim() || !prefer.trim() || busy || enabledCount >= STYLE_PREF_MAX_ENABLED}
                        className="px-4 py-1.5 rounded-full text-xs font-bold bg-primary text-white shadow-sm disabled:opacity-40 disabled:shadow-none"
                    >添加</button>
                </div>
            </div>

            {/* 清单 */}
            <div className="space-y-2">
                {prefs.length === 0 && (
                    <p className="text-center text-xs text-slate-300 py-3">还没有偏好，添加第一条吧~</p>
                )}
                {prefs.map((p) => <PrefRow key={p.id} pref={p} onSaved={reload} />)}
            </div>

            {/* 反预设开关 */}
            <button
                onClick={handleToggleAssumption}
                className="w-full mt-4 flex items-center gap-3 rounded-2xl border border-slate-100 bg-slate-50/60 p-3.5 text-left"
            >
                <div className="flex-1">
                    <p className="text-[13px] font-bold text-slate-600">禁止角色预设我</p>
                    <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">不许替我说话行动、不许凭空猜我是什么样的人；基于真实聊天的回忆不受影响。</p>
                </div>
                <span className={`w-11 h-6 rounded-full p-0.5 shrink-0 transition-colors ${noAssumption ? 'bg-primary' : 'bg-slate-200'}`}>
                    <span className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${noAssumption ? 'translate-x-5' : ''}`} />
                </span>
            </button>
        </div>
    );
};

export default StylePrefsPanel;
