/**
 * 角色专属对话 API（2026-12-15）。
 * 挂在「加号 → 聊天设置」里的可折叠面板，展开后与主 API 设置同款：
 * 预设选择（ApiPresetGroups）+ 接口类型 / URL / Key / Model（DialogueApiFields + ModelPicker）。
 *
 * 保存到 char.dialogueApi。留空 / 关闭 = 回落主 API（由 resolveDialogueApi 决定优先级）。
 * 与主 API、番外专属 API、情绪副 API 互不影响；番外仍走主 API。
 * 范式对齐 EmotionSettingsPanel（自带保存按钮，不依赖 Modal footer 的「保存设置」）。
 */
import React, { useEffect, useRef, useState } from 'react';
import type { APIConfig, ApiPreset, CharacterProfile, DialogueApiConfig } from '../../types';
import { pickDialogueApi } from '../../utils/characterApi';
import { configFromPreset, findActivePresetId } from '../../utils/apiPresetSwitch';
import { extractModelIds } from '../../utils/modelList';
import DialogueApiFields from '../settings/DialogueApiFields';
import ApiPresetGroups from '../settings/ApiPresetGroups';
import ModelPicker from '../settings/ModelPicker';

interface CharacterApiSettingsProps {
    char: CharacterProfile;
    /** 主 API：草稿起点（未设独立配置时以它为蓝本改），也是清除后的回退目标。 */
    apiConfig: APIConfig;
    apiPresets: ApiPreset[];
    addApiPreset: (name: string, config: APIConfig) => void;
    /** 保存独立配置；传 undefined = 清除，回落主 API。 */
    onSave: (api: DialogueApiConfig | undefined) => void;
}

