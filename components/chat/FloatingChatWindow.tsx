/**
 * 线下模式小手机浮窗（2026-11-22 方案 A「真·分身」）。
 *
 * 原理：把 <Chat /> 原样挂进一个「整个屏幕大小」的内层容器，再用 transform: scale
 * 缩进悬浮小窗 —— 不是重排布局的迷你版，而是本体等比缩小，所以像素级「和聊天 app
 * 一样的样子」，流式打字/AI 触发/消息状态全部共享，聊天永不中断。
 *
 * - 拖动：顶部胶囊工具条（grip 区域）按住拖；位置 + 缩放持久化 localStorage。
 * - 缩放：右下角手柄拖拽，scale 0.35–0.9；transform 容器会让内部 fixed 元素
 *   （模态等）锚定在小窗内，效果即「真手机缩样」。
 * - 展开：工具条 ⤴ 回全屏聊天（OSContext 里有互斥 effect：activeApp === Chat 时收浮窗）。
 * - 关闭：✕ 收起浮窗（卸载 Chat；AI 生成走 DB 直写链路，会继续跑完落库）。
 *
 * 已知取舍（P0）：Chat 内部 3 处 createPortal(document.body)（剧场播放器/罐子掉落等）
 * 会逃出小窗全屏显示，功能可用、只是不在小窗里；P1 再做 portal 容器重定向。
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { CornersOut, DotsSixVertical, X } from '@phosphor-icons/react';
import { useOS } from '../../context/OSContext';
import { AppID } from '../../types';

const Chat = lazy(() => import('../../apps/Chat'));

const STORAGE_KEY = 'sullyos_floating_chat_v1';
const SCALE_MIN = 0.35;
const SCALE_MAX = 0.9;
const EDGE = 8;

interface FloatRect { x: number; y: number; scale: number; }

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

const loadRect = (): FloatRect => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const p = JSON.parse(raw);
            if (typeof p?.x === 'number' && typeof p?.y === 'number' && typeof p?.scale === 'number') {
                return { x: p.x, y: p.y, scale: clamp(p.scale, SCALE_MIN, SCALE_MAX) };
            }
        }
    } catch { /* 损坏则用默认 */ }
    return { x: Math.round(window.innerWidth * 0.52), y: 110, scale: 0.45 };
};

