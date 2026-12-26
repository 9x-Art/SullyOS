/**
 * 「逛私藏馆」接入设置页。
 *
 * 照 VRWorldApp.tsx 的接入页结构（约 3283-3376 行）：每个角色一张卡，
 * 开关 + 间隔档位 + 「让 ta 现在去逛一次」，外加选分馆的 ActionSheet。
 *
 * 两处跟彼方不同：
 *   1. 没有 chibi 门槛。彼方要求先设小人形象才能启用（要在场景里站位），
 *      逛馆不画立绘，开关直接生效，不需要前置条件。
 *   2. ActionSheet 在这里自带一份。彼方那个是 VRWorldApp 内部私有组件、没有 export，
 *      跨文件引用会迫使我去改那个文件的导出面 —— 不值得为一个弹层动别人的模块边界。
 */

import React, { useEffect, useState } from 'react';
import type { CharacterProfile, APIConfig } from '../types';
import { CollectionVisitScheduler } from '../utils/collectionVisitScheduler';
import {
    COLLECTION_WINGS,
    COLLECTION_VISIT_DEFAULT_INTERVAL_MIN,
    COLLECTION_VISIT_INTERVAL_OPTIONS,
} from '../utils/collectionVisitConstants';
import {
    getCollectionVisitApi,
    setCollectionVisitApi,
    getCollectionVisitApiLog,
    clearCollectionVisitApiLog,
    type CollectionVisitApiCall,
} from '../utils/collectionVisitApi';

// 选分馆用的动作菜单。等价于 VRWorldApp.tsx:633 那个私有 ActionSheet，
// 但那个没导出，这里自带一份而不去改别人的导出面。
const ActionSheet: React.FC<{
    open: boolean;
    title?: string;
    actions: { label: string; onClick: () => void; danger?: boolean }[];
    onClose: () => void;
}> = ({ open, title, actions, onClose }) => {
    if (!open) return null;
    return (
        <div className="fixed inset-0 z-50 flex items-end" onClick={onClose}>
            <div className="absolute inset-0 bg-black/40" />
            <div
                className="relative w-full bg-white rounded-t-3xl p-3 pb-6 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                {title && (
                    <div className="text-[11px] text-slate-400 text-center py-2 px-3 leading-relaxed">
                        {title}
                    </div>
                )}
                <div className="space-y-1.5">
                    {actions.map((a, i) => (
                        <button
                            key={i}
                            onClick={a.onClick}
                            className={`w-full text-left text-[13px] font-semibold rounded-2xl px-4 py-3 active:opacity-70 ${
                                a.danger ? 'text-rose-500 bg-rose-50' : 'text-slate-700 bg-slate-50'
                            }`}
                        >
                            {a.label}
                        </button>
                    ))}
                </div>
                <button
                    onClick={onClose}
                    className="w-full text-[13px] font-semibold text-slate-400 rounded-2xl px-4 py-3 mt-2 active:opacity-70"
                >
                    取消
                </button>
            </div>
        </div>
    );
};

// 天级档位（3天/5天/7天）也要显示成「X 天」而不是 4320h 这种反直觉的写法。
const fmtInterval = (min: number) => (min >= 1440 ? `${min / 1440} 天` : min >= 60 ? `${min / 60} 小时` : `${min} 分`);
const fmtOption = (min: number) => (min >= 1440 ? `${min / 1440}d` : min >= 60 ? `${min / 60}h` : `${min}min`);