const CharacterApiSettings: React.FC<CharacterApiSettingsProps> = ({
    char, apiConfig, apiPresets, addApiPreset, onSave,
}) => {
    const [enabled, setEnabled] = useState(() => !!char.dialogueApi);
    const [expanded, setExpanded] = useState(() => !!char.dialogueApi);
    const [draft, setDraft] = useState<DialogueApiConfig>(() => pickDialogueApi(char.dialogueApi || apiConfig));
    const [models, setModels] = useState<string[]>([]);
    const [loading, setLoading] = useState(false);
    const [picker, setPicker] = useState(false);
    const [model, setModel] = useState('');
    const [showSavePreset, setShowSavePreset] = useState(false);
    const [newPresetName, setNewPresetName] = useState('');
    const [error, setError] = useState('');
    const version = useRef(0);

    // 切角色时重置草稿，避免把上一个角色的 API 带过去。
    useEffect(() => {
        setEnabled(!!char.dialogueApi);
        setExpanded(!!char.dialogueApi);
        setDraft(pickDialogueApi(char.dialogueApi || apiConfig));
        setModels([]);
        setPicker(false);
        setError('');
        setShowSavePreset(false);
        setNewPresetName('');
        version.current++;
    }, [char.id]);

    const change = (patch: Partial<DialogueApiConfig>) => {
        version.current++;
        setLoading(false);
        setError('');
        if (patch.baseUrl !== undefined || patch.apiKey !== undefined) setModels([]);
        setDraft(v => ({ ...v, ...patch }));
    };

    const fetchModels = async () => {
        const config = pickDialogueApi(draft);
        const id = ++version.current;
        setLoading(true);
        setError('');
        try {
            const res = await fetch(`${config.baseUrl}/models`, {
                headers: { Authorization: `Bearer ${config.apiKey || 'sk-none'}` },
            });
            if (!res.ok) throw Error(`HTTP ${res.status}`);
            const next = extractModelIds(await res.json());
            if (id !== version.current) return;
            setModels(next);
            setModel(config.model || next[0] || '');
            setPicker(true);
        } catch (e) {
            if (id === version.current) setError(`读取模型失败：${e instanceof Error ? e.message : '请检查配置'}`);
        } finally {
            if (id === version.current) setLoading(false);
        }
    };

    const handleSave = () => {
        if (!enabled) {
            onSave(undefined);
            return;
        }
        const config = pickDialogueApi(draft);
        try {
            const url = new URL(config.baseUrl);
            if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !config.model) throw Error();
        } catch {
            setError('请填写有效的 HTTP / HTTPS 地址和模型');
            return;
        }
        setError('');
        onSave(config);
    };

    const handleClear = () => {
        onSave(undefined);
        setEnabled(false);
        setDraft(pickDialogueApi(apiConfig));
        setError('');
    };

    const handleSavePreset = () => {
        if (!newPresetName.trim()) return;
        const config = pickDialogueApi(draft);
        addApiPreset(newPresetName.trim(), {
            baseUrl: config.baseUrl, apiKey: config.apiKey, model: config.model,
            ...(config.apiType ? { apiType: config.apiType } : {}),
        } as APIConfig);
        setNewPresetName('');
        setShowSavePreset(false);
    };

    const active = findActivePresetId(apiPresets, draft);

    return (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/50 overflow-hidden">
            <details open={expanded} onToggle={e => setExpanded(e.currentTarget.open)}>
                <summary className="cursor-pointer list-none px-3.5 py-3 flex items-center justify-between gap-2 hover:bg-slate-100/60 transition-colors">
                    <span className="flex flex-col gap-0.5 min-w-0">
                        <span className="text-xs font-bold text-slate-700">🎛️ 这个角色的专属 API</span>
                        <span className="text-[10px] text-slate-400 leading-relaxed">
                            {enabled ? '已启用 · 和 ta 聊天用自己的接口，不受主 API 切换影响' : '未启用 · 跟随主 API（点开可单独配置）'}
                        </span>
                    </span>
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor"
                        className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}>
                        <path fillRule="evenodd" d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z" clipRule="evenodd" />
                    </svg>
                </summary>

                <div className="px-3.5 pb-3.5 pt-1 space-y-4 border-t border-slate-200">
                    <p className="text-[11px] text-slate-500 leading-relaxed">
                        给 <b className="text-slate-700">{char.name}</b> 单独指定对话接口，优先级高于主 API。
                        <span className="text-amber-700"> 不启用 = 用主 API</span>；只影响和 ta 的私聊主回复，情绪评估 / 主动消息 / 番外仍走各自原有配置。
                    </p>

                    <label className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 cursor-pointer">
                        <span className="text-[11px] font-bold text-slate-600">使用专属 API</span>
                        <input
                            type="checkbox"
                            checked={enabled}
                            onChange={e => { setEnabled(e.target.checked); setError(''); }}
                            className="h-4 w-4 accent-slate-600"
                        />
                    </label>

                    {enabled && (
                        <fieldset className="space-y-4 border-0 min-w-0 p-0 m-0">
                            {!!apiPresets.length && (
                                <div>
                                    <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-2">从主 API 的预设选一份</h4>
                                    <ApiPresetGroups presets={apiPresets}>
                                        {preset => (
                                            <button
                                                type="button"
                                                key={preset.id}
                                                onClick={() => change(pickDialogueApi(configFromPreset(preset)))}
                                                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                                    active === preset.id
                                                        ? 'border-slate-700 bg-slate-700 text-white'
                                                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-400'
                                                }`}
                                            >
                                                {preset.name}
                                            </button>
                                        )}
                                    </ApiPresetGroups>
                                    <p className="text-[10px] text-slate-400 mt-1.5">选好后点下方「保存专属 API」才生效，不改动主 API 或预设本身。</p>
                                </div>
                            )}

                            <DialogueApiFields
                                value={draft}
                                onChange={change}
                                fetchModels={() => void fetchModels()}
                                isLoadingModels={loading}
                                openModelPicker={() => { setModel(draft.model); setPicker(true); }}
                            />

                            {picker && (
                                <section aria-label="选择模型" className="rounded-xl border border-slate-200 bg-white p-2.5">
                                    <ModelPicker
                                        availableModels={models}
                                        localModel={model}
                                        setLocalModel={setModel}
                                        confirmModelPicker={value => { change({ model: value }); setPicker(false); }}
                                    />
                                    <button type="button" onClick={() => setPicker(false)} className="mt-2 text-[11px] text-slate-400">取消选模型</button>
                                </section>
                            )}

                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => setShowSavePreset(v => !v)}
                                    className="text-[10px] text-slate-500 bg-slate-100 px-2.5 py-1.5 rounded-full font-bold active:scale-95"
                                >
                                    存为预设
                                </button>
                                {!showSavePreset && <span className="text-[10px] text-slate-400">把这份配置存进主 API 预设库，供其他角色选用</span>}
                            </div>
                            {showSavePreset && (
                                <div className="flex gap-2">
                                    <input
                                        type="text"
                                        value={newPresetName}
                                        onChange={e => setNewPresetName(e.target.value)}
                                        onKeyDown={e => e.key === 'Enter' && handleSavePreset()}
                                        placeholder="预设名称…"
                                        className="flex-1 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2 text-sm"
                                        autoFocus
                                    />
                                    <button type="button" onClick={handleSavePreset} className="px-4 py-2 bg-slate-700 text-white text-xs font-bold rounded-xl">保存</button>
                                </div>
                            )}
                        </fieldset>
                    )}

                    {error && <p role="alert" className="text-[11px] text-rose-600 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">{error}</p>}

                    <div className="flex gap-2">
                        <button
                            type="button"
                            onClick={handleSave}
                            className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-slate-700 text-white active:scale-[0.98] transition-transform"
                        >
                            {enabled ? '保存专属 API' : '保存（当前跟随主 API）'}
                        </button>
                        {char.dialogueApi && (
                            <button
                                type="button"
                                onClick={handleClear}
                                className="px-3 py-2.5 rounded-xl text-xs font-bold border border-slate-200 bg-white text-slate-500 active:scale-[0.98]"
                            >
                                清除
                            </button>
                        )}
                    </div>
                </div>
            </details>
        </div>
    );
};

export default React.memo(CharacterApiSettings);
