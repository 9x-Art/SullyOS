/**
 * 活人系统 · 最近发生了什么面板
 *
 * 展示角色的生活支线（lifeThreads）、承诺线（promises）、今日状态块（todayState）。
 * 数据以 char 为主键，读 CharacterProfile 顶层字段。
 * 生活支线/承诺可手动推进（如想手动看看进度），今日状态只读。
 */
import React, { useState } from 'react';
import { LifeThread, PromiseLine, PromiseStatus, TodayStateBlock } from '../../types';

interface Props {
    charId: string;
    lifeThreads: LifeThread[];
    promises: PromiseLine[];
    todayState?: TodayStateBlock;
    onLifeThreadsChange: (t: LifeThread[]) => void;
    onPromisesChange: (p: PromiseLine[]) => void;
    /** 手动「补充一次」：LLM 补提炼生活支线/承诺 + 刷新今日状态 */
    isRefreshing?: boolean;
    onRefresh?: () => void;
    /** 手动「清掉」今日状态块：数据被旧逻辑污染（比如长成了朋友的近况）时用，清掉后聊几句会重新长出来 */
    onClearTodayState?: () => void;
}

const STAGE_ORDER: LifeThread['stage'][] = ['萌芽', '进行中', '收尾', '结束'];

const STAGE_COLOR: Record<LifeThread['stage'], string> = {
    萌芽: 'text-sky-600 bg-sky-50 border-sky-200',
    进行中: 'text-indigo-600 bg-indigo-50 border-indigo-200',
    收尾: 'text-amber-600 bg-amber-50 border-amber-200',
    结束: 'text-slate-500 bg-slate-50 border-slate-200',
};

const STATUS_COLOR: Record<PromiseStatus, string> = {
    悬着: 'text-rose-500 bg-rose-50 border-rose-200',
    推进中: 'text-amber-600 bg-amber-50 border-amber-200',
    黄了: 'text-slate-500 bg-slate-50 border-slate-200',
    已兑现: 'text-emerald-600 bg-emerald-50 border-emerald-200',
};

const cardCls = 'bg-white rounded-3xl shadow-sm border border-slate-100 p-4';

/** 列表区块「展开/收起」折叠控件：超过 collapseAfter 条时，只显示前几条 + 展开按钮。 */
function CollapseList<T>({ items, collapseAfter = 3, renderItem }: {
    items: T[];
    collapseAfter?: number;
    renderItem: (item: T) => React.ReactNode;
}) {
    const [expanded, setExpanded] = useState(false);
    const collapsible = items.length > collapseAfter;
    const visible = collapsible && !expanded ? items.slice(0, collapseAfter) : items;

    return (
        <>
            <div className="space-y-2">{visible.map(renderItem)}</div>
            {collapsible && (
                <button onClick={() => setExpanded((v) => !v)} className="mt-2 w-full py-2 text-center text-xs font-semibold text-slate-400 bg-slate-50 rounded-full hover:text-slate-600 active:scale-[0.99] transition-all">
                    {expanded ? '收起' : `展开全部 (${items.length})`}
                </button>
            )}
        </>
    );
}

