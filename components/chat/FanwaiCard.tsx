/**
 * 聊天里的「拾光 · 番外」卡片 + 全文阅读弹层（2026-11-14）。
 *
 * 原来 MessageItem 里的 fanwai_card 只是纯展示：点不开全文，也读不到转发时带上的
 * 完整 content。这里把卡片抽成独立组件：
 *  - 只有番外卡片订阅 OSContext，消息列表其余气泡仍保持 React.memo 的重渲染边界；
 *  - 文字番外读全文、HTML 番外给完整可交互沙盒预览（缩略 iframe 仍不可点，避免抢点击）；
 *  - 转发出来的卡片本来就在拾光书架里 → 不重复显示收藏；万一来源不在书架，
 *    才给「收藏到拾光」按钮，并复用 addFanwaiStory 的落库结果反馈；
 *  - 多选 / 长按选择模式下不响应点击，避免误触。
 */
import React, { useEffect, useState } from 'react';
import { useOS } from '../../context/OSContext';
import type { FanwaiStory } from '../../types';
import { HTML_TYPE_LABELS } from '../../utils/fanwai/formatDetector';
import { createFanwaiStoryId } from '../../utils/fanwaiGenerator';

/** 转发卡的 metadata.fanwaiStory 形状（见 apps/FanwaiApp.tsx handleForward）。 */
export interface FanwaiCardStory {
    title?: string;
    summary?: string;
    charName?: string;
    style?: string;
    wordCount?: number;
    pov?: string;
    content?: string;
    format?: string;
    htmlType?: string;
}

interface Props {
    fw: FanwaiCardStory;
    /** m.content：转发时存的是标题，用作兜底 */
    fallbackTitle: string;
    /** m.charId：万一需要补收藏，用来填 FanwaiStory.charId */
    charId: string;
    selectionMode?: boolean;
}

const HTML_TYPES = ['phone', 'forum', 'statusbar', 'custom'];
const POVS = ['first', 'second', 'third'];

const CARD_SHELL = 'w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm select-none cursor-pointer active:opacity-90 transition-opacity';

