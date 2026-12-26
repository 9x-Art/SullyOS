/**
 * 活人系统 · 关系网录入面板
 *
 * 用户给角色填关系人骨架（name/relation/bond/note），系统养近况（currentState/openThreads，只读展示）。
 * 数据存 CharacterProfile.relationshipAccounts，走父组件 handleChange → 自动保存。
 * 生命周期铁律：删除是唯一把人移出关系网的入口；note 用户手写不被覆盖。
 *
 * 两种录入方式：
 * - 手动：自己填一个人。
 * - 「让 AI 推荐」：让模型基于角色人设 + 用户档案，建议几个候选人，用户逐个编辑后再确认加入。
 */
import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { APIConfig, CharacterProfile, RelationshipAccount } from '../../types';
import { safeFetchJson, extractContent } from '../../utils/safeApi';
import ContactChatView from '../chat/ContactChatView';
import type { ContactLike } from '../../utils/contactChat';

interface Props {
    accounts: RelationshipAccount[];
    onChange: (accounts: RelationshipAccount[]) => void;
    /** 确认加入 AI 候选（把编辑后的候选一次性追加） */
    onAddAccounts: (accounts: RelationshipAccount[]) => void;
    /** 关系网所属的角色本体（「进入聊天」的机主，必传） */
    owner: CharacterProfile;
    charContext: {
        name: string;
        description: string;
        systemPrompt: string;
        worldview: string;
    };
    userName: string;
    apiConfig: APIConfig;
    /** 近期对话上下文（角色和用户最近的聊天），让 AI 推荐的人贴合剧情里出现过的人。可空 */
    recentContext?: string;
    /** 「由 ta 告知 char」：把用户与 NPC 的聊天摘要交给 NPC 主动去找机主聊（生成查手机里的 NPC↔char 对话） */
    onRelayTellChar: (account: RelationshipAccount, summary: string) => Promise<void>;
}

const SOFT_LIMIT = 6;

/** AI 候选草稿（用户可编辑） */
interface Candidate {
    id: number;
    name: string;
    relation: string;
    bond: string;
    note: string;
}

