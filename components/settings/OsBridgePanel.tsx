/**
 * OS-Bridge 面板 · CSY ↔ SullyOS 记忆宫殿映射 + 单角色拆分
 *
 * 从独立桥工具 OS-Bridge v4 移植进 SullyOS：
 * - CSY → SullyOS：转换后直接在内存里打包成导入 ZIP 喂 importSystem（叠加导入，
 *   走既有 id 冲突弹窗/进度条），「转包落盘 → 再手动导入」这一步不再需要。
 * - SullyOS → CSY：解析 SullyOS 备份（v2 分片），反解为 CSY 包下载。
 *
 * 映射核心在 utils/osBridge/（csyToSully / sullyToCsy / shared），这里只管文件解析与 UI。
 */
import React, { useRef, useState } from 'react';
import JSZip from 'jszip';
import { useOS } from '../../context/OSContext';
import { buildSullyDataFromCsy, packSullyImportZip } from '../../utils/osBridge/csyToSully';
import { buildCsyJsonFromSully, packCsyZip, parseSullyZip, type ParsedSullyBackup } from '../../utils/osBridge/sullyToCsy';
import type { BridgeOptions } from '../../utils/osBridge/shared';
import type { IdConflict, IdConflictDecision } from '../../utils/backupIdRemap';

interface Props {
    /** id 冲突决策回调（挂起 Settings 里的冲突弹窗；不传则冲突时沿用覆盖语义） */
    resolveIdConflict?: (conflicts: IdConflict[]) => Promise<IdConflictDecision>;
}

type Direction = 'csy-to-sully' | 'sully-to-csy' | null;

interface CharOption { id: string; name: string }

const SECRET_KEYS_UI = '不带 API 密钥（apiConfig / 副 API / embedding）';
const THEME_KEYS_UI = '不携带整体外观（壁纸 / 图标 / 主题）';