const FanwaiCard: React.FC<Props> = ({ fw, fallbackTitle, charId, selectionMode = false }) => {
    const { addFanwaiStory, fanwaiStories, addToast } = useOS();
    const [open, setOpen] = useState(false);
    const [collected, setCollected] = useState(false);
    const [busy, setBusy] = useState(false);

    const title = (fw.title || fallbackTitle || '未命名番外').trim();
    const who = (fw.charName || '').trim();
    const summary = (fw.summary || '').trim();
    const content = fw.content || '';
    const isHtml = fw.format === 'html' && !!content;
    const htmlType = HTML_TYPES.includes(fw.htmlType || '') ? (fw.htmlType as FanwaiStory['htmlType']) : 'custom';
    const typeLabel = HTML_TYPE_LABELS[(htmlType || 'custom') as keyof typeof HTML_TYPE_LABELS] || '自定义';
    const alreadyInShelf = !!content && fanwaiStories.some(s => s.content === content);
    const canCollect = !!content && !alreadyInShelf && !collected;

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const openReader = () => { if (!selectionMode) setOpen(true); };
    const onCardKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openReader(); }
    };

    const handleCollect = async () => {
        if (!canCollect || busy) return;
        setBusy(true);
        const story: FanwaiStory = {
            id: createFanwaiStoryId(),
            charId,
            charName: who,
            style: fw.style || 'custom',
            wordCount: fw.wordCount || 0,
            pov: (POVS.includes(fw.pov || '') ? fw.pov : 'third') as FanwaiStory['pov'],
            worldSetting: '',
            content,
            createdAt: Date.now(),
            ...(isHtml ? { format: 'html' as const, htmlType } : {}),
        };
        try {
            const saved = await addFanwaiStory(story);
            if (saved) {
                setCollected(true);
                addToast('已收藏到拾光', 'success');
            }
        } finally {
            setBusy(false);
        }
    };

    const card = isHtml ? (
        <div className={CARD_SHELL} onClick={openReader} onKeyDown={onCardKeyDown} role="button" tabIndex={0} aria-label={`打开番外 ${title}`}>
            <div className="flex items-center justify-between px-3 py-1.5 bg-slate-800">
                <span className="text-[10px] font-semibold tracking-wide text-amber-200">拾光 · 番外（{typeLabel}）</span>
                <span className="text-[10px] text-slate-300">{who || ''}</span>
            </div>
            <iframe
                title={`${typeLabel} 番外缩略预览`}
                srcDoc={`<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:4px;background:#fff;font-family:-apple-system,'PingFang SC',sans-serif;}*{box-sizing:border-box}</style></head><body>${content}</body></html>`}
                sandbox={htmlType === 'custom' ? 'allow-same-origin allow-scripts' : 'allow-same-origin'}
                style={{ width: '100%', height: 220, border: 'none', background: '#fff', pointerEvents: 'none' }}
            />
            <div className="flex items-center gap-2 bg-slate-800 px-3 py-1.5">
                <span className="shrink-0 rounded-full bg-amber-300 px-2 py-0.5 text-[10px] font-semibold text-slate-800">HTML 预览</span>
                <span className="line-clamp-1 min-w-0 text-[11px] text-slate-200">{title}</span>
                <span className="ml-auto shrink-0 text-[10px] text-amber-200/80">点开看</span>
            </div>
        </div>
    ) : (
        <div className={CARD_SHELL} onClick={openReader} onKeyDown={onCardKeyDown} role="button" tabIndex={0} aria-label={`打开番外 ${title}`}>
            <div className="flex items-center gap-2.5 bg-gradient-to-br from-slate-800 via-slate-900 to-slate-800 px-3 py-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-300/15">
                    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4 text-amber-300">
                        <path d="M12 2 9.7 8.9 3 9.3l5.4 4.1L6.5 21 12 16.8 17.5 21l-1.9-7.6L21 9.3l-6.7-.4L12 2Z" />
                    </svg>
                </div>
                <div className="min-w-0 flex-1">
                    <h4 className="line-clamp-1 text-[14px] font-bold text-amber-100" title={title}>{title}</h4>
                    <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-300">
                        {fw.wordCount ? <span>{fw.wordCount} 字</span> : null}
                        {who ? <span className="max-w-[5rem] truncate" title={`${who} 的番外`}>{who}</span> : null}
                    </div>
                </div>
            </div>
            <div className="flex items-center gap-2 border-t border-slate-100 bg-white px-3 py-2">
                <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">拾光·番外</span>
                <p className="line-clamp-2 min-w-0 text-[11px] leading-snug text-slate-600">{summary || '暂无摘要'}</p>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 px-3 py-1.5">
                <span className="text-[10px] text-slate-400">点开读全文</span>
                <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-3 w-3 text-slate-400">
                    <path d="M9 18l6-6-6-6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
            </div>
        </div>
    );

    return (
        <>
            {card}
            {open && (
                <div className="fixed inset-0 z-[9999] flex flex-col bg-[#FDF8F0] font-sans" role="dialog" aria-modal="true" aria-label={title}>
                    <div className="shrink-0 flex items-center justify-between border-b border-[#F0E4D2] bg-white/70 px-4 py-3" style={{ paddingTop: 'max(0.75rem, var(--safe-top, 0px))' }}>
                        <button onClick={() => setOpen(false)} className="rounded-full px-2 py-1 text-[12px] font-bold text-[#8A7A6C] active:scale-95">← 返回</button>
                        <span className="min-w-0 flex-1 truncate px-2 text-center text-sm font-bold text-[#4A3F35]">{title}</span>
                        <button onClick={() => setOpen(false)} aria-label="关闭" className="rounded-full px-2 py-1 text-[13px] text-[#8A7A6C] active:scale-95">✕</button>
                    </div>

                    <div className="flex-1 overflow-y-auto px-4 pb-8 no-scrollbar">
                        <div className="mx-auto mt-4 max-w-md">
                            <p className="text-center text-[11px] text-[#B5A89A]">
                                {who || '番外'} · {fw.style || '番外'}{fw.wordCount ? ` · 约${fw.wordCount}字` : ''}
                            </p>
                            {isHtml ? (
                                <iframe
                                    title={`${typeLabel} 番外全文`}
                                    srcDoc={`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;padding:0;background:#F5F7FB;font-family:-apple-system,'PingFang SC',sans-serif;}*{box-sizing:border-box}body{min-height:100vh;padding:0;}</style></head><body>${content}</body></html>`}
                                    sandbox={htmlType === 'custom' ? 'allow-same-origin allow-scripts' : 'allow-same-origin'}
                                    className="mt-4 w-full rounded-2xl border border-[#F0E4D2] bg-white"
                                    style={{ minHeight: '70vh' }}
                                />
                            ) : (
                                <article className="mt-4 whitespace-pre-wrap text-[14px] leading-[1.9] text-[#4A3F35]">
                                    {content || '（这篇番外没有正文）'}
                                </article>
                            )}
                        </div>
                    </div>

                    <div className="shrink-0 border-t border-[#F0E4D2] bg-white/80 px-4 pt-3" style={{ paddingBottom: 'max(1rem, var(--safe-bottom, 0px))' }}>
                        <div className="mx-auto flex max-w-lg gap-3">
                            {canCollect && (
                                <button
                                    onClick={handleCollect}
                                    disabled={busy}
                                    className="flex-1 rounded-2xl bg-gradient-to-r from-[#F0A93B] via-[#E8845A] to-[#C96F8A] py-3.5 text-sm font-bold text-white shadow-md shadow-[#E8845A]/30 active:scale-[0.98] disabled:opacity-60"
                                >
                                    {busy ? '收藏中…' : '收藏到拾光'}
                                </button>
                            )}
                            <button
                                onClick={() => setOpen(false)}
                                className={`${canCollect ? 'px-5' : 'flex-1'} rounded-2xl border border-[#F0E4D2] bg-white py-3.5 text-sm font-bold text-[#8A7A6C] active:scale-[0.98]`}
                            >
                                {canCollect ? '关闭' : '已在拾光 · 关闭'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
};

export default FanwaiCard;
