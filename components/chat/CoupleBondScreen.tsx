import React, { useState } from 'react';
import { Heart, LockSimple, LockOpen, X } from '@phosphor-icons/react';
import { coupleCeremonyText } from '../../utils/couplePhone';

interface CoupleBondScreenProps {
    charName: string;
    userName: string;
    enabled: boolean;
    onEnable: () => void;
    onDisable: () => void;
    onClose: () => void;
}

/**
 * 情侣接管 · 仪式感绑定卡。
 * 未开启：展示绑定邀约 + 「开启情侣接管」按钮（点开后落一张仪式卡到私聊）。
 * 已开启：展示绑定状态 + 「解除接管」按钮。
 */
const CoupleBondScreen: React.FC<CoupleBondScreenProps> = ({
    charName, userName, enabled, onEnable, onDisable, onClose,
}) => {
    const [confirmDisable, setConfirmDisable] = useState(false);

    return (
        <div
            className="absolute inset-0 z-[60] flex items-center justify-center px-6"
            style={{
                background: 'radial-gradient(120% 90% at 50% 0%, rgba(40,16,30,0.92) 0%, rgba(12,8,14,0.96) 60%)',
                backdropFilter: 'blur(8px)',
            }}
        >
            {/* 漂浮光晕 */}
            <div className="pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 w-64 h-64 rounded-full"
                style={{ background: 'radial-gradient(circle, rgba(251,113,133,0.28), transparent 70%)' }} />

            <div className="relative w-full max-w-[340px] rounded-[26px] overflow-hidden border border-[rgba(251,113,133,0.35)] shadow-[0_12px_50px_rgba(60,20,40,0.6)]"
                style={{ background: 'linear-gradient(165deg,#2a1620 0%,#1d1018 55%,#130a0f 100%)' }}>
                {/* 顶栏 */}
                <div className="relative flex items-center justify-between px-4 pt-3.5 pb-3 border-b border-[rgba(251,113,133,0.18)]">
                    <span className="text-[9px] tracking-[0.28em] font-bold uppercase flex items-center gap-1.5" style={{ color: '#fb7185' }}>
                        <Heart size={13} weight="fill" /> 情侣接管
                    </span>
                    <button onClick={onClose} aria-label="关闭"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10 transition active:scale-90">
                        <X size={16} weight="bold" />
                    </button>
                </div>

                {/* 主体 */}
                <div className="relative px-5 py-5">
                    <div className="flex justify-center mb-3">
                        <span className="w-14 h-14 rounded-full flex items-center justify-center text-[26px]"
                            style={{ background: 'rgba(251,113,133,0.16)', boxShadow: '0 0 24px rgba(251,113,133,0.4)' }}>
                            {enabled ? '💞' : '🔒'}
                        </span>
                    </div>

                    {!enabled ? (
                        <>
                            <h2 className="text-center text-[17px] font-semibold text-white mb-1">开启情侣接管</h2>
                            <p className="text-center text-[12.5px] leading-[1.7] text-white/65 mb-5">
                                和 <span className="text-[#fb7185] font-medium">{charName}</span> 约定互看手机。<br />
                                不是偷看，是彼此都点头的信任。<br />
                                开启后，你翻 TA 的手机，<span className="text-white/85">TA 都知道</span>，<br />
                                每次还会留下一张只有你们俩懂的小卡片。
                            </p>
                            <button onClick={onEnable}
                                className="w-full h-12 rounded-2xl flex items-center justify-center gap-2 font-semibold text-white text-[14px] active:scale-[0.98] transition"
                                style={{ background: 'linear-gradient(135deg,#fb7185,#d4537e)', boxShadow: '0 8px 24px rgba(212,83,126,0.45)' }}>
                                <Heart size={18} weight="fill" /> 开启 · 我们绑定啦
                            </button>
                        </>
                    ) : (
                        <>
                            <h2 className="text-center text-[17px] font-semibold text-white mb-1">已开启 · 互相托付</h2>
                            <p className="text-center text-[12.5px] leading-[1.7] text-white/65 mb-4 whitespace-pre-wrap">
                                {coupleCeremonyText(charName, userName)}
                            </p>
                            {!confirmDisable ? (
                                <button onClick={() => setConfirmDisable(true)}
                                    className="w-full h-11 rounded-2xl flex items-center justify-center gap-2 font-medium text-white/85 text-[13px] border border-white/15 hover:bg-white/5 active:scale-[0.98] transition">
                                    <LockOpen size={16} /> 解除情侣接管
                                </button>
                            ) : (
                                <div className="space-y-2.5">
                                    <p className="text-center text-[12px] text-white/55">解除后，翻看 TA 的手机不再自动告知 TA，也不会落记录卡。确认吗？</p>
                                    <div className="flex gap-2.5">
                                        <button onClick={() => setConfirmDisable(false)}
                                            className="flex-1 h-11 rounded-2xl flex items-center justify-center text-white/70 text-[13px] border border-white/12 hover:bg-white/5 active:scale-[0.98] transition">
                                            再想想
                                        </button>
                                        <button onClick={onDisable}
                                            className="flex-1 h-11 rounded-2xl flex items-center justify-center gap-1.5 text-[13px] font-medium text-white active:scale-[0.98] transition"
                                            style={{ background: 'linear-gradient(135deg,#fca5a5,#e06b6b)' }}>
                                            <LockSimple size={15} weight="fill" /> 解除
                                        </button>
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </div>

                {/* 页脚 */}
                <div className="relative px-5 py-2.5 border-t border-[rgba(251,113,133,0.14)] flex items-center justify-center">
                    <span className="text-[10px] text-white/35">
                        {enabled ? '彼此点头了的信任 · 随时可解除' : '仅你们俩可见 · 不被任何人看到'}
                    </span>
                </div>
            </div>
        </div>
    );
};

export default CoupleBondScreen;
