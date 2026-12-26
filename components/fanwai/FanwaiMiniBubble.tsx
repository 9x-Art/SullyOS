/**
 * 番外生成悬浮球（最小化形态）。
 * 页面最小化保活后，在 Chat 桌面层渲染这颗可拖动的小球：
 * 生成中「✍️写作中…」→ 完成「✅写好了！」→ 失败「❌失败了」。
 * 点击（非拖动）还原生成页；拖动手势用于挪位置。
 */
import { useEffect, useRef, useState } from 'react';

export type FanwaiBubblePhase = 'generating' | 'done' | 'error';

interface FanwaiMiniBubbleProps {
    phase: FanwaiBubblePhase;
    onRestore: () => void;
}

const BALL_SIZE = 56;
const EDGE = 8; // 距屏幕边缘

/** 初始位置：右下角、避开输入区高度 */
const initialPos = () => ({
    x: window.innerWidth - BALL_SIZE - EDGE,
    y: window.innerHeight - BALL_SIZE - 120,
});

export default function FanwaiMiniBubble({ phase, onRestore }: FanwaiMiniBubbleProps) {
    const [pos, setPos] = useState(initialPos);
    const dragging = useRef(false);
    const moved = useRef(false);
    const last = useRef({ x: 0, y: 0 });

    // 窗口尺寸变化时收回到可视区内
    useEffect(() => {
        const onResize = () => {
            setPos(p => ({
                x: Math.min(Math.max(EDGE, p.x), window.innerWidth - BALL_SIZE - EDGE),
                y: Math.min(Math.max(EDGE, p.y), window.innerHeight - BALL_SIZE - EDGE),
            }));
        };
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, []);

    const onPointerDown = (e: React.PointerEvent) => {
        dragging.current = true;
        moved.current = false;
        last.current = { x: e.clientX, y: e.clientY };
        (e.target as HTMLElement).setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: React.PointerEvent) => {
        if (!dragging.current) return;
        const dx = e.clientX - last.current.x;
        const dy = e.clientY - last.current.y;
        if (Math.abs(dx) + Math.abs(dy) > 6) moved.current = true;
        last.current = { x: e.clientX, y: e.clientY };
        setPos(p => ({
            x: Math.min(Math.max(EDGE, p.x + dx), window.innerWidth - BALL_SIZE - EDGE),
            y: Math.min(Math.max(EDGE, p.y + dy), window.innerHeight - BALL_SIZE - EDGE),
        }));
    };
    const onPointerUp = () => {
        dragging.current = false;
        if (!moved.current) onRestore();
    };

    const face = phase === 'generating' ? '✍️' : phase === 'done' ? '✅' : '❌';
    const label = phase === 'generating' ? '写作中…' : phase === 'done' ? '写好了！' : '失败了';
    const bg = phase === 'generating' ? 'rgba(31,31,31,0.88)' : phase === 'done' ? 'rgba(88,140,88,0.92)' : 'rgba(160,80,80,0.92)';

    return (
        <div
            data-fanwai-mini-bubble
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            className="fixed z-[9500] flex flex-col items-center justify-center rounded-full select-none cursor-pointer active:scale-95 transition-transform shadow-lg"
            style={{
                left: pos.x,
                top: pos.y,
                width: BALL_SIZE,
                height: BALL_SIZE,
                backgroundColor: bg,
                touchAction: 'none',
            }}
            aria-label={`番外生成悬浮球：${label}，点击还原`}
        >
            <span className={phase === 'generating' ? 'animate-pulse text-lg leading-none' : 'text-lg leading-none'}>{face}</span>
            <span className="mt-0.5 text-[9px] font-semibold text-white leading-none">{label}</span>
        </div>
    );
}