const OsBridgePanel: React.FC<Props> = ({ resolveIdConflict }) => {
    const { importSystem, addToast, apiConfig } = useOS();
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [direction, setDirection] = useState<Direction>(null);
    const [fileName, setFileName] = useState('');
    const [busy, setBusy] = useState(false);
    const [logText, setLogText] = useState('');
    const [chars, setChars] = useState<CharOption[]>([]);
    const [aiRoomEnabled, setAiRoomEnabled] = useState(true);
    const [opt, setOpt] = useState<BridgeOptions>({ charId: 'all', dropOrphan: true, dropSecret: false, dropTheme: true });

    // 内存里持有的解析产物
    const dataRef = useRef<any>(null);          // CSY 顶层对象（csy-to-sully）
    const sullyRef = useRef<ParsedSullyBackup | null>(null); // SullyOS 解析结果（sully-to-csy）
    const srcZipRef = useRef<JSZip | null>(null);
    const srcNameRef = useRef<string>('');
    const directionRef = useRef<Direction>(null);

    const log = (m: string) => setLogText(t => (t ? t + '\n' : '') + m);

    const reset = () => {
        dataRef.current = null;
        sullyRef.current = null;
        srcZipRef.current = null;
        setChars([]);
        setLogText('');
        setFileName('');
    };

    const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        reset();
        setBusy(true);
        srcNameRef.current = file.name;
        setFileName(`${file.name}  ${(file.size / 1048576).toFixed(1)} MB`);
        try {
            if (file.name.endsWith('.zip')) {
                const zip = await JSZip.loadAsync(file);
                const files = Object.keys(zip.files).filter(f => !f.startsWith('__MACOSX') && !f.endsWith('/'));
                if (files.includes('manifest.json')) {
                    log('识别为 SullyOS 备份');
                    directionRef.current = 'sully-to-csy';
                    srcZipRef.current = zip;
                    const parsed = await parseSullyZip(zip, log);
                    sullyRef.current = parsed;
                    setChars((parsed.stores.characters || []).map((c: any) => ({ id: c.id, name: c.name || c.id })));
                } else if (files.some(f => f.endsWith('data.json'))) {
                    log('识别为 CSY 备份');
                    directionRef.current = 'csy-to-sully';
                    srcZipRef.current = zip;
                    const dataFile = files.find(f => f.endsWith('data.json'))!;
                    dataRef.current = JSON.parse(await zip.file(dataFile)!.async('string'));
                    log(`数据表 ${Object.keys(dataRef.current).filter((k: string) => Array.isArray(dataRef.current[k])).length} 个`);
                    if (dataRef.current.vectorMemories) log(`记忆 ${dataRef.current.vectorMemories.length} 条`);
                    const assetCount = files.filter(f => f.startsWith('assets/')).length;
                    if (assetCount) log(`assets 文件 ${assetCount} 个`);
                    setChars((dataRef.current.characters || []).map((c: any) => ({ id: c.id, name: c.name || c.id })));
                } else {
                    log('无法识别格式。包内前几项: ' + files.slice(0, 8).join(', '));
                    setFileName('');
                }
            } else if (file.name.endsWith('.json')) {
                const data = JSON.parse(await file.text());
                if (data.stores || data.manifest) {
                    log('识别为 SullyOS 数据（纯 JSON，无向量 bin，向量条目会以空向量导出）');
                    directionRef.current = 'sully-to-csy';
                    sullyRef.current = { manifest: data.manifest || null, stores: data.stores || {}, vectors: null, vectorsIndex: null, meta: data };
                } else if (data.apiConfig || data.timestamp) {
                    log('识别为 CSY 数据');
                    directionRef.current = 'csy-to-sully';
                    dataRef.current = data;
                } else {
                    log('无法识别格式');
                    setFileName('');
                }
                if (directionRef.current === 'csy-to-sully') setChars((dataRef.current.characters || []).map((c: any) => ({ id: c.id, name: c.name || c.id })));
                else setChars(((sullyRef.current?.stores.characters) || []).map((c: any) => ({ id: c.id, name: c.name || c.id })));
            } else {
                log('只支持 .zip 或 .json');
                setFileName('');
            }
            setDirection(directionRef.current);
        } catch (err: any) {
            log('错误: ' + err.message);
            setFileName('');
        } finally {
            setBusy(false);
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    /** CSY → SullyOS：转换 → 内存导入 ZIP → 直接走 importSystem 叠加导入 */
    const runCsyToSully = async () => {
        if (!dataRef.current) return;
        // AI 精分房间：需要已配 API；没配时静默走规则版（转换日志里会说明）
        const aiRoom = (aiRoomEnabled && apiConfig?.apiKey && apiConfig?.baseUrl)
            ? { api: { baseUrl: apiConfig.baseUrl, apiKey: apiConfig.apiKey, model: apiConfig.model } }
            : undefined;
        if (aiRoomEnabled && !aiRoom) log('未配置 API Key，房间分配使用规则版（可在聊天设置配好 API 后重试）');
        const converted = await buildSullyDataFromCsy(dataRef.current, srcNameRef.current, opt, log, aiRoom);
        if (converted.totalItems === 0) { log('没有可导入的内容'); return; }
        const blob = await packSullyImportZip(converted, srcZipRef.current, log);
        const file = new File([blob], converted.filename, { type: 'application/zip' });
        log('开始叠加导入 …');
        await importSystem(file, {
            merge: true,
            resolveIdConflict,
        });
        log('✅ 已进入 SullyOS 导入管线（叠加模式），完成提示见系统进度');
        addToast('桥转换完成，已开始叠加导入', 'success');
    };

    /** SullyOS → CSY：反解为 CSY 包并触发浏览器下载 */
    const runSullyToCsy = async () => {
        if (!sullyRef.current) return;
        const r = buildCsyJsonFromSully(sullyRef.current, srcNameRef.current, opt, log);
        if (!r || r.totalItems === 0) { log('没有可导出的内容'); return; }
        const blob = await packCsyZip(r.json, srcZipRef.current, r.totalItems, r.filename, log);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = r.filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        log(`已生成 ${r.filename}`);
        addToast('CSY 包已生成，开始下载', 'success');
    };

    const canRun = !!direction && !busy && (direction === 'csy-to-sully' ? !!dataRef.current : !!sullyRef.current);
    const knownIds = new Set(chars.map(c => c.id));

    return (
        <div className="space-y-3 p-3.5 bg-gradient-to-br from-slate-50 to-violet-50 border border-violet-100 rounded-xl">
            <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-600">OS-Bridge · CSY ↔ SullyOS</span>
                <span className="text-[10px] text-slate-400">记忆宫殿映射 + 单角色拆分</span>
            </div>

            {/* 方向说明（随文件自动识别） */}
            <button
                onClick={() => fileInputRef.current?.click()}
                disabled={busy}
                className="w-full py-3 border-2 border-dashed border-slate-300 bg-white rounded-xl text-xs text-slate-500 hover:border-violet-300 hover:bg-violet-50 active:scale-[0.99] transition-all disabled:opacity-50"
            >
                选择备份文件（自动识别格式）<br />
                <span className="text-[10px] text-slate-400">.zip / .json — CSY 包转 SullyOS 直接导入，SullyOS 包可转回 CSY</span>
            </button>
            <input type="file" ref={fileInputRef} className="hidden" accept=".json,.zip" onChange={handleFile} />
            {fileName && <div className="text-[11px] text-slate-500 px-1">{fileName}</div>}

            {/* 选项面板（识别成功后出现） */}
            {direction && (
                <div className="p-3 bg-white border border-slate-100 rounded-xl space-y-2">
                    <label className="block text-[11px] font-bold text-slate-500">导出范围</label>
                    <select
                        value={opt.charId}
                        onChange={e => setOpt(o => ({ ...o, charId: e.target.value }))}
                        className="w-full px-2 py-2 border border-slate-200 rounded-lg text-xs bg-white"
                    >
                        <option value="all">全部角色</option>
                        {chars.map(c => (
                            <option key={c.id} value={c.id}>{c.name}　{c.id}</option>
                        ))}
                    </select>
                    <label className="flex items-center gap-2 text-[11px] text-slate-500 cursor-pointer">
                        <input type="checkbox" checked={opt.dropOrphan} onChange={e => setOpt(o => ({ ...o, dropOrphan: e.target.checked }))} className="accent-violet-500" />
                        剔除已删除角色的残留记录
                    </label>
                    <label className="flex items-center gap-2 text-[11px] text-slate-500 cursor-pointer">
                        <input type="checkbox" checked={opt.dropSecret} onChange={e => setOpt(o => ({ ...o, dropSecret: e.target.checked }))} className="accent-violet-500" />
                        {SECRET_KEYS_UI}
                    </label>
                    <label className="flex items-center gap-2 text-[11px] text-slate-500 cursor-pointer">
                        <input type="checkbox" checked={opt.dropTheme} onChange={e => setOpt(o => ({ ...o, dropTheme: e.target.checked }))} className="accent-violet-500" />
                        {THEME_KEYS_UI}
                    </label>
                    {direction === 'csy-to-sully' && (
                        <label className="flex items-center gap-2 text-[11px] text-slate-500 cursor-pointer">
                            <input type="checkbox" checked={aiRoomEnabled} onChange={e => setAiRoomEnabled(e.target.checked)} className="accent-violet-500" />
                            用 AI 精分记忆房间（按 SullyOS 七房间语义逐条分类，更准但多花一点 API 调用；关掉则用关键词规则快速分配）
                        </label>
                    )}
                    <div className="text-[10px] text-slate-400 leading-relaxed">
                        整体外观是全局设置，导入会改变你现有的桌面。角色自带的聊天页背景会跟着角色一起走。
                        {direction === 'csy-to-sully' && <> 单条记录表（用户档案/银行等）一律不带，不会覆盖本机数据。</>}
                        {direction === 'csy-to-sully' && opt.charId !== 'all' && knownIds.has(opt.charId) && (
                            <> 导入时若与库中角色撞 id，会弹窗让您选择覆盖或作为新角色共存。</>
                        )}
                    </div>
                </div>
            )}

            {/* 执行按钮 */}
            {direction === 'csy-to-sully' && (
                <button
                    onClick={runCsyToSully}
                    disabled={!canRun}
                    className="w-full py-3 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-violet-500 to-purple-600 shadow-sm active:scale-95 transition-all disabled:bg-slate-300 disabled:shadow-none disabled:active:scale-100"
                >
                    {busy ? '转换中…' : '转换并叠加导入（不清现有数据）'}
                </button>
            )}
            {direction === 'sully-to-csy' && (
                <button
                    onClick={runSullyToCsy}
                    disabled={!canRun}
                    className="w-full py-3 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-rose-500 to-pink-600 shadow-sm active:scale-95 transition-all disabled:bg-slate-300 disabled:shadow-none disabled:active:scale-100"
                >
                    {busy ? '转换中…' : '转换并下载 CSY 包'}
                </button>
            )}

            {/* 日志 */}
            {logText && (
                <div className="text-[11px] text-slate-500 max-h-48 overflow-y-auto p-2.5 bg-white border border-slate-100 rounded-xl whitespace-pre-wrap break-all font-mono leading-relaxed">
                    {logText}
                </div>
            )}
        </div>
    );
};

export default OsBridgePanel;
