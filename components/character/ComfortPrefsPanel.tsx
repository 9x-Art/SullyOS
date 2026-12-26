import React, { useState } from 'react';
import type { CharacterProfile, ComfortStyle, Temperament, SootheAction } from '../../types';
import { resolveComfort, SOOTHE_ACTION_OPTIONS, ACTION_LABEL } from '../../utils/comfortStyle';

interface ComfortPrefsPanelProps {
    /** 当前角色（= 角色详情页 formData），用于初始化与「是否手动覆盖」判断 */
    char: CharacterProfile;
    /** 写回字段：复用角色页 handleChange，编辑即自动落库 */
    onChange: (field: 'comfortStyle' | 'temperament' | 'userSoftBoundaries', value: any) => void;
    /** 顶部 toast 钩子（可选） */
    addToast?: (msg: string, type?: 'success' | 'info' | 'error') => void;
}

/** 开关小控件 */
const Toggle: React.FC<{ label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }> = ({
    label,
    hint,
    checked,
    onChange,
}) => (
    <button
        type="button"
        onClick={() => onChange(!checked)}
        className="flex items-center justify-between w-full px-4 py-3 rounded-2xl bg-white border border-slate-100 shadow-sm active:scale-[0.99] transition-transform text-left"
    >
        <span>
            <span className="text-sm font-medium text-slate-700">{label}</span>
            {hint && <span className="block text-[11px] text-slate-400 mt-0.5">{hint}</span>}
        </span>
        <span
            className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${checked ? 'bg-primary' : 'bg-slate-200'}`}
        >
            <span
                className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`}
            />
        </span>
    </button>
);

/** 多行文本列表（每条一行，可增删） */
const LinesEditor: React.FC<{
    values: string[];
    placeholder: string;
    onChange: (next: string[]) => void;
}> = ({ values, placeholder, onChange }) => {
    const updateAt = (i: number, v: string) => {
        const next = values.slice();
        next[i] = v;
        onChange(next);
    };
    const removeAt = (i: number) => onChange(values.filter((_, idx) => idx !== i));
    const addOne = () => onChange([...values, '']);
    return (
        <div className="space-y-2">
            {values.map((v, i) => (
                <div key={i} className="flex items-center gap-2">
                    <input
                        value={v}
                        onChange={(e) => updateAt(i, e.target.value)}
                        placeholder={placeholder}
                        className="flex-1 bg-white rounded-2xl px-4 py-2.5 text-sm text-slate-700 shadow-sm border border-slate-100 outline-none focus:ring-1 focus:ring-primary/20"
                    />
                    <button
                        type="button"
                        onClick={() => removeAt(i)}
                        className="w-8 h-8 shrink-0 rounded-full bg-slate-100 text-slate-400 text-sm active:scale-90 transition-transform"
                        title="删除这条"
                    >
                        ×
                    </button>
                </div>
            ))}
            <button
                type="button"
                onClick={addOne}
                className="px-3 py-2 rounded-2xl bg-white text-xs text-slate-500 border border-dashed border-slate-200 shadow-sm active:scale-95 transition-transform"
            >
                ＋ 添加一条
            </button>
        </div>
    );
};

