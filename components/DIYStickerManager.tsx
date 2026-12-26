/**
 * 表情管理页（贴纸工坊 P2b）—— 分组展示 / 改名 / 删除 / 专属↔通用开关 / 批量导入。
 *
 * 蓝本：D:/projects/sleepy/page-stickers.js（rebuild 分组 / setGlobal / remove / parseLines）。
 * 写操作纪律：永远读全量再整体回写，绝不拿过滤结果回写（否则抹掉别处数据）。
 * 数据：custom_stickers 表 + blob_assets（putImageBlob），图片渲染用 TokenImg。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CustomSticker } from '../types';
import { DB } from '../utils/db';
import TokenImg from './os/TokenImg';
import { putImageBlob, dataUrlToBlob } from '../utils/blobRef';
import {
    parseStickerLines, groupFromFileName, deleteStickerWithBlob, getStickerUsage,
    STICKER_COUNT_LIMIT, STICKER_BLOB_BYTES_LIMIT,
    type ParseLinesResult,
} from '../utils/customStickers';

const UNGROUPED = '未分组';

interface ImportPreview {
    name: string;
    url: string;
    group: string;
    /** 预取到的图片 dataUrl（用于预览 + 入库），失败为 null */
    dataUrl: string | null;
    included: boolean;
}

