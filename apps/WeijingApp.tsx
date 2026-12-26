import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useOS } from '../context/OSContext';
import {
    AppID, CharacterProfile, WjWork, WjChapter, WjParagraph, WjAwareness,
    WjMaterialScope, WjUserPosition, WjTruthLevel, WjCanonEntry,
} from '../types';
import {
    getWjWorks, saveWjWork, deleteWjWork, makeAnchorId, buildCanonEntry,
    boundaryNotes, readWjMaterial, rewriteParagraph,
} from '../utils/weijing';
import { generateWeijingParagraph } from '../utils/weijingGenerate';
import Modal from '../components/os/Modal';
import ConfirmDialog from '../components/os/ConfirmDialog';
import {
    BookOpen, Books, Plus, Trash, PencilSimple, ArrowLeft, Check,
    Warning, MaskHappy, Eye, Sparkle, Stack, ListBullets, Scroll, ArrowsClockwise,
} from '@phosphor-icons/react';

// ── 展示用中文标签（与 utils/weijing.ts 的 TAG_LABELS 同源，UI 层自行维护以避免跨层耦合） ──
const STATUS_LABELS: Record<WjWork['status'], string> = {
    draft: '草稿', unfinished: '未完成', completed: '已完结',
};
const TRUTH_LABELS: Record<WjTruthLevel, string> = {
    undecided: '未定', parallel: '平行世界', canon_candidate: '候选正史', canon: '正史',
};
const POSITION_LABELS: Record<WjUserPosition, string> = {
    as_character: '化身在场', outside: '旁观者', hidden: '隐身',
};
const SCOPE_LABELS: Record<WjMaterialScope, string> = {
    none: '不取材', persona: '仅人设', selective: '选择性', world: '全景',
};
const TAG_LABELS: Record<string, string> = {
    palace: '记忆宫殿召回', plates: '常驻门牌', today: '今日状态块', material: '关系网·生活支线·承诺',
};
const TAG_KEYS = ['palace', 'plates', 'today', 'material'] as const;
const PARAGRAPH_KIND_LABELS: Record<WjParagraph['kind'], string> = {
    normal: '正文', dialogue: '对话', memory: '回忆', scene_break: '转场', branch: '分支',
};

