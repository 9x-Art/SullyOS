import React, { useMemo, useState } from 'react';
import { X, Plus, Trash, Check } from '@phosphor-icons/react';
import { getBuiltinPreset } from '../../utils/builtinPreset';
import { saveUserPreset, loadUserPreset } from '../../utils/presetStorage';
import type { PresetConfig, PresetPromptEntry, PromptSection, PromptInjectionMode } from '../../utils/presetTypes';

const SECTION_LABEL: Record<PromptSection, string> = {
    stable: '稳定段（人设/规则，吃缓存）',
    volatile: '实时段（时间/情绪，每轮变）',
    recency: '钢印段（模型开口前最后读到）',
};

const SECTION_COLOR: Record<PromptSection, string> = {
    stable: 'bg-cyan-50 text-cyan-700 border-cyan-200',
    volatile: 'bg-amber-50 text-amber-700 border-amber-200',
    recency: 'bg-pink-50 text-pink-700 border-pink-200',
};

const emptyEntry = (section: PromptSection, order: number): PresetPromptEntry => ({
    identifier: `custom_${Date.now().toString(36)}`,
    name: '新条目',
    role: 'system',
    content: '',
    tags: [],
    enabled: true,
    section,
    order,
    injectionPosition: 0,
    injectionMode: 'always',
});

/**
 * 预设编辑弹窗（可视化配置）：
 * 编辑当前生效预设的条目（开关 / 内容 / 场景标签 / 常驻或关键词触发）。
 * 编辑内置预设时会先复制为「用户预设」再保存（内置不动）。
 */
const PresetEditorModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const [preset, setPreset] = useState<PresetConfig>(() => {
        const current = loadEditablePreset();
        return current;
    });
    // 当前编辑的是「用户自定义预设」还是「内置预设副本」（保存后才成为你的预设）
    const [wasUserPreset] = useState(() => loadUserPreset() !== null);
    const [expanded, setExpanded] = useState<string | null>(null);
    const [saved, setSaved] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const sections = useMemo<PromptSection[]>(() => ['stable', 'volatile', 'recency'], []);

    const updateEntry = (identifier: string, patch: Partial<PresetPromptEntry>) => {
        setPreset(prev => ({
            ...prev,
            prompts: prev.prompts.map(e => (e.identifier === identifier ? { ...e, ...patch } : e)),
        }));
        setSaved(false);
    };

    const addEntry = (section: PromptSection) => {
        const maxOrder = Math.max(0, ...preset.prompts.filter(p => p.section === section).map(p => p.order)) + 100;
        const newEntry = emptyEntry(section, maxOrder);
        setPreset(prev => ({
            ...prev,
            prompts: [...prev.prompts, newEntry],
        }));
        setExpanded(newEntry.identifier);
        setSaved(false);
    };

    const removeEntry = (identifier: string) => {
        setPreset(prev => ({
            ...prev,
            prompts: prev.prompts.filter(e => e.identifier !== identifier),
        }));
        setSaved(false);
    };

    const handleSave = () => {
        // 校验：identifier 唯一且非空
        const seen = new Set<string>();
        for (const e of preset.prompts) {
            const id = e.identifier.trim();
            if (!id) { setError('存在空的条目标识（identifier）'); return; }
            if (seen.has(id)) { setError(`条目标识重复：${id}`); return; }
            seen.add(id);
        }
        const normalized: PresetConfig = {
            ...preset,
            name: preset.name,
            prompts: preset.prompts.map(e => ({ ...e, identifier: e.identifier.trim() })),
            promptOrder: preset.prompts.map(e => ({ identifier: e.identifier, enabled: e.enabled })),
        };
        saveUserPreset(normalized);
        setSaved(true);
        setError(null);
        setTimeout(() => onClose(), 600);
    };

    const entriesOf = (section: PromptSection) =>
        preset.prompts.filter(e => e.section === section).sort((a, b) => a.order - b.order);

    const tagInput = (entry: PresetPromptEntry) => (
        <input
            value={entry.tags.join(',')}
            onChange={e => updateEntry(entry.identifier, { tags: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })}
            placeholder="空 = 全场景；填 date 只对见面生效，chat 只对聊天生效"
            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-600 placeholder:text-slate-300 focus:outline-none focus:border-violet-300"
        />
    );

    return (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/40 p-3" onClick={onClose}>
            <div className="flex max-h-[88vh] w-full max-w-lg flex-col rounded-3xl bg-white shadow-xl" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
                    <div>
                        <div className="text-sm font-bold text-slate-700">预设编辑</div>
                        <div className="text-[10px] text-slate-400">
                            {preset.name} · {preset.prompts.length} 条
                            {wasUserPreset
                                ? ' · 当前是你的自定义预设（直接改）'
                                : ' · 当前是内置预设副本（点保存后成为你的预设，内置不动）'}
                        </div>
                    </div>
                    <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100">
                        <X size={16} weight="bold" />
                    </button>
                </div>

                <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
                    {sections.map(section => {
                        const entries = entriesOf(section);
                        if (entries.length === 0) return null;
                        return (
                            <div key={section}>
                                <div className="mb-1.5 flex items-center justify-between">
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${SECTION_COLOR[section]}`}>
                                        {SECTION_LABEL[section]}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => addEntry(section)}
                                        className="flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[10px] font-bold text-violet-600 active:scale-95"
                                    >
                                        <Plus size={11} weight="bold" /> 新增
                                    </button>
                                </div>
                                <div className="space-y-1.5">
                                    {entries.map(entry => {
                                        const isOpen = expanded === entry.identifier;
                                        const isMarker = !!entry.marker;
                                        return (
                                            <div key={entry.identifier} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                                                <div className="flex items-center gap-2 px-3 py-2">
                                                    <button
                                                        type="button"
                                                        role="switch"
                                                        aria-checked={entry.enabled}
                                                        onClick={() => updateEntry(entry.identifier, { enabled: !entry.enabled })}
                                                        className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${entry.enabled ? 'border-emerald-300 bg-emerald-400' : 'border-slate-200 bg-slate-100'}`}
                                                    >
                                                        <span className={`absolute left-0.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-white shadow-sm transition-transform ${entry.enabled ? 'translate-x-4' : 'translate-x-0'}`} />
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setExpanded(isOpen ? null : entry.identifier)}
                                                        className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                                                    >
                                                        <span className="truncate text-xs font-bold text-slate-700">{entry.name}</span>
                                                        {isMarker && <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[9px] font-bold text-slate-400">动态</span>}
                                                        {entry.injectionMode === 'keyword' && (
                                                            <span className="shrink-0 rounded bg-amber-50 px-1 py-0.5 text-[9px] font-bold text-amber-600">关键词触发</span>
                                                        )}
                                                        {entry.tags.length > 0 && (
                                                            <span className="shrink-0 rounded bg-violet-50 px-1 py-0.5 text-[9px] font-bold text-violet-500">{entry.tags.join('/')}</span>
                                                        )}
                                                    </button>
                                                    <span className="shrink-0 text-[10px] text-slate-300">{entry.content.length}ch</span>
                                                    <button
                                                        type="button"
                                                        onClick={() => removeEntry(entry.identifier)}
                                                        className="shrink-0 rounded-full p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-400"
                                                    >
                                                        <Trash size={13} weight="bold" />
                                                    </button>
                                                </div>
                                                {isOpen && (
                                                    <div className="space-y-2 border-t border-slate-100 px-3 py-2.5">
                                                        {/* 内容 */}
                                                        {isMarker ? (
                                                            <div className="rounded-lg bg-slate-50 px-2.5 py-2 text-[10px] text-slate-400">
                                                                动态条目：内容由角色数据（人设/世界书/记忆…）自动注入，只能开关，不能改文本。
                                                            </div>
                                                        ) : (
                                                            <textarea
                                                                value={entry.content}
                                                                onChange={e => updateEntry(entry.identifier, { content: e.target.value })}
                                                                rows={4}
                                                                className="w-full resize-none rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] leading-relaxed text-slate-600 focus:outline-none focus:border-violet-300"
                                                            />
                                                        )}
                                                        {/* 场景标签 */}
                                                        <div>
                                                            <div className="mb-0.5 text-[10px] font-bold text-slate-500">场景标签（tags）</div>
                                                            {tagInput(entry)}
                                                        </div>
                                                        {/* 注入模式 */}
                                                        <div className="flex items-center gap-3">
                                                            <div className="flex-1">
                                                                <div className="mb-0.5 text-[10px] font-bold text-slate-500">注入模式</div>
                                                                <select
                                                                    value={entry.injectionMode ?? 'always'}
                                                                    onChange={e => updateEntry(entry.identifier, { injectionMode: e.target.value as PromptInjectionMode })}
                                                                    className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] text-slate-600 focus:outline-none focus:border-violet-300"
                                                                >
                                                                    <option value="always">常驻（每轮都注入）</option>
                                                                    <option value="keyword">关键词触发（命中才注入）</option>
                                                                </select>
                                                            </div>
                                                            {entry.injectionMode === 'keyword' && (
                                                                <div className="flex-1">
                                                                    <div className="mb-0.5 text-[10px] font-bold text-slate-500">触发关键词</div>
                                                                    <input
                                                                        value={entry.keywords?.join(',') ?? ''}
                                                                        onChange={e => updateEntry(entry.identifier, { keywords: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })}
                                                                        placeholder="逗号分隔，如：下雨,雨天"
                                                                        className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] text-slate-600 placeholder:text-slate-300 focus:outline-none focus:border-violet-300"
                                                                    />
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })}
                </div>

                <div className="border-t border-slate-100 px-5 py-3">
                    {error && <div className="mb-2 rounded-lg bg-rose-50 px-3 py-1.5 text-[11px] font-bold text-rose-500">{error}</div>}
                    {saved && <div className="mb-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-600">已保存，正在关闭…</div>}
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="flex-1 rounded-xl bg-white border border-slate-200 py-2.5 text-xs font-bold text-slate-500 active:scale-95"
                        >
                            取消
                        </button>
                        <button
                            type="button"
                            onClick={handleSave}
                            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-violet-500 py-2.5 text-xs font-bold text-white shadow-sm active:scale-95"
                        >
                            <Check size={14} weight="bold" />
                            保存并启用
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

/** 读取可编辑副本：用户预设优先；内置则复制一份（保存时才落盘为用户预设） */
function loadEditablePreset(): PresetConfig {
    return loadUserPreset() ?? getBuiltinPreset();
}
export default PresetEditorModal;
