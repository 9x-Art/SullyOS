/**
 * 情侣空间面板——从聊天加号面板进的全屏 overlay（不做独立 App）。
 *
 * 设计语言：手账纸纹 + 和纸胶带 + 衬线标题（components/handbook 原语复用），
 * 与聊天里的邀请卡 / 结果卡同源的奶油粉配色。
 *
 * 排版（2026-11-06 重排）：
 *  - 之前 5 个模块全堆在一个长页面，信息压在一起。现在顶部常驻「天数 hero + 心意摘要」，
 *    下面拆成 日子 / 纸条 / 礼物 / 档案 四段，每屏只呈现一类内容。
 *  - 统一 28px 区块距、区块标题分隔线、rounded-2xl、最小字号 10~11px；
 *    去掉瓷砖/便签的 rotate 倾斜（密集网格里文字发虚、边缘参差）。
 *  - 操作按钮一律收进区块标题行，内容网格只放内容。
 */

import React, { useState, useEffect, useCallback } from 'react';
import { X, Plus, Trash, Sparkle, Check } from '@phosphor-icons/react';
import type { CharacterProfile, CoupleSpace, CplCountdown, CplGift } from '../../types';
import { PAPER_TONES, PAPERS, SERIF_STACK, WashiTape } from '../handbook/paper';
import { HeartSticker, BowSticker, PaperClip } from '../handbook/stickers';
import { getCoupleSpace, saveCoupleSpace } from '../../utils/coupleSpace';
import { getRelationIntent, intentExpired, DIRECTION_LABEL, type RelationIntentData } from '../../utils/relationIntent';
import { putImageBlob, getBlobForRef } from '../../utils/blobRef';
import { proposeCountdowns, extractPrefs, type CplCountdownProposal } from '../../utils/coupleSpaceAi';
import type { APIConfig } from '../../types';

/** blobRef → 本地 objectURL 的照片（加载失败隐藏）。 */
const BlobPhoto: React.FC<{ refId: string; className?: string }> = ({ refId, className }) => {
    const [url, setUrl] = useState('');
    useEffect(() => {
        let alive = true; let objectUrl = '';
        getBlobForRef(refId).then((blob) => {
            if (alive && blob) { objectUrl = URL.createObjectURL(blob); setUrl(objectUrl); }
        }).catch(() => { /* noop */ });
        return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
    }, [refId]);
    if (!url) return null;
    return <img src={url} className={className} alt="" />;
};

