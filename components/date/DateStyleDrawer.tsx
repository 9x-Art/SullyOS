import React, { useState, useEffect } from 'react';
import { useOS } from '../../context/OSContext';
import { CharacterProfile, DateStyleConfig, DateExperienceConfig } from '../../types';
import { DATE_STYLE_PRESETS } from '../../utils/datePrompts';
import { DATE_TONE_PRESETS, DATE_EXPERIENCE_PRESETS, applyDateExperiencePreset, snapshotDateExperience } from '../../utils/dateExperience';
import ObserveSettings from './ObserveSettings';

// 语音语种选项（与 DateSession 内一致）：'' = 默认（模型母语腔），其余为外语朗读
const VOICE_LANG_OPTIONS = [
    { v: '', l: '默认' },
    { v: 'en', l: 'EN' },
    { v: 'ja', l: 'JP' },
    { v: 'ko', l: 'KR' },
    { v: 'fr', l: 'FR' },
    { v: 'es', l: 'ES' },
];

/** 回复长度档位：value=undefined 表示不注入长度指令（沿用模型默认节奏） */
const REPLY_LENGTH_OPTIONS: { label: string; value?: number }[] = [
    { label: '不限', value: undefined },
    { label: '精简 · 约100字', value: 100 },
    { label: '适中 · 约200字', value: 200 },
    { label: '丰富 · 约350字', value: 350 },
    { label: '长篇 · 约500字', value: 500 },
];
const CUSTOM_LENGTH_PRESETS = REPLY_LENGTH_OPTIONS
    .map(o => o.value)
    .filter((v): v is number => typeof v === 'number');

const POV_OPTIONS: { id: DateStyleConfig['pov']; label: string; example: string }[] = [
    { id: undefined, label: '默认', example: '不额外指定，随模型发挥' },
    { id: 'third-name', label: '第三人称 · 称名字', example: 'TA看着你' },
    { id: 'third-you', label: '第三人称 · 称"你"', example: 'TA看着你' },
    { id: 'first-you', label: '第一人称', example: '我看着你' },
];

interface DateStyleDrawerProps {
    char: CharacterProfile;
    /** 本场临时体验（上游 39b28be92）：只影响本次见面，不写回角色 */
    experience?: DateExperienceConfig;
    onExperienceChange?: (value: DateExperienceConfig) => void;
}

/**
 * 陪伴（DateSession）内「文风与配置」悬浮球 + 抽屉：
 * 把原本散落在「场景布置」页和顶栏菜单里的 prompt 类配置，收进一个随时可点开的悬浮抽屉，
 * 进入陪伴后可即时切换文风 / 字数 / 人称 / 时态 / 内心戏 / 细节深挖 / 语音 / OBSERVE，
 * 改完从下一条回复开始生效（system prompt 每次请求重建）。立绘 / 背景等需传图的项仍走完整布置页。
 *
 * 设计取舍（取 sleepy 精华去其糟粕）：sleepy 把文风与各项开关藏在「场景配置页」深处，
 * 用户得退出对话才能改；这里改成陪伴内悬浮球——符合用户「放在陪伴的收起的东西里、随时切换」的要求。
 */
