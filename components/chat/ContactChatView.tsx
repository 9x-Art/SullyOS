/**
 * 关系网 1:1 对话页（查手机 → 联系人详情 → 「与 ta 聊天」）
 *
 * 会话归属：合成 charId `rel:<ownerCharId>:<contactId>`，复用 messages 表，
 * 与机主主聊完全隔离，不新增 DB store、不动 Chat.tsx 主链路。
 *
 * 基础聊天功能（用户 2026-11-04 要求）：编辑 / 删除 / reroll / 转发。
 * 另有「让 ta 传过去」：把这段对话交给 onRelay，由查手机那边复用
 * handleNpcConversation 生成「NPC ↔ char」对话记录，用户可继续偷看后续。
 */
import React, { useState, useEffect, useRef } from 'react';
import { CharacterProfile, Message, UserProfile } from '../../types';
import { DB } from '../../utils/db';
import { useOS } from '../../context/OSContext';
import Modal from '../os/Modal';
import {
    relationChatKey, buildContactPersonaPrompt, callContactChat, summarizeForRelay, buildForwardPlan,
    splitContactBubbles, type ContactLike,
} from '../../utils/contactChat';
import { buildContactNearState } from '../../utils/relationshipAccounts';

interface Props {
    owner: CharacterProfile;      // 机主（关系网属于谁）
    /** 联系人（最小形状：查手机联系人 / 神经链接·关系网条目均可） */
    contact: ContactLike;
    onBack: () => void;
    /** 让 ta 传过去：把对话摘要交给查手机侧生成 NPC↔char 对话。关系网入口可不传（隐藏该按钮） */
    onRelay?: (summary: string) => Promise<void>;
    /**
     * 主题：dark（默认）= 查手机深色版，样式与历史完全一致；
     * light = 神经链接·关系网入口的白色版（2026-11-14 用户要求：关系网里进 NPC 聊天要白色，
     * 但不要改查手机）。查手机调用方不传即为 dark，零影响。
     */
    theme?: 'dark' | 'light';
}

