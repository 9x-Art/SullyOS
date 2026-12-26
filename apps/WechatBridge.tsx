import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOS } from '../context/OSContext';
import { useChatAI } from '../hooks/useChatAI';
import { loadCharacterContextMessages } from '../utils/chatContextRange';
import { DB } from '../utils/db';
import { Message } from '../types';
import { Plugs, Link as LinkIcon, Trash, ChatCircleDots } from '@phosphor-icons/react';

/**
 * 微信桥 · 多角色公众号测试号接入
 *
 * 架构：每角色一个测试号（号即身份）。Worker（chacha-memory.de5.net/wx）只做哑中继，
 * 攒批与静默触发的智能全在这里：
 *   轮询 pull → 按 toAccount 分组攒批 → 停手 N 秒（per-char，神经链接「设定」页可设，默认15s）→
 *   合并消息写入该角色私聊 DB → useChatAI 生成 → 新 assistant 消息 POST 给 Worker 发回微信。
 *
 * 纪律（同 QQBridge）：页面要保持打开（浏览器 = LLM 后端，apiKey 与记忆不出本机）。
 * 账号绑定：Worker 收到消息时 XML 自带 ToUserName（发给哪个号），按号查绑定表路由角色。
 */

const LS = {
    workerUrl: 'wxBridge:workerUrl',
    deviceToken: 'wxBridge:deviceToken',
    enabled: 'wxBridge:enabled',
    /** 已落库的微信消息 id（Worker 全局自增，全局唯一）；防 pull 反复拉到 pending 消息重复落库 */
    landedIds: 'wxBridge:landedIds',
    /** 是否关闭被动绑定弹窗（未绑号发消息时不弹，手动新增仍可用） */
    muteBindPrompt: 'wxBridge:muteBindPrompt',
} as const;

/** 已落库的 wechatMsgId 集合，模块级缓存，避免每次落库都读 localStorage。 */
let landedIdsCache: Set<number> | null = null;
function getLandedIds(): Set<number> {
    if (landedIdsCache) return landedIdsCache;
    try {
        const arr = JSON.parse(localStorage.getItem(LS.landedIds) || '[]');
        landedIdsCache = new Set(Array.isArray(arr) ? arr.filter((n: unknown) => typeof n === 'number') : []);
    } catch { landedIdsCache = new Set(); }
    return landedIdsCache!;
}
function markLanded(id: number) {
    const set = getLandedIds();
    if (set.has(id)) return false;
    set.add(id);
    try {
        // 只留最近 2000 个 id，防 localStorage 无限膨胀
        const trimmed = [...set].slice(-2000);
        localStorage.setItem(LS.landedIds, JSON.stringify(trimmed));
        landedIdsCache = new Set(trimmed);
    } catch { /* localStorage 不可用时仅靠内存缓存 */ }
    return true;
}

const DEFAULT_WORKER_URL = 'https://chacha-memory.de5.net/wx';
const POLL_MS = 4000;
const DEFAULT_SILENCE_SEC = 15;

interface PulledMessage {
    id: number;
    toAccount: string | null;
    fromUser: string;
    content: string;
    createdAt: number;
    charId: string | null;
    label: string | null;
}

interface AccountInfo {
    to_account: string;
    appid: string;
    secret: string;
    char_id: string;
    label: string | null;
}

/** 一组攒批：同一次静默窗口内、发给同一个测试号的消息 */
interface PendingBatch {
    toAccount: string;
    charId: string | null;
    fromUser: string;
    contents: string[];
    /** 最后一条消息到达时间（计时器锚点） */
    lastAt: number;
    ids: number[];
}

