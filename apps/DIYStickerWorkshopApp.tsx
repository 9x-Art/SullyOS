/**
 * DIY 贴纸工坊（独立 App）—— 从 sleepy 小手机 weapp 移植。
 *
 * 五步：① 选谁的脸 → ② 选套系 → ③ 生成整版 → ④ 切片预览 → ⑤ 归属入库。
 * 与现有「表情工坊」（桌宠捏人造型导出）完全独立：本 App 是 AI 锁脸生图 → 3×2 切片。
 *
 * 蓝本：D:/projects/sleepy/page-collection.js 的 paintSticker 状态机（React+TS 重写）。
 * 数据：P0 已建 custom_stickers 表 + blob_assets（putImageBlob 存图，mediaRef 令牌入库）。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useOS } from '../context/OSContext';
import type { CharacterProfile, CustomSticker } from '../types';
import { DB } from '../utils/db';
import { putImageBlob } from '../utils/blobRef';
import { targetToScope } from '../utils/stickerScope';
import { cutSheet3x2, type CutResult } from '../utils/stickerCut';
import { generateStickerSheet, type StickerSubject } from '../utils/stickerGen';
import {
    SK_PRESETS, skPresetCats, composeStickerPrompt, firstEmptyCustomSlot,
    sliceName, sliceEmotionKey,
    type StickerTarget, type StickerMode, type StickerGender,
} from '../utils/stickerPresets';
import {
    rememberSheet, getLatestRecoverableSheet, getSheetBlob, forgetSheetAndBlob,
    type SheetIndexEntry,
} from '../utils/customStickers';
import DIYStickerManager from '../components/DIYStickerManager';
import './diyStickerWorkshopApp.css';

const STEP_NAMES = ['', '选谁的脸', '选套系', '生成整版', '切片预览', '归属入库'];

interface SheetState {
    /** 整版原图 blob（切片用） */
    blob: Blob;
    /** 整版预览 URL（objectURL，需 revoke） */
    url: string;
    /** 切片结果（含每格 url） */
    slices: (CutResult & { url: string })[] | null;
    threshold: number;
    prompt: string;
    width: number;
    height: number;
}

interface WorkshopState {
    step: number;
    char: CharacterProfile | null;
    userName: string;
    target: StickerTarget | null;
    mode: StickerMode;
    genderPick: StickerGender | null;
    customLines: string[];
    customPicks: (number | null)[];
    busy: boolean;
    cutBusy: boolean;
    err: string;
    sheet: SheetState | null;
    removed: Record<number, boolean>;
    savedGroup: string;
    savedCount: number;
}

const freshState = (char: CharacterProfile | null, userName: string): WorkshopState => ({
    step: 1, char, userName, target: null, mode: 'builtin', genderPick: null,
    customLines: ['', '', '', '', '', ''], customPicks: [null, null, null, null, null, null],
    busy: false, cutBusy: false, err: '', sheet: null, removed: {},
    savedGroup: '', savedCount: 0,
});

/** 从角色性别推断男生版/女生版；用户档案无 gender 字段，用户侧默认女版可手动切。 */
function inferGender(char: CharacterProfile | null, target: StickerTarget | null): StickerGender {
    const g = String((char as any)?.gender || '').toLowerCase();
    if (target === 'user' || !char) return 'female';
    return g.includes('female') || g.includes('女') ? 'female' : 'male';
}

