/**
 * 共振 · 蓝牙玩具控制台（小怪兽 Ori）
 * 全局强度上限 / 按角色授权+安全词+自主 / 连接状态 / 一键全停 / 调用日志面板
 */
import React, { useEffect, useState } from 'react';
import { useOS } from '../context/OSContext';
import {
    getToyStatus, connectToy, disconnectToy, toyVibrate, toyStop, toyEmergencyStop,
    type ToyStatus,
} from '../utils/toyBridge';
import {
    loadToySettings, saveToySettings, loadToyLogs, clearToyLogs,
    type ToyCallLog,
} from '../utils/toySettings';

const ToyApp: React.FC = () => {
    const { closeApp, characters, updateCharacter, addToast } = useOS();
    const [status, setStatus] = useState<ToyStatus>(() => getToyStatus());
    const [settings, setSettings] = useState(() => loadToySettings());
    const [logs, setLogs] = useState<ToyCallLog[]>(() => loadToyLogs());
    const [busy, setBusy] = useState(false);
    const [showLogs, setShowLogs] = useState(false);

    const refreshLogs = () => setLogs(loadToyLogs());

    useEffect(() => {
        const t = setInterval(() => setStatus(getToyStatus()), 1500);
        return () => clearInterval(t);
    }, []);

    const handleConnect = async () => {
        setBusy(true);
        const ok = await connectToy();
        setBusy(false);
        setStatus(getToyStatus());
        addToast(ok ? '共振：Ori 已连接' : `连接失败：${getToyStatus().error || '未知原因'}`);
    };

    const handleDisconnect = async () => {
        await disconnectToy();
        setStatus(getToyStatus());
        addToast('共振：已断开');
    };

    const handleEmergencyStop = async () => {
        await toyEmergencyStop();
        refreshLogs();
        addToast('共振：已全停');
    };

    const setLevelCap = (v: number) => {
        const cap = Math.min(100, Math.max(0, Math.round(v)));
        saveToySettings({ levelCap: cap });
        setSettings(loadToySettings());
    };

    const toggleMaster = () => {
        saveToySettings({ enabled: !settings.enabled });
        setSettings(loadToySettings());
        if (!settings.enabled) { void toyEmergencyStop(); }
    };

    const updateCharToy = (id: string, patch: Record<string, any>) => {
        const c = characters.find(x => x.id === id);
        if (!c) return;
        const current = c.toyConfig || { enabled: false };
        updateCharacter(id, { toyConfig: { ...current, ...patch } });
    };

    const stateColor = status.connected ? 'text-emerald-600' : status.state === 'error' ? 'text-rose-500' : 'text-slate-400';

    return (
        <div className="h-full w-full bg-[#faf7f2] flex flex-col font-light">
            <div className="bg-white/80 backdrop-blur-md border-b border-white/50 shrink-0" style={{ paddingTop: 'var(--safe-top)' }}>
                <div className="flex items-center px-4 py-3 gap-2">
                    <button onClick={() => closeApp()} className="p-2 -ml-2 rounded-full hover:bg-black/5 active:scale-90 transition-transform" aria-label="返回">
                        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-6 h-6 text-slate-600">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                        </svg>
                    </button>
                    <h1 className="text-xl font-medium text-slate-700 tracking-wide">共振</h1>
                    <span className={`ml-auto text-xs ${stateColor}`}>
                        {status.connected ? '● Ori 已连接' : status.state === 'connecting' ? '连接中…' : '○ 未连接'}
                    </span>
                </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 pb-24 no-scrollbar space-y-4">
                {!status.available && (
                    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-xs text-amber-700">
                        共振需要安卓 App 内的蓝牙支持，网页版不可用。
                    </div>
                )}

                {/* 连接区 */}
                <section className="bg-white/70 rounded-2xl p-4 shadow-sm">
                    <div className="flex items-center justify-between mb-3">
                        <div>
                            <div className="text-sm font-medium text-slate-700">设备连接</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">小怪兽 Ori · BLE</div>
                        </div>
                        <button
                            onClick={status.connected ? handleDisconnect : handleConnect}
                            disabled={busy || !status.available}
                            className="px-4 py-2 rounded-full text-xs font-medium bg-slate-700 text-white disabled:opacity-40 active:scale-95 transition-transform"
                        >
                            {busy ? '…' : status.connected ? '断开' : '连接'}
                        </button>
                    </div>
                    {status.error && <div className="text-[11px] text-rose-500 mt-1">{status.error}</div>}
                    {status.connected && (
                        <div className="flex gap-2 mt-2">
                            <button onClick={() => { void toyVibrate(10, { source: 'manual' }).then(refreshLogs); }} className="flex-1 py-2 rounded-xl bg-rose-100 text-rose-600 text-xs active:scale-95 transition-transform">轻震 10</button>
                            <button onClick={() => { void toyVibrate(25, { source: 'manual' }).then(refreshLogs); }} className="flex-1 py-2 rounded-xl bg-rose-200 text-rose-700 text-xs active:scale-95 transition-transform">中震 25</button>
                            <button onClick={() => { void toyStop({ source: 'manual' }).then(refreshLogs); }} className="flex-1 py-2 rounded-xl bg-slate-100 text-slate-600 text-xs active:scale-95 transition-transform">停止</button>
                        </div>
                    )}
                </section>

                {/* 全局设置 */}
                <section className="bg-white/70 rounded-2xl p-4 shadow-sm space-y-4">
                    <div className="flex items-center justify-between">
                        <div>
                            <div className="text-sm font-medium text-slate-700">总开关</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">关闭后所有角色都无法使用</div>
                        </div>
                        <button
                            onClick={toggleMaster}
                            className={`w-12 h-7 rounded-full transition-colors ${settings.enabled ? 'bg-emerald-500' : 'bg-slate-300'}`}
                        >
                            <span className={`block w-5 h-5 rounded-full bg-white shadow transform transition-transform ${settings.enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                        </button>
                    </div>
                    <div>
                        <div className="flex items-center justify-between mb-2">
                            <div className="text-sm font-medium text-slate-700">全局强度上限</div>
                            <div className="text-xs font-mono text-slate-500">{settings.levelCap} / 100</div>
                        </div>
                        <input
                            type="range" min={0} max={100} value={settings.levelCap}
                            onChange={(e) => setLevelCap(Number(e.target.value))}
                            className="w-full accent-rose-400"
                        />
                        <div className="text-[11px] text-slate-400 mt-1">角色请求超出这个值时会被压到上限</div>
                    </div>
                </section>

                {/* 按角色授权 */}
                <section className="bg-white/70 rounded-2xl p-4 shadow-sm">
                    <div className="text-sm font-medium text-slate-700 mb-3">按角色授权</div>
                    {characters.length === 0 && <div className="text-xs text-slate-400">还没有角色</div>}
                    <div className="space-y-2">
                        {characters.map((c) => {
                            const cfg = c.toyConfig || { enabled: false };
                            return (
                                <div key={c.id} className="border border-slate-100 rounded-xl p-3">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2 min-w-0">
                                            {c.avatar && <img src={c.avatar} className="w-7 h-7 rounded-full object-cover" alt="" />}
                                            <span className="text-sm text-slate-700 truncate">{c.name}</span>
                                        </div>
                                        <button
                                            onClick={() => updateCharToy(c.id, { enabled: !cfg.enabled })}
                                            className={`w-12 h-7 rounded-full transition-colors shrink-0 ${cfg.enabled ? 'bg-emerald-500' : 'bg-slate-300'}`}
                                        >
                                            <span className={`block w-5 h-5 rounded-full bg-white shadow transform transition-transform ${cfg.enabled ? 'translate-x-6' : 'translate-x-1'}`} />
                                        </button>
                                    </div>
                                    {cfg.enabled && (
                                        <div className="mt-3 space-y-2">
                                            <div className="flex items-center gap-2">
                                                <span className="text-[11px] text-slate-500 shrink-0">安全词</span>
                                                <input
                                                    value={cfg.safeWord || ''}
                                                    onChange={(e) => updateCharToy(c.id, { safeWord: e.target.value })}
                                                    placeholder="自己填，命中即全停"
                                                    className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 outline-none focus:border-rose-300"
                                                />
                                            </div>
                                            <div className="flex items-center justify-between">
                                                <span className="text-[11px] text-slate-500">自主模式</span>
                                                <button
                                                    onClick={() => updateCharToy(c.id, { autoMode: !cfg.autoMode })}
                                                    className={`w-10 h-6 rounded-full transition-colors ${cfg.autoMode ? 'bg-rose-400' : 'bg-slate-300'}`}
                                                >
                                                    <span className={`block w-4 h-4 rounded-full bg-white shadow transform transition-transform ${cfg.autoMode ? 'translate-x-5' : 'translate-x-1'}`} />
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </section>

                {/* 调用日志 */}
                <section className="bg-white/70 rounded-2xl p-4 shadow-sm">
                    <div className="flex items-center justify-between mb-2">
                        <button onClick={() => setShowLogs(!showLogs)} className="text-sm font-medium text-slate-700">
                            调用日志 {showLogs ? '▾' : '▸'}
                        </button>
                        {logs.length > 0 && (
                            <button onClick={() => { clearToyLogs(); refreshLogs(); }} className="text-[11px] text-slate-400">清空</button>
                        )}
                    </div>
                    {showLogs && (
                        <div className="space-y-1 max-h-64 overflow-y-auto no-scrollbar">
                            {logs.length === 0 && <div className="text-xs text-slate-400">还没有调用记录</div>}
                            {logs.slice(0, 30).map((l) => (
                                <div key={l.id} className="flex items-center gap-2 text-[11px] py-1 border-b border-slate-50 last:border-0">
                                    <span className="text-slate-400 w-16 shrink-0">{new Date(l.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
                                    <span className="text-slate-600 flex-1 truncate">{l.charName || '手动'} · {l.tool}{l.level != null ? ` ${l.level}` : ''}</span>
                                    <span className={l.success ? 'text-emerald-500' : 'text-rose-400'}>{l.success ? '✓' : '✕'}</span>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                {/* 一键全停 */}
                <button
                    onClick={handleEmergencyStop}
                    className="w-full py-3 rounded-2xl bg-rose-500 text-white text-sm font-medium shadow-sm active:scale-[0.98] transition-transform"
                >
                    一键全停
                </button>
            </div>
        </div>
    );
};

export default ToyApp;