export default function FloatingChatWindow() {
    const { setFloatingChat, openApp } = useOS();
    const [rect, setRect] = useState<FloatRect>(loadRect);
    const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
    const [dragging, setDragging] = useState(false);
    // pointer 拖拽起点（orig = 按下瞬间的 rect 快照，move 时基于它算增量）
    const dragRef = useRef<{ mode: 'move' | 'scale'; sx: number; sy: number; orig: FloatRect } | null>(null);
    const rectRef = useRef(rect);
    rectRef.current = rect;

    // 屏幕尺寸变化（转屏/键盘）→ 重算基准尺寸并夹回边界
    useEffect(() => {
        const onResize = () => {
            const w = window.innerWidth;
            const h = window.innerHeight;
            setSize({ w, h });
            const r = rectRef.current;
            const fw = w * r.scale;
            const fh = h * r.scale;
            setRect(prev => ({
                ...prev,
                x: clamp(prev.x, EDGE, Math.max(EDGE, w - fw - EDGE)),
                y: clamp(prev.y, 44, Math.max(44, h - fh - EDGE)),
            }));
        };
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    const persist = (r: FloatRect) => {
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(r)); } catch { /* 存不了就算了 */ }
    };

    const startDrag = (mode: 'move' | 'scale') => (e: React.PointerEvent) => {
        e.preventDefault();
        (e.currentTarget as Element).setPointerCapture(e.pointerId);
        dragRef.current = { mode, sx: e.clientX, sy: e.clientY, orig: rectRef.current };
        setDragging(true);
    };

    const onPointerMove = (e: React.PointerEvent) => {
        const st = dragRef.current;
        if (!st) return;
        const { w, h } = size;
        const fw = w * st.orig.scale;
        const fh = h * st.orig.scale;
        if (st.mode === 'move') {
            setRect({
                ...st.orig,
                x: clamp(st.orig.x + e.clientX - st.sx, EDGE, Math.max(EDGE, w - fw - EDGE)),
                y: clamp(st.orig.y + e.clientY - st.sy, 44, Math.max(44, h - fh - EDGE)),
            });
        } else {
            // 右下角手柄：以浮窗左上角为锚，指针相对左上角的归一化位置 → 新 scale
            const nx = (e.clientX - st.orig.x) / w;
            const ny = (e.clientY - st.orig.y) / h;
            const scale = clamp((nx + ny) / 2, SCALE_MIN, SCALE_MAX);
            // 保持左上角不动，缩放后把窗口夹回屏幕内
            const nfw = w * scale;
            const nfh = h * scale;
            setRect({
                scale,
                x: clamp(st.orig.x, EDGE, Math.max(EDGE, w - nfw - EDGE)),
                y: clamp(st.orig.y, 44, Math.max(44, h - nfh - EDGE)),
            });
        }
    };

    const endDrag = () => {
        dragRef.current = null;
        setDragging(false);
        persist(rectRef.current);
    };

    const fw = Math.round(size.w * rect.scale);
    const fh = Math.round(size.h * rect.scale);

    return (
        <div
            className="fixed z-[70] touch-none"
            style={{ left: rect.x, top: rect.y, width: fw }}
        >
            {/* 顶部工具条：grip 拖动 / 展开回全屏 / 关闭 */}
            <div
                className={`flex items-center h-9 px-1.5 rounded-full shadow-lg select-none touch-none ${dragging ? 'bg-slate-900 ring-2 ring-indigo-400' : 'bg-slate-900/85'}`}
                style={{ width: fw }}
                onPointerDown={startDrag('move')}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
            >
                <DotsSixVertical weight="bold" className="w-4 h-4 text-slate-300 mx-0.5" />
                <span className="flex-1 text-[11px] font-bold text-slate-300 truncate pl-0.5">小手机 · 拖我</span>
                <button
                    onClick={(e) => { e.stopPropagation(); setFloatingChat(false); openApp(AppID.Chat); }}
                    className="p-1.5 rounded-full text-slate-200 hover:bg-white/15 active:bg-white/25"
                    title="展开回全屏聊天"
                >
                    <CornersOut className="w-4 h-4" weight="bold" />
                </button>
                <button
                    onClick={(e) => { e.stopPropagation(); setFloatingChat(false); }}
                    className="p-1.5 rounded-full text-slate-200 hover:bg-white/15 active:bg-white/25"
                    title="收起小手机"
                >
                    <X className="w-4 h-4" weight="bold" />
                </button>
            </div>

            {/* 手机窗体：内层 = 整屏大小的 Chat 本体，等比缩进 */}
            <div
                className="mt-1.5 relative rounded-[26px] overflow-hidden bg-white shadow-2xl ring-2 ring-white/50"
                style={{ width: fw, height: fh }}
            >
                <div
                    style={{ width: size.w, height: size.h, transform: `scale(${rect.scale})`, transformOrigin: 'top left' }}
                >
                    <Suspense fallback={<div className="w-full h-full flex items-center justify-center text-slate-400 text-sm">加载中…</div>}>
                        <Chat />
                    </Suspense>
                </div>
                {/* 右下角缩放手柄 */}
                <div
                    className="absolute bottom-0 right-0 w-9 h-9 touch-none cursor-nwse-resize flex items-end justify-end p-1"
                    onPointerDown={startDrag('scale')}
                    onPointerMove={onPointerMove}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    title="拖拽缩放"
                >
                    <div className="w-4 h-4 rounded-full bg-slate-900/60 text-white flex items-center justify-center">
                        <CornersOut className="w-2.5 h-2.5" weight="bold" />
                    </div>
                </div>
            </div>
        </div>
    );
}
