import React from 'react';
import type { TavernCardData } from '../../utils/tavernRules';

/** 解析「当前/上限」；解析不了返回 null（按文本渲染）。 */
const parseBar = (value: string): { current: number; max: number; ratio: number } | null => {
    const m = value.trim().match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/);
    if (!m) return null;
    const current = Number(m[1]);
    const max = Number(m[2]);
    if (!Number.isFinite(current) || !Number.isFinite(max) || max <= 0) return null;
    return { current, max, ratio: Math.max(0, Math.min(1, current / max)) };
};

/** 酒馆卡片渲染：全部走 React 文本节点，绝不 dangerouslySetInnerHTML。 */
const TavernCard: React.FC<{ card: TavernCardData }> = ({ card }) => {
    const fields = card.fields.filter(f => card.values[f.key] !== undefined);
    if (fields.length === 0) return null;
    return (
        <div className="my-3 rounded-xl border border-amber-400/20 bg-amber-500/[0.06] px-3 py-3">
            <div className="mb-2 flex items-center gap-2">
                <span className="text-[10px] tracking-[0.2em] text-amber-400/70">TAVERN</span>
                <span className="text-[11px] text-amber-200/80">{card.label}</span>
            </div>
            <div className="space-y-2">
                {fields.map(f => {
                    const value = card.values[f.key];
                    const bar = f.format === 'bar' ? parseBar(value) : null;
                    if (bar) {
                        return (
                            <div key={f.key} className="flex items-center gap-2">
                                <span className="w-14 shrink-0 text-[11px] text-slate-400">{f.label}</span>
                                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                                    <div className="h-full rounded-full bg-amber-400/70" style={{ width: `${bar.ratio * 100}%` }} />
                                </div>
                                <span className="w-16 text-right text-[11px] text-amber-100/80 tabular-nums">{value}</span>
                            </div>
                        );
                    }
                    return (
                        <div key={f.key} className="flex items-start gap-2 text-[12px] leading-6">
                            <span className="w-14 shrink-0 text-slate-400">{f.label}</span>
                            <span className="flex-1 text-slate-200 break-words">{value}</span>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default TavernCard;