const ContactChatView: React.FC<Props> = ({ owner, contact, onBack, onRelay, theme = 'dark' }) => {
    const { userProfile, apiConfig, addToast, characters } = useOS();

    const light = theme === 'light';
    const T = light ? {
        root: 'bg-[#F7F8FA] text-slate-800',
        header: 'border-b border-slate-200 bg-white',
        backBtn: 'text-slate-500 bg-slate-100 border border-slate-200',
        sub: 'text-slate-400',
        relay: 'bg-amber-500/10 border border-amber-400/40 text-amber-600',
        toolbarBorder: 'border-t border-slate-200',
        toolbarCount: 'text-slate-500',
        chip: 'text-slate-600 bg-slate-100',
        chipDim: 'text-slate-400 bg-slate-100',
        empty: 'text-slate-300',
        emptySub: 'text-slate-400/70',
        circle: 'border-slate-300',
        bubbleAsst: 'bg-white text-slate-800 border border-slate-200 shadow-sm',
        typingBubble: 'bg-white border border-slate-200',
        typingDot: 'bg-slate-400',
        inputBar: 'border-t border-slate-200 bg-white',
        input: 'bg-slate-100 border border-slate-200 text-slate-800 focus:border-primary/50',
        sheet: 'bg-white',
        sheetHead: 'text-slate-400',
        sheetItem: 'text-slate-700 hover:bg-slate-100',
        sheetDanger: 'text-rose-500 hover:bg-rose-50',
        sheetCancel: 'text-slate-400 hover:bg-slate-100',
        itemName: 'text-slate-700',
        itemHover: 'hover:bg-slate-50',
        label: 'text-slate-500',
        ghostBtn: 'bg-slate-100 text-slate-500',
    } : {
        root: 'bg-[#101218] text-white',
        header: 'border-b border-white/[0.08] bg-[#151822]',
        backBtn: 'text-white/80 bg-white/[0.05] border border-white/[0.08]',
        sub: 'text-white/40',
        relay: 'bg-amber-500/15 border border-amber-400/30 text-amber-200',
        toolbarBorder: 'border-t border-white/[0.08]',
        toolbarCount: 'text-white/50',
        chip: 'text-white/70 bg-white/[0.06]',
        chipDim: 'text-white/60 bg-white/[0.06]',
        empty: 'text-white/30',
        emptySub: 'text-white/25',
        circle: 'border-white/30',
        bubbleAsst: 'bg-white/[0.07] text-white/90 border border-white/[0.06]',
        typingBubble: 'bg-white/[0.07] border border-white/[0.06]',
        typingDot: 'bg-white/50',
        inputBar: 'border-t border-white/[0.08] bg-[#151822]',
        input: 'bg-white/[0.06] border border-white/[0.1] text-white focus:border-primary/50',
        sheet: 'bg-[#1c202c]',
        sheetHead: 'text-white/40',
        sheetItem: 'text-white/90 hover:bg-white/[0.06]',
        sheetDanger: 'text-rose-300 hover:bg-rose-500/10',
        sheetCancel: 'text-white/50 hover:bg-white/[0.06]',
        itemName: 'text-white/90',
        itemHover: 'hover:bg-white/[0.06]',
        label: 'text-white/50',
        ghostBtn: 'bg-white/[0.06] text-white/60',
    };
    const key = relationChatKey(owner.id, contact.id);

    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState('');
    const [isTyping, setIsTyping] = useState(false);
    const [menuFor, setMenuFor] = useState<number | null>(null);

    // 编辑
    const [editing, setEditing] = useState<Message | null>(null);
    const [editDraft, setEditDraft] = useState('');
    // 删除确认
    const [deleting, setDeleting] = useState<Message | null>(null);
    // 转发：待转发的消息 + 多选目标角色（2026-11-04 升级为多人）
    const [forwarding, setForwarding] = useState<Message[] | null>(null);
    const [forwardTargetIds, setForwardTargetIds] = useState<Set<string>>(new Set());
    const [forwardAutoReply, setForwardAutoReply] = useState(false);
    const [forwardSending, setForwardSending] = useState(false);
    // 多选消息模式（长按进入）
    const [selectMode, setSelectMode] = useState(false);
    const [selectedMsgIds, setSelectedMsgIds] = useState<Set<number>>(new Set());
    // 转述确认
    const [relayConfirm, setRelayConfirm] = useState(false);
    const [relaying, setRelaying] = useState(false);

    const bottomRef = useRef<HTMLDivElement>(null);
    const inputRef = useRef<HTMLTextAreaElement>(null);
    const longPressRef = useRef<{ id: number; timer: ReturnType<typeof setTimeout> | null; fired: boolean }>({ id: -1, timer: null, fired: false });

    const onBubbleTouchStart = (id: number) => {
        longPressRef.current = { id, fired: false, timer: null };
        longPressRef.current.timer = setTimeout(() => {
            longPressRef.current.fired = true;
            setSelectMode(true);
            setSelectedMsgIds(prev => new Set(prev).add(id));
        }, 450);
    };
    const clearLongPress = () => {
        if (longPressRef.current.timer) clearTimeout(longPressRef.current.timer);
        longPressRef.current.timer = null;
    };
    const toggleSelectedMsg = (id: number) => setSelectedMsgIds(prev => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });
    const exitSelectMode = () => { setSelectMode(false); setSelectedMsgIds(new Set()); };

    const load = async () => {
        const rows = await DB.getMessagesByCharId(key, true);
        setMessages(rows.sort((a, b) => a.timestamp - b.timestamp));
    };
    useEffect(() => { load(); }, [key]);
    useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages.length, isTyping]);

    const systemPrompt = React.useMemo(() => buildContactPersonaPrompt({
        owner,
        contact,
        user: userProfile,
        nearState: buildContactNearState(owner.relationshipAccounts || [], contact.name),
        linkedProfile: contact.kind === 'real' && contact.linkedCharId
            ? characters.find(c => c.id === contact.linkedCharId)
            : undefined,
    }), [owner, contact, userProfile, characters]);

    /** 发送 / reroll 共用的生成：history 不含本轮 userText；userText 为本轮多条气泡用换行合并的文本 */
    const generate = async (history: Message[], userText: string): Promise<string> => {
        if (!apiConfig.apiKey || !apiConfig.baseUrl) throw new Error('请先在「设置 → API」里配置 API Key');

        // T3-A（2026-11-14）：NPC 聊天接记忆宫殿，但只给 shared（公开的事）与 rumor（听说的小道消息）。
        // private 是机主的私密记忆，NPC 永远接触不到（用户定稿：rumor 保持隔绝，除非是和 NPC 的聊天）。
        // real 联系人（绑定的真实角色）不在此注入——ta 的私密记忆由主聊链路自己管。
        let prompt = systemPrompt;
        if (contact.kind === 'npc' && owner.memoryPalaceEnabled) {
            try {
                const { buildMemoryContext } = await import('../../utils/memoryPalace/buildMemoryContext');
                const mem = await buildMemoryContext({
                    charId: owner.id,
                    charName: owner.name,
                    enabled: owner.memoryPalaceEnabled,
                    charEmbeddingConfig: owner.embeddingConfig as any,
                    recentMessages: history.slice(-6),
                    queryHint: userText,
                    userName: userProfile?.name,
                    entryPoint: 'npc-chat',
                    includeRoomPlates: false,
                    wrapHeader: false,
                    scopes: ['shared', 'rumor'],
                    maxChars: 2500,
                });
                if (mem.status === 'ok' && mem.context.trim()) {
                    prompt += `\n\n### 你知道的关于 ${owner.name} 的事（记忆宫殿 · 仅限公开与小道消息）\n`
                        + `以下是你作为 ${owner.name} 关系网里的人所知道的事。标了「听说，未必属实」的是小道消息，`
                        + `转述时要带不确定的语气（「我听说…」「好像…」），不要当成亲历的事实复述；其余可以当你知道的事自然提起。\n`
                        + `${mem.context}\n`
                        + `（注意：这些只是背景底色，按对话需要自然带出，不要一次性全部背出来。）`;
                }
            } catch (e) {
                // 记忆召回失败不阻塞聊天本身
                console.warn('[ContactChat] NPC 记忆召回失败（不影响本次回复）:', e);
            }
        }

        return callContactChat({ api: apiConfig, systemPrompt: prompt, history, userText });
    };

    /** 多条气泡共用的时间轴：严格接在上一条之后，避免同毫秒落库撞出乱序。 */
    const nextTimestampBase = (after?: number): number => Math.max(Date.now(), (after ?? 0) + 1);

    /** 落库一组同角色的气泡（逐条、时间戳严格递增）。 */
    const saveBubbles = async (role: 'user' | 'assistant', bubbles: string[], base: number) => {
        for (let i = 0; i < bubbles.length; i++) {
            await DB.saveMessage({
                charId: key, role, type: 'text', content: bubbles[i], timestamp: base + i,
            } as any);
        }
    };

    /**
     * 回车 / 「发一条」：把当前输入原样存成一条用户气泡，不触发 AI。
     * 想连发几条就按几次回车，每条各自一个气泡（2026-11-21 用户定稿）。
     */
    const sendUserBubble = async () => {
        const text = input.trim();
        if (!text || isTyping) return;
        setInput('');
        if (inputRef.current) inputRef.current.style.height = 'auto';
        try {
            const before = await DB.getMessagesByCharId(key, true);
            const lastTs = before.reduce((max, m) => Math.max(max, m.timestamp || 0), 0);
            await DB.saveMessage({
                charId: key, role: 'user', type: 'text', content: text, timestamp: lastTs + 1,
            } as any);
            await load();
        } catch (e: any) {
            addToast(e?.message || '发送失败', 'error');
            setInput(text);
        }
    };

    /**
     * 「让 TA 回复」：取末尾整组尚未回复的用户气泡作为本轮输入，生成后逐条拆成 TA 的气泡。
     * 与 reroll 共用「末尾连续同角色成组」的约定。
     */
    const requestReply = async () => {
        if (isTyping) return;
        setIsTyping(true);
        try {
            const before = (await DB.getMessagesByCharId(key, true)).sort((a, b) => a.timestamp - b.timestamp);
            let uStart = before.length;
            while (uStart > 0 && before[uStart - 1].role === 'user') uStart--;
            const userGroup = before.slice(uStart);
            if (!userGroup.length) { addToast('先发一条消息吧', 'info'); return; }
            const history = before.slice(0, uStart);
            const reply = await generate(history, userGroup.map(m => m.content).join('\n'));
            const replyBubbles = splitContactBubbles(reply);
            if (!replyBubbles.length) throw new Error('模型返回了空回复，请重试');
            const lastTs = userGroup[userGroup.length - 1].timestamp || 0;
            await saveBubbles('assistant', replyBubbles, nextTimestampBase(lastTs));
            await load();
        } catch (e: any) {
            addToast(e?.message || '回复失败', 'error');
        } finally {
            setIsTyping(false);
        }
    };

    /** 末尾尚未得到回复的用户气泡条数（连发组），用来启用「让 TA 回复」按钮 */
    const pendingUserCount = (() => {
        let n = 0;
        for (let i = messages.length - 1; i >= 0 && messages[i].role === 'user'; i--) n++;
        return n;
    })();

    /** reroll：末尾整组 assistant 气泡一起重生成（多气泡后不能只改最后一条），
     *  本轮 user 气泡合并回一段文本作为输入；兼容旧的单气泡历史。 */
    const handleReroll = async () => {
        let aStart = messages.length;
        while (aStart > 0 && messages[aStart - 1].role === 'assistant') aStart--;
        if (aStart === messages.length) { addToast('最后一条不是 TA 的回复', 'info'); return; }
        let uEnd = aStart;
        let uStart = uEnd;
        while (uStart > 0 && messages[uStart - 1].role === 'user') uStart--;
        const userGroup = messages.slice(uStart, uEnd);
        if (!userGroup.length) { addToast('找不到上一句用户输入', 'error'); return; }
        setIsTyping(true);
        setMenuFor(null);
        try {
            const history = messages.slice(0, uStart);
            const reply = await generate(history, userGroup.map(m => m.content).join('\n'));
            const replyBubbles = splitContactBubbles(reply);
            if (!replyBubbles.length) throw new Error('模型返回了空回复，请重试');
            const oldGroup = messages.slice(aStart);
            for (const m of oldGroup) await DB.deleteMessage(m.id);
            await saveBubbles('assistant', replyBubbles, nextTimestampBase(userGroup[userGroup.length - 1].timestamp));
            await load();
            addToast('已重新生成', 'success');
        } catch (e: any) {
            addToast(e?.message || '重新生成失败', 'error');
        } finally {
            setIsTyping(false);
        }
    };

    const handleEditSave = async () => {
        if (!editing) return;
        const text = editDraft.trim();
        if (!text) { addToast('内容不能为空', 'info'); return; }
        await DB.updateMessage(editing.id, text);
        setEditing(null);
        await load();
        addToast('已修改', 'success');
    };

    const handleDelete = async () => {
        if (!deleting) return;
        await DB.deleteMessage(deleting.id);
        setDeleting(null);
        await load();
        addToast('已删除', 'success');
    };

    /** 转发：逐条以用户名义原样发给多个目标角色（与主聊同口径，2026-11-04 升级为多人） */
    const handleForwardToCharacters = async (targetCharIds: string[]) => {
        if (!forwarding?.length || targetCharIds.length === 0 || forwardSending) return;
        setForwardSending(true);
        try {
            const baseTs = Date.now();
            for (const plan of buildForwardPlan(targetCharIds, forwarding.length, baseTs)) {
                for (let i = 0; i < forwarding.length; i++) {
                    const m = forwarding[i];
                    await DB.saveMessage({
                        charId: plan.charId, role: 'user', type: m.type,
                        content: m.content, timestamp: plan.timestamps[i],
                        metadata: { forwardedFrom: key, forwardedFromContact: contact.name },
                    } as any);
                }
            }
            // 每个目标各发一个串行触发信号（proactiveRunningRef 全局锁保证依次回复）
            if (forwardAutoReply) {
                for (const targetId of targetCharIds) {
                    window.dispatchEvent(new CustomEvent('group-reply-trigger', { detail: { charId: targetId } }));
                }
            }
            const names = targetCharIds.map(id => characters.find(c => c.id === id)?.name).filter(Boolean).join('、');
            addToast(`已以你的名义转发 ${forwarding.length} 条给 ${names}`, 'success');
            setForwarding(null);
            setForwardTargetIds(new Set());
            setSelectMode(false);
            setSelectedMsgIds(new Set());
        } catch (e) {
            addToast('转发失败，请重试', 'error');
        } finally {
            setForwardSending(false);
        }
    };

    const openForward = (msgs: Message[]) => {
        if (!msgs.length) return;
        setForwarding(msgs.sort((a, b) => a.timestamp - b.timestamp));
        setForwardTargetIds(new Set());
        setMenuFor(null);
    };

    const handleRelay = async () => {
        const summary = summarizeForRelay(messages);
        if (!summary) { addToast('还没有可以传过去的内容', 'info'); return; }
        setRelayConfirm(false);
        setRelaying(true);
        try {
            await onRelay?.(summary);
        } catch (e: any) {
            addToast(e?.message || '传话失败', 'error');
        } finally {
            setRelaying(false);
        }
    };

    const displayName = contact.name;

    return (
        <div className={`absolute inset-0 z-[60] flex flex-col animate-fade-in ${T.root}`}>
            {/* 顶栏 */}
            <div className={`shrink-0 px-3 pb-2 ${T.header}`} style={{ paddingTop: 'max(2.75rem, var(--safe-top))' }}>
                <div className="h-12 flex items-center gap-2">
                    <button onClick={onBack} className={`w-9 h-9 rounded-full flex items-center justify-center active:scale-90 transition shrink-0 ${T.backBtn}`}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
                    </button>
                    <div className="flex-1 min-w-0">
                        <div className="text-[14px] font-semibold truncate">{displayName}</div>
                        <div className={`text-[10px] truncate ${T.sub}`}>{owner.name} 的关系网 · 与你的私聊</div>
                    </div>
                    {!selectMode && onRelay && (
                        <button
                            onClick={() => setRelayConfirm(true)}
                            disabled={isTyping || relaying || messages.length === 0}
                            className={`px-3 h-9 rounded-full text-[11px] font-bold active:scale-95 transition disabled:opacity-40 shrink-0 ${T.relay}`}
                            title="让 TA 把刚才聊的事去告诉机主"
                        >
                            {relaying ? '传话中…' : '让 ta 传过去'}
                        </button>
                    )}
                </div>
                {/* 多选工具条 */}
                {selectMode && (
                    <div className={`h-11 flex items-center gap-2 ${T.toolbarBorder}`}>
                        <span className={`text-[11px] flex-1 ${T.toolbarCount}`}>已选 {selectedMsgIds.size} 条</span>
                        <button onClick={() => setSelectedMsgIds(new Set(messages.map(m => m.id)))} className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${T.chip}`}>全选</button>
                        <button
                            onClick={() => openForward(messages.filter(m => selectedMsgIds.has(m.id)))}
                            disabled={selectedMsgIds.size === 0}
                            className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-primary text-white disabled:opacity-40">转发</button>
                        <button onClick={exitSelectMode} className={`px-2.5 py-1.5 rounded-lg text-[11px] ${T.chipDim}`}>取消</button>
                    </div>
                )}
            </div>

            {/* 消息区 */}
            <div className="flex-1 overflow-y-auto px-4 py-4 no-scrollbar min-h-0">
                {messages.length === 0 && !isTyping && (
                    <div className={`h-full flex flex-col items-center justify-center gap-2 ${T.empty}`}>
                        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.7 9.7 0 0 1-4-.9L3 21l1.9-4.5A8.4 8.4 0 0 1 12 3a8.4 8.4 0 0 1 9 8.5Z" strokeLinecap="round" strokeLinejoin="round" /></svg>
                        <span className="text-[12px]">还没聊过 · 在下面说第一句吧</span>
                        <span className={`text-[10.5px] ${T.emptySub}`}>TA 认识 {owner.name}，但未必认识你</span>
                    </div>
                )}
                {messages.map((m, idx) => {
                    const prev = messages[idx - 1];
                    // 同一轮连发的气泡挨紧一点，换角色 / 换一轮再拉开间距（和主聊连发观感一致）
                    const tight = !!prev && prev.role === m.role && (m.timestamp - prev.timestamp) < 5000;
                    return (
                    <div key={m.id} className={`flex items-center gap-2 ${m.role === 'user' ? 'justify-end' : 'justify-start'} ${idx === 0 ? '' : tight ? 'mt-1.5' : 'mt-3'}`}>
                        {selectMode && (
                            <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${selectedMsgIds.has(m.id) ? 'bg-primary border-primary' : T.circle}`}>
                                {selectedMsgIds.has(m.id) && <svg viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3 text-white"><path d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 1 1 1.4-1.4l3.8 3.8 6.8-6.8a1 1 0 0 1 1.4 0Z" /></svg>}
                            </span>
                        )}
                        <button
                            onTouchStart={() => onBubbleTouchStart(m.id)}
                            onTouchEnd={clearLongPress}
                            onTouchMove={clearLongPress}
                            onMouseDown={() => onBubbleTouchStart(m.id)}
                            onMouseUp={clearLongPress}
                            onMouseLeave={clearLongPress}
                            onClick={() => {
                                if (selectMode) { toggleSelectedMsg(m.id); return; }
                                if (longPressRef.current.fired) { longPressRef.current.fired = false; return; }
                                setMenuFor(menuFor === m.id ? null : m.id);
                            }}
                            className={`max-w-[78%] px-3.5 py-2.5 rounded-2xl text-[13px] leading-relaxed break-words text-left active:opacity-80 transition ${m.role === 'user' ? 'bg-primary text-white rounded-br-md' : `rounded-bl-md ${T.bubbleAsst}`} ${selectMode && selectedMsgIds.has(m.id) ? 'ring-2 ring-primary/60' : ''}`}
                        >
                            {m.content}
                        </button>
                    </div>
                    );
                })}
                {isTyping && (
                    <div className="flex justify-start">
                        <div className={`px-4 py-3 rounded-2xl flex gap-1.5 ${T.typingBubble}`}>
                            {[0, 1, 2].map(i => <span key={i} className={`w-1.5 h-1.5 rounded-full animate-dot-pulse ${T.typingDot}`} style={{ animationDelay: `${i * 0.2}s` }} />)}
                        </div>
                    </div>
                )}
                <div ref={bottomRef} />
            </div>

            {/* 输入区 */}
            <div className={`shrink-0 p-3 pb-6 flex items-end gap-2 ${T.inputBar}`}>
                <textarea
                    ref={inputRef}
                    value={input}
                    rows={1}
                    onChange={e => {
                        setInput(e.target.value);
                        const el = e.currentTarget;
                        el.style.height = 'auto';
                        el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
                    }}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendUserBubble(); } }}
                    placeholder="和 TA 说点什么…（回车发一条，可连发；发完点「让 TA 回复」）"
                    disabled={isTyping}
                    className={`flex-1 min-w-0 rounded-2xl px-4 py-3 text-[13px] leading-relaxed outline-none disabled:opacity-50 resize-none overflow-y-auto no-scrollbar max-h-28 ${T.input}`}
                />
                <button onClick={sendUserBubble} disabled={!input.trim() || isTyping}
                    className="px-4 h-[46px] rounded-2xl border border-primary/40 text-primary text-[12px] font-bold active:scale-95 transition disabled:opacity-40 shrink-0">
                    发一条
                </button>
                <button onClick={requestReply} disabled={pendingUserCount === 0 || isTyping}
                    className="px-4 h-[46px] rounded-2xl bg-primary text-white text-[12px] font-bold active:scale-95 transition disabled:opacity-40 shrink-0">
                    让 TA 回复{pendingUserCount > 0 ? ` · ${pendingUserCount}` : ''}
                </button>
            </div>

            {/* 消息操作菜单 */}
            {menuFor != null && (() => {
                const m = messages.find(x => x.id === menuFor);
                if (!m) return null;
                // 多气泡后一整组回复都算「本轮回复」，组内任意一条都能触发 reroll
                let tailStart = messages.length;
                while (tailStart > 0 && messages[tailStart - 1].role === 'assistant') tailStart--;
                const isLastAssistant = m.role === 'assistant' && messages.findIndex(x => x.id === m.id) >= tailStart;
                return (
                    <div className="absolute inset-0 z-[70] flex items-end" onClick={() => setMenuFor(null)}>
                        <div className="absolute inset-0 bg-black/50" />
                        <div className={`relative w-full rounded-t-3xl p-4 pb-8 space-y-1 animate-slide-up ${T.sheet}`} onClick={e => e.stopPropagation()}>
                            <div className={`text-[11px] px-3 pb-2 truncate ${T.sheetHead}`}>{m.content.slice(0, 40)}</div>
                            <button onClick={() => { setEditing(m); setEditDraft(m.content); setMenuFor(null); }} className={`w-full text-left px-4 py-3 rounded-xl text-[13px] ${T.sheetItem}`}>编辑</button>
                            {isLastAssistant && (
                                <button onClick={handleReroll} className={`w-full text-left px-4 py-3 rounded-xl text-[13px] ${T.sheetItem}`}>重新生成</button>
                            )}
                            <button onClick={() => openForward([m])} className={`w-full text-left px-4 py-3 rounded-xl text-[13px] ${T.sheetItem}`}>转发</button>
                            <button onClick={() => { setDeleting(m); setMenuFor(null); }} className={`w-full text-left px-4 py-3 rounded-xl text-[13px] ${T.sheetDanger}`}>删除</button>
                            <button onClick={() => setMenuFor(null)} className={`w-full text-left px-4 py-3 rounded-xl text-[13px] ${T.sheetCancel}`}>取消</button>
                        </div>
                    </div>
                );
            })()}

            {/* 编辑弹窗 */}
            <Modal isOpen={!!editing} title="编辑消息" onClose={() => setEditing(null)} footer={<>
                <button onClick={() => setEditing(null)} className="flex-1 py-2.5 bg-slate-100 text-slate-600 font-bold rounded-xl">取消</button>
                <button onClick={handleEditSave} className="flex-1 py-2.5 bg-primary text-white font-bold rounded-xl">保存</button>
            </>}>
                <textarea value={editDraft} onChange={e => setEditDraft(e.target.value)} rows={4}
                    className="w-full bg-slate-100 rounded-xl p-3 text-sm outline-none focus:ring-1 focus:ring-primary/30 resize-none" />
            </Modal>

            {/* 删除确认 */}
            <Modal isOpen={!!deleting} title="删除这条消息？" onClose={() => setDeleting(null)} footer={<>
                <button onClick={() => setDeleting(null)} className="flex-1 py-2.5 bg-slate-100 text-slate-600 font-bold rounded-xl">取消</button>
                <button onClick={handleDelete} className="flex-1 py-2.5 bg-rose-500 text-white font-bold rounded-xl">删除</button>
            </>}>
                <p className="text-sm text-slate-500">只从这段关系网对话里移除，不影响你与 {owner.name} 的主聊天。</p>
            </Modal>

            {/* 转发：多选目标角色 */}
            {forwarding && (() => {
                const candidates = characters.filter(c => c.id !== owner.id);
                const allSelected = candidates.length > 0 && candidates.every(c => forwardTargetIds.has(c.id));
                const toggle = (id: string) => setForwardTargetIds(prev => {
                    const next = new Set(prev);
                    if (next.has(id)) next.delete(id); else next.add(id);
                    return next;
                });
                return (
                    <div className="absolute inset-0 z-[75] flex items-end" onClick={() => setForwarding(null)}>
                        <div className="absolute inset-0 bg-black/55" />
                        <div className={`relative w-full max-h-[76%] flex flex-col rounded-t-3xl p-4 pb-8 animate-slide-up ${T.sheet}`} onClick={e => e.stopPropagation()}>
                            <div className="flex items-center justify-between gap-2 mb-1">
                                <div className={`text-[13px] font-bold ${T.itemName}`}>转发给谁</div>
                                <button onClick={() => setForwardTargetIds(allSelected ? new Set() : new Set(candidates.map(c => c.id)))}
                                    disabled={candidates.length === 0}
                                    className="text-[11px] font-bold text-primary px-2 py-1 rounded-lg bg-primary/10 disabled:opacity-40">
                                    {allSelected ? '清空' : '全选'}
                                </button>
                            </div>
                            <div className={`text-[10.5px] mb-3 ${T.sub}`}>已选 {forwarding.length} 条消息，将以你的名义原样发给每个选中的角色</div>
                            <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar space-y-1">
                                {candidates.map(c => {
                                    const checked = forwardTargetIds.has(c.id);
                                    return (
                                        <button key={c.id} onClick={() => toggle(c.id)}
                                            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl active:scale-[0.99] transition text-left border ${checked ? 'border-primary/50 bg-primary/10' : `border-transparent ${T.itemHover}`}`}>
                                            {c.avatar ? <img src={c.avatar} className="w-9 h-9 rounded-xl object-cover shrink-0" alt="" />
                                                : <div className="w-9 h-9 rounded-xl bg-primary/30 flex items-center justify-center text-[13px] font-bold shrink-0">{c.name[0]}</div>}
                                            <span className={`flex-1 min-w-0 text-[13px] truncate ${T.itemName}`}>{c.name}</span>
                                            <span className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 ${checked ? 'bg-primary border-primary' : T.circle}`}>
                                                {checked && <svg viewBox="0 0 20 20" fill="currentColor" className="w-3 h-3 text-white"><path d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 1 1 1.4-1.4l3.8 3.8 6.8-6.8a1 1 0 0 1 1.4 0Z" /></svg>}
                                            </span>
                                        </button>
                                    );
                                })}
                                {candidates.length === 0 && <div className={`text-center text-[12px] py-6 ${T.sub}`}>没有其他角色可以转发</div>}
                            </div>
                            <label className="flex items-center gap-2 py-2 cursor-pointer select-none">
                                <input type="checkbox" checked={forwardAutoReply} onChange={e => setForwardAutoReply(e.target.checked)} className="accent-primary" />
                                <span className={`text-[11px] ${T.label}`}>转发后让 TA 们依次回复</span>
                            </label>
                            <div className="flex gap-2">
                                <button onClick={() => setForwarding(null)} className={`px-4 py-2.5 rounded-xl text-[12px] ${T.ghostBtn}`}>取消</button>
                                <button onClick={() => handleForwardToCharacters(Array.from(forwardTargetIds))}
                                    disabled={forwardTargetIds.size === 0 || forwardSending}
                                    className="flex-1 py-2.5 rounded-xl bg-primary text-white text-[13px] font-bold active:scale-[0.98] transition disabled:opacity-40">
                                    {forwardSending ? '转发中…' : `转发给 ${forwardTargetIds.size} 个角色`}
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* 转述确认 */}
            <Modal isOpen={relayConfirm} title="让 TA 传过去？" onClose={() => setRelayConfirm(false)} footer={<>
                <button onClick={() => setRelayConfirm(false)} className="flex-1 py-2.5 bg-slate-100 text-slate-600 font-bold rounded-xl">取消</button>
                <button onClick={handleRelay} className="flex-1 py-2.5 bg-amber-500 text-white font-bold rounded-xl">传过去</button>
            </>}>
                <p className="text-sm text-slate-600 leading-relaxed">
                    会把你们刚才聊的事交给「{displayName}」，让 TA 主动去找 {owner.name} 提起来。
                    之后回到联系人页点「偷看后续对话」，就能继续看他们聊了什么。
                </p>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                    {owner.name} 是第一次听说这件事，不会未卜先知。
                </p>
            </Modal>
        </div>
    );
};

export default ContactChatView;
