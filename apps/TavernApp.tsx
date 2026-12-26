/**
 * 酒馆 App（P0 试点，2026-12-20）
 *
 * SillyTavern 式长文小说体沙盒：选角色 → 开会话 → 一楼层一整段小说。
 * 与主聊天 messages / MessageItem 完全隔离（独立 tavern_sessions / tavern_messages 表）。
 * P1 将在本视图接入「正则标记 → HTML 卡片」渲染与酒馆预设导入。
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useOS } from '../context/OSContext';
import { CharacterProfile, TavernMessage, TavernSession } from '../types';
import { DB } from '../utils/db';
import { buildTavernSystemPrompt, callTavernChat, collectTavernWorldbook } from '../utils/tavernEngine';
import { parseTavernMarkup } from '../utils/tavernRules';
import { toMountedWorldbook } from '../utils/worldbook';
import { importTavernCharacterCard } from '../utils/tavernCard';
import { buildMemoryContext } from '../utils/memoryPalace/buildMemoryContext';
import {
    parseTavernPreset, expandTavernPreset, loadTavernPresets, saveTavernPresets,
    activeTavernPreset, type TavernPreset,
} from '../utils/tavernPreset';
import {
    loadTavernRegex, saveTavernRegex, importTavernRegex, applyTavernOutputRegex,
    exportTavernRegex,
} from '../utils/tavernRegex';
import type { RegexRule } from '../utils/regexEngine';
import { settleTavernToPalace, getSettledMessageIds } from '../utils/tavernMemory';
import TavernCard from '../components/tavern/TavernCard';
import { pickTavernEventCard } from '../utils/tavernRandomCards';

const uid = () => `tv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const TavernApp: React.FC = () => {
    const { characters, userProfile, apiConfig, addToast, closeApp, addCharacter, updateCharacter, worldbooks, addWorldbook } = useOS();

    const [sessions, setSessions] = useState<TavernSession[]>([]);
    const [activeId, setActiveId] = useState<string | null>(null);
    const [messages, setMessages] = useState<TavernMessage[]>([]);
    const [showPicker, setShowPicker] = useState(false);
    const [showPreset, setShowPreset] = useState(false);
    const [importing, setImporting] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);
    // P2-A：酒馆预设（独立体系，localStorage sullyos_ 前缀自动进备份）
    const [presets, setPresets] = useState<TavernPreset[]>(() => loadTavernPresets());
    const presetFileRef = useRef<HTMLInputElement>(null);
    const activePreset = activeTavernPreset(presets);
    // P2-B：酒馆专属正则脚本（隔离于主聊正则）
    const [regexRules, setRegexRules] = useState<RegexRule[]>(() => loadTavernRegex());
    const regexFileRef = useRef<HTMLInputElement>(null);
    const [input, setInput] = useState('');
    const [busy, setBusy] = useState(false);
    const [settling, setSettling] = useState(false);
    // 楼层编辑：editingId 指向正在改的楼层，editText 是草稿
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editText, setEditText] = useState('');
    // P2-C：已沉淀楼层数（进入会话/沉淀后刷新）
    const [settledCount, setSettledCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const bottomRef = useRef<HTMLDivElement>(null);
    // 同步发送锁：busy 是 state、setBusy 要等重渲染才生效，连点两下会两次都过 busy 检查而双发。
    const sendLockRef = useRef(false);

    const activeSession = sessions.find(s => s.id === activeId) || null;
    const activeChar: CharacterProfile | undefined = characters.find(c => c.id === activeSession?.charId);
    // 随机事件卡：会话档位；导入了预设 / 有启用的正则时按用户自己的规则走，内置卡让位。
    const eventCardMode = activeSession?.settings?.eventCardMode || 'normal';
    const builtinEventCardsAllowed = !activePreset && !regexRules.some(r => r.enabled);

    const loadSessions = useCallback(async () => {
        try {
            setSessions(await DB.getAllTavernSessions());
        } catch (e) {
            console.warn('[Tavern] 会话加载失败:', e);
            addToast('酒馆会话加载失败，请稍后再试');
        } finally {
            setLoading(false);
        }
    }, [addToast]);

    useEffect(() => { loadSessions(); }, [loadSessions]);

    const openSession = useCallback(async (id: string) => {
        setActiveId(id);
        setMessages([]);
        try {
            setMessages(await DB.getTavernMessages(id));
            setSettledCount(getSettledMessageIds(id).length);
        } catch (e) {
            console.warn('[Tavern] 楼层加载失败:', e);
            addToast('酒馆楼层加载失败');
        }
    }, [addToast]);

    useEffect(() => {
        if (activeId) bottomRef.current?.scrollIntoView({ block: 'end' });
    }, [messages.length, activeId]);

    /** 时间戳严格递增，避免同毫秒落库撞出乱序。 */
    const nextTs = (list: TavernMessage[]) => Math.max(Date.now(), (list[list.length - 1]?.createdAt || 0) + 1);

    const createSession = async (char: CharacterProfile) => {
        const now = Date.now();
        const session: TavernSession = {
            id: uid(),
            charId: char.id,
            charName: char.name,
            title: `与${char.name}的故事`,
            createdAt: now,
            updatedAt: now,
        };
        try {
            await DB.saveTavernSession(session);
            setShowPicker(false);
            await loadSessions();
            setMessages([]);
            setActiveId(session.id);
        } catch (e) {
            console.error('[Tavern] 建会话失败:', e);
            addToast('新建会话失败，请重试');
        }
    };

    /** 更新当前会话的写作设置（叙事/篇幅/文风），即时存库，下一次回复生效。 */
    const updateSessionSetting = async (
        key: 'narrationMode' | 'lengthMode' | 'styleMode' | 'eventCardMode',
        value: string,
    ) => {
        if (!activeSession) return;
        const updated: TavernSession = {
            ...activeSession,
            settings: { ...(activeSession.settings || {}), [key]: value },
        };
        setSessions(prev => [updated, ...prev.filter(s => s.id !== updated.id)]);
        try {
            await DB.saveTavernSession(updated);
        } catch (e) {
            console.error('[Tavern] 保存会话设置失败:', e);
            addToast('设置保存失败');
        }
    };

    /** 酒馆卡快捷导入：复用 tavernCard.ts，角色 + 随卡世界书一起入库。 */
    const importCard = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setImporting(true);
        try {
            const raw = await file.text();
            const conv = importTavernCharacterCard(raw, `${file.name.replace(/\.json$/i, '')} 的世界书`);
            const library = new Map(worldbooks.map(b => [b.id, b]));
            const mounted: NonNullable<CharacterProfile['mountedWorldbooks']> = [];
            for (const wb of conv.worldbooks) {
                if (!library.has(wb.id)) { await addWorldbook(wb); library.set(wb.id, wb); }
                mounted.push(toMountedWorldbook(library.get(wb.id) ?? wb));
            }
            const blank = await addCharacter();
            await updateCharacter(blank.id, {
                name: conv.name,
                avatar: conv.avatar || blank.avatar,
                description: '',
                systemPrompt: conv.systemPrompt || '你是一个温柔、拟人化的AI伴侣。',
                worldview: conv.worldview || undefined,
                memories: [],
                mountedWorldbooks: mounted,
            });
            addToast(`酒馆卡「${conv.name}」已导入（含 ${mounted.length} 本世界书）`, 'success');
        } catch (err) {
            console.error('[Tavern] 酒馆卡导入失败:', err);
            addToast(`导入失败：${err instanceof Error ? err.message : String(err)}`);
        } finally {
            setImporting(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    /** P2-A：导入 SillyTavern 预设 JSON（新版 prompts[] / 老版 system_prompt 都支持） */
    const importPreset = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const raw = await file.text();
            const preset = parseTavernPreset(raw, `tp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
            const next = [...presets.map(p => ({ ...p, enabled: false })), preset]; // 新导入的自动启用
            setPresets(next);
            saveTavernPresets(next);
            addToast(`酒馆预设「${preset.name}」已导入并启用（${preset.stats.totalEntries} 条，${preset.stats.depthEntries} 条深度注入）`, 'success');
        } catch (err) {
            console.error('[Tavern] 预设导入失败:', err);
            addToast(`预设导入失败：${err instanceof Error ? err.message : String(err)}`);
        } finally {
            if (presetFileRef.current) presetFileRef.current.value = '';
        }
    };

    /** P2-A：启用/停用某预设（互斥，最多一个生效） */
    const togglePreset = (id: string) => {
        const target = presets.find(p => p.id === id);
        if (!target) return;
        const next = presets.map(p => ({ ...p, enabled: p.id === id ? !target.enabled : false }));
        setPresets(next);
        saveTavernPresets(next);
    };

    /** P2-A：删除预设 */
    const removePreset = (id: string) => {
        const next = presets.filter(p => p.id !== id);
        setPresets(next);
        saveTavernPresets(next);
        addToast('预设已删除');
    };

    /** P2-A：导出预设（原样 JSON，可再导入） */
    const exportPreset = (p: TavernPreset) => {
        try {
            const blob = new Blob([p.rawJson], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${p.name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (e) {
            addToast('导出失败');
        }
    };

    /** P2-B：导入 ST 正则脚本（只取 AI Output 输出正则，纯文本替换不渲染 HTML） */
    const importRegex = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
            const raw = await file.text();
            const { rules, info } = importTavernRegex(raw, regexRules);
            setRegexRules(rules);
            saveTavernRegex(rules);
            addToast(`正则脚本已导入：新增 ${info.added} 条，跳过 ${info.skipped} 条（非输出层）`, 'success');
        } catch (err) {
            console.error('[Tavern] 正则导入失败:', err);
            addToast(`正则导入失败：${err instanceof Error ? err.message : String(err)}`);
        } finally {
            if (regexFileRef.current) regexFileRef.current.value = '';
        }
    };

    /** P2-B：删除一条正则 */
    const removeRegex = (id: string) => {
        const next = regexRules.filter(r => r.id !== id);
        setRegexRules(next);
        saveTavernRegex(next);
    };

    /** P2-B：切换正则启停 */
    const toggleRegex = (id: string) => {
        const next = regexRules.map(r => r.id === id ? { ...r, enabled: !r.enabled } : r);
        setRegexRules(next);
        saveTavernRegex(next);
    };

    /** P2-B：导出正则为 ST 兼容 JSON */
    const exportRegex = () => {
        if (regexRules.length === 0) return;
        try {
            const blob = new Blob([exportTavernRegex(regexRules)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'tavern_regex_scripts.json';
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch { addToast('正则导出失败'); }
    };

    const deleteSession = async () => {
        if (!activeSession) return;
        if (!window.confirm(`删除「${activeSession.title}」及其全部楼层？此操作不可恢复。`)) return;
        try {
            await DB.deleteTavernSession(activeSession.id);
            setActiveId(null);
            setMessages([]);
            await loadSessions();
            addToast('会话已删除');
        } catch (e) {
            console.error('[Tavern] 删除会话失败:', e);
            addToast('删除失败，请重试');
        }
    };

    /**
     * 生成一层回复并落库。history 不含本轮 userText 对应的楼层（callTavernChat 会自行 append userText）；
     * userMsg 是已落库的用户楼层，用于成功后拼回楼层列表。send 与失败重试共用这一条路径。
     */
    const generateReply = async (
        session: TavernSession,
        char: CharacterProfile,
        history: TavernMessage[],
        userText: string,
        userMsg: TavernMessage,
    ) => {
        // P1 读方向：世界书（角色挂载） + 记忆宫殿召回，全部复用现成函数
        const wb = collectTavernWorldbook(char, userProfile, history);
        let memoryText = '';
        try {
            const mem = await buildMemoryContext({
                charId: char.id,
                charName: char.name,
                enabled: char.memoryPalaceEnabled,
                charEmbeddingConfig: char.embeddingConfig,
                personalityStyle: char.personalityStyle,
                ruminationTendency: char.ruminationTendency,
                userName: userProfile?.name,
                queryHint: userText,
                entryPoint: 'tavern',
                scopes: ['private', 'shared'],
            });
            memoryText = mem.context || '';
        } catch (e) {
            // 记忆召回失败不阻塞故事本身（旁路既有口径）
            console.warn('[Tavern] 记忆召回失败（不影响本次回复）:', e);
        }
        // P2-A：启用的酒馆预设展开（RELATIVE 进 system prompt，ABSOLUTE 进 depth 注入）
        const expanded = expandTavernPreset(activePreset);
        const systemPrompt = buildTavernSystemPrompt(char, userProfile, {
            worldbookText: wb.systemText,
            memoryText,
            presetText: expanded.systemText,
            // 预设若含完整写作类 system 条目，让预设接管写作约定，避免和内置小说体约定打架
            presetOverridesStyle: Boolean(expanded.systemText && expanded.systemText.length > 200),
            // 会话级写作设置（叙事干预/篇幅/文风），独立于预设管线
            narrationMode: session.settings?.narrationMode,
            lengthMode: session.settings?.lengthMode,
            styleMode: session.settings?.styleMode,
        });
        const reply = await callTavernChat({
            api: apiConfig,
            systemPrompt,
            history,
            userText,
            depthEntries: wb.depthEntries,
            presetDepthEntries: expanded.depthEntries,
        });
        const botMsg: TavernMessage = {
            id: uid(), sessionId: session.id, role: 'assistant', content: reply, createdAt: nextTs([...history, userMsg]),
        };
        await DB.saveTavernMessage(botMsg);
        setMessages([...history, userMsg, botMsg]);
        const updated = { ...session, updatedAt: Date.now() };
        setSessions(prev => [updated, ...prev.filter(s => s.id !== updated.id)]);
        await DB.saveTavernSession(updated);
    };

    const send = async () => {
        const text = input.trim();
        // busy 是 state、setBusy 要等重渲染才生效，同一任务里连点两下会两次都过 busy 检查而双发。
        // 同步占位挡住第二下；生成结束（成功或失败）立即放开，不耽误下一条。
        if (!text || busy || sendLockRef.current) return;
        if (!activeSession || !activeChar) { addToast('请先选择一个会话'); return; }
        if (!apiConfig.apiKey || !apiConfig.baseUrl) { addToast('请先在「设置 → API」里配置主 API'); return; }
        sendLockRef.current = true;
        setInput('');
        setBusy(true);
        const history = messages.slice();
        const userMsg: TavernMessage = { id: uid(), sessionId: activeSession.id, role: 'user', content: text, createdAt: nextTs(history) };
        setMessages([...history, userMsg]);
        try {
            await DB.saveTavernMessage(userMsg);
            await generateReply(activeSession, activeChar, history, text, userMsg);
        } catch (e) {
            console.error('[Tavern] 生成失败:', e);
            addToast(`生成失败：${e instanceof Error ? e.message : String(e)}`);
            // 用户输入已落库，保留在楼层里（回滚会造成「界面没有、重进却有」的不一致）。
            // 末尾停在 user 楼层 → 输入区出现「重试」按钮，复用这条重跑。
        } finally {
            setBusy(false);
            sendLockRef.current = false;
        }
    };

    /** 生成失败后重试：复用最后一条 user 楼层重新生成，不重复落库用户输入。 */
    const retry = async () => {
        if (busy || sendLockRef.current || !activeSession || !activeChar) return;
        const last = messages[messages.length - 1];
        if (!last || last.role !== 'user') return;
        const history = messages.slice(0, -1);
        sendLockRef.current = true;
        setBusy(true);
        try {
            await generateReply(activeSession, activeChar, history, last.content, last);
        } catch (e) {
            console.error('[Tavern] 重试失败:', e);
            addToast(`重试失败：${e instanceof Error ? e.message : String(e)}`);
        } finally {
            setBusy(false);
            sendLockRef.current = false;
        }
    };

    // 末尾停在 user 楼层 = 上一段没生成成功 → 给「重试」入口
    const canRetry = !busy && messages.length > 0 && messages[messages.length - 1]?.role === 'user';

    /** 开始编辑某楼层：把原文塞进草稿。 */
    const startEdit = (m: TavernMessage) => {
        setEditingId(m.id);
        setEditText(m.content);
    };

    /** 保存编辑：saveTavernMessage 的 put 按 id 覆盖，只改 content，不动其余字段。 */
    const saveEdit = async () => {
        if (!editingId || !editText.trim()) return;
        const target = messages.find(m => m.id === editingId);
        if (!target) { setEditingId(null); return; }
        const updated: TavernMessage = { ...target, content: editText };
        setMessages(prev => prev.map(m => m.id === updated.id ? updated : m));
        setEditingId(null);
        try {
            await DB.saveTavernMessage(updated);
        } catch (e) {
            console.error('[Tavern] 编辑楼层失败:', e);
            addToast('编辑保存失败');
        }
    };

    /** 删除单条楼层（只删这一条，后面的保留），同步刷新本地列表。 */
    const deleteFloor = async (id: string) => {
        if (busy) return;
        try {
            await DB.deleteTavernMessage(id);
            setMessages(prev => prev.filter(m => m.id !== id));
            if (editingId === id) setEditingId(null);
        } catch (e) {
            console.error('[Tavern] 删除楼层失败:', e);
            addToast('删除失败');
        }
    };

    /** 重生成最后一层：删掉最后一条 assistant，用它前面最近的一条 user 楼层重跑。仅末尾是 assistant 时可用。 */
    const reroll = async () => {
        if (busy || sendLockRef.current || !activeSession || !activeChar) return;
        const last = messages[messages.length - 1];
        if (!last || last.role !== 'assistant') return;
        // 从末尾 assistant 往前找最近一条 user，history 严格取它之前的楼层（callTavernChat 会 append userText）
        const kept = messages.slice(0, -1); // 先摘掉末尾 assistant，界面保留到这里
        let userIdx = -1;
        for (let i = kept.length - 1; i >= 0; i--) { if (kept[i].role === 'user') { userIdx = i; break; } }
        if (userIdx < 0) return;
        const userMsg = kept[userIdx];
        const history = kept.slice(0, userIdx);
        sendLockRef.current = true;
        setBusy(true);
        const visible = [...kept.slice(0, userIdx), userMsg]; // 移除旧 assistant 与多余尾巴，界面到那条 user 为止
        setMessages(visible);
        try {
            await DB.deleteTavernMessage(last.id);
            // 若 userMsg 之后还有残留楼层（异常配对），一并从库里删掉，保持界面与库一致
            for (const extra of kept.slice(userIdx + 1)) await DB.deleteTavernMessage(extra.id);
            await generateReply(activeSession, activeChar, history, userMsg.content, userMsg);
        } catch (e) {
            console.error('[Tavern] 重生失败:', e);
            addToast(`重生失败：${e instanceof Error ? e.message : String(e)}`);
        } finally {
            setBusy(false);
            sendLockRef.current = false;
        }
    };

    const canReroll = !busy && messages.length > 0 && messages[messages.length - 1]?.role === 'assistant';

    /** P2-C：手动把当前会话楼层沉淀到记忆宫殿（不推进主聊水位、不写 char.memories） */
    const settleMemory = async () => {
        if (!activeSession || !activeChar || settling) return;
        setSettling(true);
        try {
            const result = await settleTavernToPalace(activeChar, userProfile, activeSession.id, messages);
            addToast(result.message || `沉淀完成（${result.stored} 条）`, result.status === 'error' || result.status === 'lightllm_missing' || result.status === 'embedding_missing' || result.status === 'palace_disabled' ? undefined : 'success');
            setSettledCount(getSettledMessageIds(activeSession.id).length);
        } finally {
            setSettling(false);
        }
    };

    // ── 会话列表 ──
    if (!activeId) {
        return (
            <div className="h-full w-full flex flex-col bg-[#14111c] text-slate-200">
                <div className="flex items-center gap-3 px-4 pt-5 pb-3 border-b border-white/10">
                    <button onClick={closeApp} className="rounded-lg px-2 py-1 text-slate-400 hover:text-white text-sm">‹ 返回</button>
                    <div className="flex-1">
                        <div className="text-base font-medium text-amber-100">酒馆</div>
                        <div className="text-[10px] text-slate-500">长文故事流 · 试点沙盒（与主聊天隔离）</div>
                    </div>
                    <button onClick={() => setShowPreset(true)} className="rounded-lg border border-white/10 text-slate-400 px-2 py-1.5 text-xs">预设</button>
                    <button onClick={() => fileInputRef.current?.click()} disabled={importing} className="rounded-lg border border-white/10 text-slate-400 px-2 py-1.5 text-xs disabled:opacity-40">{importing ? '导入中…' : '导入卡'}</button>
                    <button onClick={() => setShowPicker(true)} className="rounded-lg bg-amber-500/20 border border-amber-400/30 text-amber-200 px-3 py-1.5 text-xs">＋ 新会话</button>
                </div>
                <input ref={fileInputRef} type="file" accept=".json,application/json" onChange={importCard} className="hidden" />
                <input ref={presetFileRef} type="file" accept=".json,application/json" onChange={importPreset} className="hidden" />
                <input ref={regexFileRef} type="file" accept=".json,application/json" onChange={importRegex} className="hidden" />
                <div className="flex-1 overflow-y-auto px-4 py-3">
                    {loading && <div className="text-center text-slate-500 text-xs py-10">加载中…</div>}
                    {!loading && sessions.length === 0 && (
                        <div className="text-center text-slate-500 text-sm py-16 leading-7">
                            还没有故事。<br />点右上角「＋ 新会话」，选一个角色开始。
                        </div>
                    )}
                    {sessions.map(s => (
                        <div key={s.id} className="mb-2 flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.04] px-3 py-3">
                            <button className="flex-1 text-left" onClick={() => openSession(s.id)}>
                                <div className="text-sm text-slate-100">{s.title}</div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                    {s.charName} · 更新于 {new Date(s.updatedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}
                                </div>
                            </button>
                            <button onClick={() => openSession(s.id)} className="text-xs text-amber-300/80 px-2">进入</button>
                        </div>
                    ))}
                </div>
                {showPicker && (
                    <div className="absolute inset-0 z-20 flex flex-col bg-[#14111c]">
                        <div className="flex items-center gap-3 px-4 pt-5 pb-3 border-b border-white/10">
                            <button onClick={() => setShowPicker(false)} className="text-slate-400 text-sm px-2">‹ 返回</button>
                            <div className="text-base text-amber-100">选择角色</div>
                        </div>
                        <div className="flex-1 overflow-y-auto px-4 py-2">
                            {characters.length === 0 && <div className="text-slate-500 text-sm text-center py-10">还没有角色，请先去神经链接捏一个~</div>}
                            {characters.map(c => (
                                <button key={c.id} onClick={() => createSession(c)} className="w-full flex items-center gap-3 rounded-xl px-3 py-3 mb-2 bg-white/[0.04] border border-white/5 text-left">
                                    <div className="w-9 h-9 rounded-full bg-amber-500/20 text-amber-200 flex items-center justify-center text-sm">{c.name.slice(0, 1)}</div>
                                    <div>
                                        <div className="text-sm text-slate-100">{c.name}</div>
                                        <div className="text-[11px] text-slate-500 line-clamp-1">{(c.description || '').slice(0, 40) || '暂无描述'}</div>
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>
                )}
                {showPreset && (
                    <div className="absolute inset-0 z-20 flex flex-col bg-[#14111c]">
                        <div className="flex items-center gap-3 px-4 pt-5 pb-3 border-b border-white/10">
                            <button onClick={() => setShowPreset(false)} className="text-slate-400 text-sm px-2">‹ 返回</button>
                            <div className="flex-1 text-base text-amber-100">酒馆预设</div>
                            <button onClick={() => regexFileRef.current?.click()} className="rounded-lg border border-white/10 text-slate-400 px-2 py-1.5 text-xs">正则</button>
                            <button onClick={() => presetFileRef.current?.click()} className="rounded-lg bg-amber-500/20 border border-amber-400/30 text-amber-200 px-3 py-1.5 text-xs">＋ 导入 ST 预设</button>
                        </div>
                        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
                            {/* 无预设时的内置兜底说明 */}
                            <div className={`rounded-xl border px-3 py-3 ${!activePreset ? 'border-amber-400/30 bg-amber-500/[0.06]' : 'border-white/10 bg-white/[0.04]'}`}>
                                <div className="text-sm text-slate-100">内置小说体预设 {!activePreset && <span className="text-amber-300 text-[10px] ml-1">当前启用</span>}</div>
                                <div className="mt-2 text-[11px] leading-6 text-slate-400">
                                    长文旁白 + 对白约定 · 角色人设 · 世界书激活 · 记忆宫殿召回 · 状态标记渲染
                                </div>
                            </div>
                            {/* 已导入的 ST 预设列表 */}
                            {presets.length > 0 && (
                                <div className="space-y-2">
                                    <div className="text-[10px] tracking-widest text-slate-600 px-1">导入的 SillyTavern 预设（{presets.length}）</div>
                                    {presets.map(p => (
                                        <div key={p.id} className={`rounded-xl border px-3 py-3 ${p.enabled ? 'border-amber-400/40 bg-amber-500/[0.06]' : 'border-white/10 bg-white/[0.04]'}`}>
                                            <div className="flex items-center gap-2">
                                                <button onClick={() => togglePreset(p.id)} className={`w-9 h-5 rounded-full transition-colors relative shrink-0 ${p.enabled ? 'bg-amber-400' : 'bg-slate-600'}`}>
                                                    <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full transition-transform ${p.enabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                                                </button>
                                                <div className="flex-1 min-w-0 text-sm text-slate-100 truncate">{p.name}</div>
                                                <button onClick={() => exportPreset(p)} className="text-slate-500 text-[11px] px-1">导出</button>
                                                <button onClick={() => removePreset(p.id)} className="text-rose-400/70 text-[11px] px-1">删除</button>
                                            </div>
                                            <div className="mt-2 text-[10px] text-slate-500 leading-5">
                                                {p.stats.version === 'new' ? '新版格式' : '老版格式'} · {p.stats.totalEntries} 条 · {p.stats.depthEntries} 条深度注入
                                                {p.stats.regexScriptCount > 0 && ` · ${p.stats.regexScriptCount} 条正则脚本（P2-B 管理）`}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                            <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-3">
                                <div className="text-sm text-slate-100">酒馆卡片规则（内置 2 条）</div>
                                <div className="mt-2 text-[11px] leading-6 text-slate-400">状态栏 · 角色属性面板</div>
                            </div>
                            {/* P2-B：酒馆专属正则脚本（纯文本替换，不渲染 HTML） */}
                            <div className="space-y-2">
                                <div className="flex items-center gap-2 px-1">
                                    <div className="flex-1 text-[10px] tracking-widest text-slate-600">输出正则脚本（{regexRules.filter(r => r.enabled).length}/{regexRules.length} 启用）</div>
                                    {regexRules.length > 0 && <button onClick={exportRegex} className="text-[10px] text-slate-500 px-1">导出</button>}
                                </div>
                                {regexRules.length === 0 ? (
                                    <div className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-3 text-[11px] text-slate-500">
                                        暂无正则脚本。点上方「正则」导入 SillyTavern regex scripts（仅 AI 输出层生效）。
                                    </div>
                                ) : regexRules.map(r => (
                                    <div key={r.id} className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-3">
                                        <div className="flex items-center gap-2">
                                            <button onClick={() => toggleRegex(r.id)} className={`w-9 h-5 rounded-full transition-colors relative shrink-0 ${r.enabled ? 'bg-amber-400' : 'bg-slate-600'}`}>
                                                <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full transition-transform ${r.enabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                                            </button>
                                            <div className="flex-1 min-w-0 text-sm text-slate-100 truncate">{r.name || '未命名正则'}</div>
                                            <button onClick={() => removeRegex(r.id)} className="text-rose-400/70 text-[11px] px-1">删除</button>
                                        </div>
                                        <div className="mt-2 text-[10px] text-slate-500 font-mono truncate">查找：{r.find} → 替换：{r.replace || '(空)'}</div>
                                    </div>
                                ))}
                            </div>
                            <p className="text-[11px] text-slate-600 leading-6">
                                正则脚本只在楼层文本层做纯文本替换（不渲染 HTML），替换后再解析状态卡片。预设与正则都随备份一起导出。
                            </p>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    // ── 故事流 ──
    if (!activeSession) return null;
    return (
        <div className="h-full w-full flex flex-col bg-[#14111c] text-slate-200">
            <div className="flex items-center gap-2 px-3 pt-5 pb-3 border-b border-white/10">
                <button onClick={() => setActiveId(null)} className="text-slate-400 text-sm px-1">‹ 会话</button>
                <div className="flex-1 min-w-0">
                    <div className="text-sm text-amber-100 truncate">{activeSession.title}</div>
                    <div className="text-[10px] text-slate-500">长文模式 · {activeSession.charName} · {settledCount > 0 ? `已沉淀 ${settledCount} 楼` : '未沉淀'}</div>
                </div>
                <button onClick={settleMemory} disabled={settling || messages.length === 0} className="text-amber-300/80 text-xs px-2 disabled:opacity-40">{settling ? '沉淀中…' : '沉淀记忆'}</button>
                <button onClick={deleteSession} className="text-slate-500 text-xs px-2">删除</button>
            </div>

            <div className="flex items-center gap-2 px-3 py-2 border-b border-white/10 text-[11px] flex-wrap">
                <label className="flex items-center gap-1 text-slate-500">
                    叙事
                    <select
                        value={activeSession.settings?.narrationMode || 'strict'}
                        onChange={e => updateSessionSetting('narrationMode', e.target.value)}
                        className="bg-[#1e1a2b] text-amber-200/90 rounded px-1.5 py-1 outline-none border border-white/10"
                    >
                        <option value="strict">不抢话</option>
                        <option value="moderate">适度推进</option>
                        <option value="active">主动代写</option>
                    </select>
                </label>
                <label className="flex items-center gap-1 text-slate-500">
                    篇幅
                    <select
                        value={activeSession.settings?.lengthMode || 'medium'}
                        onChange={e => updateSessionSetting('lengthMode', e.target.value)}
                        className="bg-[#1e1a2b] text-amber-200/90 rounded px-1.5 py-1 outline-none border border-white/10"
                    >
                        <option value="short">短</option>
                        <option value="medium">中</option>
                        <option value="long">长</option>
                        <option value="epic">超长</option>
                    </select>
                </label>
                <label className="flex items-center gap-1 text-slate-500">
                    文风
                    <select
                        value={activeSession.settings?.styleMode || 'default'}
                        onChange={e => updateSessionSetting('styleMode', e.target.value)}
                        className="bg-[#1e1a2b] text-amber-200/90 rounded px-1.5 py-1 outline-none border border-white/10"
                    >
                        <option value="default">默认</option>
                        <option value="ornate">华丽细腻</option>
                        <option value="concise">简洁克制</option>
                        <option value="witty">轻松幽默</option>
                    </select>
                </label>
                <label className="flex items-center gap-1 text-slate-500" title="楼层末尾随机浮现的小卡片（导入预设或正则时自动让位）">
                    彩蛋
                    <select
                        value={eventCardMode}
                        onChange={e => updateSessionSetting('eventCardMode', e.target.value)}
                        className="bg-[#1e1a2b] text-violet-200/90 rounded px-1.5 py-1 outline-none border border-white/10"
                    >
                        <option value="off">关</option>
                        <option value="rare">少见</option>
                        <option value="normal">适中</option>
                        <option value="often">频繁</option>
                    </select>
                </label>
                {!builtinEventCardsAllowed && <span className="text-[10px] text-slate-600">（已用导入规则，彩蛋让位）</span>}
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-5">
                {messages.length === 0 && (
                    <div className="text-slate-600 text-sm text-center py-12 leading-7">
                        故事从这里开始。<br />写下第一句，让 {activeSession.charName} 接下去。
                    </div>
                )}
                {messages.map((m, i) => {
                    const isEditing = editingId === m.id;
                    // 随机事件卡：只对 assistant 楼层、内置卡未被让位时抽；按楼层 id 固定。
                    const eventCard = (m.role === 'assistant' && builtinEventCardsAllowed && !isEditing)
                        ? pickTavernEventCard(m.id, eventCardMode)
                        : null;
                    return (
                    <div key={m.id} className="mb-7">
                        <div className="flex items-center gap-2 mb-2">
                            <span className="text-[10px] tracking-widest text-amber-400/70">#{i + 1}</span>
                            <span className={`text-[11px] ${m.role === 'user' ? 'text-sky-300/70' : 'text-amber-200/80'}`}>
                                {m.role === 'user' ? (userProfile?.name || '你') : activeSession.charName}
                            </span>
                            <span className="text-[10px] text-slate-600">{new Date(m.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
                            {!busy && !isEditing && (
                                <span className="ml-auto flex items-center gap-1">
                                    {m.role === 'assistant' && i === messages.length - 1 && (
                                        <button onClick={reroll} title="重新生成这一层" className="text-[10px] text-amber-300/80 px-1.5 py-0.5 border border-amber-400/20 rounded">↻ 重生</button>
                                    )}
                                    <button onClick={() => startEdit(m)} title="编辑这一层" className="text-[10px] text-slate-500 px-1.5 py-0.5 border border-white/10 rounded">✎ 编辑</button>
                                    <button onClick={() => deleteFloor(m.id)} title="删除这一层" className="text-[10px] text-rose-400/70 px-1.5 py-0.5 border border-white/10 rounded">✕</button>
                                </span>
                            )}
                        </div>
                        {isEditing ? (
                            <div>
                                <textarea
                                    value={editText}
                                    onChange={e => setEditText(e.target.value)}
                                    rows={Math.max(3, Math.min(16, editText.split('\n').length + 1))}
                                    className="w-full resize-y rounded-lg border border-amber-400/30 bg-white/5 px-3 py-2 text-[13px] leading-6 text-slate-200 focus:outline-none"
                                />
                                <div className="flex gap-2 mt-1.5">
                                    <button onClick={saveEdit} disabled={!editText.trim()} className="text-[11px] text-amber-200 bg-amber-500/15 border border-amber-400/30 rounded px-3 py-1 disabled:opacity-40">保存</button>
                                    <button onClick={() => setEditingId(null)} className="text-[11px] text-slate-400 border border-white/10 rounded px-3 py-1">取消</button>
                                </div>
                            </div>
                        ) : m.role === 'user' ? (
                            <div className="border-l-2 border-sky-400/30 pl-3 text-[13px] leading-7 text-slate-400 whitespace-pre-wrap break-words">{m.content}</div>
                        ) : (
                            <>
                                {parseTavernMarkup(applyTavernOutputRegex(m.content, regexRules)).map((seg, idx) => seg.kind === 'text'
                                    ? <div key={idx} className="text-[14px] leading-[1.95] text-slate-200 whitespace-pre-wrap break-words tracking-[0.01em]">{seg.text}</div>
                                    : <TavernCard key={idx} card={seg.card} />)}
                                {eventCard && (
                                    <div className="my-3 rounded-xl border border-violet-400/20 bg-violet-500/[0.07] px-3 py-2.5">
                                        <div className="mb-1 text-[10px] tracking-[0.2em] text-violet-300/70">EVENT · {eventCard.label}</div>
                                        <div className="text-[12px] leading-6 text-violet-100/90 break-words">{eventCard.text}</div>
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                    );
                })}
                {busy && <div className="text-center text-amber-300/60 text-xs py-4 animate-pulse">正在写下一段…</div>}
                <div ref={bottomRef} />
            </div>

            <div className="border-t border-white/10 px-3 py-3 pb-5 bg-[#17131f]">
                <div className="flex items-end gap-2">
                    <textarea
                        value={input}
                        onChange={e => setInput(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                        placeholder="写下你的下一句…（Enter 发送，Shift+Enter 换行）"
                        rows={2}
                        className="flex-1 resize-none rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[13px] text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-amber-400/40 leading-6"
                    />
                    {canRetry && (
                        <button
                            onClick={retry}
                            title="上一段生成失败，用最后一句重跑（不会重复发送这句）"
                            className="rounded-xl border border-rose-400/30 text-rose-300/90 px-2.5 py-2 text-xs shrink-0"
                        >↻ 重试</button>
                    )}
                    <button
                        onClick={send}
                        disabled={busy || !input.trim()}
                        className="rounded-xl bg-amber-500/20 border border-amber-400/30 text-amber-200 px-3 py-2 text-xs disabled:opacity-40"
                    >发送</button>
                </div>
            </div>
        </div>
    );
};

export default TavernApp;
