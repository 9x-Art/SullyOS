import React, { useEffect, useState } from 'react';
import Modal from '../os/Modal';
import { RPS_EMOJI, RPS_LABEL, rollD6, rollRps, type RpsChoice } from '../../utils/gameCards';

interface GameCardModalProps {
    /** 'dice' = 掷 D6 单骰；'rps' = 石头剪刀布（随机一手）；null = 关闭 */
    kind: 'dice' | 'rps' | null;
    onClose: () => void;
    /** 落用户侧结果卡：content 是可读文本，metadata 存点数/手势供卡片与 prompt 读取 */
    onPost: (type: 'dice_card' | 'rps_card', content: string, metadata: any) => void;
}

/**
 * 聊天加号面板「掷骰子 / 猜拳」的轻量弹窗。
 * 双方各自独立掷/出、不比胜负：这里只落用户自己的一张结果卡，
 * 不自动触发 AI 回复（角色想玩用自己的 [[RPS]] 标记，手势同样本地随机）。
 */
const GameCardModal: React.FC<GameCardModalProps> = ({ kind, onClose, onPost }) => {
    const [diceFace, setDiceFace] = useState<number | null>(null);
    const [shown, setShown] = useState<RpsChoice | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (kind) { setDiceFace(null); setShown(null); setBusy(false); }
    }, [kind]);

    const doRoll = () => {
        if (busy) return;
        setBusy(true);
        // 弹窗里只翻 4 下（卡片渲染时还会再翻一轮），给一点"掷出去"的手感
        let n = 0;
        const timer = window.setInterval(() => {
            n += 1;
            if (n >= 4) {
                window.clearInterval(timer);
                const value = rollD6();
                setDiceFace(value);
                onPost('dice_card', `🎲 掷出了 ${value} 点`, { diceCard: { value, sides: 6 } });
                setBusy(false);
                onClose();
            } else {
                setDiceFace(rollD6());
            }
        }, 90);
    };

    const doShake = () => {
        if (busy) return;
        setBusy(true);
        // 与骰子同款手感：手势快速跳几下，最后定格到随机的一手
        let n = 0;
        const timer = window.setInterval(() => {
            n += 1;
            if (n >= 5) {
                window.clearInterval(timer);
                const choice = rollRps();
                setShown(choice);
                onPost('rps_card', `✊ 出了${RPS_LABEL[choice]}`, { rpsCard: { choice } });
                setBusy(false);
                onClose();
            } else {
                setShown(rollRps());
            }
        }, 90);
    };

    if (kind === 'dice') {
        return (
            <Modal isOpen title="掷骰子" onClose={onClose}>
                <div className="flex flex-col items-center gap-4 py-2">
                    <p className="text-xs text-slate-500 text-center leading-relaxed">
                        一颗六面骰，1~6 点。<br />只是你自己掷一下，不和对方比分高低~
                    </p>
                    <div className="w-20 h-20 rounded-2xl bg-white border border-indigo-100 shadow-sm flex items-center justify-center text-4xl">
                        {diceFace ? <span className="font-bold text-indigo-600">{diceFace}</span> : <span>🎲</span>}
                    </div>
                    <button
                        onClick={doRoll}
                        disabled={busy}
                        className="w-full py-3 rounded-2xl bg-indigo-500 text-white font-bold text-sm active:scale-95 transition-transform disabled:opacity-60">
                        {busy ? '掷骰中…' : '掷一下'}
                    </button>
                </div>
            </Modal>
        );
    }

    if (kind === 'rps') {
        return (
            <Modal isOpen title="石头剪刀布" onClose={onClose}>
                <div className="flex flex-col items-center gap-4 py-2">
                    <p className="text-xs text-slate-500 text-center leading-relaxed">
                        摇出来是什么就是什么，猜个运气~<br />只记录你自己出的，不和对方比胜负。
                    </p>
                    <div className="w-28 h-32 rounded-2xl bg-white border border-emerald-100 shadow-sm flex flex-col items-center justify-center gap-2">
                        <span className="text-4xl leading-none">{shown ? RPS_EMOJI[shown] : '✊'}</span>
                        <span className="text-xs font-bold text-slate-500">{shown ? RPS_LABEL[shown] : '准备摇'}</span>
                    </div>
                    <button
                        onClick={doShake}
                        disabled={busy}
                        className="w-full py-3 rounded-2xl bg-emerald-500 text-white font-bold text-sm active:scale-95 transition-transform disabled:opacity-60">
                        {busy ? '摇一摇中…' : '摇一摇'}
                    </button>
                </div>
            </Modal>
        );
    }

    return null;
};

export default GameCardModal;
