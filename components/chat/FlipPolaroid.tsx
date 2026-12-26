import React, { useState } from 'react';

interface FlipPolaroidProps {
    src: string;
    /** 背面寄语（可选）。有才可翻面，没有则显示普通照片。 */
    backNote?: string;
    /** 拍摄日期时间戳（可选，显示在背面） */
    timestamp?: number;
    className?: string;
}

/**
 * 拍立得 3D 翻面：正面是照片（带拍立得白边），点击翻转露出背面（背纸样式 + 寄语 + 日期）。
 * 只有带 backNote 时才启用翻面；没有寄语就保持普通照片不翻面。
 */
const FlipPolaroid: React.FC<FlipPolaroidProps> = ({ src, backNote, timestamp, className }) => {
    const [flipped, setFlipped] = useState(false);
    const hasBack = !!backNote && backNote.trim().length > 0;

    // 没有背面寄语 → 普通照片，不可翻面
    if (!hasBack) {
        return (
            <img
                src={src}
                alt="Uploaded"
                className={`max-w-[200px] max-h-[300px] rounded-2xl ${className || ''}`}
                loading="lazy"
                decoding="async"
            />
        );
    }

    const dateStr = timestamp
        ? new Date(timestamp).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })
        : '';

    return (
        <button
            type="button"
            onClick={() => setFlipped(v => !v)}
            className={`block [perspective:1200px] cursor-pointer active:scale-[0.98] transition-transform ${className || ''}`}
            title="点击翻面看背面"
        >
            <div
                className="relative w-[200px] h-[250px] transition-transform duration-700"
                style={{
                    transformStyle: 'preserve-3d',
                    transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
                }}
            >
                {/* 正面：照片 + 拍立得白边 */}
                <div
                    className="absolute inset-0 bg-white rounded-xl p-2.5 pb-11 shadow-lg [backface-visibility:hidden]"
                    style={{ transform: 'rotateY(0deg)' }}
                >
                    <img src={src} alt="Uploaded" className="w-full h-[calc(100%-28px)] object-cover rounded-lg" loading="lazy" decoding="async" />
                    <div className="absolute left-0 right-0 bottom-2.5 text-center text-[10px] text-slate-400 font-hand">
                        ✦ 点击翻面看背面 ✦
                    </div>
                </div>

                {/* 背面：拍立得背纸 + 寄语 + 日期 */}
                <div
                    className="absolute inset-0 bg-[#ece8df] rounded-xl shadow-lg [backface-visibility:hidden] overflow-hidden"
                    style={{ transform: 'rotateY(180deg)' }}
                >
                    {/* 顶部波浪纹（拍立得背纸质感） */}
                    <div className="absolute inset-0 opacity-[0.18]" style={{
                        backgroundImage: 'repeating-linear-gradient(45deg, #a89f8f 0px, #a89f8f 1.5px, transparent 1.5px, transparent 6px)',
                    }} />
                    <div className="relative h-full flex flex-col items-center justify-center px-4 text-center">
                        <div className="w-6 h-6 rounded-full bg-[#c9c2b2] opacity-70" />
                        <div className="mt-3 text-[13px] leading-relaxed text-[#4a4235] font-hand" style={{ fontFamily: "'Caveat','KaiTi','楷体',cursive" }}>
                            {backNote}
                        </div>
                        {dateStr && (
                            <div className="mt-2 text-[10px] text-[#8a8070] tracking-widest">
                                · {dateStr} ·
                            </div>
                        )}
                        <div className="absolute bottom-3 text-[9px] text-[#b5ac99] tracking-[0.3em]">
                            POLAROID
                        </div>
                    </div>
                </div>
            </div>
        </button>
    );
};

export default FlipPolaroid;
