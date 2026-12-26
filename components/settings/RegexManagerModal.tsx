import React, { useRef, useState } from 'react';
import { X, Plus, Trash, Check, Flask, UploadSimple, FolderOpen } from '@phosphor-icons/react';
import { loadRegexRules, saveRegexRules } from '../../utils/regexStorage';
import { testRegexRule, type RegexRule, type RegexPlacement } from '../../utils/regexEngine';
import { importSillyTavernRegex, analyzeSillyTavernRegex } from '../../utils/sillyTavernRegex';

const PLACEMENT_LABEL: Record<RegexPlacement, { label: string; cls: string; hint: string }> = {
    2: { label: '输出', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', hint: '模型回复生成后改写（删口头禅/剥残留标签）' },
    1: { label: '输入', cls: 'bg-blue-50 text-blue-700 border-blue-200', hint: '提示词注入前改写（统一措辞/插自定义段）' },
};

const emptyRule = (placement: RegexPlacement): RegexRule => ({
    id: `regex_${Date.now().toString(36)}`,
    name: '新规则',
    find: '',
    replace: '',
    trimStrings: [],
    placement,
    enabled: true,
});

/**
 * 单条规则卡。
 * ⚠️ 必须定义在组件外部（顶层），不能写在 RegexManagerModal 的 render 里——
 * 否则每次父组件重渲染都会产生新的函数引用，React 会把整卡卸载再重挂，
 * 输入框失去焦点 → 移动端键盘瞬间收起（正是"点了输入框没来得及打字键盘就没了"的根因）。
 */
const RuleCard: React.FC<{
    rule: RegexRule;
    isOpen: boolean;
    onToggle: () => void;
    onUpdate: (id: string, patch: Partial<RegexRule>) => void;
    onRemove: (id: string) => void;
}> = ({ rule, isOpen, onToggle, onUpdate, onRemove }) => {
    const [sample, setSample] = useState('这是一段测试文本。模型可能会说："嘿嘿，好吧~ (笑)"');
    const test = testRegexRule(rule, sample);

    return (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center gap-2 px-3 py-2">
                <button
                    type="button"
                    role="switch"
                    aria-checked={rule.enabled}
                    onClick={() => onUpdate(rule.id, { enabled: !rule.enabled })}
                    className={`relative h-5 w-9 shrink-0 rounded-full border transition-colors ${rule.enabled ? 'border-emerald-300 bg-emerald-400' : 'border-slate-200 bg-slate-100'}`}
                >
                    <span className={`absolute left-0.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 rounded-full bg-white shadow-sm transition-transform ${rule.enabled ? 'translate-x-4' : 'translate-x-0'}`} />
                </button>
                <button
                    type="button"
                    onClick={onToggle}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                >
                    <span className="truncate font-mono text-[11px] font-bold text-slate-700">{rule.find || '(未填写查找)'}</span>
                    <span className={`shrink-0 rounded border px-1 py-0.5 text-[9px] font-bold ${PLACEMENT_LABEL[rule.placement].cls}`}>
                        {PLACEMENT_LABEL[rule.placement].label}
                    </span>
                    {rule.trimStrings && rule.trimStrings.length > 0 && (
                        <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[9px] font-bold text-slate-400">trim ×{rule.trimStrings.length}</span>
                    )}
                </button>
                <button
                    type="button"
                    onClick={() => onRemove(rule.id)}
                    className="shrink-0 rounded-full p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-400"
                >
                    <Trash size={13} weight="bold" />
                </button>
            </div>

            {isOpen && (
                <div className="space-y-2 border-t border-slate-100 px-3 py-2.5">
                    <div>
                        <div className="mb-0.5 text-[10px] font-bold text-slate-500">查找（find，支持 /pattern/flags）</div>
                        <input
                            value={rule.find}
                            onChange={e => onUpdate(rule.id, { find: e.target.value })}
                            placeholder="如：嘿嘿 或 /嘿嘿/g"
                            autoFocus
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-600 placeholder:text-slate-300 focus:outline-none focus:border-violet-300"
                        />
                    </div>
                    <div>
                        <div className="mb-0.5 text-[10px] font-bold text-slate-500">替换为（replace，支持 $1 捕获组；留空=删除）</div>
                        <input
                            value={rule.replace}
                            onChange={e => onUpdate(rule.id, { replace: e.target.value })}
                            placeholder="如：哈哈"
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-600 placeholder:text-slate-300 focus:outline-none focus:border-violet-300"
                        />
                    </div>
                    <div>
                        <div className="mb-0.5 text-[10px] font-bold text-slate-500">先剔除（trimStrings，逗号分隔，命中整体删）</div>
                        <input
                            value={rule.trimStrings?.join(',') ?? ''}
                            onChange={e => onUpdate(rule.id, { trimStrings: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })}
                            placeholder="如：[系统提示: 测试]"
                            className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-600 placeholder:text-slate-300 focus:outline-none focus:border-violet-300"
                        />
                    </div>
                    <div>
                        <div className="mb-0.5 text-[10px] font-bold text-slate-500">作用位置</div>
                        <select
                            value={rule.placement}
                            onChange={e => onUpdate(rule.id, { placement: Number(e.target.value) as RegexPlacement })}
                            className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] text-slate-600 focus:outline-none focus:border-violet-300"
                        >
                            <option value={2}>输出（模型回复生成后）</option>
                            <option value={1}>输入（提示词注入前）</option>
                        </select>
                    </div>
                    {/* 实时试效果 */}
                    <div className="rounded-lg bg-slate-50 p-2.5">
                        <div className="mb-1 flex items-center gap-1 text-[10px] font-bold text-slate-500">
                            <Flask size={11} weight="bold" /> 试效果
                        </div>
                        <textarea
                            value={sample}
                            onChange={e => setSample(e.target.value)}
                            rows={2}
                            className="w-full resize-none rounded-md border border-slate-200 bg-white p-2 text-[11px] text-slate-600 focus:outline-none focus:border-violet-300"
                        />
                        <div className="mt-1.5 rounded-md bg-white border border-slate-200 p-2 text-[11px] leading-relaxed text-slate-600">
                            {test.matched ? (
                                <>
                                    <span className="mr-1.5 rounded bg-emerald-50 px-1 py-0.5 text-[9px] font-bold text-emerald-600">命中</span>
                                    {test.result || '（替换为空）'}
                                </>
                            ) : (
                                <span className="text-slate-300">未命中（或规则未启用）</span>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

/**
 * 正则管理弹窗（可视化配置 + 实时试效果）：
 * 输出正则（placement=2）清洗模型回复；输入正则（placement=1）改写提示词。
 * 无规则 = 零侵入；保存后立即对聊天 / 见面 / 主动消息生效。
 */
const RegexManagerModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const [rules, setRules] = useState<RegexRule[]>(() => loadRegexRules());
    const [expanded, setExpanded] = useState<string | null>(null);
    const [saved, setSaved] = useState(false);
    const [importOpen, setImportOpen] = useState(false);
    const [stJson, setStJson] = useState('');
    const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleFilePick = (file: File | undefined) => {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            setStJson(String(reader.result || '').trim());
            setImportOpen(true);
        };
        reader.readAsText(file);
    };

    const handleStImport = () => {
        try {
            const info = analyzeSillyTavernRegex(stJson.trim());
            const imported = importSillyTavernRegex(stJson.trim());
            setRules(prev => [...prev, ...imported]);
            setImportMsg({
                ok: true,
                text: `导入 ${imported.length} 条${info.skipped > 0 ? `（跳过 ${info.skipped} 条不适用层：显示/世界书等）` : ''}。保存后生效。`,
            });
            setStJson('');
            setImportOpen(false);
            setSaved(false);
        } catch (e) {
            setImportMsg({ ok: false, text: `导入失败：${e instanceof Error ? e.message : String(e)}` });
        }
    };

    const updateRule = (id: string, patch: Partial<RegexRule>) => {
        setRules(prev => prev.map(r => (r.id === id ? { ...r, ...patch } : r)));
        setSaved(false);
    };

    const addRule = (placement: RegexPlacement) => {
        const rule = emptyRule(placement);
        setRules(prev => [...prev, rule]);
        setExpanded(rule.id);
        setSaved(false);
    };

    const removeRule = (id: string) => {
        setRules(prev => prev.filter(r => r.id !== id));
        setSaved(false);
    };

    const handleSave = () => {
        saveRegexRules(rules);
        setSaved(true);
        setTimeout(() => onClose(), 600);
    };

    const byPlacement = (placement: RegexPlacement) => rules.filter(r => r.placement === placement);

    return (
        <div className="fixed inset-0 z-[115] flex items-center justify-center bg-black/40 p-3" onClick={onClose}>
            <div className="flex max-h-[88vh] w-full max-w-lg flex-col rounded-3xl bg-white shadow-xl" onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
                    <div>
                        <div className="text-sm font-bold text-slate-700">正则规则管理</div>
                        <div className="text-[10px] text-slate-400">{rules.length} 条规则 · 无规则时零侵入 · 保存后立即生效</div>
                    </div>
                    <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100">
                        <X size={16} weight="bold" />
                    </button>
                </div>

                <div className="border-b border-slate-100 px-5 py-2.5">
                    {importMsg && (
                        <div className={`mb-2 rounded-lg px-3 py-1.5 text-[11px] font-bold ${importMsg.ok ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-500'}`}>
                            {importMsg.text}
                        </div>
                    )}
                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white border border-slate-200 py-2 text-xs font-bold text-slate-600 active:scale-95"
                        >
                            <FolderOpen size={14} weight="bold" />
                            选择 JSON 文件
                        </button>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept=".json"
                            className="hidden"
                            onChange={e => { handleFilePick(e.target.files?.[0]); e.target.value = ''; }}
                        />
                        <button
                            type="button"
                            onClick={() => setImportOpen(v => !v)}
                            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white border border-slate-200 py-2 text-xs font-bold text-slate-600 active:scale-95"
                        >
                            <UploadSimple size={14} weight="bold" />
                            粘贴 JSON
                        </button>
                    </div>
                    {importOpen && (
                        <div className="mt-2">
                            <textarea
                                value={stJson}
                                onChange={e => setStJson(e.target.value)}
                                rows={4}
                                placeholder="粘贴酒馆 Regex Scripts 导出的 JSON（数组或 { scripts: [...] }）…&#10;AI 输出/用户输入 → 输出正则；Prompt → 输入正则；显示/世界书层自动跳过"
                                className="w-full resize-none rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] text-slate-600 placeholder:text-slate-300 focus:outline-none focus:border-violet-300"
                            />
                            <button
                                type="button"
                                onClick={handleStImport}
                                disabled={!stJson.trim()}
                                className="mt-1.5 flex w-full items-center justify-center gap-1 rounded-lg bg-violet-500 py-2 text-[11px] font-bold text-white active:scale-95 disabled:opacity-40"
                            >
                                <UploadSimple size={12} weight="bold" />
                                导入并合并到规则列表
                            </button>
                        </div>
                    )}
                </div>

                <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                    {/* 输出正则（更常用，放前面） */}
                    <div>
                        <div className="mb-1.5 flex items-center justify-between">
                            <span className="px-2 py-0.5 rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-bold">
                                输出正则（清洗模型回复）
                            </span>
                            <button type="button" onClick={() => addRule(2)} className="flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-600 active:scale-95">
                                <Plus size={11} weight="bold" /> 新增
                            </button>
                        </div>
                        <p className="mb-1.5 text-[10px] leading-relaxed text-slate-400">{PLACEMENT_LABEL[2].hint}</p>
                        <div className="space-y-1.5">
                            {byPlacement(2).length === 0 ? (
                                <div className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-[10px] text-slate-300">还没有输出规则 —— 加一条试试，比如把「(笑)」替换成「哈哈」</div>
                            ) : (
                                byPlacement(2).map(rule => (
                                    <RuleCard
                                        key={rule.id}
                                        rule={rule}
                                        isOpen={expanded === rule.id}
                                        onToggle={() => setExpanded(expanded === rule.id ? null : rule.id)}
                                        onUpdate={updateRule}
                                        onRemove={removeRule}
                                    />
                                ))
                            )}
                        </div>
                    </div>

                    {/* 输入正则 */}
                    <div>
                        <div className="mb-1.5 flex items-center justify-between">
                            <span className="px-2 py-0.5 rounded-full border bg-blue-50 text-blue-700 border-blue-200 text-[10px] font-bold">
                                输入正则（改写提示词）
                            </span>
                            <button type="button" onClick={() => addRule(1)} className="flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-600 active:scale-95">
                                <Plus size={11} weight="bold" /> 新增
                            </button>
                        </div>
                        <p className="mb-1.5 text-[10px] leading-relaxed text-slate-400">{PLACEMENT_LABEL[1].hint}</p>
                        <div className="space-y-1.5">
                            {byPlacement(1).length === 0 ? (
                                <div className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-[10px] text-slate-300">还没有输入规则</div>
                            ) : (
                                byPlacement(1).map(rule => (
                                    <RuleCard
                                        key={rule.id}
                                        rule={rule}
                                        isOpen={expanded === rule.id}
                                        onToggle={() => setExpanded(expanded === rule.id ? null : rule.id)}
                                        onUpdate={updateRule}
                                        onRemove={removeRule}
                                    />
                                ))
                            )}
                        </div>
                    </div>
                </div>

                <div className="border-t border-slate-100 px-5 py-3">
                    {saved && <div className="mb-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-600">已保存，正在关闭…</div>}
                    <div className="flex gap-2">
                        <button type="button" onClick={onClose} className="flex-1 rounded-xl bg-white border border-slate-200 py-2.5 text-xs font-bold text-slate-500 active:scale-95">
                            取消
                        </button>
                        <button type="button" onClick={handleSave} className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2.5 text-xs font-bold text-white shadow-sm active:scale-95">
                            <Check size={14} weight="bold" />
                            保存规则
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default RegexManagerModal;