function genId(): string {
    return `racc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function RelationshipPanel({ accounts, onChange, onAddAccounts, owner, charContext, userName, apiConfig, recentContext, onRelayTellChar }: Props) {
    // 手动录入草稿
    const [draft, setDraft] = useState({ name: '', relation: '', bond: '', note: '' });
    // #3 手动添加表单默认折叠（点按钮才展开）
    const [showManualForm, setShowManualForm] = useState(false);
    // #2 每张卡的「···」菜单当前展开给哪个 id
    const [menuForId, setMenuForId] = useState<string | null>(null);
    // #6 编辑态：点卡片标题展开（非点常驻文字链接）
    const [editingId, setEditingId] = useState<string | null>(null);
    // NPC 1:1 聊天：当前进入聊天的人（复用查手机的 ContactChatView，会话 rel:<ownerId>:<raccId>）
    const [chatWith, setChatWith] = useState<RelationshipAccount | null>(null);
    // AI 推荐
    const [generating, setGenerating] = useState(false);
    const [candidates, setCandidates] = useState<Candidate[]>([]);
    const [aiError, setAiError] = useState('');

    const update = (next: RelationshipAccount[]) => onChange(next);

    const addAccount = () => {
        const name = draft.name.trim();
        if (!name) return;
        if (accounts.some((a) => a.name.trim() === name)) {
            alert('这个人已经在关系网里了');
            return;
        }
        if (accounts.length >= SOFT_LIMIT) {
            alert(`关系网建议最多 ${SOFT_LIMIT} 人，别贪多`);
            return;
        }
        const account: RelationshipAccount = {
            id: genId(),
            charId: '',
            name,
            relation: draft.relation.trim() || undefined,
            bond: draft.bond.trim() || undefined,
            note: draft.note.trim() || undefined,
            createdAt: Date.now(),
        };
        update([...accounts, account]);
        setDraft({ name: '', relation: '', bond: '', note: '' });
    };

    const patchAccount = (id: string, patch: Partial<RelationshipAccount>) => {
        update(accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)));
    };

    const removeAccount = (id: string) => {
        const a = accounts.find((x) => x.id === id);
        if (a && !window.confirm(`把「${a.name}」移出关系网？这只是从骨架移除，不影响角色记忆。`)) return;
        update(accounts.filter((a) => a.id !== id));
    };

    const patchCandidate = (id: number, patch: Partial<Candidate>) => {
        setCandidates((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    };

    const generateCandidates = async () => {
        if (!apiConfig || !apiConfig.apiKey || !apiConfig.baseUrl) {
            setAiError('请先在「设置 → API」里配置 API Key');
            return;
        }
        if (accounts.length >= SOFT_LIMIT) {
            setAiError(`关系网已有 ${accounts.length} 人（上限 ${SOFT_LIMIT}），先把人删到 ${SOFT_LIMIT} 以下再让 AI 推荐`);
            return;
        }
        setGenerating(true);
        setAiError('');
        try {
            const existingNames = accounts.map((a) => a.name.trim()).filter(Boolean);
            const charBio = [
                charContext.name && `角色名：${charContext.name}`,
                charContext.description && `角色设定：${charContext.description}`,
                charContext.systemPrompt && `系统提示：${charContext.systemPrompt.slice(0, 500)}`,
                charContext.worldview && `世界观：${charContext.worldview.slice(0, 500)}`,
            ].filter(Boolean).join('\n');

            const prompt = `你是角色关系网设计师。请为下面这个角色设计几个「他身边有谁」的关系人（3~6 个），让他的世界有人、有事，别太空。

角色信息：
${charBio || '(无角色信息)'}

对象：${userName || '用户'}（他是这个角色最亲近的人）
${
    recentContext ? `
### 近期剧情（角色和用户最近聊过的内容，参考这些提到的人/事来推荐关系人）：
${recentContext}` : ''
}
要求：
1. 每个人给：name（名字）、relation（与角色的关系：发小/同事/家人/前辈/室友…）、bond（亲疏基调：铁哥们/面和心不和/敬而远之…）、note（一句话人设，让这个角色生动）。
2. 这些人要有「会变的状态」和「可能悬着的事」的潜力，别是静止标签；但不要在 note 里写死剧情，只给人物底色。
3. **优先基于上面「近期剧情」里已经出现过、或被角色提过的人物**去提炼关系人——这样关系网才和正在发生的故事咬合，而不是凭空造一批从没出现过的人。剧情里没有明确人名的，再按人设合理虚构。
4. 避免和对象（${userName}）重复；关系人之间也别都一个调。
${existingNames.length ? `5. 下面这些人已经存在，请避开：${existingNames.join('、')}` : ''}

只输出 JSON 数组，不要 markdown 代码块，直接返回：
[{"name":"","relation":"","bond":"","note":""}]`;

            const data = await safeFetchJson(`${apiConfig.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiConfig.apiKey}` },
                body: JSON.stringify({
                    model: apiConfig.model,
                    messages: [{ role: 'user', content: prompt }],
                    max_tokens: 2000,
                    temperature: 0.8,
                    stream: apiConfig.stream === true,
                }),
            }, 0);
            const content = extractContent(data).replace(/```json/g, '').replace(/```/g, '').trim();
            const parsed: { name?: string; relation?: string; bond?: string; note?: string }[] = JSON.parse(content);
            if (!Array.isArray(parsed) || parsed.length === 0) throw new Error('AI 没返回有效候选人');
            const room = SOFT_LIMIT - accounts.length;
            setCandidates(
                parsed
                    .filter((p) => p.name && p.name.trim())
                    .slice(0, room)
                    .map((p, i) => ({
                        id: Date.now() + i,
                        name: (p.name || '').trim(),
                        relation: (p.relation || '').trim(),
                        bond: (p.bond || '').trim(),
                        note: (p.note || '').trim(),
                    })),
            );
        } catch (e: any) {
            setAiError(`生成失败: ${e?.message || '未知错误'}`);
        } finally {
            setGenerating(false);
        }
    };

    const confirmCandidates = () => {
        const room = SOFT_LIMIT - accounts.length;
        const valid = candidates
            .filter((c) => c.name.trim())
            .slice(0, room)
            .map((c): RelationshipAccount => ({
                id: genId(),
                charId: '',
                name: c.name.trim(),
                relation: c.relation.trim() || undefined,
                bond: c.bond.trim() || undefined,
                note: c.note.trim() || undefined,
                createdAt: Date.now(),
            }));
        if (!valid.length) return;
        onAddAccounts([...accounts, ...valid]);
        setCandidates([]);
    };

    // #9 色板分级：容器卡（表单/说明区）= 浅灰底无边框；内容卡（人物列表）= 白底+细边+投影
    const containerCls = 'bg-slate-50 border-0 rounded-2xl p-4';
    const cardCls = 'bg-white rounded-2xl shadow-sm border border-slate-100';

    return (
        <div className="space-y-4 animate-fade-in">
            <p className="text-xs text-slate-400 leading-relaxed">
                这是「他」身边有谁。你填骨架（3~6 人够了），系统会养他们的近况——别贪多，关系网不是通讯录。也可以让 AI 先推荐几个再改。
            </p>

            {/* AI 推荐（容器卡） */}
            <div className={`${containerCls} space-y-2`}>
                <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-slate-700">✨ 让 AI 推荐几个人</span>
                    <button onClick={generateCandidates} disabled={generating} className="px-3 py-1.5 bg-primary text-white rounded-full text-xs font-bold active:scale-95 transition-transform disabled:opacity-50">
                        {generating ? '生成中…' : '推荐'}
                    </button>
                </div>
                {aiError && <div className="text-xs text-red-500">{aiError}</div>}

                {candidates.length > 0 && (
                    <div className="space-y-2">
                        {candidates.map((c) => (
                            <div key={c.id} className="border border-slate-100 rounded-2xl p-2 space-y-1.5 bg-slate-50">
                                <div className="flex gap-2">
                                    <input value={c.name} onChange={(e) => patchCandidate(c.id, { name: e.target.value })} className="flex-1 bg-white rounded-lg px-2 py-1 text-xs font-medium border border-slate-200 focus:outline-none focus:border-primary" placeholder="名字" />
                                    <input value={c.relation} onChange={(e) => patchCandidate(c.id, { relation: e.target.value })} className="flex-1 bg-white rounded-lg px-2 py-1 text-xs border border-slate-200 focus:outline-none focus:border-primary" placeholder="关系" />
                                </div>
                                <input value={c.bond} onChange={(e) => patchCandidate(c.id, { bond: e.target.value })} className="w-full bg-white rounded-lg px-2 py-1 text-xs border border-slate-200 focus:outline-none focus:border-primary" placeholder="亲疏基调" />
                                <input value={c.note} onChange={(e) => patchCandidate(c.id, { note: e.target.value })} className="w-full bg-white rounded-lg px-2 py-1 text-xs border border-slate-200 focus:outline-none focus:border-primary" placeholder="一句话人设" />
                            </div>
                        ))}
                        <div className="flex gap-2">
                            <button onClick={confirmCandidates} className="flex-1 px-3 py-2 bg-primary text-white rounded-full text-xs font-bold active:scale-95 transition-transform">全部加入关系网</button>
                            <button onClick={() => setCandidates([])} className="px-3 py-2 bg-slate-100 text-slate-500 rounded-full text-xs">丢弃</button>
                        </div>
                    </div>
                )}
            </div>

            {/* 手动新增：#3 默认折叠成按钮，点击才展开表单，首屏给人物列表让位 */}
            <div className={`${containerCls}`}>
                {!showManualForm ? (
                    <button onClick={() => setShowManualForm(true)} className="w-full flex items-center justify-center gap-1.5 py-2 rounded-full border border-slate-200 text-slate-500 text-sm font-medium hover:bg-slate-50 active:scale-[0.99] transition-all">
                        <span className="text-slate-400">＋</span> 手动添加
                    </button>
                ) : (
                    <div className="space-y-2">
                        <div className="text-sm font-semibold text-slate-700">手动加一个人</div>
                        <div className="grid grid-cols-1 gap-2">
                            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="名字（必填）" className="w-full bg-slate-50 rounded-xl px-3 py-2 text-sm border border-slate-200 focus:outline-none focus:border-primary" />
                            <input value={draft.relation} onChange={(e) => setDraft({ ...draft, relation: e.target.value })} placeholder="关系（发小 / 同事 / 家人 / 前辈…）" className="w-full bg-slate-50 rounded-xl px-3 py-2 text-sm border border-slate-200 focus:outline-none focus:border-primary" />
                            <input value={draft.bond} onChange={(e) => setDraft({ ...draft, bond: e.target.value })} placeholder="亲疏基调（铁哥们 / 面和心不和 / 敬而远之…）" className="w-full bg-slate-50 rounded-xl px-3 py-2 text-sm border border-slate-200 focus:outline-none focus:border-primary" />
                            <input value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="一句话人设（留空系统可编）" className="w-full bg-slate-50 rounded-xl px-3 py-2 text-sm border border-slate-200 focus:outline-none focus:border-primary" />
                        </div>
                        <div className="flex gap-2">
                            <button onClick={addAccount} className="flex-1 px-4 py-2 bg-primary text-white rounded-full text-xs font-bold active:scale-95 transition-transform">添加</button>
                            <button onClick={() => setShowManualForm(false)} className="px-4 py-2 bg-slate-100 text-slate-500 rounded-full text-xs">取消</button>
                        </div>
                    </div>
                )}
            </div>

            {/* 账户列表 */}
            {accounts.length === 0 ? (
                <div className={`${cardCls} p-6 text-center text-sm text-slate-400`}>还没有关系人。先加一个，他就有自己的「人」了。</div>
            ) : (
                accounts.map((a) => {
                    // #5 时间小字：上次提及 N 天前（数据已有 lastMentioned）
                    const lastTs = a.lastMentioned;
                    const daysAgo = lastTs ? Math.max(0, Math.floor((Date.now() - lastTs) / 86400000)) : null;
                    const mentionLabel = daysAgo !== null ? `上次提及 ${daysAgo} 天前` : '';
                    // #6 点卡片标题区展开编辑（而非常驻文字链接）
                    const expanded = editingId === a.id;
                    return (
                        <div key={a.id} className={`${cardCls} p-4`}>
                            {/* 标题行：名字 + 关系 tag + 时间小字 + 「···」菜单 */}
                            <div className="flex items-start justify-between gap-2 relative">
                                <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <button
                                            onClick={() => setEditingId(expanded ? null : a.id)}
                                            className="font-semibold text-slate-800 hover:text-primary transition-colors text-left"
                                        >
                                            {a.name}
                                        </button>
                                        {a.relation && (
                                            <span className="text-[10px] bg-violet-50 text-violet-600 px-2 py-0.5 rounded-full">{a.relation}</span>
                                        )}
                                        {/* NPC 1:1 聊天入口：点进去和这个人直接私聊（简化版聊天，记录持久保存） */}
                                        <button
                                            onClick={() => setChatWith(a)}
                                            className="text-[10px] bg-sky-50 text-sky-600 border border-sky-100 px-2 py-0.5 rounded-full hover:bg-sky-100 active:scale-95 transition-all"
                                            title="和 ta 私聊"
                                        >
                                            💬 进入聊天
                                        </button>
                                    </div>
                                    {mentionLabel && (
                                        <div className="mt-0.5 text-[11px] text-slate-400">{mentionLabel}</div>
                                    )}
                                </div>
                                {/* #2 移除等操作收进「···」菜单，避免危险操作常驻裸奔 */}
                                <div className="relative shrink-0">
                                    <button
                                        onClick={() => setMenuForId(menuForId === a.id ? null : a.id)}
                                        className="w-8 h-8 flex items-center justify-center rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 active:scale-95 transition-all"
                                        aria-label="更多操作"
                                    >
                                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
                                    </button>
                                    {menuForId === a.id && (
                                        <>
                                            <div className="fixed inset-0 z-40" onClick={() => setMenuForId(null)} />
                                            <div className="absolute right-0 top-9 z-50 bg-white rounded-xl shadow-lg border border-slate-100 py-1 min-w-[120px]">
                                                <button
                                                    onClick={() => { setMenuForId(null); setEditingId(expanded ? null : a.id); }}
                                                    className="w-full text-left px-3 py-2 text-xs text-slate-600 hover:bg-slate-50"
                                                >
                                                    编辑
                                                </button>
                                                <button
                                                    onClick={() => { setMenuForId(null); removeAccount(a.id); }}
                                                    className="w-full text-left px-3 py-2 text-xs text-red-500 hover:bg-red-50"
                                                >
                                                    移除
                                                </button>
                                            </div>
                                        </>
                                    )}
                                </div>
                            </div>

                            {/* #5 第二行：bond 独立小 chip，不和名字混排 */}
                            {a.bond && (
                                <div className="mt-1.5 inline-flex items-center text-[11px] bg-slate-100 text-slate-500 px-2 py-0.5 rounded-full">{a.bond}</div>
                            )}

                            {/* #5 印象行：去 ✍️ emoji，斜体小字，明确是「他的主观印象」而非事实 */}
                            {a.note && <div className="mt-1.5 text-[13px] text-slate-500 italic">{a.note}</div>}

                            {/* 系统养的近况（只读） */}
                            {a.currentState && <div className="mt-2 text-xs text-slate-600 bg-slate-50 rounded-lg px-2 py-1.5">近况：{a.currentState}</div>}
                            {(a.openThreads ?? []).filter((t) => t.open).length > 0 && (
                                <div className="mt-1 text-xs text-amber-600">
                                    悬着的事：{(a.openThreads ?? []).filter((t) => t.open).map((t) => t.title).join('；')}
                                </div>
                            )}

                            {/* #6 编辑态：点卡片标题展开 */}
                            {expanded && (
                                <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                                    <input value={a.relation || ''} onChange={(e) => patchAccount(a.id, { relation: e.target.value })} placeholder="关系" className="w-full bg-slate-50 rounded-xl px-3 py-1.5 text-xs border border-slate-200 focus:outline-none focus:border-primary" />
                                    <input value={a.bond || ''} onChange={(e) => patchAccount(a.id, { bond: e.target.value })} placeholder="亲疏基调" className="w-full bg-slate-50 rounded-xl px-3 py-1.5 text-xs border border-slate-200 focus:outline-none focus:border-primary" />
                                    <input value={a.note || ''} onChange={(e) => patchAccount(a.id, { note: e.target.value })} placeholder="一句话人设" className="w-full bg-slate-50 rounded-xl px-3 py-1.5 text-xs border border-slate-200 focus:outline-none focus:border-primary" />
                                    <button onClick={() => setEditingId(null)} className="w-full py-1.5 text-xs text-slate-400 hover:text-slate-600">完成</button>
                                </div>
                            )}
                        </div>
                    );
                })
            )}

            {/* NPC 1:1 聊天覆盖层：复用查手机的联系人聊天视图（编辑/删除/reroll/转发齐全）。
                人设从关系网条目拼装：relation+bond→identity，note→note，learned→learned。
                2026-11-14：createPortal 挂到 document.body —— 面板祖先链上有带 transform 的动画容器，
                会把 fixed inset-0 劫持成相对该容器定位（用户看到「不是全屏」的根因）；
                portal 彻底逃到视口。theme="light" 走白色版，查手机入口不传保持深色不动。 */}
            {chatWith && owner && createPortal(
                <div className="fixed inset-0 z-[90]">
                    <ContactChatView
                        theme="light"
                        owner={owner}
                        contact={{
                            id: chatWith.id,
                            name: chatWith.name,
                            kind: 'npc',
                            identity: [chatWith.relation, chatWith.bond].filter(Boolean).join(' · ') || undefined,
                            note: chatWith.note,
                            learned: chatWith.learned,
                        } as ContactLike}
                        onBack={() => setChatWith(null)}
                        onRelay={(summary) => onRelayTellChar(chatWith, summary)}
                    />
                </div>,
                document.body
            )}
        </div>
    );
}