const DIYStickerWorkshopApp: React.FC = () => {
    const { characters, closeApp, activeCharacterId, userProfile } = useOS();
    const [st, setSt] = useState<WorkshopState>(() =>
        freshState(characters.find(c => c.id === activeCharacterId) || null, userProfile?.name || '你'));
    const stRef = useRef(st);
    stRef.current = st;
    const sheetRef = useRef<SheetState | null>(null);
    /** 当前整版对应的断点索引条目（入库/删除时用于清理） */
    const sheetEntryRef = useRef<SheetIndexEntry | null>(null);
    /** 顶部 tab：工坊 / 表情管理 */
    const [tab, setTab] = useState<'workshop' | 'manager'>('workshop');
    /** 可恢复的上一版整版（进步骤1时异步探测） */
    const [recoverable, setRecoverable] = useState<SheetIndexEntry | null>(null);

    const patch = useCallback((p: Partial<WorkshopState>) => setSt(prev => ({ ...prev, ...p })), []);

    // 进工坊时探测当前角色有无可恢复的整版（断点恢复：刷新免再花钱生成）。
    useEffect(() => {
        const charId = characters.find(c => c.id === activeCharacterId)?.id || '';
        if (!charId) { setRecoverable(null); return; }
        let alive = true;
        getLatestRecoverableSheet(charId).then(e => { if (alive) setRecoverable(e); });
        return () => { alive = false; };
    }, [characters, activeCharacterId, tab]);

    /** 恢复上一版整版 → 直接进步骤4重切，不再花钱生成。 */
    const doRecover = async () => {
        if (!recoverable) return;
        if (guardIdentity()) return;
        setSt(prev => ({ ...prev, busy: true, err: '' }));
        try {
            const blob = await getSheetBlob(recoverable);
            if (!blob) {
                setRecoverable(null);
                setSt(prev => ({ ...prev, busy: false, err: '上次整版图已丢失，请重新生成。' }));
                return;
            }
            const url = URL.createObjectURL(blob);
            if (sheetRef.current?.url) URL.revokeObjectURL(sheetRef.current.url);
            const sheet: SheetState = {
                blob, url, slices: null, threshold: 235, prompt: '',
                width: 0, height: 0,
            };
            sheetRef.current = sheet;
            sheetEntryRef.current = recoverable;
            setSt(prev => ({
                ...prev, busy: false, sheet, removed: {},
                target: recoverable.target, mode: recoverable.mode, genderPick: recoverable.genderPick,
                customPicks: [...recoverable.customPicks], customLines: [...recoverable.customLines],
                step: 4, err: '',
            }));
        } catch (e: any) {
            setSt(prev => ({ ...prev, busy: false, err: `恢复失败：${String(e?.message || e).slice(0, 120)}` }));
        }
    };

    // 身份竞态守卫：角色/用户身份变了 → 整流程重开，绝不把旧 sheet 存给新身份。
    const guardIdentity = useCallback((): boolean => {
        const cur = stRef.current;
        const charId = cur.char?.id || null;
        const liveId = characters.find(c => c.id === activeCharacterId)?.id || null;
        const liveName = userProfile?.name || '你';
        if (charId !== liveId || cur.userName !== liveName) {
            setSt(freshState(characters.find(c => c.id === liveId) || null, liveName));
            return true;
        }
        return false;
    }, [characters, activeCharacterId, userProfile?.name]);

    // 卸载时回收所有 objectURL，避免内存泄漏。
    useEffect(() => () => {
        if (sheetRef.current?.url) URL.revokeObjectURL(sheetRef.current.url);
        sheetRef.current?.slices?.forEach(s => { if (s.url) URL.revokeObjectURL(s.url); });
    }, []);

    const setTarget = (target: StickerTarget) => {
        patch({ target, step: 2, err: '', genderPick: inferGender(st.char, target) });
    };

    const setMode = (mode: StickerMode) => patch({ mode, err: '' });

    const toggleGender = (g: StickerGender) => patch({ genderPick: g });

    const setCustomLine = (idx: number, v: string) => {
        const clean = v.replace(/[\r\n]+/g, ' ').slice(0, 80);
        setSt(prev => {
            const lines = [...prev.customLines];
            const picks = [...prev.customPicks];
            lines[idx] = clean;
            if (clean.trim()) picks[idx] = null; // 文案与预设二选一
            return { ...prev, customLines: lines, customPicks: picks };
        });
    };

    const setCustomPick = (idx: number, pi: number | null) => {
        setSt(prev => {
            const lines = [...prev.customLines];
            const picks = [...prev.customPicks];
            picks[idx] = pi;
            if (pi != null) lines[idx] = ''; // 选预设就清空文案
            return { ...prev, customLines: lines, customPicks: picks };
        });
    };

    const goStep = (step: number) => patch({ step, err: '' });

    // ── 步骤 2 → 3：先过空槽拦截 ──
    const enterGenerate = () => {
        const cur = stRef.current;
        const empty = firstEmptyCustomSlot(cur.mode, cur.customLines.map((l, i) =>
            cur.customPicks[i] != null ? 'preset' : l));
        if (empty) {
            patch({ err: `第 ${empty} 格还是空的 —— 选一个预设情绪，或写一句英文动作。` });
            return;
        }
        goStep(3);
    };

    // ── 步骤 3：生成整版 ──
    const doGenerate = async () => {
        if (guardIdentity()) return;
        const cur = stRef.current;
        if (!cur.char && cur.target !== 'user') {
            patch({ err: '请先选一个角色。' });
            return;
        }
        const gender = cur.genderPick || inferGender(cur.char, cur.target);
        // 自定义模式下若选了预设，用预设英文替换该行文案
        const finalLines = cur.customLines.map((l, i) => {
            const pi = cur.customPicks[i];
            return pi != null && SK_PRESETS[pi] ? SK_PRESETS[pi]!.en : l;
        });
        const composed = composeStickerPrompt({
            target: cur.target!, mode: cur.mode, gender, customLines: finalLines,
        });

        const subjects: StickerSubject[] = [];
        if (cur.target === 'char' || cur.target === 'both') {
            subjects.push({ entityType: 'char', entityId: cur.char!.id, name: cur.char!.name });
        }
        if (cur.target === 'user' || cur.target === 'both') {
            subjects.push({ entityType: 'user', entityId: 'me', name: cur.userName });
        }

        patch({ busy: true, err: '' });
        try {
            const r = await generateStickerSheet({ subjects, prompt: composed.prompt, negative: composed.negative });
            if (!r.ok || !r.blob) {
                patch({ busy: false, err: r.message || '生成失败，请重试。' });
                return;
            }
            const url = URL.createObjectURL(r.blob);
            if (sheetRef.current?.url) URL.revokeObjectURL(sheetRef.current.url);
            const sheet: SheetState = {
                blob: r.blob, url, slices: null, threshold: 235,
                prompt: composed.prompt, width: r.width || 0, height: r.height || 0,
            };
            sheetRef.current = sheet;
            // 断点索引：整版 blob 另存一份，刷新后可免再花钱恢复（失败不影响本轮生成）
            const entry = await rememberSheet({
                blob: r.blob, target: cur.target!, mode: cur.mode, genderPick: cur.genderPick,
                customPicks: cur.customPicks, customLines: cur.customLines,
                ownerCharId: cur.char?.id || '',
            });
            sheetEntryRef.current = entry;
            setRecoverable(entry);
            setSt(prev => ({ ...prev, busy: false, sheet, removed: {}, step: 4, err: '' }));
        } catch (e: any) {
            patch({ busy: false, err: `生成异常：${String(e?.message || e).slice(0, 160)}` });
        }
    };

    // ── 步骤 4：切片（首次 + 重切共用一个函数） ──
    const doCut = async (sheet: SheetState, threshold: number) => {
        setSt(prev => ({ ...prev, cutBusy: true, err: '' }));
        try {
            const cells = await cutSheet3x2(sheet.blob, { threshold });
            // 先回收旧切片 url
            sheetRef.current?.slices?.forEach(s => { if (s.url) URL.revokeObjectURL(s.url); });
            const slices = cells.map(c => ({ ...c, url: c.blob ? URL.createObjectURL(c.blob) : '' }));
            const nextSheet = { ...sheet, slices, threshold };
            sheetRef.current = nextSheet;
            setSt(prev => ({ ...prev, sheet: nextSheet, cutBusy: false, err: '' }));
        } catch (e: any) {
            setSt(prev => ({ ...prev, cutBusy: false, err: `切片失败：${String(e?.message || e).slice(0, 160)}` }));
        }
    };

    // 进步骤 4 时若还没切片，触发首次切片（effect 而非渲染中 setState）。
    useEffect(() => {
        if (st.step === 4 && st.sheet && !st.sheet.slices && !st.cutBusy) {
            void doCut(st.sheet, st.sheet.threshold);
        }
    }, [st.step, st.sheet, st.cutBusy]);

    const toggleRemoved = (idx: number) => setSt(prev => {
        const removed = { ...prev.removed };
        if (removed[idx]) delete removed[idx]; else removed[idx] = true;
        return { ...prev, removed };
    });

    const validSlices = (st.sheet?.slices || []).filter(s => !s.empty && !st.removed[s.sliceIndex] && s.blob);

    // ── 步骤 5：归属入库（先图后记录，整批写） ──
    const doSave = async () => {
        if (guardIdentity()) return;
        const cur = stRef.current;
        if (!cur.sheet?.slices || !validSlices.length) {
            patch({ err: '至少要有一张有效贴纸才能入库。' });
            return;
        }
        const charId = cur.char?.id || '';
        const groupName = cur.target === 'both'
            ? `贴纸工坊 · ${cur.char?.name || 'TA'} × 我们`
            : cur.target === 'char' ? `贴纸工坊 · ${cur.char?.name || 'TA'}` : '贴纸工坊 · 我的';
        // 专属语义：char/both 归属该角色（global=false）；user 本人贴纸设为通用（global=true）。
        // 同时落库 scope 三态三态（user/char/couple），供 prompt 让角色知道表情归属、供权限判断；
        // 旧 global/ownerCharId 字段继续写，保证备份与旧版本回退可读。
        const global = cur.target === 'user';
        const scope = targetToScope(cur.target!);
        const gender = cur.genderPick || inferGender(cur.char, cur.target);

        patch({ busy: true, err: '' });
        try {
            const now = Date.now();
            const records: CustomSticker[] = [];
            for (const s of validSlices) {
                const imageRef = await putImageBlob(s.blob!);
                records.push({
                    id: `stk_${now}_${s.sliceIndex}_${Math.random().toString(36).slice(2, 7)}`,
                    name: sliceName({
                        target: cur.target!, mode: cur.mode, gender,
                        customPicks: cur.customPicks, customLines: cur.customLines,
                        sliceIndex: s.sliceIndex,
                    }),
                    mediaRef: imageRef,
                    // user 本人贴纸不绑定任何角色（ownerCharId 留空），避免下游按 ownerCharId 误归属给 char；
                    // char/couple 才绑当前角色。scope/global 是权威归属字段。
                    ownerCharId: scope === 'user' ? '' : charId,
                    global,
                    scope,
                    group: groupName,
                    emotion: sliceEmotionKey({ target: cur.target!, gender, sliceIndex: s.sliceIndex }),
                    source: 'workshop',
                    createdAt: now + s.sliceIndex,
                    width: s.width,
                    height: s.height,
                });
            }
            await DB.saveCustomStickers(records);
            // 入库成功：清掉该整版断点（切片已落库，整版原图不再需要保留）
            if (sheetEntryRef.current) {
                await forgetSheetAndBlob(sheetEntryRef.current.sheetRef);
                sheetEntryRef.current = null;
                setRecoverable(null);
            }
            patch({ busy: false, savedGroup: groupName, savedCount: records.length, step: 5, err: '' });
        } catch (e: any) {
            patch({ busy: false, err: `入库失败：${String(e?.message || e).slice(0, 160)}` });
        }
    };

    const restart = () => {
        if (sheetRef.current?.url) URL.revokeObjectURL(sheetRef.current.url);
        sheetRef.current?.slices?.forEach(s => { if (s.url) URL.revokeObjectURL(s.url); });
        sheetRef.current = null;
        setSt(freshState(characters.find(c => c.id === activeCharacterId) || null, userProfile?.name || '你'));
    };

    const catList = skPresetCats();

    return <div className="dsw-app">
        <header className="dsw-head">
            <button type="button" className="dsw-head-x" onClick={closeApp} aria-label="关闭">✕</button>
            <b>贴纸工坊</b>
            <span className="dsw-head-step">{tab === 'workshop' && st.step > 0 && st.step <= 5 ? `${st.step}/5` : ''}</span>
        </header>

        <div className="dsw-tabs">
            <button type="button" className={tab === 'workshop' ? 'is-on' : ''} onClick={() => setTab('workshop')}>✨ 做贴纸</button>
            <button type="button" className={tab === 'manager' ? 'is-on' : ''} onClick={() => setTab('manager')}>🖼 表情管理</button>
        </div>

        {tab === 'manager' ? <DIYStickerManager /> : <>

        <div className="dsw-banner">
            <div className="dsw-banner-title">做成你们自己的小表情 ✿</div>
            <div className="dsw-banner-sub">锁住脸 · 选套系 · 一次生成六张贴纸</div>
            <div className="dsw-steps">
                {STEP_NAMES.slice(1).map((name, i) => (
                    <span key={i} className={`dsw-step-dot ${st.step === i + 1 ? 'is-active' : ''} ${st.step > i + 1 ? 'is-done' : ''}`}>
                        <i>{i + 1}</i><em>{name}</em>
                    </span>
                ))}
            </div>
        </div>

        <div className="dsw-body">
            {st.err && <div className="dsw-err">⚠ {st.err}</div>}

            {/* 步骤 1：选谁的脸 */}
            {st.step === 1 && <section className="dsw-section">
                {recoverable && <div className="dsw-recover">
                    <div>
                        <b>还有一版没存完的整版</b>
                        <small>{new Date(recoverable.at).toLocaleString()} · 可直接接着切片，不用再花钱生成</small>
                    </div>
                    <button type="button" disabled={st.busy} onClick={doRecover}>继续上次 →</button>
                </div>}
                <h3 className="dsw-q">① 这次贴纸里，是谁的脸？</h3>
                <div className="dsw-target-grid">
                    <button type="button" className={`dsw-target ${st.target === 'char' ? 'is-on' : ''}`}
                        disabled={!st.char} onClick={() => setTarget('char')}>
                        <span className="dsw-target-emoji">🫥</span>
                        <b>{st.char?.name || 'TA'}</b>
                        <small>只做 TA 一个人的表情</small>
                    </button>
                    <button type="button" className={`dsw-target ${st.target === 'user' ? 'is-on' : ''}`}
                        onClick={() => setTarget('user')}>
                        <span className="dsw-target-emoji">🙂</span>
                        <b>我</b>
                        <small>只做我自己的表情</small>
                    </button>
                    <button type="button" className={`dsw-target ${st.target === 'both' ? 'is-on' : ''}`}
                        disabled={!st.char} onClick={() => setTarget('both')}>
                        <span className="dsw-target-emoji">💞</span>
                        <b>{st.char ? `${st.char.name} × 我` : '两人'}</b>
                        <small>我俩的合体表情</small>
                    </button>
                </div>
                <label className="dsw-field">
                    <span>主角角色</span>
                    <select value={st.char?.id || ''} onChange={e => {
                        const c = characters.find(x => x.id === e.target.value) || null;
                        setSt(prev => ({ ...prev, char: c, target: null, genderPick: null }));
                    }}>
                        <option value="">{characters.length ? '请选择' : '还没有角色'}</option>
                        {characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                </label>
                <p className="dsw-hint">贴纸必须锁脸：请先在「生图设置」里给主角上传参考脸图或填公网直链，否则无法生成。</p>
                <button type="button" className="dsw-primary" disabled={!st.target} onClick={() => goStep(2)}>下一步 · 选套系 →</button>
            </section>}

            {/* 步骤 2：选套系 */}
            {st.step === 2 && <section className="dsw-section">
                <h3 className="dsw-q">② 选一套表情动作</h3>
                <div className="dsw-mode-tabs">
                    <button type="button" className={st.mode === 'builtin' ? 'is-on' : ''} onClick={() => setMode('builtin')}>内置套系</button>
                    <button type="button" className={st.mode === 'custom' ? 'is-on' : ''} onClick={() => setMode('custom')}>自定义六格</button>
                </div>

                {st.mode === 'builtin' ? <div className="dsw-builtin">
                    <p className="dsw-hint">六格固定动作，一次生成：{st.target === 'both' ? '抱抱 / 捏脸 / 早安 / 晚安 / 好耶 / 摸头' : '早安 / 晚安 / 要抱抱 / 生气 / 好耶 / ' + (st.genderPick === 'female' ? '害羞' : '摸摸')}</p>
                    <div className="dsw-gender-row">
                        <span>人物版式</span>
                        <button type="button" className={st.genderPick === 'male' ? 'is-on' : ''} onClick={() => toggleGender('male')}>男生版</button>
                        <button type="button" className={st.genderPick === 'female' ? 'is-on' : ''} onClick={() => toggleGender('female')}>女生版</button>
                    </div>
                </div> : <div className="dsw-custom">
                    <p className="dsw-hint">每格选一个预设情绪，或亲手写一句英文动作（≤80 字）。六格都要填。</p>
                    {st.customLines.map((line, i) => (
                        <div className="dsw-custom-slot" key={i}>
                            <span className="dsw-slot-no">{i + 1}</span>
                            <select value={st.customPicks[i] ?? ''} onChange={e => {
                                const v = e.target.value;
                                setCustomPick(i, v === '' ? null : Number(v));
                            }}>
                                <option value="">— 自定义 —</option>
                                {catList.map(cat => (
                                    <optgroup key={cat} label={cat}>
                                        {SK_PRESETS.map((p, pi) => p.cat === cat
                                            ? <option key={pi} value={pi}>{p.zh}</option> : null)}
                                    </optgroup>
                                ))}
                            </select>
                            <input type="text" value={line} placeholder={st.customPicks[i] != null ? '已选预设，可忽略' : 'e.g. waving excitedly'}
                                onChange={e => setCustomLine(i, e.target.value)} />
                        </div>
                    ))}
                </div>}
                <div className="dsw-actions">
                    <button type="button" className="dsw-ghost" onClick={() => goStep(1)}>← 上一步</button>
                    <button type="button" className="dsw-primary" onClick={enterGenerate}>下一步 · 生成 →</button>
                </div>
            </section>}

            {/* 步骤 3：生成整版 */}
            {st.step === 3 && <section className="dsw-section">
                <h3 className="dsw-q">③ 生成贴纸整版</h3>
                <p className="dsw-hint">将按锁脸参考图生成一张 3×2 的六格贴纸整版。这是花钱操作，请确认主角和套系无误。</p>
                <div className="dsw-summary">
                    <div><span>主角</span><b>{st.target === 'user' ? '我' : st.char?.name || 'TA'}{st.target === 'both' ? ' × 我' : ''}</b></div>
                    <div><span>套系</span><b>{st.mode === 'custom' ? '自定义六格' : '内置套系'}</b></div>
                    <div><span>版式</span><b>{st.genderPick === 'female' ? '女生版' : '男生版'}</b></div>
                </div>
                <div className="dsw-actions">
                    <button type="button" className="dsw-ghost" disabled={st.busy} onClick={() => goStep(2)}>← 改套系</button>
                    <button type="button" className="dsw-primary" disabled={st.busy} onClick={doGenerate}>
                        {st.busy ? '生成中…请稍候' : '✨ 开始生成整版'}
                    </button>
                </div>
            </section>}

            {/* 步骤 4：切片预览 */}
            {st.step === 4 && st.sheet && <section className="dsw-section">
                <h3 className="dsw-q">④ 切片预览</h3>
                <p className="dsw-hint">已自动去背切成 6 张。空格会标红；不想要的单片可以点掉。</p>
                <div className="dsw-threshold">
                    <label>去背阈值 <b>{st.sheet.threshold}</b></label>
                    <input type="range" min={200} max={250} value={st.sheet.threshold}
                        disabled={st.cutBusy}
                        onChange={e => patch({ sheet: { ...st.sheet!, threshold: Number(e.target.value) } })} />
                    <button type="button" disabled={st.cutBusy} onClick={() => void doCut(st.sheet!, st.sheet!.threshold)}>
                        {st.cutBusy ? '重切中…' : '按此阈值重切'}
                    </button>
                </div>
                <div className="dsw-cut-grid">
                    {(st.sheet.slices || Array.from({ length: 6 }, (_, i) => ({ sliceIndex: i, empty: true, url: '', blob: null, width: 0, height: 0, bbox: null }))).map(s => (
                        <div key={s.sliceIndex}
                            className={`dsw-cut-cell ${s.empty ? 'is-empty' : ''} ${st.removed[s.sliceIndex] ? 'is-removed' : ''}`}>
                            <span className="dsw-cut-no">{s.sliceIndex + 1}</span>
                            {s.empty ? <span className="dsw-cut-empty">这一格是空的</span>
                                : s.url ? <img src={s.url} alt={`贴纸 ${s.sliceIndex + 1}`} /> : null}
                            {!s.empty && (
                                <button type="button" onClick={() => toggleRemoved(s.sliceIndex)}>
                                    {st.removed[s.sliceIndex] ? '要回来' : '不用这张'}
                                </button>
                            )}
                        </div>
                    ))}
                </div>
                <p className="dsw-valid">{validSlices.length} 张有效{validSlices.length === 0 ? ' · 至少留一张才能入库' : ''}</p>
                <div className="dsw-actions">
                    <button type="button" className="dsw-ghost" disabled={st.cutBusy} onClick={() => {
                        if (st.sheet?.url) URL.revokeObjectURL(st.sheet.url);
                        sheetRef.current = null;
                        goStep(3);
                    }}>← 重新生成</button>
                    <button type="button" className="dsw-primary" disabled={st.cutBusy || validSlices.length === 0}
                        onClick={() => goStep(5)}>下一步 · 入库 →</button>
                </div>
            </section>}

            {/* 步骤 5：归属入库 */}
            {st.step === 5 && <section className="dsw-section">
                {st.savedCount > 0 ? <div className="dsw-done">
                    <div className="dsw-done-emoji">🎉</div>
                    <h3>存好啦！</h3>
                    <p>{st.savedCount} 张贴纸已存入「{st.savedGroup}」</p>
                    <div className="dsw-actions">
                        <button type="button" className="dsw-ghost" onClick={restart}>再做一批</button>
                        <button type="button" className="dsw-primary" onClick={closeApp}>完成</button>
                    </div>
                </div> : <div className="dsw-save">
                    <h3 className="dsw-q">⑤ 归属入库</h3>
                    <p className="dsw-hint">
                        {st.target === 'user' ? '这批是「我」的通用表情，所有角色会话都能用。'
                            : st.target === 'both' ? `这批只属于你与 ${st.char?.name || 'TA'} 的会话，不进其他角色。`
                                : `这批专属 ${st.char?.name || 'TA'}，只有 TA 的会话能用。`}
                    </p>
                    <div className="dsw-save-meta">
                        <div><span>分组</span><b>{st.target === 'both' ? `贴纸工坊 · ${st.char?.name || 'TA'} × 我们` : st.target === 'char' ? `贴纸工坊 · ${st.char?.name || 'TA'}` : '贴纸工坊 · 我的'}</b></div>
                        <div><span>可见范围</span><b>{st.target === 'user' ? '通用' : '角色专属'}</b></div>
                        <div><span>张数</span><b>{validSlices.length}</b></div>
                    </div>
                    <div className="dsw-actions">
                        <button type="button" className="dsw-ghost" disabled={st.busy} onClick={() => goStep(4)}>← 返回预览</button>
                        <button type="button" className="dsw-primary" disabled={st.busy} onClick={doSave}>
                            {st.busy ? '入库中…' : `确认存入 ${validSlices.length} 张`}
                        </button>
                    </div>
                </div>}
            </section>}
        </div>
        </>}
    </div>;
};

export default DIYStickerWorkshopApp;