const DateStyleDrawer: React.FC<DateStyleDrawerProps> = ({ char, experience, onExperienceChange }) => {
    const { updateCharacter, addToast } = useOS();
    const [open, setOpen] = useState(false);

    const styleConfig = char.dateStyleConfig || {};
    const [extraDraft, setExtraDraft] = useState(styleConfig.extra || '');
    const [customLenDraft, setCustomLenDraft] = useState('');
    const [customMode, setCustomMode] = useState(false);

    useEffect(() => { setExtraDraft(char.dateStyleConfig?.extra || ''); }, [char.id]);

    const patchStyleConfig = (patch: Partial<DateStyleConfig>) => {
        updateCharacter(char.id, { dateStyleConfig: { ...(char.dateStyleConfig || {}), ...patch } });
    };
    const saveExtraDraft = () => {
        const trimmed = extraDraft.trim();
        if (trimmed === (char.dateStyleConfig?.extra || '')) return;
        patchStyleConfig({ extra: trimmed || undefined });
        addToast(trimmed ? '补充要求已保存' : '补充要求已清空', 'success');
    };

    const voiceEnabled = !!char.dateVoiceEnabled;
    const voiceLang = char.dateVoiceLang || '';

    return (
        <>
            {/* 悬浮球：右下角，高于顶栏菜单(z-100) 与输入栏(z-40) */}
            <button
                onClick={() => setOpen(o => !o)}
                className={`absolute bottom-20 right-4 z-[110] w-12 h-12 rounded-full flex items-center justify-center border shadow-xl active:scale-90 transition-all backdrop-blur-md ${open ? 'bg-primary border-primary text-white rotate-90' : 'bg-black/40 border-white/20 text-white hover:bg-white/20'}`}
                title="文风与配置"
                aria-label="文风与配置"
            >
                {/* 调色盘图标：代表文风/风格 */}
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" className="w-6 h-6">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 3.75a8.25 8.25 0 0 0 0 16.5c.414 0 .75-.336.75-.75v-.75a.75.75 0 0 1 .75-.75h1.5a2.25 2.25 0 0 0 2.25-2.25v-2.061a3.75 3.75 0 0 0-.586-2.002l-1.38-1.727a2.25 2.25 0 0 1-.586-1.502V7.5a2.25 2.25 0 0 0-2.25-2.25H12Z" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 12c0-4.244 3.256-7.789 7.5-8.193M12 3.75c1.494 0 2.895.464 4.045 1.255M12 20.25c-4.244 0-7.789-3.256-8.193-7.5" />
                    <circle cx="6" cy="9" r="1" fill="currentColor" />
                    <circle cx="18" cy="9" r="1" fill="currentColor" />
                    <circle cx="6" cy="15" r="1" fill="currentColor" />
                </svg>
            </button>

            {/* 抽屉：半透明遮罩 + 底部上滑面板 */}
            {open && (
                <>
                    <div
                        className="absolute inset-0 z-[115] bg-black/50 backdrop-blur-sm animate-fade-in"
                        onClick={() => setOpen(false)}
                    />
                    <div
                        className="absolute inset-x-0 bottom-0 z-[120] max-h-[78vh] overflow-y-auto no-scrollbar bg-white rounded-t-3xl shadow-2xl animate-slide-up pb-8"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* 抽屉头 */}
                        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur px-5 pt-3 pb-2 flex items-center justify-between border-b border-slate-100">
                            <div className="flex items-center gap-2">
                                <span className="w-9 h-1 rounded-full bg-slate-200 -mt-1 absolute left-1/2 -translate-x-1/2 top-1.5" />
                                <h3 className="text-sm font-bold text-slate-700">文风与配置</h3>
                                <span className="text-[10px] text-slate-400">改完从下条回复生效</span>
                            </div>
                            <button
                                onClick={() => setOpen(false)}
                                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 active:scale-90 transition-transform"
                                aria-label="收起"
                            >
                                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
                            </button>
                        </div>

                        <div className="px-5 pt-3 space-y-5">
                            {/* ── 写作风格 ── */}
                            <section>
                                <label className="text-[11px] text-slate-500 font-bold mb-2 block">写作风格</label>
                                <div className="flex flex-wrap gap-2">
                                    {DATE_STYLE_PRESETS.map(p => {
                                        const active = (styleConfig.style || 'cinematic') === p.id;
                                        return (
                                            <button
                                                key={p.id}
                                                onClick={() => patchStyleConfig({ style: p.id })}
                                                className={`px-3.5 py-2 rounded-full text-xs font-bold transition-all active:scale-95 ${active ? 'bg-primary text-white shadow-md shadow-primary/20' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                                            >
                                                {p.label}
                                            </button>
                                        );
                                    })}
                                </div>
                                <p className="text-[11px] text-slate-400 mt-2 leading-relaxed">
                                    {DATE_STYLE_PRESETS.find(p => p.id === (styleConfig.style || 'cinematic'))?.hint}
                                </p>
                            </section>

                            {/* ── 本场体验（上游 39b28be92）：临时覆盖，只影响本次见面 ── */}
                            <section className="border-t border-slate-100 pt-4">
                                <div className="flex items-center gap-2 mb-2">
                                    <label className="text-[11px] text-slate-500 font-bold">本场体验</label>
                                    <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-violet-50 text-violet-500 font-bold">仅这一场</span>
                                </div>
                                <p className="text-[10px] text-slate-400 leading-relaxed mb-3">选完只作用于当前见面，不改角色默认设定。</p>
                                <label className="text-[10px] text-slate-400 mb-1 block">相处氛围</label>
                                <div className="flex flex-wrap gap-2 mb-1">
                                    {DATE_TONE_PRESETS.map(p => {
                                        const active = (experience?.tone || 'character') === p.id;
                                        return (
                                            <button key={p.id}
                                                onClick={() => onExperienceChange?.({ ...(experience || snapshotDateExperience(styleConfig)), tone: p.id })}
                                                className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-all active:scale-95 ${active ? 'bg-violet-500 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                                            >{p.label}</button>
                                        );
                                    })}
                                </div>
                                <p className="text-[10px] text-slate-400 mb-3">
                                    {DATE_TONE_PRESETS.find(p => p.id === (experience?.tone || 'character'))?.hint}
                                </p>
                                <label className="text-[10px] text-slate-400 mb-1 block">本场情境（可选）</label>
                                <textarea
                                    value={experience?.sceneSeed || ''}
                                    onChange={(e) => onExperienceChange?.({ ...(experience || snapshotDateExperience(styleConfig)), sceneSeed: e.target.value })}
                                    rows={2}
                                    placeholder="例如：雨夜，在书房一起挑一部电影"
                                    className="w-full bg-slate-50 rounded-xl px-3 py-2 text-xs outline-none resize-none focus:ring-1 focus:ring-violet-300"
                                />
                                <label className="text-[10px] text-slate-400 mt-3 mb-1 block">一键体验预设</label>
                                <div className="flex flex-wrap gap-2">
                                    {DATE_EXPERIENCE_PRESETS.map(preset => (
                                        <button key={preset.id}
                                            onClick={() => onExperienceChange?.(applyDateExperiencePreset(experience || snapshotDateExperience(styleConfig), preset))}
                                            className="px-3 py-1.5 rounded-full text-[11px] font-bold bg-violet-50 text-violet-600 hover:bg-violet-100 active:scale-95 transition-all"
                                        >{preset.name}</button>
                                    ))}
                                </div>
                            </section>

                            {/* ── 回复长度 ── */}
                            <section>
                                <label className="text-[11px] text-slate-500 font-bold mb-2 block">回复长度</label>
                                <div className="flex flex-wrap gap-2">
                                    {REPLY_LENGTH_OPTIONS.map(opt => {
                                        const active = (styleConfig.replyLength ?? undefined) === opt.value;
                                        return (
                                            <button
                                                key={opt.label}
                                                onClick={() => patchStyleConfig({ replyLength: opt.value })}
                                                className={`px-3.5 py-2 rounded-full text-xs font-bold transition-all active:scale-95 ${active ? 'bg-primary text-white shadow-md shadow-primary/20' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                                            >
                                                {opt.label}
                                            </button>
                                        );
                                    })}
                                    {(() => {
                                        const cur = styleConfig.replyLength;
                                        const customActive = cur !== undefined && !CUSTOM_LENGTH_PRESETS.includes(cur);
                                        return (
                                            <button
                                                onClick={() => {
                                                    setCustomLenDraft(cur !== undefined ? String(cur) : '');
                                                    setCustomMode(true);
                                                }}
                                                className={`px-3.5 py-2 rounded-full text-xs font-bold transition-all active:scale-95 ${(customActive || customMode) ? 'bg-primary text-white shadow-md shadow-primary/20' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                                            >
                                                自定义{(customActive || customMode) && typeof cur === 'number' ? ` · 约${cur}字` : ''}
                                            </button>
                                        );
                                    })()}
                                </div>
                                {(customMode || (styleConfig.replyLength !== undefined && !CUSTOM_LENGTH_PRESETS.includes(styleConfig.replyLength))) && (
                                    <div className="mt-2 flex items-center gap-2">
                                        <span className="text-[11px] text-slate-400 shrink-0">每次回复约</span>
                                        <input
                                            type="number"
                                            autoFocus
                                            min={30}
                                            max={2000}
                                            value={customLenDraft}
                                            onChange={e => setCustomLenDraft(e.target.value)}
                                            onBlur={() => {
                                                setCustomMode(false);
                                                const n = Math.round(Number(customLenDraft));
                                                if (!Number.isFinite(n)) return;
                                                patchStyleConfig({ replyLength: Math.min(2000, Math.max(30, n)) });
                                            }}
                                            onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                                            className="w-24 px-3 py-1.5 bg-slate-100 rounded-lg text-xs text-center outline-none focus:ring-1 focus:ring-primary/30"
                                        />
                                        <span className="text-[11px] text-slate-400">字（30~2000，点别处或回车保存）</span>
                                    </div>
                                )}
                                <p className="text-[11px] text-slate-400 mt-2 leading-relaxed">控制 TA 每次回复的全文总字数（约数，允许小幅浮动）。「不限」= 不加长度要求。</p>
                            </section>

                            {/* ── 叙事人称 ── */}
                            <section>
                                <label className="text-[11px] text-slate-500 font-bold mb-2 block">叙事人称</label>
                                <div className="space-y-2">
                                    {POV_OPTIONS.map(opt => {
                                        const active = styleConfig.pov === opt.id;
                                        return (
                                            <button
                                                key={opt.id || 'default'}
                                                onClick={() => patchStyleConfig({ pov: opt.id })}
                                                className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-all active:scale-[0.98] ${active ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-slate-100 bg-slate-50 hover:bg-slate-100'}`}
                                            >
                                                <span className={`text-xs font-bold ${active ? 'text-primary' : 'text-slate-600'}`}>{opt.label}</span>
                                                <span className="text-[11px] text-slate-400 italic">{opt.example}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </section>

                            {/* ── 叙事时态（sleepy 线下文风移植） ── */}
                            <section>
                                <label className="text-[11px] text-slate-500 font-bold mb-2 block">叙事时态</label>
                                <div className="flex gap-2">
                                    {([
                                        { id: 'present' as const, label: '现在时', example: '他看了你一眼' },
                                        { id: 'past' as const, label: '过去时', example: '他看了你一眼（已发生）' },
                                    ]).map(opt => {
                                        const active = (styleConfig.tense || 'present') === opt.id;
                                        return (
                                            <button
                                                key={opt.id}
                                                onClick={() => patchStyleConfig({ tense: opt.id })}
                                                className={`flex-1 flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-all active:scale-[0.98] ${active ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'border-slate-100 bg-slate-50 hover:bg-slate-100'}`}
                                            >
                                                <span className={`text-xs font-bold ${active ? 'text-primary' : 'text-slate-600'}`}>{opt.label}</span>
                                                <span className="text-[11px] text-slate-400 italic ml-2">{opt.example}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                                <p className="text-[11px] text-slate-400 mt-2 leading-relaxed">过去时：整段叙述用过去时（如"你坐了下来"）。台词引号内不受限。默认现在时。</p>
                            </section>

                            {/* ── 内心戏 ── */}
                            <section className="flex items-center justify-between">
                                <div className="pr-4">
                                    <label className="text-[11px] text-slate-500 font-bold block">角色内心戏</label>
                                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">关掉后，情绪只经动作 / 台词 / 停顿流露，不写内心独白。</p>
                                </div>
                                <button
                                    onClick={() => patchStyleConfig({ showCharInner: styleConfig.showCharInner === false ? undefined : false })}
                                    className={`w-12 h-7 rounded-full transition-colors relative shrink-0 ${styleConfig.showCharInner !== false ? 'bg-primary' : 'bg-slate-200'}`}
                                >
                                    <div className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow-md transition-transform ${styleConfig.showCharInner !== false ? 'translate-x-5' : 'translate-x-0.5'}`}></div>
                                </button>
                            </section>

                            {/* ── 细节深挖引导 ── */}
                            <section className="flex items-center justify-between">
                                <div className="pr-4">
                                    <label className="text-[11px] text-slate-500 font-bold block">细节深挖引导</label>
                                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">教 AI 挖素材并每轮换聚焦线索。默认关（容易写成八股）。</p>
                                </div>
                                <button
                                    onClick={() => patchStyleConfig({ digDeeper: styleConfig.digDeeper === true ? false : true })}
                                    className={`w-12 h-7 rounded-full transition-colors relative shrink-0 ${styleConfig.digDeeper === true ? 'bg-primary' : 'bg-slate-200'}`}
                                >
                                    <div className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow-md transition-transform ${styleConfig.digDeeper === true ? 'translate-x-5' : 'translate-x-0.5'}`}></div>
                                </button>
                            </section>

                            {/* ── 语音 ── */}
                            <section>
                                <div className="flex items-center justify-between mb-2">
                                    <label className="text-[11px] text-slate-500 font-bold">语音朗读</label>
                                    <button
                                        onClick={() => {
                                            if (voiceEnabled) {
                                                updateCharacter(char.id, { dateVoiceEnabled: false });
                                                addToast('语音已关闭', 'info');
                                            } else {
                                                updateCharacter(char.id, { dateVoiceEnabled: true });
                                                addToast('语音已开启', 'success');
                                            }
                                        }}
                                        className={`w-12 h-7 rounded-full transition-colors relative shrink-0 ${voiceEnabled ? 'bg-primary' : 'bg-slate-200'}`}
                                    >
                                        <div className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow-md transition-transform ${voiceEnabled ? 'translate-x-5' : 'translate-x-0.5'}`}></div>
                                    </button>
                                </div>
                                {voiceEnabled && (
                                    <div className="flex flex-wrap gap-2">
                                        {VOICE_LANG_OPTIONS.map(opt => {
                                            const active = voiceLang === opt.v;
                                            return (
                                                <button
                                                    key={opt.v}
                                                    onClick={() => updateCharacter(char.id, { dateVoiceLang: opt.v })}
                                                    className={`px-3 py-1.5 rounded-full text-[11px] font-bold transition-all active:scale-95 whitespace-nowrap ${active ? 'bg-primary text-white shadow-md shadow-primary/20' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                                                >
                                                    {opt.l}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </section>

                            {/* ── 自定义补充 ── */}
                            <section>
                                <label className="text-[11px] text-slate-500 font-bold mb-2 block">自定义补充（可选）</label>
                                <textarea
                                    value={extraDraft}
                                    onChange={e => setExtraDraft(e.target.value)}
                                    onBlur={saveExtraDraft}
                                    placeholder="比如：多写环境互动；不要写心理活动；对话占比多一些……"
                                    className="w-full h-20 px-4 py-3 bg-slate-100 rounded-xl text-sm resize-none focus:ring-1 focus:ring-primary/30 outline-none transition-all leading-relaxed"
                                />
                                <p className="text-[10px] text-slate-300 mt-1">点别处自动保存；这段原样用上，比上面的风格优先。</p>
                            </section>

                            {/* ── 观测协议 OBSERVE（嵌入现有配置块，自带开关/样式/维度） ── */}
                            <ObserveSettings char={char} />
                        </div>
                    </div>
                </>
            )}
        </>
    );
};

export default DateStyleDrawer;