const fmtTime = (ts?: number) => {
    if (!ts) return '';
    const d = new Date(ts);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export interface CollectionVisitSettingsProps {
    characters: CharacterProfile[];
    updateCharacter: (id: string, updates: Partial<CharacterProfile>) => void;
    /** 聊天默认 API，用于展示「跟随聊天默认」时的实际去处 */
    chatApi: APIConfig;
    addToast?: (msg: string, type?: any) => void;
    onBack: () => void;
}

const CollectionVisitSettings: React.FC<CollectionVisitSettingsProps> = ({
    characters, updateCharacter, chatApi, addToast, onBack,
}) => {
    const [pickFor, setPickFor] = useState<CharacterProfile | null>(null);

    // 启用/停用。没有 chibi 那种前置门槛，开关直接生效。
    // 注意必须同时调 scheduler.start：reconcile 只在数据加载完成时对账一次，
    // 光写角色状态不会让本次会话内立即进入调度（同 VRWorldApp.tsx:303 的处理）。
    const enable = (char: CharacterProfile) => {
        const interval = char.collectionVisitState?.intervalMinutes || COLLECTION_VISIT_DEFAULT_INTERVAL_MIN;
        updateCharacter(char.id, {
            collectionVisitState: {
                ...(char.collectionVisitState || {}),
                enabled: true,
                intervalMinutes: interval,
            },
        });
        CollectionVisitScheduler.start(char.id, interval);
        addToast?.(`${char.name} 会每 ${fmtInterval(interval)}来逛一次`, 'success');
    };

    const disable = (char: CharacterProfile) => {
        updateCharacter(char.id, {
            collectionVisitState: {
                ...(char.collectionVisitState || { intervalMinutes: COLLECTION_VISIT_DEFAULT_INTERVAL_MIN }),
                enabled: false,
            } as any,
        });
        CollectionVisitScheduler.stop(char.id);
    };

    // 刻意不叫 setInterval：那会在本作用域遮蔽 window.setInterval，属于埋雷
    const changeInterval = (char: CharacterProfile, minutes: number) => {
        updateCharacter(char.id, {
            collectionVisitState: {
                ...(char.collectionVisitState || {}),
                enabled: char.collectionVisitState?.enabled ?? true,
                intervalMinutes: minutes,
            },
        });
        if (char.collectionVisitState?.enabled) CollectionVisitScheduler.start(char.id, minutes);
    };

    // 手动触发一次。wing 省略 = 随机挑一个非空分馆（见 collectionVisitRun.pickWing）
    const go = (wing?: string) => {
        if (!pickFor) return;
        CollectionVisitScheduler.triggerNow(pickFor.id, wing);
        addToast?.(`${pickFor.name} 正在去私藏馆…`, 'info');
        setPickFor(null);
    };

    return (
        <div className="h-full w-full bg-[#fdfbf7] flex flex-col">
            <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200/70 shrink-0">
                <button onClick={onBack} className="text-[13px] text-slate-500 active:opacity-60">
                    返回
                </button>
                <div className="text-[14px] font-bold text-slate-700">让 ta 来逛私藏馆</div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
                <p className="text-[11px] text-slate-400 leading-relaxed">
                    启用后，角色会按设定的间隔自己来私藏馆走一趟，翻几张最近收进来的卡，
                    想留话就留一句批注。每次来过会在 ta 的聊天里留一条记录。
                </p>

                {characters.length === 0 && (
                    <p className="text-[11px] text-slate-400 py-4 text-center">还没有角色。</p>
                )}

                {characters.map((char) => {
                    const st = char.collectionVisitState;
                    const enabled = !!st?.enabled;
                    const interval = st?.intervalMinutes || COLLECTION_VISIT_DEFAULT_INTERVAL_MIN;
                    const lastWingName = st?.lastWing
                        ? (COLLECTION_WINGS.find((w) => w.id === st.lastWing)?.name || '')
                        : '';
                    return (
                        <div
                            key={char.id}
                            className="rounded-2xl p-3.5 bg-white border border-slate-200/80 shadow-sm"
                        >
                            <div className="flex items-center gap-2.5">
                                <div className="h-11 w-11 rounded-xl overflow-hidden bg-slate-100 shrink-0">
                                    {char.avatar && (
                                        <img src={char.avatar} className="h-full w-full object-cover" alt="" />
                                    )}
                                </div>
                                <div className="flex-1 min-w-0">
                                    <div className="text-[13px] font-bold text-slate-700 truncate">
                                        {char.name}
                                    </div>
                                    {enabled ? (
                                        <div className="text-[10px] text-slate-400">
                                            每 {fmtInterval(interval)}来一次
                                            {st?.lastVisitAt && (
                                                <> · 上次 {fmtTime(st.lastVisitAt)}
                                                    {lastWingName && ` 在${lastWingName}`}</>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="text-[10px] text-slate-300">未开启</div>
                                    )}
                                </div>
                                <button
                                    onClick={() => (enabled ? disable(char) : enable(char))}
                                    aria-label={enabled ? `关闭 ${char.name} 的到访` : `开启 ${char.name} 的到访`}
                                    className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                                        enabled ? 'bg-rose-300' : 'bg-slate-200'
                                    }`}
                                >
                                    <span
                                        className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                                            enabled ? 'translate-x-5' : ''
                                        }`}
                                    />
                                </button>
                            </div>

                            {enabled && (
                                <>
                                    <div className="flex flex-wrap gap-1.5 mt-2.5">
                                        {COLLECTION_VISIT_INTERVAL_OPTIONS.map((opt) => (
                                            <button
                                                key={opt}
                                                onClick={() => changeInterval(char, opt)}
                                                className={`text-[10.5px] rounded-full px-2.5 py-1 font-semibold ${
                                                    interval === opt
                                                        ? 'bg-rose-300 text-white'
                                                        : 'bg-slate-100 text-slate-500'
                                                }`}
                                            >
                                                {fmtOption(opt)}
                                            </button>
                                        ))}
                                    </div>
                                    <button
                                        onClick={() => setPickFor(char)}
                                        className="mt-2.5 text-[11px] text-rose-400 font-semibold active:opacity-70"
                                    >
                                        让 ta 现在去逛一次
                                    </button>
                                </>
                            )}
                        </div>
                    );
                })}

                <CollectionVisitApiPanel chatApi={chatApi} addToast={addToast} />
            </div>

            <ActionSheet
                open={!!pickFor}
                title={pickFor ? `让 ${pickFor.name} 现在去哪个分馆？` : ''}
                actions={[
                    { label: '随便逛逛', onClick: () => go() },
                    ...COLLECTION_WINGS.map((w) => ({
                        label: `${w.name}`,
                        onClick: () => go(w.id),
                    })),
                ]}
                onClose={() => setPickFor(null)}
            />
        </div>
    );
};

/**
 * 副 API 面板 + 调用记录。
 *
 * 比彼方那份（VRWorldApp.tsx:3382 VRApiSettings）简化：不做预设列表和连通性测试。
 * 逛馆是低频后台行为，配一次就不动了；真出问题看下面的调用记录比点「测试」更直接
 * —— 记录里有真实的失败原因和耗时，测试只能告诉你此刻通不通。
 */
const CollectionVisitApiPanel: React.FC<{
    chatApi: APIConfig;
    addToast?: (msg: string, type?: any) => void;
}> = ({ chatApi, addToast }) => {
    const [api, setApi] = useState<APIConfig | null>(null);
    const [log, setLog] = useState<CollectionVisitApiCall[]>([]);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        setApi(getCollectionVisitApi());
        setLog(getCollectionVisitApiLog());
        const h = () => setLog(getCollectionVisitApiLog());
        window.addEventListener('collection-visit-api-log', h);
        return () => window.removeEventListener('collection-visit-api-log', h);
    }, []);

    const follow = !api?.baseUrl;
    const effective = follow ? chatApi : api!;
    const host = (u?: string) => {
        try {
            return u ? new URL(u).host : '—';
        } catch {
            return u || '—';
        }
    };

    const useChatDefault = () => {
        setCollectionVisitApi(null);
        setApi(null);
        addToast?.('逛馆改为跟随聊天默认', 'success');
    };

    const useSeparate = (cfg: APIConfig) => {
        setCollectionVisitApi(cfg);
        setApi(cfg);
        addToast?.('已为逛馆单独设置 API', 'success');
    };

    const okCount = log.filter((l) => l.ok).length;

    return (
        <div className="rounded-2xl bg-white border border-slate-200/80 shadow-sm overflow-hidden">
            <button
                onClick={() => setOpen((v) => !v)}
                className="w-full flex items-center justify-between px-3.5 py-3 active:opacity-70"
            >
                <div className="text-left">
                    <div className="text-[12px] font-bold text-slate-600">逛馆用的 API</div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                        {follow ? '跟随聊天默认' : '已单独设置'} · {host(effective?.baseUrl)}
                    </div>
                </div>
                <span className="text-[10px] text-slate-400">{open ? '收起' : '展开'}</span>
            </button>

            {open && (
                <div className="px-3.5 pb-3.5 space-y-3 border-t border-slate-100 pt-3">
                    <p className="text-[10.5px] text-slate-400 leading-relaxed">
                        角色自己来逛的时候要花一次调用。单独配一个 API 的好处是不跟你正在聊的对话抢配额，
                        半夜触发出问题也一眼能看出是哪条线。
                    </p>

                    <div className="flex gap-2">
                        <button
                            onClick={useChatDefault}
                            className={`flex-1 text-[11px] font-semibold rounded-xl py-2 ${
                                follow ? 'bg-rose-300 text-white' : 'bg-slate-100 text-slate-500'
                            }`}
                        >
                            跟随聊天默认
                        </button>
                        <button
                            onClick={() => useSeparate({ ...chatApi })}
                            className={`flex-1 text-[11px] font-semibold rounded-xl py-2 ${
                                !follow ? 'bg-rose-300 text-white' : 'bg-slate-100 text-slate-500'
                            }`}
                        >
                            单独设置
                        </button>
                    </div>

                    {!follow && (
                        <div className="space-y-2">
                            <label className="block">
                                <span className="text-[10px] text-slate-400">Base URL</span>
                                <input
                                    value={api?.baseUrl || ''}
                                    onChange={(e) => useSeparate({ ...(api as APIConfig), baseUrl: e.target.value })}
                                    className="w-full text-[11px] rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-2 mt-1"
                                    placeholder="https://…/v1"
                                />
                            </label>
                            <label className="block">
                                <span className="text-[10px] text-slate-400">API Key</span>
                                <input
                                    type="password"
                                    value={api?.apiKey || ''}
                                    onChange={(e) => useSeparate({ ...(api as APIConfig), apiKey: e.target.value })}
                                    className="w-full text-[11px] rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-2 mt-1"
                                    placeholder="sk-…"
                                />
                            </label>
                            <label className="block">
                                <span className="text-[10px] text-slate-400">模型</span>
                                <input
                                    value={api?.model || ''}
                                    onChange={(e) => useSeparate({ ...(api as APIConfig), model: e.target.value })}
                                    className="w-full text-[11px] rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-2 mt-1"
                                    placeholder="模型名"
                                />
                            </label>
                        </div>
                    )}

                    <div>
                        <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[10.5px] font-semibold text-slate-500">
                                调用记录 {log.length > 0 && `（${okCount}/${log.length} 成功）`}
                            </span>
                            {log.length > 0 && (
                                <button
                                    onClick={() => {
                                        clearCollectionVisitApiLog();
                                        setLog([]);
                                    }}
                                    className="text-[10px] text-slate-400 active:opacity-60"
                                >
                                    清空
                                </button>
                            )}
                        </div>
                        {log.length === 0 ? (
                            <p className="text-[10px] text-slate-300 py-2">还没有记录。</p>
                        ) : (
                            <div className="space-y-1">
                                {log.slice().reverse().map((l, i) => (
                                    <div
                                        key={i}
                                        className="text-[10px] rounded-lg bg-slate-50 px-2 py-1.5 flex items-start gap-1.5"
                                    >
                                        <span className={l.ok ? 'text-emerald-500' : 'text-rose-500'}>
                                            {l.ok ? '✓' : '✕'}
                                        </span>
                                        <div className="flex-1 min-w-0">
                                            <div className="text-slate-500">
                                                {fmtTime(l.ts)} · {l.charName || '—'} · {l.wing || '—'}
                                                {l.ms > 0 && ` · ${(l.ms / 1000).toFixed(1)}s`}
                                            </div>
                                            {l.error && (
                                                <div className="text-rose-400 break-all mt-0.5">{l.error}</div>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default CollectionVisitSettings;
