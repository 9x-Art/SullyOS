/**
 * 手环 / 健康圆环截图导入弹窗（本地精简版）。
 * 从上游 canary 的 BandScreenshotImportSheet 移植，去掉对生活记录 App 那套
 * OrnatePrimitives / --lf-* CSS 变量的依赖，改用生活记录面板同款浅色复古风。
 */
import React, { useRef, useState } from 'react';
import type { APIConfig } from '../../types';
import { parseBandScreenshot, type ParsedBandSummary } from '../../utils/bandImport';
import { processImage } from '../../utils/file';

interface BandImportSheetProps {
    defaultDate: string;
    today: string;
    apiConfig: APIConfig;
    onClose: () => void;
    onConfirmImport: (summary: ParsedBandSummary) => Promise<void>;
    addToast: (msg: string, type: 'info' | 'success' | 'error') => void;
}

const INK = '#4a4039';
const FADE = '#8b8378';
const ACCENT = '#5d7345';

const cellStyle: React.CSSProperties = {
    background: '#ffffffa8', border: '1px solid #d8cdb8', borderRadius: 12,
};

const BandImportSheet: React.FC<BandImportSheetProps> = ({
    defaultDate, today, apiConfig, onClose, onConfirmImport, addToast,
}) => {
    const saving = useRef(false);
    const fileRef = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [draft, setDraft] = useState<ParsedBandSummary | null>(null);

    const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setBusy(true);
        try {
            const base64 = await processImage(file);
            const parsed = await parseBandScreenshot({ imageUrl: base64, today: defaultDate, apiConfig });
            setDraft(parsed);
        } catch (err: any) {
            addToast(err?.message || '手环截图识别失败，请检查主 API 的多模态能力', 'error');
        } finally {
            setBusy(false);
        }
    };

    const handleSave = async () => {
        if (!draft || saving.current || draft.date > today) return;
        if (!draft.steps && !draft.activeKcal && !draft.exerciseMinutes && !draft.sleepDurationMin) {
            addToast('至少填一项：步数 / 消耗 / 锻炼时长 / 睡眠分钟', 'error');
            return;
        }
        saving.current = true;
        setBusy(true);
        try {
            await onConfirmImport(draft);
            onClose();
        } catch (error) {
            addToast(error instanceof Error ? error.message : '保存失败，请重试', 'error');
        } finally {
            saving.current = false;
            setBusy(false);
        }
    };

    const numField = (label: string, key: 'steps' | 'activeKcal' | 'exerciseMinutes' | 'sleepDurationMin', ph: string) => (
        <label className="flex flex-col px-2.5 py-1.5" style={cellStyle}>
            <span className="text-[10px]" style={{ color: FADE }}>{label}</span>
            <input
                inputMode="numeric"
                value={draft?.[key] ?? ''}
                onChange={e => draft && setDraft({ ...draft, [key]: parseInt(e.target.value, 10) || undefined })}
                placeholder={ph}
                className="bg-transparent font-bold text-sm outline-none tabular-nums mt-0.5"
                style={{ color: INK }}
            />
        </label>
    );

    return (
        <div
            role="dialog"
            aria-label="手环与健康截图导入"
            className="absolute inset-0 z-[110] flex items-center justify-center p-4"
            style={{ background: '#4a403966', backdropFilter: 'blur(3px)' }}
            onClick={onClose}
        >
            <div
                onClick={e => e.stopPropagation()}
                className="w-full max-w-[360px] rounded-2xl p-4 space-y-3"
                style={{ background: '#fdf9f2', border: '1px solid #e3d9c6', boxShadow: '0 16px 48px #4a403940' }}
            >
                <div className="flex items-center justify-between pb-2" style={{ borderBottom: '1px dashed #d8cdb8' }}>
                    <h3 className="text-[14px] font-bold" style={{ color: ACCENT }}>⌚ 手环 / 健康圆环识图</h3>
                    <button type="button" onClick={onClose} className="text-xs px-2 py-0.5" style={{ color: FADE }}>关闭 ✕</button>
                </div>

                <p className="text-[11px] leading-relaxed" style={{ color: FADE }}>
                    上传小米运动健康、华为运动健康、Apple 健身圆环、Keep 或睡眠页截图，自动提取步数、消耗与睡眠时长。原图不入库。
                </p>

                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => fileRef.current?.click()}
                    className="w-full py-2.5 rounded-xl text-xs font-bold disabled:opacity-60"
                    style={{ background: ACCENT, color: '#fdfbf7' }}
                >
                    {busy ? '正在识别截图…' : (draft ? '重新选择截图' : '✦ 选择手环 / 健康 App 截图')}
                </button>

                {!draft && !busy && (
                    <button
                        type="button"
                        onClick={() => setDraft({ date: defaultDate, sourceApp: '手动录入' })}
                        className="w-full py-1 text-[11px] underline underline-offset-2"
                        style={{ color: FADE }}
                    >
                        没有截图？直接手动填
                    </button>
                )}

                {draft && (
                    <div className="space-y-2.5">
                        <div className="text-[11px] font-bold" style={{ color: ACCENT }}>核对或微调后记入手札</div>
                        <div className="grid grid-cols-2 gap-2 text-xs">
                            <label className="col-span-2 flex items-center justify-between px-2.5 py-1.5" style={cellStyle}>
                                <span style={{ color: FADE }}>归属日期</span>
                                <input
                                    type="date" max={today}
                                    value={draft.date}
                                    onChange={e => setDraft({ ...draft, date: e.target.value })}
                                    className="bg-transparent font-bold outline-none tabular-nums"
                                    style={{ color: INK }}
                                />
                            </label>
                            {numField('步数', 'steps', '如 6840')}
                            {numField('活动消耗 (kcal)', 'activeKcal', '如 320')}
                            {numField('锻炼时长 (分钟)', 'exerciseMinutes', '可选')}
                            {numField('睡眠总分钟', 'sleepDurationMin', '如 460')}
                        </div>
                        <button
                            type="button"
                            disabled={busy || draft.date > today}
                            onClick={() => void handleSave()}
                            className="w-full py-2 rounded-xl text-xs font-bold disabled:opacity-50"
                            style={{ background: ACCENT, color: '#fdfbf7' }}
                        >
                            {draft.date > today ? '请选择今天或更早的日期' : '确认记入生活手札'}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

export default BandImportSheet;