const formatTs = (ts: number) => {
    const d = new Date(ts);
    return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}:${d.getSeconds().toString().padStart(2, '0')}`;
};

const WechatBridge: React.FC = () => {
    const { characters, addToast, closeApp } = useOS();

    const [workerUrl, setWorkerUrl] = useState(() => localStorage.getItem(LS.workerUrl) || DEFAULT_WORKER_URL);
    const [deviceToken, setDeviceToken] = useState(() => localStorage.getItem(LS.deviceToken) || '');
    const [enabled, setEnabled] = useState(() => localStorage.getItem(LS.enabled) === '1');

    useEffect(() => { localStorage.setItem(LS.workerUrl, workerUrl); }, [workerUrl]);
    useEffect(() => { localStorage.setItem(LS.deviceToken, deviceToken); }, [deviceToken]);
    useEffect(() => { localStorage.setItem(LS.enabled, enabled ? '1' : '0'); }, [enabled]);

    const [accounts, setAccounts] = useState<AccountInfo[]>([]);
    const [pending, setPending] = useState<PulledMessage[]>([]);
    const [fireBatches, setFireBatches] = useState<PendingBatch[]>([]);
    const [logs, setLogs] = useState<{ ts: number; text: string; kind: 'info' | 'in' | 'out' | 'error' }[]>([]);
    const [stats, setStats] = useState({ received: 0, sent: 0 });
    const [bindTarget, setBindTarget] = useState<PulledMessage | null>(null);
    const [bindAppId, setBindAppId] = useState('');
    const [bindSecret, setBindSecret] = useState('');
    const [bindCharId, setBindCharId] = useState('');
    /** 手动新增模式：不靠消息触发，用户自己填号。true 时弹窗显示「原始ID」输入框。 */
    const [bindManual, setBindManual] = useState(false);
    const [bindToAccount, setBindToAccount] = useState('');
    /** 被动绑定弹窗静音：未绑号发消息时不再弹（旧号等烦人的号可用），手动新增不受影响 */
    const [muteBindPrompt, setMuteBindPrompt] = useState(() => localStorage.getItem(LS.muteBindPrompt) === '1');
    useEffect(() => { localStorage.setItem(LS.muteBindPrompt, muteBindPrompt ? '1' : '0'); }, [muteBindPrompt]);

    /** 手动唤起绑定弹窗（在手机上直接把公众号和角色连起来）。 */
    const openManualBind = () => {
        setBindManual(true);
        setBindTarget(null);
        setBindToAccount('');
        setBindAppId('');
        setBindSecret('');
        setBindCharId('');
    };

    const log = useCallback((text: string, kind: 'info' | 'in' | 'out' | 'error' = 'info') => {
        setLogs(prev => [...prev.slice(-199), { ts: Date.now(), text, kind }]);
    }, []);

    // 一次性清理历史重复：早期版本 pull 反复落库导致同一条微信消息存了多份。
    // 只动 source==='wechat' 的消息，按 wechatMsgId 分组保留最早一条，删掉其余。
    const dedupDoneRef = useRef(false);
    useEffect(() => {
        if (dedupDoneRef.current || characters.length === 0) return;
        dedupDoneRef.current = true;
        (async () => {
            try {
                const dupIds: number[] = [];
                for (const c of characters) {
                    const msgs = await DB.getMessagesByCharId(c.id, true);
                    const seen = new Set<number>();
                    for (const m of msgs) {
                        const meta = (m as any).metadata;
                        if (!meta || meta.source !== 'wechat' || typeof meta.wechatMsgId !== 'number') continue;
                        if (seen.has(meta.wechatMsgId)) dupIds.push(m.id);
                        else seen.add(meta.wechatMsgId);
                    }
                }
                if (dupIds.length > 0) {
                    await DB.deleteMessages(dupIds);
                    log(`清理了 ${dupIds.length} 条重复的微信消息`, 'info');
                    addToast(`已清理 ${dupIds.length} 条重复消息`);
                }
            } catch (e) {
                console.warn('[WechatBridge] 去重清理失败:', e);
            }
        })();
    }, [characters, log, addToast]);

    const api = useCallback(async (path: string, init?: RequestInit) => {
        const res = await fetch(`${workerUrl.replace(/\/+$/, '')}/api/${path}`, {
            ...init,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${deviceToken}`, ...(init?.headers || {}) },
        });
        return res.json() as Promise<{ ok: boolean; error?: string } & Record<string, unknown>>;
    }, [workerUrl, deviceToken]);

    const silenceOf = useCallback((charId: string | null) => {
        const c = charId ? characters.find(x => x.id === charId) : null;
        return (c?.wechatBridgeSilenceSec as number | undefined) ?? DEFAULT_SILENCE_SEC;
    }, [characters]);

    const charNameOf = useCallback((charId: string | null) => {
        return charId ? (characters.find(x => x.id === charId)?.name || charId) : null;
    }, [characters]);

    // ── 轮询：拉 pending 消息 + 账号列表 ─────────────────────
    const logRef = useRef(log);
    logRef.current = log;

    useEffect(() => {
        if (!enabled || !deviceToken) return;
        let stopped = false;
        const tick = async () => {
            try {
                const [pullRes, accRes] = await Promise.all([api('pull?limit=100'), api('accounts')]);
                if (stopped) return;
                if (pullRes.ok) {
                    const fresh = (pullRes.messages as PulledMessage[]) || [];
                    setPending(prev => {
                        const seen = new Set(prev.map(m => m.id));
                        const added = fresh.filter(m => !seen.has(m.id));
                        if (added.length > 0) {
                            setStats(s => ({ ...s, received: s.received + added.length }));
                            for (const m of added) {
                                const name = m.charId ? charNameOf(m.charId) : null;
                                logRef.current(`← [${name || '未绑定 ' + m.toAccount}] ${m.content.slice(0, 60)}`, 'in');
                                // 手动新增弹窗开着时不让被动消息抢占（两种模式互斥）
                                if (!m.charId && m.toAccount && !bindManual && !muteBindPrompt) setBindTarget(prevB => prevB || m);
                                // 收到即落库（不等触发回复）：APK 聊天记录始终最新，
                                // 微信消息与 App 消息共享同一份上下文（metadata 标记来源）。
                                // 幂等：pull 每 4s 拉一次，pending 消息在 Worker 标 replied 前会被反复拉到，
                                // 必须按 wechatMsgId 去重，否则一条消息会落库成五六条。
                                if (m.charId && markLanded(m.id)) {
                                    void DB.saveMessage({
                                        charId: m.charId,
                                        role: 'user',
                                        type: 'text',
                                        content: m.content,
                                        metadata: { source: 'wechat', wechatTo: m.toAccount, wechatFrom: m.fromUser, wechatMsgId: m.id },
                                    });
                                }
                            }
                        }
                        // 只保留 Worker 里仍是 pending 的（可能已被其它端回复掉）
                        const freshIds = new Set(fresh.map(m => m.id));
                        return [...prev.filter(m => freshIds.has(m.id)), ...added].filter(
                            (m, i, arr) => arr.findIndex(x => x.id === m.id) === i,
                        );
                    });
                }
                if (accRes.ok) setAccounts((accRes.accounts as AccountInfo[]) || []);
            } catch (e: any) {
                logRef.current(`轮询失败: ${e?.message || e}`, 'error');
            }
        };
        tick();
        const timer = window.setInterval(tick, POLL_MS);
        return () => { stopped = true; window.clearInterval(timer); };
    }, [enabled, deviceToken, api, charNameOf, bindManual, muteBindPrompt]);

    // ── 静默触发：每组停手 N 秒后移出 pending、交给 CharReplier ──
    useEffect(() => {
        if (!enabled) return;
        const timer = window.setInterval(() => {
            const now = Date.now();
            setPending(prev => {
                const byAcc = new Map<string, PendingBatch>();
                for (const m of prev) {
                    if (!m.toAccount) continue;
                    const cur = byAcc.get(m.toAccount) || {
                        toAccount: m.toAccount, charId: m.charId, fromUser: m.fromUser,
                        contents: [], lastAt: 0, ids: [],
                    };
                    cur.contents.push(m.content);
                    cur.ids.push(m.id);
                    cur.lastAt = Math.max(cur.lastAt, m.createdAt);
                    if (!cur.charId && m.charId) cur.charId = m.charId;
                    byAcc.set(m.toAccount, cur);
                }
                const toFire: PendingBatch[] = [];
                const firedIds = new Set<number>();
                for (const b of byAcc.values()) {
                    const silence = silenceOf(b.charId) * 1000;
                    if (now - b.lastAt >= silence) {
                        toFire.push(b);
                        b.ids.forEach(id => firedIds.add(id));
                    }
                }
                if (toFire.length === 0) return prev;
                for (const b of toFire) {
                    logRef.current(`⏱ 停手 ${((now - b.lastAt) / 1000).toFixed(0)}s 到点 → 「${charNameOf(b.charId) || b.toAccount}」合并 ${b.contents.length} 条开始回复`, 'info');
                }
                setFireBatches(prevF => {
                    const known = new Set(prevF.map(b => b.toAccount));
                    return [...prevF, ...toFire.filter(b => !known.has(b.toAccount))];
                });
                return prev.filter(m => !firedIds.has(m.id));
            });
        }, 1000);
        return () => window.clearInterval(timer);
    }, [enabled, silenceOf, charNameOf]);

    const handleReplyDone = useCallback((toAccount: string, ok: boolean, err?: string) => {
        setFireBatches(prev => prev.filter(b => b.toAccount !== toAccount));
        if (ok) {
            setStats(s => ({ ...s, sent: s.sent + 1 }));
            log(`→ [${toAccount}] 回复已发回微信`, 'out');
        } else {
            log(`→ [${toAccount}] 回复失败: ${err || '未知'}`, 'error');
            addToast(`微信回复失败: ${err || '未知'}`, 'error');
        }
    }, [log, addToast]);

    // ── 绑定 / 解绑 ─────────────────────────────────────────
    const submitBind = async () => {
        // 手动模式用填入的原始ID，被动模式用消息自带的 toAccount
        const account = bindManual ? bindToAccount.trim() : bindTarget?.toAccount;
        if (!account || !bindAppId.trim() || !bindSecret.trim() || !bindCharId) {
            addToast(bindManual ? '原始ID / AppID / Secret / 角色都要填哦' : 'AppID / Secret / 角色都要填哦', 'error');
            return;
        }
        const res = await api('accounts', {
            method: 'POST',
            body: JSON.stringify({
                toAccount: account,
                appid: bindAppId.trim(),
                secret: bindSecret.trim(),
                charId: bindCharId,
                label: characters.find(c => c.id === bindCharId)?.name || '',
            }),
        });
        if (res.ok) {
            addToast('绑定成功，这个号以后就是 TA 的微信啦', 'success');
            setBindTarget(null); setBindManual(false); setBindToAccount(''); setBindAppId(''); setBindSecret(''); setBindCharId('');
            // 立刻刷新绑定列表，不用等下一次 4s 轮询
            const accRes = await api('accounts');
            if (accRes.ok) setAccounts((accRes.accounts as AccountInfo[]) || []);
        } else {
            addToast(`绑定失败: ${res.error}`, 'error');
        }
    };

    const unbind = async (toAccount: string) => {
        const res = await api(`accounts?toAccount=${encodeURIComponent(toAccount)}`, { method: 'DELETE' });
        if (res.ok) addToast('已解绑', 'info');
        else addToast(`解绑失败: ${res.error}`, 'error');
    };

    const statusText = !enabled ? '已关闭' : !deviceToken ? '缺设备令牌' : '运行中';
    const statusColor = !enabled ? 'bg-slate-300 text-slate-700'
        : !deviceToken ? 'bg-amber-300 text-amber-800'
        : 'bg-emerald-400 text-emerald-900';

    // 展示用：当前攒批（与触发 effect 同一份数据的只读视图）
    const displayBatches = useMemo(() => {
        const byAcc = new Map<string, PendingBatch>();
        for (const m of pending) {
            if (!m.toAccount) continue;
            const cur = byAcc.get(m.toAccount) || {
                toAccount: m.toAccount, charId: m.charId, fromUser: m.fromUser,
                contents: [], lastAt: 0, ids: [],
            };
            cur.contents.push(m.content);
            cur.lastAt = Math.max(cur.lastAt, m.createdAt);
            if (!cur.charId && m.charId) cur.charId = m.charId;
            byAcc.set(m.toAccount, cur);
        }
        return Array.from(byAcc.values());
    }, [pending]);

    return (
        <div className="h-full w-full bg-slate-50/50 flex flex-col font-light relative">
            <div className="bg-white/85 border-b border-white/40 shrink-0 z-10 sticky top-0" style={{ paddingTop: 'var(--safe-top)' }}>
                <div className="flex items-center px-4 py-3">
                    <button onClick={closeApp} className="p-2 -ml-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6 text-slate-600"><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" /></svg>
                    </button>
                    <h1 className="text-xl font-medium text-slate-700 tracking-wide ml-1">微信桥</h1>
                    <span className={`ml-auto text-[10px] font-bold px-2 py-1 rounded-full ${statusColor}`}>{statusText}</span>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 no-scrollbar pb-20">
                {/* 开关 */}
                <section className="bg-white rounded-3xl p-5 border border-slate-100 shadow-sm flex items-center gap-3">
                    <div className="p-2 bg-emerald-100 rounded-xl text-emerald-600"><Plugs weight="bold" className="w-4 h-4" /></div>
                    <div className="flex-1">
                        <div className="text-sm font-bold text-slate-700">接入微信</div>
                        <div className="text-[10px] text-slate-400">本页面需保持打开（生成在你手机上完成）</div>
                    </div>
                    <button onClick={() => setEnabled(v => !v)} className={`w-12 h-7 rounded-full transition-colors relative ${enabled ? 'bg-emerald-400' : 'bg-slate-200'}`}>
                        <span className={`absolute top-0.5 w-6 h-6 bg-white rounded-full shadow transition-all ${enabled ? 'left-[22px]' : 'left-0.5'}`} />
                    </button>
                </section>

                {/* 连接配置 */}
                <section className="bg-white rounded-3xl p-5 border border-slate-100 shadow-sm space-y-3">
                    <div className="text-[10px] font-bold text-indigo-500 uppercase tracking-widest">连接配置</div>
                    <label className="block text-[10px] text-slate-400">Worker 地址</label>
                    <input value={workerUrl} onChange={e => setWorkerUrl(e.target.value)} className="w-full bg-slate-50 rounded-xl px-3 py-2 text-xs text-slate-700 border border-slate-100" />
                    <label className="block text-[10px] text-slate-400">设备令牌</label>
                    <input value={deviceToken} onChange={e => setDeviceToken(e.target.value)} type="password" placeholder="Worker 部署时的 WX_DEVICE_TOKEN" className="w-full bg-slate-50 rounded-xl px-3 py-2 text-xs text-slate-700 border border-slate-100" />
                </section>

                {/* 已绑定账号 */}
                <section className="bg-white rounded-3xl p-5 border border-slate-100 shadow-sm space-y-3">
                    <div className="text-[10px] font-bold text-indigo-500 uppercase tracking-widest flex items-center justify-between">
                        <span className="flex items-center gap-1"><LinkIcon size={12} /> 角色的微信（{accounts.length}）</span>
                        <button onClick={openManualBind} className="text-indigo-500 text-[11px] font-bold px-2 py-1 rounded-lg bg-indigo-50 active:bg-indigo-100">+ 手动新增</button>
                    </div>
                    <label className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                        <span>未绑号的绑定弹窗（烦人的旧号可关掉）</span>
                        <button
                            type="button"
                            onClick={() => setMuteBindPrompt(v => !v)}
                            className={`w-10 h-5 rounded-full relative transition-colors shrink-0 ${muteBindPrompt ? 'bg-slate-300' : 'bg-emerald-400'}`}
                        >
                            <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${muteBindPrompt ? 'left-0.5' : 'left-[22px]'}`} />
                        </button>
                    </label>
                    {accounts.length === 0 && (
                        <div className="text-xs text-slate-400 text-center py-3 leading-5">
                            还没有角色绑定微信号。<br />点右上角「+ 手动新增」，填公众号信息就能连上角色；或让号先发条消息，也会弹出绑定入口。
                        </div>
                    )}
                    {accounts.map(a => {
                        const char = characters.find(c => c.id === a.char_id);
                        return (
                            <div key={a.to_account} className="flex items-center gap-3 bg-slate-50 rounded-2xl px-3 py-2.5">
                                {char?.avatar
                                    ? <img src={char.avatar} className="w-9 h-9 rounded-full object-cover" alt="" />
                                    : <div className="w-9 h-9 rounded-full bg-indigo-100 flex items-center justify-center text-indigo-500"><ChatCircleDots size={16} /></div>}
                                <div className="flex-1 min-w-0">
                                    <div className="text-sm font-bold text-slate-700 truncate">{char?.name || '（角色已删除）'}</div>
                                    <div className="text-[10px] text-slate-400 truncate">{a.to_account}</div>
                                </div>
                                <button onClick={() => unbind(a.to_account)} className="text-slate-300 hover:text-red-400 p-1"><Trash size={16} /></button>
                            </div>
                        );
                    })}
                </section>

                {/* 攒批状态 */}
                {enabled && (
                    <section className="bg-white rounded-3xl p-5 border border-slate-100 shadow-sm space-y-2">
                        <div className="text-[10px] font-bold text-indigo-500 uppercase tracking-widest">正在攒的消息（停手后自动回复）</div>
                        {displayBatches.length === 0 && <div className="text-xs text-slate-400 text-center py-2">暂时没有待回复的消息</div>}
                        {displayBatches.map(b => {
                            const silence = silenceOf(b.charId);
                            const remain = Math.max(0, silence - (Date.now() - b.lastAt) / 1000);
                            return (
                                <div key={b.toAccount} className="bg-slate-50 rounded-2xl px-3 py-2.5 text-xs text-slate-600">
                                    <span className="font-bold">{charNameOf(b.charId) || '未绑定 ' + b.toAccount}</span>
                                    ：已攒 {b.contents.length} 条，约 {Math.ceil(remain)}s 后回复
                                </div>
                            );
                        })}
                    </section>
                )}

                {/* 日志 */}
                <section className="bg-white rounded-3xl p-4 border border-slate-100 shadow-sm">
                    <div className="text-[10px] font-bold text-indigo-500 uppercase tracking-widest mb-2">日志（收 {stats.received} / 发 {stats.sent}）</div>
                    <div className="bg-slate-900 rounded-2xl p-3 max-h-48 overflow-y-auto font-mono text-[10px] leading-4">
                        {logs.length === 0 && <div className="text-slate-500">（暂无日志）</div>}
                        {logs.map((l, i) => (
                            <div key={i} className={l.kind === 'error' ? 'text-rose-400' : l.kind === 'in' ? 'text-sky-300' : l.kind === 'out' ? 'text-emerald-300' : 'text-slate-300'}>
                                [{formatTs(l.ts)}] {l.text}
                            </div>
                        ))}
                    </div>
                </section>
            </div>

            {/* 绑定弹窗（被动触发 或 手动新增） */}
            {(bindTarget || bindManual) && (
                <div className="absolute inset-0 z-30 bg-black/40 flex items-end" onClick={() => { setBindTarget(null); setBindManual(false); }}>
                    <div className="bg-white w-full rounded-t-3xl p-5 space-y-3" onClick={e => e.stopPropagation()}>
                        <div className="text-sm font-bold text-slate-700">{bindManual ? '手动新增 · 公众号 → 角色' : '绑定微信测试号 → 角色'}</div>
                        {bindManual ? (
                            <>
                                <div className="text-[10px] text-slate-400 leading-4">原始ID 是公众号的 gh_ 开头那串（测试号后台「账号信息」里可查）。AppID / 密钥也在同一页领取。</div>
                                <input value={bindToAccount} onChange={e => setBindToAccount(e.target.value)} placeholder="公众号原始ID（gh_ 开头）" className="w-full bg-slate-50 rounded-xl px-3 py-2 text-xs border border-slate-100" />
                                <input value={bindAppId} onChange={e => setBindAppId(e.target.value)} placeholder="appID（wx 开头）" className="w-full bg-slate-50 rounded-xl px-3 py-2 text-xs border border-slate-100" />
                                <input value={bindSecret} onChange={e => setBindSecret(e.target.value)} type="password" placeholder="appsecret" className="w-full bg-slate-50 rounded-xl px-3 py-2 text-xs border border-slate-100" />
                            </>
                        ) : (
                            <>
                                <div className="text-[10px] text-slate-400 break-all">号 {bindTarget?.toAccount}（刚发来「{bindTarget?.content.slice(0, 20)}」的那位）</div>
                                <input value={bindAppId} onChange={e => setBindAppId(e.target.value)} placeholder="该测试号的 appID（wx 开头）" className="w-full bg-slate-50 rounded-xl px-3 py-2 text-xs border border-slate-100" />
                                <input value={bindSecret} onChange={e => setBindSecret(e.target.value)} type="password" placeholder="该测试号的 appsecret" className="w-full bg-slate-50 rounded-xl px-3 py-2 text-xs border border-slate-100" />
                            </>
                        )}
                        <select value={bindCharId} onChange={e => setBindCharId(e.target.value)} className="w-full bg-slate-50 rounded-xl px-3 py-2 text-xs border border-slate-100">
                            <option value="">选一个角色…</option>
                            {characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                        </select>
                        <button onClick={submitBind} className="w-full py-3 bg-indigo-500 text-white rounded-2xl text-xs font-bold">绑定</button>
                    </div>
                </div>
            )}

            {/* 每个待回复账号一个无 UI 的回复器（hooks 数量随 fireBatches 稳定，不违反规则） */}
            {fireBatches.map(b => (
                <CharReplier
                    key={b.toAccount}
                    batch={b}
                    charId={b.charId}
                    workerUrl={workerUrl}
                    deviceToken={deviceToken}
                    onDone={handleReplyDone}
                    log={log}
                />
            ))}
        </div>
    );
};

/**
 * 单角色回复器（无 UI）：微信消息已由轮询落库（DB 即唯一事实源）→ 加载上下文 →
 * triggerAI 生成 → 把新 assistant 文本消息 POST 回 Worker 发回微信 → onDone 收尾。
 */
const CharReplier: React.FC<{
    batch: PendingBatch;
    charId: string | null;
    workerUrl: string;
    deviceToken: string;
    onDone: (toAccount: string, ok: boolean, err?: string) => void;
    log: (text: string, kind?: 'info' | 'in' | 'out' | 'error') => void;
}> = ({ batch, charId, workerUrl, deviceToken, onDone, log }) => {
    const { characters, apiConfig, userProfile, groups, realtimeConfig, memoryPalaceConfig, updateCharacter } = useOS();
    const char = useMemo(() => characters.find(c => c.id === charId) || null, [characters, charId]);
    const [messages, setMessages] = useState<Message[]>([]);
    const lastForwardedIdRef = useRef(0);
    const startedRef = useRef(false);
    const doneRef = useRef(false);

    const chatAI = useChatAI({
        char: char || undefined,
        userProfile,
        apiConfig,
        groups,
        emojis: [],
        categories: [],
        addToast: () => { /* 桥内静默 */ },
        setMessages,
        realtimeConfig,
        memoryPalaceConfig,
        updateCharacter,
    });

    // batch 到来：微信消息已由轮询落库（DB 即唯一事实源），直接加载上下文 → 生成（只跑一次）
    useEffect(() => {
        if (startedRef.current || doneRef.current || !char) return;
        startedRef.current = true;
        (async () => {
            try {
                const fresh = await loadCharacterContextMessages(char);
                setMessages(fresh);
                lastForwardedIdRef.current = fresh.reduce((acc, m) => Math.max(acc, m.id), 0);
                log(`🤖 [${char.name}] 加载 ${fresh.length} 条上下文，水位 id=${lastForwardedIdRef.current}，开始生成`, 'info');
                await chatAI.triggerAI(fresh);
                // 注意：这里不用 setTimeout 兜底——LLM 生成常超 10s，固定超时会误杀；
                // 结束判定全部交给下方 isTyping 熄灭边沿检测。
            } catch (e: any) {
                log(`🤖 生成异常: ${e?.message || String(e)}`, 'error');
                onDone(batch.toAccount, false, e?.message || String(e));
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [char?.id]);

    // isTyping 熄灭后检查产出：有新 assistant 文本 → 发回微信；「亮→熄」边沿且无产出 → 失败收尾
    const prevTypingRef = useRef(false);
    useEffect(() => {
        const wasTyping = prevTypingRef.current;
        prevTypingRef.current = chatAI.isTyping;
        if (doneRef.current || chatAI.isTyping) return;
        const fresh = messages.filter(m =>
            m.id > lastForwardedIdRef.current &&
            m.role === 'assistant' &&
            m.type === 'text' &&
            typeof m.content === 'string' &&
            m.content.trim().length > 0,
        );
        if (fresh.length === 0) {
            // 生成结束但零产出：只在「确实经历过一个 typing 周期」时判失败，避免初始挂载误杀
            if (wasTyping) {
                log(`🤖 生成结束但无新 assistant 产出（messages=${messages.length}, 水位=${lastForwardedIdRef.current}）`, 'error');
                onDone(batch.toAccount, false, '生成失败/无产出');
            }
            return;
        }
        doneRef.current = true;
        const text = fresh
            .map(m => m.content.replace(/\n%%BILINGUAL%%\n/g, '\n').trim())
            .filter(Boolean)
            .join('\n')
            .slice(0, 2000);
        if (!text) { onDone(batch.toAccount, false, '回复为空'); return; }
        (async () => {
            try {
                log(`→ 发回微信 ${batch.toAccount} (${text.length}字): ${text.slice(0, 30)}`, 'out');
                const res = await fetch(`${workerUrl.replace(/\/+$/, '')}/api/reply`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${deviceToken}` },
                    body: JSON.stringify({ to: batch.fromUser, text, toAccount: batch.toAccount }),
                });
                const data = await res.json() as { ok: boolean; error?: string };
                log(`→ 微信回执: ${JSON.stringify(data)}`, data.ok ? 'out' : 'error');
                onDone(batch.toAccount, !!data.ok, data.error);
            } catch (e: any) {
                log(`→ 发回微信失败: ${e?.message || String(e)}`, 'error');
                onDone(batch.toAccount, false, e?.message || String(e));
            }
        })();
    }, [messages, chatAI.isTyping, batch, workerUrl, deviceToken, onDone]);

    return null;
};

export default WechatBridge;