const uid = (p: string) => `${p}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
const dayMs = 86_400_000;

function nextOccurrence(dateKey: string, recurring: 'annual' | 'once' | undefined, now = new Date()): { date: Date; passed: boolean } {
    const [y, m, d] = dateKey.split('-').map(Number);
    if (recurring === 'annual') {
        let target = new Date(y, m - 1, d);
        if (target.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) {
            target = new Date(now.getFullYear() + 1, m - 1, d);
        }
        return { date: target, passed: false };
    }
    const target = new Date(y, m - 1, d);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return { date: target, passed: target.getTime() < today.getTime() };
}

const daysLeft = (date: Date) => Math.round((date.getTime() - new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime()) / dayMs);

const CARRIED_LABELS: Record<CplGift['carried'], string> = {
    on_person: '随身带着', stored: '收好了', displayed: '摆出来看',
};

const PACE_TEXT = ['暂时不想推进', '保持陪伴就好', '可以轻微试探', '可以明确表达心意', '想推动关系进入新阶段'];

/** 分段导航：一次只看一类内容，避免长页面把模块全压在一起。 */
const TABS = [
    { key: 'days', label: '日子' },
    { key: 'notes', label: '纸条' },
    { key: 'gifts', label: '礼物' },
    { key: 'profile', label: '档案' },
] as const;
type TabKey = typeof TABS[number]['key'];

const ACTION_BTN = 'flex items-center gap-1 text-[11px] px-2.5 py-1.5 rounded-full bg-white/80 border active:scale-95 transition disabled:opacity-50';

/** 统一区块头：小图标 + 衬线标题 + 可选说明 + 右侧操作区 + 细分隔线。 */
const SectionHead: React.FC<{
    icon: React.ReactNode;
    title: string;
    hint?: string;
    actions?: React.ReactNode;
}> = ({ icon, title, hint, actions }) => (
    <div className="flex items-center justify-between gap-2 pb-2.5 mb-3" style={{ borderBottom: '1px solid rgba(242,157,176,.28)' }}>
        <div className="flex items-center gap-1.5 min-w-0">
            {icon}
            <span className="text-[14px] font-medium shrink-0" style={{ ...SERIF_STACK, color: PAPER_TONES.ink }}>{title}</span>
            {hint && <span className="text-[10px] truncate" style={{ color: PAPER_TONES.inkFaint }}>· {hint}</span>}
        </div>
        {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
    </div>
);

/** 统一空态。 */
const EmptyHint: React.FC<{ text: string }> = ({ text }) => (
    <div className="rounded-2xl border-2 border-dashed px-4 py-6 text-center" style={{ borderColor: 'rgba(168,146,163,.4)' }}>
        <p className="text-[12px] leading-relaxed" style={{ color: PAPER_TONES.inkFaint }}>{text}</p>
    </div>
);

/** TA 的心意（内驱力·关系意向）：默认折成一行摘要，点开才展开全文。 */
const HeartIntentCard: React.FC<{ ri: RelationIntentData | null; charName: string }> = ({ ri, charName }) => {
    const [peeking, setPeeking] = useState(false);
    const [expanded, setExpanded] = useState(false);
    const pace = ri?.intent.pace ?? null;
    const dir = ri?.intent.direction ? DIRECTION_LABEL[ri.intent.direction as keyof typeof DIRECTION_LABEL] : '';
    const summary = ri ? (dir || '还没想好方向') : '还没写下心事';

    return (
        <div className="relative mt-4 rounded-2xl overflow-hidden" style={{ background: PAPERS.cream.bg, border: '1px solid rgba(220,199,213,.5)' }}>
            <button onClick={() => setExpanded(!expanded)} className="w-full flex items-center gap-2 px-4 py-3 text-left active:scale-[.99] transition">
                <HeartSticker size={14} color={PAPER_TONES.accentBlush} />
                <span className="text-[13px] font-medium shrink-0" style={{ ...SERIF_STACK, color: PAPER_TONES.ink }}>TA 的心意</span>
                <span className="text-[11px] flex-1 truncate" style={{ color: PAPER_TONES.inkSoft }}>
                    {summary}{pace ? ` · 节奏 ${pace}/5` : ''}
                </span>
                <span className="text-[11px] shrink-0" style={{ color: PAPER_TONES.inkFaint }}>{expanded ? '收起' : '展开'}</span>
            </button>

            {expanded && (
                <div className="px-4 pb-4">
                    {!ri ? (
                        <p className="text-[12px] leading-relaxed py-2" style={{ color: PAPER_TONES.inkFaint }}>
                            {charName} 最近还没写下心事——多聊几句，TA 的内驱力会重新亮起来。
                        </p>
                    ) : (
                        <>
                            {ri.currentReading?.trim() && (
                                <p className="text-[12px] leading-relaxed px-3 py-2.5 rounded-xl" style={{ background: 'rgba(255,255,255,.75)', color: PAPER_TONES.ink }}>
                                    「{ri.currentReading.trim()}」
                                </p>
                            )}
                            <div className="mt-2.5 flex items-center justify-between px-3 py-2.5 rounded-xl" style={{ background: 'rgba(251,184,200,.28)' }}>
                                <div>
                                    <p className="text-[10px]" style={{ color: PAPER_TONES.inkSoft }}>想走的方向</p>
                                    <p className="text-[14px] font-medium" style={{ ...SERIF_STACK, color: '#72243E' }}>{dir || '还没想好'}</p>
                                </div>
                                <div className="text-right">
                                    <p className="text-[10px]" style={{ color: PAPER_TONES.inkSoft }}>节奏</p>
                                    <div className="flex gap-0.5 mt-0.5">
                                        {[1, 2, 3, 4, 5].map((n) => (
                                            <span key={n} className="text-[13px]" style={{ opacity: pace && n <= pace ? 1 : 0.22 }}>💗</span>
                                        ))}
                                    </div>
                                    <p className="text-[10px] mt-0.5" style={{ color: PAPER_TONES.inkSoft }}>{pace ? PACE_TEXT[pace - 1] : '——'}</p>
                                </div>
                            </div>
                            {ri.intent.avoid?.trim() && (
                                <p className="mt-2 px-3 py-1.5 rounded-xl text-[11px] leading-relaxed" style={{ background: 'rgba(245,226,149,.3)', color: '#5a4818' }}>
                                    <span className="font-medium">最近别：</span>{ri.intent.avoid.trim()}
                                </p>
                            )}
                            {(ri.intent.nextAction?.trim() || ri.intent.requiredSignal?.trim()) && (
                                <button onClick={() => setPeeking(!peeking)} className="mt-2.5 w-full text-left rounded-xl overflow-hidden active:scale-[.99] transition" style={{ border: '1px dashed rgba(122,90,114,.45)' }}>
                                    <div className="px-3 py-2 flex items-center justify-between" style={{ background: 'rgba(214,200,232,.3)' }}>
                                        <span className="text-[11px] font-medium" style={{ color: PAPER_TONES.inkSoft }}>{peeking ? '偷看到了 TA 的心里话' : `${charName} 心里还盘算着点什么`}</span>
                                        <span className="text-[10px]" style={{ color: PAPER_TONES.inkFaint }}>{peeking ? '收起' : '偷看一下'}</span>
                                    </div>
                                    {peeking && (
                                        <div className="px-3 py-2.5 space-y-1.5" style={{ background: 'rgba(255,255,255,.7)' }}>
                                            {ri.intent.nextAction?.trim() && (
                                                <p className="text-[12px] leading-relaxed" style={{ color: PAPER_TONES.ink }}><span className="font-medium" style={{ color: '#534AB7' }}>下一步：</span>{ri.intent.nextAction.trim()}</p>
                                            )}
                                            {ri.intent.requiredSignal?.trim() && (
                                                <p className="text-[12px] leading-relaxed" style={{ color: PAPER_TONES.ink }}><span className="font-medium" style={{ color: '#185FA5' }}>在等的信号：</span>{ri.intent.requiredSignal.trim()}</p>
                                            )}
                                            <p className="text-[10px]" style={{ color: PAPER_TONES.inkFaint }}>（这是 TA 的心事，TA 自己还不知道被你看到啦）</p>
                                        </div>
                                    )}
                                </button>
                            )}
                        </>
                    )}
                </div>
            )}
        </div>
    );
};

interface CoupleSpacePanelProps {
    char: CharacterProfile;
    userName: string;
    apiConfig: APIConfig;
    onClose: () => void;
    addToast: (msg: string, kind?: 'success' | 'error' | 'info') => void;
}

const CoupleSpacePanel: React.FC<CoupleSpacePanelProps> = ({ char, userName, apiConfig, onClose, addToast }) => {
    const [space, setSpace] = useState<CoupleSpace | null>(null);
    const [tab, setTab] = useState<TabKey>('days');
    const [proposals, setProposals] = useState<CplCountdownProposal[] | null>(null);
    const [proposing, setProposing] = useState(false);
    const [prefProps, setPrefProps] = useState<{ char: string[]; user: string[] } | null>(null);
    const [extracting, setExtracting] = useState(false);
    // 新倒计时 / 新礼物 表单
    const [cdForm, setCdForm] = useState<{ title: string; date: string; recurring: 'annual' | 'once' } | null>(null);
    const [giftForm, setGiftForm] = useState<{ name: string; emoji: string; from: 'user' | 'char'; date: string; carried: CplGift['carried']; place: string; oftenSeen: boolean; note: string; photo: string; photoPreview: string } | null>(null);
    const [prefInput, setPrefInput] = useState<{ char: string; user: string }>({ char: '', user: '' });

    useEffect(() => {
        let alive = true;
        getCoupleSpace(char.id).then((s) => { if (alive) setSpace(s); });
        return () => { alive = false; };
    }, [char.id]);

    // 内驱力·关系意向（心事卡）。过期整块失效 → 显示「还没想好」。
    const [intent, setIntent] = useState<RelationIntentData | null>(null);
    useEffect(() => {
        const ri = getRelationIntent(char.id);
        setIntent(ri && !intentExpired(ri) ? ri : null);
    }, [char.id]);

    const persist = useCallback(async (next: CoupleSpace) => {
        setSpace(next);
        await saveCoupleSpace(next);
    }, []);

    if (!space) {
        return (
            <div className="fixed inset-0 z-[80] flex items-center justify-center" style={{ background: PAPER_TONES.paperWarm }}>
                <p className="text-[14px]" style={{ color: PAPER_TONES.inkSoft }}>翻开小空间…</p>
            </div>
        );
    }

    const daysTogether = space.establishedAt ? Math.floor((Date.now() - space.establishedAt) / dayMs) + 1 : 0;
    const estDate = space.establishedAt ? new Date(space.establishedAt) : null;
    const tabCount: Record<TabKey, number> = {
        days: space.countdowns.length,
        notes: space.whispers.length,
        gifts: space.gifts.length,
        profile: space.prefs.char.length + space.prefs.user.length,
    };

    // ── 动作 ──
    const addCountdown = () => {
        if (!cdForm?.title.trim() || !cdForm.date) { addToast('写个名字和日期嘛', 'error'); return; }
        const cd: CplCountdown = { id: uid('cd'), title: cdForm.title.trim(), targetDate: cdForm.date, recurring: cdForm.recurring, proposedBy: 'user', createdAt: Date.now() };
        void persist({ ...space, countdowns: [...space.countdowns, cd] });
        setCdForm(null);
        addToast('已贴上倒计时墙', 'success');
    };
    const acceptProposal = (p: CplCountdownProposal) => {
        const cd: CplCountdown = { id: uid('cd'), title: p.title, targetDate: p.date, recurring: p.recurring, proposedBy: 'char', createdAt: Date.now() };
        void persist({ ...space, countdowns: [...space.countdowns, cd] });
        setProposals((prev) => (prev ? prev.filter((x) => x !== p) : prev));
        addToast('TA 提议的日子已收录', 'success');
    };
    const runPropose = async () => {
        setProposing(true); setProposals(null);
        try {
            const list = await proposeCountdowns(char, apiConfig, userName);
            if (!list.length) addToast('你们的对话里还没出现过具体的日子，先手动建一个？', 'info');
            setProposals(list.length ? list : null);
        } catch (e) {
            addToast('TA 走神了：' + (e instanceof Error ? e.message : String(e)), 'error');
        } finally { setProposing(false); }
    };
    const addGift = () => {
        if (!giftForm?.name.trim()) { addToast('礼物的名字呢？', 'error'); return; }
        const g: CplGift = { id: uid('gf'), name: giftForm.name.trim(), from: giftForm.from, date: giftForm.date || undefined, carried: giftForm.carried, place: giftForm.place.trim() || undefined, oftenSeen: giftForm.oftenSeen, note: giftForm.note.trim() || undefined, emoji: giftForm.emoji.trim() || '🎁', photo: giftForm.photo || undefined, createdAt: Date.now() };
        void persist({ ...space, gifts: [...space.gifts, g] });
        setGiftForm(null);
        addToast('礼物已放上架子', 'success');
    };
    const pickGiftPhoto = async (file: File) => {
        if (!giftForm) return;
        try {
            const ref = await putImageBlob(file);
            setGiftForm({ ...giftForm, photo: ref, photoPreview: URL.createObjectURL(file) });
        } catch {
            addToast('照片存取失败，先用 emoji 代替吧', 'error');
        }
    };
    const removeGift = (id: string) => void persist({ ...space, gifts: space.gifts.filter((g) => g.id !== id) });
    const removeCountdown = (id: string) => void persist({ ...space, countdowns: space.countdowns.filter((c) => c.id !== id) });
    const addPref = (who: 'char' | 'user') => {
        const v = (who === 'char' ? prefInput.char : prefInput.user).trim();
        if (!v) return;
        void persist({ ...space, prefs: { ...space.prefs, [who]: [...space.prefs[who], v] } });
        setPrefInput((p) => ({ ...p, [who]: '' }));
    };
    const removePref = (who: 'char' | 'user', v: string) =>
        void persist({ ...space, prefs: { ...space.prefs, [who]: space.prefs[who].filter((x) => x !== v) } });
    const runExtract = async () => {
        setExtracting(true); setPrefProps(null);
        try {
            const r = await extractPrefs(char, apiConfig, userName);
            if (!r.char.length && !r.user.length) { addToast('你们最近没聊到什么喜好，先手动记一条？', 'info'); return; }
            setPrefProps(r);
        } catch (e) {
            addToast('整理失败：' + (e instanceof Error ? e.message : String(e)), 'error');
        } finally { setExtracting(false); }
    };

    const chip = (text: string, onRemove: () => void, tone: 'rose' | 'mint') => (
        <span key={text} className="inline-flex items-center gap-1 px-2 py-1 rounded-full text-[11px]" style={tone === 'rose' ? { background: 'rgba(251,184,200,.35)', color: '#6a2535' } : { background: 'rgba(191,225,207,.45)', color: '#264a36' }}>
            <span className="truncate max-w-[100px]">{text}</span>
            <button onClick={onRemove} className="opacity-50 hover:opacity-100 shrink-0"><X size={10} weight="bold" /></button>
        </span>
    );

    return (
        <div className="fixed inset-0 z-[80] overflow-y-auto" style={{ background: PAPERS.dot.bg, ...PAPERS.dot.style }}>
            {/* 顶栏 + 分段导航（一起吸顶） */}
            <div className="sticky top-0 z-10" style={{ background: 'rgba(255,248,251,.94)', backdropFilter: 'blur(8px)', borderBottom: '1px solid rgba(242,157,176,.25)' }}>
                <div className="max-w-md mx-auto px-4 pt-3 pb-2 flex items-center justify-between">
                    <div className="flex items-center gap-2 min-w-0">
                        <HeartSticker size={18} color={PAPER_TONES.accentBlush} sparkle />
                        <span style={{ ...SERIF_STACK, color: PAPER_TONES.ink }} className="text-[17px] font-medium shrink-0">情侣空间</span>
                        <span className="text-[11px] truncate" style={{ color: PAPER_TONES.inkSoft }}>· 和 {char.name}</span>
                    </div>
                    <button onClick={onClose} className="p-2 rounded-full active:scale-90 transition shrink-0" style={{ color: PAPER_TONES.inkSoft }}><X size={18} /></button>
                </div>
                <div className="max-w-md mx-auto px-4 pb-2.5">
                    <div className="flex gap-1 p-1 rounded-full" style={{ background: 'rgba(255,255,255,.75)', border: '1px solid rgba(242,157,176,.25)' }}>
                        {TABS.map((t) => (
                            <button key={t.key} onClick={() => setTab(t.key)}
                                className="flex-1 py-1.5 rounded-full text-[12px] transition active:scale-95"
                                style={{
                                    background: tab === t.key ? '#f29db0' : 'transparent',
                                    color: tab === t.key ? '#fff' : PAPER_TONES.inkSoft,
                                    fontWeight: tab === t.key ? 500 : 400,
                                }}>
                                {t.label}{tabCount[t.key] > 0 ? ` ${tabCount[t.key]}` : ''}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            <div className="max-w-md mx-auto px-4 pb-24">

                {/* 天数 hero（常驻，压缩掉装饰文案与散落贴纸） */}
                <div className="relative mt-5 rounded-2xl px-6 pt-7 pb-5 text-center" style={{ background: PAPERS.rose.bg, ...PAPERS.rose.style, border: '1px solid rgba(242,157,176,.35)' }}>
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2"><WashiTape color="rose" pattern="heart" rotate={-3}><span className="text-[10px] px-2">OUR SPACE ♡</span></WashiTape></div>
                    <p className="text-[11px] tracking-widest" style={{ color: PAPER_TONES.inkSoft, ...SERIF_STACK }}>我们在一起</p>
                    <p className="mt-0.5" style={{ ...SERIF_STACK, color: PAPER_TONES.ink }}>
                        <span className="text-[38px] font-medium">{daysTogether}</span>
                        <span className="text-[15px] ml-1">天</span>
                    </p>
                    {estDate && <p className="mt-1 text-[11px]" style={{ color: PAPER_TONES.inkFaint }}>自 {estDate.getFullYear()} 年 {estDate.getMonth() + 1} 月 {estDate.getDate()} 日</p>}
                </div>

                {/* TA 的心意（常驻，默认折成一行） */}
                <HeartIntentCard ri={intent} charName={char.name} />

                {/* ── 分段 1：日子 ── */}
                {tab === 'days' && (
                    <div className="mt-7">
                        <SectionHead
                            icon={<BowSticker size={16} color={PAPER_TONES.accentRose} />}
                            title="倒计时"
                            hint={`${space.countdowns.length} 个日子`}
                            actions={<>
                                <button onClick={() => setCdForm(cdForm ? null : { title: '', date: '', recurring: 'annual' })}
                                    className={ACTION_BTN} style={{ color: PAPER_TONES.inkSoft, borderColor: 'rgba(242,157,176,.4)' }}>
                                    <Plus size={12} /> 手动建
                                </button>
                                <button onClick={() => void runPropose()} disabled={proposing}
                                    className={ACTION_BTN} style={{ color: PAPER_TONES.inkSoft, borderColor: 'rgba(214,200,232,.65)' }}>
                                    <Sparkle size={12} className="text-violet-400" /> {proposing ? '正在想…' : '让 TA 提议'}
                                </button>
                            </>}
                        />
                        {cdForm && (
                            <div className="mb-3 rounded-2xl p-3 bg-white/85 border border-rose-100">
                                <input value={cdForm.title} onChange={(e) => setCdForm({ ...cdForm, title: e.target.value })} placeholder="名字（如：TA 的生日 / 一周年）" className="w-full px-3 py-2 rounded-xl border border-rose-100 bg-white text-[13px] outline-none focus:border-rose-300" />
                                <div className="mt-2 flex gap-2 items-center">
                                    <input type="date" value={cdForm.date} onChange={(e) => setCdForm({ ...cdForm, date: e.target.value })} className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-rose-100 bg-white text-[13px] outline-none" />
                                    <button onClick={() => setCdForm({ ...cdForm, recurring: cdForm.recurring === 'annual' ? 'once' : 'annual' })}
                                        className={`px-2.5 py-1.5 rounded-full text-[11px] shrink-0 ${cdForm.recurring === 'annual' ? 'bg-rose-400 text-white' : 'bg-slate-100 text-slate-500'}`}>
                                        {cdForm.recurring === 'annual' ? '每年循环' : '一次性'}
                                    </button>
                                </div>
                                <button onClick={addCountdown} className="mt-2 w-full py-2 rounded-xl bg-rose-400 text-white text-[13px] font-medium active:scale-95 transition">贴上墙</button>
                            </div>
                        )}
                        <div className="grid grid-cols-2 gap-3">
                            {space.countdowns.map((cd, i) => {
                                const { date, passed } = nextOccurrence(cd.targetDate, cd.recurring);
                                const left = daysLeft(date);
                                return (
                                    <div key={cd.id} className="relative rounded-2xl px-4 pt-4 pb-3" style={{ background: i % 2 ? PAPERS.sky.bg : PAPERS.rose.bg, border: '1px solid rgba(242,157,176,.3)' }}>
                                        <button onClick={() => removeCountdown(cd.id)} className="absolute top-2 right-2 opacity-30 hover:opacity-80"><Trash size={11} /></button>
                                        <p className="text-[12px] truncate pr-4" style={{ color: PAPER_TONES.inkSoft }}>{cd.title}</p>
                                        <p className="mt-1" style={{ ...SERIF_STACK, color: passed ? PAPER_TONES.inkFaint : PAPER_TONES.ink }}>
                                            <span className="text-[22px] font-medium">{passed ? '已过' : left === 0 ? '就是今天' : `${left} 天`}</span>
                                        </p>
                                        <div className="mt-1 flex items-center gap-1.5">
                                            <span className="text-[10px] px-1.5 py-0.5 rounded" style={{ background: cd.proposedBy === 'char' ? 'rgba(214,200,232,.6)' : 'rgba(251,184,200,.45)', color: PAPER_TONES.inkSoft }}>
                                                {cd.proposedBy === 'char' ? `${char.name} 提议的` : '我建的'}
                                            </span>
                                            {cd.recurring === 'annual' && <span className="text-[10px]" style={{ color: PAPER_TONES.inkFaint }}>每年 ♡</span>}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        {space.countdowns.length === 0 && !proposals?.length && (
                            <div className="mt-3"><EmptyHint text={`墙上还没贴日子——手动建一个，或让 ${char.name} 从你们的对话里挑`} /></div>
                        )}
                        {proposals && proposals.length > 0 && (
                            <div className="mt-3 rounded-2xl p-3 bg-white/85 border border-violet-100">
                                <p className="text-[12px] mb-2" style={{ color: PAPER_TONES.inkSoft }}>{char.name} 的提议（点一条收录）：</p>
                                <div className="space-y-1.5">
                                    {proposals.map((p, i) => (
                                        <button key={i} onClick={() => acceptProposal(p)} className="w-full block px-3 py-2 rounded-xl bg-violet-50/70 hover:bg-violet-100/70 text-left active:scale-[.98] transition">
                                            <div className="flex items-center gap-2">
                                                <Check size={13} className="text-violet-500 shrink-0" />
                                                <span className="text-[13px] text-slate-700 flex-1 truncate">{p.title}</span>
                                                <span className="text-[11px] text-slate-400 shrink-0">{p.date}{p.recurring === 'annual' ? ' 每年' : ''}</span>
                                            </div>
                                            {(p.evidence || p.reason) && (
                                                <p className="mt-1 ml-5 text-[10px] leading-relaxed" style={{ color: PAPER_TONES.inkFaint }}>
                                                    {p.evidence ? `依据：${p.evidence}` : p.reason}
                                                </p>
                                            )}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* ── 分段 2：纸条 ── */}
                {tab === 'notes' && (
                    <div className="mt-7">
                        <SectionHead icon={<PaperClip size={16} color={PAPER_TONES.accentSilver} rotate={-14} />} title="悄悄话墙" hint="从加号面板塞纸条" />
                        {space.whispers.length === 0 && <EmptyHint text="墙上还空着——去聊天加号面板塞一张小纸条吧" />}
                        <div className="grid grid-cols-2 gap-3">
                            {space.whispers.slice().reverse().map((w) => (
                                <div key={w.id} className="relative rounded-2xl px-3.5 py-3 min-h-[92px]" style={{ background: w.from === 'char' ? '#ffe8ee' : PAPERS.mint.bg, border: '1px solid rgba(220,199,213,.5)' }}>
                                    <div className="absolute -top-1.5 left-1/2 -translate-x-1/2">
                                        <WashiTape color={w.from === 'char' ? 'rose' : 'mint'} pattern={w.from === 'char' ? 'heart' : 'dot'} rotate={-2}>
                                            <span className="text-[9px] px-1.5">{w.from === 'char' ? `${char.name} ♡` : '我 写 的'}</span>
                                        </WashiTape>
                                    </div>
                                    <p className="mt-2 text-[12px] leading-relaxed whitespace-pre-wrap" style={{ color: PAPER_TONES.ink }}>{w.text}</p>
                                    <p className="mt-1.5 text-[10px] text-right" style={{ color: PAPER_TONES.inkFaint }}>{new Date(w.createdAt).toLocaleDateString()}</p>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                {/* ── 分段 3：礼物 ── */}
                {tab === 'gifts' && (
                    <div className="mt-7">
                        <SectionHead
                            icon={<HeartSticker size={16} color={PAPER_TONES.accentBlush} />}
                            title="礼物架"
                            hint={`${space.gifts.length} 件`}
                            actions={<button onClick={() => setGiftForm(giftForm ? null : { name: '', emoji: '', from: 'char', date: '', carried: 'on_person', place: '', oftenSeen: false, note: '', photo: '', photoPreview: '' })}
                                className={ACTION_BTN} style={{ color: PAPER_TONES.inkSoft, borderColor: 'rgba(242,157,176,.4)' }}>
                                <Plus size={12} /> 记一件
                            </button>}
                        />
                        {giftForm && (
                            <div className="mb-3 rounded-2xl p-3 bg-white/85 border border-rose-100">
                                <div className="flex gap-2">
                                    {giftForm.photoPreview ? (
                                        <label className="relative w-14 h-14 rounded-xl overflow-hidden border border-rose-200 cursor-pointer shrink-0" title="点按换照片">
                                            <img src={giftForm.photoPreview} className="w-full h-full object-cover" alt="" />
                                            <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickGiftPhoto(f); }} />
                                        </label>
                                    ) : (
                                        <label className="w-14 h-14 rounded-xl border border-dashed border-rose-200 flex items-center justify-center cursor-pointer shrink-0 text-[10px]" style={{ color: PAPER_TONES.inkFaint }}>
                                            {'📷 照片'}
                                            <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void pickGiftPhoto(f); }} />
                                        </label>
                                    )}
                                    <input value={giftForm.emoji} onChange={(e) => setGiftForm({ ...giftForm, emoji: e.target.value })} placeholder="🧣" className="w-12 min-w-0 px-2 py-2 rounded-xl border border-rose-100 bg-white text-center text-[16px] outline-none" />
                                    <input value={giftForm.name} onChange={(e) => setGiftForm({ ...giftForm, name: e.target.value })} placeholder="礼物名字" className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-rose-100 bg-white text-[13px] outline-none focus:border-rose-300" />
                                </div>
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                    {(['char', 'user'] as const).map((f) => (
                                        <button key={f} onClick={() => setGiftForm({ ...giftForm, from: f })} className={`px-2.5 py-1 rounded-full text-[11px] ${giftForm.from === f ? 'bg-rose-400 text-white' : 'bg-slate-100 text-slate-500'}`}>{f === 'char' ? `${char.name} 送我的` : '我送 TA 的'}</button>
                                    ))}
                                    {(['on_person', 'stored', 'displayed'] as const).map((c) => (
                                        <button key={c} onClick={() => setGiftForm({ ...giftForm, carried: c })} className={`px-2.5 py-1 rounded-full text-[11px] ${giftForm.carried === c ? 'bg-violet-400 text-white' : 'bg-slate-100 text-slate-500'}`}>{CARRIED_LABELS[c]}</button>
                                    ))}
                                </div>
                                {giftForm.carried !== 'on_person' && (
                                    <input value={giftForm.place} onChange={(e) => setGiftForm({ ...giftForm, place: e.target.value })} placeholder={giftForm.carried === 'stored' ? '收在哪里（如：床头抽屉）' : '摆在哪里（如：书桌）'} className="mt-2 w-full px-3 py-2 rounded-xl border border-rose-100 bg-white text-[13px] outline-none" />
                                )}
                                <div className="mt-2 flex items-center gap-3">
                                    <input type="date" value={giftForm.date} onChange={(e) => setGiftForm({ ...giftForm, date: e.target.value })} className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-rose-100 bg-white text-[13px] outline-none" />
                                    <label className="flex items-center gap-1.5 text-[12px] shrink-0" style={{ color: PAPER_TONES.inkSoft }}>
                                        <input type="checkbox" checked={giftForm.oftenSeen} onChange={(e) => setGiftForm({ ...giftForm, oftenSeen: e.target.checked })} className="accent-rose-400" /> 经常看
                                    </label>
                                </div>
                                <input value={giftForm.note} onChange={(e) => setGiftForm({ ...giftForm, note: e.target.value })} placeholder="一句话备注（可空）" className="mt-2 w-full px-3 py-2 rounded-xl border border-rose-100 bg-white text-[13px] outline-none" />
                                <button onClick={addGift} className="mt-2 w-full py-2 rounded-xl bg-rose-400 text-white text-[13px] font-medium active:scale-95 transition">放上架子</button>
                            </div>
                        )}
                        <div className="grid grid-cols-2 gap-3">
                            {space.gifts.map((g) => (
                                <div key={g.id} className="relative rounded-2xl px-3 pt-3 pb-3" style={{ background: '#fff', border: '1px solid rgba(242,157,176,.3)' }}>
                                    <button onClick={() => removeGift(g.id)} className="absolute top-1.5 right-1.5 opacity-25 hover:opacity-70 z-10"><Trash size={10} /></button>
                                    {g.photo ? (
                                        <BlobPhoto refId={g.photo} className="w-full h-20 object-cover rounded-xl" />
                                    ) : (
                                        <div className="text-[26px] leading-none pt-1">{g.emoji || '🎁'}</div>
                                    )}
                                    <p className="mt-2 text-[12px] truncate" style={{ color: PAPER_TONES.ink }}>{g.name}</p>
                                    <p className="text-[11px] mt-0.5 truncate" style={{ color: g.from === 'char' ? '#993556' : '#185FA5' }}>
                                        {g.from === 'char' ? `${char.name} 送的` : '我送的'} · {CARRIED_LABELS[g.carried]}
                                    </p>
                                    {(g.place || g.oftenSeen || g.note) && (
                                        <p className="text-[10px] mt-0.5 truncate" style={{ color: PAPER_TONES.inkFaint }}>
                                            {[g.place, g.oftenSeen ? '常看' : '', g.note].filter(Boolean).join(' · ')}
                                        </p>
                                    )}
                                </div>
                            ))}
                        </div>
                        {space.gifts.length === 0 && <div className="mt-3"><EmptyHint text="架子上还空着——把交换过的礼物一件件记下来吧" /></div>}
                    </div>
                )}

                {/* ── 分段 4：档案 ── */}
                {tab === 'profile' && (
                    <div className="mt-7">
                        <SectionHead
                            icon={<BowSticker size={16} color={PAPER_TONES.accentLavender} />}
                            title="偏好档案"
                            hint="饮食 · 习惯 · 小雷点"
                            actions={<button onClick={() => void runExtract()} disabled={extracting}
                                className={ACTION_BTN} style={{ color: PAPER_TONES.inkSoft, borderColor: 'rgba(214,200,232,.65)' }}>
                                <Sparkle size={12} className="text-violet-400" /> {extracting ? '整理中…' : '让 TA 整理'}
                            </button>}
                        />
                        {prefProps && (prefProps.char.length > 0 || prefProps.user.length > 0) && (
                            <div className="mb-3 rounded-2xl p-3 bg-white/85 border border-violet-100">
                                <p className="text-[12px] mb-2" style={{ color: PAPER_TONES.inkSoft }}>TA 整理出的（点一条收录）：</p>
                                <div className="flex flex-wrap gap-1.5">
                                    {prefProps.char.map((p) => (
                                        <button key={`c${p}`} onClick={() => { void persist({ ...space, prefs: { ...space.prefs, char: [...space.prefs.char, p] } }); setPrefProps((prev) => prev ? { ...prev, char: prev.char.filter((x) => x !== p) } : prev); }}
                                            className="px-2.5 py-1 rounded-full text-[12px] bg-violet-50 text-violet-600 border border-violet-200 active:scale-95 transition">+ {p}</button>
                                    ))}
                                    {prefProps.user.map((p) => (
                                        <button key={`u${p}`} onClick={() => { void persist({ ...space, prefs: { ...space.prefs, user: [...space.prefs.user, p] } }); setPrefProps((prev) => prev ? { ...prev, user: prev.user.filter((x) => x !== p) } : prev); }}
                                            className="px-2.5 py-1 rounded-full text-[12px] bg-sky-50 text-sky-600 border border-sky-200 active:scale-95 transition">+ {p}</button>
                                    ))}
                                </div>
                            </div>
                        )}
                        <div className="grid grid-cols-2 gap-3">
                            {(['char', 'user'] as const).map((who) => (
                                <div key={who} className="relative rounded-2xl px-3.5 pt-3.5 pb-3" style={{ background: who === 'char' ? PAPERS.rose.bg : PAPERS.mint.bg, border: '1px solid rgba(220,199,213,.45)' }}>
                                    <p className="text-[13px] font-medium mb-2" style={{ ...SERIF_STACK, color: PAPER_TONES.ink }}>{who === 'char' ? `${char.name} 的` : `${userName} 的`}</p>
                                    <div className="flex flex-wrap gap-1.5 min-h-[28px]">
                                        {space.prefs[who].length === 0 && <span className="text-[11px]" style={{ color: PAPER_TONES.inkFaint }}>还没记</span>}
                                        {space.prefs[who].map((p) => chip(p, () => removePref(who, p), who === 'char' ? 'rose' : 'mint'))}
                                    </div>
                                    <div className="mt-2 flex gap-1.5">
                                        <input value={who === 'char' ? prefInput.char : prefInput.user}
                                            onChange={(e) => setPrefInput({ ...prefInput, [who]: e.target.value })}
                                            onKeyDown={(e) => { if (e.key === 'Enter') addPref(who); }}
                                            placeholder="加一条"
                                            className="min-w-0 flex-1 px-2.5 py-1.5 rounded-xl border bg-white/90 text-[11px] outline-none" style={{ borderColor: 'rgba(220,199,213,.6)' }} />
                                        <button onClick={() => addPref(who)} className="px-2.5 py-1.5 rounded-xl bg-white/90 border text-[11px] active:scale-95 transition" style={{ color: PAPER_TONES.inkSoft, borderColor: 'rgba(220,199,213,.6)' }}><Plus size={11} className="inline" /></button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}

                <div className="mt-8 text-center">
                    <p className="text-[10px]" style={{ color: PAPER_TONES.inkFaint }}>情侣空间 · 与 {char.name} 共有的小角落 ♡</p>
                </div>
            </div>
        </div>
    );
};

export default CoupleSpacePanel;
