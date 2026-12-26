import React, { useRef, useState } from 'react';
import { X, UploadSimple, ArrowCounterClockwise, DownloadSimple, Check, SlidersHorizontal, MagicWand, FolderOpen } from '@phosphor-icons/react';
import { getBuiltinPreset } from '../../utils/builtinPreset';
import { loadUserPreset, saveUserPreset, clearUserPreset } from '../../utils/presetStorage';
import { importSillyTavernPreset } from '../../utils/sillyTavernPreset';
import PresetEditorModal from './PresetEditorModal';
import RegexManagerModal from './RegexManagerModal';

/**
 * 预设管理弹窗：
 * - 查看当前生效预设（内置 / 用户导入）与条目数
 * - 粘贴 SillyTavern（酒馆）预设 JSON 导入
 * - 导出当前预设 JSON / 恢复内置预设
 */
const PresetManagerModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const [preset, setPreset] = useState(() => loadUserPreset() ?? getBuiltinPreset());
    const [stJson, setStJson] = useState('');
    const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
    const [copied, setCopied] = useState(false);
    const [editorOpen, setEditorOpen] = useState(false);
    const [regexOpen, setRegexOpen] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleFilePick = (file: File | undefined) => {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => setStJson(String(reader.result || '').trim());
        reader.readAsText(file);
    };

    const refresh = () => {
        setPreset(loadUserPreset() ?? getBuiltinPreset());
    };

    const handleImport = () => {
        try {
            const base = getBuiltinPreset();
            const imported = importSillyTavernPreset(stJson.trim(), base);
            saveUserPreset(imported);
            setPreset(imported);
            setStatus({ ok: true, text: `导入成功：${imported.name}（${imported.prompts.length} 条）` });
        } catch (e) {
            setStatus({ ok: false, text: `导入失败：${e instanceof Error ? e.message : String(e)}` });
        }
    };

    const handleReset = () => {
        clearUserPreset();
        refresh();
        setStatus({ ok: true, text: '已恢复内置预设' });
    };

    const handleExport = () => {
        const data = JSON.stringify(preset, null, 2);
        navigator.clipboard?.writeText(data).then(
            () => setCopied(true),
            () => setCopied(false),
        );
        setTimeout(() => setCopied(false), 1500);
    };

    const userPreset = loadUserPreset() !== null;

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
            <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-xl" onClick={e => e.stopPropagation()}>
                <div className="mb-4 flex items-center justify-between">
                    <div className="text-sm font-bold text-slate-700">预设管理（提示词动态注入）</div>
                    <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100">
                        <X size={16} weight="bold" />
                    </button>
                </div>

                {/* 当前预设状态 */}
                <div className="mb-4 rounded-2xl bg-slate-50 border border-slate-200 p-3.5">
                    <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold text-slate-600">当前预设</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${userPreset ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-500'}`}>
                            {userPreset ? '用户导入' : '内置'}
                        </span>
                    </div>
                    <div className="text-sm font-bold text-slate-800">{preset.name}</div>
                    <div className="mt-1 text-[10px] text-slate-400">
                        {preset.prompts.length} 条 · {preset.prompts.filter(p => p.section === 'stable').length} 稳定 /{' '}
                        {preset.prompts.filter(p => p.section === 'volatile').length} 实时 /{' '}
                        {preset.prompts.filter(p => p.section === 'recency').length} 钢印
                    </div>
                </div>

                {/* 导入酒馆预设 */}
                <div className="mb-4">
                    <div className="mb-1.5 text-xs font-bold text-slate-600">导入 SillyTavern（酒馆）预设</div>
                    <div className="mb-1.5 flex gap-2">
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white border border-slate-200 py-2 text-[11px] font-bold text-slate-600 active:scale-95"
                        >
                            <FolderOpen size={13} weight="bold" />
                            选择 JSON 文件
                        </button>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".json"
                            className="hidden"
                            onChange={e => { handleFilePick(e.target.files?.[0]); e.target.value = ''; }}
                        />
                    </div>
                    <textarea
                        value={stJson}
                        onChange={e => setStJson(e.target.value)}
                        placeholder="粘贴酒馆导出的预设 JSON…（system_prompt / post_history_instructions / prompt_order）"
                        className="h-28 w-full resize-none rounded-xl border border-slate-200 bg-white p-3 text-[11px] text-slate-600 placeholder:text-slate-300 focus:outline-none focus:border-violet-300"
                    />
                    <button
                        type="button"
                        onClick={handleImport}
                        disabled={!stJson.trim()}
                        className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-violet-500 py-2.5 text-xs font-bold text-white shadow-sm active:scale-95 disabled:opacity-40"
                    >
                        <UploadSimple size={14} weight="bold" />
                        导入并启用
                    </button>
                </div>

                {status && (
                    <div className={`mb-4 rounded-xl px-3 py-2 text-[11px] font-bold ${status.ok ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-500'}`}>
                        {status.text}
                    </div>
                )}

                {/* 底部操作 */}
                <button
                    type="button"
                    onClick={() => setEditorOpen(true)}
                    className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-slate-800 py-2.5 text-xs font-bold text-white active:scale-95"
                >
                    <SlidersHorizontal size={14} weight="bold" />
                    编辑预设条目（开关 / 文风 / 关键词触发）
                </button>
                <button
                    type="button"
                    onClick={() => setRegexOpen(true)}
                    className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-xl bg-white border border-emerald-200 py-2.5 text-xs font-bold text-emerald-600 active:scale-95"
                >
                    <MagicWand size={14} weight="bold" />
                    正则规则管理（清洗回复 / 改写提示词）
                </button>
                <div className="flex gap-2">
                    <button
                        type="button"
                        onClick={handleExport}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white border border-slate-200 py-2.5 text-xs font-bold text-slate-600 active:scale-95"
                    >
                        {copied ? <Check size={14} weight="bold" /> : <DownloadSimple size={14} weight="bold" />}
                        {copied ? '已复制' : '导出 JSON'}
                    </button>
                    <button
                        type="button"
                        onClick={handleReset}
                        disabled={!userPreset}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white border border-slate-200 py-2.5 text-xs font-bold text-slate-600 active:scale-95 disabled:opacity-40"
                    >
                        <ArrowCounterClockwise size={14} weight="bold" />
                        恢复内置
                    </button>
                </div>
                <p className="mt-3 text-[10px] leading-relaxed text-slate-400">
                    预设驱动：聊天 / 见面 / 主动消息等全部提示词由预设条目动态注入。导入后可在调试面板「本轮预设条目」查看每轮实际注入的条目。
                </p>
            </div>
            {editorOpen && (
                <PresetEditorModal onClose={() => { setEditorOpen(false); refresh(); }} />
            )}
            {regexOpen && (
                <RegexManagerModal onClose={() => setRegexOpen(false)} />
            )}
        </div>
    );
};

export default PresetManagerModal;