const DIYStickerManager: React.FC = () => {
    const [all, setAll] = useState<CustomSticker[]>([]);
    const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingName, setEditingName] = useState('');
    const [usage, setUsage] = useState<{ count: number; totalBytes: number; overCount: boolean; overBytes: boolean } | null>(null);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const [msg, setMsg] = useState('');
    const fileRef = useRef<HTMLInputElement>(null);

    // 批量导入浮层
    const [importOpen, setImportOpen] = useState(false);
    const [importText, setImportText] = useState('');
    const [importPreview, setImportPreview] = useState<ImportPreview[]>([]);
    const [importBad, setImportBad] = useState<string[]>([]);
    const [importGroup, setImportGroup] = useState('批量导入');

    const reload = useCallback(async () => {
        const list = await DB.getAllCustomStickers();
        setAll(list);
        const u = await getStickerUsage();
        setUsage({ count: u.count, totalBytes: u.totalBytes, overCount: u.overCount, overBytes: u.overBytes });
        // 默认全部收起，只有一组时展开
        const groups = new Set(list.map(s => s.group || UNGROUPED));
        setOpenGroups(prev => {
            const next: Record<string, boolean> = {};
            groups.forEach(g => { next[g] = groups.size === 1 ? true : (prev[g] || false); });
            return next;
        });
    }, []);

    useEffect(() => { void reload(); }, [reload]);

    const groups = useMemo(() => {
        const order: string[] = [];
        all.forEach(s => {
            const g = s.group || UNGROUPED;
            if (!order.includes(g)) order.push(g);
        });
        return order;
    }, [all]);

    const toggleGroup = (g: string) => setOpenGroups(prev => ({ ...prev, [g]: !prev[g] }));

    // 单张改名
    const commitRename = async (s: CustomSticker) => {
        const name = editingName.trim();
        setEditingId(null);
        if (!name || name === s.name) return;
        await DB.saveCustomSticker({ ...s, name });
        setMsg('已改名');
        await reload();
    };

    // 单张删除（连同 blob）
    const removeOne = async (s: CustomSticker) => {
        if (!window.confirm(`删除贴纸「${s.name}」？删了就找不回来了。`)) return;
        await deleteStickerWithBlob(s.id, s.mediaRef);
        setMsg('已删除');
        await reload();
    };

    // 专属↔通用：开全局=所有角色可见；关=只有 ownerCharId 可见
    const setGlobal = async (s: CustomSticker, on: boolean) => {
        await DB.saveCustomSticker({ ...s, global: on });
        setMsg(on ? '已设为通用' : '已收回专属');
        await reload();
    };

    // 整组同步开关
    const setGroupGlobal = async (g: string, on: boolean) => {
        const inGroup = all.filter(s => (s.group || UNGROUPED) === g);
        if (!inGroup.length) return;
        await DB.saveCustomStickers(inGroup.map(s => ({ ...s, global: on })));
        setMsg(on ? `「${g}」已全部设为通用` : `「${g}」已全部收回专属`);
        await reload();
    };

    // ── 批量导入：解析文本 → 预取图片 → 预览勾选 → 入库 ──
    const parseImport = (text: string, group: string) => {
        const r: ParseLinesResult = parseStickerLines(text);
        setImportBad(r.bad);
        setImportGroup(group);
        const preview: ImportPreview[] = r.items.map(it => ({ ...it, group, dataUrl: null, included: true }));
        setImportPreview(preview);
        // 异步预取图片（http(s) 用 fetch→dataUrl，本地 data: 直接用）
        preview.forEach((p, i) => {
            void (async () => {
                let dataUrl: string | null = null;
                try {
                    if (/^data:image\//i.test(p.url)) {
                        dataUrl = p.url;
                    } else {
                        const url = /^https?:\/\//i.test(p.url) ? p.url : `https://${p.url}`;
                        const resp = await fetch(url, { mode: 'cors' });
                        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
                        const blob = await resp.blob();
                        dataUrl = await new Promise<string>((resolve, reject) => {
                            const fr = new FileReader();
                            fr.onload = () => resolve(String(fr.result));
                            fr.onerror = () => reject(fr.error);
                            fr.readAsDataURL(blob);
                        });
                    }
                } catch {
                    dataUrl = null;
                }
                setImportPreview(prev => prev.map((x, k) => k === i ? { ...x, dataUrl } : x));
            })();
        });
    };

    const onTextImport = () => {
        setImportText('');
        setImportPreview([]);
        setImportBad([]);
        setImportGroup('批量导入');
        setImportOpen(true);
    };

    const onFileImport = async (file: File) => {
        const text = await file.text();
        const group = groupFromFileName(file.name);
        setImportText(text);
        setImportOpen(true);
        parseImport(text, group);
        if (fileRef.current) fileRef.current.value = '';
    };

    const commitImport = async () => {
        const picked = importPreview.filter(p => p.included && p.dataUrl);
        if (!picked.length) {
            setErr('没有可导入的图片（勾选的项图片可能没下载成功，或跨域被拦）。');
            return;
        }
        setBusy(true);
        setErr('');
        try {
            const now = Date.now();
            const records: CustomSticker[] = [];
            for (let i = 0; i < picked.length; i++) {
                const p = picked[i]!;
                const blob = dataUrlToBlob(p.dataUrl!);
                const mediaRef = await putImageBlob(blob);
                records.push({
                    id: `stk_imp_${now}_${i}_${Math.random().toString(36).slice(2, 6)}`,
                    name: p.name,
                    mediaRef,
                    ownerCharId: '',
                    global: true, // 导入的表情默认通用
                    group: p.group || importGroup || UNGROUPED,
                    source: 'import',
                    createdAt: now + i,
                });
            }
            await DB.saveCustomStickers(records);
            setImportOpen(false);
            setMsg(`导入了 ${records.length} 张`);
            await reload();
        } catch (e: any) {
            setErr(`导入失败：${String(e?.message || e).slice(0, 160)}`);
        } finally {
            setBusy(false);
        }
    };

    return <div className="dsw-manager">
        <div className="dsw-mgr-head">
            <p className="dsw-hint">
                共 {usage?.count ?? all.length} 张 · {usage ? (usage.totalBytes / 1024 / 1024).toFixed(1) : '0'} MB
                （工坊生成 + 批量导入，都存在本机；建议 ≤{STICKER_COUNT_LIMIT} 张 / ≤{(STICKER_BLOB_BYTES_LIMIT / 1024 / 1024).toFixed(0)}MB）
            </p>
            {usage && (usage.overCount || usage.overBytes) && (
                <div className="dsw-warn-limit">
                    ⚠ 贴纸已超出建议上限（{usage.overCount ? '数量过多' : ''}{usage.overCount && usage.overBytes ? '、' : ''}{usage.overBytes ? '体积过大' : ''}），
                    可能拖慢备份/占用空间。请删掉不用的分组或单张。
                </div>
            )}
            <div className="dsw-mgr-import-row">
                <button type="button" onClick={onTextImport}>📋 文本批量导入</button>
                <button type="button" onClick={() => fileRef.current?.click()}>📄 从文件导入</button>
                <input ref={fileRef} type="file" accept=".txt,text/plain" hidden onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) void onFileImport(f);
                }} />
            </div>
            <p className="dsw-hint dsw-mgr-syntax">
                语法：一行一张，<code>解释：网址</code> 或 <code>网址 解释</code>（中英文冒号都认，# 开头是注释）。
            </p>
        </div>

        {err && <div className="dsw-err">⚠ {err}</div>}
        {msg && <div className="dsw-ok-msg" onClick={() => setMsg('')}>{msg} ✕</div>}

        {!all.length && <div className="dsw-mgr-empty">还没有表情包。去「做贴纸」生成一批，或用批量导入。</div>}

        {groups.map(g => {
            const items = all.filter(s => (s.group || UNGROUPED) === g);
            const allGlobal = items.every(s => s.global);
            return <div className="dsw-mgr-group" key={g}>
                <div className="dsw-mgr-group-head">
                    <button type="button" className="dsw-mgr-group-toggle" onClick={() => toggleGroup(g)}>
                        {openGroups[g] ? '▾' : '▸'} {g} <small>({items.length})</small>
                    </button>
                    <button type="button" className="dsw-mgr-link"
                        onClick={() => void setGroupGlobal(g, !allGlobal)}>
                        {allGlobal ? '收回本角色' : '同步为通用'}
                    </button>
                </div>
                {openGroups[g] && <div className="dsw-mgr-grid">
                    {items.map(s => <div className="dsw-mgr-cell" key={s.id}>
                        <TokenImg value={s.mediaRef} alt={s.name} />
                        {editingId === s.id ? <input autoFocus value={editingName}
                            onChange={e => setEditingName(e.target.value)}
                            onBlur={() => void commitRename(s)}
                            onKeyDown={e => { if (e.key === 'Enter') void commitRename(s); }} />
                            : <span className="dsw-mgr-name" onClick={() => { setEditingId(s.id); setEditingName(s.name); }}>{s.name}</span>}
                        <div className="dsw-mgr-cell-actions">
                            <button type="button" className={s.global ? 'is-on' : ''}
                                title={s.global ? '通用：所有角色可见' : '专属：仅本角色可见'}
                                onClick={() => void setGlobal(s, !s.global)}>
                                {s.global ? '通用' : '专属'}
                            </button>
                            <button type="button" onClick={() => void removeOne(s)}>删</button>
                        </div>
                    </div>)}
                </div>}
            </div>;
        })}

        {importOpen && <div className="dsw-import-mask" onClick={() => setImportOpen(false)}>
            <div className="dsw-import-panel" onClick={e => e.stopPropagation()}>
                <div className="dsw-import-head">
                    <b>批量导入</b>
                    <button type="button" onClick={() => setImportOpen(false)}>✕</button>
                </div>
                <textarea value={importText} placeholder={'每行一张：\n招手：https://example.com/hi.gif\n大哭 https://example.com/cry.png'}
                    onChange={e => { setImportText(e.target.value); parseImport(e.target.value, '批量导入'); }} rows={4} />
                <label className="dsw-field">
                    <span>归到分组</span>
                    <input value={importGroup} onChange={e => {
                        setImportGroup(e.target.value);
                        setImportPreview(prev => prev.map(p => ({ ...p, group: e.target.value })));
                    }} />
                </label>
                <div className="dsw-import-preview">
                    {importPreview.map((p, i) => <label key={i} className="dsw-import-item">
                        <input type="checkbox" checked={p.included} onChange={e =>
                            setImportPreview(prev => prev.map((x, k) => k === i ? { ...x, included: e.target.checked } : x))} />
                        {p.dataUrl ? <TokenImg value={p.dataUrl} alt={p.name} /> : <span className="dsw-import-loading">⏳</span>}
                        <span>{p.name}</span>
                        <small>{p.dataUrl ? '' : '图片下载失败/跨域'}</small>
                    </label>)}
                </div>
                {importBad.length > 0 && <p className="dsw-hint">无法识别（已跳过）：{importBad.join(' / ')}</p>}
                <div className="dsw-actions">
                    <button type="button" className="dsw-ghost" onClick={() => setImportOpen(false)}>取消</button>
                    <button type="button" className="dsw-primary" disabled={busy || !importPreview.some(p => p.included && p.dataUrl)}
                        onClick={() => void commitImport()}>
                        {busy ? '导入中…' : `导入 ${importPreview.filter(p => p.included && p.dataUrl).length} 张`}
                    </button>
                </div>
            </div>
        </div>}
    </div>;
};

export default DIYStickerManager;