function newWork(): WjWork {
    const id = `wj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return {
        id, title: '未命名作品', status: 'draft',
        ownerCharIds: [], cast: [], userPosition: 'as_character', truth: 'undecided',
        materialScope: 'none', materialTags: [], awareness: [],
        chapters: [], paragraphs: [], canonEntries: [],
        createdAt: Date.now(), updatedAt: Date.now(),
    };
}

// ── 门厅：对齐 sleepy 帷境 page-wj-foyer 的骨架与深夜配色 ──
type WjFilter = 'recent' | 'unfinished' | 'completed' | 'draft';
const WJ_FILTERS: { id: WjFilter; name: string }[] = [
    { id: 'recent', name: '最近阅读' }, { id: 'unfinished', name: '未完成' },
    { id: 'completed', name: '已完成' }, { id: 'draft', name: '未开帷草稿' },
];
const WJ_EMPTY: Record<WjFilter, string> = {
    recent: '这里暂时没有剧本。新的可能开帷以后，会出现在这座书架上。',
    unfinished: '没有写到一半的作品。', completed: '还没有完结的剧本。', draft: '没有未开帷的草稿。',
};
/** 封面渐变沿用 sleepy 帷境色：夜色 / 雾（平行世界）/ 酒红（正史候选）。 */
const coverGradient = (truth: WjTruthLevel): string => {
    if (truth === 'parallel') return 'linear-gradient(145deg,#607184,#29394c 65%,#171f2d)';
    if (truth === 'canon_candidate' || truth === 'canon') return 'linear-gradient(145deg,#2b3f60,#161f31 58%,#8a5b68)';
    return 'linear-gradient(145deg,#263a5c,#131d31 61%,#79525d)';
};
/** 状态进度（不编造阅读百分比）+ 真实统计行。 */
const workProgress = (w: WjWork) => ({
    pct: w.status === 'completed' ? 100 : w.status === 'draft' ? 0 : 50,
    line: `${w.paragraphs.length} 段 · ${w.chapters.length} 章 · ${w.canonEntries.length} 定史候选`,
});
const WJ_SERIF: React.CSSProperties = { fontFamily: '"Noto Serif SC", "Songti SC", serif' };
const WjCover: React.FC<{ work: WjWork; small?: boolean }> = ({ work, small }) => (
    <div className={`relative overflow-hidden flex items-end justify-center ${small ? 'w-[92px] h-[118px] shrink-0' : 'h-[116px]'}`}
        style={{ background: coverGradient(work.truth), border: '1px solid rgba(214,223,240,.18)', borderRadius: 4 }}>
        <span className="relative z-[2] px-3 pb-3 text-center text-[14px] tracking-widest" style={{ ...WJ_SERIF, color: '#eef1f6' }}>
            {work.title || '未命名剧本'}
        </span>
    </div>
);

// ── 作品内页分区（对应 sleepy 帷境 work/create/read/coread/canon/style/curtain 七页）──
type WjTab = 'work' | 'create' | 'read' | 'coread' | 'canon' | 'style' | 'curtain';
const WJ_TABS: { id: WjTab; name: string; eyebrow: string; title: string; sub: string }[] = [
    { id: 'work', name: '剧本', eyebrow: 'STORY FILE', title: '这一部，从哪里开始？', sub: '基本设定与出场的角色。' },
    { id: 'create', name: '开帷', eyebrow: 'OPEN THE CURTAIN', title: '模型能看见什么？', sub: '取材授权与预览；角色并不知情。' },
    { id: 'read', name: '阅读', eyebrow: 'READING ROOM', title: '一段一段，慢慢写', sub: '章节与段落，anchorId 永不可变。' },
    { id: 'coread', name: '共读', eyebrow: 'READING TOGETHER', title: '邀请谁同席？', sub: '记录谁读过、读到哪里。' },
    { id: 'canon', name: '正史', eyebrow: 'CANON REVIEW', title: '正史审阅', sub: '只落结构化事实，不夹带正文。' },
    { id: 'style', name: '文风', eyebrow: 'STYLE & TABOOS', title: '默认文风与雷区', sub: '真实性、视角与三条红线。' },
    { id: 'curtain', name: '谢幕', eyebrow: 'CURTAIN CALL', title: '谢幕', sub: '这部作品留下的痕迹。' },
];

const PALETTE = {
    card: 'rounded-md border border-[#2b3a55] bg-[#131e33]',
    section: 'mt-3',
    label: 'text-[12px] font-medium text-[#c7d2e4] mb-1.5 flex items-center gap-1',
    chipOn: 'px-2.5 py-1 rounded text-[12px] bg-[#d5dce6] text-[#222b3a]',
    chipOff: 'px-2.5 py-1 rounded text-[12px] bg-[#1b2740] text-[#a3b0c4] border border-[#2b3a55]',
    input: 'w-full px-3 py-2 rounded border border-[#2b3a55] bg-[#0c1322] text-[#eef2f8] text-[14px] outline-none placeholder:text-[#7d8ba1]',
    btnPrimary: 'px-4 py-2 rounded bg-[#d5dce6] text-[#222b3a] text-[13px] font-medium active:scale-95 transition',
    btnGhost: 'px-4 py-2 rounded border border-[#2b3a55] text-[#c7d2e4] text-[13px] font-medium active:scale-95 transition',
};

const WeijingApp: React.FC = () => {
    const { characters, userProfile, closeApp, addToast, apiConfig, memoryPalaceConfig } = useOS();
    const [view, setView] = useState<'shelf' | 'veil'>('shelf');
    const [filter, setFilter] = useState<WjFilter>('recent');
    const [tab, setTab] = useState<WjTab>('work');
    const [works, setWorks] = useState<WjWork[]>([]);
    const [active, setActive] = useState<WjWork | null>(null);
    const [loaded, setLoaded] = useState(false);
    const [confirmDel, setConfirmDel] = useState<WjWork | null>(null);
    const [preview, setPreview] = useState<string>('');
    const [previewing, setPreviewing] = useState(false);
    const alive = useRef(true);

    useEffect(() => {
        let cancelled = false;
        getWjWorks().then((list) => { if (!cancelled) { setWorks(list); setLoaded(true); } })
            .catch(() => { if (!cancelled) setLoaded(true); });
        return () => { cancelled = true; };
    }, []);

    const persist = useCallback((next: WjWork) => {
        const stamped = { ...next, updatedAt: Date.now() };
        return saveWjWork(stamped).then(() => {
            if (!alive.current) return;
            setWorks((prev) => {
                const idx = prev.findIndex((w) => w.id === stamped.id);
                if (idx < 0) return [stamped, ...prev];
                const copy = prev.slice(); copy[idx] = stamped; return copy;
            });
            setActive(stamped);
        });
    }, []);

    const patch = useCallback((p: Partial<WjWork>) => {
        setActive((a) => (a ? { ...a, ...p, updatedAt: Date.now() } : a));
    }, []);

    const openWork = (w: WjWork) => { setActive(w); setView('veil'); setPreview(''); };
    const createWork = () => { const w = newWork(); persist(w); setView('veil'); setPreview(''); };

    const askDelete = (w: WjWork) => setConfirmDel(w);
    const doDelete = () => {
        if (!confirmDel) return;
        const id = confirmDel.id;
        deleteWjWork(id).then(() => {
            if (!alive.current) return;
            setWorks((prev) => prev.filter((w) => w.id !== id));
            if (active?.id === id) { setActive(null); setView('shelf'); }
            addToast('已删除', 'success');
        }).catch(() => addToast('删除失败', 'error'));
        setConfirmDel(null);
    };

    const runPreview = async () => {
        if (!active) return;
        const char = characters.find((c) => c.id === active.ownerCharIds[0]);
        if (!char) { addToast('先选至少一位「选景」角色才能预览取材', 'error'); return; }
        setPreviewing(true); setPreview('');
        try {
            const bundle = await readWjMaterial({
                char: char as CharacterProfile,
                scope: active.materialScope,
                userName: userProfile.name || '我',
                tags: active.materialTags,
            });
            if (alive.current) setPreview(bundle.text || '（该取材档位下没有可读到的记忆）');
        } catch (e) {
            if (alive.current) setPreview('预览失败：' + (e instanceof Error ? e.message : String(e)));
        } finally { if (alive.current) setPreviewing(false); }
    };

    // ── AI 生成（P1a）：起草 / 重写 ──
    const [genBusy, setGenBusy] = useState<string | null>(null); // 'draft:<chId>' | 'rewrite:<anchorId>'
    const [hints, setHints] = useState<Record<string, string>>({});

    const materialFor = useCallback(async (work: WjWork) => {
        const char = characters.find((c) => c.id === work.ownerCharIds[0]);
        if (!char) throw new Error('先在「选景」里选至少一位角色');
        return readWjMaterial({
            char: char as CharacterProfile,
            scope: work.materialScope,
            userName: userProfile.name || '我',
            tags: work.materialTags,
            embedding: memoryPalaceConfig?.embedding,
        });
    }, [characters, userProfile.name, memoryPalaceConfig]);

    const aiDraftParagraph = async (chId: string) => {
        if (!active) return;
        if (!apiConfig?.apiKey || !apiConfig?.baseUrl) { addToast('先在设置里配好 API 才能生成', 'error'); return; }
        const ch = active.chapters.find((c) => c.id === chId);
        if (!ch) return;
        const key = `draft:${chId}`;
        setGenBusy(key);
        try {
            const material = await materialFor(active);
            const recent = active.paragraphs.filter((p) => p.chapterId === chId && p.text.trim());
            const text = await generateWeijingParagraph({
                work: active, chapter: ch, api: apiConfig,
                userName: userProfile.name || '我',
                char: characters.find((c) => c.id === active.ownerCharIds[0]) as CharacterProfile,
                recent, mode: 'draft', instruction: hints[chId], material,
            });
            const para: WjParagraph = {
                anchorId: makeAnchorId(ch.order), chapterId: chId,
                displayNo: active.paragraphs.filter((p) => p.chapterId === chId).length + 1,
                kind: 'normal', text, status: 'done',
            };
            patch({
                paragraphs: [...active.paragraphs, para],
                chapters: active.chapters.map((c) => (c.id === chId ? { ...c, status: 'done' } : c)),
            });
            addToast('已起草一段（可继续改字）', 'success');
        } catch (e) {
            addToast('生成失败：' + (e instanceof Error ? e.message : String(e)), 'error');
        } finally { if (alive.current) setGenBusy(null); }
    };

    const aiRewriteParagraph = async (anchorId: string) => {
        if (!active) return;
        if (!apiConfig?.apiKey || !apiConfig?.baseUrl) { addToast('先在设置里配好 API 才能生成', 'error'); return; }
        const para = active.paragraphs.find((p) => p.anchorId === anchorId);
        const ch = para && active.chapters.find((c) => c.id === para.chapterId);
        if (!para || !ch) return;
        const key = `rewrite:${anchorId}`;
        setGenBusy(key);
        try {
            const material = await materialFor(active);
            const text = await generateWeijingParagraph({
                work: active, chapter: ch, api: apiConfig,
                userName: userProfile.name || '我',
                char: characters.find((c) => c.id === active.ownerCharIds[0]) as CharacterProfile,
                recent: active.paragraphs.filter((p) => p.chapterId === ch.id && p.text.trim() && p.anchorId !== anchorId),
                target: para, mode: 'rewrite', material,
            });
            patch({
                paragraphs: active.paragraphs.map((p) => (p.anchorId === anchorId
                    ? { ...rewriteParagraph(p, text), status: 'done' as const } : p)),
            });
            addToast('已重写（原稿留在改写历史里）', 'success');
        } catch (e) {
            addToast('重写失败：' + (e instanceof Error ? e.message : String(e)), 'error');
        } finally { if (alive.current) setGenBusy(null); }
    };

    // ── 章节 / 段落 编辑 ──
    const addChapter = () => {
        if (!active) return;
        const chapter: WjChapter = {
            id: `ch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            title: `第 ${active.chapters.length + 1} 章`,
            order: active.chapters.length + 1, status: 'planned',
        };
        patch({ chapters: [...active.chapters, chapter] });
    };
    const addParagraph = (chapterId: string) => {
        if (!active) return;
        const ch = active.chapters.find((c) => c.id === chapterId);
        const order = ch?.order ?? 1;
        const para: WjParagraph = {
            anchorId: makeAnchorId(order),
            chapterId, displayNo: active.paragraphs.filter((p) => p.chapterId === chapterId).length + 1,
            kind: 'normal', text: '', status: 'done',
        };
        patch({ paragraphs: [...active.paragraphs, para] });
    };
    const editParagraphText = (anchorId: string, text: string) => {
        if (!active) return;
        patch({
            paragraphs: active.paragraphs.map((p) =>
                p.anchorId === anchorId ? { ...p, text, rewrites: [...(p.rewrites || []), { text: p.text, at: Date.now() }] } : p),
        });
    };
    const setParagraphKind = (anchorId: string, kind: WjParagraph['kind']) => {
        if (!active) return;
        patch({ paragraphs: active.paragraphs.map((p) => (p.anchorId === anchorId ? { ...p, kind } : p)) });
    };
    const removeParagraph = (anchorId: string) => {
        if (!active) return;
        patch({ paragraphs: active.paragraphs.filter((p) => p.anchorId !== anchorId) });
    };

    // ── 共读 / 知情 ──
    const ensureAwareness = (charId: string): WjAwareness => {
        const found = active?.awareness.find((a) => a.charId === charId);
        return found || { charId, seenAnchorIds: [], knowsWork: false };
    };
    const setAwareness = (next: WjAwareness) => {
        if (!active) return;
        const others = active.awareness.filter((a) => a.charId !== next.charId);
        patch({ awareness: [...others, next] });
    };
    const toggleKnows = (charId: string) => {
        const a = ensureAwareness(charId);
        setAwareness({ ...a, knowsWork: !a.knowsWork });
    };
    const toggleSeen = (charId: string, anchorId: string) => {
        const a = ensureAwareness(charId);
        const has = a.seenAnchorIds.includes(anchorId);
        setAwareness({ ...a, seenAnchorIds: has ? a.seenAnchorIds.filter((x) => x !== anchorId) : [...a.seenAnchorIds, anchorId] });
    };

    // ── 定史候选 ──
    const [canonFact, setCanonFact] = useState('');
    const [canonCh, setCanonCh] = useState('');
    const [canonAnchor, setCanonAnchor] = useState('');
    const addCanon = () => {
        if (!active) return;
        if (!canonCh || !canonAnchor) { addToast('定史需指定来源章节与锚点', 'error'); return; }
        const entry = buildCanonEntry(canonFact, canonCh, canonAnchor, active.paragraphs);
        if (!entry) { addToast('定史校验失败：事实为空、来源不匹配或夹带了正文', 'error'); return; }
        const full: WjCanonEntry = { ...entry, sourceChapterId: canonCh, sourceAnchorId: canonAnchor };
        patch({ canonEntries: [...active.canonEntries, full] });
        setCanonFact(''); setCanonCh(''); setCanonAnchor('');
        addToast('已加入定史候选（待审）', 'success');
    };

    const notes = boundaryNotes();

    if (view === 'shelf') {
        const sorted = [...works].sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
        const list = filter === 'recent' ? sorted
            : filter === 'draft' ? sorted.filter((w) => w.status === 'draft')
                : sorted.filter((w) => w.status === filter);
        const recent = sorted.find((w) => w.paragraphs.length > 0) || null;
        const line = '1px solid rgba(214,223,240,.19)';
        return (
            <div className="w-full h-full overflow-y-auto" style={{ background: 'linear-gradient(165deg,#101a2c,#0c1322 60%,#1a1b2b)', color: '#eef2f8' }}>
                <Header dark title="帷境" onClose={closeApp}
                    right={<button className="text-[11px] px-2.5 py-1 rounded" style={{ border: line, color: '#c7d2e4' }}
                        onClick={() => addToast('文风设置还没接过来，本轮只对齐了门厅首页～', 'info')}>文风</button>} />
                <div className="px-4 pb-10 flex flex-col gap-4">
                    {/* Hero */}
                    <div className="mt-4 flex items-end justify-between gap-3">
                        <div className="min-w-0">
                            <div style={{ fontSize: 9.5, letterSpacing: '.24em', color: '#7d8ba1' }}>PRIVATE STORY ARCHIVE</div>
                            <h1 style={{ ...WJ_SERIF, fontSize: 26, fontWeight: 500, letterSpacing: '.06em', margin: '10px 0 7px', lineHeight: 1.35 }}>今晚，想读哪一种可能？</h1>
                            <p className="text-[12px] m-0" style={{ color: '#a3b0c4' }}>未被现实认领的故事，都安静地留在这里。</p>
                        </div>
                        <button onClick={createWork} className="shrink-0 px-3 py-2 text-[12px] rounded active:scale-95 transition"
                            style={{ background: '#d5dce6', color: '#222b3a' }}>新建故事</button>
                    </div>

                    {/* 最近阅读 */}
                    {recent && (
                        <div className="flex gap-4 items-center p-3.5" style={{ border: line, background: 'rgba(12,19,34,.5)', borderRadius: 6 }}>
                            <WjCover work={recent} small />
                            <div className="min-w-0 flex-1">
                                <div style={{ fontSize: 9.5, letterSpacing: '.24em', color: '#7d8ba1' }}>最近阅读 · {TRUTH_LABELS[recent.truth]}</div>
                                <h2 className="text-[16px] font-medium my-1.5" style={WJ_SERIF}>{recent.title || '未命名作品'}</h2>
                                <div style={{ height: 2, background: 'rgba(218,226,240,.13)', margin: '12px 0 7px' }}>
                                    <div style={{ height: '100%', width: `${workProgress(recent).pct}%`, background: '#c7d2e4' }} />
                                </div>
                                <div className="text-[10px]" style={{ color: '#7d8ba1' }}>{workProgress(recent).line}</div>
                            </div>
                            <button onClick={() => openWork(recent)} className="shrink-0 px-3 py-2 text-[11px] rounded active:scale-95 transition"
                                style={{ border: line, color: '#c7d2e4' }}>继续阅读</button>
                        </div>
                    )}

                    {/* 四档筛选 */}
                    <div className="flex gap-1.5 overflow-x-auto">
                        {WJ_FILTERS.map((f) => (
                            <button key={f.id} onClick={() => setFilter(f.id)} className="shrink-0 px-3 py-2 text-[11px] rounded active:scale-95 transition"
                                style={filter === f.id
                                    ? { background: '#d5dce6', color: '#222b3a', border: '1px solid #d5dce6' }
                                    : { background: 'rgba(255,255,255,.018)', color: '#a3b0c4', border: line }}>
                                {f.name}
                            </button>
                        ))}
                    </div>

                    {/* 书架 */}
                    {!loaded && <p className="text-[13px]" style={{ color: '#7d8ba1' }}>读取中…</p>}
                    {loaded && list.length === 0 && (
                        <div className="p-6 text-center text-[12px]" style={{ border: line, borderRadius: 6, color: '#a3b0c4' }}>{WJ_EMPTY[filter]}</div>
                    )}
                    <div className="grid grid-cols-2 gap-2.5">
                        {list.map((w) => (
                            <button key={w.id} onClick={() => openWork(w)} className="text-left overflow-hidden active:scale-[.99] transition"
                                style={{ border: line, background: 'rgba(255,255,255,.022)', borderRadius: 6, color: '#eef2f8' }}>
                                <WjCover work={w} />
                                <div className="p-2.5">
                                    <div className="text-[10px] truncate" style={{ color: '#7d8ba1' }}>{STATUS_LABELS[w.status]} · {TRUTH_LABELS[w.truth]}</div>
                                    <h3 className="text-[13px] font-medium my-1 truncate" style={WJ_SERIF}>{w.title || '未命名作品'}</h3>
                                    <p className="text-[10px] truncate m-0" style={{ color: '#a3b0c4' }}>{workProgress(w).line}</p>
                                    {w.ownerCharIds.length > 0 && (
                                        <p className="text-[10px] truncate mt-0.5 mb-0" style={{ color: '#7d8ba1' }}>
                                            {w.ownerCharIds.slice(0, 3).map((id) => characters.find((c) => c.id === id)?.name || id).join(' · ')}
                                        </p>
                                    )}
                                </div>
                            </button>
                        ))}
                    </div>
                </div>
                <ConfirmDialog
                    isOpen={!!confirmDel}
                    title="删除作品"
                    message={`确定删除《${confirmDel?.title || '未命名作品'}》？作品与所有段落将一并移除，不可恢复。`}
                    confirmText="删除"
                    onConfirm={doDelete}
                    onCancel={() => setConfirmDel(null)}
                />
            </div>
        );
    }

    if (!active) return null;
    const currentTab = WJ_TABS.find((t) => t.id === tab)!;

    return (
        <div className="w-full h-full overflow-y-auto" style={{ background: 'linear-gradient(165deg,#101a2c,#0c1322 60%,#1a1b2b)', color: '#eef2f8' }}>
            <Header dark title={active.title || '未命名作品'} onClose={() => setView('shelf')} back onBack={() => setView('shelf')}
                right={<button className={PALETTE.btnGhost} onClick={() => persist(active)}><Check size={16} className="inline" /> 保存</button>} />
            {/* 七页分区导航（对应 sleepy 帷境的多页体系） */}
            <div className="sticky top-[49px] z-[9] flex gap-1.5 overflow-x-auto px-4 py-2.5" style={{ background: 'rgba(12,19,34,.94)', borderBottom: '1px solid #2b3a55' }}>
                {WJ_TABS.map((t) => (
                    <button key={t.id} onClick={() => setTab(t.id)} className="shrink-0 px-3 py-1.5 text-[11px] rounded active:scale-95 transition"
                        style={tab === t.id ? { background: '#d5dce6', color: '#222b3a' } : { border: '1px solid #2b3a55', color: '#a3b0c4' }}>{t.name}</button>
                ))}
            </div>
            <div className="px-4 pb-16">
                {/* 页头：沿用 sleepy 的 eyebrow + 衬线大标题 */}
                <div className="mt-4">
                    <div style={{ fontSize: 9.5, letterSpacing: '.24em', color: '#7d8ba1' }}>{currentTab.eyebrow}</div>
                    <h1 style={{ ...WJ_SERIF, fontSize: 22, fontWeight: 500, margin: '8px 0 5px' }}>{currentTab.title}</h1>
                    <p className="text-[11px] m-0" style={{ color: '#a3b0c4' }}>{currentTab.sub}</p>
                </div>

                {tab === 'work' && (<>
                {/* 基础 */}
                <Section icon={<PencilSimple size={14} />} title="基础">
                    <input className={PALETTE.input} value={active.title} onChange={(e) => patch({ title: e.target.value })} placeholder="作品标题" />
                    <div className="mt-2 flex gap-2">
                        <Select label="状态" value={active.status} options={Object.keys(STATUS_LABELS) as WjWork['status'][]} labels={STATUS_LABELS} onChange={(v) => patch({ status: v as WjWork['status'] })} />
                        <Select label="真实性" value={active.truth} options={Object.keys(TRUTH_LABELS) as WjTruthLevel[]} labels={TRUTH_LABELS} onChange={(v) => patch({ truth: v as WjTruthLevel })} />
                        <Select label="你的位置" value={active.userPosition} options={Object.keys(POSITION_LABELS) as WjUserPosition[]} labels={POSITION_LABELS} onChange={(v) => patch({ userPosition: v as WjUserPosition })} />
                    </div>
                    <input className={`${PALETTE.input} mt-2`} value={active.timeAnchor || ''} onChange={(e) => patch({ timeAnchor: e.target.value })} placeholder="时间落点（如：认识你之前 / 平行时间线）" />
                </Section>

                {/* 选景 */}
                <Section icon={<MaskHappy size={14} />} title="选景（出场的角色）">
                    <div className="flex flex-wrap gap-1.5">
                        {characters.length === 0 && <span className="text-[12px] text-[#7d8ba1]">还没有角色</span>}
                        {characters.map((c) => {
                            const on = active.ownerCharIds.includes(c.id);
                            return (
                                <button key={c.id} className={on ? PALETTE.chipOn : PALETTE.chipOff} onClick={() =>
                                    patch({ ownerCharIds: on ? active.ownerCharIds.filter((x) => x !== c.id) : [...active.ownerCharIds, c.id] })}>
                                    {c.name}
                                </button>
                            );
                        })}
                    </div>
                    <p className="text-[11px] text-[#7d8ba1] mt-1.5">选景替代 sleepy 的「岛/群岛」——帷境默认私密，角色不知晓这篇作品存在。</p>
                </Section>

                </>)}
                {tab === 'create' && (<>
                {/* 取材授权 */}
                <Section icon={<Eye size={14} />} title="取材授权（模型能看到什么 ≠ 人物知情）">
                    <div className="flex flex-wrap gap-1.5">
                        {(Object.keys(SCOPE_LABELS) as WjMaterialScope[]).map((s) => (
                            <button key={s} className={active.materialScope === s ? PALETTE.chipOn : PALETTE.chipOff}
                                onClick={() => patch({ materialScope: s })}>{SCOPE_LABELS[s]}</button>
                        ))}
                    </div>
                    {active.materialScope === 'selective' && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                            {TAG_KEYS.map((t) => {
                                const on = (active.materialTags || []).includes(t);
                                return (
                                    <button key={t} className={on ? PALETTE.chipOn : PALETTE.chipOff}
                                        onClick={() => patch({ materialTags: on ? (active.materialTags || []).filter((x) => x !== t) : [...(active.materialTags || []), t] })}>
                                        {TAG_LABELS[t]}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                        <button className={PALETTE.btnGhost} onClick={runPreview} disabled={previewing}>
                            <Sparkle size={14} className="inline" /> {previewing ? '读取中…' : '预览会读到什么'}
                        </button>
                    </div>
                    {preview && (
                        <pre className="mt-2 whitespace-pre-wrap text-[12px] text-[#a3b0c4] bg-[#16233c] rounded-xl p-3 max-h-48 overflow-y-auto">{preview}</pre>
                    )}
                    <p className="text-[11px] text-[#7d8ba1] mt-1.5">平行世界模式：取材默认<strong>不含现实日历（节日）</strong>，避免与别的时间节点串戏。</p>
                </Section>

                </>)}
                {tab === 'style' && (<>
                {/* 文风底座 / 四项核心参数（复用作品现有字段，不新增数据结构） */}
                <Section icon={<Scroll size={14} />} title="文风底座与核心参数">
                    <div className="grid grid-cols-2 gap-2">
                        {([
                            ['真实性', TRUTH_LABELS[active.truth]],
                            ['你的位置', POSITION_LABELS[active.userPosition]],
                            ['作品状态', STATUS_LABELS[active.status]],
                            ['取材范围', SCOPE_LABELS[active.materialScope]],
                        ] as [string, string][]).map(([k, v]) => (
                            <div key={k} className="rounded border border-[#2b3a55] bg-[#0f1b30] px-3 py-2">
                                <div className="text-[10px]" style={{ color: '#7d8ba1' }}>{k}</div>
                                <div className="text-[13px] mt-0.5" style={WJ_SERIF}>{v}</div>
                            </div>
                        ))}
                    </div>
                    <p className="text-[11px] mt-2 mb-0" style={{ color: '#7d8ba1' }}>这些参数决定模型取景与叙事距离；要改动请到「剧本」分区。</p>
                </Section>
                {/* 三条红线 */}
                <Section icon={<Warning size={14} />} title="三条红线">
                    <div className="grid grid-cols-1 gap-2">
                        {notes.map((n) => (
                            <div key={n.title} className="bg-[#2a2418] border border-[#4a3c22] rounded-xl p-2.5">
                                <div className="text-[13px] font-medium text-[#e8c98a]">{n.title}</div>
                                <div className="text-[11px] text-[#c9ad78] mt-0.5">{n.notEqual}</div>
                            </div>
                        ))}
                    </div>
                </Section>

                </>)}
                {tab === 'read' && (<>
                {/* 章节与段落 */}
                <Section icon={<Books size={14} />} title="章节与段落（anchorId 永不可变）">
                    <button className={PALETTE.btnGhost} onClick={addChapter}><Plus size={14} className="inline" /> 新章节</button>
                    {active.chapters.map((ch) => (
                        <div key={ch.id} className="mt-2 bg-[#0f1b30] rounded-md p-3 border border-[#2b3a55]">
                            <input className={PALETTE.input} value={ch.title} onChange={(e) =>
                                patch({ chapters: active.chapters.map((c) => (c.id === ch.id ? { ...c, title: e.target.value } : c)) })} />
                            <div className="mt-2 space-y-2">
                                {active.paragraphs.filter((p) => p.chapterId === ch.id).map((p) => (
                                    <div key={p.anchorId} className="bg-[#16233c] rounded-lg p-2">
                                        <div className="flex items-center justify-between mb-1">
                                            <span className="text-[11px] text-[#c7d2e4]">#{p.displayNo} · {PARAGRAPH_KIND_LABELS[p.kind]} · {p.anchorId}</span>
                                            <div className="flex items-center gap-1.5">
                                                <button className="text-[#a3b0c4] hover:text-[#eef2f8] disabled:opacity-40" title="AI 重写这段"
                                                    disabled={genBusy === `rewrite:${p.anchorId}`}
                                                    onClick={() => aiRewriteParagraph(p.anchorId)}>
                                                    {genBusy === `rewrite:${p.anchorId}` ? <ArrowsClockwise size={13} className="animate-spin" /> : <ArrowsClockwise size={13} />}
                                                </button>
                                                <button className="text-[#7d8ba1] hover:text-red-500" onClick={() => removeParagraph(p.anchorId)}><Trash size={13} /></button>
                                            </div>
                                        </div>
                                        <textarea className={PALETTE.input} rows={3} value={p.text}
                                            onChange={(e) => editParagraphText(p.anchorId, e.target.value)} placeholder="正文…" />
                                        <div className="mt-1 flex flex-wrap gap-1">
                                            {(Object.keys(PARAGRAPH_KIND_LABELS) as WjParagraph['kind'][]).map((k) => (
                                                <button key={k} className={p.kind === k ? PALETTE.chipOn : PALETTE.chipOff}
                                                    onClick={() => setParagraphKind(p.anchorId, k)}>{PARAGRAPH_KIND_LABELS[k]}</button>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                                <input className={`${PALETTE.input} mt-2`} value={hints[ch.id] || ''}
                                    onChange={(e) => setHints((h) => ({ ...h, [ch.id]: e.target.value }))}
                                    placeholder="这一章想写什么（可选，给 AI 的提示）" />
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                    <button className={PALETTE.btnPrimary} disabled={genBusy === `draft:${ch.id}`}
                                        onClick={() => aiDraftParagraph(ch.id)}>
                                        <Sparkle size={13} className="inline" /> {genBusy === `draft:${ch.id}` ? 'AI 生成中…' : 'AI 续一段'}
                                    </button>
                                    <button className={PALETTE.btnGhost} onClick={() => addParagraph(ch.id)}><Plus size={13} className="inline" /> 空白段落</button>
                                </div>
                            </div>
                        </div>
                        ))}
                    {active.chapters.length === 0 && <p className="text-[12px] text-[#7d8ba1] mt-2">还没有章节，先加一章再写段落。</p>}
                </Section>

                </>)}
                {tab === 'coread' && (<>
                {/* 共读 / 知情 */}
                <Section icon={<Eye size={14} />} title="共读 / 知情（谁知道这篇存在）">
                    {active.ownerCharIds.length === 0 && <p className="text-[12px] text-[#7d8ba1]">先选景才能设置共读知情。</p>}
                    {active.ownerCharIds.map((id) => {
                        const c = characters.find((x) => x.id === id);
                        const a = ensureAwareness(id);
                        return (
                            <div key={id} className="mt-2 bg-[#0f1b30] rounded-md p-3 border border-[#2b3a55]">
                                <div className="flex items-center justify-between">
                                    <span className="font-medium text-[13px]">{c?.name || id}</span>
                                    <button className={a.knowsWork ? PALETTE.chipOn : PALETTE.chipOff} onClick={() => toggleKnows(id)}>
                                        {a.knowsWork ? '已知晓作品' : '不知晓'}
                                    </button>
                                </div>
                                <div className="mt-1.5 flex flex-wrap gap-1">
                                    {active.paragraphs.map((p) => {
                                        const seen = a.seenAnchorIds.includes(p.anchorId);
                                        return (
                                            <button key={p.anchorId} className={seen ? PALETTE.chipOn : PALETTE.chipOff}
                                                onClick={() => toggleSeen(id, p.anchorId)} title={p.anchorId}>#{p.displayNo}</button>
                                        );
                                    })}
                                </div>
                                <p className="text-[11px] text-[#7d8ba1] mt-1">勾选 = 已共读到的段落（仅记录「一起读过」这一现实事件，不改变正文）。</p>
                            </div>
                        );
                    })}
                </Section>

                </>)}
                {tab === 'canon' && (<>
                {/* 定史候选 */}
                <Section icon={<Scroll size={14} />} title="定史候选（只写结构化事实）">
                    <div className="bg-[#0f1b30] rounded-md p-3 border border-[#2b3a55]">
                        <textarea className={PALETTE.input} rows={2} value={canonFact} onChange={(e) => setCanonFact(e.target.value)}
                            placeholder="一句话结构化事实，如：2026 年秋，两人一起搬过家" />
                        <div className="mt-2 flex gap-2">
                            <Select label="来源章节" value={canonCh} options={active.chapters.map((c) => c.id)}
                                labels={Object.fromEntries(active.chapters.map((c) => [c.id, c.title]))}
                                onChange={setCanonCh} placeholder="选章节" />
                            <Select label="来源锚点" value={canonAnchor} options={active.paragraphs.map((p) => p.anchorId)}
                                labels={Object.fromEntries(active.paragraphs.map((p) => [p.anchorId, `#${p.displayNo}`]))}
                                onChange={setCanonAnchor} placeholder="选锚点" />
                        </div>
                        <button className={`${PALETTE.btnPrimary} mt-2`} onClick={addCanon}><Plus size={14} className="inline" /> 加入定史候选</button>
                    </div>
                    <div className="mt-2 space-y-1.5">
                        {active.canonEntries.map((e) => (
                            <div key={e.id} className="bg-[#142a22] border border-[#24503d] rounded-md p-2 text-[12px] text-[#8fd6b4]">
                                <span className="px-1.5 py-0.5 rounded bg-[#1d4232] text-[#8fd6b4] text-[10px] mr-1">
                                    {e.review === 'pending' ? '待审' : e.review === 'approved' ? '已审' : '驳回'}
                                </span>
                                {e.fact}
                            </div>
                        ))}
                    </div>
                    <p className="text-[11px] text-[#7d8ba1] mt-1">定史只落结构化事实，绝不把正文写进角色记忆（buildCanonEntry 会校验拒绝夹带正文）。</p>
                </Section>

                </>)}
                {tab === 'curtain' && (<>
                {/* 票根 */}
                <Section icon={<Scroll size={14} />} title="票根">
                    <div className="grid grid-cols-2 gap-2">
                        {([
                            ['章节', `${active.chapters.length} 章`],
                            ['段落', `${active.paragraphs.length} 段`],
                            ['定史候选', `${active.canonEntries.length} 条`],
                            ['开帷于', new Date(active.createdAt).toLocaleDateString('zh-CN')],
                        ] as [string, string][]).map(([k, v]) => (
                            <div key={k} className="rounded border border-[#2b3a55] bg-[#0f1b30] px-3 py-2">
                                <div className="text-[10px]" style={{ color: '#7d8ba1' }}>{k}</div>
                                <div className="text-[13px] mt-0.5" style={WJ_SERIF}>{v}</div>
                            </div>
                        ))}
                    </div>
                </Section>
                {/* 作品去向 */}
                <Section icon={<Books size={14} />} title="作品去向">
                    <div className="flex flex-wrap gap-2">
                        <button className={PALETTE.btnGhost} onClick={() => setTab('read')}>继续写</button>
                        <button className={PALETTE.btnGhost} onClick={() => setView('shelf')}>回门厅</button>
                    </div>
                </Section>
                <div className="mt-4 flex justify-center">
                    <button className="text-[13px] text-red-400 hover:text-red-500" onClick={() => askDelete(active)}><Trash size={14} className="inline" /> 删除作品</button>
                </div>
                </>)}
            </div>
            <ConfirmDialog
                isOpen={!!confirmDel}
                title="删除作品"
                message={`确定删除《${confirmDel?.title || '未命名作品'}》？`}
                confirmText="删除"
                onConfirm={doDelete}
                onCancel={() => setConfirmDel(null)}
            />
        </div>
    );
};

export default WeijingApp;

// ── 内部小组件 ──
function Header({ title, onClose, right, back, onBack, dark }: { title: string; onClose: () => void; right?: React.ReactNode; back?: boolean; onBack?: () => void; dark?: boolean }) {
    return (
        <div className="sticky top-0 z-10 flex items-center gap-2 px-4 py-3"
            style={dark
                ? { background: 'rgba(12,19,34,.82)', backdropFilter: 'blur(8px)', borderBottom: '1px solid rgba(214,223,240,.19)' }
                : { background: 'rgba(255,255,255,.7)', backdropFilter: 'blur(8px)', borderBottom: '1px solid #ede9fe' }}>
            {back && <button onClick={onBack} style={{ color: dark ? '#c7d2e4' : '#8b5cf6' }}><ArrowLeft size={20} /></button>}
            <BookOpen size={20} style={{ color: dark ? '#c7d2e4' : '#8b5cf6' }} />
            <span className="font-semibold text-[15px] flex-1 truncate" style={dark ? { color: '#eef2f8' } : undefined}>{title}</span>
            {right}
            {!back && <button onClick={onClose} className="text-[13px]" style={{ color: dark ? '#a3b0c4' : '#94a3b8' }}>完成</button>}
        </div>
    );
}

function Section({ icon, title, children }: { icon?: React.ReactNode; title: string; children: React.ReactNode }) {
    return (
        <div className={`${PALETTE.card} p-4 mt-3`}>
            <div className={PALETTE.label}>{icon}{title}</div>
            {children}
        </div>
    );
}

function Select<T extends string>({ label, value, options, labels, onChange, placeholder }: {
    label: string; value: T; options: T[]; labels: Record<string, string>; onChange: (v: T) => void; placeholder?: string;
}) {
    return (
        <label className="flex-1">
            <span className="text-[11px] text-[#7d8ba1]">{label}</span>
            <select className={PALETTE.input} value={value} onChange={(e) => onChange(e.target.value as T)}>
                {placeholder && <option value="">{placeholder}</option>}
                {options.map((o) => <option key={o} value={o}>{labels[o] ?? o}</option>)}
            </select>
        </label>
    );
}