export default function RecentActivityPanel({ lifeThreads, promises, todayState, onLifeThreadsChange, onPromisesChange, isRefreshing, onRefresh, onClearTodayState }: Props) {
    const advanceThread = (id: string) => {
        onLifeThreadsChange(lifeThreads.map((t) => {
            if (t.id !== id) return t;
            const cur = STAGE_ORDER.indexOf(t.stage);
            const next = cur >= 0 && cur < STAGE_ORDER.length - 1 ? STAGE_ORDER[cur + 1] : '结束';
            return { ...t, stage: next, lastAdvancedAt: Date.now() };
        }));
    };

    const setPromiseStatus = (id: string, status: PromiseStatus) => {
        onPromisesChange(promises.map((p) => (p.id === id ? { ...p, status } : p)));
    };

    // #7 空态判断：今日状态/支线/承诺全空时，合并成一个居中空态，别三张重复的"没有"
    const hasState = !!todayState && (!!todayState.mood || !!todayState.occupation || !!todayState.towardYou || !!todayState.smallThing);
    const hasThreads = lifeThreads.length > 0;
    const hasPromises = promises.length > 0;
    const allEmpty = !hasState && !hasThreads && !hasPromises;

    return (
        <div className="space-y-4 animate-fade-in">
            {/* 手动「补充一次」：从最近对话补提炼生活支线/承诺 + 刷新今日状态 */}
            {onRefresh && (
                <div className="flex justify-end">
                    <button
                        onClick={onRefresh}
                        disabled={isRefreshing}
                        className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-primary bg-primary/5 border border-primary/15 rounded-full hover:bg-primary/10 active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isRefreshing ? (
                            <>
                                <span className="w-3.5 h-3.5 border-2 border-primary border-t-transparent rounded-full animate-spin"></span>
                                补充中…
                            </>
                        ) : (
                            <>
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M21 12a9 9 0 1 1-2.64-6.36M21 3v6h-6" />
                                </svg>
                                补充一次
                            </>
                        )}
                    </button>
                </div>
            )}

            {/* #7 全空 → 一个居中空态（月亮 SVG + 一句人话） */}
            {allEmpty ? (
                <div className={`${cardCls} py-12 flex flex-col items-center justify-center text-center`}>
                    <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-violet-300 mb-3">
                        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
                    </svg>
                    <div className="text-sm text-slate-400">他的今天还没开始。聊几句，系统会自己长出来。</div>
                </div>
            ) : (
                <>
            {/* #8 今日状态：一行状态条「今天的他：有点闷 · 在赶方案」，取 mood + occupation 一行说完 */}
            <div className={`${cardCls} p-3`}>
                {todayState && (todayState.mood || todayState.occupation) ? (
                    <>
                        <div className="flex items-center gap-2 text-sm">
                            <span className="text-slate-500 whitespace-nowrap">今天的他</span>
                            <span className="font-medium text-slate-700 flex-1 min-w-0">
                                {[todayState.mood, todayState.occupation].filter(Boolean).join(' · ')}
                            </span>
                            {onClearTodayState && (
                                <button
                                    onClick={onClearTodayState}
                                    title="清掉今天的状态，聊几句会重新长出来（旧数据被污染时用）"
                                    className="shrink-0 flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-slate-400 bg-slate-50 rounded-full hover:text-rose-400 hover:bg-rose-50 active:scale-95 transition-all"
                                >
                                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
                                    </svg>
                                    清掉
                                </button>
                            )}
                        </div>
                        {todayState.smallThing && (
                            <div className="text-[11px] text-primary mt-1.5">想跟你说：{todayState.smallThing}</div>
                        )}
                    </>
                ) : (
                    <div className="text-slate-400 text-xs">今天的他还没开始。聊几句，系统会自己长出来。</div>
                )}
            </div>

            {/* 生活支线 */}
            <div className={cardCls}>
                <div className="text-sm font-semibold text-slate-700 mb-2">他最近在忙</div>
                {lifeThreads.length === 0 ? (
                    <div className="text-slate-400 text-xs">还没有生活支线。</div>
                ) : (
                    <CollapseList items={lifeThreads} renderItem={(t) => (
                        <div key={t.id} className="border border-slate-100 rounded-2xl p-3">
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-medium text-slate-800">{t.title}</span>
                                <span className={`text-[10px] px-2 py-0.5 rounded-full border ${STAGE_COLOR[t.stage]}`}>{t.stage}</span>
                            </div>
                            {t.attitude && <div className="text-xs text-slate-500 mt-1">态度：{t.attitude}</div>}
                            {t.impact && <div className="text-xs text-slate-400 mt-0.5">{t.impact}</div>}
                            {t.resolution && <div className="text-xs text-slate-400 mt-0.5">怎么收尾：{t.resolution}</div>}
                            {t.stage !== '结束' && (
                                <button onClick={() => advanceThread(t.id)} className="mt-2 text-[11px] px-3 py-1 bg-slate-100 rounded-full text-slate-500 hover:bg-slate-200 active:scale-95 transition-transform">推进一格</button>
                            )}
                        </div>
                    )} />
                )}
            </div>

            {/* 承诺线 */}
            <div className={cardCls}>
                <div className="text-sm font-semibold text-slate-700 mb-2">还悬着的约定</div>
                {promises.length === 0 ? (
                    <div className="text-slate-400 text-xs">还没有承诺线。</div>
                ) : (
                    <CollapseList items={promises} renderItem={(p) => (
                        <div key={p.id} className="border border-slate-100 rounded-2xl p-3">
                            <div className="flex items-center justify-between">
                                <span className="text-sm text-slate-800">{p.title}</span>
                                <span className={`text-[10px] px-2 py-0.5 rounded-full border ${STATUS_COLOR[p.status]}`}>{p.status}</span>
                            </div>
                            <div className="text-[11px] text-slate-400 mt-1">
                                {p.raisedBy === 'char' ? '他自己提的' : '用户提的'}
                                {p.reason ? ` · 没成原因：${p.reason}` : ''}
                            </div>
                            {p.status !== '已兑现' && p.status !== '黄了' && (
                                <div className="mt-2 flex gap-1.5">
                                    <button onClick={() => setPromiseStatus(p.id, '推进中')} className="text-[11px] px-2.5 py-1 bg-amber-50 text-amber-600 rounded-full">推进中</button>
                                    <button onClick={() => setPromiseStatus(p.id, '已兑现')} className="text-[11px] px-2.5 py-1 bg-emerald-50 text-emerald-600 rounded-full">已兑现</button>
                                    <button onClick={() => setPromiseStatus(p.id, '黄了')} className="text-[11px] px-2.5 py-1 bg-slate-100 text-slate-500 rounded-full">黄了</button>
                                </div>
                            )}
                        </div>
                    )} />
                )}
            </div>
                </>
            )}
        </div>
    );
}