const ComfortPrefsPanel: React.FC<ComfortPrefsPanelProps> = ({ char, onChange, addToast }) => {
    // 初始值取「实际生效画像」（含基线补齐），用户从真实生效值开始改
    const initial = resolveComfort(char);
    const [comfort, setComfort] = useState<ComfortStyle>(initial.comfortStyle);
    const [temper, setTemper] = useState<Temperament>(initial.temperament);
    const [boundaries, setBoundaries] = useState<string[]>(char.userSoftBoundaries || []);

    // 编辑时三项整组写回，保证 Tier0 完整覆盖、不丢推算值
    const commit = (c: ComfortStyle, t: Temperament, b: string[]) => {
        onChange('comfortStyle', c);
        onChange('temperament', t);
        onChange('userSoftBoundaries', b.length ? b : undefined);
    };

    // 是否已是手动覆盖（作者写 / 之前手动编辑过）
    const isOverridden = !!(char.comfortStyle || char.temperament || char.userSoftBoundaries?.length);

    // ── preferred 排序 / 增删 ──
    const togglePreferred = (a: SootheAction) => {
        const has = comfort.preferred.includes(a);
        const nextPreferred = has
            ? comfort.preferred.filter((x) => x !== a)
            : [...comfort.preferred, a];
        const next: ComfortStyle = { ...comfort, preferred: nextPreferred };
        setComfort(next);
        commit(next, temper, boundaries);
    };
    const movePreferred = (idx: number, dir: -1 | 1) => {
        const next = comfort.preferred.slice();
        const j = idx + dir;
        if (j < 0 || j >= next.length) return;
        [next[idx], next[j]] = [next[j], next[idx]];
        const ns: ComfortStyle = { ...comfort, preferred: next };
        setComfort(ns);
        commit(ns, temper, boundaries);
    };
    // ── avoided 多选 ──
    const toggleAvoided = (a: SootheAction) => {
        const has = comfort.avoided.includes(a);
        const nextAvoided = has ? comfort.avoided.filter((x) => x !== a) : [...comfort.avoided, a];
        const next: ComfortStyle = { ...comfort, avoided: nextAvoided };
        setComfort(next);
        commit(next, temper, boundaries);
    };
    // ── fallback 单选 ──
    const setFallback = (a: SootheAction) => {
        const next: ComfortStyle = { ...comfort, fallback: a };
        setComfort(next);
        commit(next, temper, boundaries);
    };
    // ── autonomyBias 文本 ──
    const setAutonomyBias = (v: string) => {
        const next: ComfortStyle = { ...comfort, autonomyBias: v || undefined };
        setComfort(next);
        commit(next, temper, boundaries);
    };

    // ── temperament ──
    const setTemperBit = (key: keyof Temperament, v: boolean | string[]) => {
        const next = { ...temper, [key]: v } as Temperament;
        setTemper(next);
        commit(comfort, next, boundaries);
    };

    // ── boundaries ──
    const setBoundariesNext = (next: string[]) => {
        setBoundaries(next);
        commit(comfort, temper, next);
    };

    // ── 重置：三项清空，退回系统自动推算 ──
    const handleReset = () => {
        const fresh = resolveComfort(char);
        setComfort(fresh.comfortStyle);
        setTemper(fresh.temperament);
        setBoundaries([]);
        onChange('comfortStyle', undefined);
        onChange('temperament', undefined);
        onChange('userSoftBoundaries', undefined);
        addToast?.('已恢复系统自动推算', 'info');
    };

    const available = SOOTHE_ACTION_OPTIONS.filter((o) => !comfort.preferred.includes(o.value));

    return (
        <div className="space-y-6 animate-fade-in">
            {/* 说明 + 状态 */}
            <div className="rounded-2xl bg-violet-50/70 border border-violet-100 p-4">
                <div className="flex items-center gap-2 mb-1.5">
                    <span className="text-sm font-semibold text-violet-700">相处偏好</span>
                    <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                            isOverridden ? 'bg-violet-200 text-violet-700' : 'bg-slate-200 text-slate-500'
                        }`}
                    >
                        {isOverridden ? '手动设定' : '系统自动推算'}
                    </span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-500">
                    这里可以手动定「ta 怎么哄你、什么脾气、你明确不喜欢什么」。一旦调整，ta 会优先按你的设定来（覆盖系统自动推算）。
                    不填则系统按角色人设自动推断。改动即时保存。
                </p>
            </div>

            {/* 1. 安抚偏好（顺序=优先级） */}
            <section>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">
                    偏好安抚方式（排序即优先级，↑↓ 调整）
                </label>
                <div className="space-y-1.5">
                    {comfort.preferred.length === 0 && (
                        <p className="text-xs text-slate-400 px-1">还没选，下面挑几个 ↓</p>
                    )}
                    {comfort.preferred.map((a, i) => (
                        <div
                            key={a}
                            className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-white border border-violet-100 shadow-sm"
                        >
                            <span className="w-5 text-center text-xs text-slate-400">{i + 1}</span>
                            <span className="flex-1 text-sm text-slate-700">{ACTION_LABEL[a]}</span>
                            <button
                                type="button"
                                onClick={() => movePreferred(i, -1)}
                                disabled={i === 0}
                                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 text-xs disabled:opacity-30 active:scale-90 transition-transform"
                                title="上移"
                            >
                                ↑
                            </button>
                            <button
                                type="button"
                                onClick={() => movePreferred(i, 1)}
                                disabled={i === comfort.preferred.length - 1}
                                className="w-7 h-7 rounded-full bg-slate-100 text-slate-500 text-xs disabled:opacity-30 active:scale-90 transition-transform"
                                title="下移"
                            >
                                ↓
                            </button>
                            <button
                                type="button"
                                onClick={() => togglePreferred(a)}
                                className="w-7 h-7 rounded-full bg-rose-50 text-rose-400 text-sm active:scale-90 transition-transform"
                                title="移除"
                            >
                                ×
                            </button>
                        </div>
                    ))}
                </div>
                {available.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2">
                        {available.map((o) => (
                            <button
                                key={o.value}
                                type="button"
                                onClick={() => togglePreferred(o.value)}
                                className="px-3 py-1.5 rounded-full bg-white border border-slate-200 text-xs text-slate-500 active:scale-95 transition-transform"
                            >
                                ＋ {o.label}
                            </button>
                        ))}
                    </div>
                )}
            </section>

            {/* 2. 不擅长 / 回避 */}
            <section>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">
                    不擅长 / 不会主动用（回避）
                </label>
                <div className="flex flex-wrap gap-2">
                    {SOOTHE_ACTION_OPTIONS.map((o) => {
                        const on = comfort.avoided.includes(o.value);
                        return (
                            <button
                                key={o.value}
                                type="button"
                                onClick={() => toggleAvoided(o.value)}
                                className={`px-3 py-1.5 rounded-full text-xs border transition-colors active:scale-95 ${
                                    on
                                        ? 'bg-slate-700 text-white border-slate-700'
                                        : 'bg-white border-slate-200 text-slate-500'
                                }`}
                            >
                                {on ? '✓ ' : ''}
                                {o.label}
                            </button>
                        );
                    })}
                </div>
            </section>

            {/* 3. 兜底 + 自主发挥 */}
            <section className="space-y-3">
                <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">
                        没招时的兜底动作
                    </label>
                    <select
                        value={comfort.fallback}
                        onChange={(e) => setFallback(e.target.value as SootheAction)}
                        className="w-full bg-white rounded-2xl px-4 py-2.5 text-sm text-slate-700 shadow-sm border border-slate-100 outline-none focus:ring-1 focus:ring-primary/20"
                    >
                        {SOOTHE_ACTION_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                                {o.label}
                            </option>
                        ))}
                    </select>
                </div>
                <div>
                    <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">
                        自主发挥风格（可选）
                    </label>
                    <input
                        value={comfort.autonomyBias || ''}
                        onChange={(e) => setAutonomyBias(e.target.value)}
                        placeholder="例如：别扭地「顺手」做了才承认关心"
                        className="w-full bg-white rounded-2xl px-4 py-2.5 text-sm text-slate-700 shadow-sm border border-slate-100 outline-none focus:ring-1 focus:ring-primary/20"
                    />
                </div>
            </section>

            {/* 4. 脾气 / 主体性 */}
            <section className="space-y-3">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1 block">
                    这个角色的脾气
                </label>
                <div>
                    <span className="text-xs text-slate-500">触到这些会真的有脾气 / 杠 / 冷脸</span>
                    <div className="mt-2">
                        <LinesEditor
                            values={temper.bottomLines}
                            placeholder="例如：被当众戳穿"
                            onChange={(next) => setTemperBit('bottomLines', next)}
                        />
                    </div>
                </div>
                <Toggle
                    label="平时易炸毛"
                    hint="小事也容易起情绪"
                    checked={temper.quickToAnger}
                    onChange={(v) => setTemperBit('quickToAnger', v)}
                />
                <Toggle
                    label="吵完通常会先服软"
                    hint="再怎么杠，最后还是 ta 低头"
                    checked={temper.reconcilesFirst}
                    onChange={(v) => setTemperBit('reconcilesFirst', v)}
                />
                <Toggle
                    label="敢当面反对你"
                    hint="不盲目顺着你，有自己的态度"
                    checked={temper.disagreesOpenly}
                    onChange={(v) => setTemperBit('disagreesOpenly', v)}
                />
            </section>

            {/* 5. 你的明确不喜欢（硬边界） */}
            <section>
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2 block">
                    你的明确不喜欢（硬边界，优先于一切）
                </label>
                <p className="text-[11px] text-slate-400 mb-2">
                    你明确说过讨厌的对待方式 / 话题。无论什么情境，ta 都绝不碰。
                </p>
                <LinesEditor
                    values={boundaries}
                    placeholder="例如：别用冷暴力"
                    onChange={setBoundariesNext}
                />
            </section>

            {/* 重置 */}
            {isOverridden && (
                <button
                    type="button"
                    onClick={handleReset}
                    className="w-full px-4 py-3 rounded-2xl bg-white border border-slate-200 text-sm text-slate-500 active:scale-[0.99] transition-transform"
                >
                    恢复系统自动推算（清除手动设定）
                </button>
            )}
        </div>
    );
};

export default ComfortPrefsPanel;
